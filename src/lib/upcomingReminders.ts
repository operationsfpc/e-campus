import { getDb } from "@/lib/db";
import { getInstitutionDateStrOffset, parseLocalDate } from "@/lib/localDate";
import { dispatchSystemNotification } from "@/lib/notifications";
import { dispatchMail } from "@/lib/mailAsync";
import { BRAND, renderUpcomingReminderEmail, type BadgeColor } from "@/lib/mail";
import { logger } from "@/lib/logger";

export interface UpcomingReminderRunOptions {
  /** Override today's YYYY-MM-DD (IST) for deterministic testing. */
  todayStr?: string;
  /** Override +1 day YYYY-MM-DD. */
  tomorrowStr?: string;
  /** Override +3 days YYYY-MM-DD. */
  plus3DaysStr?: string;
  /** Whether to dispatch reminder emails for newly created high-priority reminders (default true). */
  sendEmails?: boolean;
}

export interface UpcomingReminderSummary {
  success: boolean;
  todayStr: string;
  tomorrowStr: string;
  plus3DaysStr: string;
  totalNotifications: number;
  byModule: Record<string, number>;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

async function sendReminderEmailsForUserIds(
  db: any,
  userIds: string[],
  emailSpec: {
    subject: string;
    eventType: string;
    title: string;
    dateStr: string;
    timeStr?: string;
    details?: { label: string; value: string; highlight?: boolean }[];
    ctaText?: string;
    ctaUrl?: string;
    badgeColor?: BadgeColor;
    context: string;
  }
) {
  if (!userIds || userIds.length === 0) return;
  const cleanIds = Array.from(new Set(userIds.filter(Boolean).map((s) => String(s).trim())));
  if (cleanIds.length === 0) return;

  const placeholders = cleanIds.map(() => "?").join(", ");
  const rows = await db
    .all(
      `SELECT id, reference_id, email FROM users
       WHERE (id IN (${placeholders}) OR reference_id IN (${placeholders}) OR LOWER(email) IN (${cleanIds.map(() => "LOWER(?)").join(", ")}))
         AND email IS NOT NULL AND email != ''`,
      [...cleanIds, ...cleanIds, ...cleanIds]
    )
    .catch(() => []);

  const seenEmails = new Set<string>();
  for (const row of rows) {
    const email = String(row.email || "").trim().toLowerCase();
    if (!email || !email.includes("@") || seenEmails.has(email)) continue;
    seenEmails.add(email);

    const htmlBody = renderUpcomingReminderEmail({
      recipientName: email.split("@")[0] || "User",
      eventType: emailSpec.eventType,
      title: emailSpec.title,
      dateStr: emailSpec.dateStr,
      timeStr: emailSpec.timeStr,
      details: emailSpec.details,
      ctaText: emailSpec.ctaText,
      ctaUrl: emailSpec.ctaUrl,
      badgeColor: emailSpec.badgeColor,
    });

    await dispatchMail({
      to: email,
      subject: `${BRAND.emailPrefix} ${emailSpec.subject}`,
      htmlBody,
      context: emailSpec.context,
    });
  }
}

/**
 * Scans all future-dated meetings, sessions, exams, fees, handovers, leaves,
 * tasks, and missing day-order configs, and dispatches deduplicated in-app,
 * web-push, and email reminders ahead of the scheduled date.
 */
export async function processAllUpcomingReminders(
  customDb?: any,
  options: UpcomingReminderRunOptions = {}
): Promise<UpcomingReminderSummary> {
  const db = customDb || (await getDb());
  const todayStr = options.todayStr || getInstitutionDateStrOffset(0);
  const tomorrowStr = options.tomorrowStr || getInstitutionDateStrOffset(1);
  const plus3DaysStr = options.plus3DaysStr || getInstitutionDateStrOffset(3);
  const sendEmails = options.sendEmails !== false;

  const byModule: Record<string, number> = {
    demos: 0,
    interviews: 0,
    exams: 0,
    fees: 0,
    handovers: 0,
    leaves: 0,
    eventsAndTasks: 0,
    dayConfigs: 0,
  };

  // 1. DEMO SESSIONS (T-1 day)
  try {
    const demos = await db
      .all(
        `SELECT * FROM demo_sessions
         WHERE status IN ('scheduled', 'confirmed') AND dateStr = ?`,
        [tomorrowStr]
      )
      .catch(() => []);

    for (const d of demos) {
      if (d.mentorId) {
        const res = await dispatchSystemNotification(db, {
          userIds: [d.mentorId],
          title: "Upcoming Demo Session Tomorrow",
          message: `Reminder: Your demo session for ${d.subject} with SME ${d.smeName || "Evaluator"} is scheduled tomorrow (${d.dateStr}) at ${d.timeSlot}.`,
          link: d.meet_link || "/mentor/demo_evaluations",
          type: "reminder",
          push: true,
          dedupeKey: `reminder:demo:${d.id}:1d:mentor`,
          payload: { sessionId: d.id, dateStr: d.dateStr, timeSlot: d.timeSlot },
        });
        byModule.demos += res.count;
        if (sendEmails && res.count > 0) {
          await sendReminderEmailsForUserIds(db, res.recipientUserIds, {
            subject: `Reminder: Demo Session Tomorrow (${d.subject})`,
            eventType: "Demo Teaching Session",
            title: "Demo Session Scheduled Tomorrow",
            dateStr: d.dateStr,
            timeStr: d.timeSlot,
            details: [
              { label: "Subject", value: d.subject },
              { label: "SME Evaluator", value: d.smeName || "Assigned SME" },
            ],
            ctaText: "View Demo Schedule →",
            ctaUrl: d.meet_link || `${BRAND.portalUrl}/mentor/demo_evaluations`,
            context: `reminder:demo:${d.id}:mentor`,
          });
        }
      }
      if (d.smeId) {
        const res = await dispatchSystemNotification(db, {
          userIds: [d.smeId],
          title: "Upcoming Demo Evaluation Tomorrow",
          message: `Reminder: Demo evaluation for ${d.mentorName || "Mentor"} (${d.subject}) is scheduled tomorrow (${d.dateStr}) at ${d.timeSlot}.`,
          link: d.meet_link || "/sme/overview",
          type: "reminder",
          push: true,
          dedupeKey: `reminder:demo:${d.id}:1d:sme`,
          payload: { sessionId: d.id, dateStr: d.dateStr, timeSlot: d.timeSlot },
        });
        byModule.demos += res.count;
        if (sendEmails && res.count > 0) {
          await sendReminderEmailsForUserIds(db, res.recipientUserIds, {
            subject: `Reminder: Demo Evaluation Tomorrow (${d.subject})`,
            eventType: "SME Demo Evaluation",
            title: "Demo Evaluation Scheduled Tomorrow",
            dateStr: d.dateStr,
            timeStr: d.timeSlot,
            details: [
              { label: "Mentor", value: d.mentorName || "Assigned Mentor" },
              { label: "Subject", value: d.subject },
            ],
            ctaText: "Open SME Dashboard →",
            ctaUrl: d.meet_link || `${BRAND.portalUrl}/sme/overview`,
            context: `reminder:demo:${d.id}:sme`,
          });
        }
      }
    }
  } catch (err: any) {
    logger.warn("[upcomingReminders] demos check failed", { error: err?.message });
  }

  // 2. STUDENT INTERVIEWS & SLOTS (T-1 day & T-0 morning)
  try {
    const slots = await db
      .all(
        `SELECT * FROM student_interview_slots
         WHERE target_date IN (?, ?)
           AND LOWER(COALESCE(status, 'scheduled')) NOT IN ('completed', 'cancelled', 'rejected', 'declined')`,
        [todayStr, tomorrowStr]
      )
      .catch(() => []);

    for (const slot of slots) {
      const win = slot.target_date === todayStr ? "0d" : "1d";
      const whenLabel = win === "0d" ? "Today" : "Tomorrow";
      const targets = [slot.student_id, slot.mentor_id].filter(Boolean);
      if (targets.length === 0) continue;

      const res = await dispatchSystemNotification(db, {
        userIds: targets,
        title: `Interview Scheduled ${whenLabel}`,
        message: `Reminder: ${slot.subject || "Mock"} interview on ${slot.target_date} (${slot.slot_start_time} - ${slot.slot_end_time}).`,
        link: slot.gmeet_link || "/student/interviews",
        type: "reminder",
        push: true,
        dedupeKey: `reminder:interview_slot:${slot.id}:${win}`,
        payload: { slotId: slot.id, interviewId: slot.interview_id, targetDate: slot.target_date },
      });
      byModule.interviews += res.count;

      if (sendEmails && res.count > 0) {
        await sendReminderEmailsForUserIds(db, res.recipientUserIds, {
          subject: `Reminder: Interview ${whenLabel} (${slot.subject || "Session"})`,
          eventType: "Student Interview",
          title: `Interview Scheduled ${whenLabel}`,
          dateStr: slot.target_date,
          timeStr: `${slot.slot_start_time} - ${slot.slot_end_time}`,
          details: [
            { label: "Subject", value: slot.subject || "Interview" },
            { label: "Evaluator", value: slot.mentor_name || "Assigned Panel" },
          ],
          ctaText: slot.gmeet_link ? "Join Interview Meet →" : "View Interview Schedule →",
          ctaUrl: slot.gmeet_link || `${BRAND.portalUrl}/student/interviews`,
          context: `reminder:interview_slot:${slot.id}:${win}`,
        });
      }
    }

    const interviews = await db
      .all(
        `SELECT * FROM student_interviews
         WHERE target_date IN (?, ?)
           AND LOWER(COALESCE(status, 'pending_cm')) NOT IN ('completed', 'cancelled', 'rejected', 'declined')`,
        [todayStr, tomorrowStr]
      )
      .catch(() => []);

    for (const iv of interviews) {
      const win = iv.target_date === todayStr ? "0d" : "1d";
      const whenLabel = win === "0d" ? "Today" : "Tomorrow";
      const collegeId = iv.origin_college_id || iv.college_id;
      if (!collegeId) continue;

      const res = await dispatchSystemNotification(db, {
        roles: ["cm", "kam"],
        collegeId,
        title: `Campus Interview ${whenLabel}: ${iv.subject}`,
        message: `Reminder: ${iv.subject} interview (${iv.class_group || "Cohort"}) is scheduled for ${iv.target_date} (${iv.preferred_start_time || "Scheduled time"}).`,
        link: "/cm/interviews",
        type: "reminder",
        push: true,
        dedupeKey: `reminder:interview:${iv.id}:${win}`,
        payload: { interviewId: iv.id, targetDate: iv.target_date },
      });
      byModule.interviews += res.count;
    }
  } catch (err: any) {
    logger.warn("[upcomingReminders] interviews check failed", { error: err?.message });
  }

  // 3. EXAMS (T-1 day & T-0 morning)
  try {
    const exams = await db
      .all(
        `SELECT * FROM exam_schedules
         WHERE exam_date IN (?, ?)
           AND LOWER(COALESCE(status, 'scheduled')) NOT IN ('cancelled', 'completed')`,
        [todayStr, tomorrowStr]
      )
      .catch(() => []);

    for (const ex of exams) {
      const win = ex.exam_date === todayStr ? "0d" : "1d";
      const whenLabel = win === "0d" ? "Today" : "Tomorrow";
      const timeStr = [ex.start_time, ex.end_time].filter(Boolean).join(" - ") || ex.session_time || "";

      const res = await dispatchSystemNotification(db, {
        roles: ["student", "mentor", "cm"],
        collegeId: ex.college_id,
        title: `Exam ${whenLabel}: ${ex.subject_name}`,
        message: `Reminder: ${ex.exam_type || "Exam"} for ${ex.subject_name} (${ex.department}, Sem ${ex.semester}) is on ${ex.exam_date}${timeStr ? ` at ${timeStr}` : ""}${ex.hall_room ? ` in ${ex.hall_room}` : ""}.`,
        link: "/student/exams",
        type: "reminder",
        push: true,
        dedupeKey: `reminder:exam:${ex.id}:${win}`,
        payload: { examId: ex.id, examDate: ex.exam_date },
      });
      byModule.exams += res.count;

      if (sendEmails && res.count > 0 && win === "1d") {
        await sendReminderEmailsForUserIds(db, res.recipientUserIds, {
          subject: `Exam Reminder Tomorrow: ${ex.subject_name}`,
          eventType: `${ex.exam_type || "Academic"} Exam`,
          title: `Exam Scheduled Tomorrow: ${ex.subject_name}`,
          dateStr: ex.exam_date,
          timeStr,
          details: [
            { label: "Department", value: `${ex.department} (Sem ${ex.semester})` },
            ...(ex.hall_room ? [{ label: "Hall / Room", value: ex.hall_room }] : []),
          ],
          ctaText: "View Exam Schedule →",
          ctaUrl: `${BRAND.portalUrl}/student/exams`,
          badgeColor: "indigo",
          context: `reminder:exam:${ex.id}:${win}`,
        });
      }
    }
  } catch (err: any) {
    logger.warn("[upcomingReminders] exams check failed", { error: err?.message });
  }

  // 4. STUDENT FEES DUE DATES (T-3 days, T-1 day, T-0)
  try {
    const fees = await db
      .all(
        `SELECT sf.*, NULLIF(TRIM(COALESCE(c.pay_link, '')), '') AS college_pay_link
         FROM student_fees sf
         LEFT JOIN colleges c ON c.id = sf.college_id
         WHERE sf.due_date IN (?, ?, ?)
           AND LOWER(COALESCE(sf.status, 'unpaid')) NOT IN ('paid', 'waived', 'cancelled')`,
        [todayStr, tomorrowStr, plus3DaysStr]
      )
      .catch(() => []);

    for (const fee of fees) {
      const effectivePayLink = fee.pay_link || fee.college_pay_link || "";
      const win = fee.due_date === todayStr ? "0d" : fee.due_date === tomorrowStr ? "1d" : "3d";
      const whenLabel = win === "0d" ? "Today" : win === "1d" ? "Tomorrow" : `on ${fee.due_date}`;
      const pendingAmt = Math.max(0, Number(fee.amount || 0) - Number(fee.paid_amount || 0));

      if (fee.student_id) {
        const res = await dispatchSystemNotification(db, {
          userIds: [fee.student_id],
          title: `Fee Due ${whenLabel}: ${fee.term_name}`,
          message: `Reminder: ${fee.term_name} fee payment (₹${pendingAmt || fee.amount}) is due ${whenLabel}.`,
          link: effectivePayLink || "/student/fees",
          type: "reminder",
          push: true,
          dedupeKey: `reminder:fee:${fee.id}:${win}`,
          payload: { feeId: fee.id, dueDate: fee.due_date },
        });
        byModule.fees += res.count;

        if (sendEmails && res.count > 0) {
          await sendReminderEmailsForUserIds(db, res.recipientUserIds, {
            subject: `Fee Payment Due ${whenLabel} (${fee.term_name})`,
            eventType: "Fee Payment Due",
            title: `Fee Payment Due ${whenLabel}`,
            dateStr: fee.due_date,
            details: [
              { label: "Term", value: fee.term_name },
              { label: "Pending Amount", value: `₹${pendingAmt || fee.amount}`, highlight: true },
            ],
            ctaText: "View & Pay Fees →",
            ctaUrl: effectivePayLink || `${BRAND.portalUrl}/student/fees`,
            badgeColor: "rose",
            context: `reminder:fee:${fee.id}:${win}`,
          });
        }
      }
    }
  } catch (err: any) {
    logger.warn("[upcomingReminders] fees check failed", { error: err?.message });
  }

  // 5. HANDOVERS & DEMO SWAPS (T-1 day)
  try {
    const approvedHandovers = await db
      .all(`SELECT * FROM approved_handovers WHERE dateStr = ?`, [tomorrowStr])
      .catch(() => []);

    for (const h of approvedHandovers) {
      if (!h.coverStaffId) continue;
      const res = await dispatchSystemNotification(db, {
        userIds: [h.coverStaffId],
        title: "Class Handover Coverage Tomorrow",
        message: `Reminder: You are covering ${h.course || "a class"} tomorrow (${h.dateStr}).`,
        link: "/mentor/handovers",
        type: "reminder",
        push: true,
        dedupeKey: `reminder:approved_handover:${h.id}:1d`,
      });
      byModule.handovers += res.count;
    }

    const pendingHandovers = await db
      .all(
        `SELECT * FROM handover_requests
         WHERE LOWER(status) = 'pending' AND dateStr IN (?, ?)`,
        [todayStr, tomorrowStr]
      )
      .catch(() => []);

    for (const h of pendingHandovers) {
      const win = h.dateStr === todayStr ? "0d" : "1d";
      if (h.targetStaffId) {
        const res = await dispatchSystemNotification(db, {
          userIds: [h.targetStaffId],
          title: `Pending Handover Request (${h.dateStr})`,
          message: `Reminder: ${h.requestorName} is awaiting your response for covering ${h.course} on ${h.dateStr} (${h.time}).`,
          link: "/mentor/handovers",
          type: "approval",
          push: true,
          dedupeKey: `reminder:pending_handover:${h.id}:${win}`,
        });
        byModule.handovers += res.count;
      }
    }

    const pendingSwaps = await db
      .all(
        `SELECT * FROM demo_swap_requests
         WHERE LOWER(status) = 'pending' AND dateStr IN (?, ?)`,
        [todayStr, tomorrowStr]
      )
      .catch(() => []);

    for (const sw of pendingSwaps) {
      const win = sw.dateStr === todayStr ? "0d" : "1d";
      const targets = [sw.proposedMentorId, sw.proposedSmeId].filter(Boolean);
      if (targets.length > 0) {
        const res = await dispatchSystemNotification(db, {
          userIds: targets,
          title: `Pending Demo Swap Request (${sw.dateStr})`,
          message: `Reminder: A demo swap request for ${sw.subject} on ${sw.dateStr} (${sw.timeSlot}) is still pending.`,
          link: "/mentor/demo_evaluations",
          type: "approval",
          push: true,
          dedupeKey: `reminder:demo_swap:${sw.id}:${win}`,
        });
        byModule.handovers += res.count;
      }
    }
  } catch (err: any) {
    logger.warn("[upcomingReminders] handovers/swaps check failed", { error: err?.message });
  }

  // 6. PENDING LEAVE REQUESTS BEFORE START DATE (T-1 day & T-0)
  try {
    const facultyLeaves = await db
      .all(
        `SELECT * FROM faculty_leave_requests
         WHERE LOWER(status) = 'pending' AND start_date IN (?, ?)`,
        [todayStr, tomorrowStr]
      )
      .catch(() => []);

    for (const fl of facultyLeaves) {
      const win = fl.start_date === todayStr ? "0d" : "1d";
      const res = await dispatchSystemNotification(db, {
        roles: ["cm", "kam"],
        collegeId: fl.college_id,
        title: `Pending Faculty Leave Approval (${fl.start_date})`,
        message: `Reminder: ${fl.mentor_name || "Faculty"} has a pending ${fl.leave_category || "leave"} request starting ${fl.start_date}.`,
        link: "/cm/approvals",
        type: "approval",
        push: true,
        dedupeKey: `reminder:faculty_leave:${fl.id}:${win}`,
      });
      byModule.leaves += res.count;
    }

    const cmLeaves = await db
      .all(
        `SELECT * FROM cm_leave_requests
         WHERE LOWER(status) = 'pending' AND start_date IN (?, ?)`,
        [todayStr, tomorrowStr]
      )
      .catch(() => []);

    for (const cl of cmLeaves) {
      const win = cl.start_date === todayStr ? "0d" : "1d";
      const res = await dispatchSystemNotification(db, {
        roles: ["kam", "admin"],
        collegeId: cl.college_id,
        title: `Pending CM Leave Approval (${cl.start_date})`,
        message: `Reminder: A Campus Manager leave request (${cl.request_type}) starting ${cl.start_date} is awaiting approval.`,
        link: "/kam/approvals",
        type: "approval",
        push: true,
        dedupeKey: `reminder:cm_leave:${cl.id}:${win}`,
      });
      byModule.leaves += res.count;
    }

    const studentLeaves = await db
      .all(
        `SELECT * FROM leave_requests
         WHERE LOWER(status) = 'pending' AND COALESCE(start_date, dateStr) IN (?, ?)`,
        [todayStr, tomorrowStr]
      )
      .catch(() => []);

    for (const sl of studentLeaves) {
      const targetDate = sl.start_date || sl.dateStr;
      const win = targetDate === todayStr ? "0d" : "1d";
      const res = await dispatchSystemNotification(db, {
        userIds: sl.mentor_id ? [sl.mentor_id] : [],
        roles: sl.mentor_id ? [] : ["cm"],
        collegeId: sl.college_id,
        title: `Pending Student Leave/OD (${targetDate})`,
        message: `Reminder: ${sl.studentName} (${sl.classGroup}) has a pending ${sl.type} request for ${targetDate}.`,
        link: "/mentor/approvals",
        type: "approval",
        push: true,
        dedupeKey: `reminder:student_leave:${sl.id}:${win}`,
      });
      byModule.leaves += res.count;
    }
  } catch (err: any) {
    logger.warn("[upcomingReminders] leaves check failed", { error: err?.message });
  }

  // 7. ACADEMIC EVENTS, KAM TASKS & MENTOR WEEKLY PLANS (T-1 day)
  try {
    const events = await db
      .all(
        `SELECT * FROM academic_events
         WHERE date = ? AND LOWER(COALESCE(status, 'upcoming')) != 'cancelled'`,
        [tomorrowStr]
      )
      .catch(() => []);

    for (const ev of events) {
      const res = await dispatchSystemNotification(db, {
        roles: ["student", "mentor", "cm"],
        collegeId: ev.college_id || undefined,
        title: `Upcoming Event Tomorrow: ${ev.name}`,
        message: `Reminder: ${ev.name} (${ev.category || "Event"}) is scheduled tomorrow (${ev.date})${ev.venue ? ` at ${ev.venue}` : ""}.`,
        link: "/student/dashboard",
        type: "reminder",
        push: true,
        dedupeKey: `reminder:event:${ev.id}:1d`,
      });
      byModule.eventsAndTasks += res.count;
    }

    const kamTasks = await db
      .all(
        `SELECT * FROM kam_tasks
         WHERE LOWER(COALESCE(status, 'pending')) IN ('pending', 'in_progress')
           AND dueDate IN (?, ?)`,
        [todayStr, tomorrowStr]
      )
      .catch(() => []);

    for (const task of kamTasks) {
      const win = task.dueDate === todayStr ? "0d" : "1d";
      const res = await dispatchSystemNotification(db, {
        userIds: task.assigned_cam_id ? [task.assigned_cam_id] : [],
        roles: task.assigned_cam_id ? ["kam"] : ["kam", "cm"],
        collegeId: task.collegeId || undefined,
        title: `Task Due ${win === "0d" ? "Today" : "Tomorrow"}: ${task.title}`,
        message: `Reminder: "${task.title}" (priority: ${task.priority}) is due on ${task.dueDate}.`,
        link: "/kam/overview",
        type: "reminder",
        push: true,
        dedupeKey: `reminder:kam_task:${task.id}:${win}`,
      });
      byModule.eventsAndTasks += res.count;
    }

    const weeklyPlans = await db
      .all(
        `SELECT * FROM mentor_weekly_plans
         WHERE LOWER(COALESCE(status, '')) = 'pending' AND start_date = ?`,
        [tomorrowStr]
      )
      .catch(() => []);

    for (const wp of weeklyPlans) {
      if (!wp.mentor_id) continue;
      const res = await dispatchSystemNotification(db, {
        userIds: [wp.mentor_id],
        title: `Weekly Plan Reminder (Week ${wp.week_number})`,
        message: `Reminder: Your weekly plan for ${wp.subject} (${wp.class_group}) starts tomorrow (${wp.start_date}).`,
        link: "/mentor/weekly_plan",
        type: "reminder",
        push: true,
        dedupeKey: `reminder:weekly_plan:${wp.id}:1d`,
      });
      byModule.eventsAndTasks += res.count;
    }
  } catch (err: any) {
    logger.warn("[upcomingReminders] events/tasks check failed", { error: err?.message });
  }

  // 8. MISSING DAY ORDER FOR TOMORROW'S SCHEDULED CLASSES (T-1 day)
  try {
    const tomorrowDayName = DAY_NAMES[parseLocalDate(tomorrowStr).getDay()];
    if (tomorrowDayName !== "Sunday") {
      const collegesWithSlots = await db
        .all(
          `SELECT DISTINCT college_id FROM slots
           WHERE college_id IS NOT NULL AND college_id != '' AND LOWER(day) = LOWER(?)`,
          [tomorrowDayName]
        )
        .catch(() => []);

      for (const row of collegesWithSlots) {
        const collegeId = row.college_id;
        const [config, holiday] = await Promise.all([
          db.get("SELECT id FROM campus_daily_configs WHERE college_id = ? AND dateStr = ?", [collegeId, tomorrowStr]).catch(() => null),
          db.get("SELECT id FROM holidays WHERE (college_id = ? OR college_id IS NULL) AND date = ?", [collegeId, tomorrowStr]).catch(() => null),
        ]);
        if (!config && !holiday) {
          const res = await dispatchSystemNotification(db, {
            roles: ["cm"],
            collegeId,
            title: `Configure Day Order for Tomorrow (${tomorrowStr})`,
            message: `Reminder: Classes are scheduled for ${tomorrowDayName} (${tomorrowStr}), but Day Order has not been configured yet.`,
            link: `/cm/daily-configs?date=${tomorrowStr}`,
            type: "reminder",
            push: true,
            dedupeKey: `reminder:dayconfig:${collegeId}:${tomorrowStr}`,
          });
          byModule.dayConfigs += res.count;
        }
      }
    }
  } catch (err: any) {
    logger.warn("[upcomingReminders] dayConfigs check failed", { error: err?.message });
  }

  const totalNotifications = Object.values(byModule).reduce((sum, n) => sum + n, 0);
  return {
    success: true,
    todayStr,
    tomorrowStr,
    plus3DaysStr,
    totalNotifications,
    byModule,
  };
}
