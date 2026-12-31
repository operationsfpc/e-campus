import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { normalizeRole, requireAuth } from "@/lib/authGuard";
import {
  cleanRegNo,
  extractCodingUsername,
  getExternalCodingPool,
  isExternalCodingDbConfigured,
  normalizeCollegeKey,
} from "@/lib/externalCodingDb";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface CacheEntry {
  data: any;
  timestamp: number;
}
const cache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 3 * 60 * 1000;

export async function GET(req: NextRequest) {
  const { auth, errorResponse } = await requireAuth(req);
  if (errorResponse || !auth) return errorResponse!;

  const role = normalizeRole(auth.user.role);
  const selfId = auth.user.reference_id || auth.user.id || "";
  const selfEmail = (auth.user.email || "").trim().toLowerCase();
  const selfCollegeId = auth.user.college_id || "";

  const { searchParams } = req.nextUrl;
  const scope = searchParams.get("scope") || "detail"; // "detail" | "overview"
  const requestedPersonType = searchParams.get("personType") === "mentor" ? "mentor" : "student";
  const requestedId = (searchParams.get("id") || searchParams.get("studentId") || "").trim();
  const requestedCollegeId = (searchParams.get("collegeId") || selfCollegeId || "").trim();

  // ── RBAC enforcement ────────────────────────────────────────────────
  if (scope === "overview") {
    if (!["cm", "kam", "admin", "mentor"].includes(role)) {
      return NextResponse.json(
        { success: false, message: "Forbidden: overview requires faculty or manager access." },
        { status: 403 }
      );
    }
  } else if (role === "student") {
    if (requestedPersonType === "mentor") {
      return NextResponse.json(
        { success: false, message: "Forbidden: students cannot inspect mentor coding profiles." },
        { status: 403 }
      );
    }
    if (requestedId && requestedId !== selfId && requestedId.toLowerCase() !== selfEmail) {
      return NextResponse.json(
        { success: false, message: "Forbidden: students may only view their own solved questions." },
        { status: 403 }
      );
    }
  } else if (role === "mentor" && requestedPersonType === "mentor" && requestedId && requestedId !== selfId) {
    return NextResponse.json(
      { success: false, message: "Forbidden: mentors may only view their own coding profile." },
      { status: 403 }
    );
  }

  const effectiveCollegeId =
    role === "admin" || role === "kam"
      ? requestedCollegeId || selfCollegeId
      : selfCollegeId || requestedCollegeId;

  if (!isExternalCodingDbConfigured()) {
    return NextResponse.json({
      success: true,
      configured: false,
      message: "Coding analytics database (HACKERRANK_LEETCODE_DB_URL) is not configured on this server.",
      leetcode: { found: false, solvedTotal: 0, solvedEasy: 0, solvedMedium: 0, solvedHard: 0, ranking: null, problems: [], monthlyActivity: [] },
      hackerrank: { found: false, totalSolved: 0, totalAttempted: 0, contestsCount: 0, contests: [], questions: [] },
      students: [],
      mentors: [],
    });
  }

  const pool = getExternalCodingPool();
  if (!pool) {
    return NextResponse.json({ success: true, configured: false, leetcode: { found: false, problems: [] }, hackerrank: { found: false, questions: [], contests: [] } });
  }

  const localDb = await getDb();

  // Resolve college name for external DB lookup
  let collegeName = searchParams.get("collegeName") || "";
  if (!collegeName && effectiveCollegeId) {
    const clg = await localDb
      .get("SELECT name FROM colleges WHERE id = ? LIMIT 1", [effectiveCollegeId])
      .catch(() => null);
    if (clg?.name) collegeName = clg.name;
  }
  const resolvedCollege = normalizeCollegeKey(collegeName || effectiveCollegeId);

  /* ───────────────────────────────────────────────────────────────────
     OVERVIEW MODE: Campus-wide Students + Mentors summary (CM/KAM/Admin; Mentor gets students)
     ─────────────────────────────────────────────────────────────────── */
  if (scope === "overview") {
    const cacheKey = `overview:${role}:${effectiveCollegeId}:${resolvedCollege.toLowerCase()}`;
    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return NextResponse.json({ success: true, configured: true, fromCache: true, ...cached.data });
    }

    const [localStudents, localMentors] = await Promise.all([
      effectiveCollegeId
        ? localDb
            .all(
              `SELECT id, name, email, register_number, roll_number, department, classgroup, semester, section, status, leetcode_link, hackerrank_link
               FROM students
               WHERE college_id = ? AND LOWER(COALESCE(status, 'Active')) NOT IN ('graduated', 'left', 'discontinued')
               ORDER BY classgroup, name`,
              [effectiveCollegeId]
            )
            .catch(() => [])
        : Promise.resolve([]),
      role !== "mentor" && effectiveCollegeId
        ? localDb
            .all(
              `SELECT id, name, email, department, mentor_group, status
               FROM mentors
               WHERE college_id = ? AND LOWER(COALESCE(status, 'Active')) <> 'inactive'
               ORDER BY name`,
              [effectiveCollegeId]
            )
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const extClient = await pool.connect().catch(() => null);
    if (!extClient) {
      return NextResponse.json({
        success: true,
        configured: true,
        unreachable: true,
        message: "External coding analytics database is temporarily unreachable.",
        students: [],
        mentors: [],
      });
    }

    try {
      const mentorEmails = (localMentors as any[])
        .map((m) => String(m.email || "").trim().toLowerCase())
        .filter(Boolean);

      const [lcRes, lcCompRes, hcRes, hcProgRes, lcMentorRes, hcMentorRes] = await Promise.all([
        extClient
          .query(
            `SELECT s.id, s.name, s.register_number, s.email, s.username, s.profile_url,
                    s.ranking, s.solved_easy, s.solved_medium, s.solved_hard, s.solved_total, s.last_synced_at
             FROM lc_students s
             LEFT JOIN lc_colleges c ON c.id = s.college_id
             WHERE LOWER(c.name) = LOWER($1)
                OR LOWER(c.name) ILIKE '%' || LOWER($1) || '%'
                OR LOWER($1) ILIKE '%' || LOWER(c.name) || '%'`,
            [resolvedCollege]
          )
          .catch(() => ({ rows: [] })),
        extClient
          .query(
            `SELECT pc.student_id, COUNT(*)::int AS tracked_solved
             FROM lc_practice_completions pc
             JOIN lc_students s ON s.id = pc.student_id
             LEFT JOIN lc_colleges c ON c.id = s.college_id
             WHERE LOWER(c.name) = LOWER($1)
                OR LOWER(c.name) ILIKE '%' || LOWER($1) || '%'
                OR LOWER($1) ILIKE '%' || LOWER(c.name) || '%'
             GROUP BY pc.student_id`,
            [resolvedCollege]
          )
          .catch(() => ({ rows: [] })),
        extClient
          .query(
            `SELECT id, name, email, register_no, hr_username, username_key
             FROM hc_students
             WHERE LOWER(college) = LOWER($1)
                OR LOWER(college) ILIKE '%' || LOWER($1) || '%'
                OR LOWER($1) ILIKE '%' || LOWER(college) || '%'`,
            [resolvedCollege]
          )
          .catch(() => ({ rows: [] })),
        extClient
          .query(
            `SELECT sp.username_key,
                    COUNT(*) FILTER (WHERE sp.solved = true)::int AS solved_count,
                    COUNT(*) FILTER (WHERE sp.attempted = true)::int AS attempted_count,
                    COUNT(DISTINCT sp.slug)::int AS contests_count,
                    COALESCE(SUM(sp.points) FILTER (WHERE sp.solved = true), 0)::float AS total_points,
                    MAX(sp.last_synced_at) AS last_synced_at
             FROM hc_student_progress sp
             JOIN hc_contests c ON LOWER(c.slug) = LOWER(sp.slug)
             WHERE LOWER(c.college) = LOWER($1)
                OR LOWER(c.college) ILIKE '%' || LOWER($1) || '%'
                OR LOWER($1) ILIKE '%' || LOWER(c.college) || '%'
             GROUP BY sp.username_key`,
            [resolvedCollege]
          )
          .catch(() => ({ rows: [] })),
        // Mentors are stored under "FACE Prep Campus" / "FACE Prep Campus Mentors" in obtuzeqstivzrcmtkzvp,
        // not under the individual student college name — look them up by exact local mentor email.
        mentorEmails.length > 0
          ? extClient
              .query(
                `SELECT s.id, s.name, s.register_number, s.email, s.username, s.profile_url,
                        s.ranking, s.solved_easy, s.solved_medium, s.solved_hard, s.solved_total, s.last_synced_at
                 FROM lc_students s
                 WHERE LOWER(TRIM(s.email)) = ANY($1::text[])`,
                [mentorEmails]
              )
              .catch(() => ({ rows: [] }))
          : Promise.resolve({ rows: [] }),
        mentorEmails.length > 0
          ? extClient
              .query(
                `SELECT id, name, email, register_no, hr_username, username_key
                 FROM hc_students
                 WHERE LOWER(TRIM(email)) = ANY($1::text[])`,
                [mentorEmails]
              )
              .catch(() => ({ rows: [] }))
          : Promise.resolve({ rows: [] }),
      ]);

      const mentorHcKeys = (hcMentorRes.rows as any[])
        .map((r) => String(r.username_key || r.hr_username || "").trim().toLowerCase())
        .filter(Boolean);
      const mentorLcIds = (lcMentorRes.rows as any[]).map((r) => r.id).filter(Boolean);

      const [hcMentorProgRes, lcMentorCompRes] = await Promise.all([
        mentorHcKeys.length > 0
          ? extClient
              .query(
                `SELECT LOWER(sp.username_key) AS username_key,
                        COUNT(*) FILTER (WHERE sp.solved = true)::int AS solved_count,
                        COUNT(*) FILTER (WHERE sp.attempted = true)::int AS attempted_count,
                        COUNT(DISTINCT sp.slug)::int AS contests_count,
                        COALESCE(SUM(sp.points) FILTER (WHERE sp.solved = true), 0)::float AS total_points,
                        MAX(sp.last_synced_at) AS last_synced_at
                 FROM hc_student_progress sp
                 WHERE LOWER(sp.username_key) = ANY($1::text[])
                 GROUP BY LOWER(sp.username_key)`,
                [mentorHcKeys]
              )
              .catch(() => ({ rows: [] }))
          : Promise.resolve({ rows: [] }),
        mentorLcIds.length > 0
          ? extClient
              .query(
                `SELECT student_id, COUNT(*)::int AS tracked_solved
                 FROM lc_practice_completions
                 WHERE student_id = ANY($1::bigint[])
                 GROUP BY student_id`,
                [mentorLcIds]
              )
              .catch(() => ({ rows: [] }))
          : Promise.resolve({ rows: [] }),
      ]);

      const lcTrackedByStudentId = new Map<string, number>();
      for (const r of [...(lcCompRes.rows as any[]), ...(lcMentorCompRes.rows as any[])]) {
        lcTrackedByStudentId.set(String(r.student_id), Number(r.tracked_solved || 0));
      }

      const lcByReg = new Map<string, any>();
      const lcByEmail = new Map<string, any>();
      const lcByUser = new Map<string, any>();
      for (const r of lcRes.rows as any[]) {
        const entry = { ...r, trackedSolved: lcTrackedByStudentId.get(String(r.id)) || 0 };
        if (r.register_number) lcByReg.set(cleanRegNo(r.register_number), entry);
        if (r.email) lcByEmail.set(String(r.email).trim().toLowerCase(), entry);
        if (r.username) lcByUser.set(String(r.username).trim().toLowerCase(), entry);
      }
      const lcMentorByEmail = new Map<string, any>();
      for (const r of lcMentorRes.rows as any[]) {
        const em = String(r.email || "").trim().toLowerCase();
        if (em) lcMentorByEmail.set(em, { ...r, trackedSolved: lcTrackedByStudentId.get(String(r.id)) || 0 });
      }

      const hcAggByKey = new Map<string, any>();
      for (const r of [...(hcProgRes.rows as any[]), ...(hcMentorProgRes.rows as any[])]) {
        const k = String(r.username_key || "").trim().toLowerCase();
        if (k) hcAggByKey.set(k, r);
      }

      const hcByReg = new Map<string, any>();
      const hcByEmail = new Map<string, any>();
      const hcByUser = new Map<string, any>();
      for (const r of hcRes.rows as any[]) {
        const uk = String(r.username_key || r.hr_username || "").trim().toLowerCase();
        const agg = hcAggByKey.get(uk);
        const entry = {
          username: r.hr_username || "",
          solved: Number(agg?.solved_count || 0),
          attempted: Number(agg?.attempted_count || 0),
          contestsCount: Number(agg?.contests_count || 0),
          totalPoints: Number(agg?.total_points || 0),
          lastSyncedAt: agg?.last_synced_at || null,
        };
        if (r.register_no) hcByReg.set(cleanRegNo(r.register_no), entry);
        if (r.email) hcByEmail.set(String(r.email).trim().toLowerCase(), entry);
        if (uk) hcByUser.set(uk, entry);
      }
      const hcMentorByEmail = new Map<string, any>();
      for (const r of hcMentorRes.rows as any[]) {
        const em = String(r.email || "").trim().toLowerCase();
        const uk = String(r.username_key || r.hr_username || "").trim().toLowerCase();
        const agg = hcAggByKey.get(uk);
        if (em) {
          hcMentorByEmail.set(em, {
            username: r.hr_username || "",
            solved: Number(agg?.solved_count || 0),
            attempted: Number(agg?.attempted_count || 0),
            contestsCount: Number(agg?.contests_count || 0),
            totalPoints: Number(agg?.total_points || 0),
            lastSyncedAt: agg?.last_synced_at || null,
          });
        }
      }

      const studentsOut = (localStudents as any[]).map((s) => {
        const reg = cleanRegNo(s.register_number || s.roll_number || s.id);
        const idClean = cleanRegNo(s.id);
        const em = String(s.email || "").trim().toLowerCase();
        const lcUser = extractCodingUsername(s.leetcode_link).toLowerCase();
        const hrUser = extractCodingUsername(s.hackerrank_link).toLowerCase();
        const lc = lcByReg.get(reg) || lcByReg.get(idClean) || lcByEmail.get(em) || (lcUser ? lcByUser.get(lcUser) : null) || null;
        const hr = hcByReg.get(reg) || hcByReg.get(idClean) || hcByEmail.get(em) || (hrUser ? hcByUser.get(hrUser) : null) || null;
        return {
          id: s.id,
          name: s.name,
          email: s.email,
          department: s.department || "",
          classGroup: s.classgroup || "",
          semester: s.semester || "",
          section: s.section || "",
          leetcode: lc
            ? {
                found: true,
                username: lc.username,
                solvedTotal: Number(lc.solved_total || 0),
                solvedEasy: Number(lc.solved_easy || 0),
                solvedMedium: Number(lc.solved_medium || 0),
                solvedHard: Number(lc.solved_hard || 0),
                trackedSolved: Number(lc.trackedSolved || 0),
                ranking: lc.ranking ? Number(lc.ranking) : null,
                lastSyncedAt: lc.last_synced_at || null,
              }
            : null,
          hackerrank: hr
            ? {
                found: true,
                username: hr.username,
                solved: hr.solved,
                attempted: hr.attempted,
                contestsCount: hr.contestsCount,
                totalPoints: hr.totalPoints,
                lastSyncedAt: hr.lastSyncedAt,
              }
            : null,
        };
      });

      const mentorsOut = (localMentors as any[]).map((m) => {
        const em = String(m.email || "").trim().toLowerCase();
        const lc = em ? lcMentorByEmail.get(em) || lcByEmail.get(em) || null : null;
        const hr = em ? hcMentorByEmail.get(em) || hcByEmail.get(em) || null : null;
        return {
          id: m.id,
          name: m.name,
          email: m.email,
          department: m.department || m.mentor_group || "",
          leetcode: lc
            ? {
                found: true,
                username: lc.username,
                solvedTotal: Number(lc.solved_total || 0),
                solvedEasy: Number(lc.solved_easy || 0),
                solvedMedium: Number(lc.solved_medium || 0),
                solvedHard: Number(lc.solved_hard || 0),
                trackedSolved: Number(lc.trackedSolved || 0),
                ranking: lc.ranking ? Number(lc.ranking) : null,
                lastSyncedAt: lc.last_synced_at || null,
              }
            : null,
          hackerrank: hr
            ? {
                found: true,
                username: hr.username,
                solved: hr.solved,
                attempted: hr.attempted,
                contestsCount: hr.contestsCount,
                totalPoints: hr.totalPoints,
                lastSyncedAt: hr.lastSyncedAt,
              }
            : null,
        };
      });

      const payload = {
        collegeMatched: resolvedCollege,
        students: studentsOut,
        mentors: mentorsOut,
      };
      cache.set(cacheKey, { data: payload, timestamp: Date.now() });
      return NextResponse.json({ success: true, configured: true, ...payload });
    } finally {
      extClient.release();
    }
  }

  /* ───────────────────────────────────────────────────────────────────
     DETAIL MODE: Single Student or Mentor full question-level progress
     ─────────────────────────────────────────────────────────────────── */
  let personName = "";
  let personEmail = "";
  let personReg = "";
  let personLcUrl = "";
  let personHrUrl = "";
  let personCollegeId = effectiveCollegeId;

  if (requestedPersonType === "mentor") {
    const targetMentorId = requestedId || selfId;
    const mRow = await localDb
      .get("SELECT id, name, email, college_id FROM mentors WHERE id = ? OR LOWER(email) = LOWER(?) LIMIT 1", [
        targetMentorId,
        targetMentorId,
      ])
      .catch(() => null);
    if (!mRow) {
      return NextResponse.json({ success: false, message: "Mentor not found." }, { status: 404 });
    }
    if (role !== "admin" && role !== "kam" && selfCollegeId && mRow.college_id && mRow.college_id !== selfCollegeId) {
      return NextResponse.json({ success: false, message: "Forbidden: mentor is outside your campus." }, { status: 403 });
    }
    personName = mRow.name || "";
    personEmail = (mRow.email || "").trim().toLowerCase();
    personCollegeId = mRow.college_id || personCollegeId;
  } else {
    const targetStudentId = requestedId || selfId;
    const sRow = await localDb
      .get(
        `SELECT id, name, email, register_number, roll_number, college_id, leetcode_link, hackerrank_link
         FROM students
         WHERE id = ? OR roll_number = ? OR register_number = ? OR LOWER(email) = LOWER(?)
         LIMIT 1`,
        [targetStudentId, targetStudentId, targetStudentId, targetStudentId]
      )
      .catch(() => null);
    if (!sRow) {
      return NextResponse.json({ success: false, message: "Student not found." }, { status: 404 });
    }
    if (role !== "admin" && role !== "kam" && selfCollegeId && sRow.college_id && sRow.college_id !== selfCollegeId) {
      return NextResponse.json({ success: false, message: "Forbidden: student is outside your campus." }, { status: 403 });
    }
    personName = sRow.name || "";
    personEmail = (sRow.email || "").trim().toLowerCase();
    personReg = cleanRegNo(sRow.register_number || sRow.roll_number || sRow.id);
    personLcUrl = sRow.leetcode_link || "";
    personHrUrl = sRow.hackerrank_link || "";
    personCollegeId = sRow.college_id || personCollegeId;
  }

  const lcUser = extractCodingUsername(personLcUrl).toLowerCase();
  const hrUser = extractCodingUsername(personHrUrl).toLowerCase();

  const detailCacheKey = `detail:${requestedPersonType}:${personCollegeId}:${personReg}:${personEmail}:${lcUser}:${hrUser}`;
  const cachedDetail = cache.get(detailCacheKey);
  if (cachedDetail && Date.now() - cachedDetail.timestamp < CACHE_TTL_MS) {
    return NextResponse.json({ success: true, configured: true, fromCache: true, ...cachedDetail.data });
  }

  const extClient = await pool.connect().catch(() => null);
  if (!extClient) {
    return NextResponse.json({
      success: true,
      configured: true,
      unreachable: true,
      message: "External coding analytics database is temporarily unreachable.",
      person: { type: requestedPersonType, name: personName, email: personEmail },
      leetcode: { found: false, solvedTotal: 0, solvedEasy: 0, solvedMedium: 0, solvedHard: 0, ranking: null, problems: [], monthlyActivity: [] },
      hackerrank: { found: false, totalSolved: 0, totalAttempted: 0, contestsCount: 0, contests: [], questions: [] },
    });
  }

  try {
    const [lcRowRes, hcRowRes] = await Promise.all([
      extClient
        .query(
          `SELECT id, name, username, profile_url, ranking, contest_rating,
                  solved_easy, solved_medium, solved_hard, solved_total,
                  baseline_total, last_synced_at
           FROM lc_students
           WHERE ($1 != '' AND LOWER(REPLACE(register_number, ' ', '')) = $1)
              OR ($2 != '' AND LOWER(TRIM(email)) = $2)
              OR ($3 != '' AND LOWER(TRIM(username)) = $3)
           ORDER BY
             CASE
               WHEN $1 != '' AND LOWER(REPLACE(register_number, ' ', '')) = $1 THEN 1
               WHEN $2 != '' AND LOWER(TRIM(email)) = $2 THEN 2
               ELSE 3
             END,
             solved_total DESC NULLS LAST
           LIMIT 1`,
          [personReg, personEmail, lcUser]
        )
        .catch(() => ({ rows: [] })),
      extClient
        .query(
          `SELECT id, name, email, register_no, hr_username, username_key
           FROM hc_students
           WHERE ($1 != '' AND LOWER(REPLACE(register_no, ' ', '')) = $1)
              OR ($2 != '' AND LOWER(TRIM(email)) = $2)
              OR ($3 != '' AND (LOWER(TRIM(hr_username)) = $3 OR LOWER(TRIM(username_key)) = $3))
           ORDER BY
             CASE
               WHEN $1 != '' AND LOWER(REPLACE(register_no, ' ', '')) = $1 THEN 1
               WHEN $2 != '' AND LOWER(TRIM(email)) = $2 THEN 2
               ELSE 3
             END
           LIMIT 1`,
          [personReg, personEmail, hrUser]
        )
        .catch(() => ({ rows: [] })),
    ]);

    const lcRow = lcRowRes.rows[0] || null;
    const hcRow = hcRowRes.rows[0] || null;
    const resolvedHrKey = String(hcRow?.username_key || hcRow?.hr_username || hrUser || "").trim().toLowerCase();

    const [lcProblemsRes, lcMonthlyRes, hcQuestionsRes] = await Promise.all([
      lcRow
        ? extClient
            .query(
              `SELECT p.id, p.title, p.slug, p.url, p.difficulty, p.topic, p.domain, pc.completed_at
               FROM lc_practice_completions pc
               JOIN lc_practice_problems p ON p.id = pc.problem_id
               WHERE pc.student_id = $1
               ORDER BY pc.completed_at DESC NULLS LAST
               LIMIT 500`,
              [lcRow.id]
            )
            .catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
      lcRow
        ? extClient
            .query(
              `SELECT ym, submissions
               FROM lc_monthly_activity
               WHERE student_id = $1
               ORDER BY ym DESC
               LIMIT 18`,
              [lcRow.id]
            )
            .catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
      resolvedHrKey
        ? extClient
            .query(
              `SELECT sp.slug AS contest_slug,
                      COALESCE(c.name, sp.slug) AS contest_name,
                      sp.question,
                      t.topic,
                      qc.category,
                      sp.points::float AS points,
                      sp.max_score::float AS max_score,
                      sp.solved,
                      sp.attempted,
                      sp.first_solved_at,
                      sp.last_synced_at
               FROM hc_student_progress sp
               LEFT JOIN hc_contests c ON LOWER(c.slug) = LOWER(sp.slug)
               LEFT JOIN hc_topics t ON LOWER(t.slug) = LOWER(sp.slug) AND LOWER(t.question) = LOWER(sp.question)
               LEFT JOIN hc_question_categories qc ON LOWER(qc.slug) = LOWER(sp.slug) AND LOWER(qc.question) = LOWER(sp.question)
               WHERE LOWER(sp.username_key) = $1
               ORDER BY sp.solved DESC, sp.first_solved_at DESC NULLS LAST, c.name, sp.question
               LIMIT 500`,
              [resolvedHrKey]
            )
            .catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
    ]);

    const contestMap = new Map<string, any>();
    let totalSolved = 0;
    let totalAttempted = 0;
    let lastHcSync: string | null = null;
    for (const q of hcQuestionsRes.rows as any[]) {
      if (q.solved) totalSolved++;
      if (q.attempted) totalAttempted++;
      if (q.last_synced_at && (!lastHcSync || new Date(q.last_synced_at) > new Date(lastHcSync))) {
        lastHcSync = q.last_synced_at;
      }
      if (!contestMap.has(q.contest_slug)) {
        contestMap.set(q.contest_slug, {
          slug: q.contest_slug,
          contestName: q.contest_name || q.contest_slug,
          solved: 0,
          attempted: 0,
          points: 0,
          maxScore: 0,
        });
      }
      const c = contestMap.get(q.contest_slug)!;
      if (q.solved) c.solved++;
      if (q.attempted) c.attempted++;
      c.points += Number(q.points || 0);
      c.maxScore += Number(q.max_score || 0);
    }

    const detailData = {
      person: {
        type: requestedPersonType,
        name: personName,
        email: personEmail,
      },
      leetcode: {
        found: Boolean(lcRow),
        username: lcRow?.username || lcUser || null,
        profileUrl: lcRow?.profile_url || personLcUrl || (lcRow?.username ? `https://leetcode.com/u/${lcRow.username}/` : null),
        ranking: lcRow?.ranking ? Number(lcRow.ranking) : null,
        solvedTotal: Number(lcRow?.solved_total || 0),
        solvedEasy: Number(lcRow?.solved_easy || 0),
        solvedMedium: Number(lcRow?.solved_medium || 0),
        solvedHard: Number(lcRow?.solved_hard || 0),
        baselineTotal: lcRow?.baseline_total != null ? Number(lcRow.baseline_total) : null,
        lastSyncedAt: lcRow?.last_synced_at || null,
        problems: (lcProblemsRes.rows as any[]).map((p) => ({
          id: String(p.id),
          title: p.title,
          slug: p.slug,
          url: p.url || (p.slug ? `https://leetcode.com/problems/${p.slug}/` : null),
          difficulty: p.difficulty || "Unknown",
          topic: p.topic || "",
          domain: p.domain || "",
          completedAt: p.completed_at || null,
        })),
        monthlyActivity: (lcMonthlyRes.rows as any[]).map((m) => ({
          ym: m.ym,
          submissions: Number(m.submissions || 0),
        })),
      },
      hackerrank: {
        found: Boolean(hcRow || hcQuestionsRes.rows.length > 0),
        username: hcRow?.hr_username || resolvedHrKey || null,
        profileUrl:
          personHrUrl ||
          (hcRow?.hr_username ? `https://www.hackerrank.com/profile/${hcRow.hr_username}` : null),
        totalSolved,
        totalAttempted,
        contestsCount: contestMap.size,
        lastSyncedAt: lastHcSync,
        contests: Array.from(contestMap.values()),
        questions: (hcQuestionsRes.rows as any[]).map((q) => ({
          contestSlug: q.contest_slug,
          contestName: q.contest_name || q.contest_slug,
          question: q.question,
          topic: q.topic || "",
          category: q.category || "",
          points: Number(q.points || 0),
          maxScore: Number(q.max_score || 0),
          solved: Boolean(q.solved),
          attempted: Boolean(q.attempted),
          firstSolvedAt: q.first_solved_at || null,
        })),
      },
    };

    cache.set(detailCacheKey, { data: detailData, timestamp: Date.now() });
    return NextResponse.json({ success: true, configured: true, ...detailData });
  } finally {
    extClient.release();
  }
}
