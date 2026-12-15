export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { ensureMigration } from "@/lib/migrations";
import { createHash } from "crypto";

const normKey = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const detId = (prefix: string, parts: unknown[]) =>
  `${prefix}_${createHash("sha256").update(parts.map(normKey).join("\x1f")).digest("hex").slice(0, 16)}`;
import { mapDayOrderToDayName } from "@/lib/utils";

// Accept the UI's 12-hour values and legacy 24-hour values, but never let a
// malformed or inverted window through merely because a client skipped validation.
const clockMinutes = (value: unknown): number | null => {
  const match = String(value ?? "").trim().match(/^(\d{1,2})(?:(?::|\.)(\d{1,2}))?(?::\d{1,2})?\s*(AM|PM)?$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  const suffix = match[3]?.toUpperCase();
  if (!Number.isInteger(minute) || minute > 59) return null;
  if (suffix) {
    if (hour < 1 || hour > 12) return null;
    if (suffix === "PM" && hour < 12) hour += 12;
    if (suffix === "AM" && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  return hour * 60 + minute;
};

async function ensureTable(db: any) {
  // Schema + seed handled by the centralized migration runner (once per process)
  await ensureMigration("sme_availability_table");
  await ensureMigration("sme_availability_seed");
}

export async function GET(req: NextRequest) {
  try {
    const { errorResponse } = await requireAuth(req);
    if (errorResponse) return errorResponse;
    const db = await getDb();
    await ensureTable(db);
    const { searchParams } = new URL(req.url);
    const smeId = searchParams.get("smeId");
    const day = searchParams.get("day");
    const slotType = searchParams.get("slotType");

    let sql = "SELECT * FROM sme_availability WHERE 1=1";
    const params: any[] = [];

    if (smeId) {
      sql += " AND sme_id = ?";
      params.push(smeId);
    }
    if (day) {
      const mapped = mapDayOrderToDayName(day, "");
      const weekdayOrder = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].indexOf(day.toLowerCase().trim()) + 1;
      const dayOrderStr = weekdayOrder > 0 ? `Day ${weekdayOrder}` : day;
      sql += " AND (LOWER(TRIM(day_of_week)) = LOWER(TRIM(?)) OR LOWER(TRIM(day_of_week)) = LOWER(TRIM(?)) OR UPPER(TRIM(day_of_week)) = UPPER(TRIM(?)))";
      params.push(day, mapped || day, dayOrderStr);
    }
    if (slotType) {
      sql += " AND (slot_type = ? OR slot_type = 'both')";
      params.push(slotType);
    }

    sql += " ORDER BY day_of_week, start_time";
    const availability = await db.all(sql, ...params);

    return NextResponse.json({ success: true, availability });
  } catch (error: any) {
    console.error("Error fetching SME availability:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["sme", "cm", "admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    await ensureTable(db);
    const body = await req.json();
    const { smeId, windows, day } = body;

    if (!smeId) {
      return NextResponse.json({ success: false, error: "Missing smeId" }, { status: 400 });
    }
    if (auth!.user.role === "sme" && auth!.user.reference_id !== smeId) {
      return NextResponse.json({ success: false, error: "You can only edit your own availability" }, { status: 403 });
    }

    if (!Array.isArray(windows)) {
      return NextResponse.json({ success: false, error: "windows must be an array; use [] only when deliberately clearing availability" }, { status: 400 });
    }

    if (Array.isArray(windows)) {
      for (let index = 0; index < windows.length; index += 1) {
        const w = windows[index];
        const winDay = day ?? w?.day;
        if (!w || !winDay || !w.startTime || !w.endTime) {
          return NextResponse.json({ success: false, error: `Window ${index + 1} needs a day, start time and end time` }, { status: 400 });
        }
        const start = clockMinutes(w.startTime);
        const end = clockMinutes(w.endTime);
        if (start === null || end === null) {
          return NextResponse.json({ success: false, error: `Window ${index + 1} has an invalid time` }, { status: 400 });
        }
        if (end <= start) {
          return NextResponse.json({ success: false, error: `Window ${index + 1} must end after it starts` }, { status: 400 });
        }
      }
    }

    // Replace-set semantics made atomic and idempotent:
    //  - client-supplied window ids are IGNORED (a stale/forged id from another
    //    SME or day must never be reused); ids are server-generated
    //    deterministically from sme+day+start+end(+type/notes/active, so two
    //    genuinely different windows in the same slot do not collide).
    //  - identical windows within the payload are deduped (first wins).
    //  - DELETE(s)+INSERTs run in ONE transaction, so a failure mid-loop can
    //    no longer leave the SME with no availability.
    const buildRows = (effectiveDay: string | null) => {
      const rows: { id: string; dayOfWeek: string; startTime: any; endTime: any; slotType: string; notes: any; isActive: number }[] = [];
      const seen = new Set<string>();
      for (const w of Array.isArray(windows) ? windows : []) {
        const winDay = effectiveDay ?? w.day;
        if (!winDay || !w.startTime || !w.endTime) continue;
        const sType = w.slotType || w.slot_type || "demo";
        const notes = w.notes || w.customLabel || null;
        const isActive = w.isActive !== undefined ? (w.isActive ? 1 : 0) : 1;
        const dedupeKey = [winDay, w.startTime, w.endTime, sType, notes ?? "", isActive].map(normKey).join("\x1f");
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        rows.push({
          id: detId(`sme_avail_${smeId}`, [winDay, w.startTime, w.endTime, sType, notes ?? "", isActive]),
          dayOfWeek: winDay,
          startTime: w.startTime,
          endTime: w.endTime,
          slotType: sType,
          notes,
          isActive,
        });
      }
      return rows;
    };

    // If a specific day is passed, clear that day's windows (handling both Day Order & Weekday Name) and re-insert
    if (day) {
      const mapped = mapDayOrderToDayName(day, "");
      const weekdayOrder = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].indexOf(day.toLowerCase().trim()) + 1;
      const dayOrderStr = weekdayOrder > 0 ? `Day ${weekdayOrder}` : day;
      const rows = Array.isArray(windows) ? buildRows(day) : [];
      await db.transaction(async (tx) => {
        await tx.run(
          "DELETE FROM sme_availability WHERE sme_id = ? AND (LOWER(TRIM(day_of_week)) = LOWER(TRIM(?)) OR LOWER(TRIM(day_of_week)) = LOWER(TRIM(?)) OR UPPER(TRIM(day_of_week)) = UPPER(TRIM(?)))",
          [smeId, day, mapped || day, dayOrderStr]
        );
        for (const r of rows) {
          await tx.run(
            "INSERT INTO sme_availability (id, sme_id, day_of_week, start_time, end_time, slot_type, notes, is_active, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING",
            [r.id, smeId, r.dayOfWeek, r.startTime, r.endTime, r.slotType, r.notes, r.isActive]
          );
        }
      });
    } else if (Array.isArray(windows)) {
      // Bulk update: Clear all for this SME and re-insert
      const rows = buildRows(null);
      await db.transaction(async (tx) => {
        await tx.run("DELETE FROM sme_availability WHERE sme_id = ?", smeId);
        for (const r of rows) {
          await tx.run(
            "INSERT INTO sme_availability (id, sme_id, day_of_week, start_time, end_time, slot_type, notes, is_active, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT (id) DO NOTHING",
            [r.id, smeId, r.dayOfWeek, r.startTime, r.endTime, r.slotType, r.notes, r.isActive]
          );
        }
      });
    }

    const updated = await db.all("SELECT * FROM sme_availability WHERE sme_id = ? ORDER BY day_of_week, start_time", smeId);
    return NextResponse.json({ success: true, availability: updated });
  } catch (error: any) {
    console.error("Error saving SME availability:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireAuth(req, { allowedRoles: ["sme", "cm", "admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const smeId = searchParams.get("smeId");
    const day = searchParams.get("day");

    if (id) {
      if (auth!.user.role === "sme") {
        await db.run("DELETE FROM sme_availability WHERE id = ? AND sme_id = ?", [id, auth!.user.reference_id]);
      } else {
        await db.run("DELETE FROM sme_availability WHERE id = ?", id);
      }
    } else if (smeId && day) {
      if (auth!.user.role === "sme" && auth!.user.reference_id !== smeId) {
        return NextResponse.json({ success: false, error: "You can only delete your own availability" }, { status: 403 });
      }
      await db.run("DELETE FROM sme_availability WHERE sme_id = ? AND LOWER(day_of_week) = LOWER(?)", smeId, day);
    } else {
      return NextResponse.json({ success: false, error: "Missing id or smeId + day" }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("Error deleting SME availability window:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
