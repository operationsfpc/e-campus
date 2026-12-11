export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { ensureMigration } from "@/lib/migrations";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ACADEMIC_YEAR = /^\d{4}-\d{4}$/;

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() + 1 === m &&
    parsed.getUTCDate() === d
  );
}

function canManageCollege(user: { role: string; college_id?: string | null; isSuperAdmin: boolean }, collegeId: string) {
  if (user.isSuperAdmin || user.role === "admin") return true;
  return user.role === "cm" && Boolean(user.college_id) && String(user.college_id) === collegeId;
}

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["cm", "admin"] });
    if (errorResponse) return errorResponse;
    const collegeId = new URL(request.url).searchParams.get("college_id")?.trim() || "";
    if (!collegeId || !canManageCollege(auth!.user, collegeId)) {
      return NextResponse.json({ success: false, message: "You cannot view settings for this campus." }, { status: 403 });
    }

    await ensureMigration("semester_date_configurations");
    await ensureMigration("semester_date_configs_10_and_promotion_history").catch(() => {});
    const db = await getDb();
    const [courses, configurations] = await Promise.all([
      db.all(
        `SELECT id, name, COALESCE(years, 3) AS years FROM courses
         WHERE college_id = ? AND COALESCE(status, 'Active') <> 'Inactive'
         ORDER BY name ASC`,
        [collegeId]
      ),
      db.all(
        `SELECT id, college_id, course_id, semester, academic_year, start_date, end_date, updated_at
         FROM semester_date_configs WHERE college_id = ? ORDER BY academic_year DESC, course_id, semester`,
        [collegeId]
      ),
    ]);

    return NextResponse.json({ success: true, courses, configurations });
  } catch (error: any) {
    console.error("GET /api/semester-dates error:", error);
    return NextResponse.json({ success: false, message: "Could not load semester dates." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["cm", "admin"] });
    if (errorResponse) return errorResponse;
    await ensureMigration("semester_date_configurations");
    await ensureMigration("semester_date_configs_10_and_promotion_history").catch(() => {});
    const body = await request.json();
    const collegeId = String(body.college_id || "").trim();
    const courseId = String(body.course_id || "").trim();
    const semester = Number(body.semester);
    const academicYear = String(body.academic_year || "").trim();
    const startDate = body.start_date;
    const endDate = body.end_date;

    if (!collegeId || !courseId || !Number.isInteger(semester) || semester < 1 || semester > 10 ||
        !ACADEMIC_YEAR.test(academicYear) || !isValidDate(startDate) || !isValidDate(endDate) || endDate < startDate) {
      return NextResponse.json({ success: false, message: "Choose a course, semester, academic year, and valid ordered start/end dates." }, { status: 400 });
    }
    if (Number(academicYear.slice(5)) !== Number(academicYear.slice(0, 4)) + 1) {
      return NextResponse.json({ success: false, message: "Academic year must use consecutive years, such as 2026-2027." }, { status: 400 });
    }
    if (!canManageCollege(auth!.user, collegeId)) {
      return NextResponse.json({ success: false, message: "You cannot edit settings for this campus." }, { status: 403 });
    }

    const db = await getDb();
    const course = await db.get(
      "SELECT id, COALESCE(years, 3) AS years FROM courses WHERE id = ? AND college_id = ?",
      [courseId, collegeId]
    );
    if (!course) return NextResponse.json({ success: false, message: "Selected course does not belong to this campus." }, { status: 404 });
    const semesterLimit = Math.min(Math.max(Number(course.years || 3), 1), 5) * 2;
    if (semester > semesterLimit) {
      return NextResponse.json({ success: false, message: `This course has ${semesterLimit} semesters.` }, { status: 400 });
    }

    const id = `${collegeId}:${courseId}:S${semester}:${academicYear}`;
    await db.run(
      `INSERT INTO semester_date_configs
       (id, college_id, course_id, semester, academic_year, start_date, end_date, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT (college_id, course_id, semester, academic_year) DO UPDATE SET
         start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date,
         updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [id, collegeId, courseId, semester, academicYear, startDate, endDate, auth!.user.id]
    );
    return NextResponse.json({ success: true, message: "Semester dates saved." });
  } catch (error: any) {
    console.error("POST /api/semester-dates error:", error);
    return NextResponse.json({ success: false, message: "Could not save semester dates." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["cm", "admin"] });
    if (errorResponse) return errorResponse;
    await ensureMigration("semester_date_configurations");
    const body = await request.json();
    const collegeId = String(body.college_id || "").trim();
    const courseId = String(body.course_id || "").trim();
    const semester = Number(body.semester);
    const academicYear = String(body.academic_year || "").trim();
    if (!collegeId || !courseId || !Number.isInteger(semester) || semester < 1 || semester > 10 || !ACADEMIC_YEAR.test(academicYear)) {
      return NextResponse.json({ success: false, message: "Select a valid semester configuration." }, { status: 400 });
    }
    if (!canManageCollege(auth!.user, collegeId)) {
      return NextResponse.json({ success: false, message: "You cannot edit settings for this campus." }, { status: 403 });
    }
    const db = await getDb();
    await db.run(
      `DELETE FROM semester_date_configs
       WHERE college_id = ? AND course_id = ? AND semester = ? AND academic_year = ?`,
      [collegeId, courseId, semester, academicYear]
    );
    return NextResponse.json({ success: true, message: "Semester dates removed." });
  } catch (error: any) {
    console.error("DELETE /api/semester-dates error:", error);
    return NextResponse.json({ success: false, message: "Could not remove semester dates." }, { status: 500 });
  }
}
