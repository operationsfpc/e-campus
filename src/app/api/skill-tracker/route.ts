export const maxDuration = 60;

import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { getDb, type QueryFailure } from "@/lib/db";
import { requireAuth } from "@/lib/authGuard";
import { ensureMigration } from "@/lib/migrations";
import { dispatchSystemNotification } from "@/lib/notifications";
import {
  buildWeekRollup,
  deriveSubjectType,
  normalizeTopic
} from "@/lib/skillTracker";
import { resolveSmeWorkspaceScope, isSkillRecordInSmeScope } from "@/lib/smeScope";

const VERDICTS = new Set(["pending", "cleared", "not_cleared", "needs_revision"]);

// Deterministic clearance ids from the scope-aware natural key: simultaneous identical
// verdicts/submissions collide on the PK (ON CONFLICT below) instead of duplicating.
const normalizeDedupeKey = (v: unknown) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const deterministicClearanceId = (parts: Array<string | number>) =>
  `MSC_${createHash("sha256").update(parts.map(p => String(p)).join("|")).digest("hex").slice(0, 16)}`;

function extractSemesterFromClassGroup(cg?: string | null): string | null {
  if (!cg) return null;
  const m = cg.match(/(?:sem(?:ester)?|s)\s*([1-8])/i);
  if (m) return `Semester ${m[1]}`;
  const romanMatch = cg.match(/\b(I|II|III|IV|V|VI|VII|VIII)\b/i);
  if (romanMatch) {
    const rMap: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8 };
    const num = rMap[romanMatch[1].toLowerCase()];
    if (num) return `Semester ${num}`;
  }
  return null;
}

