import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const writes: { sql: string; params: any[] }[] = [];

  const state = {
    user: { id: "sme1", role: "sme", name: "SME Reviewer" } as any,
    plan: null as any,
    clearance: null as any,
    conflictRows: [] as any[],
    byIdRows: [] as any[],
    naturalRows: [] as any[],
    savedPlan: null as any
  };

  const makeDb = () => ({
    get: async (sql: string) => {
      if (sql.includes("mentor_skill_clearances")) return state.clearance;
      if (sql.includes("SELECT * FROM mentor_weekly_plans") && state.savedPlan) return state.savedPlan;
      if (sql.includes("mentor_weekly_plans")) return state.plan;
      return null;
    },
    all: async () => [],
    multiQuery: async (slices: any[]) =>
      slices.map((slice: any) => {
        const sql = slice?.sql || "";
        if (sql.includes("week_number !=")) return state.conflictRows;
        if (sql.includes("SELECT id, status FROM mentor_weekly_plans WHERE id")) return state.byIdRows;
        if (sql.includes("SELECT id, status, subject, class_group")) return state.naturalRows;
        return [];
      }),
    run: async (sql: string, ...params: any[]) => {
      // Mirror db.ts normalizeParams: a single array argument is flattened.
      const flat = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
      writes.push({ sql, params: flat });
      return { changes: 1 };
    },
    exec: async () => {}
  });

  return { writes, state, makeDb };
});

vi.mock("@/lib/db", () => ({ getDb: async () => h.makeDb() }));
vi.mock("@/lib/migrations", () => ({ ensureMigration: async () => {} }));
vi.mock("@/lib/notifications", () => ({ dispatchSystemNotification: async () => {} }));
vi.mock("@/lib/authGuard", () => ({
  requireAuth: async () => ({ auth: { user: h.state.user }, errorResponse: null }),
  requireRole: async () => ({})
}));

const { PATCH, POST } = await import("@/app/api/weekly-plan/route");

const patch = (body: Record<string, unknown>) =>
  PATCH(
    new Request("http://localhost/api/weekly-plan", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }) as any
  );

