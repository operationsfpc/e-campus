export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { ensureMigration } from "@/lib/migrations";
import { generateId } from "@/lib/id";
import { getInstitutionDateStr, parseLocalDate, shiftDateStr } from "@/lib/localDate";
import { notifyRealtimeEvent } from "@/lib/realtimeServer";
import { dispatchSystemNotification } from "@/lib/notifications";
import {
  getWeekBoundaries,
  autoFillWeekFromAnchor,
  cascadeRealignCycle,
  parseDayOrderSettings,
  type DayOrderSettings
} from "@/lib/dailyConfigForm";
import crypto from "crypto";

const noCacheHeaders = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  "Pragma": "no-cache",
  "Expires": "0",
};

/** Widest date range one request may configure; keeps the fan-out bounded. */
const MAX_CONFIG_DATES = 92;
const NOTIFY_CHUNK = 200;
const CONFIG_CHUNK = 100;

function chunkBy<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * One statement per chunk instead of one per row. A campus of 1,500 students and
 * mentors over a 7-day range used to be 10,500 sequential INSERT round trips.
 *
 * Rows carry 7 values by default. A caller that also has a structured department
 * passes an 8th value (department name, or null for campus-wide) and the column is
 * then written for the whole chunk; callers that have no department opinion leave
 * it at 7 so an existing department survives an auto-fill / cascade rewrite.
 */
async function getCollegeDayOrderConfig(db: any, collegeId: string): Promise<{ workingDaysCount: number; settings: DayOrderSettings }> {
  await ensureMigration("colleges_day_order_settings");
  const collegeRow = await db.get("SELECT working_days, day_order_settings FROM colleges WHERE id = ?", [collegeId]).catch(() => null);
  const workingDaysCount = (collegeRow && Number(collegeRow.working_days) === 6) ? 6 : 5;
  const settings = parseDayOrderSettings(collegeRow?.day_order_settings);
  return { workingDaysCount, settings };
}

function parseBoolParam(raw: unknown, fallback: boolean): boolean {
  if (raw === undefined || raw === null) return fallback;
  return raw === true || raw === "true" || raw === 1 || raw === "1";
}

async function bulkUpsertDailyConfigs(db: any, rows: any[][]) {
  await ensureMigration("campus_daily_configs_is_holiday_column");
  for (const chunk of chunkBy(rows, CONFIG_CHUNK)) {
    const withDepartment = chunk[0]?.length >= 8;
    const values = chunk
      .map(() => (withDepartment ? "(?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)" : "(?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)"))
      .join(", ");
    const departmentUpdate = withDepartment ? "department = EXCLUDED.department," : "";
    // Inject is_holiday immediately after day_type (row[3]) so both columns never drift.
    const params = chunk.flatMap((row) => {
      const isHoliday = row[3] === "holiday" ? 1 : 0;
      return withDepartment
        ? [row[0], row[1], row[2], row[3], row[4], row[5], row[6], isHoliday, row[7]]
        : [row[0], row[1], row[2], row[3], row[4], row[5], row[6], isHoliday];
    });
    await db.run(
      `INSERT INTO campus_daily_configs (id, college_id, dateStr, day_type, day_order, session_mode, notes, is_holiday${withDepartment ? ", department" : ""}, updated_at)
       VALUES ${values}
       ON CONFLICT (id) DO UPDATE SET
         college_id = EXCLUDED.college_id,
         dateStr = EXCLUDED.dateStr,
         day_type = EXCLUDED.day_type,
         day_order = EXCLUDED.day_order,
         session_mode = EXCLUDED.session_mode,
         notes = EXCLUDED.notes,
         is_holiday = EXCLUDED.is_holiday,
         ${departmentUpdate}
         updated_at = CURRENT_TIMESTAMP`,
      params
    );
  }
}

