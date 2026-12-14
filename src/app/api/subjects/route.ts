export const maxDuration = 60;

import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { getDb } from "@/lib/db";
import { requireAuth, Role } from "@/lib/authGuard";
import { ensureMigration } from "@/lib/migrations";

// Subjects and courses are campus configuration — read and written only by
// admin / CM / KAM dashboards. Mentors and students receive them through the
// role-scoped /api/data payload, never from these routes.
const ACADEMIC_CONFIG_ROLES: Role[] = ["admin", "cm", "kam"];

async function requireAcademicConfigAccess(request: Request) {
  return requireAuth(request, { allowedRoles: ACADEMIC_CONFIG_ROLES });
}

// Concurrent-safe, idempotent creation: a subject's identity is its natural
// key (college + department + semester + normalized name), and new rows get a
// deterministic id derived from that key. Simultaneous identical requests
// therefore collide on the PRIMARY KEY (handled with ON CONFLICT DO NOTHING)
// instead of creating duplicates under fresh random ids. Normalized means
// lowercase with spaces/punctuation removed, so "Data Structures" and
// "data-structures" are the same subject.
function normalizeNaturalPart(value: unknown): string {
  return String(value ?? "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "");
}

function subjectNaturalKey(subject: { college_id?: unknown; department?: unknown; semester?: unknown; name?: unknown }): string {
  return [
    normalizeNaturalPart(subject.college_id),
    normalizeNaturalPart(subject.department),
    String(subject.semester ?? "").trim().toLowerCase(),
    normalizeNaturalPart(subject.name),
  ].join("|");
}

function deterministicSubjectId(naturalKey: string): string {
  return `sub_${createHash("sha256").update(naturalKey).digest("hex").slice(0, 16)}`;
}

function isUniqueViolation(error: any): boolean {
  return error?.code === "23505" || /unique constraint|duplicate key/i.test(error?.message || "");
}

export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAcademicConfigAccess(request);
    if (errorResponse) return errorResponse;

    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const collegeId = searchParams.get("collegeId") || searchParams.get("college_id");

    const sql = collegeId 
      ? "SELECT * FROM subjects WHERE college_id = ? ORDER BY department, name LIMIT 5000" 
      : "SELECT * FROM subjects ORDER BY department, name LIMIT 5000";
    const args = collegeId ? [collegeId] : [];

    const subjects = await db.all(sql, ...args);

    return NextResponse.json(
      { success: true, count: subjects.length, subjects },
      { headers: { "Cache-Control": "private, max-age=30" /* login-only data: never let a shared CDN cache it */ } }
    );
  } catch (error: any) {
    console.error("API GET Subjects error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAcademicConfigAccess(request);
    if (errorResponse) return errorResponse;

    const db = await getDb();
    await ensureMigration("schema_alignment_2026_10");
    const body = await request.json();

    // Check if bulk array is provided
    const rawList = Array.isArray(body) ? body : Array.isArray(body.subjects) ? body.subjects : null;

    if (rawList && rawList.length > 0) {
      const rows = rawList.map((item: any) => {
        const { department, semester, name, type, college_id, year, weekly_hours, subject_group, shift } = item;
        if (!department || !semester || !name) return null;

        let calculatedYear = year;
        if (!calculatedYear) {
          calculatedYear = "Year 1";
          if (semester.includes("3") || semester.includes("4")) calculatedYear = "Year 2";
          else if (semester.includes("5") || semester.includes("6")) calculatedYear = "Year 3";
          else if (semester.includes("7") || semester.includes("8")) calculatedYear = "Year 4";
        }

        return {
          id: deterministicSubjectId(subjectNaturalKey({ college_id: college_id || null, department, semester, name })),
          department,
          semester,
          name: name.trim(),
          type: type || "SKILL",
          college_id: college_id || null,
          year: calculatedYear,
          weekly_hours: Number.isFinite(Number(weekly_hours)) && Number(weekly_hours) >= 0 ? parseInt(weekly_hours, 10) : 4,
          subject_group: subject_group || "General",
          shift: shift || "general"
        };
      }).filter(Boolean) as any[];

      if (rows.length === 0) {
        return NextResponse.json({ success: true, count: 0, subjects: [], message: "No valid subjects to create." });
      }

      // Identical rows inside one payload collapse to a single deterministic id.
      const dedupedRows = [...new Map(rows.map((r: any) => [r.id, r])).values()] as any[];

      // Read before writing: one candidate read per distinct college, indexed
      // by id and by natural key. Rows created before deterministic ids existed
      // carry random ids, so the natural-key index is what adopts them on a
      // retry instead of duplicating them.
      const loadExistingSubjects = async () => {
        const byId = new Map<string, any>();
        const byNaturalKey = new Map<string, any>();
        const collegeIds = [...new Set(dedupedRows.map((r: any) => r.college_id || null))];
        try {
          for (const cid of collegeIds) {
            const existingRows = (cid
              ? await db.all("SELECT * FROM subjects WHERE college_id = ?", [cid])
              : await db.all("SELECT * FROM subjects WHERE college_id IS NULL")) || [];
            for (const row of existingRows) {
              byId.set(String(row.id), row);
              byNaturalKey.set(subjectNaturalKey(row), row);
            }
          }
        } catch {
          // Best-effort pre-read: deterministic ids + ON CONFLICT DO NOTHING
          // still make the insert below race-safe for rows created from now on.
        }
        return { byId, byNaturalKey };
      };
      let existingSubjects = await loadExistingSubjects();

      const responseSubjects: any[] = [];
      const rowsToInsert: any[] = [];
      for (const row of dedupedRows) {
        const existing = existingSubjects.byId.get(String(row.id)) || existingSubjects.byNaturalKey.get(subjectNaturalKey(row));
        if (existing) {
          responseSubjects.push(existing);
        } else {
          rowsToInsert.push(row);
          responseSubjects.push(row);
        }
      }
      let createdCount = rowsToInsert.length;

      // Single multi-row INSERT — replaces the N+1 loop that did one round-trip
      // per subject (200 subjects = 200 sequential DB calls).
      const CHUNK = 200; // 200 rows × 10 params = 2000 params per statement, well under PostgreSQL's 65535 limit
      for (let i = 0; i < rowsToInsert.length; i += CHUNK) {
        const chunk = rowsToInsert.slice(i, i + CHUNK);
        const placeholders = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
        const params: any[] = [];
        for (const s of chunk) {
          params.push(s.id, s.department, s.semester, s.name, s.type, s.college_id, s.year, s.weekly_hours, s.subject_group, s.shift);
        }
        try {
          await db.run(
            `INSERT INTO subjects (id, department, semester, name, type, college_id, year, weekly_hours, subject_group, shift)
             VALUES ${placeholders}
             ON CONFLICT (id) DO NOTHING`,
            params
          );
        } catch (insertError: any) {
          if (!isUniqueViolation(insertError)) throw insertError;
          // A concurrent request won the race. Re-read and adopt its rows for
          // this chunk instead of failing the whole bulk import with a 500.
          existingSubjects = await loadExistingSubjects();
          for (const row of chunk) {
            const existing = existingSubjects.byId.get(String(row.id)) || existingSubjects.byNaturalKey.get(subjectNaturalKey(row));
            if (!existing) continue;
            createdCount--;
            const idx = responseSubjects.findIndex((s: any) => s.id === row.id);
            if (idx >= 0) responseSubjects[idx] = existing;
          }
        }
      }

      const payload: any = {
        success: true,
        count: responseSubjects.length,
        subjects: responseSubjects,
        message: `Successfully created ${responseSubjects.length} subjects.`
      };
      if (createdCount === 0 && responseSubjects.length > 0) payload.created = false;
      return NextResponse.json(payload);
    }

    const { department, semester, name, type, college_id, year, weekly_hours, subject_group, shift } = body;

    if (!department || !semester || !name || !type) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }

    let calculatedYear = year;

    if (!calculatedYear) {
      calculatedYear = "Year 1";
      if (semester.includes("3") || semester.includes("4")) calculatedYear = "Year 2";
      else if (semester.includes("5") || semester.includes("6")) calculatedYear = "Year 3";
      else if (semester.includes("7") || semester.includes("8")) calculatedYear = "Year 4";
    }

    const naturalKey = subjectNaturalKey({ college_id: college_id || null, department, semester, name });
    const newId = deterministicSubjectId(naturalKey);
    const weeklyHoursVal = Number.isFinite(Number(weekly_hours)) && Number(weekly_hours) >= 0 ? parseInt(weekly_hours, 10) : 4;
    const shiftVal = shift || "general";

    // Read before writing, by deterministic id AND by natural key, so a retry
    // (or a row created before deterministic ids) returns the existing subject.
    const findExistingSubject = async () => {
      try {
        const byId = await db.get("SELECT * FROM subjects WHERE id = ?", [newId]).catch(() => null);
        if (byId) return byId;
        const byNatural = await db.get(
          `SELECT * FROM subjects
           WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND LOWER(TRIM(department)) = LOWER(TRIM(?)) AND semester = ?
             AND (college_id = ? OR (college_id IS NULL AND ? IS NULL))`,
          [name.trim(), department, semester, college_id || null, college_id || null]
        ).catch(() => null);
        if (byNatural && subjectNaturalKey(byNatural) === naturalKey) return byNatural;
      } catch {
        // Best-effort pre-read; the deterministic-id insert below stays safe.
      }
      return null;
    };
    const preExistingSubject = await findExistingSubject();
    if (preExistingSubject) {
      return NextResponse.json({
        success: true,
        message: "Subject created successfully.",
        created: false,
        subject: preExistingSubject
      });
    }

    let created = true;
    try {
      const insertRes = await db.run(
        `INSERT INTO subjects (id, department, semester, name, type, college_id, year, weekly_hours, subject_group, shift)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
        newId, department, semester, name.trim(), type, college_id || null, calculatedYear, weeklyHoursVal, subject_group || "General", shiftVal
      );
      created = insertRes?.changes !== 0;
    } catch (insertError: any) {
      if (!isUniqueViolation(insertError)) throw insertError;
      created = false;
    }

    if (!created) {
      const existingSubject = await findExistingSubject();
      if (existingSubject) {
        return NextResponse.json({
          success: true,
          message: "Subject created successfully.",
          created: false,
          subject: existingSubject
        });
      }
    }

    return NextResponse.json({
      success: true,
      message: "Subject created successfully.",
      subject: {
        id: newId,
        department,
        semester,
        name: name.trim(),
        type,
        college_id: college_id || null,
        year: calculatedYear,
        weekly_hours: weeklyHoursVal,
        subject_group: subject_group || "General",
        shift: shiftVal
      }
    });
  } catch (error: any) {
    console.error("API POST Subjects error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const { errorResponse } = await requireAcademicConfigAccess(request);
    if (errorResponse) return errorResponse;

    const db = await getDb();
    await ensureMigration("schema_alignment_2026_10");
    const body = await request.json();
    const { id, department, semester, name, type, college_id, year, weekly_hours, subject_group, shift } = body;

    if (!id || !department || !semester || !name || !type) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }

    let calculatedYear = year;

    if (!calculatedYear) {
      calculatedYear = "Year 1";
      if (semester.includes("3") || semester.includes("4")) calculatedYear = "Year 2";
      else if (semester.includes("5") || semester.includes("6")) calculatedYear = "Year 3";
      else if (semester.includes("7") || semester.includes("8")) calculatedYear = "Year 4";
    }

    const weeklyHoursVal = Number.isFinite(Number(weekly_hours)) && Number(weekly_hours) >= 0 ? parseInt(weekly_hours, 10) : 4;
    const shiftVal = shift || "general";

    await db.run(
      `UPDATE subjects SET department = ?, semester = ?, name = ?, type = ?, college_id = ?, year = ?, weekly_hours = ?, subject_group = ?, shift = ? WHERE id = ?`,
      department, semester, name, type, college_id || null, calculatedYear, weeklyHoursVal, subject_group || "General", shiftVal, id
    );

    return NextResponse.json({ success: true, message: "Subject updated successfully." });
  } catch (error: any) {
    console.error("API PUT Subjects error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { errorResponse } = await requireAcademicConfigAccess(request);
    if (errorResponse) return errorResponse;

    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, message: "Missing id" }, { status: 400 });
    }

    // Look up the subject so the slot cascade can be expressed as a subquery.
    // One transaction, and the attendance detach is no longer swallowed: the
    // detach used to fail silently and the following DELETE then died on the
    // foreign key, reporting a mysterious failure with attendance still referencing
    // slots that were about to disappear.
    const subject = await db.get("SELECT name, department FROM subjects WHERE id = ?", id);
    const subjectSlotIds =
      `SELECT s.id FROM slots s WHERE LOWER(s.course) = LOWER(?) AND (LOWER(s.department) = LOWER(?) OR s.department IS NULL OR s.department = '')`;

    await db.transaction(async (tx) => {
      if (subject) {
        await tx.run(`UPDATE student_attendance SET slotId = NULL WHERE slotId IN (${subjectSlotIds})`, subject.name, subject.department);
        await tx.run(`DELETE FROM handover_requests WHERE slotId IN (${subjectSlotIds})`, subject.name, subject.department);
        await tx.run(`DELETE FROM approved_handovers WHERE slotId IN (${subjectSlotIds})`, subject.name, subject.department);
        await tx.run(`DELETE FROM slots WHERE id IN (${subjectSlotIds})`, subject.name, subject.department);
      }
      await tx.run(`DELETE FROM subjects WHERE id = ?`, id);
    });

    return NextResponse.json({ success: true, message: "Subject and all associated slots deleted successfully." });
  } catch (error: any) {
    console.error("API DELETE Subjects error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
