import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `skip=` / `only=` slice selection on GET /api/data.
 *
 * The login bundle measured 5.78 MB for a college-scoped mentor, of which 4.53 MB was the
 * two academic-tracker slices — data no first-paint view renders. `skip` keeps them off the
 * login payload and `only` lets a single surface re-read one slice without re-downloading
 * the bundle. These drive the real handler with a recording db stub so the assertion is on
 * the SQL that would actually run and on the keys that reach the client.
 */
const NOOP = /SELECT 1 WHERE 1=0/;

const h = vi.hoisted(() => {
  const state = { role: "mentor", userId: "m1", collegeId: "Clg_a", defs: [] as { sql: string; params: any[] }[] };
  return {
    state,
    makeDb: () => ({
      get: async () => null,
      all: async () => [],
      run: async () => ({ changes: 0 }),
      multiQuery: async (defs: { sql: string; params?: any[] }[]) => {
        state.defs = defs.map((d) => ({ sql: d.sql, params: d.params || [] }));
        return defs.map(() => []);
      }
    })
  };
});

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");
  return { ...actual, getDb: async () => h.makeDb() };
});
vi.mock("@/lib/migrations", () => ({ ensureMigration: async () => {} }));
vi.mock("@/lib/authGuard", async () => {
  const actual = await vi.importActual<typeof import("@/lib/authGuard")>("@/lib/authGuard");
  return {
    ...actual,
    requireAuth: async () => ({
      auth: { user: { id: h.state.userId, reference_id: h.state.userId, role: h.state.role, college_id: h.state.collegeId } }
    })
  };
});

const { GET } = await import("@/app/api/data/route");

const defFor = (re: RegExp) => h.state.defs.find((d) => re.test(d.sql));
const isQueried = (re: RegExp) => {
  const d = defFor(re);
  return Boolean(d) && !NOOP.test(d!.sql);
};

const STUDENT_ACADEMIC_TRACKER = /FROM student_academic_tracker/;
const ACADEMIC_TRACKER = /FROM academic_tracker\b/;
const SLOTS = /FROM slots\b/;

async function loadAs(role: string, query = "") {
  h.state.role = role;
  h.state.defs = [];
  const res = await GET(new Request(`http://localhost/api/data${query}`, { method: "GET" }) as any);
  expect(res.status).toBe(200);
  return res.json();
}

describe("GET /api/data slice selection", () => {
  beforeEach(() => {
    h.state.userId = "m1";
    h.state.collegeId = "Clg_a";
    h.state.defs = [];
  });

  it("reads both tracker slices when no selection is asked for", async () => {
    await loadAs("mentor");
    expect(isQueried(STUDENT_ACADEMIC_TRACKER), "student_academic_tracker not queried").toBe(true);
    expect(isQueried(ACADEMIC_TRACKER), "academic_tracker not queried").toBe(true);
  });

  it("skip= keeps the two multi-megabyte tracker slices off the payload", async () => {
    const body = await loadAs("mentor", "?skip=studentAcademicTracker,academicTracker");
    expect(isQueried(STUDENT_ACADEMIC_TRACKER), "skip= still queried student_academic_tracker").toBe(false);
    expect(isQueried(ACADEMIC_TRACKER), "skip= still queried academic_tracker").toBe(false);
    // The keys must be absent, not empty arrays — an empty array would clear client state.
    expect(body.studentAcademicTracker).toBeUndefined();
    expect(body.academicTracker).toBeUndefined();
    // Everything else still ships.
    expect(Array.isArray(body.mentors)).toBe(true);
    expect(Array.isArray(body.slots)).toBe(true);
    expect(body.success).toBe(true);
  });

  it("only= queries exactly the requested slice and sends nothing else", async () => {
    const body = await loadAs("mentor", "?only=studentAcademicTracker");
    expect(isQueried(STUDENT_ACADEMIC_TRACKER), "only= did not query student_academic_tracker").toBe(true);
    expect(isQueried(ACADEMIC_TRACKER), "only= leaked academic_tracker").toBe(false);
    expect(isQueried(SLOTS), "only= leaked slots").toBe(false);

    expect(Array.isArray(body.studentAcademicTracker)).toBe(true);
    expect(body.mentors).toBeUndefined();
    expect(body.slots).toBeUndefined();
    expect(body.students).toBeUndefined();
    expect(body.success).toBe(true);
  });

  it("only= still narrows by campus without erasing the slice it fetched", async () => {
    // The college post-filter narrows tracker rows against the students slice. When that
    // slice is not read its id set is empty, so the narrowing must not run — otherwise the
    // one slice the caller asked for comes back empty.
    const body = await loadAs("mentor", "?only=academicTracker");
    expect(isQueried(ACADEMIC_TRACKER)).toBe(true);
    expect(Array.isArray(body.academicTracker)).toBe(true);
  });

  it("leaves the light background refresh behaviour unchanged", async () => {
    const body = await loadAs("mentor", "?light=1");
    expect(body.studentAcademicTracker).toBeUndefined();
    expect(body.academicTracker).toBeUndefined();
    expect(Array.isArray(body.mentors)).toBe(true);
  });

  it("the mentor login lean skip drops all five tab-scoped slices", async () => {
    // Mirrors MENTOR_LEAN_SLICES in AppContext: the mentor home tab reads none of these.
    const body = await loadAs("mentor", "?skip=studentAcademicTracker,academicTracker,studentTracker,weeklyTasks,weeklyAcademicTasks");
    for (const key of ["studentAcademicTracker", "academicTracker", "studentTracker", "weeklyTasks", "weeklyAcademicTasks"]) {
      expect(body[key], `${key} still shipped at mentor login`).toBeUndefined();
    }
    // The home tab's own slices must still ship.
    expect(Array.isArray(body.slots)).toBe(true);
    expect(Array.isArray(body.students)).toBe(true);
    expect(Array.isArray(body.mentors)).toBe(true);
  });
});
