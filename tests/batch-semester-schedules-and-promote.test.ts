import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const state = {
    role: "cm",
    userId: "cm_1",
    collegeId: "c1",
    courses: [
      { id: "crs_bca", name: "BCA", code: "BCA", college_id: "c1", years: 3, sections: "A,B", default_shift: "general" }
    ] as any[],
    students: [
      { id: "s1", name: "Alice", college_id: "c1", department: "BCA", semester: "Semester 1", shift: "General", section: "A", status: "Active", classGroup: "I BCA - A" },
      { id: "s2", name: "Bob", college_id: "c1", department: "BCA", semester: "Semester 1", shift: "Shift 2", section: "B", status: "Active", classGroup: "I BCA - Shift 2 - B" },
      { id: "s_final", name: "Cara", college_id: "c1", department: "BCA", semester: "Semester 6", shift: "General", section: "A", status: "Active", classGroup: "BCA - Semester 6 - A" },
      { id: "s_other", name: "Dan", college_id: "c2", department: "BCA", semester: "Semester 1", shift: "General", section: "A", status: "Active", classGroup: "I BCA - A" },
    ] as any[],
    writes: [] as { sql: string; args: any[] }[],
  };

  const makeDb = () => ({
    all: async (sql: string, ...args: any[]) => {
      if (sql.includes("FROM courses")) return state.courses;
      if (sql.includes("FROM students")) {
        const flat = args.map((a) => String(a));
        return state.students.filter((s) => flat.includes(s.id));
      }
      return [];
    },
    get: async () => null,
    run: async (sql: string, ...args: any[]) => {
      const flat = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
      state.writes.push({ sql, args: flat });
      return { changes: 1 };
    },
    multiQuery: async (queries: { sql: string; params?: any[] }[]) => queries.map(() => []),
    transaction: async (fn: (tx: any) => Promise<void>) => {
      const tx = {
        run: async (sql: string, ...args: any[]) => {
          const flat = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
          state.writes.push({ sql, args: flat });
          return { changes: 1 };
        }
      };
      await fn(tx);
    }
  });

  return { state, makeDb };
});

vi.mock("@/lib/db", () => ({ getDb: async () => h.makeDb() }));
vi.mock("@/lib/migrations", () => ({ ensureMigration: async () => {} }));
vi.mock("@/lib/simpleCache", () => ({ cacheDel: () => {} }));
vi.mock("@/lib/requestScope", () => ({
  canActOnCollege: async (_db: any, user: any, collegeId: string) =>
    user.role === "admin" || user.college_id === collegeId
}));
vi.mock("@/lib/authGuard", () => ({
  requireAuth: async () => ({
    auth: {
      user: {
        id: h.state.userId,
        reference_id: h.state.userId,
        role: h.state.role,
        college_id: h.state.collegeId,
        name: "Test CM"
      }
    }
  }),
  Role: {}
}));

const { POST: postCourse } = await import("@/app/api/courses/route");
const { POST: postPromote } = await import("@/app/api/students/promote/route");

beforeEach(() => {
  h.state.writes.length = 0;
  h.state.role = "cm";
  h.state.collegeId = "c1";
});

describe("Batch creation per-semester dates", () => {
  it("rejects new batch creation when require_semester_schedules is true and any semester date is missing", async () => {
    const res = await postCourse(
      new Request("http://localhost/api/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "B.Sc IT",
          college_id: "c1",
          code: "BSCIT",
          years: 3,
          require_semester_schedules: true,
          semester_schedules: [
            { semester: 1, academic_year: "2026-2027", start_date: "2026-06-01", end_date: "2026-11-15" }
          ]
        })
      }) as any
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.message).toContain("Semester 2");
  });

  it("saves 10-semester schedules cleanly for a 5-year integrated course", async () => {
    const schedules = Array.from({ length: 10 }, (_, idx) => {
      const sem = idx + 1;
      const yr = 2026 + Math.floor(idx / 2);
      const isOdd = sem % 2 === 1;
      return {
        semester: sem,
        academic_year: `${yr}-${yr + 1}`,
        start_date: isOdd ? `${yr}-06-01` : `${yr}-12-01`,
        end_date: isOdd ? `${yr}-11-15` : `${yr + 1}-04-30`,
      };
    });

    const res = await postCourse(
      new Request("http://localhost/api/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Integrated MCA",
          college_id: "c1",
          code: "IMCA",
          years: 5,
          require_semester_schedules: true,
          semester_schedules: schedules
        })
      }) as any
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.course.start_date).toBe("2026-06-01");
    expect(body.course.end_date).toBe("2031-04-30");
    expect(body.semesterDates).toHaveLength(10);
    const semWrites = h.state.writes.filter(w => w.sql.includes("INSERT INTO semester_date_configs"));
    expect(semWrites).toHaveLength(10);
  });
});

describe("POST /api/students/promote", () => {
  it("blocks cross-campus promotion attempts", async () => {
    const res = await postPromote(
      new Request("http://localhost/api/students/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          college_id: "c2",
          course_id: "crs_bca",
          from_semester: 1,
          to_semester: 2,
          student_ids: ["s_other"]
        })
      }) as any
    );
    expect(res.status).toBe(403);
  });

  it("promotes selected students from Semester 1 to Semester 2 preserving section and shift", async () => {
    const res = await postPromote(
      new Request("http://localhost/api/students/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          college_id: "c1",
          course_id: "crs_bca",
          from_semester: 1,
          to_semester: 2,
          academic_year: "2026-2027",
          student_ids: ["s1", "s2"]
        })
      }) as any
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.count).toBe(2);
    expect(body.updates[0].toClassGroup).toBe("BCA - Semester 2 - A");
    expect(body.updates[1].toClassGroup).toBe("BCA - Shift 2 - Semester 2 - B");

    const stuUpdates = h.state.writes.filter(w => w.sql.includes("UPDATE students SET"));
    expect(stuUpdates).toHaveLength(2);
    const histInserts = h.state.writes.filter(w => w.sql.includes("INSERT INTO student_semester_history"));
    expect(histInserts).toHaveLength(2);
  });

  it("rejects graduating non-final-semester students and marks final-semester students Graduated", async () => {
    const badRes = await postPromote(
      new Request("http://localhost/api/students/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          college_id: "c1",
          course_id: "crs_bca",
          from_semester: 1,
          graduate: true,
          student_ids: ["s1"]
        })
      }) as any
    );
    expect(badRes.status).toBe(400);

    const goodRes = await postPromote(
      new Request("http://localhost/api/students/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          college_id: "c1",
          course_id: "crs_bca",
          from_semester: 6,
          graduate: true,
          student_ids: ["s_final"]
        })
      }) as any
    );
    expect(goodRes.status).toBe(200);
    const body = await goodRes.json();
    expect(body.outcome).toBe("graduated");
    expect(body.updates[0].nextStatus).toBe("Graduated");
  });
});