async function handleAutoAdaptNextWeek(db: any, body: any) {
  const { college_id, reference_date } = body;

  if (!college_id) {
    return NextResponse.json({ success: false, message: "college_id is required" }, { status: 400, headers: noCacheHeaders });
  }

  // Look up campus working days + saved Day Order settings
  const { workingDaysCount, settings } = await getCollegeDayOrderConfig(db, college_id);
  const autoAdvanceAllowed = parseBoolParam(body.auto_advance, settings.auto_advance);
  if (!autoAdvanceAllowed) {
    return NextResponse.json(
      {
        success: false,
        message: "Auto-advance sequence is turned off. Enable Auto-advance sequence or configure next week's dates manually."
      },
      { status: 400, headers: noCacheHeaders }
    );
  }
  const skip_sundays = parseBoolParam(body.skip_sundays, settings.skip_sundays);
  const dayOrders = Array.from({ length: workingDaysCount }, (_, idx) => `Day ${idx + 1}`);

  // Reference week boundaries in institution timezone
  const refDateStr = reference_date || getInstitutionDateStr();
  const refWeek = getWeekBoundaries(refDateStr);
  const refDates = refWeek.weekDates;

  // Next week starts exactly 7 days after reference Monday
  const nextMondayStr = shiftDateStr(refWeek.startDate, 7);
  const nextWeek = getWeekBoundaries(nextMondayStr);
  const nextDates = nextWeek.weekDates;

  // Fetch reference week configs
  const refConfigs = await db.all(
    "SELECT * FROM campus_daily_configs WHERE college_id = ? AND dateStr IN (?, ?, ?, ?, ?, ?, ?)",
    [college_id, ...refDates]
  );

  // Map reference configs by date
  const refConfigMap = new Map<string, any>();
  refConfigs.forEach((c: any) => refConfigMap.set(c.dateStr, c));

  // Find the last working day order of reference week to continue the sequence
  let lastDayOrderIndex = -1;
  for (let i = 6; i >= 0; i--) {
    const refConfig = refConfigMap.get(refDates[i]);
    if (refConfig && refConfig.day_order && refConfig.day_order !== "None" && refConfig.day_type !== "holiday") {
      const match = refConfig.day_order.match(/^Day (\d+)$/i);
      if (match) {
        lastDayOrderIndex = (parseInt(match[1], 10) - 1) % workingDaysCount;
        break;
      }
    }
  }

  // If reference week has no configured day orders, check the latest configured working day order before next week
  if (lastDayOrderIndex === -1) {
    const latestConfig = await db.get(
      "SELECT day_order FROM campus_daily_configs WHERE college_id = ? AND day_order != 'None' AND day_order LIKE 'Day %' AND dateStr < ? ORDER BY dateStr DESC LIMIT 1",
      [college_id, nextDates[0]]
    );
    if (latestConfig?.day_order) {
      const match = latestConfig.day_order.match(/^Day (\d+)$/i);
      if (match) {
        lastDayOrderIndex = (parseInt(match[1], 10) - 1) % workingDaysCount;
      }
    }
  }

  // Cross-reference official holidays for the campus across next week
  const scheduledHolidays = await db.all(
    `SELECT date, title FROM holidays WHERE (college_id = ? OR college_id IS NULL OR college_id = '') AND date IN (?, ?, ?, ?, ?, ?, ?)`,
    [college_id, ...nextDates]
  ).catch(() => []);
  const holidayMap = new Map<string, string>();
  scheduledHolidays.forEach((h: any) => holidayMap.set(h.date, h.title || "Holiday"));

  let dayOrderCounter = lastDayOrderIndex !== -1 ? lastDayOrderIndex + 1 : 0;
  const insertedConfigs: any[] = [];
  const configRows: any[][] = [];

  for (let i = 0; i < nextDates.length; i++) {
    const nextDateStr = nextDates[i];
    const dateObj = parseLocalDate(nextDateStr);
    const isSunday = dateObj.getDay() === 0;
    const isSaturday = dateObj.getDay() === 6;
    const id = `${college_id}_${nextDateStr}`;

    let dayType = "working";
    let dayOrder = "None";
    const sessionMode = "Offline";
    let notesVal = "";

    // Respect the Skip Sundays preference (Sunday always skipped when enabled; Saturday on 5-day campus too)
    const isWeekendToSkip = skip_sundays && (isSunday || (workingDaysCount <= 5 && isSaturday));
    const institutionalHoliday = holidayMap.get(nextDateStr);

    if (isWeekendToSkip || institutionalHoliday) {
      dayType = "holiday";
      dayOrder = "None";
      notesVal = institutionalHoliday || (isSunday ? "Sunday Weekend" : "Saturday Weekend");
    } else {
      dayType = "working";
      dayOrder = dayOrders[dayOrderCounter % workingDaysCount];
      dayOrderCounter++;
    }

    configRows.push([id, college_id, nextDateStr, dayType, dayOrder, sessionMode, notesVal]);
    insertedConfigs.push({ dateStr: nextDateStr, dayType, dayOrder });
  }

  await bulkUpsertDailyConfigs(db, configRows);

  // Dispatch campus-wide notifications and background mobile Web Push
  try {
    const title = "Next Week Schedule Auto-Configured";
    const message = `The campus schedule for next week (${nextDates[0]} to ${nextDates[6]}) has been automatically configured (${insertedConfigs.length} days). Please review your timetable.`;

    await dispatchSystemNotification(db, {
      roles: ["cm", "mentor", "student", "admin", "kam"],
      collegeId: college_id,
      title,
      message,
      link: `/schedule?week=${nextDates[0]}`,
      type: "info",
      action: "daily_config_auto_adapted",
      dedupeKey: `dayconfig:${college_id}:${nextDates[0]}:${nextDates[6]}`,
      payload: { collegeId: college_id || null, weekStart: nextDates[0], weekEnd: nextDates[6], configuredDays: insertedConfigs.length }
    });

    notifyRealtimeEvent({
      domain: "daily_configs",
      action: "updated",
      collegeId: college_id || undefined,
      payload: { title, message }
    });
  } catch (errNotif) {
    console.error("Failed to write auto-adapt notifications:", errNotif);
  }

  return NextResponse.json({
    success: true,
    message: `Next week schedule auto-configured successfully (${insertedConfigs.length} days)`,
    configs: insertedConfigs,
    week_start: nextDates[0],
    week_end: nextDates[6]
  }, { headers: noCacheHeaders });
}

