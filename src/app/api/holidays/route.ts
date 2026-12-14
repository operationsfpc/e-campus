export const maxDuration = 60;

import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { getInstitutionDateStr } from "@/lib/localDate";

// Concurrent-safe, idempotent creation: a holiday's identity is its natural
// key (college + normalized title + date + type), and new rows get a
// deterministic id derived from that key. Simultaneous identical requests
// therefore collide on the PRIMARY KEY (handled with ON CONFLICT DO NOTHING)
// instead of creating duplicates under fresh random ids. Normalized means
// lowercase with spaces/punctuation removed.
function normalizeNaturalPart(value: unknown): string {
  return String(value ?? "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "");
}

function datePart(value: unknown): string {
  return value instanceof Date ? getInstitutionDateStr(value) : String(value ?? "").trim();
}

function holidayNaturalKey(holiday: { college_id?: unknown; title?: unknown; date?: unknown; type?: unknown }): string {
  return [
    normalizeNaturalPart(holiday.college_id),
    normalizeNaturalPart(holiday.title),
    datePart(holiday.date),
    normalizeNaturalPart(holiday.type),
  ].join("|");
}

function deterministicHolidayId(naturalKey: string): string {
  return `hol_${createHash("sha256").update(naturalKey).digest("hex").slice(0, 16)}`;
}

function isUniqueViolation(error: any): boolean {
  return error?.code === "23505" || /unique constraint|duplicate key/i.test(error?.message || "");
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const { title, date, type, college_id } = body;

    if (!title || !date || !type) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }

    const naturalKey = holidayNaturalKey({ college_id: college_id || null, title, date, type });
    const newId = deterministicHolidayId(naturalKey);

    // Read before writing, by deterministic id AND by natural key, so a retry
    // (or a row created before deterministic ids) returns the existing holiday.
    const findExistingHoliday = async () => {
      try {
        const byId = await db.get("SELECT * FROM holidays WHERE id = ?", [newId]).catch(() => null);
        if (byId) return byId;
        const byNatural = await db.get(
          `SELECT * FROM holidays
           WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) AND date = ? AND LOWER(TRIM(type)) = LOWER(TRIM(?))
             AND (college_id = ? OR (college_id IS NULL AND ? IS NULL))`,
          [title, datePart(date), type, college_id || null, college_id || null]
        ).catch(() => null);
        if (byNatural && holidayNaturalKey(byNatural) === naturalKey) return byNatural;
      } catch {
        // Best-effort pre-read; the deterministic-id insert below stays safe.
      }
      return null;
    };
    const preExistingHoliday = await findExistingHoliday();
    if (preExistingHoliday) {
      return NextResponse.json({ success: true, message: "Holiday added successfully.", created: false, id: preExistingHoliday.id, holiday: preExistingHoliday });
    }

    let created = true;
    try {
      const insertRes = await db.run(
        `INSERT INTO holidays (id, title, date, type, college_id)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
        [newId, title, date, type, college_id || null]
      );
      created = insertRes?.changes !== 0;
    } catch (insertError: any) {
      if (!isUniqueViolation(insertError)) throw insertError;
      created = false;
    }

    if (!created) {
      const existingHoliday = await findExistingHoliday();
      if (existingHoliday) {
        return NextResponse.json({ success: true, message: "Holiday added successfully.", created: false, id: existingHoliday.id, holiday: existingHoliday });
      }
    }

    return NextResponse.json({ success: true, message: "Holiday added successfully.", id: newId });
  } catch (error: any) {
    console.error("API POST Holidays error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const body = await request.json();
    const { id, title, date, type, college_id } = body;

    if (!id || !title || !date || !type) {
      return NextResponse.json({ success: false, message: "Missing required fields for update" }, { status: 400 });
    }

    await db.run(
      `UPDATE holidays SET title = ?, date = ?, type = ?, college_id = ? WHERE id = ?`,
      [title, date, type, college_id || null, id]
    );

    return NextResponse.json({ success: true, message: "Holiday updated successfully." });
  } catch (error: any) {
    console.error("API PUT Holidays error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, message: "ID is required" }, { status: 400 });
    }

    await db.run("DELETE FROM holidays WHERE id = ?", [id]);

    return NextResponse.json({ success: true, message: "Holiday deleted successfully." });
  } catch (error: any) {
    console.error("API DELETE Holidays error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
