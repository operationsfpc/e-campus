export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { ensureMigration } from "@/lib/migrations";
import { generateId } from "@/lib/id";
import { createHash } from "crypto";

// Deterministic id from the achievement's natural key (college + students +
// title + date), so an id-less retry collides on the PK instead of recording
// the same achievement twice.
const normKey = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const detId = (prefix: string, ...parts: unknown[]) =>
  `${prefix}_${createHash("sha256").update(parts.map(normKey).join("|")).digest("hex").slice(0, 16)}`;
const normVal = (v: unknown) => String(v ?? "").trim().toLowerCase();
import { getInstitutionDateStr } from "@/lib/localDate";
import { isValidCalendarDate } from "@/lib/inputValidation";

export async function GET(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;
    await ensureMigration("student_achievements_table");
    const db = await getDb();
    const { searchParams } = new URL(request.url);

    const collegeId = searchParams.get("collegeId") || searchParams.get("college_id");
    const studentId = searchParams.get("studentId") || searchParams.get("student_id");

    if (studentId) {
      // Fast indexed/targeted query before validating parsed json
      const candidateRows = await db.all(
        "SELECT * FROM student_achievements WHERE student_ids LIKE ? ORDER BY date_str DESC, created_at DESC",
        [`%${studentId}%`]
      );
      const matched = candidateRows.filter((row: any) => {
        if (!row.student_ids) return false;
        try {
          const ids = typeof row.student_ids === "string" ? JSON.parse(row.student_ids) : row.student_ids;
          if (Array.isArray(ids)) {
            return ids.includes(studentId);
          }
        } catch (_) {
          return row.student_ids.includes(studentId);
        }
        return false;
      });
      return NextResponse.json({ success: true, records: matched });
    }

    if (collegeId && collegeId !== "all") {
      const records = await db.all(
        "SELECT * FROM student_achievements WHERE college_id = ? ORDER BY date_str DESC, created_at DESC",
        [collegeId]
      );
      return NextResponse.json({ success: true, records });
    }

    const records = await db.all("SELECT * FROM student_achievements ORDER BY date_str DESC, created_at DESC");
    return NextResponse.json({ success: true, records });
  } catch (error: any) {
    console.error("GET /api/achievements error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["cm", "admin"] });
    if (errorResponse) return errorResponse;
    await ensureMigration("student_achievements_table");
    const db = await getDb();
    const body = await request.json();

    const normalizedCategory = String(body.category ?? "Hackathon & Competitions").trim();
    if (!normalizedCategory || normalizedCategory.toLowerCase() === "custom" || normalizedCategory.length > 60) {
      return NextResponse.json({ success: false, message: "A named category of at most 60 characters is required." }, { status: 400 });
    }
    const normalizedDate = body.dateStr === undefined ? getInstitutionDateStr() : String(body.dateStr ?? "");
    if (!isValidCalendarDate(normalizedDate)) {
      return NextResponse.json({ success: false, message: "Achievement date must be a valid YYYY-MM-DD date." }, { status: 400 });
    }
    Object.assign(body, { category: normalizedCategory, dateStr: normalizedDate });

    const {
      id,
      collegeId,
      title,
      topic = "",
      category = "Hackathon & Competitions",
      description = "",
      dateStr = getInstitutionDateStr(),
      badge = "Winner",
      rewardPrize = "",
      eventName = "",
      proofLink = "",
      photos = null,
      studentIds = [],
      participationType = "individual",
      teamName = "",
      achievementLevel = "National Level",
      organizer = "",
      addedBy = "Campus Manager"
    } = body;

    if (!title || !title.trim()) {
      return NextResponse.json({ success: false, message: "Achievement title is required" }, { status: 400 });
    }

    const studentIdList: string[] = (() => {
      try {
        const parsed = typeof studentIds === "string" ? JSON.parse(studentIds) : studentIds;
        const values = Array.isArray(parsed) ? parsed : [parsed];
        return Array.from(new Set(values.map(value => String(value ?? "").trim()).filter(Boolean)));
      } catch { return []; }
    })();
    if (studentIdList.length === 0) {
      return NextResponse.json({ success: false, message: "Select at least one student for this achievement." }, { status: 400 });
    }
    const studentRows = await db.all(
      `SELECT id, name, college_id FROM students WHERE id IN (${studentIdList.map(() => "?").join(",")})`,
      ...studentIdList
    );
    const studentsById = new Map<string, any>(studentRows.map((row: any) => [String(row.id), row]));
    if (studentIdList.some(id => !studentsById.has(id))) {
      return NextResponse.json({ success: false, message: "One or more selected students do not exist." }, { status: 400 });
    }
    if (collegeId && collegeId !== "general" && studentIdList.some(id => studentsById.get(id)?.college_id !== collegeId)) {
      return NextResponse.json({ success: false, message: "Selected students must belong to the achievement's campus." }, { status: 400 });
    }
    const studentIdsStr = JSON.stringify(studentIdList);
    const studentNamesStr = JSON.stringify(studentIdList.map(id => studentsById.get(id)?.name || ""));
    const sortedStudentKey = studentIdList.map(normKey).filter(Boolean).sort().join(",");

    const differs = (row: any) =>
      normVal(row.description) !== normVal(description.trim()) ||
      normVal(row.topic) !== normVal((topic || "").trim()) ||
      normVal(row.category) !== normVal(category) ||
      normVal(row.badge) !== normVal(badge) ||
      normVal(row.event_name) !== normVal(eventName.trim()) ||
      normVal(row.proof_link) !== normVal(proofLink.trim());
    const dup409 = () => NextResponse.json(
      { success: false, code: "DUPLICATE", message: "An achievement with the same students, title and date already exists with different details." },
      { status: 409 }
    );

    // Supplied id = the edit form's PUT-like upsert: keep DO UPDATE, but only
    // inside the record's college scope; another college's id is a 409.
    // Absent id = creation: deterministic id from college+students+title+date,
    // DO NOTHING on conflict, identical retry returns the existing record.
    let recordId: string;
    let created = true;
    if (id) {
      const existingAch = await db.get("SELECT * FROM student_achievements WHERE id = ?", [id]);
      if (existingAch && normKey(existingAch.college_id) !== normKey(collegeId || "general")) {
        return NextResponse.json(
          { success: false, code: "DUPLICATE", message: "An achievement with this id already exists for a different college." },
          { status: 409 }
        );
      }
      created = !existingAch;
      recordId = id;
    } else {
      recordId = detId("ach", collegeId || "general", sortedStudentKey, title, dateStr);
      const existingAch = await db.get("SELECT * FROM student_achievements WHERE id = ?", [recordId]);
      if (existingAch) {
        if (differs(existingAch)) return dup409();
        return NextResponse.json({ success: true, message: "Student achievement recorded successfully.", created: false, record: existingAch });
      }
    }
    const photosStr = photos ? (typeof photos === "string" ? photos : JSON.stringify(photos)) : null;

    const isPg = (db as any).isPostgres;
    const nowIso = new Date().toISOString();

    let insertRes: any;
    if (isPg) {
      insertRes = await db.run(
        `INSERT INTO student_achievements (
          id, college_id, title, topic, category, description, date_str, badge, reward_prize,
          event_name, proof_link, photos, student_ids, student_names, participation_type,
          team_name, achievement_level, organizer, added_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
        ${id ? `ON CONFLICT (id) DO UPDATE SET
          college_id = EXCLUDED.college_id,
          title = EXCLUDED.title,
          topic = EXCLUDED.topic,
          category = EXCLUDED.category,
          description = EXCLUDED.description,
          date_str = EXCLUDED.date_str,
          badge = EXCLUDED.badge,
          reward_prize = EXCLUDED.reward_prize,
          event_name = EXCLUDED.event_name,
          proof_link = EXCLUDED.proof_link,
          photos = EXCLUDED.photos,
          student_ids = EXCLUDED.student_ids,
          student_names = EXCLUDED.student_names,
          participation_type = EXCLUDED.participation_type,
          team_name = EXCLUDED.team_name,
          achievement_level = EXCLUDED.achievement_level,
          organizer = EXCLUDED.organizer,
          added_by = EXCLUDED.added_by` : `ON CONFLICT (id) DO NOTHING`}`,
        [
          recordId,
          collegeId || "general",
          title.trim(),
          (topic || "").trim(),
          category,
          description.trim(),
          dateStr,
          badge,
          rewardPrize.trim(),
          eventName.trim(),
          proofLink.trim(),
          photosStr,
          studentIdsStr,
          studentNamesStr,
          participationType,
          teamName.trim(),
          achievementLevel,
          organizer.trim(),
          addedBy
        ]
      );
    } else {
      insertRes = await db.run(
        `INSERT INTO student_achievements (
          id, college_id, title, topic, category, description, date_str, badge, reward_prize,
          event_name, proof_link, photos, student_ids, student_names, participation_type,
          team_name, achievement_level, organizer, added_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ${id ? `ON CONFLICT (id) DO UPDATE SET
          college_id = excluded.college_id,
          title = excluded.title,
          topic = excluded.topic,
          category = excluded.category,
          description = excluded.description,
          date_str = excluded.date_str,
          badge = excluded.badge,
          reward_prize = excluded.reward_prize,
          event_name = excluded.event_name,
          proof_link = excluded.proof_link,
          photos = excluded.photos,
          student_ids = excluded.student_ids,
          student_names = excluded.student_names,
          participation_type = excluded.participation_type,
          team_name = excluded.team_name,
          achievement_level = excluded.achievement_level,
          organizer = excluded.organizer,
          added_by = excluded.added_by` : `ON CONFLICT (id) DO NOTHING`}`,
        [
          recordId,
          collegeId || "general",
          title.trim(),
          (topic || "").trim(),
          category,
          description.trim(),
          dateStr,
          badge,
          rewardPrize.trim(),
          eventName.trim(),
          proofLink.trim(),
          photosStr,
          studentIdsStr,
          studentNamesStr,
          participationType,
          teamName.trim(),
          achievementLevel,
          organizer.trim(),
          addedBy,
          nowIso
        ]
      );
    }

    // Concurrent identical submit won the insert (id-less path): return its row
    // and write no second audit log.
    if (!id && insertRes?.changes === 0) {
      const winner = await db.get("SELECT * FROM student_achievements WHERE id = ?", [recordId]);
      if (winner) {
        if (differs(winner)) return dup409();
        return NextResponse.json({ success: true, message: "Student achievement recorded successfully.", created: false, record: winner });
      }
    }

    // Log to audit_logs for campus e-audit traceability
    const auditId = generateId("audit");
    const studentCount = studentIdList.length;
    const auditDesc = `Student Achievement Recorded: "${title.trim()}" (${badge})${topic ? ` [Topic: ${topic.trim()}]` : ""} for ${studentCount} student(s) by ${addedBy}.`;

    await db.run(
      `INSERT INTO audit_logs (id, type, description, actorName, actorRole, timestamp)
       VALUES (?, 'achievement', ?, ?, 'Campus Manager', ?)`,
      [auditId, auditDesc, addedBy, nowIso]
    ).catch(() => {});

    return NextResponse.json({
      success: true,
      message: "Student achievement recorded successfully.",
      created,
      record: {
        id: recordId,
        college_id: collegeId,
        title,
        topic: (topic || "").trim(),
        category,
        description,
        date_str: dateStr,
        badge,
        reward_prize: rewardPrize,
        event_name: eventName,
        proof_link: proofLink,
        photos: photosStr,
        student_ids: studentIdsStr,
        student_names: studentNamesStr,
        participation_type: participationType,
        team_name: teamName.trim(),
        achievement_level: achievementLevel,
        organizer: organizer.trim(),
        added_by: addedBy,
        created_at: nowIso
      }
    });
  } catch (error: any) {
    console.error("POST /api/achievements error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["cm", "admin"] });
    if (errorResponse) return errorResponse;
    await ensureMigration("student_achievements_table");
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, message: "Missing achievement id" }, { status: 400 });
    }

    await db.run("DELETE FROM student_achievements WHERE id = ?", [id]);
    return NextResponse.json({ success: true, message: "Achievement deleted successfully" });
  } catch (error: any) {
    console.error("DELETE /api/achievements error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