async function handleAutoFillCurrentWeek(db: any, body: any) {
  const {
    college_id,
    reference_date,
    anchor_date,
    anchor_day_order,
    anchor_day_type,
    session_mode,
    notes
  } = body;
  if (!college_id) {
    return NextResponse.json({ success: false, message: "college_id is required" }, { status: 400, headers: noCacheHeaders });
  }

  const { workingDaysCount, settings } = await getCollegeDayOrderConfig(db, college_id);
  const autoAdvanceAllowed = parseBoolParam(body.auto_advance, settings.auto_advance);
  if (!autoAdvanceAllowed) {
    return NextResponse.json(
      {
        success: false,
        message: "Auto-advance sequence is turned off. Enable Auto-advance sequence or configure dates manually."
      },
      { status: 400, headers: noCacheHeaders }
    );
  }
  const skip_sundays = parseBoolParam(body.skip_sundays, settings.skip_sundays);

  const refDateStr = anchor_date || reference_date || getInstitutionDateStr();
  const weekInfo = getWeekBoundaries(refDateStr);
  const weekDates = weekInfo.weekDates;

  // Fetch existing week configs
  const existingConfigs = await db.all(
    "SELECT * FROM campus_daily_configs WHERE college_id = ? AND dateStr IN (?, ?, ?, ?, ?, ?, ?)",
    [college_id, ...weekDates]
  );

  // Cross-reference official campus holidays across the week
  const scheduledHolidays = await db.all(
    `SELECT date, title FROM holidays WHERE (college_id = ? OR college_id IS NULL OR college_id = '') AND date IN (?, ?, ?, ?, ?, ?, ?)`,
    [college_id, ...weekDates]
  ).catch(() => []);
  const holidayMap = new Map<string, string>();
  scheduledHolidays.forEach((h: any) => holidayMap.set(h.date, h.title || "Holiday"));

  // If no anchor in this week, find latest prior day order before this week
  const priorConfig = await db.get(
    "SELECT day_order FROM campus_daily_configs WHERE college_id = ? AND day_order != 'None' AND day_order LIKE 'Day %' AND dateStr < ? ORDER BY dateStr DESC LIMIT 1",
    [college_id, weekDates[0]]
  );

  const explicitAnchor = anchor_date && anchor_day_order && anchor_day_order !== "None"
    ? {
        dateStr: anchor_date,
        dayOrder: anchor_day_order,
        dayType: anchor_day_type || "working",
        sessionMode: session_mode || "Offline",
        notes: notes || ""
      }
    : null;

  const plan = autoFillWeekFromAnchor(
    weekDates,
    existingConfigs,
    workingDaysCount,
    priorConfig?.day_order || null,
    holidayMap,
    explicitAnchor,
    skip_sundays
  );

  const configRows: any[][] = [];
  const inserted: any[] = [];

  for (const item of plan) {
    const id = `${college_id}_${item.dateStr}`;
    configRows.push([
      id,
      college_id,
      item.dateStr,
      item.dayType,
      item.dayOrder,
      item.sessionMode,
      item.notes
    ]);
    inserted.push({ dateStr: item.dateStr, dayType: item.dayType, dayOrder: item.dayOrder });
  }

  await bulkUpsertDailyConfigs(db, configRows);

  try {
    const title = "Campus Schedule Auto-Filled";
    const message = `Campus Day Order schedule for week (${weekDates[0]} to ${weekDates[6]}) has been auto-filled and aligned.`;

    await dispatchSystemNotification(db, {
      roles: ["cm", "mentor", "student", "admin", "kam"],
      collegeId: college_id,
      title,
      message,
      link: `/schedule?week=${weekDates[0]}`,
      type: "info",
      action: "daily_config_auto_adapted",
      dedupeKey: `dayconfig:${college_id}:${weekDates[0]}:${weekDates[6]}`,
      payload: { collegeId: college_id || null, weekStart: weekDates[0], weekEnd: weekDates[6], configuredDays: inserted.length }
    });

    notifyRealtimeEvent({
      domain: "daily_configs",
      action: "updated",
      collegeId: college_id || undefined,
      payload: { title, message }
    });
  } catch (errNotif) {
    console.error("Failed to write auto-fill notifications:", errNotif);
  }

  return NextResponse.json({
    success: true,
    message: `Current week schedule auto-filled successfully (${inserted.length} days aligned)`,
    configs: inserted,
    week_start: weekDates[0],
    week_end: weekDates[6]
  }, { headers: noCacheHeaders });
}

