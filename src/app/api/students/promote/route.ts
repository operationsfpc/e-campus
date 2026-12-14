export const maxDuration = 60;

import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { generateId } from "@/lib/id";
import { canActOnCollege } from "@/lib/requestScope";
import { ensureMigration } from "@/lib/migrations";
import {
  buildCanonicalCohortGroup,
  matchCanonicalCourse,
  parseCohort,
  resolveRecordSection,
} from "@/lib/utils";
import { cacheDel } from "@/lib/simpleCache";

function parseSemesterNumber(val?: unknown): number | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  const m = s.match(/(\d+)/);
  if (m) {
    const n = parseInt(m[1], 10);
    return n >= 1 && n <= 10 ? n : null;
  }
  const roman: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
  const rm = s.toLowerCase().match(/\b(x|ix|viii|vii|vi|iv|v|iii|ii|i)\b/);
  return rm ? roman[rm[1]] || null : null;
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, {
      allowedRoles: ["admin", "cm"],
      checkCsrf: true,
    });
    if (errorResponse) return errorResponse;

    await ensureMigration("semester_date_configs_10_and_promotion_history").catch(() => {});
    const db = await getDb();
    const body = await request.json();

    const collegeId = String(body.college_id || auth?.user?.college_id || "").trim();
    const courseId = String(body.course_id || "").trim();
    const courseNameInput = String(body.course_name || "").trim();
    const fromSemRaw = body.from_semester;
    const toSemRaw = body.to_semester;
    const academicYear = String(body.academic_year || "").trim();
    const graduateAction = Boolean(body.graduate) || String(toSemRaw || "").toUpperCase() === "GRADUATED";
    const rawIds: string[] = Array.isArray(body.student_ids)
      ? Array.from(new Set(body.student_ids.map((v: any) => String(v || "").trim()).filter(Boolean)))
      : [];

    if (!collegeId) {
      return NextResponse.json({ success: false, message: "college_id is required." }, { status: 400 });
    }
    if (auth?.user && !(await canActOnCollege(db, auth.user, collegeId))) {
      return NextResponse.json(
        { success: false, message: "Unauthorized: You can only promote students in your assigned campus." },
        { status: 403 }
      );
    }
    if (!courseId && !courseNameInput) {
      return NextResponse.json({ success: false, message: "Select a course/batch to promote." }, { status: 400 });
    }
    if (rawIds.length === 0) {
      return NextResponse.json({ success: false, message: "Select at least one student to promote." }, { status: 400 });
    }
    if (rawIds.length > 500) {
      return NextResponse.json(
        { success: false, message: `Promote at most 500 students per batch (${rawIds.length} selected).` },
        { status: 400 }
      );
    }

    const fromSemNum = parseSemesterNumber(fromSemRaw);
    if (!fromSemNum) {
      return NextResponse.json({ success: false, message: "Valid source semester (1–10) is required." }, { status: 400 });
    }

    const campusCourses = await db.all(
      "SELECT id, name, code, college_id, years, sections, default_shift FROM courses WHERE college_id = ? OR college_id IS NULL",
      collegeId
    );
    const courseRow =
      (courseId ? campusCourses.find((c: any) => c.id === courseId) : null) ||
      (courseNameInput ? matchCanonicalCourse(courseNameInput, campusCourses) : null);

    if (!courseRow) {
      return NextResponse.json({ success: false, message: "Course not found for this campus." }, { status: 404 });
    }

    const maxSemesters = Math.min(Math.max(Number(courseRow.years || 3), 1), 5) * 2;
    let toSemNum: number | null = null;
    if (!graduateAction) {
      toSemNum = parseSemesterNumber(toSemRaw) ?? (fromSemNum + 1);
      if (!toSemNum || toSemNum < 1 || toSemNum > maxSemesters) {
        return NextResponse.json(
          {
            success: false,
            message: `${courseRow.name} has ${maxSemesters} semesters. Choose graduation for Semester ${fromSemNum} students.`
          },
          { status: 400 }
        );
      }
      if (toSemNum === fromSemNum) {
        return NextResponse.json(
          { success: false, message: "Target semester must be different from the current semester." },
          { status: 400 }
        );
      }
    } else if (fromSemNum < maxSemesters) {
      return NextResponse.json(
        {
          success: false,
          message: `Only final-semester (Semester ${maxSemesters}) students can be marked as Graduated.`
        },
        { status: 400 }
      );
    }

    const placeholders = rawIds.map(() => "?").join(",");
    const candidateRows = await db.all(
      `SELECT id, name, college_id, department, semester, shift, section, status, classGroup, classgroup
       FROM students
       WHERE id IN (${placeholders})`,
      ...rawIds
    );

    if (candidateRows.length === 0) {
      return NextResponse.json({ success: false, message: "No matching student records found." }, { status: 404 });
    }

    const updates: Array<{
      id: string;
      name: string;
      fromSemester: string;
      toSemester: string;
      fromClassGroup: string;
      toClassGroup: string;
      section: string;
      shift: string;
      nextStatus: string;
      outcome: "promoted" | "graduated";
    }> = [];

    for (const row of candidateRows) {
      if (row.college_id && row.college_id !== collegeId) {
        return NextResponse.json(
          { success: false, message: `Student "${row.name}" belongs to another campus.` },
          { status: 403 }
        );
      }
      if (String(row.status || "").trim().toLowerCase() === "graduated") {
        continue;
      }

      const rawCg = String(row.classGroup || row.classgroup || "").trim();
      const rowSemNum = parseSemesterNumber(row.semester) || parseCohort(rawCg).semester;
      if (rowSemNum !== fromSemNum) {
        return NextResponse.json(
          {
            success: false,
            message: `Student "${row.name}" is currently in Semester ${rowSemNum || "?"}, not Semester ${fromSemNum}.`
          },
          { status: 409 }
        );
      }

      const preservedSection = resolveRecordSection({
        section: row.section,
        classGroup: rawCg
      });
      const preservedShiftRaw = String(row.shift || "").trim();
      const shiftNormalized = /shift[\s_]*1/i.test(preservedShiftRaw) || /shift[\s_]*1/i.test(rawCg)
        ? "Shift 1"
        : /shift[\s_]*2/i.test(preservedShiftRaw) || /shift[\s_]*2/i.test(rawCg)
          ? "Shift 2"
          : (preservedShiftRaw || "General");

      const fromSemesterLabel = String(row.semester || `Semester ${fromSemNum}`).trim();
      if (graduateAction) {
        updates.push({
          id: row.id,
          name: row.name,
          fromSemester: fromSemesterLabel,
          toSemester: "Graduated",
          fromClassGroup: rawCg,
          toClassGroup: rawCg,
          section: preservedSection,
          shift: shiftNormalized,
          nextStatus: "Graduated",
          outcome: "graduated",
        });
      } else {
        const toSemesterLabel = `Semester ${toSemNum}`;
        const toClassGroup = buildCanonicalCohortGroup({
          courseName: courseRow.name,
          semesterNumber: toSemNum!,
          shift: shiftNormalized,
          section: preservedSection,
        });
        updates.push({
          id: row.id,
          name: row.name,
          fromSemester: fromSemesterLabel,
          toSemester: toSemesterLabel,
          fromClassGroup: rawCg,
          toClassGroup,
          section: preservedSection,
          shift: shiftNormalized,
          nextStatus: "Active",
          outcome: "promoted",
        });
      }
    }

    if (updates.length === 0) {
      return NextResponse.json(
        { success: false, message: "No eligible active students to promote." },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const actorName = auth?.user?.name || auth?.user?.email || "Campus Manager";
    const actorRole = auth?.user?.role || "cm";

    await db.transaction(async (tx) => {
      for (const u of updates) {
        if (u.outcome === "graduated") {
          await tx.run(
            `UPDATE students SET status = 'Graduated', updated_at = ? WHERE id = ?`,
            nowIso,
            u.id
          );
        } else {
          await tx.run(
            `UPDATE students SET
              department = ?,
              semester = ?,
              classGroup = ?,
              section = ?,
              shift = ?,
              status = 'Active',
              updated_at = ?
            WHERE id = ?`,
            courseRow.name,
            u.toSemester,
            u.toClassGroup,
            u.section || null,
            u.shift,
            nowIso,
            u.id
          );
        }

        // Deterministic history id from the transition itself: a simultaneous
        // double-promote folds onto one history row (the student UPDATE sets the
        // same target values either way) instead of recording the move twice.
        await tx.run(
          `INSERT INTO student_semester_history
           (id, student_id, college_id, course_id, from_semester, to_semester, from_class_group, to_class_group, academic_year, outcome, promoted_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`,
          `SEMHIST_${createHash("sha256")
            .update([u.id, collegeId, courseRow.id, u.fromSemester, u.toSemester, u.fromClassGroup, u.toClassGroup, academicYear || "", u.outcome].join("|"))
            .digest("hex")
            .slice(0, 16)}`,
          u.id,
          collegeId,
          courseRow.id,
          u.fromSemester,
          u.toSemester,
          u.fromClassGroup,
          u.toClassGroup,
          academicYear || null,
          u.outcome,
          auth?.user?.id || actorName
        );
      }

      const desc = graduateAction
        ? `Marked ${updates.length} student(s) in ${courseRow.name} (${fromSemNum ? `Semester ${fromSemNum}` : ""}) as Graduated`
        : `Promoted ${updates.length} student(s) in ${courseRow.name} from Semester ${fromSemNum} to Semester ${toSemNum}`;
      await tx.run(
        `INSERT INTO audit_logs (id, type, description, actorName, actorRole, timestamp) VALUES (?, 'semester_promotion', ?, ?, ?, ?)`,
        generateId("AUDIT"),
        desc,
        actorName,
        actorRole,
        nowIso
      );
    });

    cacheDel("slots:");

    const targetLabel = graduateAction ? "Graduated" : `Semester ${toSemNum}`;
    return NextResponse.json({
      success: true,
      outcome: graduateAction ? "graduated" : "promoted",
      count: updates.length,
      skippedCount: rawIds.length - updates.length,
      message: graduateAction
        ? `${updates.length} student(s) marked as Graduated.`
        : `${updates.length} student(s) moved from Semester ${fromSemNum} to ${targetLabel}.`,
      updates,
    });
  } catch (error: any) {
    console.error("POST /api/students/promote error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to promote students." },
      { status: 500 }
    );
  }
}
