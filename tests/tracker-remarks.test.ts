import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const runs: { sql: string; params: any[] }[] = [];
  const notifications: any[] = [];
  const state = {
    existingSkill: null as any,
    updatedSkill: null as any,
    existingAcad: null as any,
    updatedAcad: null as any,
  };

  const makeDb = () => ({
    get: async (sql: string) => {
      if (sql.includes("FROM student_tracker")) {
        return sql.startsWith("SELECT marks") ? state.existingSkill : state.updatedSkill;
      }
      if (sql.includes("FROM student_academic_tracker")) {
        return sql.startsWith("SELECT quiz_marks") ? state.existingAcad : state.updatedAcad;
      }
      return null;
    },
    all: async () => [],
    run: async (sql: string, params: any[] = []) => {
      runs.push({ sql, params });
      return { changes: 1 };
    },
  });

  return { runs, notifications, state, makeDb };
});

vi.mock("@/lib/db", () => ({ getDb: async () => h.makeDb() }));
vi.mock("@/lib/authGuard", () => ({
  normalizeRole: (r: string) => String(r || "").toLowerCase(),
  requireAuth: async () => ({ auth: { user: { id: "m1", role: "mentor", reference_id: "m1" } } }),
}));
vi.mock("@/lib/notifications", () => ({
  dispatchSystemNotification: async (_db: any, payload: any) => {
    h.notifications.push(payload);
  },
}));
vi.mock("@/lib/realtime", () => ({ notifyRealtimeEvent: () => {} }));
vi.mock("@/lib/migrations", () => ({ ensureMigration: async () => {} }));

import { PUT as skillPut } from "@/app/api/student-tracker/route";
import { POST as acadPost } from "@/app/api/academic-tracker/route";

const makeReq = (url: string, method: string, body: any) =>
  new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("mentor remarks in skill & academic trackers", () => {
  beforeEach(() => {
    h.runs.length = 0;
    h.notifications.length = 0;
    h.state.existingSkill = null;
    h.state.updatedSkill = null;
    h.state.existingAcad = null;
    h.state.updatedAcad = null;
  });

  it("allows saving skill remarks on a student whose marks are already locked", async () => {
    h.state.existingSkill = { marks: 8 };
    h.state.updatedSkill = { id: "t1", student_id: "s1", marks: 8, viva_assessment: "Strong SQL joins" };

    const res = await skillPut(
      makeReq("http://localhost/api/student-tracker", "PUT", {
        action: "grade_entry",
        studentId: "s1",
        classGroup: "BCA - Semester 6",
        subject: "RDBMS",
        weekNumber: 2,
        vivaAssessment: "  Strong SQL joins  ",
        gradedBy: "m1",
      })
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(h.runs[0].params[6]).toBe("Strong SQL joins");
    expect(h.runs[0].params[7]).toBeNull();
    expect(h.runs[0].params[10]).toBe(1);
    expect(h.notifications[0]?.title).toBe("Mentor Remark: RDBMS");
    expect(h.notifications[0]?.dedupeKey).toBe("skill-remark:s1:rdbms:2");
  });

  it("keeps skill marks locked if mentor submits a different mark value", async () => {
    h.state.existingSkill = { marks: 8 };

    const res = await skillPut(
      makeReq("http://localhost/api/student-tracker", "PUT", {
        action: "grade_entry",
        studentId: "s1",
        classGroup: "BCA - Semester 6",
        subject: "RDBMS",
        weekNumber: 2,
        marks: 9,
        vivaAssessment: "Trying to change locked grade",
        gradedBy: "m1",
      })
    );

    expect(res.status).toBe(409);
    expect(h.runs).toHaveLength(0);
  });

  it("clears skill remarks when vivaAssessment is an empty string", async () => {
    h.state.existingSkill = { marks: 8 };
    h.state.updatedSkill = { id: "t1", student_id: "s1", marks: 8, viva_assessment: null };

    const res = await skillPut(
      makeReq("http://localhost/api/student-tracker", "PUT", {
        action: "grade_entry",
        studentId: "s1",
        classGroup: "BCA - Semester 6",
        subject: "RDBMS",
        weekNumber: 2,
        vivaAssessment: "   ",
        gradedBy: "m1",
      })
    );

    expect(res.status).toBe(200);
    expect(h.runs[0].params[6]).toBeNull();
    expect(h.runs[0].params[10]).toBe(1);
    expect(h.notifications).toHaveLength(0);
  });

  it("saves academic remarks alone without coercing null marks to zero", async () => {
    h.state.existingAcad = { quiz_marks: null, assessment_marks: null, assignment_marks: null };
    h.state.updatedAcad = { id: "a1", student_email: "a@x.com", total_marks: null, feedback: "Revise normalization" };

    const res = await acadPost(
      makeReq("http://localhost/api/academic-tracker", "POST", {
        action: "grade_student",
        studentEmail: "a@x.com",
        studentId: "s1",
        classGroup: "BCA - Semester 6",
        subject: "DBMS",
        weekNumber: 3,
        feedback: "  Revise normalization  ",
        gradedBy: "m1",
      })
    );

    expect(res.status).toBe(200);
    expect(h.runs[0].sql).toContain("ELSE NULL");
    expect(h.runs[0].params[12]).toBe("Revise normalization");
    expect(h.runs[0].params[15]).toBe(1);
    expect(h.notifications[0]?.title).toBe("Mentor Remark: DBMS");
    expect(h.notifications[0]?.dedupeKey).toBe("academic-remark:s1:dbms:3");
  });

  it("preserves academic remarks when feedback is omitted and clears when empty string", async () => {
    h.state.existingAcad = { quiz_marks: 7, assessment_marks: null, assignment_marks: null };
    h.state.updatedAcad = { id: "a1", student_email: "a@x.com", feedback: "Keep me" };

    await acadPost(
      makeReq("http://localhost/api/academic-tracker", "POST", {
        action: "grade_student",
        studentEmail: "a@x.com",
        studentId: "s1",
        classGroup: "BCA - Semester 6",
        subject: "DBMS",
        weekNumber: 3,
        quizMarks: 7,
        gradedBy: "m1",
      })
    );
    expect(h.runs[0].params[15]).toBe(0);

    await acadPost(
      makeReq("http://localhost/api/academic-tracker", "POST", {
        action: "grade_student",
        studentEmail: "a@x.com",
        studentId: "s1",
        classGroup: "BCA - Semester 6",
        subject: "DBMS",
        weekNumber: 3,
        feedback: "",
        gradedBy: "m1",
      })
    );
    expect(h.runs[1].params[12]).toBeNull();
    expect(h.runs[1].params[15]).toBe(1);
  });
});