async function handleCascadeRealign(db: any, body: any) {
  const { college_id, dateStr } = body;
  if (!college_id || !dateStr) {
    return NextResponse.json({ success: false, message: "college_id and dateStr are required" }, { status: 400 });
  }

  const { workingDaysCount, settings } = await getCollegeDayOrderConfig(db, college_id);
  const skip_sundays = parseBoolParam(body.skip_sundays, settings.skip_sundays);

  const weekInfo = getWeekBoundaries(dateStr);
  const weekDates = weekInfo.weekDates.filter(d => d >= dateStr);

  const existingConfigs = await db.all(
    `SELECT * FROM campus_daily_configs WHERE college_id = ? AND dateStr IN (${weekDates.map(() => "?").join(",")})`,
    [college_id, ...weekDates]
  );

  const targetCfg = existingConfigs.find((c: any) => c.dateStr === dateStr);
  const targetDayType = targetCfg?.day_type || "working";
  const targetDayOrder = targetCfg?.day_order || "Day 1";

  // Look up latest working Day Order prior to dateStr so holiday pause continues cleanly
  const priorWorkingRow = await db.get(
    "SELECT day_order FROM campus_daily_configs WHERE college_id = ? AND dateStr < ? AND day_order != 'None' AND day_type != 'holiday' ORDER BY dateStr DESC LIMIT 1",
    [college_id, dateStr]
  );

  const cascaded = cascadeRealignCycle(
    dateStr,
    targetDayType,
    targetDayOrder,
    [
      ...existingConfigs,
      ...(priorWorkingRow ? [{ dateStr: "0000-00-00", day_type: "working", day_order: priorWorkingRow.day_order }] : [])
    ],
    workingDaysCount,
    weekDates,
    priorWorkingRow?.day_order || null,
    skip_sundays
  );

  const cascadeRows: any[][] = [];
  const modifiedList: any[] = [];

  for (const item of cascaded) {
    const id = `${college_id}_${item.dateStr}`;
    const existingSub = existingConfigs.find((c: any) => c.dateStr === item.dateStr);
    cascadeRows.push([
      id,
      college_id,
      item.dateStr,
      item.dayType,
      item.dayOrder,
      existingSub?.session_mode || "Offline",
      existingSub?.notes || ""
    ]);
    if (item.modified) {
      modifiedList.push(item);
    }
  }

  if (cascadeRows.length > 0) {
    await bulkUpsertDailyConfigs(db, cascadeRows);
  }

  notifyRealtimeEvent({
    domain: "daily_configs",
    action: "updated",
    collegeId: college_id || undefined,
    payload: { count: modifiedList.length }
  });

  return NextResponse.json({
    success: true,
    message: `Cycle successfully re-aligned from ${dateStr} (${modifiedList.length} days updated)`,
    modified: modifiedList
  }, { headers: noCacheHeaders });
}

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse || !auth) return errorResponse;

    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const requestedCollegeId = searchParams.get("college_id");
    const limit = searchParams.get("limit") ? parseInt(searchParams.get("limit")!) : 200;
    const search = searchParams.get("search");
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");

    // Role-based campus isolation: A CM may only view their assigned college
    const isSuper = auth.user.isSuperAdmin || auth.user.role === "admin";
    let collegeId = requestedCollegeId;
    if (!isSuper && auth.user.role === "cm" && auth.user.college_id) {
      collegeId = auth.user.college_id;
    }

    if (!collegeId && !isSuper) {
      return NextResponse.json({ success: false, message: "college_id is required" }, { status: 400, headers: noCacheHeaders });
    }

    let query = "SELECT c.*, col.name as college_name, col.working_days as college_working_days FROM campus_daily_configs c LEFT JOIN colleges col ON c.college_id = col.id WHERE 1=1";
    let params: any[] = [];

    if (collegeId && collegeId !== "all") {
      query += " AND c.college_id = ?";
      params.push(collegeId);
    }

    if (startDate) {
      query += " AND c.dateStr >= ?";
      params.push(startDate);
    }
    if (endDate) {
      query += " AND c.dateStr <= ?";
      params.push(endDate);
    }

    if (search) {
      query += " AND (c.dateStr LIKE ? OR c.day_type LIKE ? OR c.day_order LIKE ? OR c.notes LIKE ?)";
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern, pattern);
    }

    query += " ORDER BY c.dateStr DESC LIMIT ?";
    params.push(limit);

    const configs = await db.all(query, ...params);

    let day_order_settings: DayOrderSettings | undefined;
    if (collegeId && collegeId !== "all") {
      const cfg = await getCollegeDayOrderConfig(db, collegeId);
      day_order_settings = cfg.settings;
    }

    return NextResponse.json(
      { success: true, configs, ...(day_order_settings ? { day_order_settings } : {}) },
      { headers: noCacheHeaders }
    );
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500, headers: noCacheHeaders });
  }
}

