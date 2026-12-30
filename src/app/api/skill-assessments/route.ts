export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { normalizeRole, requireAuth, Role } from "@/lib/authGuard";
import { generateId } from "@/lib/id";
import { ensureMigration } from "@/lib/migrations";
import {
  AssessmentStudentCandidate,
  normalizeAssessmentDate,
  normalizeAssessmentUrl,
  parseCandidateScore,
  validateSkillAssessmentRows,
} from "@/lib/skillAssessmentImport";

const READ_ROLES: Role[] = ["mentor", "cm", "kam", "admin", "student"];
const WRITE_ROLES: Role[] = ["mentor", "cm", "kam", "admin"];

function chunkList<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function collapseSpaces(val: unknown): string {
  return String(val ?? "").trim().replace(/\s+/g, " ");
}

function resolveCollegeId(authUser: { role: Role; college_id?: string | null }, requested?: string | null): string | null {
  const role = normalizeRole(authUser.role);
  if (role === "mentor" || role === "cm" || role === "student") {
    return authUser.college_id || requested || null;
  }
  return (requested && requested.trim()) || authUser.college_id || null;
}

export async function GET(request: Request) {
  const { auth, errorResponse } = await requireAuth(request, { allowedRoles: READ_ROLES });
  if (errorResponse || !auth) {
    return errorResponse || NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    await ensureMigration("skill_assessments_table");
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const collegeId = resolveCollegeId(auth.user, searchParams.get("collegeId"));
    const department = collapseSpaces(searchParams.get("department"));
    const semester = collapseSpaces(searchParams.get("semester"));
    const section = collapseSpaces(searchParams.get("section"));
    const subject = collapseSpaces(searchParams.get("subject"));
    const testName = collapseSpaces(searchParams.get("testName"));
    const classGroup = collapseSpaces(searchParams.get("classGroup"));
    const weekRaw = searchParams.get("weekNumber");
    const role = normalizeRole(auth.user.role);

    const conditions: string[] = [];
    const params: any[] = [];

    if (collegeId) {
      conditions.push("college_id = ?");
      params.push(collegeId);
    } else if (role !== "admin" && role !== "kam") {
      return NextResponse.json({ success: true, assessments: [], testNames: [] });
    }

    if (role === "student") {
      const selfId = auth.user.reference_id || auth.user.id;
      conditions.push("student_id = ?");
      params.push(selfId);
    }
    if (department && department.toUpperCase() !== "ALL") {
      conditions.push("LOWER(TRIM(department)) = LOWER(TRIM(?))");
      params.push(department);
    }
    if (semester && semester.toUpperCase() !== "ALL") {
      conditions.push("LOWER(TRIM(COALESCE(semester, ''))) = LOWER(TRIM(?))");
      params.push(semester);
    }
    if (section && section.toUpperCase() !== "ALL") {
      conditions.push("LOWER(TRIM(COALESCE(section, ''))) = LOWER(TRIM(?))");
      params.push(section);
    }
    if (subject && subject.toUpperCase() !== "ALL") {
      conditions.push("LOWER(TRIM(subject)) = LOWER(TRIM(?))");
      params.push(subject);
    }
    if (classGroup && classGroup.toUpperCase() !== "ALL") {
      conditions.push("LOWER(TRIM(class_group)) = LOWER(TRIM(?))");
      params.push(classGroup);
    }
    if (testName && testName.toUpperCase() !== "ALL") {
      conditions.push("LOWER(TRIM(test_name)) = LOWER(TRIM(?))");
      params.push(testName);
    }
    if (weekRaw && weekRaw !== "all") {
      const wk = parseInt(weekRaw, 10);
      if (Number.isInteger(wk) && wk >= 1 && wk <= 15) {
        conditions.push("week_number = ?");
        params.push(wk);
      }
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const rows = await db.all(
      `SELECT id, college_id, student_id, student_name, student_email, roll_number,
              class_group, department, semester, section, subject, week_number,
              test_name, test_start_date, test_link, candidate_score, graded_by,
              created_at, updated_at
       FROM skill_assessments
       ${where}
       ORDER BY COALESCE(test_start_date, '') DESC, LOWER(COALESCE(test_name, '')) ASC, LOWER(COALESCE(roll_number, '')) ASC, LOWER(COALESCE(student_name, '')) ASC`,
      params
    );

    const testNames = Array.from(
      new Set((rows as any[]).map((r) => collapseSpaces(r.test_name)).filter(Boolean))
    );

    return NextResponse.json({ success: true, assessments: rows, testNames });
  } catch (error: any) {
    console.error("API GET skill-assessments error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to load skill assessments." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const { auth, errorResponse } = await requireAuth(request, { allowedRoles: WRITE_ROLES });
  if (errorResponse || !auth) {
    return errorResponse || NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    await ensureMigration("skill_assessments_table");
    const db = await getDb();
    const body = await request.json();
    const action = body?.action || "bulk_import";
    const collegeId = resolveCollegeId(auth.user, body?.collegeId);

    if (!collegeId) {
      return NextResponse.json(
        { success: false, message: "Unable to resolve campus (college_id) for this account." },
        { status: 400 }
      );
    }

    const department = collapseSpaces(body?.department);
    const semester = collapseSpaces(body?.semester);
    const section = collapseSpaces(body?.section).toUpperCase();
    const fallbackSubject = collapseSpaces(body?.subject) || "Skill Assessment";
    const fallbackClassGroup =
      collapseSpaces(body?.classGroup) ||
      [department, semester, section].filter(Boolean).join(" - ") ||
      "General";
    const weekNumberDefault =
      body?.weekNumber !== undefined && body?.weekNumber !== null && body?.weekNumber !== "" && body?.weekNumber !== "all"
        ? parseInt(String(body.weekNumber), 10)
        : null;
    const gradedBy = auth.user.reference_id || auth.user.id || "";

    if (action === "save_entry") {
      const studentId = collapseSpaces(body?.studentId);
      const testName = collapseSpaces(body?.testName);
      if (!studentId || !testName) {
        return NextResponse.json(
          { success: false, message: "studentId and testName are required." },
          { status: 400 }
        );
      }

      const student = await db.get(
        `SELECT id, name, email, register_number, roll_number, department, semester, section,
                COALESCE(classgroup, classGroup, '') AS classgroup
         FROM students
         WHERE id = ? AND college_id = ?`,
        [studentId, collegeId]
      );
      if (!student) {
        return NextResponse.json(
          { success: false, message: "Student not found in your campus." },
          { status: 404 }
        );
      }

      const dCheck = normalizeAssessmentDate(body?.testStartDate);
      if (dCheck.error) {
        return NextResponse.json({ success: false, message: dCheck.error }, { status: 400 });
      }
      const lCheck = normalizeAssessmentUrl(body?.testLink);
      if (lCheck.error) {
        return NextResponse.json({ success: false, message: lCheck.error }, { status: 400 });
      }
      const sCheck = parseCandidateScore(body?.candidateScore);
      if (sCheck.error) {
        return NextResponse.json({ success: false, message: sCheck.error }, { status: 400 });
      }

      const rowSubject = collapseSpaces(body?.subject) || fallbackSubject;
      const rowClassGroup = collapseSpaces(body?.classGroup) || student.classgroup || fallbackClassGroup;
      const rowDept = department || collapseSpaces(student.department) || "General";
      const rowSem = semester || collapseSpaces(student.semester) || null;
      const rowSec = section || collapseSpaces(student.section).toUpperCase() || null;
      const now = new Date().toISOString();

      await db.run(
        `INSERT INTO skill_assessments (
          id, college_id, student_id, student_name, student_email, roll_number,
          class_group, department, semester, section, subject, week_number,
          test_name, test_start_date, test_link, candidate_score, graded_by, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (student_id, class_group, subject, test_name) DO UPDATE SET
          student_name = excluded.student_name,
          student_email = excluded.student_email,
          roll_number = excluded.roll_number,
          test_start_date = COALESCE(excluded.test_start_date, skill_assessments.test_start_date),
          test_link = COALESCE(excluded.test_link, skill_assessments.test_link),
          candidate_score = CASE WHEN excluded.candidate_score IS NOT NULL THEN excluded.candidate_score ELSE skill_assessments.candidate_score END,
          week_number = COALESCE(excluded.week_number, skill_assessments.week_number),
          graded_by = excluded.graded_by,
          updated_at = excluded.updated_at`,
        [
          generateId("ska"),
          collegeId,
          student.id,
          student.name || null,
          student.email || null,
          student.register_number || student.roll_number || student.id,
          rowClassGroup,
          rowDept,
          rowSem,
          rowSec,
          rowSubject,
          Number.isInteger(weekNumberDefault) ? weekNumberDefault : null,
          testName,
          dCheck.value,
          lCheck.value,
          sCheck.value,
          gradedBy,
          now,
        ]
      );

      const saved = await db.get(
        `SELECT * FROM skill_assessments
         WHERE student_id = ? AND class_group = ? AND subject = ? AND test_name = ?`,
        [student.id, rowClassGroup, rowSubject, testName]
      );
      return NextResponse.json({ success: true, assessment: saved });
    }

    if (action === "bulk_import") {
      const rawRows = Array.isArray(body?.rows) ? body.rows : [];
      if (rawRows.length === 0) {
        return NextResponse.json(
          { success: false, message: "No rows provided for import." },
          { status: 400 }
        );
      }
      if (rawRows.length > 2000) {
        return NextResponse.json(
          { success: false, message: "Please import at most 2,000 rows per file." },
          { status: 400 }
        );
      }

      const studentRows = (await db.all(
        `SELECT id, name, email, register_number, roll_number, department, semester, section, status,
                COALESCE(classgroup, classGroup, '') AS classgroup
         FROM students
         WHERE college_id = ?`,
        [collegeId]
      )) as (AssessmentStudentCandidate & { section?: string | null; classgroup?: string | null })[];

      const studentById = new Map(studentRows.map((s) => [s.id, s]));

      const validated = validateSkillAssessmentRows(rawRows, studentRows, {
        defaultTestName: body?.defaultTestName,
        defaultTestStartDate: body?.defaultTestStartDate,
        defaultTestLink: body?.defaultTestLink,
        defaultSubject: fallbackSubject,
        defaultWeekNumber: Number.isInteger(weekNumberDefault) ? weekNumberDefault : null,
      });

      const errors: { rowIndex: number; studentName: string; roll: string; email: string; errors: string[] }[] = [];
      const deduped = new Map<string, any[]>();
      const now = new Date().toISOString();

      for (const row of validated) {
        if (row.errors.length > 0 || !row.studentId) {
          errors.push({
            rowIndex: row.rowIndex,
            studentName: row.studentName,
            roll: row.roll,
            email: row.email,
            errors: row.errors,
          });
          continue;
        }
        const st = studentById.get(row.studentId);
        if (!st) {
          errors.push({
            rowIndex: row.rowIndex,
            studentName: row.studentName,
            roll: row.roll,
            email: row.email,
            errors: ["Resolved student not found in campus"],
          });
          continue;
        }

        const rowSubject = collapseSpaces(row.subject) || fallbackSubject;
        const rowTestName = collapseSpaces(row.testName);
        const rowClassGroup = collapseSpaces(fallbackClassGroup) || collapseSpaces(st.classgroup) || "General";
        const rowDept = department || collapseSpaces(st.department) || "General";
        const rowSem = semester || collapseSpaces(st.semester) || null;
        const rowSec = section || collapseSpaces(st.section).toUpperCase() || null;

        const key = `${st.id}|${rowClassGroup.toLowerCase()}|${rowSubject.toLowerCase()}|${rowTestName.toLowerCase()}`;
        deduped.set(key, [
          generateId("ska"),
          collegeId,
          st.id,
          st.name || row.studentName || null,
          st.email || row.email || null,
          st.register_number || st.roll_number || row.roll || st.id,
          rowClassGroup,
          rowDept,
          rowSem,
          rowSec,
          rowSubject,
          row.weekNumber,
          rowTestName,
          row.testStartDate,
          row.testLink,
          row.candidateScore,
          gradedBy,
          now,
        ]);
      }

      const toWrite = Array.from(deduped.values());
      if (toWrite.length === 0) {
        return NextResponse.json(
          {
            success: false,
            message: "No valid rows to import. Please check the errors and try again.",
            importedCount: 0,
            errorCount: errors.length,
            errors,
          },
          { status: 400 }
        );
      }

      await db.transaction(async (tx) => {
        for (const chunk of chunkList(toWrite, 100)) {
          const placeholders = chunk
            .map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .join(", ");
          await tx.run(
            `INSERT INTO skill_assessments (
              id, college_id, student_id, student_name, student_email, roll_number,
              class_group, department, semester, section, subject, week_number,
              test_name, test_start_date, test_link, candidate_score, graded_by, updated_at
            ) VALUES ${placeholders}
            ON CONFLICT (student_id, class_group, subject, test_name) DO UPDATE SET
              student_name = excluded.student_name,
              student_email = excluded.student_email,
              roll_number = excluded.roll_number,
              department = excluded.department,
              semester = COALESCE(excluded.semester, skill_assessments.semester),
              section = COALESCE(excluded.section, skill_assessments.section),
              week_number = COALESCE(excluded.week_number, skill_assessments.week_number),
              test_start_date = COALESCE(excluded.test_start_date, skill_assessments.test_start_date),
              test_link = COALESCE(excluded.test_link, skill_assessments.test_link),
              candidate_score = CASE WHEN excluded.candidate_score IS NOT NULL THEN excluded.candidate_score ELSE skill_assessments.candidate_score END,
              graded_by = excluded.graded_by,
              updated_at = excluded.updated_at`,
            ...chunk.flat()
          );
        }
      });

      return NextResponse.json({
        success: true,
        message: `Imported ${toWrite.length} skill assessment record${toWrite.length === 1 ? "" : "s"}${errors.length > 0 ? ` (${errors.length} skipped with errors)` : ""}.`,
        importedCount: toWrite.length,
        errorCount: errors.length,
        errors,
      });
    }

    return NextResponse.json({ success: false, message: "Invalid action." }, { status: 400 });
  } catch (error: any) {
    console.error("API POST skill-assessments error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to import skill assessments." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const { auth, errorResponse } = await requireAuth(request, { allowedRoles: WRITE_ROLES });
  if (errorResponse || !auth) {
    return errorResponse || NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    await ensureMigration("skill_assessments_table");
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = collapseSpaces(searchParams.get("id"));
    if (!id) {
      return NextResponse.json({ success: false, message: "Assessment id is required." }, { status: 400 });
    }

    const collegeId = resolveCollegeId(auth.user, searchParams.get("collegeId"));
    const result = collegeId
      ? await db.run("DELETE FROM skill_assessments WHERE id = ? AND college_id = ?", [id, collegeId])
      : await db.run("DELETE FROM skill_assessments WHERE id = ?", [id]);

    if (!result?.changes) {
      return NextResponse.json({ success: false, message: "Assessment record not found." }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("API DELETE skill-assessments error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to delete skill assessment." },
      { status: 500 }
    );
  }
}
