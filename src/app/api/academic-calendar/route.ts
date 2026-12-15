export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { getDb, type QueryFailure } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { ensureMigration } from "@/lib/migrations";
import { getInstitutionDateStr } from "@/lib/localDate";
import { isValidCalendarDate } from "@/lib/inputValidation";

const DAY_ORDER_CYCLE = ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6"];

function toYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function validateCalendarEvent(input: any): { error?: string; event: { name: string; date: string; end_date: string | null; category: string } } {
  const name = String(input?.name ?? "").trim();
  const date = String(input?.date ?? "");
  const rawEnd = input?.end_date ? String(input.end_date) : "";
  const category = String(input?.category ?? "Coding Fest & Hackathon").trim();
  const fallback = { name, date, end_date: rawEnd || null, category };
  if (!name) return { error: "Event title is required.", event: fallback };
  if (!category || category.toLowerCase() === "custom") return { error: "A named event category is required.", event: fallback };
  if (!isValidCalendarDate(date)) return { error: "Event start date must be a valid YYYY-MM-DD date.", event: fallback };
  if (rawEnd && !isValidCalendarDate(rawEnd)) return { error: "Event end date must be a valid YYYY-MM-DD date.", event: fallback };
  if (rawEnd && rawEnd < date) return { error: "Event end date cannot be before its start date.", event: fallback };
  if (rawEnd) {
    const days = Math.floor((Date.parse(`${rawEnd}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000) + 1;
    if (days > 60) return { error: "Events cannot span more than 60 days.", event: fallback };
  }
  return { event: fallback };
}

function eventDatesInRange(startDate: string, endDate?: string | null): string[] {
  const [sY, sM, sD] = String(startDate).split("-").map(Number);
  if (!sY || !sM || !sD) return [];
  const [eY, eM, eD] = String(endDate || startDate).split("-").map(Number);
  let cur = new Date(sY, sM - 1, sD);
  const end = new Date(eY || sY, (eM || sM) - 1, eD || sD);
  const dates: string[] = [];
  while (cur <= end && dates.length < 60) {
    dates.push(toYMD(cur));
    cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
  }
  return dates;
}

// An event owns its dates in the timetable only through campus_daily_configs, so writing
// academic_events alone leaves Day Order unchanged. Mirrors the exam auto-sync.
async function syncEventDayOrder(
  db: any,
  collegeId: string,
  startDate: string,
  endDate: string | null | undefined,
  eventName: string
) {
  const dates = eventDatesInRange(startDate, endDate);
  if (dates.length === 0) return { synced: [], protectedDates: [] };

  // One read for the whole range plus the last day order before it, instead of two
  // reads per day (a 60-day event used to cost 120 round trips). The per-date
  // "previous day order" lookup can be reproduced by walking the range in order.
  const readFailures: QueryFailure[] = [];
  const [configRows, priorRows] = await db.multiQuery([
    {
      sql: `SELECT dateStr, day_type, day_order, session_mode FROM campus_daily_configs
            WHERE college_id = ? AND dateStr >= ? AND dateStr <= ?`,
      params: [collegeId, dates[0], dates[dates.length - 1]],
    },
    {
      sql: `SELECT day_order FROM campus_daily_configs
            WHERE college_id = ? AND dateStr < ? AND day_order IS NOT NULL AND day_order != 'None'
            ORDER BY dateStr DESC LIMIT 1`,
      params: [collegeId, dates[0]],
    },
  ], readFailures);
  if (readFailures.length > 0) {
    throw new Error(`calendar sync inputs unreadable: ${readFailures.map(f => f.error).join("; ")}`);
  }

  const byDate = new Map<string, any>();
  for (const row of configRows) byDate.set(String(row.dateStr), row);
  const sortedRows = [...configRows].sort((a, b) => String(a.dateStr).localeCompare(String(b.dateStr)));

  const synced: { dateStr: string; day_order: string }[] = [];
  const protectedDates: string[] = [];
  const rowsToWrite: any[][] = [];
  let lastDayOrder: string | null = priorRows[0]?.day_order || null;
  let cursor = 0;

  for (const dStr of dates) {
    // Consult every existing row earlier than this date for the fallback day order.
    while (cursor < sortedRows.length && String(sortedRows[cursor].dateStr) < dStr) {
      const row = sortedRows[cursor++];
      if (row.day_order && row.day_order !== "None") lastDayOrder = row.day_order;
    }

    const existing = byDate.get(dStr);

    // A CM-declared holiday or an exam schedule owns this date; an event must not erase it.
    if (existing && (existing.day_type === "holiday" || existing.day_type === "exam_day")) {
      protectedDates.push(dStr);
      continue;
    }

    let dayOrder = existing?.day_order && existing.day_order !== "None" ? existing.day_order : "";
    if (!dayOrder) {
      const match = String(lastDayOrder || "").match(/Day\s+(\d+)/i);
      dayOrder = match ? DAY_ORDER_CYCLE[parseInt(match[1], 10) % DAY_ORDER_CYCLE.length] : "Day 1";
    }
    lastDayOrder = dayOrder;

    rowsToWrite.push([
      `${collegeId}_${dStr}`,
      collegeId,
      dStr,
      dayOrder,
      existing?.session_mode || "Offline",
      `Event: ${eventName}`,
    ]);
    synced.push({ dateStr: dStr, day_order: dayOrder });
  }

  if (rowsToWrite.length > 0) {
    // One multi-row upsert instead of one write per day.
    const values = rowsToWrite.map(() => "(?, ?, ?, 'event', ?, ?, ?, CURRENT_TIMESTAMP)").join(", ");
    await db.run(
      `INSERT INTO campus_daily_configs (id, college_id, dateStr, day_type, day_order, session_mode, notes, updated_at)
       VALUES ${values}
       ON CONFLICT (id) DO UPDATE SET
         day_type = 'event',
         day_order = EXCLUDED.day_order,
         notes = EXCLUDED.notes,
         updated_at = CURRENT_TIMESTAMP`,
      ...rowsToWrite.flat()
    );
  }

  return { synced, protectedDates };
}

// Reverts dates this sync stamped as 'event' once no event covers them any more.
async function clearEventDayOrder(db: any, collegeId: string, dates: string[]) {
  const uniqueDates = Array.from(new Set(dates));
  if (uniqueDates.length === 0) return;

  // One read for the configs and one for every event that can still cover the
  // window, instead of two reads per date, then a single IN-list update.
  const sorted = [...uniqueDates].sort();
  const placeholders = uniqueDates.map(() => "?").join(",");
  const readFailures: QueryFailure[] = [];
  const [cfgRows, coveringEvents] = await db.multiQuery([
    {
      sql: `SELECT dateStr, day_type FROM campus_daily_configs WHERE college_id = ? AND dateStr IN (${placeholders})`,
      params: [collegeId, ...uniqueDates],
    },
    {
      sql: `SELECT date, COALESCE(end_date, date) as end_date FROM academic_events
            WHERE college_id = ? AND date <= ? AND COALESCE(end_date, date) >= ?`,
      params: [collegeId, sorted[sorted.length - 1], sorted[0]],
    },
  ], readFailures);
  if (readFailures.length > 0) {
    throw new Error(`calendar cleanup inputs unreadable: ${readFailures.map(f => f.error).join("; ")}`);
  }

  const cfgByDate = new Map<string, any>();
  for (const row of cfgRows) cfgByDate.set(String(row.dateStr), row);

  const toClear: string[] = [];
  for (const dStr of uniqueDates) {
    const cfg = cfgByDate.get(dStr);
    if (!cfg || cfg.day_type !== "event") continue;
    const covered = coveringEvents.some(
      (ev: any) => String(ev.date) <= dStr && String(ev.end_date) >= dStr
    );
    if (covered) continue;
    toClear.push(dStr);
  }

  if (toClear.length > 0) {
    const clearPlaceholders = toClear.map(() => "?").join(",");
    await db.run(
      `UPDATE campus_daily_configs SET day_type = 'working', notes = '', updated_at = CURRENT_TIMESTAMP
       WHERE college_id = ? AND dateStr IN (${clearPlaceholders})`,
      collegeId, ...toClear
    );
  }
}

function isConcreteCollege(collegeId: any): collegeId is string {
  return typeof collegeId === "string" && collegeId.trim() !== "" && collegeId !== "all";
}

// Concurrent-safe, idempotent event creation: when the client supplies no id,
// the event id is deterministic — derived from college + normalized title +
// date (+ category). Simultaneous identical requests (or a fresh-id retry)
// therefore collide on the PRIMARY KEY and fold into the existing
// ON CONFLICT (id) DO UPDATE upsert instead of duplicating the event under a
// fresh random id. Normalized means lowercase with spaces/punctuation removed.
function normalizeCalendarPart(value: unknown): string {
  return String(value ?? "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "");
}

function calendarEventDatePart(value: unknown): string {
  return value instanceof Date ? getInstitutionDateStr(value) : String(value ?? "").trim();
}

function calendarEventNaturalKey(event: { college_id?: unknown; name?: unknown; date?: unknown; category?: unknown }): string {
  return [
    normalizeCalendarPart(event.college_id),
    normalizeCalendarPart(event.name),
    calendarEventDatePart(event.date),
    normalizeCalendarPart(event.category || "Coding Fest & Hackathon"),
  ].join("|");
}

function deterministicCalendarEventId(event: { college_id?: unknown; name?: unknown; date?: unknown; category?: unknown }): string {
  return `e_${createHash("sha256").update(calendarEventNaturalKey(event)).digest("hex").slice(0, 16)}`;
}

// Read before writing, by deterministic id AND by natural key (college +
// normalized title + date + category). The natural-key read adopts rows
// minted with the old random ids, so a fresh-id retry updates that event
// (via the upsert below) instead of inserting a second copy.
async function findExistingCalendarEvent(
  db: any,
  event: { college_id?: unknown; name?: unknown; date?: unknown; category?: unknown }
) {
  try {
    const deterministicId = deterministicCalendarEventId(event);
    const byId = await db.get("SELECT * FROM academic_events WHERE id = ?", [deterministicId]).catch(() => null);
    if (byId) return byId;
    const byNatural = await db.get(
      `SELECT * FROM academic_events
       WHERE date = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?))
         AND (college_id = ? OR (college_id IS NULL AND ? IS NULL))`,
      [calendarEventDatePart(event.date), String(event.name ?? "").trim(), event.college_id || null, event.college_id || null]
    ).catch(() => null);
    if (byNatural && calendarEventNaturalKey(byNatural) === calendarEventNaturalKey(event)) return byNatural;
  } catch {
    // Best-effort pre-read; the deterministic id + ON CONFLICT upsert below
    // still fold concurrent identical creates into one row.
  }
  return null;
}


export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;
    await ensureMigration("academic_calendar_tables");
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const collegeId = searchParams.get("college_id");
    
    // Years and events are independent, so they travel as one round trip.
    const eventsSlice = collegeId && collegeId !== "all"
      ? { sql: "SELECT * FROM academic_events WHERE college_id = ? OR college_id IS NULL ORDER BY date ASC", params: [collegeId] }
      : { sql: "SELECT * FROM academic_events ORDER BY date ASC" };
    const calendarFailures: QueryFailure[] = [];
    let [yearsRows, academicEvents] = await db.multiQuery(
      [{ sql: "SELECT year_name FROM academic_years" }, eventsSlice],
      calendarFailures
    );
    if (calendarFailures.length > 0) {
      // A failed slice reads as an empty list: the calendar would show no holidays
      // and no years, and nothing on screen would say the read was incomplete.
      return NextResponse.json({ success: false, error: "Could not load the academic calendar. Please try again." }, { status: 500 });
    }

    if (yearsRows.length === 0) {
      // Auto-seed default years in one conflict-safe statement. Three separate
      // inserts each swallowed their own error, so a concurrent first GET (two
      // tabs, two warm instances) double-seeded and the duplicates vanished
      // without a trace.
      await db.run(
        `INSERT INTO academic_years (year_name)
         SELECT y.value FROM unnest(ARRAY['2025-2026', '2026-2027', '2027-2028']) AS y(value)
         WHERE NOT EXISTS (SELECT 1 FROM academic_years a WHERE a.year_name = y.value)
         ON CONFLICT (year_name) DO NOTHING`
      );
      yearsRows = await db.all("SELECT year_name FROM academic_years");
    }
    const academicYears = yearsRows.map((r: any) => r.year_name);

    return NextResponse.json({ success: true, academicYears, academicEvents });
  } catch (error: any) {
    console.error("GET /api/academic-calendar error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin", "cm", "kam"] });
    if (errorResponse) return errorResponse;
    await ensureMigration("academic_calendar_tables");
    const db = await getDb();
    const body = await request.json();
    const { type, data } = body;

    if (!type || !data) {
      return NextResponse.json({ success: false, message: "Missing type or data" }, { status: 400 });
    }

    const isPg = (db as any).isPostgres;

    if (type === "year") {
      const { year_name } = data;
      if (!year_name) {
        return NextResponse.json({ success: false, message: "Missing year name" }, { status: 400 });
      }
      await db.run("INSERT INTO academic_years (year_name) VALUES (?) ON CONFLICT (year_name) DO NOTHING", [year_name.trim()]);
      return NextResponse.json({ success: true, message: "Academic year added successfully" });
    } else if (type === "event") {
      const validation = validateCalendarEvent(data);
      if (validation.error) {
        return NextResponse.json({ success: false, message: validation.error }, { status: 400 });
      }
      Object.assign(data, validation.event);
      const {
        id, name, date, end_date, desc, category, department, audience,
        status, venue, college_id, photos, coordinator, chief_guest, registration_link
      } = data;
      const photosStr = typeof photos === "string" ? photos : (Array.isArray(photos) ? JSON.stringify(photos) : null);
      let previousEvent: any = id
        ? await db.get(`SELECT date, end_date, college_id FROM academic_events WHERE id = ?`, [id]).catch(() => null)
        : null;
      let eventId = id || deterministicCalendarEventId({ college_id, name, date, category });
      let adoptedExistingEvent = false;
      if (!id) {
        const existingEvent = await findExistingCalendarEvent(db, { college_id, name, date, category });
        if (existingEvent) {
          eventId = existingEvent.id;
          previousEvent = existingEvent;
          adoptedExistingEvent = true;
        }
      }

      if (isPg) {
        await db.run(
          `INSERT INTO academic_events (
            id, name, date, end_date, "desc", category, department, audience, 
            status, venue, college_id, photos, coordinator, chief_guest, registration_link
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            date = EXCLUDED.date,
            end_date = EXCLUDED.end_date,
            "desc" = EXCLUDED."desc",
            category = EXCLUDED.category,
            department = EXCLUDED.department,
            audience = EXCLUDED.audience,
            status = EXCLUDED.status,
            venue = EXCLUDED.venue,
            college_id = EXCLUDED.college_id,
            photos = EXCLUDED.photos,
            coordinator = EXCLUDED.coordinator,
            chief_guest = EXCLUDED.chief_guest,
            registration_link = EXCLUDED.registration_link`,
          [
            eventId,
            name.trim(),
            date,
            end_date || null,
            desc || null,
            category || "Coding Fest & Hackathon",
            department || "All Departments",
            audience || "All Campus",
            status || "Upcoming",
            venue || null,
            college_id || null,
            photosStr,
            coordinator || null,
            chief_guest || null,
            registration_link || null
          ]
        );
      } else {
        await db.run(
          `INSERT INTO academic_events (
            id, name, date, end_date, "desc", category, department, audience, 
            status, venue, college_id, photos, coordinator, chief_guest, registration_link
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET
            name = excluded.name,
            date = excluded.date,
            end_date = excluded.end_date,
            "desc" = excluded."desc",
            category = excluded.category,
            department = excluded.department,
            audience = excluded.audience,
            status = excluded.status,
            venue = excluded.venue,
            college_id = excluded.college_id,
            photos = excluded.photos,
            coordinator = excluded.coordinator,
            chief_guest = excluded.chief_guest,
            registration_link = excluded.registration_link`,
          [
            eventId,
            name.trim(),
            date,
            end_date || null,
            desc || null,
            category || "Coding Fest & Hackathon",
            department || "All Departments",
            audience || "All Campus",
            status || "Upcoming",
            venue || null,
            college_id || null,
            photosStr,
            coordinator || null,
            chief_guest || null,
            registration_link || null
          ]
        );
      }

      // Auto-sync Day Order so the event actually appears on the campus calendar
      let dayOrderSync: { synced: any[]; protectedDates?: string[]; skipped?: string } = { synced: [], skipped: "no_college" };
      try {
        if (isConcreteCollege(college_id)) {
          const result = await syncEventDayOrder(db, college_id, date, end_date, name.trim());
          dayOrderSync = { synced: result.synced, protectedDates: result.protectedDates };
          if (isConcreteCollege(previousEvent?.college_id)) {
            const staleDates = eventDatesInRange(previousEvent.date, previousEvent.end_date)
              .filter((d: string) => !result.synced.some((s) => s.dateStr === d));
            if (staleDates.length > 0) await clearEventDayOrder(db, previousEvent.college_id, staleDates);
          }
        }
      } catch (cdcErr) {
        console.warn("Could not auto-sync campus_daily_configs for event dates:", cdcErr);
      }

      return NextResponse.json({
        success: true,
        ...(adoptedExistingEvent ? { created: false } : {}),
        dayOrderSync,
        event: { 
          id: eventId, name, date, end_date, desc, category, department, audience, 
          status, venue, college_id, photos: photosStr, coordinator, chief_guest, registration_link 
        } 
      });
    } else if (type === "batch_events") {
      const events = Array.isArray(data) ? data : [];
      const validations = events.map(validateCalendarEvent);
      const invalidIndex = validations.findIndex(v => v.error);
      if (invalidIndex >= 0) {
        return NextResponse.json({ success: false, message: `Event ${invalidIndex + 1}: ${validations[invalidIndex].error}` }, { status: 400 });
      }
      validations.forEach((validation, index) => Object.assign(events[index], validation.event));
      let count = 0;
      let adoptedCount = 0;
      for (const ev of events) {
        if (!ev.name || !ev.date) continue;
        let eventId = ev.id || deterministicCalendarEventId({ college_id: ev.college_id, name: ev.name, date: ev.date, category: ev.category });
        if (!ev.id) {
          const existingEvent = await findExistingCalendarEvent(db, { college_id: ev.college_id, name: ev.name, date: ev.date, category: ev.category });
          if (existingEvent) {
            eventId = existingEvent.id;
            adoptedCount++;
          }
        }
        const photosStr = typeof ev.photos === "string" ? ev.photos : (Array.isArray(ev.photos) ? JSON.stringify(ev.photos) : null);

        if (isPg) {
          await db.run(
            `INSERT INTO academic_events (
              id, name, date, end_date, "desc", category, department, audience, 
              status, venue, college_id, photos, coordinator, chief_guest, registration_link
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name,
              date = EXCLUDED.date,
              end_date = EXCLUDED.end_date,
              "desc" = EXCLUDED."desc",
              category = EXCLUDED.category,
              department = EXCLUDED.department,
              audience = EXCLUDED.audience,
              status = EXCLUDED.status,
              venue = EXCLUDED.venue,
              college_id = EXCLUDED.college_id,
              photos = EXCLUDED.photos,
              coordinator = EXCLUDED.coordinator,
              chief_guest = EXCLUDED.chief_guest,
              registration_link = EXCLUDED.registration_link`,
            [
              eventId,
              ev.name.trim(),
              ev.date,
              ev.end_date || null,
              ev.desc || null,
              ev.category || "Coding Fest & Hackathon",
              ev.department || "All Departments",
              ev.audience || "All Campus",
              ev.status || "Upcoming",
              ev.venue || null,
              ev.college_id || null,
              photosStr,
              ev.coordinator || null,
              ev.chief_guest || null,
              ev.registration_link || null
            ]
          );
        } else {
          await db.run(
            `INSERT INTO academic_events (
              id, name, date, end_date, "desc", category, department, audience, 
              status, venue, college_id, photos, coordinator, chief_guest, registration_link
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET
              name = excluded.name,
              date = excluded.date,
              end_date = excluded.end_date,
              "desc" = excluded."desc",
              category = excluded.category,
              department = excluded.department,
              audience = excluded.audience,
              status = excluded.status,
              venue = excluded.venue,
              college_id = excluded.college_id,
              photos = excluded.photos,
              coordinator = excluded.coordinator,
              chief_guest = excluded.chief_guest,
              registration_link = excluded.registration_link`,
            [
              eventId,
              ev.name.trim(),
              ev.date,
              ev.end_date || null,
              ev.desc || null,
              ev.category || "Coding Fest & Hackathon",
              ev.department || "All Departments",
              ev.audience || "All Campus",
              ev.status || "Upcoming",
              ev.venue || null,
              ev.college_id || null,
              photosStr,
              ev.coordinator || null,
              ev.chief_guest || null,
              ev.registration_link || null
            ]
          );
        }
        if (isConcreteCollege(ev.college_id)) {
          try {
            await syncEventDayOrder(db, ev.college_id, ev.date, ev.end_date, String(ev.name).trim());
          } catch (cdcErr) {
            console.warn("Could not auto-sync campus_daily_configs for imported event dates:", cdcErr);
          }
        }
        count++;
      }
      return NextResponse.json({ success: true, count, message: `${count} events imported successfully`, ...(count > 0 && adoptedCount === count ? { created: false } : {}) });
    }

    return NextResponse.json({ success: false, message: "Invalid type" }, { status: 400 });
  } catch (error: any) {
    console.error("POST /api/academic-calendar error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin", "cm", "kam"] });
    if (errorResponse) return errorResponse;
    await ensureMigration("academic_calendar_tables");
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");
    const value = searchParams.get("value"); // year name or event id

    if (!type || !value) {
      return NextResponse.json({ success: false, message: "Type and value parameters are required" }, { status: 400 });
    }

    if (type === "year") {
      await db.run("DELETE FROM academic_years WHERE year_name = ?", [value]);
      return NextResponse.json({ success: true, message: "Academic year deleted" });
    } else if (type === "event") {
      const deletedEvent: any = await db.get(
        `SELECT date, end_date, college_id FROM academic_events WHERE id = ?`,
        [value]
      ).catch(() => null);

      await db.run("DELETE FROM academic_events WHERE id = ?", [value]);

      // Release the Day Order rows this event had stamped, if nothing else covers those dates
      if (deletedEvent && isConcreteCollege(deletedEvent.college_id)) {
        try {
          await clearEventDayOrder(
            db,
            deletedEvent.college_id,
            eventDatesInRange(deletedEvent.date, deletedEvent.end_date)
          );
        } catch (cdcErr) {
          console.warn("Could not release campus_daily_configs for deleted event dates:", cdcErr);
        }
      }

      return NextResponse.json({ success: true, message: "Academic event deleted" });
    }

    return NextResponse.json({ success: false, message: "Invalid type" }, { status: 400 });
  } catch (error: any) {
    console.error("DELETE /api/academic-calendar error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
