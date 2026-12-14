export const maxDuration = 30;
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { ensureMigration } from "@/lib/migrations";
import { createHash } from "crypto";
import { getInstitutionDateStr } from "@/lib/localDate";

// Deterministic ids from natural keys, so a retried log collides on the PK
// instead of writing a second row (and its student_achievements mirror).
const normKey = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const detId = (prefix: string, ...parts: unknown[]) =>
  `${prefix}_${createHash("sha256").update(parts.map(normKey).join("|")).digest("hex").slice(0, 16)}`;

// GET /api/mentor/student-logs?mentorId=...&studentId=...&collegeId=...&category=...
export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;

    await ensureMigration("student_concerns_log_table");
    const db = await getDb();

    const { searchParams } = new URL(request.url);
    const mentorId = (searchParams.get("mentorId") || "").trim();
    const studentId = (searchParams.get("studentId") || "").trim();
    const collegeId = (searchParams.get("collegeId") || "").trim();
    const classGroup = (searchParams.get("classGroup") || "").trim();
    const category = (searchParams.get("category") || "").trim();

    let sql = `
      SELECT id, college_id, mentor_id, mentor_name, student_id, student_name,
             student_reg_no, department, class_group, subject, category, title,
             details, metrics_json, status, created_at, updated_at
      FROM student_concerns_log
      WHERE 1=1
    `;
    const params: any[] = [];

    if (collegeId && collegeId !== "all") {
      sql += ` AND college_id = ?`;
      params.push(collegeId);
    }
    if (mentorId) {
      sql += ` AND mentor_id = ?`;
      params.push(mentorId);
    }
    if (studentId) {
      sql += ` AND student_id = ?`;
      params.push(studentId);
    }
    if (classGroup) {
      sql += ` AND LOWER(class_group) = LOWER(?)`;
      params.push(classGroup);
    }
    if (category && category !== "all") {
      sql += ` AND category = ?`;
      params.push(category);
    }

    sql += ` ORDER BY created_at DESC LIMIT 300`;

    const logs = await db.all(sql, params);
    return NextResponse.json({ success: true, logs: logs || [] });
  } catch (error: any) {
    console.error("GET /api/mentor/student-logs error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// POST /api/mentor/student-logs
export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { checkCsrf: false, allowedRoles: ["mentor", "cm", "kam", "admin"] });
    if (errorResponse) return errorResponse;

    await ensureMigration("student_concerns_log_table");
    const db = await getDb();

    const body = await request.json();
    const {
      college_id,
      mentor_id,
      mentor_name,
      student_id,
      student_name,
      student_reg_no,
      department,
      class_group,
      subject,
      category,
      title,
      details,
      metrics,
      id: suppliedId
    } = body;

    if (!student_id || !title || !category) {
      return NextResponse.json(
        { success: false, message: "student_id, category, and title are required" },
        { status: 400 }
      );
    }

    const userRole = (auth?.user?.role || "mentor").toLowerCase();
    const defaultAuthor = userRole === "cm" ? "Campus Manager" : userRole === "kam" ? "Key Account Manager" : "Course Mentor";
    const resolvedMentorId = mentor_id || auth?.user?.id || auth?.user?.reference_id || userRole;
    const resolvedMentorName = mentor_name || (auth?.user?.name ? `${auth.user.name} (${userRole.toUpperCase()})` : defaultAuthor);
    const dayStr = getInstitutionDateStr(new Date());
    const id = suppliedId || detId("scl", resolvedMentorId, student_id, category, title, dayStr);
    const metricsJson = metrics ? JSON.stringify(metrics) : null;
    const initialStatus = body.status || "active";

    // Pre-read by supplied/deterministic id: identical retry returns the existing
    // log; the same id under a different student is a collision, not an overwrite.
    const existingLog = await db.get("SELECT id, student_id FROM student_concerns_log WHERE id = ?", [id]);
    if (existingLog) {
      if (normKey(existingLog.student_id) !== normKey(student_id)) {
        return NextResponse.json(
          { success: false, code: "DUPLICATE", message: "A student log with this id already exists for a different student." },
          { status: 409 }
        );
      }
      return NextResponse.json({
        success: true,
        message: "Student log recorded successfully",
        id: existingLog.id,
        created: false
      });
    }

    // 1. Insert into student_concerns_log
    const insertRes = await db.run(
      `INSERT INTO student_concerns_log (
        id, college_id, mentor_id, mentor_name, student_id, student_name,
        student_reg_no, department, class_group, subject, category, title,
        details, metrics_json, status, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        id,
        college_id || auth?.user?.college_id || "",
        resolvedMentorId,
        resolvedMentorName,
        student_id,
        student_name || "Student",
        student_reg_no || "",
        department || "",
        class_group || "",
        subject || "",
        category,
        title,
        details || "",
        metricsJson,
        initialStatus
      ]
    );

    // Concurrent identical submit won the insert: return its row, mirror nothing twice.
    if ((insertRes as any)?.changes === 0) {
      const winner = await db.get("SELECT id FROM student_concerns_log WHERE id = ?", [id]);
      return NextResponse.json({
        success: true,
        message: "Student log recorded successfully",
        id: winner?.id || id,
        created: false
      });
    }

    // 2. Backward compatibility: if category is 'achievement', optionally record in student_achievements
    if (category === "achievement" && college_id) {
      try {
        await ensureMigration("student_achievements_table");
        // Derived from the concern log's deterministic id, so a retry of the
        // achievement mirror collides instead of duplicating it.
        const achId = detId("ach", id);
        const dateStr = getInstitutionDateStr(new Date());
        await db.run(
          `INSERT INTO student_achievements (
            id, college_id, title, description, achievement_type, date_str, student_ids, proof_url, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT (id) DO NOTHING`,
          [
            achId,
            college_id,
            title,
            details || "",
            metrics?.achievementType || "Academic/Coding",
            metrics?.achievementDate || dateStr,
            JSON.stringify([student_id]),
            metrics?.certUrl || metrics?.proofUrl || ""
          ]
        );
      } catch (err: any) {
        console.warn("Auto-sync to student_achievements note:", err?.message);
      }
    }

    return NextResponse.json({
      success: true,
      message: "Student log recorded successfully",
      id,
      created: true
    });
  } catch (error: any) {
    console.error("POST /api/mentor/student-logs error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// PUT /api/mentor/student-logs
export async function PUT(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { checkCsrf: false, allowedRoles: ["cm", "kam", "admin", "mentor"] });
    if (errorResponse) return errorResponse;

    await ensureMigration("student_concerns_log_table");
    const db = await getDb();

    const body = await request.json();
    const { id, title, details, category, metrics, status } = body;

    if (!id) {
      return NextResponse.json({ success: false, message: "id is required" }, { status: 400 });
    }

    const existing = await db.get("SELECT * FROM student_concerns_log WHERE id = ?", [id]);
    if (!existing) {
      return NextResponse.json({ success: false, message: "Student log not found" }, { status: 404 });
    }

    const updatedTitle = title !== undefined ? title.trim() : existing.title;
    const updatedDetails = details !== undefined ? details.trim() : existing.details;
    const updatedCategory = category || existing.category;
    const updatedStatus = status || existing.status || "active";
    const updatedMetricsJson = metrics !== undefined ? (metrics ? JSON.stringify(metrics) : null) : existing.metrics_json;

    await db.run(
      `UPDATE student_concerns_log
       SET title = ?, details = ?, category = ?, metrics_json = ?, status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [updatedTitle, updatedDetails, updatedCategory, updatedMetricsJson, updatedStatus, id]
    );

    // If updated as achievement, sync with student_achievements
    if (updatedCategory === "achievement" && existing.college_id) {
      try {
        await ensureMigration("student_achievements_table");
        const existingAch = await db.get(
          "SELECT id FROM student_achievements WHERE college_id = ? AND title = ? LIMIT 1",
          [existing.college_id, existing.title]
        );
        if (existingAch) {
          await db.run(
            `UPDATE student_achievements
             SET title = ?, description = ?, achievement_type = ?, proof_url = ?
             WHERE id = ?`,
            [
              updatedTitle,
              updatedDetails,
              metrics?.achievementType || "Academic/Coding",
              metrics?.proofUrl || metrics?.certUrl || "",
              existingAch.id
            ]
          );
        }
      } catch (err: any) {
        console.warn("Achievement sync update note:", err?.message);
      }
    }

    return NextResponse.json({
      success: true,
      message: "Student concern updated successfully",
      log: {
        id,
        title: updatedTitle,
        details: updatedDetails,
        category: updatedCategory,
        status: updatedStatus
      }
    });
  } catch (error: any) {
    console.error("PUT /api/mentor/student-logs error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// DELETE /api/mentor/student-logs?id=...
export async function DELETE(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { checkCsrf: false, allowedRoles: ["mentor", "cm", "kam", "admin"] });
    if (errorResponse) return errorResponse;

    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, message: "id is required" }, { status: 400 });
    }

    await db.run("DELETE FROM student_concerns_log WHERE id = ?", [id]);
    return NextResponse.json({ success: true, message: "Log removed successfully" });
  } catch (error: any) {
    console.error("DELETE /api/mentor/student-logs error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