const post = (body: Record<string, unknown>) =>
  POST(
    new Request("http://localhost/api/weekly-plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }) as any
  );

const postBody = (over: Record<string, unknown> = {}) => ({
  collegeId: "c1",
  mentorId: "m1",
  mentorName: "Mentor One",
  subject: "Communication Skills",
  classGroup: "BCA Sem 2 Sec A",
  weekNumber: 4,
  startDate: "2026-03-09",
  endDate: "2026-03-13",
  sessionPlan: [{ topic: "Interview skills" }],
  status: "Submitted",
  ...over
});

const basePlan = (over: Record<string, unknown> = {}) => ({
  id: "wp1",
  college_id: "c1",
  mentor_id: "m1",
  mentor_name: "Mentor One",
  subject: "Communication Skills",
  week_number: 4,
  status: "Submitted",
  sme_remarks: "",
  cam_feedback: "CM note stays",
  updated_at: "2026-03-10T00:00:00.000Z",
  ...over
});

beforeEach(() => {
  h.writes.length = 0;
  h.state.user = { id: "sme1", role: "sme", name: "SME Reviewer" };
  h.state.plan = basePlan();
  h.state.clearance = null;
  h.state.conflictRows = [];
  h.state.byIdRows = [];
  h.state.naturalRows = [];
  h.state.savedPlan = null;
});

describe("PATCH /api/weekly-plan (SME review decision)", () => {
  it("rejects mentors with 403", async () => {
    h.state.user = { id: "m1", role: "mentor", name: "Mentor One" };

    const res = await patch({ id: "wp1", status: "Verified", smeRemarks: "ok" });
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.success).toBe(false);
    expect(h.writes).toHaveLength(0);
  });

  it("only accepts Verified / Needs Revision decisions", async () => {
    const res = await patch({ id: "wp1", status: "Draft", smeRemarks: "x" });
    expect(res.status).toBe(400);
    expect(h.writes).toHaveLength(0);
  });

  it("404s when the plan does not exist", async () => {
    h.state.plan = null;
    const res = await patch({ id: "missing", status: "Verified", smeRemarks: "ok" });
    expect(res.status).toBe(404);
  });

  it("returns 409 STALE_PLAN when another reviewer already moved the plan", async () => {
    const res = await patch({
      id: "wp1",
      status: "Verified",
      smeRemarks: "Looks good",
      expectedStatus: "Needs Revision",
      expectedUpdatedAt: "2026-03-10T00:00:00.000Z"
    });
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.code).toBe("STALE_PLAN");
    expect(body.plan.status).toBe("Submitted");
    expect(h.writes).toHaveLength(0);
  });

  it("returns 409 STALE_PLAN when updated_at drifted", async () => {
    const res = await patch({
      id: "wp1",
      status: "Needs Revision",
      smeRemarks: "Fix week 4",
      expectedStatus: "Submitted",
      expectedUpdatedAt: "2026-03-01T00:00:00.000Z"
    });
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.code).toBe("STALE_PLAN");
    expect(h.writes).toHaveLength(0);
  });

  it("requires remarks for a revision request", async () => {
    const res = await patch({ id: "wp1", status: "Needs Revision", smeRemarks: "  " });
    expect(res.status).toBe(400);
    expect(h.writes).toHaveLength(0);
  });

  it("writes only sme_remarks for an SME decision, leaving cam_feedback untouched", async () => {
    const res = await patch({
      id: "wp1",
      status: "Needs Revision",
      smeRemarks: "Please split the lab sessions across two days",
      expectedStatus: "Submitted",
      expectedUpdatedAt: "2026-03-10T00:00:00.000Z"
    });
    expect(res.status).toBe(200);

    const update = h.writes.find(w => w.sql.startsWith("UPDATE mentor_weekly_plans"));
    expect(update).toBeTruthy();
    expect(update!.sql).toContain("sme_remarks = ?");
    expect(update!.sql).not.toContain("cam_feedback = ?");
    expect(update!.params).toContain("Please split the lab sessions across two days");
  });

  it("records the decision in weekly_plan_reviews history", async () => {
    await patch({
      id: "wp1",
      status: "Verified",
      smeRemarks: "Verified after review",
      expectedStatus: "Submitted",
      expectedUpdatedAt: "2026-03-10T00:00:00.000Z"
    });

    const history = h.writes.find(w => w.sql.includes("INSERT INTO weekly_plan_reviews"));
    expect(history).toBeTruthy();
    expect(history!.params).toContain("wp1");
    expect(history!.params).toContain("Verified");
    expect(history!.params).toContain("sme");
  });

  it("writes the skill verdict through the same request for skill subjects", async () => {
    h.state.plan = basePlan({ subject: "Communication Skills" });

    const res = await patch({
      id: "wp1",
      status: "Verified",
      smeRemarks: "Skill outcomes cleared",
      skillVerdict: "cleared",
      expectedStatus: "Submitted",
      expectedUpdatedAt: "2026-03-10T00:00:00.000Z"
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    const upsert = h.writes.find(w => w.sql.includes("mentor_skill_clearances"));
    expect(upsert).toBeTruthy();
    expect(upsert!.sql).toContain("INSERT INTO mentor_skill_clearances");
    expect(upsert!.params).toContain("cleared");
  });

  it("rejects a Not Cleared skill verdict paired with Verify", async () => {
    const res = await patch({
      id: "wp1",
      status: "Verified",
      smeRemarks: "hmm",
      skillVerdict: "not_cleared"
    });
    expect(res.status).toBe(400);
    expect(h.writes.some(w => w.sql.includes("mentor_skill_clearances"))).toBe(false);
  });

  it("rejects skill verdicts for non-skill subjects", async () => {
    h.state.plan = basePlan({ subject: "Data Structures" });

    const res = await patch({
      id: "wp1",
      status: "Verified",
      smeRemarks: "ok",
      skillVerdict: "cleared"
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/weekly-plan (creation requests)", () => {
  it("inserts with a deterministic natural-key id when no plan exists yet (race-safe)", async () => {
    h.state.savedPlan = basePlan({ id: "WP_client_1" });

    const res = await post(postBody({ id: "WP_client_1" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.created).toBe(true);
    const insert = h.writes.find(w => w.sql.startsWith("INSERT INTO mentor_weekly_plans"));
    expect(insert).toBeTruthy();
    // Simultaneous saves collide on this id instead of creating two rows.
    expect(String(insert!.params[0])).toMatch(/^WP_[0-9a-f]{16}$/);
    expect(insert!.sql).toContain("ON CONFLICT (id) DO NOTHING");
    expect(h.writes.some(w => w.sql.startsWith("UPDATE mentor_weekly_plans"))).toBe(false);
  });

  it("mints a WP id server-side when a creation request carries none", async () => {
    h.state.savedPlan = basePlan({ id: "WP_generated" });

    const res = await post(postBody());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.created).toBe(true);
    const insert = h.writes.find(w => w.sql.startsWith("INSERT INTO mentor_weekly_plans"));
    expect(insert).toBeTruthy();
    expect(String(insert!.params[0])).toMatch(/^WP_/);
  });

  it("updates the by-id plan instead of inserting a second row", async () => {
    h.state.byIdRows = [{ id: "wp1", status: "Draft" }];
    h.state.savedPlan = basePlan({ id: "wp1" });

    const res = await post(postBody({ id: "wp1", status: "Draft" }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.created).toBe(false);
    const update = h.writes.find(w => w.sql.startsWith("UPDATE mentor_weekly_plans"));
    expect(update).toBeTruthy();
    expect(update!.params[update!.params.length - 1]).toBe("wp1");
    expect(h.writes.some(w => w.sql.startsWith("INSERT INTO mentor_weekly_plans"))).toBe(false);
  });

  it("adopts the existing week/class/subject plan when the id is new (spacing variants included)", async () => {
    h.state.naturalRows = [
      {
        id: "existing-1",
        status: "Draft",
        subject: "Tamil Ilakkiya Varalaru II",
        class_group: "B.Com. Sem 2"
      }
    ];
    h.state.savedPlan = basePlan({ id: "existing-1", subject: "TamilIlakkiyaVaralaru II", class_group: "B.Com. Sem 2" });

    const res = await post(
      postBody({
        id: "WP_someone_else",
        subject: "TamilIlakkiyaVaralaru II",
        classGroup: "B.Com. Sem 2",
        status: "Draft"
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.created).toBe(false);
    const update = h.writes.find(w => w.sql.startsWith("UPDATE mentor_weekly_plans"));
    expect(update).toBeTruthy();
    expect(update!.params[update!.params.length - 1]).toBe("existing-1");
    expect(h.writes.some(w => w.sql.startsWith("INSERT INTO mentor_weekly_plans"))).toBe(false);
  });

  it("locks verified plans against natural-key adoption under a new id", async () => {
    h.state.naturalRows = [
      {
        id: "verified-1",
        status: "Verified",
        subject: "Communication Skills",
        class_group: "BCA Sem 2 Sec A"
      }
    ];

    const res = await post(postBody({ id: "WP_new_attempt", status: "Draft" }));
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.code).toBe("PLAN_LOCKED");
    expect(h.writes).toHaveLength(0);
  });
});
