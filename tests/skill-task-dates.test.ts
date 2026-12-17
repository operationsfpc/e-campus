import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  countInclusiveTaskDays,
  getDefaultSkillTaskDateRange,
  isValidYmdDate,
  resolveSkillTaskWindow,
} from "../src/lib/skillTaskDates";

const h = vi.hoisted(() => {
  const writes: { sql: string; params: any[] }[] = [];
  const state = {
    user: { id: "m1", role: "mentor", name: "Mentor One" } as any,
    existingSubmission: null as any,
    assignedTask: null as any,
    candidateTasks: null as any[] | null,
    studentRow: null as any,
    savedTask: null as any,
  };

  const makeDb = () => ({
    get: async (sql: string) => {
      if (sql.includes("FROM student_tracker")) return state.existingSubmission;
      if (sql.includes("FROM students")) return state.studentRow;
      if (sql.includes("FROM weekly_tasks") && sql.includes("date_from")) return state.assignedTask;
      if (sql.includes("FROM weekly_tasks")) return state.savedTask;
      return null;
    },
    all: async (sql: string) => {
      if (sql.includes("FROM weekly_tasks")) {
        if (state.candidateTasks) return state.candidateTasks;
        return state.assignedTask ? [state.assignedTask] : [];
      }
      return [];
    },
    run: async (sql: string, ...params: any[]) => {
      const flat = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
      writes.push({ sql, params: flat });
      return { changes: 1 };
    },
    exec: async () => {},
  });

  return { writes, state, makeDb };
});

vi.mock("@/lib/db", () => ({ getDb: async () => h.makeDb() }));
vi.mock("@/lib/migrations", () => ({ ensureMigration: async () => {} }));
vi.mock("@/lib/notifications", () => ({ dispatchSystemNotification: async () => {} }));
vi.mock("@/lib/authGuard", () => ({
  requireAuth: async () => ({ auth: { user: h.state.user }, errorResponse: null }),
  normalizeRole: (r: string) => String(r || "").toLowerCase(),
}));

const { POST, PUT } = await import("../src/app/api/student-tracker/route");

