export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { normalizeRole, requireAuth, Role } from "@/lib/authGuard";
import { generateId } from "@/lib/id";
import { dispatchSystemNotification } from "@/lib/notifications";
import { ensureMigration } from "@/lib/migrations";
import { getLocalDateStr, shiftDateStr } from "@/lib/localDate";
import { isValidYmdDate, resolveSkillTaskWindow } from "@/lib/skillTaskDates";
import { isCohortMatching, matchesStudentToClassGroup } from "@/lib/utils";

const TASK_ASSIGN_ROLES: Role[] = ["mentor", "admin"];

// Assigning a weekly task emails every student in the class group.
export async function POST(request: Request) {
  const { errorResponse } = await requireAuth(request, { allowedRoles: TASK_ASSIGN_ROLES });
  if (errorResponse) return errorResponse;

  try {
    await ensureMigration("weekly_tasks_date_range").catch(() => {});
    const db = await getDb();
    const body = await request.json();
    const { action, classGroup, subject, weekNumber, taskName, taskPdfUrl, mentorId, dateFrom, dateTo } = body;

    if (action === "assign_task") {
      if (!classGroup || !subject || weekNumber === undefined || !mentorId || !taskName) {
        return NextResponse.json(
          { success: false, message: "Missing required fields: classGroup, subject, weekNumber, mentorId, or taskName." },
          { status: 400 }
        );
      }

      // Validate taskPdfUrl is a valid URL or null
      if (taskPdfUrl && typeof taskPdfUrl !== "string") {
        return NextResponse.json(
          { success: false, message: "taskPdfUrl must be a string URL or null." },
          { status: 400 }
        );
      }

      const rawFrom = typeof dateFrom === "string" ? dateFrom.trim() : "";
      const rawTo = typeof dateTo === "string" ? dateTo.trim() : "";
      if (rawFrom && !isValidYmdDate(rawFrom)) {
        return NextResponse.json(
          { success: false, message: "Date From must be a valid YYYY-MM-DD calendar date." },
          { status: 400 }
        );
      }
      if (rawTo && !isValidYmdDate(rawTo)) {
        return NextResponse.json(
          { success: false, message: "Date To must be a valid YYYY-MM-DD calendar date." },
          { status: 400 }
        );
      }
      let resolvedDateFrom: string | null = null;
      let resolvedDateTo: string | null = null;
      if (rawFrom || rawTo) {
        resolvedDateFrom = rawFrom || getLocalDateStr();
        resolvedDateTo = rawTo || shiftDateStr(resolvedDateFrom, 7);
        if (resolvedDateTo < resolvedDateFrom) {
          return NextResponse.json(
            { success: false, message: "Date To must be on or after Date From." },
            { status: 400 }
          );
        }
      }

      const id = generateId("task");
      
      const now = new Date().toISOString();
      // INSERT OR REPLACE in weekly_tasks
      await db.run(
        `INSERT INTO weekly_tasks (id, class_group, subject, week_number, mentor_id, task_name, task_pdf_url, date_from, date_to, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(class_group, subject, week_number) DO UPDATE SET
           task_name = excluded.task_name,
           task_pdf_url = excluded.task_pdf_url,
           mentor_id = excluded.mentor_id,
           date_from = COALESCE(excluded.date_from, weekly_tasks.date_from),
           date_to = COALESCE(excluded.date_to, weekly_tasks.date_to),
           updated_at = excluded.updated_at`,
        [id, classGroup, subject, weekNumber, mentorId, taskName, taskPdfUrl || null, resolvedDateFrom, resolvedDateTo, now]
      );

      // Fetch the updated task
      const updatedTask = await db.get(
        "SELECT * FROM weekly_tasks WHERE class_group = ? AND subject = ? AND week_number = ?",
        [classGroup, subject, weekNumber]
      );

      try {
        const mentorCampus = await db.get("SELECT college_id FROM mentors WHERE id = ?", [mentorId.trim()]).catch(() => null);
        const [studentRows, coursesRows, subjectsRows] = mentorCampus?.college_id
          ? await Promise.all([
              db.all(
                `SELECT id, email, department, semester, section, shift, COALESCE(classgroup, classGroup, '') AS classgroup
                 FROM students WHERE college_id = ?`,
                [mentorCampus.college_id]
              ).catch(() => []),
              db.all("SELECT * FROM courses WHERE college_id = ? OR college_id IS NULL", [mentorCampus.college_id]).catch(() => []),
              db.all("SELECT * FROM subjects WHERE college_id = ? OR college_id IS NULL", [mentorCampus.college_id]).catch(() => []),
            ])
          : [[], [], []];
        const matchingStudents = (studentRows as any[]).filter((s) =>
          matchesStudentToClassGroup(
            { ...s, classGroup: s.classgroup },
            classGroup.trim(),
            coursesRows as any[],
            subjectsRows as any[]
          )
        );
        const studentIds = matchingStudents.map((s: any) => s.id || s.email).filter(Boolean);
        if (studentIds.length > 0) {
          await dispatchSystemNotification(db, {
            userIds: studentIds,
            title: `Task Assigned: ${taskName.trim()}`,
            message: `Week ${weekNumber} task for ${subject.trim()} has been assigned.`,
            link: "/student/tasks",
            type: "info",
            domain: "tracker",
            action: "task_assigned",
            collegeId: mentorCampus.college_id,
            dedupeKey: `weekly-task:${mentorCampus.college_id}:${classGroup.trim().toLowerCase()}:${subject.trim().toLowerCase()}:${weekNumber}`,
            payload: { classGroup, subject, weekNumber, taskName }
          });
        }
      } catch (notifErr) {
        console.error("[student-tracker] dispatch task notification error:", notifErr);
      }

      return NextResponse.json({ success: true, task: updatedTask });
    }

    return NextResponse.json({ success: false, message: "Invalid action." }, { status: 400 });
  } catch (error: any) {
    console.error("API POST student-tracker error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to save weekly task.", error: error?.message },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const { auth, errorResponse } = await requireAuth(request, {
    allowedRoles: ["student", ...TASK_ASSIGN_ROLES, "cm", "kam"]
  });
  if (errorResponse || !auth) {
    return errorResponse || NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = await getDb();
    const body = await request.json();
    const { action, studentId, classGroup, subject, weekNumber, submissionUrl, vivaAssessment, marks, gradedBy } = body;

    // Handle grade_entry action first for staff (cm, kam, admin)
    if (action === "grade_entry" && normalizeRole(auth.user.role) !== "student") {
      if (!studentId || !classGroup || !subject || weekNumber === undefined) {
        return NextResponse.json(
          { success: false, message: "Missing required fields: studentId, classGroup, subject, or weekNumber." },
          { status: 400 }
        );
      }

      // Check marks boundaries
      if (marks !== undefined && marks !== null) {
        const numericMarks = parseFloat(marks);
        if (isNaN(numericMarks) || numericMarks < 0 || numericMarks > 10) {
          return NextResponse.json(
            { success: false, message: "Marks must be a number between 0 and 10." },
            { status: 400 }
          );
        }
      }

      const proposedMarks = marks !== undefined && marks !== null ? parseFloat(marks) : null;
      const hasViva = vivaAssessment !== undefined;
      const normalizedViva = hasViva ? String(vivaAssessment ?? "").trim() : undefined;
      const vivaVal = hasViva ? (normalizedViva || null) : null;

      if (proposedMarks === null && !hasViva) {
        return NextResponse.json(
          { success: false, message: "Please provide marks or remarks to save." },
          { status: 400 }
        );
      }

      const existingGrade = await db.get(
        "SELECT marks FROM student_tracker WHERE student_id = ? AND class_group = ? AND subject = ? AND week_number = ?",
        [studentId, classGroup, subject, weekNumber]
      );
      if (
        existingGrade?.marks !== null &&
        existingGrade?.marks !== undefined &&
        proposedMarks !== null &&
        Number(existingGrade.marks) !== Number(proposedMarks)
      ) {
        return NextResponse.json(
          { success: false, message: "This grade is already saved and locked. Contact your Campus Manager to request a correction." },
          { status: 409 }
        );
      }

      const id = generateId("track");

      const now = new Date().toISOString();
      // Allow adding/updating mentor remarks anytime while keeping saved marks locked.
      await db.run(
        `INSERT INTO student_tracker (id, student_id, class_group, subject, week_number, submission_url, viva_assessment, marks, graded_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(student_id, class_group, subject, week_number) DO UPDATE SET
           viva_assessment = CASE WHEN ? = 1 THEN excluded.viva_assessment ELSE student_tracker.viva_assessment END,
           marks = CASE WHEN student_tracker.marks IS NULL THEN excluded.marks ELSE student_tracker.marks END,
           graded_by = CASE WHEN excluded.graded_by IS NOT NULL THEN excluded.graded_by ELSE student_tracker.graded_by END,
           updated_at = excluded.updated_at`,
        [
          id,
          studentId,
          classGroup,
          subject,
          weekNumber,
          null,
          vivaVal,
          proposedMarks,
          gradedBy !== undefined ? gradedBy : null,
          now,
          hasViva ? 1 : 0
        ]
      );

      // Fetch the updated entry
      const updatedEntry = await db.get(
        "SELECT * FROM student_tracker WHERE student_id = ? AND class_group = ? AND subject = ? AND week_number = ?",
        [studentId, classGroup, subject, weekNumber]
      );

      const savedNewMarks = proposedMarks !== null && (existingGrade?.marks === null || existingGrade?.marks === undefined);
      const savedRemarkText = Boolean(vivaVal);
      if (savedNewMarks || savedRemarkText) {
        try {
          const remarkPreview = vivaVal ? ` — "${vivaVal.slice(0, 120)}${vivaVal.length > 120 ? "…" : ""}"` : "";
          await dispatchSystemNotification(db, {
            userIds: [studentId],
            title: savedNewMarks ? `Task Graded: ${subject}` : `Mentor Remark: ${subject}`,
            message: savedNewMarks
              ? `Your Week ${weekNumber} submission for ${subject} was evaluated (Marks: ${proposedMarks}/10)${remarkPreview}.`
              : `Your mentor added a remark for Week ${weekNumber} (${subject})${remarkPreview}.`,
            link: "/student/tasks",
            type: savedNewMarks ? "success" : "info",
            domain: "tracker",
            action: savedNewMarks ? "grade_updated" : "remark_updated",
            dedupeKey: `${savedNewMarks ? "skill-grade" : "skill-remark"}:${studentId}:${subject.toLowerCase()}:${weekNumber}`,
            payload: { studentId, classGroup, subject, weekNumber, marks: proposedMarks, remark: vivaVal }
          });
        } catch (notifErr) {
          console.error("[student-tracker] dispatch grade notification error:", notifErr);
        }
      }

      return NextResponse.json({ success: true, entry: updatedEntry });
    }

    // Student action: students file their own submission
    if (normalizeRole(auth.user.role) === "student") {
      const selfId = auth.user.reference_id || auth.user.id;
      if (!selfId || studentId !== selfId) {
        return NextResponse.json(
          { success: false, message: "Forbidden: students may only update their own tracker entry." },
          { status: 403 }
        );
      }
      if (marks !== undefined || vivaAssessment !== undefined || gradedBy !== undefined) {
        return NextResponse.json(
          { success: false, message: "Forbidden: marks and viva are recorded by faculty." },
          { status: 403 }
        );
      }
      // Student submitting their own entry
      if (!studentId || !classGroup || !subject || weekNumber === undefined) {
        return NextResponse.json(
          { success: false, message: "Missing required fields for student submission." },
          { status: 400 }
        );
      }
      if (submissionUrl === undefined) {
        return NextResponse.json(
          { success: false, message: "submissionUrl is required for student submission." },
          { status: 400 }
        );
      }
      if (typeof submissionUrl !== "string" || !submissionUrl.trim()) {
        return NextResponse.json(
          { success: false, message: "A non-empty submission link or file is required." },
          { status: 400 }
        );
      }

      const existingSubmission = await db.get(
        `SELECT submission_url FROM student_tracker
         WHERE student_id = ? AND LOWER(TRIM(subject)) = LOWER(TRIM(?)) AND week_number = ?`,
        [studentId, subject.trim(), weekNumber]
      );
      if (existingSubmission?.submission_url) {
        return NextResponse.json(
          { success: false, message: "This submission is locked after saving and cannot be edited." },
          { status: 409 }
        );
      }

      // Authoritative Server-Side Deadline Enforcement:
      // Fetch the assigned task and verify against server clock in UTC / IST.
      // Changing the client / mobile device clock cannot bypass this check.
      await ensureMigration("weekly_tasks_date_range").catch(() => {});
      const studentRow = await db.get(
        `SELECT id, college_id, department, semester, section, shift, COALESCE(classgroup, classGroup, '') AS classgroup
         FROM students WHERE id = ?`,
        [studentId]
      ).catch(() => null);

      const candidateTasks: any[] = await db.all(
        studentRow?.college_id
          ? `SELECT id, class_group, mentor_id, task_name, date_from, date_to, created_at, updated_at
             FROM weekly_tasks
             WHERE LOWER(TRIM(subject)) = LOWER(TRIM(?))
               AND week_number = ?
               AND mentor_id IN (SELECT id FROM mentors WHERE college_id = ?)`
          : `SELECT id, class_group, mentor_id, task_name, date_from, date_to, created_at, updated_at
             FROM weekly_tasks
             WHERE LOWER(TRIM(subject)) = LOWER(TRIM(?))
               AND week_number = ?`,
        studentRow?.college_id
          ? [subject.trim(), weekNumber, studentRow.college_id]
          : [subject.trim(), weekNumber]
      );

      const normCg = (v?: string | null) => String(v || "").toLowerCase().trim();
      const targetCg = normCg(classGroup) || normCg(studentRow?.classgroup);
      let assignedTask = candidateTasks.find((t) => normCg(t.class_group) === targetCg);

      if (!assignedTask && candidateTasks.length > 0) {
        const [coursesRows, subjectsRows] = studentRow?.college_id
          ? await Promise.all([
              db.all("SELECT * FROM courses WHERE college_id = ? OR college_id IS NULL", [studentRow.college_id]).catch(() => []),
              db.all("SELECT * FROM subjects WHERE college_id = ? OR college_id IS NULL", [studentRow.college_id]).catch(() => []),
            ])
          : [[], []];
        const studentShape = studentRow
          ? { ...studentRow, classGroup: studentRow.classgroup || classGroup }
          : { classGroup };
        assignedTask = candidateTasks.find((t) =>
          matchesStudentToClassGroup(studentShape, t.class_group, coursesRows as any[], subjectsRows as any[]) ||
          (!studentRow && isCohortMatching(t.class_group, classGroup, coursesRows as any[], subjectsRows as any[]))
        );
      }

      if (!assignedTask) {
        return NextResponse.json(
          { success: false, message: "No task is assigned for this week and subject." },
          { status: 404 }
        );
      }

      const taskWindow = resolveSkillTaskWindow(assignedTask);
      const nowEpoch = Date.now();
      if (taskWindow.hasExplicitFrom && nowEpoch < taskWindow.startEpoch) {
        return NextResponse.json(
          {
            success: false,
            message: `Submission window opens on ${taskWindow.dateFromStr}.`,
            serverTime: new Date(nowEpoch).toISOString(),
            startDate: new Date(taskWindow.startEpoch).toISOString(),
          },
          { status: 403 }
        );
      }
      if (nowEpoch > taskWindow.deadlineEpoch) {
        return NextResponse.json(
          { 
            success: false, 
            message: "Submission deadline has passed. Submissions are closed.",
            serverTime: new Date(nowEpoch).toISOString(),
            deadline: new Date(taskWindow.deadlineEpoch).toISOString()
          },
          { status: 403 }
        );
      }

      const now = new Date().toISOString();
      // Conditional conflict update closes the race between simultaneous submissions.
      const saveResult = await db.run(
        `INSERT INTO student_tracker (id, student_id, class_group, subject, week_number, submission_url, viva_assessment, marks, graded_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(student_id, class_group, subject, week_number) DO UPDATE SET
           submission_url = CASE WHEN excluded.submission_url IS NOT NULL THEN excluded.submission_url ELSE student_tracker.submission_url END,
           viva_assessment = CASE WHEN excluded.viva_assessment IS NOT NULL THEN excluded.viva_assessment ELSE student_tracker.viva_assessment END,
           marks = CASE WHEN excluded.marks IS NOT NULL THEN excluded.marks ELSE student_tracker.marks END,
           graded_by = CASE WHEN excluded.graded_by IS NOT NULL THEN excluded.graded_by ELSE student_tracker.graded_by END,
           updated_at = excluded.updated_at
         WHERE COALESCE(student_tracker.submission_url, '') = ''`,
        [
          generateId("track"),
          studentId,
          classGroup,
          subject,
          weekNumber,
          submissionUrl,
          vivaAssessment !== undefined ? vivaAssessment : null,
          marks !== undefined && marks !== null ? parseFloat(marks) : null,
          gradedBy !== undefined ? gradedBy : null,
          now
        ]
      );
      if (saveResult?.changes === 0) {
        return NextResponse.json(
          { success: false, message: "This submission is locked after saving and cannot be edited." },
          { status: 409 }
        );
      }

      // Fetch the updated entry
      const updatedEntry = await db.get(
        "SELECT * FROM student_tracker WHERE student_id = ? AND class_group = ? AND subject = ? AND week_number = ?",
        [studentId, classGroup, subject, weekNumber]
      );

      try {
        const collegeIdForNotif = studentRow?.college_id || (await db.get("SELECT college_id FROM students WHERE id = ?", [studentId]).catch(() => null))?.college_id;
        const mentorIdForNotif = assignedTask?.mentor_id;
        if (mentorIdForNotif && collegeIdForNotif) {
          await dispatchSystemNotification(db, {
            userIds: [mentorIdForNotif],
            title: `Student Submission: ${subject}`,
            message: `A student submitted work for Week ${weekNumber} (${subject}, ${classGroup}).`,
            link: "/mentor/tracker",
            type: "info",
            domain: "tracker",
            action: "submission_uploaded",
            dedupeKey: `task-submitted:${studentId}:${subject.toLowerCase()}:${weekNumber}`,
            collegeId: collegeIdForNotif,
            payload: { studentId, classGroup, subject, weekNumber }
          });
        }
      } catch (notifErr) {
        console.error("[student-tracker] dispatch submission notification error:", notifErr);
      }

      return NextResponse.json({ success: true, entry: updatedEntry });
    }

    return NextResponse.json({ success: false, message: "Invalid action." }, { status: 400 });
  } catch (error: any) {
    console.error("API PUT student-tracker error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to save submission.", error: error?.message },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const { errorResponse } = await requireAuth(request, { allowedRoles: TASK_ASSIGN_ROLES });
  if (errorResponse) return errorResponse;

  let db: any = null;
  try {
    db = await getDb();
    const { searchParams } = new URL(request.url);
    const classGroup = searchParams.get("classGroup");
    const subject = searchParams.get("subject");
    const weekNumber = searchParams.get("weekNumber");

    if (!classGroup || !subject || !weekNumber) {
      return NextResponse.json(
        { success: false, message: "Missing classGroup, subject, or weekNumber" },
        { status: 400 }
      );
    }

    const wk = parseInt(weekNumber, 10);
    if (isNaN(wk) || wk < 1) {
      return NextResponse.json(
        { success: false, message: "Invalid weekNumber: must be a positive integer." },
        { status: 400 }
      );
    }

    // Use a transaction for atomicity: delete from both tables together
    await db.run(
      `BEGIN TRANSACTION`
    );
    await db.run(
      `DELETE FROM weekly_tasks 
       WHERE LOWER(TRIM(class_group)) = LOWER(TRIM(?)) 
         AND LOWER(TRIM(subject)) = LOWER(TRIM(?)) 
         AND week_number = ?`,
      [classGroup, subject, wk]
    );
    await db.run(
      `DELETE FROM student_tracker 
       WHERE LOWER(TRIM(class_group)) = LOWER(TRIM(?)) 
         AND LOWER(TRIM(subject)) = LOWER(TRIM(?)) 
         AND week_number = ?`,
      [classGroup, subject, wk]
    );
    await db.run(
      `COMMIT`
    );

    return NextResponse.json({ success: true, message: "Task deleted successfully." });
  } catch (error: any) {
    try {
      if (db) await db.run(`ROLLBACK`);
    } catch {
      // ignore rollback errors
    }
    console.error("API DELETE student-tracker error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to delete weekly task.", error: error?.message },
      { status: 500 }
    );
  }
}
