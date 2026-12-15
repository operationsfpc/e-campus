import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const state = {
    role: "student",
    referenceId: "st1",
    collegeId: "c1",
    student: null as any,
    course: null as any,
    mentor: null as any,
    signupRequest: null as any,
    linkProfiles: {} as Record<string, any[]>,
    users: [] as any[],
    fees: [] as any[],
    payments: [] as any[],
    writes: [] as { sql: string; params: any[] }[],
    transactions: 0,
  };

  const paramsOf = (args: any[]) => Array.isArray(args[0]) ? args[0] : args;
  const makeDb = (): any => ({
    get: async (sql: string, ...args: any[]) => {
      const params = paramsOf(args);
      if (sql.includes("FROM signup_requests WHERE id = ?")) return state.signupRequest;
      if (sql.includes("FROM students WHERE id = ?")) return state.student;
      if (sql.includes("FROM student_fees WHERE id = ?")) return state.fees[0] || null;
      if (sql.includes("FROM courses WHERE id = ?")) return state.course;
      if (sql.includes("FROM mentors WHERE id = ?")) return state.mentor?.id === params[0] ? state.mentor : null;
      if (sql.includes("FROM mentors WHERE LOWER(email)")) {
        return state.mentor?.email?.toLowerCase() === String(params[0]).toLowerCase() ? state.mentor : null;
      }
      if (sql.includes("FROM users WHERE role = 'mentor' AND reference_id = ?")) {
        return state.users.find(u => u.role === "mentor" && u.reference_id === params[0]) || null;
      }
      return null;
    },
    all: async (sql: string, ...args: any[]) => {
      const params = paramsOf(args);
      if (sql.includes("FROM users WHERE id = ? OR LOWER(email)")) {
        return state.users.filter(u => u.id === params[0] || u.email?.toLowerCase() === String(params[1]).toLowerCase());
      }
      if (sql.includes("FROM users WHERE LOWER(email)")) {
        return state.users.filter(u => u.email?.toLowerCase() === String(params[0]).toLowerCase());
      }
      return [];
    },
    multiQuery: async (queries: { sql: string; params?: any[] }[]) => queries.map((q) => {
      const params = q.params || [];
      if (q.sql.includes("FROM student_fees WHERE id = ?")) return state.fees;
      if (q.sql.includes("FROM fee_payments")) return state.payments;
      if (q.sql.includes("FROM users WHERE LOWER(email)")) {
        return state.users.filter(u => u.email?.toLowerCase() === String(params[0]).toLowerCase());
      }
      if (q.sql.includes("FROM users WHERE reference_id = ?")) {
        return state.users.filter(u => u.reference_id === params[0]);
      }
      for (const table of ["mentors", "students", "campus_managers", "sme_users"]) {
        if (q.sql.includes(`FROM ${table} WHERE id = ?`)) {
          return (state.linkProfiles[table] || []).filter(row => row.id === params[0]);
        }
      }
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

vi.mock("@/lib/db", () => ({
  getDb: async () => h.makeDb(),
  allCapped: async (db: any, sql: string, params: any[]) => db.all(sql, params),
  syncMentorSubjectGroups: async () => {},
}));
vi.mock("@/lib/authGuard", () => ({
  Role: {},
  normalizeRole: (role: string) => String(role || "").toLowerCase(),
  requireAuth: async () => ({
    auth: { user: { role: h.state.role, reference_id: h.state.referenceId, college_id: h.state.collegeId, email: "u@example.com" } },
    errorResponse: null,
  }),
}));
vi.mock("@/lib/api-auth", () => ({ requireRole: async () => {}, apiAuthErrorResponse: () => null }));
vi.mock("@/lib/notifications", () => ({ dispatchSystemNotification: async () => {} }));
vi.mock("@/lib/migrations", () => ({ ensureMigration: async () => {} }));

const { POST: feesPOST } = await import("@/app/api/fees/route");
const { POST: coursesPOST, PUT: coursesPUT } = await import("@/app/api/courses/route");
const { POST: mentorsPOST, PUT: mentorsPUT } = await import("@/app/api/mentors/route");
const { PATCH: signupPATCH } = await import("@/app/api/admin/signup-requests/route");
const { POST: availabilityPOST, DELETE: availabilityDELETE } = await import("@/app/api/sme-availability/route");

const send = (handler: (req: any) => Promise<Response>, method: string, path: string, payload: any) => handler(new Request(`http://localhost${path}`, {
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
}));
const post = (handler: (req: any) => Promise<Response>, path: string, payload: any) => send(handler, "POST", path, payload);
const put = (handler: (req: any) => Promise<Response>, path: string, payload: any) => send(handler, "PUT", path, payload);
const patch = (handler: (req: any) => Promise<Response>, path: string, payload: any) => send(handler, "PATCH", path, payload);

beforeEach(() => {
  Object.assign(h.state, {
    role: "student",
    referenceId: "st1",
    collegeId: "c1",
    student: { id: "st1", college_id: "c1" },
    course: { id: "course1", name: "BCA", college_id: "c1", years: 3 },
    mentor: { id: "m1", name: "Old Mentor", email: "old@example.com", college_id: "c1" },
    signupRequest: {
      id: "req1",
      name: "New User",
      email: "new@example.com",
      requested_role: "student",
      status: "pending",
      password_hash: "hash",
    },
    linkProfiles: { students: [{ id: "st1" }], mentors: [{ id: "m1" }], campus_managers: [], sme_users: [] },
    users: [],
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

describe("course and mentor campus authorization", () => {
  beforeEach(() => {
    h.state.role = "cm";
    h.state.referenceId = "cm1";
    h.state.collegeId = "c1";
  });

  it("does not authorize a course update using only the destination campus", async () => {
    h.state.course.college_id = "c2";

    const res = await put(coursesPUT, "/api/courses", {
      id: "course1",
      name: "BCA",
      college_id: "c1",
    });

    expect(res.status).toBe(403);
    expect(h.state.transactions).toBe(0);
  });

  it("rejects malformed mentor IDs before writing", async () => {
    const res = await post(mentorsPOST, "/api/mentors", {
      id: "bad id",
      name: "Mentor",
      email: "mentor@example.com",
      avatar: "ME",
      college_id: "c1",
    });

    expect(res.status).toBe(400);
    expect(h.state.transactions).toBe(0);
  });

  it("does not let a CM create a mentor in another campus", async () => {
    const res = await post(mentorsPOST, "/api/mentors", {
      id: "m2",
      name: "Mentor",
      email: "mentor@example.com",
      avatar: "ME",
      college_id: "c2",
    });

    expect(res.status).toBe(403);
    expect(h.state.transactions).toBe(0);
  });

  it("does not let a CM update another campus's mentor by changing the destination", async () => {
    h.state.mentor.college_id = "c2";

    const res = await put(mentorsPUT, "/api/mentors", {
      id: "m1",
      name: "Mentor",
      email: "mentor@example.com",
      avatar: "ME",
      college_id: "c1",
    });

    expect(res.status).toBe(403);
    expect(h.state.transactions).toBe(0);
  });
});

describe("mentor credential ownership", () => {
  beforeEach(() => {
    h.state.role = "cm";
    h.state.referenceId = "cm1";
    h.state.collegeId = "c1";
  });

  it("updates a signup-generated credential by its actual users.id", async () => {
    h.state.users = [{ id: "u_signup", email: "new@example.com", role: "mentor", reference_id: "m1", password_hash: "hash" }];

    const res = await put(mentorsPUT, "/api/mentors", {
      id: "m1",
      name: "Updated Mentor",
      email: "new@example.com",
      avatar: "UM",
      college_id: "c1",
      mentor_group: "Computer Science",
    });
    const credentialUpdate = h.state.writes.find(w => w.sql.startsWith("UPDATE users SET email"));

    expect(res.status).toBe(200);
    expect(credentialUpdate?.params[0][2]).toBe("u_signup");
    expect(h.state.writes.some(w => w.sql.includes("DELETE FROM users"))).toBe(false);
    expect(h.state.writes.some(w => w.sql.includes("INSERT INTO users"))).toBe(false);
  });

  it("rejects an email owned by another account instead of deleting it", async () => {
    h.state.users = [
      { id: "u_signup", email: "old@example.com", role: "mentor", reference_id: "m1", password_hash: "hash" },
      { id: "u_student", email: "new@example.com", role: "student", reference_id: "st9" },
    ];

    const res = await put(mentorsPUT, "/api/mentors", {
      id: "m1",
      name: "Updated Mentor",
      email: "new@example.com",
      avatar: "UM",
      college_id: "c1",
    });

    expect(res.status).toBe(409);
    expect(h.state.transactions).toBe(0);
    expect(h.state.writes.some(w => w.sql.includes("DELETE FROM users"))).toBe(false);
  });

  it("rejects mentor creation when the email belongs to a non-mentor account", async () => {
    h.state.mentor = null;
    h.state.users = [{ id: "u_student", email: "mentor@example.com", role: "student", reference_id: "st1" }];

    const res = await post(mentorsPOST, "/api/mentors", {
      id: "m1",
      name: "Mentor",
      email: "mentor@example.com",
      avatar: "ME",
      college_id: "c1",
    });

    expect(res.status).toBe(409);
    expect(h.state.transactions).toBe(0);
  });
});

describe("signup approval integrity", () => {
  beforeEach(() => {
    h.state.role = "admin";
    h.state.referenceId = "admin1";
  });

  it("rejects a pending role instead of creating a profile-less credential", async () => {
    h.state.signupRequest.requested_role = "pending";

    const res = await patch(signupPATCH, "/api/admin/signup-requests", {
      id: "req1",
      action: "approve",
      role: "pending",
    });

    expect(res.status).toBe(400);
    expect(h.state.transactions).toBe(0);
  });

  it("rejects link_existing when the selected role profile does not exist", async () => {
    h.state.linkProfiles.students = [];

    const res = await patch(signupPATCH, "/api/admin/signup-requests", {
      id: "req1",
      action: "approve",
      role: "student",
      mappingType: "link_existing",
      selectedReferenceId: "missing",
    });

    expect(res.status).toBe(400);
    expect(h.state.transactions).toBe(0);
  });

  it("rejects link_existing when the profile already has a credential", async () => {
    h.state.users = [{ id: "u_existing", email: "other@example.com", role: "student", reference_id: "st1" }];

    const res = await patch(signupPATCH, "/api/admin/signup-requests", {
      id: "req1",
      action: "approve",
      role: "student",
      mappingType: "link_existing",
      selectedReferenceId: "st1",
    });

    expect(res.status).toBe(409);
    expect(h.state.transactions).toBe(0);
  });

  it("persists the semester selected in the canonical class group", async () => {
    const res = await patch(signupPATCH, "/api/admin/signup-requests", {
      id: "req1",
      action: "approve",
      role: "student",
      mappingType: "create_new",
      collegeId: "c1",
      group: "BCA",
      classGroup: "BCA - Semester 5 - A",
    });
    const studentInsert = h.state.writes.find(w => w.sql.includes("INSERT INTO students"));

    expect(res.status).toBe(200);
    expect(studentInsert?.params[0][8]).toBe("Semester 5");
  });

  it("writes the mentor group consistently to all three group columns", async () => {
    const res = await patch(signupPATCH, "/api/admin/signup-requests", {
      id: "req1",
      action: "approve",
      role: "mentor",
      mappingType: "create_new",
      collegeId: "c1",
      group: "Computer Science",
    });
    const mentorInsert = h.state.writes.find(w => w.sql.includes("INSERT INTO mentors"));

    expect(res.status).toBe(200);
    expect(mentorInsert?.sql).toContain("mentor_group");
    expect(mentorInsert?.params[0][3]).toBe("Computer Science");
    expect(mentorInsert?.params[0][8]).toBe("Computer Science");
    expect(mentorInsert?.params[0][9]).toBe("Computer Science");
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