export async function POST(request: Request) {
  // MAIL-H02 Fix: Add authentication check
  const { auth, errorResponse } = await requireAuth(request, {
    allowedRoles: ["admin", "cm", "kam"],
    checkCsrf: true
  });
  if (errorResponse || !auth) return errorResponse;

  try {
    const db = await getDb();
    const body = await request.json();
    const { college_id, dateStr, startDate, endDate, day_type, day_order, notes, session_mode, auto_advance, action } = body;

    // Handle persisting per-college Day Order checkbox preferences
    if (action === "update_day_order_settings") {
      if (!college_id) {
        return NextResponse.json({ success: false, message: "college_id is required" }, { status: 400, headers: noCacheHeaders });
      }
      await ensureMigration("colleges_day_order_settings");
      const current = await getCollegeDayOrderConfig(db, college_id);
      const nextSettings: DayOrderSettings = {
        auto_advance: parseBoolParam(body.auto_advance, current.settings.auto_advance),
        skip_sundays: parseBoolParam(body.skip_sundays, current.settings.skip_sundays),
        cascade_subsequent: parseBoolParam(body.cascade_subsequent, current.settings.cascade_subsequent)
      };
      await db.run(
        "UPDATE colleges SET day_order_settings = ? WHERE id = ?",
        [JSON.stringify(nextSettings), college_id]
      );
      notifyRealtimeEvent({
        domain: "daily_configs",
        action: "updated",
        collegeId: college_id || undefined,
        payload: { day_order_settings: nextSettings }
      });
      return NextResponse.json(
        { success: true, message: "Day order settings saved.", day_order_settings: nextSettings },
        { headers: noCacheHeaders }
      );
    }

    // Handle auto-adapt next week action
    if (action === "auto_adapt_next_week") {
      return await handleAutoAdaptNextWeek(db, body);
    }

    // Handle auto-fill / auto-adapt current week action
    if (action === "auto_fill_current_week" || action === "auto_adapt_current_week") {
      return await handleAutoFillCurrentWeek(db, body);
    }

    // Handle cascade realign action
    if (action === "cascade_realign") {
      return await handleCascadeRealign(db, body);
    }

    const effectiveDayOrder = day_type === "holiday" ? "None" : (day_order || "None");

    if (!college_id || (!dateStr && (!startDate || !endDate)) || !day_type) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }

    // Read-only save preview (CM-workspace C-F3). Same computation, same validation,
    // but the response carries the rows that *would* be written and nothing is
    // persisted — no upsert, no notification, no realtime event.
    const isPreview = body.preview === true || body.preview === "true";

    // Structured department for the rows this request owns. "All Departments"
    // (or an empty value) means campus-wide, which the column stores as NULL.
    const departmentVal = typeof body.department === "string" && body.department.trim() && body.department.trim() !== "All Departments"
      ? body.department.trim()
      : null;

    // Look up campus working days + persisted Day Order preferences
    const { workingDaysCount, settings: savedSettings } = await getCollegeDayOrderConfig(db, college_id);
    const dayOrders = Array.from({ length: workingDaysCount }, (_, idx) => `Day ${idx + 1}`);

    // Build array of dates to process
    const datesToProcess: string[] = [];
    if (startDate && endDate) {
      let cur = parseLocalDate(startDate);
      const end = parseLocalDate(endDate);
      while (cur <= end && datesToProcess.length <= MAX_CONFIG_DATES) {
        datesToProcess.push(getInstitutionDateStr(cur));
        cur.setDate(cur.getDate() + 1);
      }
      if (cur <= end) {
        return NextResponse.json({
          success: false,
          message: `Date range too large: configure at most ${MAX_CONFIG_DATES} days in one request.`
        }, { status: 400 });
      }
    } else if (dateStr) {
      datesToProcess.push(dateStr);
    }

    // Determine initial Day Order index within this campus's working day count
    let initialIndex = dayOrders.indexOf(effectiveDayOrder);
    if (initialIndex === -1 && effectiveDayOrder.startsWith("Day")) {
      const match = effectiveDayOrder.match(/^Day (\d+)$/i);
      if (match) {
        initialIndex = (parseInt(match[1], 10) - 1) % workingDaysCount;
      }
    }

    let dayOrderCounter = initialIndex !== -1 ? initialIndex : 0;

    const sessionModeVal = session_mode || "Offline";
    const notesVal = notes || "";
    const configRows: any[][] = [];
    const dayPlans: { dStr: string; dayType: string; dayOrder: string }[] = [];

    const isExplicitSingleDay = datesToProcess.length === 1;
    const shouldSkipSundays = isExplicitSingleDay
      ? parseBoolParam(body.skip_sundays, false)
      : parseBoolParam(body.skip_sundays, savedSettings.skip_sundays);
    const shouldAutoAdvance = parseBoolParam(auto_advance, savedSettings.auto_advance);

    // Protect official campus holidays during multi-day range saves so they match preview.
    const rangeHolidayMap = new Map<string, string>();
    if (!isExplicitSingleDay && datesToProcess.length > 0) {
      const holPlaceholders = datesToProcess.map(() => "?").join(",");
      const holRows = await db
        .all(
          `SELECT date, title FROM holidays WHERE (college_id = ? OR college_id IS NULL OR college_id = '') AND date IN (${holPlaceholders})`,
          [college_id, ...datesToProcess]
        )
        .catch(() => []);
      holRows.forEach((h: any) => rangeHolidayMap.set(String(h.date), h.title || "Holiday"));
    }

    for (let i = 0; i < datesToProcess.length; i++) {
      const dStr = datesToProcess[i];
      const id = `${college_id}_${dStr}`;
      const dateObj = new Date(dStr + "T00:00:00");
      const isSunday = dateObj.getDay() === 0;
      const isSaturday = dateObj.getDay() === 6;

      let currentDayType = day_type;
      let currentDayOrder = effectiveDayOrder;
      let currentNotesVal = notesVal;

      const isWeekendToSkip = (shouldSkipSundays && isSunday) ||
        (workingDaysCount === 5 && shouldSkipSundays && isSaturday);
      const institutionalHoliday = !isExplicitSingleDay ? rangeHolidayMap.get(dStr) : undefined;

      if (institutionalHoliday) {
        currentDayType = "holiday";
        currentDayOrder = "None";
        currentNotesVal = currentNotesVal || institutionalHoliday;
      } else if (effectiveDayOrder === "None" || effectiveDayOrder === "none") {
        // If explicitly set to None, force None for all dates in range without cycling
        currentDayOrder = "None";
      } else if (day_type === "holiday" || isWeekendToSkip) {
        // Only holidays or auto-skipped weekends get None and DO NOT advance the working day order counter!
        if (isWeekendToSkip && day_type === "working") {
          currentDayType = "holiday";
        }
        currentDayOrder = "None";
      } else if (day_type === "event" || day_type === "exam_day") {
        // Campus Events and Exam Days RETAIN their configured day_order (e.g., Event on Day 3)
        currentDayOrder = (effectiveDayOrder && effectiveDayOrder !== "None") ? effectiveDayOrder : (shouldAutoAdvance && initialIndex !== -1 ? dayOrders[dayOrderCounter % workingDaysCount] : "None");
        if (shouldAutoAdvance && initialIndex !== -1 && currentDayOrder !== "None") {
          dayOrderCounter++;
        }
      } else if (shouldAutoAdvance && initialIndex !== -1) {
        // Continuous next day sequence modulo campus working day count (e.g. Day 1 -> Day 5 on 5-day campus)
        currentDayOrder = dayOrders[dayOrderCounter % workingDaysCount];
        dayOrderCounter++;
      }

      configRows.push([id, college_id, dStr, currentDayType, currentDayOrder, sessionModeVal, currentNotesVal, departmentVal]);
      dayPlans.push({ dStr, dayType: currentDayType, dayOrder: currentDayOrder });
    }

    // Cascade sequence adaptation to subsequent days in the cycle if requested.
    // Supports single-day saves AND range saves (anchored on the last saved date).
    // When editing a single existing record without changing day_type or day_order,
    // skip cascading so note/mode/department edits never disturb future weeks.
    let shouldCascade =
      body.action === "save_and_cascade" ||
      parseBoolParam(body.cascade_subsequent, savedSettings.cascade_subsequent);
    if (shouldCascade && !shouldAutoAdvance && body.action !== "save_and_cascade") {
      shouldCascade = false;
    }
    if (shouldCascade && isExplicitSingleDay && body.action !== "save_and_cascade") {
      const existingSingle = await db
        .get("SELECT day_type, day_order FROM campus_daily_configs WHERE college_id = ? AND dateStr = ?", [college_id, datesToProcess[0]])
        .catch(() => null);
      if (
        existingSingle &&
        existingSingle.day_type === day_type &&
        String(existingSingle.day_order || "None") === String(effectiveDayOrder || "None")
      ) {
        shouldCascade = false;
      }
    }
    let cascadedCount = 0;

    if (shouldCascade && dayPlans.length > 0) {
      const anchorPlan = dayPlans[dayPlans.length - 1];
      const targetDate = anchorPlan.dStr;
      // Multi-week cascade: carry the Day Order sequence forward across 14 subsequent days
      const subsequentDates: string[] = [];
      let curShift = parseLocalDate(targetDate);
      curShift.setDate(curShift.getDate() + 1);
      for (let s = 0; s < 14; s++) {
        subsequentDates.push(getInstitutionDateStr(curShift));
        curShift.setDate(curShift.getDate() + 1);
      }

      if (subsequentDates.length > 0) {
        // Look up latest working Day Order prior to targetDate so holiday pause continues cleanly
        const priorWorkingRow = await db.get(
          "SELECT day_order FROM campus_daily_configs WHERE college_id = ? AND dateStr < ? AND day_order != 'None' AND day_type != 'holiday' ORDER BY dateStr DESC LIMIT 1",
          [college_id, targetDate]
        );

        const subsequentConfigs = await db.all(
          `SELECT * FROM campus_daily_configs WHERE college_id = ? AND dateStr IN (${subsequentDates.map(() => "?").join(",")})`,
          [college_id, ...subsequentDates]
        );

        const cascaded = cascadeRealignCycle(
          targetDate,
          anchorPlan.dayType,
          anchorPlan.dayOrder,
          [
            ...subsequentConfigs,
            { dateStr: targetDate, day_type: anchorPlan.dayType, day_order: anchorPlan.dayOrder },
            ...(priorWorkingRow ? [{ dateStr: "0000-00-00", day_type: "working", day_order: priorWorkingRow.day_order }] : [])
          ],
          workingDaysCount,
          [targetDate, ...subsequentDates],
          priorWorkingRow?.day_order || null,
          shouldSkipSundays
        );

        for (const item of cascaded) {
          if (item.dateStr === targetDate) continue;
          const id = `${college_id}_${item.dateStr}`;
          const existingSub = subsequentConfigs.find((c: any) => c.dateStr === item.dateStr);
          configRows.push([
            id,
            college_id,
            item.dateStr,
            item.dayType,
            item.dayOrder,
            existingSub?.session_mode || "Offline",
            existingSub?.notes || (item.dayType === "holiday" ? "Weekend" : ""),
            existingSub?.department ?? departmentVal
          ]);
          dayPlans.push({ dStr: item.dateStr, dayType: item.dayType, dayOrder: item.dayOrder });
          if (item.modified) cascadedCount++;
        }
      }
    }

    // Preview returns here: the exact rows the save would write, with their old
    // values, and nothing persisted.
    if (isPreview) {
      const previewDates = dayPlans.map(p => p.dStr);
      const placeholders = previewDates.map(() => "?").join(",");
      const existingRows = previewDates.length === 0 ? [] : await db
        .all(
          `SELECT dateStr, day_type, day_order, department FROM campus_daily_configs WHERE college_id = ? AND dateStr IN (${placeholders})`,
          [college_id, ...previewDates]
        )
        .catch(() => []);
      const existingByDate = new Map<string, any>();
      existingRows.forEach((row: any) => existingByDate.set(String(row.dateStr), row));
      const holidayRows = previewDates.length === 0 ? [] : await db
        .all(
          `SELECT date, title FROM holidays WHERE (college_id = ? OR college_id IS NULL OR college_id = '') AND date IN (${placeholders})`,
          [college_id, ...previewDates]
        )
        .catch(() => []);
      const holidayByDate = new Map<string, string>();
      holidayRows.forEach((h: any) => holidayByDate.set(String(h.date), h.title || "Holiday"));

      const inRangeDates = new Set(datesToProcess);
      const cappedPlans = dayPlans.slice(0, MAX_CONFIG_DATES);
      const rows = cappedPlans.map(plan => {
        const existing = existingByDate.get(plan.dStr);
        const dow = parseLocalDate(plan.dStr).getDay();
        const holidayTitle = holidayByDate.get(plan.dStr) || null;
        const oldDayType = existing?.day_type ?? null;
        const oldDayOrder = existing?.day_order ?? null;
        return {
          dateStr: plan.dStr,
          inRange: inRangeDates.has(plan.dStr),
          dayType: plan.dayType,
          dayOrder: plan.dayOrder,
          oldDayType,
          oldDayOrder,
          isNew: !existing,
          changed: !existing || oldDayType !== plan.dayType || String(oldDayOrder || "") !== plan.dayOrder,
          weekendSkipped: plan.dayType === "holiday" && (dow === 0 || dow === 6),
          holidayTitle,
          pinnedHoliday: Boolean(holidayTitle),
          department: (inRangeDates.has(plan.dStr) ? departmentVal : (existing?.department ?? departmentVal)) || null
        };
      });

      return NextResponse.json({
        success: true,
        preview: true,
        wrote: false,
        rows,
        total: dayPlans.length,
        truncated: Math.max(0, dayPlans.length - rows.length),
        cascadedCount
      }, { headers: noCacheHeaders });
    }

    await bulkUpsertDailyConfigs(db, configRows);

    // Dispatch campus-wide notifications and background mobile Web Push for every configured day
    try {
      if (dayPlans.length === 1) {
        const plan = dayPlans[0];
        const displayType = plan.dayType === "holiday" ? "Holiday" : plan.dayType === "event" ? "Event" : plan.dayType === "exam_day" ? "Exam Day" : "Working Day";
        const orderLabel = plan.dayOrder === "None" ? "No Day Order" : plan.dayOrder;
        const title = `Day Order Update: ${plan.dStr} (${orderLabel})`;
        const message = `Day Order for ${plan.dStr} is set as ${orderLabel} (${displayType}) in ${sessionModeVal} mode.${notesVal ? ` Notes: ${notesVal}` : ""}`;
        const notifType = plan.dayType === "holiday" ? "warning" : "info";

        await dispatchSystemNotification(db, {
          roles: ["cm", "mentor", "student", "admin", "kam"],
          collegeId: college_id,
          title,
          message,
          link: `/schedule?date=${plan.dStr}`,
          type: notifType,
          action: "daily_config_updated",
          dedupeKey: `dayconfig:${college_id}:${plan.dStr}`,
          payload: { collegeId: college_id || null, date: plan.dStr, dayOrder: orderLabel, dayType: displayType }
        });
      } else if (dayPlans.length > 1) {
        const first = dayPlans[0];
        const last = dayPlans[dayPlans.length - 1];
        const title = `Campus Schedule Updated (${dayPlans.length} days)`;
        const message = `Campus Day Order schedule from ${first.dStr} to ${last.dStr} has been configured in ${sessionModeVal} mode.${notesVal ? ` Notes: ${notesVal}` : ""}`;

        await dispatchSystemNotification(db, {
          roles: ["cm", "mentor", "student", "admin", "kam"],
          collegeId: college_id,
          title,
          message,
          link: `/schedule?date=${first.dStr}`,
          type: "info",
          action: "daily_config_updated",
          dedupeKey: `dayconfig:${college_id}:${first.dStr}:${last.dStr}`,
          payload: { collegeId: college_id || null, startDate: first.dStr, endDate: last.dStr, configuredDays: dayPlans.length }
        });
      }

      notifyRealtimeEvent({
        domain: "daily_configs",
        action: "updated",
        collegeId: college_id || undefined,
        payload: { count: dayPlans.length }
      });
    } catch (errNotif) {
      console.error("Failed to write daily-config notifications:", errNotif);
    }

    const returnMsg = cascadedCount > 0
      ? `Daily schedule saved and ${cascadedCount} subsequent day(s) re-aligned successfully`
      : "Daily configuration saved successfully";
    return NextResponse.json({ success: true, message: returnMsg, cascadedCount });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["admin", "cm", "kam"] });
    if (errorResponse || !auth) return errorResponse;

    const db = await getDb();
    const { searchParams } = new URL(request.url);

    let bodyData: any = {};
    try {
      if (request.headers.get("content-type")?.includes("application/json")) {
        bodyData = await request.json();
      }
    } catch (_) {}

    const requestedCollegeId = bodyData.college_id || bodyData.collegeId || searchParams.get("college_id") || searchParams.get("collegeId");
    const isSuper = auth.user.isSuperAdmin || auth.user.role === "admin";
    const collegeId = (!isSuper && auth.user.role === "cm" && auth.user.college_id)
      ? auth.user.college_id
      : requestedCollegeId;

    // Multi-delete support (ids or dateStrs)
    const rawIds = bodyData.ids || searchParams.get("ids");
    const ids: string[] = Array.isArray(rawIds)
      ? rawIds.filter(Boolean)
      : (typeof rawIds === "string" ? rawIds.split(",").map((s: string) => s.trim()).filter(Boolean) : []);

    const rawDates = bodyData.dateStrs || searchParams.get("dateStrs");
    const dateStrs: string[] = Array.isArray(rawDates)
      ? rawDates.filter(Boolean)
      : (typeof rawDates === "string" ? rawDates.split(",").map((s: string) => s.trim()).filter(Boolean) : []);

    const id = bodyData.id || searchParams.get("id");
    const dateStr = bodyData.dateStr || searchParams.get("dateStr");
    const startDate = bodyData.startDate || searchParams.get("startDate");
    const endDate = bodyData.endDate || searchParams.get("endDate");

    let deletedCount = 0;

    if (ids.length > 0) {
      for (const chunk of chunkBy(ids, 100)) {
        const placeholders = chunk.map(() => "?").join(",");
        await db.run(`DELETE FROM campus_daily_configs WHERE id IN (${placeholders})`, ...chunk);
      }
      deletedCount += ids.length;
    }

    if (collegeId && dateStrs.length > 0) {
      for (const chunk of chunkBy(dateStrs, 100)) {
        const placeholders = chunk.map(() => "?").join(",");
        await db.run(
          `DELETE FROM campus_daily_configs WHERE college_id = ? AND dateStr IN (${placeholders})`,
          collegeId, ...chunk
        );
      }
      deletedCount += dateStrs.length;
    }

    if (id && !ids.includes(id)) {
      await db.run("DELETE FROM campus_daily_configs WHERE id = ?", id);
      if (collegeId && dateStr) {
        await db.run("DELETE FROM campus_daily_configs WHERE college_id = ? AND dateStr = ?", collegeId, dateStr);
      }
      deletedCount++;
    } else if (collegeId && startDate && endDate) {
      await db.run(
        "DELETE FROM campus_daily_configs WHERE college_id = ? AND dateStr >= ? AND dateStr <= ?",
        collegeId, startDate, endDate
      );
      deletedCount++;
    } else if (collegeId && dateStr && !dateStrs.includes(dateStr)) {
      await db.run("DELETE FROM campus_daily_configs WHERE college_id = ? AND dateStr = ?", collegeId, dateStr);
      deletedCount++;
    } else if (deletedCount === 0) {
      return NextResponse.json({ success: false, message: "Missing id, ids, dateStrs, or (startDate and endDate)" }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      message: deletedCount > 1
        ? `Successfully deleted ${deletedCount} daily configurations.`
        : "Daily configuration deleted successfully."
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
