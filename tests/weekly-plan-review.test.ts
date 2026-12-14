import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const writes: { sql: string; params: any[] }[] = [];

  const state = {
    user: { id: "sme1", role: "sme", name: "SME Reviewer" } as any,
    plan: null as any,
    clearance: null as any
  };

  const makeDb = () => ({
    get: async (sql: string) => {
      if (sql.includes("mentor_skill_clearances")) return state.clearance;
      if (sql.includes("mentor_weekly_plans")) return state.plan;
      return null;
    },
    all: async () => [],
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

const { PATCH } = await import("@/app/api/weekly-plan/route");

const patch = (body: Record<string, unknown>) =>
  PATCH(
    new Request("http://localhost/api/weekly-plan", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }) as any
  );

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
