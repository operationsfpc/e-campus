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
    balanceUpdateChanges: 1,
    writeChanges: 1,
    colleges: [] as any[],
    bulkMentors: [] as any[],
    bulkUsers: [] as any[],
    demoSession: null as any,
    demoClashRows: [] as any[],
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
      if (sql.includes("FROM demo_sessions WHERE id = ?")) {
        return state.demoSession?.id === params[0] ? state.demoSession : null;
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
      if (sql.includes("FROM students WHERE id IN")) {
        return (state.linkProfiles.students || []).filter(row => params.includes(row.id));
      }
      if (sql.includes("FROM colleges")) return state.colleges;
      return [];
    },
    multiQuery: async (queries: { sql: string; params?: any[] }[]) => queries.map((q) => {
      const params = q.params || [];
      if (q.sql.includes("FROM student_fees WHERE id = ?")) return state.fees;
      if (q.sql.includes("FROM fee_payments")) return state.payments;
      if (q.sql.includes("FROM mentors WHERE") && q.sql.includes("college_id")) {
        return state.bulkMentors.filter(row =>
          params.includes(row.id) || params.includes(String(row.email || "").toLowerCase()));
      }
      if (q.sql.includes("FROM users WHERE") && q.sql.includes("reference_id IN")) {
        return state.bulkUsers.filter(row =>
          params.includes(row.id) || params.includes(row.reference_id) ||
          params.includes(String(row.email || "").toLowerCase()));
      }
      if (q.sql.includes("FROM demo_sessions WHERE mentorId = ? AND dateStr") ||
          q.sql.includes("FROM demo_sessions WHERE smeId = ? AND dateStr")) {
        return state.demoClashRows;
      }
      if (q.sql.includes("FROM sme_availability")) {
        return [{ slot_type: "demo", start_time: "09:00 AM", end_time: "05:00 PM" }];
      }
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
      if (sql.includes("SET paid_amount = paid_amount + ?")) {
        if (state.balanceUpdateChanges > 0 && state.fees[0]) {
          const values = paramsOf(params);
          state.fees[0].paid_amount = Number(state.fees[0].paid_amount) + Number(values[0]);
          state.fees[0].status = state.fees[0].paid_amount >= Number(state.fees[0].amount) ? "paid" : "partial";
        }
        return { changes: state.balanceUpdateChanges };
      }
      return { changes: state.writeChanges };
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
  chunkList: <T,>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size)),
  inPlaceholders: (items: any[]) => items.map(() => "?").join(","),
}));
vi.mock("@/lib/authGuard", () => ({
  Role: {},
  normalizeRole: (role: string) => String(role || "").toLowerCase(),
  requireAuth: async () => ({
    auth: { user: { role: h.state.role, reference_id: h.state.referenceId, college_id: h.state.collegeId, email: "u@example.com" } },
    errorResponse: null,
  }),
}));
vi.mock("@/lib/api-auth", () => ({
  requireRole: async () => ({ role: h.state.role }),
  requireSession: async () => ({ role: h.state.role }),
  normalizeRole: (role: string) => String(role || "").toLowerCase(),
  apiAuthErrorResponse: () => null,
}));
vi.mock("@/lib/notifications", () => ({ dispatchSystemNotification: async () => {} }));
vi.mock("@/lib/migrations", () => ({ ensureMigration: async () => {} }));

