import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const state = {
    role: "student",
    referenceId: "st1",
    student: null as any,
    fees: [] as any[],
    payments: [] as any[],
    writes: [] as { sql: string; params: any[] }[],
    transactions: 0,
  };

  const makeDb = (): any => ({
    get: async (sql: string) => {
      if (sql.includes("FROM students WHERE id = ?")) return state.student;
      if (sql.includes("FROM student_fees WHERE id = ?")) return state.fees[0] || null;
      return null;
    },
    all: async () => [],
    multiQuery: async (queries: { sql: string }[]) => queries.map((q) => {
      if (q.sql.includes("FROM student_fees WHERE id = ?")) return state.fees;
      if (q.sql.includes("FROM fee_payments")) return state.payments;
      return [];
    }),
    run: async (sql: string, ...params: any[]) => {
      state.writes.push({ sql, params });
      return { changes: 1 };
    },
    transaction: async (callback: (tx: any) => Promise<any>) => {
      state.transactions += 1;
      return callback(makeDb());
    },
  });

  return { state, makeDb };
});

vi.mock("@/lib/db", () => ({ getDb: async () => h.makeDb() }));
vi.mock("@/lib/authGuard", () => ({
  Role: {},
  requireAuth: async () => ({
    auth: { user: { role: h.state.role, reference_id: h.state.referenceId, email: "u@example.com" } },
    errorResponse: null,
  }),
}));
vi.mock("@/lib/migrations", () => ({ ensureMigration: async () => {} }));

const { POST: feesPOST } = await import("@/app/api/fees/route");
const { POST: coursesPOST } = await import("@/app/api/courses/route");
const { POST: availabilityPOST, DELETE: availabilityDELETE } = await import("@/app/api/sme-availability/route");

const post = (handler: (req: any) => Promise<Response>, path: string, payload: any) => handler(new Request(`http://localhost${path}`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
}));

beforeEach(() => {
  Object.assign(h.state, {
    role: "student",
    referenceId: "st1",
    student: { id: "st1", college_id: "c1" },
    fees: [{
      id: "f1",
      student_id: "st1",
      college_id: "c1",
      term_name: "Semester 1",
      amount: 5000,
      paid_amount: 2000,
      status: "partial",
      due_date: "",
      pay_link: "",
      payment_proof: "",
    }],
    payments: [],
    writes: [],
    transactions: 0,
  });
});

describe("course batch-year validation", () => {
  it("rejects an inverted batch-year pair before any course write", async () => {
    h.state.role = "cm";
    h.state.referenceId = "cm1";

    const res = await post(coursesPOST, "/api/courses", {
      name: "B.Sc Computer Science",
      college_id: "c1",
      start_year: "2028",
      end_year: "2026",
    });

    expect(res.status).toBe(400);
    expect(h.state.writes).toHaveLength(0);
  });
});

describe("fee write validation", () => {
  beforeEach(() => {
    h.state.role = "fee_manager";
    h.state.referenceId = "fm1";
  });

  it("rejects a non-positive target amount when creating a fee", async () => {
    const res = await post(feesPOST, "/api/fees", {
      isCreateFee: true,
      studentId: "st1",
      termName: "Semester 2",
      amount: -1,
      paidAmount: 0,
    });

    expect(res.status).toBe(400);
    expect(h.state.writes).toHaveLength(0);
  });

  it("rejects a direct update whose paid amount exceeds the target", async () => {
    const res = await post(feesPOST, "/api/fees", {
      isDirectUpdate: true,
      feeId: "f1",
      amount: 5000,
      paidAmount: 6000,
    });

    expect(res.status).toBe(400);
    expect(h.state.transactions).toBe(0);
  });

  it("rejects an over-balance student payment instead of clipping only the fee total", async () => {
    h.state.role = "student";
    h.state.referenceId = "st1";

    const res = await post(feesPOST, "/api/fees", { feeId: "f1", amount: 3001 });

    expect(res.status).toBe(400);
    expect(h.state.transactions).toBe(0);
  });

  it("accepts an exact outstanding-balance payment and marks the fee paid", async () => {
    h.state.role = "student";
    h.state.referenceId = "st1";

    const res = await post(feesPOST, "/api/fees", { feeId: "f1", amount: 3000 });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.newPaid).toBe(5000);
    expect(body.newStatus).toBe("paid");
    expect(h.state.transactions).toBe(1);
    expect(h.state.writes.some(w => w.sql.includes("INSERT INTO fee_payments"))).toBe(true);
  });
});

describe("SME availability validation and ownership", () => {
  beforeEach(() => {
    h.state.role = "sme";
    h.state.referenceId = "sme1";
  });

  it("rejects an inverted working window before deleting existing availability", async () => {
    const res = await post(availabilityPOST, "/api/sme-availability", {
      smeId: "sme1",
      day: "Monday",
      windows: [{ startTime: "05:00 PM", endTime: "09:00 AM", slotType: "demo" }],
    });

    expect(res.status).toBe(400);
    expect(h.state.transactions).toBe(0);
  });

  it("rejects malformed clock values", async () => {
    const res = await post(availabilityPOST, "/api/sme-availability", {
      smeId: "sme1",
      day: "Monday",
      windows: [{ startTime: "25:00", endTime: "05:00 PM", slotType: "demo" }],
    });

    expect(res.status).toBe(400);
    expect(h.state.transactions).toBe(0);
  });

  it("does not allow one SME to replace another SME's availability", async () => {
    const res = await post(availabilityPOST, "/api/sme-availability", {
      smeId: "sme2",
      day: "Monday",
      windows: [],
    });

    expect(res.status).toBe(403);
    expect(h.state.transactions).toBe(0);
  });

  it("accepts a valid owned window and saves it transactionally", async () => {
    const res = await post(availabilityPOST, "/api/sme-availability", {
      smeId: "sme1",
      day: "Monday",
      windows: [{ startTime: "09:00 AM", endTime: "05:00 PM", slotType: "demo" }],
    });

    expect(res.status).toBe(200);
    expect(h.state.transactions).toBe(1);
    expect(h.state.writes.some(w => w.sql.includes("INSERT INTO sme_availability"))).toBe(true);
  });

  it("scopes id-based deletes to the signed-in SME", async () => {
    const res = await availabilityDELETE(new Request("http://localhost/api/sme-availability?id=avail_other") as any);

    expect(res.status).toBe(200);
    expect(h.state.writes[0].sql).toContain("WHERE id = ? AND sme_id = ?");
    expect(h.state.writes[0].params[0]).toEqual(["avail_other", "sme1"]);
  });
});
