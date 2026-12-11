import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  resolveSmeWorkspaceScope,
  isSubjectInSmeScope,
  isMentorInSmeScope,
  isWeeklyPlanInSmeScope,
  isSkillRecordInSmeScope
} from "../src/lib/smeScope";

describe("smeScope resolution", () => {
  const subjectGroups = [
    { id: "g_cs", name: "Computer Science", lead_sme_id: "sme_cs" },
    { id: "g_eng", name: "English / Communication", lead_sme_id: "sme_eng" },
    { id: "g_apt", name: "Maths / Aptitude", lead_sme_id: "sme_apt" }
  ];

  const subjectsCatalog = [
    { name: "Python Programming", subject_group: "Computer Science" },
    { name: "Data Structures", subject_group: "Computer Science" },
    { name: "Communication Skills", subject_group: "English / Communication" },
    { name: "Quantitative Aptitude", subject_group: "Maths / Aptitude" }
  ];

  const mentors = [
    { id: "m_cs1", name: "CS Mentor", mentor_group: "Computer Science", subjects: "Python Programming", status: "Active" },
    { id: "m_eng1", name: "Eng Mentor", mentor_group: "English", subjects: "Communication Skills", status: "Active" },
    { id: "m_apt1", name: "Apt Mentor", department: "Aptitude", subjects: "Quantitative Aptitude", status: "Active" },
    { id: "m_inactive", name: "Old CS", mentor_group: "Computer Science", status: "Inactive" }
  ];

  it("scopes mentors, subjects, weekly plans, and skill records strictly to SME subject group", () => {
    const csScope = resolveSmeWorkspaceScope({
      sme: { id: "sme_cs", name: "CS Lead", subject: "Technical", head_subject_group: "Computer Science" },
      subjectGroups,
      mentors,
      subjectsCatalog
    });

    expect(csScope.hasScope).toBe(true);
    expect(Array.from(csScope.allowedMentorIds)).toEqual(["m_cs1"]);
    expect(isSubjectInSmeScope("Python Programming", csScope)).toBe(true);
    expect(isSubjectInSmeScope("Communication Skills", csScope)).toBe(false);
    expect(isMentorInSmeScope(mentors[0], csScope)).toBe(true);
    expect(isMentorInSmeScope(mentors[1], csScope)).toBe(false);

    // Even if a CS mentor submits a Communication Skills plan, CS SME must not see cross-group plan
    expect(isWeeklyPlanInSmeScope({ mentor_id: "m_cs1", subject: "Python Programming" }, csScope)).toBe(true);
    expect(isWeeklyPlanInSmeScope({ mentor_id: "m_cs1", subject: "Communication Skills" }, csScope)).toBe(false);
    expect(isWeeklyPlanInSmeScope({ mentor_id: "m_eng1", subject: "Communication Skills" }, csScope)).toBe(false);
    expect(isSkillRecordInSmeScope({ mentor_id: "m_apt1", subject: "Quantitative Aptitude" }, csScope)).toBe(false);
  });

  it("preserves compound canonical names like English / Communication", () => {
    const engScope = resolveSmeWorkspaceScope({
      sme: { id: "sme_eng", name: "Eng Lead", subject: "English / Communication" },
      subjectGroups,
      mentors,
      subjectsCatalog
    });

    expect(Array.from(engScope.allowedMentorIds)).toEqual(["m_eng1"]);
    expect(isSubjectInSmeScope("Communication Skills", engScope)).toBe(true);
    expect(isSubjectInSmeScope("Quantitative Aptitude", engScope)).toBe(false);
  });
});

const apiMocks = vi.hoisted(() => {
  const state = {
    role: "sme" as string,
    smeRow: { id: "sme_cs", name: "CS Lead", subject: "Computer Science", head_subject_group: "Computer Science" },
    subjectGroups: [
      { id: "g_cs", name: "Computer Science", lead_sme_id: "sme_cs" },
      { id: "g_eng", name: "English / Communication", lead_sme_id: "sme_eng" }
    ],
    mentors: [
      { id: "m_cs", name: "CS Mentor", mentor_group: "Computer Science", subjects: "Python Programming", status: "Active" },
      { id: "m_eng", name: "Eng Mentor", mentor_group: "English / Communication", subjects: "Communication Skills", status: "Active" }
    ],
    subjects: [
      { name: "Python Programming", type: "Skill", subject_group: "Computer Science" },
      { name: "Communication Skills", type: "Skill", subject_group: "English / Communication" }
    ],
    plans: [
      {
        id: "wp_cs", college_id: "c1", mentor_id: "m_cs", mentor_name: "CS Mentor",
        subject: "Python Programming", class_group: "I BCA - A", week_number: 1,
        status: "Submitted", session_plan: JSON.stringify([{ topic: "Loops" }])
      },
      {
        id: "wp_eng", college_id: "c1", mentor_id: "m_eng", mentor_name: "Eng Mentor",
        subject: "Communication Skills", class_group: "I BCA - A", week_number: 1,
        status: "Submitted", session_plan: JSON.stringify([{ topic: "Grammar" }])
      }
    ]
  };

  const makeDb = () => ({
    multiQuery: async (queries: { sql: string }[]) =>
      queries.map(q => {
        if (q.sql.includes("FROM mentor_weekly_plans")) return state.plans;
        if (q.sql.includes("FROM sme_users")) return [state.smeRow];
        if (q.sql.includes("FROM subject_groups")) return state.subjectGroups;
        if (q.sql.includes("FROM mentors")) return state.mentors;
        if (q.sql.includes("FROM subjects")) return state.subjects;
        return [];
      }),
    get: async () => null,
    all: async () => [],
    run: async () => ({ changes: 1 }),
    exec: async () => {}
  });

  return { state, makeDb };
});

vi.mock("@/lib/db", () => ({ getDb: async () => apiMocks.makeDb() }));
vi.mock("@/lib/migrations", () => ({ ensureMigration: async () => {} }));
vi.mock("@/lib/authGuard", () => ({
  requireAuth: async () => ({
    auth: {
      user: {
        id: "u_sme",
        reference_id: apiMocks.state.smeRow.id,
        role: apiMocks.state.role,
        email: "cs@faceprep.in",
        name: "CS Lead",
        isSuperAdmin: false
      }
    }
  })
}));

const { GET: getWeeklyPlans } = await import("@/app/api/weekly-plan/route");
const { GET: getSkillTracker } = await import("@/app/api/skill-tracker/route");

describe("SME API subject-group scoping", () => {
  beforeEach(() => {
    apiMocks.state.role = "sme";
  });

  it("filters GET /api/weekly-plan to SME subject group", async () => {
    const res = await getWeeklyPlans(new Request("http://localhost/api/weekly-plan?includeAudit=true"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.plans.map((p: any) => p.id)).toEqual(["wp_cs"]);
    expect(body.audit.totalPlans).toBe(1);
  });

  it("filters GET /api/skill-tracker to SME subject group", async () => {
    const res = await getSkillTracker(new Request("http://localhost/api/skill-tracker"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.mentors.map((m: any) => m.mentor_id)).toEqual(["m_cs"]);
    expect(body.summary.mentors).toBe(1);
  });
});