const postJson = (body: Record<string, unknown>) =>
  POST(
    new Request("http://localhost/api/student-tracker", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );

const putJson = (body: Record<string, unknown>) =>
  PUT(
    new Request("http://localhost/api/student-tracker", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );

describe("skillTaskDates helpers", () => {
  it("validates calendar YYYY-MM-DD dates strictly", () => {
    expect(isValidYmdDate("2026-12-16")).toBe(true);
    expect(isValidYmdDate("2026-02-30")).toBe(false);
    expect(isValidYmdDate("16-12-2026")).toBe(false);
    expect(isValidYmdDate("")).toBe(false);
  });

  it("counts inclusive calendar days between Date From and Date To", () => {
    expect(countInclusiveTaskDays("2026-12-16", "2026-12-16")).toBe(1);
    expect(countInclusiveTaskDays("2026-12-16", "2026-12-23")).toBe(8);
    expect(countInclusiveTaskDays("2026-12-23", "2026-12-16")).toBe(0);
  });

  it("prefills explicit date_from/date_to on edit and falls back to +7 days on legacy tasks", () => {
    expect(
      getDefaultSkillTaskDateRange({
        date_from: "2026-12-10",
        date_to: "2026-12-20",
        created_at: "2026-12-01T10:00:00.000Z",
      })
    ).toEqual({ dateFrom: "2026-12-10", dateTo: "2026-12-20" });

    expect(
      getDefaultSkillTaskDateRange({
        created_at: "2026-12-01T10:00:00.000Z",
      })
    ).toEqual({ dateFrom: "2026-12-01", dateTo: "2026-12-08" });
  });

  it("resolves explicit IST boundaries and preserves legacy +7d fallback", () => {
    const explicit = resolveSkillTaskWindow({
      date_from: "2026-12-16",
      date_to: "2026-12-23",
      created_at: "2026-12-01T00:00:00.000Z",
    });
    expect(explicit.hasExplicitFrom).toBe(true);
    expect(explicit.hasExplicitTo).toBe(true);
    expect(explicit.startEpoch).toBe(new Date("2026-12-16T00:00:00+05:30").getTime());
    expect(explicit.deadlineEpoch).toBe(new Date("2026-12-23T23:59:59.999+05:30").getTime());

    const legacy = resolveSkillTaskWindow({
      created_at: "2026-12-01T12:00:00.000Z",
      updated_at: "2026-12-01T12:00:00.000Z",
    });
    expect(legacy.hasExplicitFrom).toBe(false);
    expect(legacy.hasExplicitTo).toBe(false);
    expect(legacy.deadlineEpoch).toBe(
      new Date("2026-12-01T12:00:00.000Z").getTime() + 7 * 24 * 60 * 60 * 1000
    );
  });
});

describe("/api/student-tracker skill task Date From / Date To", () => {
  beforeEach(() => {
    h.writes.length = 0;
    h.state.user = { id: "m1", role: "mentor", name: "Mentor One" };
    h.state.existingSubmission = null;
    h.state.assignedTask = null;
    h.state.candidateTasks = null;
    h.state.studentRow = null;
    h.state.savedTask = {
      id: "task_1",
      class_group: "II BCA - A",
      subject: "SQL Lab",
      week_number: 1,
      mentor_id: "m1",
      task_name: "Join Lab",
      date_from: "2026-12-16",
      date_to: "2026-12-23",
    };
  });

  it("rejects invalid or inverted date ranges on assign_task", async () => {
    const badDate = await postJson({
      action: "assign_task",
      classGroup: "II BCA - A",
      subject: "SQL Lab",
      weekNumber: 1,
      mentorId: "m1",
      taskName: "Join Lab",
      dateFrom: "2026-02-30",
      dateTo: "2026-03-05",
    });
    expect(badDate.status).toBe(400);

    const inverted = await postJson({
      action: "assign_task",
      classGroup: "II BCA - A",
      subject: "SQL Lab",
      weekNumber: 1,
      mentorId: "m1",
      taskName: "Join Lab",
      dateFrom: "2026-12-20",
      dateTo: "2026-12-15",
    });
    expect(inverted.status).toBe(400);
  });

  it("persists date_from and date_to on assign_task / edit", async () => {
    const res = await postJson({
      action: "assign_task",
      classGroup: "II BCA - A",
      subject: "SQL Lab",
      weekNumber: 1,
      mentorId: "m1",
      taskName: "Join Lab",
      dateFrom: "2026-12-16",
      dateTo: "2026-12-23",
    });
    expect(res.status).toBe(200);
    const write = h.writes.find((w) => w.sql.includes("INSERT INTO weekly_tasks"));
    expect(write).toBeTruthy();
    expect(write!.sql).toContain("date_from");
    expect(write!.sql).toContain("date_to");
    expect(write!.params).toContain("2026-12-16");
    expect(write!.params).toContain("2026-12-23");
  });

  it("enforces date_from and date_to submission window for students", async () => {
    h.state.user = { id: "s1", role: "student", name: "Student One" };

    // Future window -> rejected
    h.state.assignedTask = {
      id: "t1",
      class_group: "II BCA - A",
      task_name: "Join Lab",
      date_from: "2099-01-10",
      date_to: "2099-01-20",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
    };
    const tooEarly = await putJson({
      action: "submit_entry",
      studentId: "s1",
      classGroup: "II BCA - A",
      subject: "SQL Lab",
      weekNumber: 1,
      submissionUrl: "https://example.com/work",
    });
    expect(tooEarly.status).toBe(403);

    // Expired window -> rejected
    h.state.assignedTask = {
      id: "t1",
      class_group: "II BCA - A",
      task_name: "Join Lab",
      date_from: "2020-01-01",
      date_to: "2020-01-05",
      created_at: "2026-12-15T00:00:00.000Z",
      updated_at: "2026-12-15T00:00:00.000Z",
    };
    const expired = await putJson({
      action: "submit_entry",
      studentId: "s1",
      classGroup: "II BCA - A",
      subject: "SQL Lab",
      weekNumber: 1,
      submissionUrl: "https://example.com/work",
    });
    expect(expired.status).toBe(403);

    // Active window -> allowed (even though created_at was old!)
    h.state.assignedTask = {
      id: "t1",
      class_group: "II BCA - A",
      task_name: "Join Lab",
      date_from: "2020-01-01",
      date_to: "2099-01-20",
      created_at: "2020-01-01T00:00:00.000Z",
      updated_at: "2020-01-01T00:00:00.000Z",
    };
    const ok = await putJson({
      action: "submit_entry",
      studentId: "s1",
      classGroup: "II BCA - A",
      subject: "SQL Lab",
      weekNumber: 1,
      submissionUrl: "https://example.com/work",
    });
    expect(ok.status).toBe(200);
  });

  it("handles native Date objects from PostgreSQL timestamp columns without throwing .trim()", async () => {
    const pgLikeWindow = resolveSkillTaskWindow({
      date_from: "2026-12-11",
      date_to: "2026-12-21",
      created_at: new Date("2026-12-11T03:18:01.180Z"),
      updated_at: new Date("2026-12-16T00:25:50.521Z"),
    });
    expect(pgLikeWindow.dateFromStr).toBe("2026-12-11");
    expect(pgLikeWindow.dateToStr).toBe("2026-12-21");

    h.state.user = { id: "s1", role: "student", name: "Student One" };
    h.state.assignedTask = {
      id: "task_1796978881111_6d1fd07a",
      class_group: "BCA - Semester 6",
      task_name: "Week 2 Task",
      date_from: "2020-01-01",
      date_to: "2099-01-20",
      created_at: new Date("2026-12-11T03:18:01.180Z"),
      updated_at: new Date("2026-12-16T00:25:50.521Z"),
    };
    const res = await putJson({
      action: "grade_entry",
      studentId: "s1",
      classGroup: "BCA - Semester 6",
      subject: "RDBMS",
      weekNumber: 2,
      submissionUrl: "https://github.com/jebastinstarlin/smart-retail-rdbms/tree/main",
    });
    expect(res.status).toBe(200);

    // Also verify legacy rows without date_from/date_to using native Date timestamps
    h.state.assignedTask = {
      id: "legacy_row",
      class_group: "BCA - Semester 6",
      task_name: "Week 1 Task",
      date_from: null,
      date_to: null,
      created_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      updated_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
    };
    const legacyOk = await putJson({
      action: "submit_entry",
      studentId: "s1",
      classGroup: "BCA - Semester 6",
      subject: "RDBMS",
      weekNumber: 1,
      submissionUrl: "https://github.com/jebastinstarlin/smart-retail-rdbms",
    });
    expect(legacyOk.status).toBe(200);
  });

  it("allows sectioned student to submit an all-sections parent task while isolating other sections", async () => {
    h.state.user = { id: "s_sec_b", role: "student", name: "S.Yuvasri" };
    h.state.studentRow = {
      id: "s_sec_b",
      college_id: "Clg_KAMRAJ",
      department: "BCA",
      semester: "Semester 4",
      section: "B",
      shift: "general",
      classgroup: "BCA - Semester 4 - B",
    };

    // Parent task assigned without section suffix (e.g. "BCA - Semester 4") -> allowed for Sec B
    h.state.candidateTasks = [
      {
        id: "task_ml_w2",
        class_group: "BCA - Semester 4",
        mentor_id: "m_ml",
        task_name: "Logistic Regression",
        date_from: "2020-01-01",
        date_to: "2099-01-20",
        created_at: new Date(),
        updated_at: new Date(),
      },
    ];
    const parentMatchOk = await putJson({
      action: "submit_entry",
      studentId: "s_sec_b",
      classGroup: "BCA - Semester 4 - B",
      subject: "ML",
      weekNumber: 2,
      submissionUrl: "https://github.com/yuvasrisathishkumar7-hue/ML_SKILL_/tree/main/WEEK_2",
    });
    expect(parentMatchOk.status).toBe(200);

    // Task assigned specifically to Section A must NOT match a Section B student
    h.state.candidateTasks = [
      {
        id: "task_ml_w1_a",
        class_group: "BCA - Semester 4 - A",
        mentor_id: "m_ml",
        task_name: "Linear Regression Sec A",
        date_from: "2020-01-01",
        date_to: "2099-01-20",
        created_at: new Date(),
        updated_at: new Date(),
      },
    ];
    const crossSectionRejected = await putJson({
      action: "submit_entry",
      studentId: "s_sec_b",
      classGroup: "BCA - Semester 4 - B",
      subject: "ML",
      weekNumber: 1,
      submissionUrl: "https://github.com/yuvasrisathishkumar7-hue/ML_SKILL_/tree/main/WEEK_1",
    });
    expect(crossSectionRejected.status).toBe(404);
  });
});
