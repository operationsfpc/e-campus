export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const revalidate = 0;

import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { getDb, type QueryFailure } from "@/lib/db";
import { deriveSubjectType, upsertWeekSkillVerdict } from "@/lib/skillTracker";
import { resolveSmeWorkspaceScope, isWeeklyPlanInSmeScope } from "@/lib/smeScope";
import { requireAuth } from "@/lib/authGuard";
import { ensureMigration } from "@/lib/migrations";
import { generateId } from "@/lib/id";
import { dispatchSystemNotification } from "@/lib/notifications";
import { isTimeSlotMatch } from "@/lib/utils";

const noCacheHeaders = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  "Pragma": "no-cache",
  "Expires": "0",
};

export async function GET(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request);
    if (errorResponse) return errorResponse;
    const db = await getDb();
    await ensureMigration("mentor_weekly_plans");
    // The verdict enrichment below reads this table, so it must exist before a failed
    // read can be treated as a real database problem rather than a missing migration.
    await ensureMigration("mentor_skill_clearances");
    // Review history is part of the audit payload; ensure it before the batched read.
    await ensureMigration("weekly_plan_reviews");
    const { searchParams } = new URL(request.url);

    const collegeId = searchParams.get("collegeId");
    const mentorId = searchParams.get("mentorId");
    const weekNumber = searchParams.get("weekNumber");
    const classGroup = searchParams.get("classGroup");
    const subject = searchParams.get("subject");
    const includeAudit = searchParams.get("includeAudit") === "true";

    let query = "SELECT * FROM mentor_weekly_plans WHERE 1=1";
    const params: any[] = [];

    if (collegeId && collegeId !== "all") {
      query += " AND college_id = ?";
      params.push(collegeId);
    }
    if (mentorId && mentorId !== "all") {
      query += " AND mentor_id = ?";
      params.push(mentorId);
    }
    if (weekNumber && weekNumber !== "all") {
      query += " AND week_number = ?";
      params.push(parseInt(weekNumber, 10));
    }
    if (classGroup && classGroup !== "all") {
      query += " AND LOWER(TRIM(class_group)) = LOWER(TRIM(?))";
      params.push(classGroup);
    }
    if (subject && subject !== "all") {
      query += " AND LOWER(TRIM(subject)) = LOWER(TRIM(?))";
      params.push(subject);
    }

    query += " ORDER BY week_number ASC, updated_at DESC";

    // ── Every remaining read is independent of the others (all parameters come from the
    // query string), so the slices are issued as one batched group instead of four more
    // sequential awaits. Each used to end with `.catch(() => [])`, which made a database
    // failure look like "no plans yet" - and a failed subjects/clearances slice rendered
    // every Skill verdict as pending.
    const withAudit = !!(includeAudit || mentorId || collegeId);
    const slices: { label: string; sql: string; params: any[] }[] = [{ label: "mentor_weekly_plans", sql: query, params }];

    if (withAudit) {
      // Fetch related conducted topics from academic_tracker and demos if requested or relevant
      let trackerQuery = "SELECT id, date, period_slot, class_group, subject, unit, topic, comments, status, mentor_id, weekly_plan_id, weekly_plan_week FROM academic_tracker WHERE 1=1";
      const trackerParams: any[] = [];
      if (mentorId && mentorId !== "all") {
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
      trackerQuery += " ORDER BY date DESC LIMIT 300";
      slices.push({ label: "academic_tracker", sql: trackerQuery, params: trackerParams });

      // Demo rows only feed the audit summary, which read-oriented list calls (the SME
      // queue at "all campuses") never render. Fetching them unscoped on every queue
      // load was pure waste — only read them for a concrete mentor/campus scope.
      const hasConcreteScope =
        !!(mentorId && mentorId !== "all") || !!(collegeId && collegeId !== "all");
      if (hasConcreteScope) {
        let demoQuery = "SELECT id, mentorId, mentorName, smeId, smeName, dateStr, timeSlot, subject, stream, week, status, marks, comments FROM demo_sessions WHERE 1=1";
        const demoParams: any[] = [];
        if (mentorId && mentorId !== "all") {
          demoQuery += " AND mentorId = ?";
          demoParams.push(mentorId);
        }
        demoQuery += " ORDER BY dateStr DESC LIMIT 100";
        slices.push({ label: "demo_sessions", sql: demoQuery, params: demoParams });
      }
    }

    slices.push(
      { label: "subjects", sql: "SELECT name, type, department, mentor_group, subject_group FROM subjects", params: [] },
      {
        label: "mentor_skill_clearances",
        // Bounded: verdicts for plans from long ago matter far less than not scanning
        // the whole clearances table on every weekly-plan list load.
        sql: "SELECT mentor_id, subject, week_number, scope, status, score, remarks, verified_by, verified_at FROM mentor_skill_clearances ORDER BY verified_at DESC LIMIT 2000",
        params: []
      }
    );

    if (withAudit) {
      // Scoped like the plans slice (no plan-id IN list) so the whole read stays one
      // batched round trip. Rows are grouped by plan_id below. Newest-first with a cap
      // so the read stays bounded as history grows; buckets are re-sorted oldest-first
      // in memory before use.
      let reviewQuery = "SELECT * FROM weekly_plan_reviews WHERE 1=1";
      const reviewParams: any[] = [];
      if (collegeId && collegeId !== "all") {
        reviewQuery += " AND college_id = ?";
        reviewParams.push(collegeId);
      }
      if (mentorId && mentorId !== "all") {
        reviewQuery += " AND mentor_id = ?";
        reviewParams.push(mentorId);
      }
      reviewQuery += " ORDER BY created_at DESC LIMIT 2000";
      slices.push({ label: "weekly_plan_reviews", sql: reviewQuery, params: reviewParams });
    }

    const failedSlices: QueryFailure[] = [];
    const batch = await db.multiQuery(slices, failedSlices);
    if (failedSlices.length > 0) {
      const labels = failedSlices.map(f => slices.find(s => s.sql === f.sql)?.label || "unknown");
      console.error("GET /api/weekly-plan partial read:", failedSlices.map(f => `${f.sql.slice(0, 80)} → ${f.error}`).join(" | "));
      return NextResponse.json(
        { success: false, message: `Weekly plans could not be loaded (${labels.join(", ")}). Please retry.` },
        { status: 500 }
      );
    }

    const sliceRows = new Map<string, any[]>();
    slices.forEach((s, i) => sliceRows.set(s.label, batch[i] || []));
    let rows: any[] = sliceRows.get("mentor_weekly_plans") || [];
    const conductedTrackerRows: any[] = sliceRows.get("academic_tracker") || [];
    const demoRows: any[] = sliceRows.get("demo_sessions") || [];
    const subjectRows: any[] = sliceRows.get("subjects") || [];
    const reviewRows: any[] = sliceRows.get("weekly_plan_reviews") || [];

    const reviewsByPlan = new Map<string, any[]>();
    for (const review of reviewRows) {
      const key = String(review.plan_id || "");
      if (!key) continue;
      const bucket = reviewsByPlan.get(key);
      if (bucket) bucket.push(review);
      else reviewsByPlan.set(key, [review]);
    }
    // The slice is read newest-first (bounded); timelines display oldest-first.
    for (const bucket of reviewsByPlan.values()) {
      bucket.sort((a: any, b: any) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
    }

    // Enforce Subject-Group scoping when an SME queries weekly plans so they only see
    // mentors and subjects belonging to their subject group. Fails CLOSED if the SME
    // profile cannot be resolved so no unlinked account ever sees another group's plans.
    if (auth?.user?.role === "sme") {
      const smeLookupId = auth.user.reference_id || auth.user.id || "";
      const smeLookupEmail = auth.user.email || "";
      const [smeRows = [], sgRows = [], mentorRows = []] = await db
        .multiQuery([
          {
            sql: "SELECT id, name, subject, head_subject_group, mentor_group, department FROM sme_users WHERE id = ? OR LOWER(email) = LOWER(?) LIMIT 1",
            params: [smeLookupId, smeLookupEmail]
          },
          { sql: "SELECT id, name, lead_sme_id FROM subject_groups", params: [] },
          { sql: "SELECT id, name, department, subjects, mentor_group, subject_group, status FROM mentors", params: [] }
        ])
        .catch(() => [[], [], []]);
      const smeRow = smeRows[0];
      if (!smeRow) {
        rows = [];
      } else {
        const smeScope = resolveSmeWorkspaceScope({
          sme: smeRow,
          subjectGroups: sgRows,
          mentors: mentorRows,
          subjectsCatalog: subjectRows
        });
        rows = rows.filter(plan => isWeeklyPlanInSmeScope(plan, smeScope));
      }
    }

    // ── Skill tracker enrichment (Mentor Skill Development Tracker) ──
    // Attach subject_type (Skill/Academic) and the latest SME skill verdict
    // per plan so the WeeklyPlanViewer table and mentor plan studio can render
    // them without extra requests.
    const subjectTypeMap = new Map<string, string>();
    (sliceRows.get("subjects") || []).forEach((s: any) => {
      if (s?.name) subjectTypeMap.set(String(s.name).toLowerCase().trim(), s.type || "");
    });
    const clearanceRows: any[] = sliceRows.get("mentor_skill_clearances") || [];

    const verdictForPlan = (plan: any) => {
      const subjKey = String(plan.subject || "").toLowerCase().trim();
      const wk = parseInt(String(plan.week_number ?? ""), 10);
      const matches = clearanceRows.filter((c: any) =>
        String(c.subject || "").toLowerCase().trim() === subjKey &&
        parseInt(String(c.week_number ?? ""), 10) === wk &&
        (!plan.mentor_id || !c.mentor_id || c.mentor_id === plan.mentor_id)
      );
      const weekRow = matches.find((m: any) => m.scope === "week" && m.status === "cleared")
        || matches.find((m: any) => m.scope === "week" && m.status === "not_cleared")
        || matches.find((m: any) => m.scope === "week" && m.status === "needs_revision")
        || matches.find((m: any) => m.scope === "demo" && m.status === "cleared")
        || matches.find((m: any) => m.scope === "demo" && m.status === "not_cleared");
      if (!weekRow) return { verdict: "pending", score: null, remarks: null, verified_by: null, verified_at: null };
      return {
        verdict: weekRow.status,
        score: weekRow.score ?? null,
        remarks: weekRow.remarks || null,
        verified_by: weekRow.verified_by || null,
        verified_at: weekRow.verified_at || null
      };
    };

    // Build comparison metrics & audit summary.
    // Match planned tasks strictly via weekly_plan_id + date + slot first so
    // "With Changes" (different actual topic) and "Not Conducted" show accurately
    // to SME, KAM, and CM instead of matching unrelated classes by topic string.
    const classifyTrackerDelivery = (
      row: any,
      plannedTopic: string
    ): { deliveryStatus: "as_planned" | "with_changes" | "not_conducted"; actualTopic?: string; deliveryRemarks?: string } => {
      const st = String(row?.status || "").toLowerCase().trim();
      const comments = String(row?.comments || "");
      const commentsLow = comments.toLowerCase();
      const actual = String(row?.topic || "").trim();
      if (st === "not conducted" || commentsLow.includes("not conducted during this period")) {
        return { deliveryStatus: "not_conducted", actualTopic: actual || undefined, deliveryRemarks: comments || undefined };
      }
      if (
        commentsLow.includes("topic adjustment") ||
        commentsLow.includes("with changes") ||
        (plannedTopic && actual && actual.toLowerCase().trim() !== plannedTopic.toLowerCase().trim())
      ) {
        return { deliveryStatus: "with_changes", actualTopic: actual || undefined, deliveryRemarks: comments || undefined };
      }
      return { deliveryStatus: "as_planned", actualTopic: actual || undefined, deliveryRemarks: comments || undefined };
    };

    let totalPlannedTopics = 0;
    let completedPlannedTopics = 0;
    let pendingPlannedTopics = 0;

    const enrichedPlans = rows.map(plan => {
      let tasks: any[] = [];
      try {
        tasks = typeof plan.session_plan === "string" ? JSON.parse(plan.session_plan) : (plan.session_plan || []);
      } catch {
        tasks = [];
      }

      const planIdStr = String(plan.id || "");
      const planSubjNorm = String(plan.subject || "").toLowerCase().trim();
      const linkedTrackerRows = conductedTrackerRows.filter(
        ct => String(ct.weekly_plan_id || "") === planIdStr
      );
      const unlinkedTrackerRows = conductedTrackerRows.filter(
        ct =>
          !ct.weekly_plan_id &&
          (!plan.mentor_id || !ct.mentor_id || ct.mentor_id === plan.mentor_id) &&
          String(ct.subject || "").toLowerCase().trim() === planSubjNorm
      );

      const usedTrackerIds = new Set<string>();

      const tasksWithAudit = tasks.map((task: any) => {
        const topicRaw = String(task.topic || "").trim();
        const topicNorm = topicRaw.toLowerCase();
        const taskDate = String(task.date || "").slice(0, 10);
        const taskSlot = String(task.periodSlot || "");

        // 1. Linked by weekly_plan_id + date + period slot
        let matchedTracker = linkedTrackerRows.find(ct => {
          if (ct.id && usedTrackerIds.has(String(ct.id))) return false;
          const ctDate = String(ct.date || "").slice(0, 10);
          if (taskDate && ctDate && ctDate !== taskDate) return false;
          const ctSlot = String(ct.period_slot || "");
          if (taskSlot && ctSlot) {
            return (
              ctSlot.toLowerCase().replace(/\s+/g, "") === taskSlot.toLowerCase().replace(/\s+/g, "") ||
              isTimeSlotMatch(ctSlot, taskSlot)
            );
          }
          return false;
        }) || null;

        // 2. Linked by weekly_plan_id + date (when slot label differs or wasn't recorded)
        if (!matchedTracker && taskDate) {
          matchedTracker = linkedTrackerRows.find(ct => {
            if (ct.id && usedTrackerIds.has(String(ct.id))) return false;
            return String(ct.date || "").slice(0, 10) === taskDate;
          }) || null;
        }

        // 3. Legacy fallback (unlinked rows for same mentor + subject + exact topic)
        if (!matchedTracker && topicNorm) {
          matchedTracker = unlinkedTrackerRows.find(ct => {
            if (ct.id && usedTrackerIds.has(String(ct.id))) return false;
            return String(ct.topic || "").toLowerCase().trim() === topicNorm;
          }) || null;
        }

        if (matchedTracker?.id) usedTrackerIds.add(String(matchedTracker.id));

        const delivery = matchedTracker
          ? classifyTrackerDelivery(matchedTracker, topicRaw)
          : task.status === "Completed"
            ? { deliveryStatus: "as_planned" as const, actualTopic: topicRaw || undefined, deliveryRemarks: undefined }
            : { deliveryStatus: "pending" as const, actualTopic: undefined, deliveryRemarks: undefined };

        const isConducted = delivery.deliveryStatus === "as_planned" || delivery.deliveryStatus === "with_changes";

        if (topicRaw) {
          totalPlannedTopics += 1;
          if (isConducted) {
            completedPlannedTopics += 1;
          } else {
            pendingPlannedTopics += 1;
          }
        }

        return {
          ...task,
          conductedStatus: isConducted ? "Completed" : "Pending",
          deliveryStatus: delivery.deliveryStatus,
          actualTopic: delivery.actualTopic,
          deliveryRemarks: delivery.deliveryRemarks,
          matchedTracker
        };
      });

      const explicitType = subjectTypeMap.get(String(plan.subject || "").toLowerCase().trim()) || "";
      const subjectType = deriveSubjectType(plan.subject, explicitType);

      const history: Array<{
        id: string;
        status: string;
        remarks: string;
        actor_name: string | null;
        actor_role: string | null;
        created_at: string | null;
        legacy: boolean;
      }> = (reviewsByPlan.get(String(plan.id)) || []).map((review: any) => ({
        id: String(review.id || ""),
        status: String(review.status || ""),
        remarks: review.remarks || "",
        actor_name: review.actor_name || null,
        actor_role: review.actor_role || null,
        created_at: review.created_at || null,
        legacy: false
      }));

      // Decisions taken before this table existed have no row of their own. Surface the
      // surviving columns as one legacy entry so a reviewed plan never shows a blank trail.
      if (history.length === 0 && plan.verified_by && (plan.status === "Verified" || plan.status === "Needs Revision")) {
        history.push({
          id: `legacy-${plan.id}`,
          status: plan.status,
          remarks: plan.sme_remarks || plan.cam_feedback || "",
          actor_name: plan.verified_by,
          actor_role: "sme",
          created_at: plan.verified_at || null,
          legacy: true
        });
      }

      return {
        ...plan,
        // Never alias cam_feedback into sme_remarks: that made a CM note look like the
        // SME's decision, and let one reviewer's remark stand in for the other's.
        sme_remarks: plan.sme_remarks || "",
        subject_type: subjectType,
        skill_verdict: verdictForPlan(plan),
        session_plan: tasksWithAudit,
        review_history: history,
        revision_count: history.filter(entry => entry.status.toLowerCase() === "needs revision").length,
        submitted_at: plan.updated_at || plan.created_at || null
      };
    });

    const completionPercentage = totalPlannedTopics > 0
      ? Math.round((completedPlannedTopics / totalPlannedTopics) * 100)
      : 0;

    const auditSummary = {
      totalPlans: rows.length,
      totalPlannedTopics,
      completedPlannedTopics,
      pendingPlannedTopics,
      completionPercentage,
      smeStatusBreakdown: {
        verified: rows.filter(r => r.status === "Verified").length,
        submitted: rows.filter(r => r.status === "Submitted").length,
        needsRevision: rows.filter(r => r.status === "Needs Revision").length,
        draft: rows.filter(r => r.status === "Draft").length
      },
      demos: {
        total: demoRows.length,
        completed: demoRows.filter(d => d.status === "completed").length,
        pending: demoRows.filter(d => d.status !== "completed").length,
        list: demoRows
      },
      conductedTrackerCount: conductedTrackerRows.length
    };

    return NextResponse.json({
      success: true,
      plans: enrichedPlans,
      audit: auditSummary
    }, { headers: noCacheHeaders });
  } catch (err: any) {
    console.error("GET /api/weekly-plan error:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to fetch weekly plans" },
      { status: 500, headers: noCacheHeaders }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, {
      allowedRoles: ["mentor", "sme", "cm", "kam", "admin"],
      checkCsrf: true
    });
    if (errorResponse || !auth) return errorResponse || NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });

    const db = await getDb();
    await ensureMigration("mentor_weekly_plans");
    const body = await request.json();

    const {
      id,
      collegeId,
      mentorId,
      mentorName,
      department,
      subject,
      classGroup,
      weekNumber,
      startDate = "",
      endDate = "",
      unit,
      topicsPlanned,
      sessionPlan,
      learningObjectives,
      teachingMode = "Offline",
      materialUrl = "",
      status = "Submitted",
      smeRemarks = "",
      camFeedback = ""
    } = body;

    if (!collegeId || !mentorId || !subject || !classGroup || !weekNumber) {
      return NextResponse.json(
        { success: false, message: "Missing required weekly plan fields." },
        { status: 400 }
      );
    }

    // Every creation request carries its own id (clients mint one per plan and keep
    // sending it). The id is the primary read key below; when it is missing or unknown
    // we still read by the plan's natural key (mentor + week + class + subject) before
    // writing, so a request can never mint a second row for the same week — that was
    // the duplicate-plan bug (same mentor/week submitted twice under new WP ids).
    const requestedId = typeof id === "string" && id.trim() ? id.trim() : "";
    const provisionalId = requestedId || generateId("WP");
    const nowStr = new Date().toISOString();
    const effectiveRemarks = smeRemarks || camFeedback || "";

    // The overlap preflight, the by-id probe and the natural-key read all hit this one
    // table, so they travel as a single round trip. All three feed writes, so a failed
    // slice aborts: an unreadable conflict/duplicate check would otherwise let a
    // duplicate or overlapping plan through.
    const planFailures: QueryFailure[] = [];
    const [conflictRows, existingRows, naturalRows] = await db.multiQuery(
      [
        startDate && endDate
          ? {
              sql: `SELECT id, week_number, start_date, end_date FROM mentor_weekly_plans
                 WHERE college_id = ? AND mentor_id = ? AND LOWER(TRIM(class_group)) = LOWER(TRIM(?)) AND LOWER(TRIM(subject)) = LOWER(TRIM(?))
                 AND week_number != ? AND id != ?
                 AND start_date <= ? AND end_date >= ?
                 LIMIT 1`,
              params: [collegeId, mentorId, classGroup, subject, parseInt(String(weekNumber), 10), provisionalId, endDate, startDate],
            }
          : { sql: "SELECT 1 WHERE 1=0" },
        requestedId
          ? { sql: "SELECT id, status FROM mentor_weekly_plans WHERE id = ?", params: [requestedId] }
          : { sql: "SELECT 1 WHERE 1=0" },
        {
          // Natural-key candidates for this mentor + week (a handful of rows); the
          // class/subject comparison happens in JS so spacing variants
          // ("TamilIlakkiyaVaralaru II" vs "Tamil Ilakkiya Varalaru II") still match.
          sql: `SELECT id, status, subject, class_group FROM mentor_weekly_plans
                 WHERE college_id = ? AND mentor_id = ? AND week_number = ?`,
          params: [collegeId, mentorId, parseInt(String(weekNumber), 10)],
        },
      ],
      planFailures
    );
    if (planFailures.length > 0) {
      return NextResponse.json(
        { success: false, message: "Could not verify this weekly plan against existing ones. Please try again." },
        { status: 500 }
      );
    }

    const conflict = conflictRows[0] || null;
    if (conflict) {
      return NextResponse.json(
        {
          success: false,
          message: `Date range (${startDate} to ${endDate}) overlaps with Week ${conflict.week_number} (${conflict.start_date} to ${conflict.end_date}) for ${classGroup}.`
        },
        { status: 409 }
      );
    }

    // Read-by-id first, then read by natural key and adopt that row: either way the
    // write below updates the one existing plan for this week/class/subject instead
    // of inserting a duplicate under a fresh id.
    const normalizePlanKey = (v: unknown) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const byId = existingRows[0] || null;
    const natural =
      (naturalRows || []).find(
        (row: any) =>
          row.id !== byId?.id &&
          normalizePlanKey(row.subject) === normalizePlanKey(subject) &&
          normalizePlanKey(row.class_group) === normalizePlanKey(classGroup)
      ) || null;
    const existing = byId || natural;
    // Race-proof creation: a brand-new plan gets a DETERMINISTIC id derived from its
    // natural key (college + mentor + week + normalized class/subject). Two simultaneous
    // saves of the same week — even with different client-minted ids — collide on this
    // PK instead of inserting two rows; the INSERT below is ON CONFLICT DO NOTHING and
    // the loser returns the winner's row. Existing plans keep their original ids.
    const deterministicId =
      "WP_" +
      createHash("sha256")
        .update(
          [
            String(collegeId),
            String(mentorId),
            String(parseInt(String(weekNumber), 10)),
            normalizePlanKey(subject),
            normalizePlanKey(classGroup),
          ].join("|")
        )
        .digest("hex")
        .slice(0, 16);
    const planId = existing?.id || deterministicId;

    // Verified plans are locked: a mentor save (or import) must never reopen one,
    // including via natural-key adoption under a subject spelling variant.
    if (existing && existing.status === "Verified" && status !== "Verified") {
      return NextResponse.json(
        {
          success: false,
          code: "PLAN_LOCKED",
          message: "This weekly plan is already verified and locked. It cannot be changed."
        },
        { status: 409 }
      );
    }

    let insertedRows = 0;
    if (existing) {
      await db.run(
        `UPDATE mentor_weekly_plans SET
          college_id = ?, mentor_id = ?, mentor_name = ?, department = ?,
          subject = ?, class_group = ?, week_number = ?, start_date = ?, end_date = ?, unit = ?,
          topics_planned = ?, session_plan = ?, learning_objectives = ?,
          teaching_mode = ?, material_url = ?, status = ?, sme_remarks = ?, cam_feedback = ?, updated_at = ?
         WHERE id = ?`,
        collegeId, mentorId, mentorName || "", department || "",
        subject, classGroup, parseInt(String(weekNumber), 10), startDate, endDate, unit || "",
        topicsPlanned || "", typeof sessionPlan === "string" ? sessionPlan : JSON.stringify(sessionPlan || []),
        learningObjectives || "", teachingMode, materialUrl, status, effectiveRemarks, effectiveRemarks, nowStr, planId
      );
    } else {
      // DO NOTHING on PK conflict: a simultaneous identical save already created this
      // plan under the same deterministic id — fall through and return that row.
      const insertResult: any = await db.run(
        `INSERT INTO mentor_weekly_plans (
          id, college_id, mentor_id, mentor_name, department,
          subject, class_group, week_number, start_date, end_date, unit,
          topics_planned, session_plan, learning_objectives,
          teaching_mode, material_url, status, sme_remarks, cam_feedback, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
        planId, collegeId, mentorId, mentorName || "", department || "",
        subject, classGroup, parseInt(String(weekNumber), 10), startDate, endDate, unit || "",
        topicsPlanned || "", typeof sessionPlan === "string" ? sessionPlan : JSON.stringify(sessionPlan || []),
        learningObjectives || "", teachingMode, materialUrl, status, effectiveRemarks, effectiveRemarks, nowStr
      );
      insertedRows = insertResult?.changes ?? 0;
    }

    const savedPlan = await db.get("SELECT * FROM mentor_weekly_plans WHERE id = ?", planId);

    // Best-effort routing notification on submit:
    // - Notify ONLY the owning active-login SME(s) when the subject group has one.
    // - Notify Admin when NO active SME owns that subject group (e.g. Mathematics, Aptitude, General).
    if (status === "Submitted" && savedPlan) {
      try {
        const [smeRows = [], sgRows = [], mentorRows = [], subjRows = [], smeAuthRows = []] = await db
          .multiQuery([
            { sql: "SELECT id, name, email, subject, head_subject_group, mentor_group, department FROM sme_users", params: [] },
            { sql: "SELECT id, name, lead_sme_id FROM subject_groups", params: [] },
            { sql: "SELECT id, name, department, subjects, mentor_group, subject_group, status FROM mentors", params: [] },
            { sql: "SELECT name, type, department, mentor_group, subject_group FROM subjects", params: [] },
            { sql: "SELECT id, email, reference_id FROM users WHERE LOWER(role) = 'sme' AND LOWER(status) = 'active'", params: [] }
          ])
          .catch(() => [[], [], [], [], []]);

        const matchingSmeRecipients = new Set<string>();
        for (const sme of smeRows) {
          const linkedAuth = smeAuthRows.filter(
            (u: any) =>
              u.reference_id === sme.id ||
              u.id === sme.id ||
              (u.email && sme.email && String(u.email).toLowerCase() === String(sme.email).toLowerCase())
          );
          if (linkedAuth.length === 0) continue;
          const scope = resolveSmeWorkspaceScope({
            sme,
            subjectGroups: sgRows,
            mentors: mentorRows,
            subjectsCatalog: subjRows
          });
          if (isWeeklyPlanInSmeScope(savedPlan, scope)) {
            linkedAuth.forEach((u: any) => matchingSmeRecipients.add(String(u.id)));
          }
        }

        const planWeek = parseInt(String(weekNumber), 10);
        const mentorLabel = mentorName || savedPlan.mentor_name || "Mentor";
        if (matchingSmeRecipients.size > 0) {
          await dispatchSystemNotification(db, {
            userIds: Array.from(matchingSmeRecipients),
            collegeId: collegeId || null,
            title: `Weekly Plan Submitted: Week ${planWeek}`,
            message: `${mentorLabel} submitted Week ${planWeek} for ${subject} (${classGroup}).`,
            link: `/sme/weekly_plans`,
            type: "approval",
            action: "weekly_plan_submitted",
            dedupeKey: `wp_submit:${planId}:${nowStr.slice(0, 16)}`,
            payload: { planId, weekNumber: planWeek, subject, classGroup, mentorId }
          });
        } else {
          await dispatchSystemNotification(db, {
            roles: ["admin"],
            collegeId: null,
            title: `Weekly Plan Approval Needed (No SME)`,
            message: `${mentorLabel} submitted Week ${planWeek} for ${subject} (${classGroup}). No SME is mapped to this subject group.`,
            link: `/admin/weekly_plans`,
            type: "approval",
            action: "weekly_plan_needs_admin",
            dedupeKey: `wp_admin:${planId}:${nowStr.slice(0, 16)}`,
            payload: { planId, weekNumber: planWeek, subject, classGroup, mentorId, noSme: true }
          });
        }
      } catch (notifErr: any) {
        console.warn("POST /api/weekly-plan notification skipped:", notifErr?.message || notifErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: "Weekly plan saved successfully.",
      // False when this save updated an existing plan or lost the simultaneous-create race.
      created: !existing && insertedRows === 1,
      plan: savedPlan
    });
  } catch (err: any) {
    console.error("POST /api/weekly-plan error:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to save weekly plan" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, {
      allowedRoles: ["mentor", "sme", "cm", "kam", "admin"],
      checkCsrf: true
    });
    if (errorResponse || !auth) return errorResponse || NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });

    const db = await getDb();
    await ensureMigration("mentor_weekly_plans");
    await ensureMigration("weekly_plan_reviews");
    await ensureMigration("mentor_skill_clearances");
    const body = await request.json();

    const { id, status, smeRemarks, camFeedback, verifiedBy, expectedStatus, expectedUpdatedAt, skillVerdict } = body;

    if (!id || !status) {
      return NextResponse.json(
        { success: false, message: "Missing plan ID or status." },
        { status: 400 }
      );
    }

    // This endpoint is the review decision only. Anything else (re-submission, draft
    // saves) goes through POST, which validates the mentor's own plan.
    if (status !== "Verified" && status !== "Needs Revision") {
      return NextResponse.json(
        { success: false, message: "Review status must be either 'Verified' or 'Needs Revision'." },
        { status: 400 }
      );
    }

    if (auth.user.role === "mentor") {
      return NextResponse.json(
        { success: false, message: "Mentors are not authorized to verify or request revisions on weekly plans." },
        { status: 403 }
      );
    }

    const current = await db.get("SELECT * FROM mentor_weekly_plans WHERE id = ?", id);
    if (!current) {
      return NextResponse.json(
        { success: false, message: "Weekly plan not found." },
        { status: 404 }
      );
    }

    // Optimistic concurrency: two reviewers opening the same plan used to race, and the
    // later write silently replaced the earlier decision.
    if (expectedStatus && String(current.status || "") !== String(expectedStatus)) {
      return NextResponse.json(
        {
          success: false,
          code: "STALE_PLAN",
          message: `This plan was already marked "${current.status || "unknown"}" by another reviewer. Reload to see the latest state.`,
          plan: current
        },
        { status: 409 }
      );
    }
    if (expectedUpdatedAt && String(current.updated_at || "") !== String(expectedUpdatedAt)) {
      return NextResponse.json(
        {
          success: false,
          code: "STALE_PLAN",
          message: "This plan changed after you opened it. Reload before deciding.",
          plan: current
        },
        { status: 409 }
      );
    }

    const smeText = smeRemarks === undefined || smeRemarks === null ? undefined : String(smeRemarks).trim();
    const camText = camFeedback === undefined || camFeedback === null ? undefined : String(camFeedback).trim();
    const effectiveRemarks = smeText || camText || "";

    if (status === "Needs Revision" && !effectiveRemarks) {
      return NextResponse.json(
        { success: false, message: "A revision request needs remarks explaining what must change." },
        { status: 400 }
      );
    }

    // Skill plans carry a verdict row that the tracker reads. Writing it here keeps the
    // plan status and the verdict from disagreeing after one action.
    if (skillVerdict !== undefined && skillVerdict !== null) {
      const allowedVerdicts = ["cleared", "not_cleared", "needs_revision"];
      if (!allowedVerdicts.includes(String(skillVerdict))) {
        return NextResponse.json(
          { success: false, message: "Invalid skill verdict." },
          { status: 400 }
        );
      }
      if (deriveSubjectType(current.subject) !== "Skill") {
        return NextResponse.json(
          { success: false, message: "Skill verdicts only apply to Skill subjects." },
          { status: 400 }
        );
      }
      if (skillVerdict === "not_cleared" && status === "Verified") {
        return NextResponse.json(
          { success: false, message: "A 'Not Cleared' skill verdict cannot be paired with Verify. Request a revision instead." },
          { status: 400 }
        );
      }
      if (skillVerdict === "cleared" && !effectiveRemarks) {
        return NextResponse.json(
          { success: false, message: "Remarks are required when clearing a skill plan." },
          { status: 400 }
        );
      }
    }

    const nowStr = new Date().toISOString();
    const effectiveVerifier = String(verifiedBy || auth.user.name || "Reviewer").trim() || "Reviewer";

    const sets = ["status = ?", "verified_by = ?", "verified_at = ?", "updated_at = ?"];
    const args: any[] = [status, effectiveVerifier, nowStr, nowStr];
    // Each reviewer writes only their own column. Previously both received the same text,
    // so an SME decision erased the CM's feedback (and vice versa).
    if (smeText !== undefined) {
      sets.push("sme_remarks = ?");
      args.push(smeText);
    }
    if (camText !== undefined) {
      sets.push("cam_feedback = ?");
      args.push(camText);
    }
    args.push(id);

    // CAS in the UPDATE itself (not just the read-checks above): two simultaneous
    // decisions that both passed the guards — a double-clicked Verify — must not
    // both commit. The loser matches zero rows and gets the same 409 as a stale read.
    let updateSql = `UPDATE mentor_weekly_plans SET ${sets.join(", ")} WHERE id = ?`;
    if (expectedStatus) {
      updateSql += " AND status = ?";
      args.push(String(expectedStatus));
    }
    if (expectedUpdatedAt) {
      updateSql += " AND updated_at = ?";
      args.push(String(expectedUpdatedAt));
    }
    const updateRes: any = await db.run(updateSql, args);
    if ((expectedStatus || expectedUpdatedAt) && (updateRes?.changes ?? 0) === 0) {
      const fresh = await db.get("SELECT * FROM mentor_weekly_plans WHERE id = ?", id).catch(() => null);
      return NextResponse.json(
        {
          success: false,
          code: "STALE_PLAN",
          message: "This plan changed after you opened it. Reload before deciding.",
          plan: fresh || current
        },
        { status: 409 }
      );
    }

    if (skillVerdict !== undefined && skillVerdict !== null) {
      await upsertWeekSkillVerdict(db, {
        collegeId: current.college_id,
        mentorId: current.mentor_id,
        mentorName: current.mentor_name,
        subject: current.subject,
        weekNumber: Number(current.week_number) || 0,
        weeklyPlanId: current.id,
        status: skillVerdict,
        remarks: effectiveRemarks,
        verifiedBy: effectiveVerifier
      }, `MSC_${createHash("sha256").update([
        String(current.mentor_id),
        String(current.subject || "").toLowerCase().replace(/[^a-z0-9]/g, ""),
        String(Number(current.week_number) || 0),
        "week",
      ].join("|")).digest("hex").slice(0, 16)}`);
    }

    // With an expectedUpdatedAt the decision content is fully determined, so the
    // review row id is too: a retried identical decision folds onto the same
    // history entry instead of appending a duplicate.
    const reviewId = expectedUpdatedAt
      ? `wpr_${createHash("sha256")
          .update([String(id), String(expectedUpdatedAt), String(status), String(auth.user.id || ""), effectiveRemarks].join("|"))
          .digest("hex")
          .slice(0, 16)}`
      : generateId("wpr");
    try {
      await db.run(
        `INSERT INTO weekly_plan_reviews (
           id, plan_id, college_id, mentor_id, status, remarks, actor_id, actor_name, actor_role, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO NOTHING`,
        reviewId,
        id,
        current.college_id || null,
        current.mentor_id || null,
        status,
        effectiveRemarks,
        auth.user.id || null,
        effectiveVerifier,
        auth.user.role || null,
        nowStr
      );
    } catch (historyErr: any) {
      // The decision is already committed; losing the trail entry must not turn a
      // successful verification into an error the reviewer will retry.
      console.error("PATCH /api/weekly-plan: decision saved but review history failed:", historyErr?.message);
    }

    const updated = await db.get("SELECT * FROM mentor_weekly_plans WHERE id = ?", id);

    // Repeating "Request changes" on a plan that is already Needs Revision used to
    // reuse one dedupe key, so the second — genuinely different — request never
    // reached the mentor. The key now carries a monotonically increasing
    // discriminator (how many revision decisions this plan has collected) plus a
    // hash of the remarks. A true retry keeps the same deterministic reviewId, so
    // it inserts no new history row, keeps the same ordinal, and stays deduped.
    const revisionOrdinal = status === "Needs Revision"
      ? await db
          .get(
            "SELECT COUNT(*) AS revision_count FROM weekly_plan_reviews WHERE plan_id = ? AND status = ?",
            id,
            "Needs Revision"
          )
          .then((row: any) => Number(row?.revision_count) || 0)
          .catch(() => 0)
      : 0;
    const revisionFingerprint = createHash("sha256")
      .update(`${id}|${status}|${effectiveRemarks}`)
      .digest("hex")
      .slice(0, 12);

    if (status === "Verified" && updated && updated.mentor_id) {
      await dispatchSystemNotification(db, {
        userIds: [updated.mentor_id],
        title: "Weekly Plan Approved",
        message: `Your Weekly Plan for ${updated.subject || "your subject"} (Week ${updated.week_number || ""}) has been approved by ${effectiveVerifier}.${effectiveRemarks ? ` Remarks: "${effectiveRemarks}"` : ""}`,
        link: "/mentor/weekly-plan",
        type: "success",
        domain: "weekly_plan",
        action: "verified",
        dedupeKey: `weekly-plan:${updated.id}:approved`,
        payload: { planId: updated.id, status: "approved" },
      }).catch((e) => console.error("Failed to insert notification:", e));
    } else if (status === "Needs Revision" && updated && updated.mentor_id) {
      await dispatchSystemNotification(db, {
        userIds: [updated.mentor_id],
        title: "Weekly Plan Revision Requested",
        message: `Your Weekly Plan for ${updated.subject || "your subject"} (Week ${updated.week_number || ""}) requires revision per ${effectiveVerifier}.${effectiveRemarks ? ` Feedback: "${effectiveRemarks}"` : ""}`,
        link: "/mentor/weekly-plan",
        type: "alert",
        domain: "weekly_plan",
        action: "needs_revision",
        dedupeKey: `weekly-plan:${updated.id}:revision:${revisionOrdinal}:${revisionFingerprint}`,
        payload: { planId: updated.id, status: "Needs Revision", revisionOrdinal },
      }).catch((e) => console.error("Failed to insert notification:", e));
    }

    return NextResponse.json({
      success: true,
      message: `Weekly plan marked as ${status}.`,
      reviewId,
      plan: updated
    });
  } catch (err: any) {
    console.error("PATCH /api/weekly-plan error:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to update weekly plan review status" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const { auth, errorResponse } = await requireAuth(request, {
      allowedRoles: ["mentor", "sme", "cm", "kam", "admin"],
      checkCsrf: true
    });
    if (errorResponse || !auth) return errorResponse || NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });

    const db = await getDb();
    await ensureMigration("mentor_weekly_plans");
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, message: "Missing plan id" },
        { status: 400 }
      );
    }

    await db.run("DELETE FROM mentor_weekly_plans WHERE id = ?", id);

    return NextResponse.json({
      success: true,
      message: "Weekly plan deleted successfully."
    });
  } catch (err: any) {
    console.error("DELETE /api/weekly-plan error:", err);
    return NextResponse.json(
      { success: false, message: err?.message || "Failed to delete weekly plan" },
      { status: 500 }
    );
  }
}