const { POST: feesPOST } = await import("@/app/api/fees/route");
const { POST: coursesPOST, PUT: coursesPUT } = await import("@/app/api/courses/route");
const { POST: mentorsPOST, PUT: mentorsPUT } = await import("@/app/api/mentors/route");
const { POST: mentorsBulkPOST } = await import("@/app/api/mentors/bulk/route");
const { PATCH: signupPATCH } = await import("@/app/api/admin/signup-requests/route");
const { POST: calendarPOST } = await import("@/app/api/academic-calendar/route");
const { POST: achievementsPOST } = await import("@/app/api/achievements/route");
const { POST: examsPOST } = await import("@/app/api/exams/route");
const { POST: demoPOST, DELETE: demoDELETE } = await import("@/app/api/demo-sessions/route");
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
    balanceUpdateChanges: 1,
    writeChanges: 1,
    colleges: [{ id: "c1", name: "Campus One" }, { id: "c2", name: "Campus Two" }],
    bulkMentors: [],
    bulkUsers: [],
    demoSession: null,
    demoClashRows: [],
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

    const res = await post(feesPOST, "/api/fees", { feeId: "f1", amount: 3000, idempotencyKey: "pay_exact_balance" });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.newPaid).toBe(5000);
    expect(body.newStatus).toBe("paid");
    expect(h.state.transactions).toBe(1);
    expect(h.state.writes.some(w => w.sql.includes("INSERT INTO fee_payments"))).toBe(true);
  });

  it("requires a unique key so equal same-day installments are not misclassified as retries", async () => {
    h.state.role = "student";
    h.state.referenceId = "st1";

    const res = await post(feesPOST, "/api/fees", { feeId: "f1", amount: 1000 });

    expect(res.status).toBe(400);
    expect(h.state.transactions).toBe(0);
  });

  it("derives fee status from amounts instead of trusting a contradictory caller status", async () => {
    const res = await post(feesPOST, "/api/fees", {
      isCreateFee: true,
      studentId: "st1",
      termName: "Semester 2",
      amount: 1000,
      paidAmount: 1000,
      status: "unpaid",
    });
    const feeInsert = h.state.writes.find(w => w.sql.includes("INSERT INTO student_fees"));

    expect(res.status).toBe(200);
    expect(feeInsert?.params[0][7]).toBe("paid");
  });

  it("rolls back with 409 when the atomic balance predicate loses a concurrent update", async () => {
    h.state.role = "student";
    h.state.referenceId = "st1";
    h.state.balanceUpdateChanges = 0;

    const res = await post(feesPOST, "/api/fees", { feeId: "f1", amount: 1000, idempotencyKey: "pay_race" });

    expect(res.status).toBe(409);
    expect(h.state.transactions).toBe(1);
  });
});

describe("calendar and achievement validation", () => {
  beforeEach(() => {
    h.state.role = "cm";
    h.state.referenceId = "cm1";
  });

  it("rejects a reversed event range", async () => {
    const res = await post(calendarPOST, "/api/academic-calendar", {
      type: "event",
      data: { name: "Campus Fest", date: "2026-12-20", end_date: "2026-12-19", category: "Cultural Fest" },
    });

    expect(res.status).toBe(400);
    expect(h.state.writes).toHaveLength(0);
  });

  it("prevalidates an entire event batch before its first write", async () => {
    const res = await post(calendarPOST, "/api/academic-calendar", {
      type: "batch_events",
      data: [
        { name: "Valid Event", date: "2026-12-20", category: "Workshop" },
        { name: "   ", date: "2026-12-21", category: "Workshop" },
      ],
    });

    expect(res.status).toBe(400);
    expect(h.state.writes).toHaveLength(0);
  });

  it("requires at least one existing student for an achievement", async () => {
    const res = await post(achievementsPOST, "/api/achievements", {
      collegeId: "c1",
      title: "Hackathon Winner",
      category: "Hackathon",
      dateStr: "2026-12-15",
      studentIds: [],
    });

    expect(res.status).toBe(400);
    expect(h.state.writes).toHaveLength(0);
  });

  it("derives achievement student names from campus-owned database rows", async () => {
    h.state.linkProfiles.students = [{ id: "st1", name: "Actual Student", college_id: "c1" }];

    const res = await post(achievementsPOST, "/api/achievements", {
      collegeId: "c1",
      title: "Hackathon Winner",
      category: "Hackathon",
      dateStr: "2026-12-15",
      studentIds: ["st1"],
      studentNames: ["Forged Name"],
    });
    const achievementInsert = h.state.writes.find(w => w.sql.includes("INSERT INTO student_achievements"));

    expect(res.status).toBe(200);
    expect(achievementInsert?.params[0][13]).toBe(JSON.stringify(["Actual Student"]));
  });

  it("rejects achievement students from another campus", async () => {
    h.state.linkProfiles.students = [{ id: "st1", name: "Other Campus", college_id: "c2" }];

    const res = await post(achievementsPOST, "/api/achievements", {
      collegeId: "c1",
      title: "Hackathon Winner",
      category: "Hackathon",
      dateStr: "2026-12-15",
      studentIds: ["st1"],
    });

    expect(res.status).toBe(400);
    expect(h.state.writes).toHaveLength(0);
  });
});