/** Pick the best weekly plan per (subject, week): Verified > Submitted > latest updated. */
function pickBestPlan(plans: any[]): any | null {
  if (!plans || plans.length === 0) return null;
  const rank = (p: any) => (p.status === "Verified" ? 3 : p.status === "Submitted" ? 2 : p.status === "Needs Revision" ? 1 : 0);
  return [...plans].sort((a, b) => rank(b) - rank(a) || String(b.updated_at || "").localeCompare(String(a.updated_at || "")))[0];
}

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;
    const db = await getDb();
    await ensureMigration("mentor_skill_clearances");
    await ensureMigration("mentor_plans_and_clearances_submission_link").catch(() => {});

    const { searchParams } = new URL(request.url);
    const mentorId = searchParams.get("mentorId");
    const collegeId = searchParams.get("collegeId");
    const subject = searchParams.get("subject");
    const weekNumber = searchParams.get("weekNumber");

    // ── 1. Clearance rows ──────────────────────────────────────────────
    // Every slice below is parameterised only from the query string, so they are
    // independent and issued as one batched group instead of six sequential round trips.
    // Each used to end with `.catch(() => [])`, which turned a database failure into a
    // plausible-but-empty tracker: a failed `subjects` slice makes the SKILL-ONLY gate
    // fall back to keyword matching and hide real skill rows.
    let clearanceQuery = "SELECT * FROM mentor_skill_clearances WHERE 1=1";
    const clearanceParams: any[] = [];
    if (mentorId) {
      clearanceQuery += " AND mentor_id = ?";
      clearanceParams.push(mentorId);
    }
    if (collegeId && collegeId !== "all") {
      clearanceQuery += " AND college_id = ?";
      clearanceParams.push(collegeId);
    }
    if (subject && subject !== "all") {
      clearanceQuery += " AND LOWER(TRIM(subject)) = LOWER(TRIM(?))";
      clearanceParams.push(subject);
    }

    // ── 2. Weekly plans (skill subjects feed the roll-up) ──────────────
    let planQuery = "SELECT * FROM mentor_weekly_plans WHERE 1=1";
    const planParams: any[] = [];
    if (mentorId) {
      planQuery += " AND mentor_id = ?";
      planParams.push(mentorId);
    }
    if (collegeId && collegeId !== "all") {
      planQuery += " AND college_id = ?";
      planParams.push(collegeId);
    }
    if (subject && subject !== "all") {
      planQuery += " AND LOWER(TRIM(subject)) = LOWER(TRIM(?))";
      planParams.push(subject);
    }
    planQuery += " ORDER BY week_number ASC, updated_at DESC LIMIT 1000";

    // ── 3. Demo sessions ───────────────────────────────────────────────
    let demoQuery = "SELECT id, mentorId, mentorName, smeId, smeName, dateStr, timeSlot, subject, stream, week, status, marks, comments, college_id FROM demo_sessions WHERE 1=1";
    const demoParams: any[] = [];
    if (mentorId) {
      demoQuery += " AND mentorId = ?";
      demoParams.push(mentorId);
    }
    demoQuery += " ORDER BY dateStr DESC LIMIT 200";

    // ── 4. Conducted topics (academic_tracker) ─────────────────────────
    // academic_tracker carries the plan week as weekly_plan_week; a week_number column has
    // never existed on it, and naming one here fails the whole read.
    let trackerQuery = "SELECT id, date, period_slot, class_group, subject, unit, topic, comments, status, mentor_id, weekly_plan_week FROM academic_tracker WHERE 1=1";
    const trackerParams: any[] = [];
    if (mentorId) {
      trackerQuery += " AND mentor_id = ?";
      trackerParams.push(mentorId);
    }
    if (collegeId && collegeId !== "all") {
      trackerQuery += " AND college_id = ?";
      trackerParams.push(collegeId);
    }
    if (subject && subject !== "all") {
      trackerQuery += " AND LOWER(TRIM(subject)) = LOWER(TRIM(?))";
      trackerParams.push(subject);
    }
    trackerQuery += " ORDER BY date DESC LIMIT 600";

    // ── 5. Timetable slots (mentor teaching allocations) ────────────────
    let slotQuery = "SELECT DISTINCT mentorid, course, semester, department, classgroup FROM slots WHERE 1=1";
    const slotParams: any[] = [];
    if (mentorId) {
      slotQuery += " AND mentorid = ?";
      slotParams.push(mentorId);
    }
    if (collegeId && collegeId !== "all") {
      slotQuery += " AND college_id = ?";
      slotParams.push(collegeId);
    }
    slotQuery += " LIMIT 5000";

    // ── 6. Subject type & curriculum map (subjects table) ───────────────
    const slices: { sql: string; params: any[] }[] = [
      { sql: clearanceQuery, params: clearanceParams },
      { sql: planQuery, params: planParams },
      { sql: demoQuery, params: demoParams },
      { sql: trackerQuery, params: trackerParams },
      { sql: "SELECT name, type, semester, department, college_id, mentor_group, subject_group FROM subjects", params: [] },
      { sql: slotQuery, params: slotParams },
      { sql: "SELECT id, name FROM colleges", params: [] },
    ];

    // ── 7. Mentor roster for the requested scope ───────────────────────
    if (mentorId) {
      slices.push({ sql: "SELECT id, name, college_id, subjects, department, mentor_group, subject_group, status FROM mentors WHERE id = ?", params: [mentorId] });
    } else if (collegeId && collegeId !== "all") {
      slices.push({ sql: "SELECT id, name, college_id, subjects, department, mentor_group, subject_group, status FROM mentors WHERE college_id = ? ORDER BY name ASC", params: [collegeId] });
    } else {
      slices.push({ sql: "SELECT id, name, college_id, subjects, department, mentor_group, subject_group, status FROM mentors ORDER BY name ASC", params: [] });
    }

    const failedSlices: QueryFailure[] = [];
    const [clearances, plans, demos, trackerRows, subjectRows, slotRows, collegeRows = [], mentorRoster = []] = await db.multiQuery(slices, failedSlices);
    if (failedSlices.length > 0) {
      const tables = failedSlices.map(f => f.sql.match(/FROM\s+([a-z_]+)/i)?.[1] || "unknown");
      console.error("GET /api/skill-tracker partial read:", failedSlices.map(f => `${f.sql.slice(0, 80)} → ${f.error}`).join(" | "));
      return NextResponse.json(
        { success: false, message: `Skill tracker could not be loaded (${tables.join(", ")}). Please retry.` },
        { status: 500 }
      );
    }

    const collegeMap = new Map<string, string>();
    (collegeRows || []).forEach((c: any) => {
      if (c?.id && c?.name) collegeMap.set(c.id, c.name);
    });

    const subjectTypeMap = new Map<string, Map<string, Set<string>>>();
    const subjectSemesterMap = new Map<string, string>();
    const subjectDeptMap = new Map<string, string>();

    subjectRows.forEach((s: any) => {
      if (s?.name) {
        const k = normalizeTopic(s.name);
        if (!subjectTypeMap.has(k)) subjectTypeMap.set(k, new Map());
        const typeByCollege = subjectTypeMap.get(k)!;
        const collegeKey = String(s.college_id || "").trim();
        if (!typeByCollege.has(collegeKey)) typeByCollege.set(collegeKey, new Set());
        if (s.type) typeByCollege.get(collegeKey)!.add(String(s.type));
        if (s.semester) {
          if (s.college_id) subjectSemesterMap.set(`${k}__${s.college_id}`, s.semester);
          if (!subjectSemesterMap.has(k)) subjectSemesterMap.set(k, s.semester);
        }
        if (s.department) {
          if (s.college_id) subjectDeptMap.set(`${k}__${s.college_id}`, s.department);
          if (!subjectDeptMap.has(k)) subjectDeptMap.set(k, s.department);
        }
      }
    });

    const resolveType = (subjectName: string, scopedCollegeId?: string | null): "Skill" | "Academic" => {
      const byCollege = subjectTypeMap.get(normalizeTopic(subjectName));
      const scopedTypes = byCollege?.get(String(scopedCollegeId || "").trim());
      const globalTypes = new Set(Array.from(byCollege?.values() || []).flatMap(types => Array.from(types)));
      // Use the matching campus catalog first. When a name is shared across campuses,
      // never let whichever row happened to be returned last decide its type.
      const types = scopedTypes?.size ? scopedTypes : globalTypes;
      if (types?.size === 1) return deriveSubjectType(subjectName, Array.from(types)[0]);
      return deriveSubjectType(subjectName, "");
    };

    // SKILL-ONLY gate: the Skill Development Tracker tracks Skill subjects exclusively.
    // Academic subject plans/demos/clearances must never surface here.
    const isSkillSubjectName = (subjectName: string, scopedCollegeId?: string | null): boolean => resolveType(subjectName, scopedCollegeId) === "Skill";
    const skillDemos = demos.filter(d => isSkillSubjectName(d.subject || "", d.college_id || collegeId));
    const skillClearances = clearances.filter(c => isSkillSubjectName(c.subject, c.college_id || collegeId));

    // ── 8. Build per mentor × subject × week roll-up ───────────────────
    // Group plans by (subject, week)
    const plansByKey = new Map<string, any[]>();
    plans.forEach(p => {
      const key = `${normalizeTopic(p.subject)}__${p.week_number}`;
      if (!plansByKey.has(key)) plansByKey.set(key, []);
      plansByKey.get(key)!.push(p);
    });

    const clearancesBySubjectWeek = new Map<string, any[]>();
    skillClearances.forEach(c => {
      const key = `${normalizeTopic(c.subject)}__${c.week_number}`;
      if (!clearancesBySubjectWeek.has(key)) clearancesBySubjectWeek.set(key, []);
      clearancesBySubjectWeek.get(key)!.push(c);
    });

    const weeksFilter = weekNumber && weekNumber !== "all" ? [parseInt(weekNumber, 10)] : Array.from({ length: 40 }, (_, i) => i + 1);

    const mentors: any[] = mentorRoster || [];

    const mentorRows: any[] = [];
    const mentorIds = mentorId ? [mentorId] : mentors.map(m => m.id);
    const mentorNames = new Map<string, string>(mentors.map((m: any) => [m.id, m.name]));

    for (const mId of mentorIds) {
      const mentorObj = mentors.find((m: any) => m.id === mId);
      // Skip college faculty staff placeholders who do not submit skill development plans or SME clearances
      if (mentorObj?.name && String(mentorObj.name).toLowerCase().startsWith("college faculty")) {
        continue;
      }
      const subjForMentor = new Set<string>();

      // 1. From plans
      plans.filter(p => p.mentor_id === mId).forEach(p => {
        if (p.subject) subjForMentor.add(p.subject);
      });
      // 2. From skill clearances
      skillClearances.filter(c => c.mentor_id === mId).forEach(c => {
        if (c.subject) subjForMentor.add(c.subject);
      });
      // 3. From timetable slots
      (slotRows || []).filter((s: any) => s.mentorid === mId).forEach((s: any) => {
        if (s.course) subjForMentor.add(s.course);
      });
      // 4. From mentor profile subjects
      if (mentorObj?.subjects) {
        String(mentorObj.subjects).split(",").forEach(s => {
          const trimmed = s.trim();
          if (trimmed) subjForMentor.add(trimmed);
        });
      }

      for (const subj of subjForMentor) {
        const subjKey = normalizeTopic(subj);
        const subjectType = resolveType(subj, mentorObj?.college_id || collegeId);
        if (subjectType !== "Skill") continue; // SKILL-ONLY gate
        const weeks: any[] = [];

        for (const wk of weeksFilter) {
          const key = `${subjKey}__${wk}`;
          const wkPlans = (plansByKey.get(key) || []).filter(p => p.mentor_id === mId);
          const hasClearance = (clearancesBySubjectWeek.get(key) || []).some(c => c.mentor_id === mId);
          if (wkPlans.length === 0 && !hasClearance) {
            continue; // only include planned or clearance weeks in the week loop
          }
          const bestPlan = pickBestPlan(wkPlans);
          const wkDemos = skillDemos.filter(d =>
            d.mentorId === mId &&
            normalizeTopic(d.subject || "") === subjKey &&
            parseInt(String(d.week ?? ""), 10) === wk
          );
          const wkTracker = trackerRows.filter(r =>
            r.mentor_id === mId &&
            normalizeTopic(r.subject || "") === subjKey
          );
          const rollup = buildWeekRollup(
            bestPlan,
            (clearancesBySubjectWeek.get(key) || []).filter(c => c.mentor_id === mId),
            wkDemos,
            wkTracker,
            wk
          );
          weeks.push({
            ...rollup,
            weekly_plan_id: bestPlan?.id || null,
            plan_status: bestPlan?.status || null
          });
        }

        // If no plans or clearances exist for this mentor's skill subject, omit it rather than generating dummy placeholder rows
        if (weeks.length === 0) continue;

        const mentorCollegeId = mentorObj?.college_id || collegeId;
        const resolvedCollegeName = (mentorCollegeId && collegeMap.get(mentorCollegeId)) || null;
        const semFromSubj = (mentorCollegeId && subjectSemesterMap.get(`${subjKey}__${mentorCollegeId}`)) || subjectSemesterMap.get(subjKey);
        const deptFromSubj = (mentorCollegeId && subjectDeptMap.get(`${subjKey}__${mentorCollegeId}`)) || subjectDeptMap.get(subjKey);
        const slotMatch = (slotRows || []).find((s: any) => s.mentorid === mId && normalizeTopic(s.course) === subjKey);
        const samplePlan = plans.find(p => p.mentor_id === mId && normalizeTopic(p.subject) === subjKey);
        const semFromPlan = samplePlan?.class_group ? extractSemesterFromClassGroup(samplePlan.class_group) : null;
        const resolvedSemester = semFromSubj || slotMatch?.semester || semFromPlan || null;
        const resolvedDepartment = deptFromSubj || slotMatch?.department || samplePlan?.department || null;

        mentorRows.push({
          mentor_id: mId,
          mentor_name: mentorNames.get(mId) || null,
          college_id: mentorCollegeId || null,
          college_name: resolvedCollegeName,
          subject: subj,
          subject_type: subjectType,
          semester: resolvedSemester,
          department: resolvedDepartment,
          weeks
        });
      }
    }

    // ── 8. Scope SME results to their subject group before summarizing ─
    let scopedMentorRows = mentorRows;
    let scopedClearances = skillClearances;
    if (auth?.user?.role === "sme") {
      const smeLookupId = auth.user.reference_id || auth.user.id || "";
      const smeLookupEmail = auth.user.email || "";
      const [smeRows = [], sgRows = []] = await db
        .multiQuery([
          {
            sql: "SELECT id, name, subject, head_subject_group, mentor_group FROM sme_users WHERE id = ? OR LOWER(email) = LOWER(?) LIMIT 1",
            params: [smeLookupId, smeLookupEmail]
          },
          { sql: "SELECT id, name, lead_sme_id FROM subject_groups", params: [] }
        ])
        .catch(() => [[], []]);
      const smeRow = smeRows[0];
      if (smeRow) {
        const smeScope = resolveSmeWorkspaceScope({
          sme: smeRow,
          subjectGroups: sgRows,
          mentors,
          subjectsCatalog: subjectRows
        });
        scopedMentorRows = mentorRows.filter(row => isSkillRecordInSmeScope(row, smeScope));
        scopedClearances = skillClearances.filter((c: any) => isSkillRecordInSmeScope(c, smeScope));
      }
    }

    // ── 9. Summary counts (for panel KPI cards) ────────────────────────
    const allWeeks = scopedMentorRows.flatMap(r => r.weeks);
    const summary = {
      mentors: scopedMentorRows.length,
      total_weeks: allWeeks.length,
      cleared: allWeeks.filter(w => w.verdict === "cleared").length,
      not_cleared: allWeeks.filter(w => w.verdict === "not_cleared").length,
      pending: allWeeks.filter(w => w.verdict === "pending").length,
      needs_revision: allWeeks.filter(w => w.verdict === "needs_revision").length,
      completion_pct: allWeeks.length > 0
        ? Math.round((allWeeks.filter(w => w.verdict === "cleared").length / allWeeks.length) * 100)
        : 0
    };

    return NextResponse.json({
      success: true,
      summary,
      mentors: scopedMentorRows,
      clearances: scopedClearances
    });
  } catch (err: any) {
    console.error("GET /api/skill-tracker error:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to fetch skill tracker" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { errorResponse } = await requireAuth(request, { allowedRoles: ["cm", "kam", "sme", "admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    await ensureMigration("mentor_skill_clearances");
    await ensureMigration("mentor_plans_and_clearances_submission_link").catch(() => {});

    const body = await request.json();
    const {
      mentorId,
      mentorName,
      collegeId,
      subject,
      subjectType,
      weekNumber,
      scope = "week",
      topic,
      demoSessionId,
      weeklyPlanId,
      status,
      score,
      remarks,
      verifiedBy
    } = body;

    if (!mentorId || !subject || !weekNumber || !status || !VERDICTS.has(status)) {
      return NextResponse.json(
        { success: false, message: "Missing or invalid fields: mentorId, subject, weekNumber, status." },
        { status: 400 }
      );
    }
    if (scope === "topic" && !topic) {
      return NextResponse.json(
        { success: false, message: "scope='topic' requires a topic." },
        { status: 400 }
      );
    }
    // Anti-rubber-stamp: clearing without demo backing requires remarks
    if (status === "cleared" && scope !== "demo" && !remarks?.trim()) {
      return NextResponse.json(
        { success: false, message: "Remarks are required when clearing a week/topic without a demo-backed evaluation." },
        { status: 400 }
      );
    }

    const nowStr = new Date().toISOString();
    const resolvedType = deriveSubjectType(subject, subjectType);
    if (resolvedType !== "Skill") {
      return NextResponse.json(
        { success: false, message: "Skill verdicts can only be recorded for Skill subjects." },
        { status: 400 }
      );
    }

    // Upsert key: scope-aware. Demo scope keys on demo_session_id; topic on topic; week on week.
    // These lookups must NOT fall back to `null` on a database error: that reads as "no verdict
    // yet" and INSERTs a second row for the same week instead of updating the existing one.
    let existing: any = null;
    if (scope === "demo" && demoSessionId) {
      existing = await db.get(
        "SELECT id FROM mentor_skill_clearances WHERE mentor_id = ? AND subject = ? AND week_number = ? AND scope = 'demo' AND demo_session_id = ?",
        mentorId, subject, weekNumber, demoSessionId
      );
    } else if (scope === "topic") {
      existing = await db.get(
        "SELECT id FROM mentor_skill_clearances WHERE mentor_id = ? AND subject = ? AND week_number = ? AND scope = 'topic' AND LOWER(TRIM(COALESCE(topic, ''))) = LOWER(TRIM(?))",
        mentorId, subject, weekNumber, topic
      );
    } else {
      existing = await db.get(
        "SELECT id FROM mentor_skill_clearances WHERE mentor_id = ? AND subject = ? AND week_number = ? AND scope = 'week'",
        mentorId, subject, weekNumber
      );
    }

    const scopeKey = scope === "demo" ? demoSessionId : scope === "topic" ? normalizeDedupeKey(topic) : "week";
    let writtenId: string =
      existing?.id || deterministicClearanceId([mentorId, normalizeDedupeKey(subject), weekNumber, scope, scopeKey]);
    if (existing?.id) {
      await db.run(
        `UPDATE mentor_skill_clearances SET
          status = ?, score = ?, remarks = ?, verified_by = ?, verified_at = ?, updated_at = ?
         WHERE id = ?`,
        status,
        score ?? null,
        remarks || "",
        verifiedBy || "Reviewer",
        nowStr,
        nowStr,
        writtenId
      );
    } else {
      await db.run(
        `INSERT INTO mentor_skill_clearances (
          id, college_id, mentor_id, mentor_name, subject, subject_type,
          week_number, scope, topic, demo_session_id, weekly_plan_id,
          status, score, remarks, verified_by, verified_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           status = EXCLUDED.status, score = EXCLUDED.score, remarks = EXCLUDED.remarks,
           verified_by = EXCLUDED.verified_by, verified_at = EXCLUDED.verified_at,
           updated_at = EXCLUDED.updated_at`,
        writtenId, collegeId || null, mentorId, mentorName || null, subject, resolvedType,
        weekNumber, scope, topic || null, demoSessionId || null, weeklyPlanId || null,
        status, score ?? null, remarks || "", verifiedBy || "Reviewer", nowStr, nowStr
      );
    }

    // Notify the mentor when a verdict is published.
    if (mentorId && (status === "not_cleared" || status === "needs_revision")) {
      const title = status === "not_cleared" ? "Skill Submission Not Cleared" : "Skill Submission Needs Revision";
      const message = `Your Week ${weekNumber} submission for ${subject} was marked ${status === "not_cleared" ? "Not Cleared" : "Needs Revision"} by ${verifiedBy || "SME"}.${remarks ? ` Feedback: "${remarks}"` : ""}`;
      await dispatchSystemNotification(db, {
        userIds: [mentorId], title, message,
        link: "/mentor?tab=my_skill_tracker",
        type: "warning", domain: "notifications", action: "skill_verdict_revision",
        dedupeKey: `skill-clearance:${writtenId}:${status}`,
        payload: { clearanceId: writtenId, weekNumber, subject, status }
      }).catch(() => {});
    } else if (mentorId && status === "cleared") {
      const title = "Skill Clearance Approved";
      const message = `Your Week ${weekNumber} submission for ${subject} has been Cleared by ${verifiedBy || "SME"}.`;
      await dispatchSystemNotification(db, {
        userIds: [mentorId], title, message,
        link: "/mentor?tab=my_skill_tracker",
        type: "success", domain: "notifications", action: "skill_verdict_cleared",
        dedupeKey: `skill-clearance:${writtenId}:cleared`,
        payload: { clearanceId: writtenId, weekNumber, subject, status }
      }).catch(() => {});
    }

    // Presentation only - the panel refetches the roll-up after a successful POST, so a
    // read-back failure must not turn an already-saved verdict into "Failed to record".
    let row: any = null;
    try {
      row = await db.get("SELECT * FROM mentor_skill_clearances WHERE id = ?", writtenId);
    } catch (readErr: any) {
      console.warn("POST /api/skill-tracker: verdict written but read-back failed:", readErr?.message);
    }

    return NextResponse.json({
      success: true,
      message: `Skill verdict recorded: ${status}.`,
      clearance: row
    });
  } catch (err: any) {
    console.error("POST /api/skill-tracker error:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to record skill verdict" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, { allowedRoles: ["mentor", "sme", "cm", "kam", "admin"] });
    if (errorResponse) return errorResponse;
    const db = await getDb();
    await ensureMigration("mentor_skill_clearances");
    await ensureMigration("mentor_plans_and_clearances_submission_link").catch(() => {});
    await ensureMigration("mentor_weekly_plans");

    const body = await request.json();
    const { mentorId, mentorName, collegeId, subject, weekNumber, submissionLink } = body;

    if (!mentorId || !subject || !weekNumber) {
      return NextResponse.json(
        { success: false, message: "Missing required fields: mentorId, subject, weekNumber." },
        { status: 400 }
      );
    }

    const cleanLink = (submissionLink || "").trim();
    const nowStr = new Date().toISOString();
    const wk = parseInt(String(weekNumber), 10);
    const plan = await db.get(
      "SELECT id, submission_link FROM mentor_weekly_plans WHERE mentor_id = ? AND LOWER(TRIM(subject)) = LOWER(TRIM(?)) AND week_number = ? ORDER BY updated_at DESC LIMIT 1",
      mentorId, subject, wk
    );

    // A mentor may submit their own work once; only an explicit reviewer
    // revision request unlocks a replacement submission.
    if (auth?.user.role === "mentor") {
      if (auth.user.reference_id !== mentorId) {
        return NextResponse.json({ success: false, message: "You can only submit work for your own mentor account." }, { status: 403 });
      }
      const existingSubmission = await db.get(
        "SELECT status, submission_link FROM mentor_skill_clearances WHERE mentor_id = ? AND LOWER(TRIM(subject)) = LOWER(TRIM(?)) AND week_number = ? AND scope = 'week'",
        mentorId, subject, wk
      );
      const revisionRequested = existingSubmission?.status === "not_cleared" || existingSubmission?.status === "needs_revision";
      if ((existingSubmission?.submission_link || plan?.submission_link) && !revisionRequested) {
        return NextResponse.json(
          { success: false, message: "This work has already been submitted and is locked until an SME requests a revision." },
          { status: 409 }
        );
      }
      if (!cleanLink) {
        return NextResponse.json({ success: false, message: "A submission link or document is required." }, { status: 400 });
      }
    }

    // 1. Update weekly plan if found
    if (plan?.id) {
      await db.run(
        "UPDATE mentor_weekly_plans SET submission_link = ?, material_url = ?, updated_at = ? WHERE id = ?",
        cleanLink, cleanLink, nowStr, plan.id
      ).catch(() => {});
    }

    // 2. Upsert clearance record with submission_link
    const clearance = await db.get(
      "SELECT id, status, verified_by FROM mentor_skill_clearances WHERE mentor_id = ? AND LOWER(TRIM(subject)) = LOWER(TRIM(?)) AND week_number = ? AND scope = 'week'",
      mentorId, subject, wk
    );

    const isRevision = clearance?.status === "not_cleared" || clearance?.status === "needs_revision";
    const nextStatus = isRevision ? "pending" : (clearance?.status || "pending");

    if (clearance?.id) {
      await db.run(
        "UPDATE mentor_skill_clearances SET submission_link = ?, status = ?, updated_at = ? WHERE id = ?",
        cleanLink, nextStatus, nowStr, clearance.id
      ).catch(() => {});
    } else {
      const newId = deterministicClearanceId([mentorId, normalizeDedupeKey(subject), wk, "week"]);
      const resolvedType = deriveSubjectType(subject, "Skill");
      await db.run(
        `INSERT INTO mentor_skill_clearances (
          id, college_id, mentor_id, mentor_name, subject, subject_type,
          week_number, scope, status, submission_link, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'week', 'pending', ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           submission_link = EXCLUDED.submission_link, status = EXCLUDED.status,
           updated_at = EXCLUDED.updated_at`,
        newId, collegeId || null, mentorId, mentorName || null, subject, resolvedType,
        wk, cleanLink, nowStr, nowStr
      ).catch(() => {});
    }

    if (isRevision && cleanLink) {
      const title = "Skill Work Re-submitted";
      const message = `${mentorName || mentorId} has re-submitted Week ${wk} work for ${subject} following your feedback.`;
      await dispatchSystemNotification(db, {
        userIds: [clearance.verified_by || "sme"], title, message,
        link: "/sme?tab=skill_approvals",
        type: "info", domain: "notifications", action: "skill_resubmitted",
        dedupeKey: `skill-resubmission:${clearance.id}`,
        payload: { clearanceId: clearance.id, weekNumber: wk, subject }
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      message: "Submission link updated successfully.",
      submission_link: cleanLink
    });
  } catch (err: any) {
    console.error("PATCH /api/skill-tracker error:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to update submission link" },
      { status: 500 }
    );
  }
}