describe("exam and demo-session write integrity", () => {
  beforeEach(() => {
    h.state.role = "admin";
    h.state.referenceId = "admin1";
  });

  it("rejects an exam whose end time is not after its start", async () => {
    const res = await post(examsPOST, "/api/exams", {
      exam_type: "CIA 1",
      subject_name: "Mathematics",
      exam_date: "2026-12-20",
      start_time: "01:00 PM",
      end_time: "10:00 AM",
    });

    expect(res.status).toBe(400);
    expect(h.state.transactions).toBe(0);
  });

  it("rejects a whitespace exam title", async () => {
    const res = await post(examsPOST, "/api/exams", {
      exam_type: "   ",
      subject_name: "Mathematics",
      exam_date: "2026-12-20",
      start_time: "10:00 AM",
      end_time: "01:00 PM",
    });

    expect(res.status).toBe(400);
    expect(h.state.transactions).toBe(0);
  });

  it("returns the real deterministic session ID after booking", async () => {
    const res = await post(demoPOST, "/api/demo-sessions", {
      action: "book",
      mentorId: "m1",
      mentorName: "Mentor",
      smeId: "sme1",
      smeName: "SME",
      dateStr: "2026-12-15",
      timeSlot: "10:00 AM - 11:00 AM",
      subject: "Computer Science",
      stream: "BCA - Semester 2 - A",
      week: 1,
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.sessionId).toMatch(/^ds_/);
    expect(body.session.id).toBe(body.sessionId);
  });

  it("does not erase mentor group or cohort during a full session edit", async () => {
    const res = await post(demoPOST, "/api/demo-sessions", {
      action: "update",
      sessionId: "ds_1",
      dateStr: "2026-12-15",
      timeSlot: "10:00 AM - 11:00 AM",
      smeId: "sme1",
      smeName: "SME",
      mentorId: "m1",
      mentorName: "Mentor",
      subject: "",
      stream: "BCA - Semester 2 - A",
    });

    expect(res.status).toBe(400);
    expect(h.state.writes).toHaveLength(0);
  });

  it("returns 404 when update or delete affects no session", async () => {
    h.state.writeChanges = 0;
    const updateRes = await post(demoPOST, "/api/demo-sessions", {
      action: "update",
      sessionId: "ds_missing",
      dateStr: "2026-12-15",
      timeSlot: "10:00 AM - 11:00 AM",
      smeId: "sme1",
      smeName: "SME",
      mentorId: "m1",
      mentorName: "Mentor",
      subject: "Computer Science",
      stream: "BCA - Semester 2 - A",
    });
    const deleteRes = await demoDELETE(new Request("http://localhost/api/demo-sessions?id=ds_missing") as any);

    expect(updateRes.status).toBe(404);
    expect(deleteRes.status).toBe(404);
  });

  it("persists the exam subject-type picker value instead of dropping it", async () => {
    const res = await post(examsPOST, "/api/exams", [
      {
        exam_type: "CIA 1", subject_name: "Mathematics", subject_type: "SKILL",
        exam_date: "2026-12-20", start_time: "10:00 AM", end_time: "01:00 PM",
      },
      {
        exam_type: "CIA 1", subject_name: "Physics Lab", subject_type: "Practical",
        exam_date: "2026-12-20", start_time: "02:00 PM", end_time: "05:00 PM",
      },
    ]);
    const body = await res.json();
    const examInsert = h.state.writes.find(w => w.sql.includes("INSERT INTO exam_schedules"));
    const flat = examInsert?.params[0] || [];

    expect(res.status).toBe(200);
    expect(flat[17]).toBe("SKILL");
    expect(flat[35]).toBe("LAB");
    expect(body.inserted[0].subject_type).toBe("SKILL");
    expect(body.inserted[1].subject_type).toBe("LAB");
  });

  it("blocks moving a demo into a clashing slot via update", async () => {
    h.state.demoSession = {
      id: "ds_1", mentorId: "m1", smeId: "sme1", dateStr: "2026-12-15", timeSlot: "10:00 AM - 11:00 AM",
    };
    h.state.demoClashRows = [{ id: "ds_other" }];

    const res = await post(demoPOST, "/api/demo-sessions", {
      action: "update",
      sessionId: "ds_1",
      dateStr: "2026-12-16",
      timeSlot: "10:00 AM - 11:00 AM",
      smeId: "sme1",
      smeName: "SME",
    });

    expect(res.status).toBe(400);
    expect(h.state.writes).toHaveLength(0);
  });

  it("still allows metadata-only demo edits on the same schedule tuple", async () => {
    h.state.demoSession = {
      id: "ds_1", mentorId: "m1", smeId: "sme1", dateStr: "2026-12-15", timeSlot: "10:00 AM - 11:00 AM",
    };
    h.state.demoClashRows = [{ id: "ds_other" }];

    const res = await post(demoPOST, "/api/demo-sessions", {
      action: "update",
      sessionId: "ds_1",
      dateStr: "2026-12-15",
      timeSlot: "10:00 AM - 11:00 AM",
      smeId: "sme1",
      smeName: "SME",
      mentorId: "m1",
      mentorName: "Mentor",
      subject: "Computer Science",
      stream: "BCA - Semester 2 - A",
    });

    expect(res.status).toBe(200);
    expect(h.state.writes.some(w => w.sql.includes("UPDATE demo_sessions"))).toBe(true);
  });
});

describe("bulk mentor import guards", () => {
  beforeEach(() => {
    h.state.role = "cm";
    h.state.referenceId = "cm1";
    h.state.collegeId = "c1";
  });

  it("imports a valid mentor for the CM's own campus", async () => {
    const res = await post(mentorsBulkPOST, "/api/mentors/bulk", {
      mentors: [{ name: "New Mentor", email: "new.mentor@example.com", college_id: "c1" }],
      defaultCollegeId: "c1",
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.count).toBe(1);
    expect(body.errors).toHaveLength(0);
    expect(h.state.writes.some(w => w.sql.includes("INSERT INTO mentors"))).toBe(true);
  });

  it("rejects rows targeting another campus", async () => {
    const res = await post(mentorsBulkPOST, "/api/mentors/bulk", {
      mentors: [{ name: "Other Campus", email: "other@example.com", college_id: "c2" }],
      defaultCollegeId: "c1",
    });
    const body = await res.json();

    expect(body.count).toBe(0);
    expect(body.errors[0]).toContain("assigned campus");
    expect(h.state.writes.some(w => w.sql.includes("INSERT INTO mentors"))).toBe(false);
  });

  it("rejects malformed mentor IDs and emails row-by-row", async () => {
    const res = await post(mentorsBulkPOST, "/api/mentors/bulk", {
      mentors: [
        { id: "bad id!", name: "Bad Id", email: "badid@example.com", college_id: "c1" },
        { name: "Bad Email", email: "not-an-email", college_id: "c1" },
      ],
      defaultCollegeId: "c1",
    });
    const body = await res.json();

    expect(body.count).toBe(0);
    expect(body.errors).toHaveLength(2);
  });

  it("does not relabel another account's login as a mentor credential", async () => {
    h.state.bulkUsers = [{ id: "u9", email: "victim@example.com", role: "student", reference_id: "st9" }];

    const res = await post(mentorsBulkPOST, "/api/mentors/bulk", {
      mentors: [{ id: "m_new", name: "Victim", email: "victim@example.com", college_id: "c1" }],
      defaultCollegeId: "c1",
    });
    const body = await res.json();

    expect(body.count).toBe(0);
    expect(body.errors[0]).toContain("already used by another account");
    expect(h.state.writes).toHaveLength(0);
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

  it("rejects a missing windows array instead of erasing the day", async () => {
    const res = await post(availabilityPOST, "/api/sme-availability", {
      smeId: "sme1",
      day: "Monday",
    });

    expect(res.status).toBe(400);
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
