import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import {
  resolveCourseInchargeForCohort,
  findSlotForCohortSubject,
  isCohortMatching,
} from "../src/lib/utils";
import { resolveSmeWorkspaceScope, isWeeklyPlanInSmeScope } from "../src/lib/smeScope";

describe("resolveCourseInchargeForCohort section guard", () => {
  const idMap = JSON.stringify({ B: "m_b" });
  const nameMap = JSON.stringify({ B: "ANTO JEGAN V" });

  it("never substitutes another section's incharge", () => {
    const resolved = resolveCourseInchargeForCohort(idMap, nameMap, { semester: "Semester 6", section: "A" });
    expect(resolved).toEqual({ id: "", name: "" });
  });

  it("resolves the configured section", () => {
    const resolved = resolveCourseInchargeForCohort(idMap, nameMap, { semester: "Semester 2", section: "B" });
    expect(resolved).toEqual({ id: "m_b", name: "ANTO JEGAN V" });
  });

  it("keeps the single-entry fallback for section-less cohorts", () => {
    const resolved = resolveCourseInchargeForCohort(idMap, nameMap, { semester: "Semester 6" });
    expect(resolved).toEqual({ id: "m_b", name: "ANTO JEGAN V" });
  });
});

describe("findSlotForCohortSubject cohort isolation", () => {
  const slots = [
    { id: "a", classGroup: "BCA - Semester 2 - Section A (2026-2029)", course: "Aptitude", department: "BCA", section: "A" },
    { id: "b", classGroup: "BCA - Semester 2 - Section B (2026-2029)", course: "Aptitude", department: "BCA", section: "B" },
    { id: "other", classGroup: "BBA Digital Marketing - Semester 2 (2026-2029)", course: "Aptitude", department: "BBA Digital Marketing" },
  ];

  it("returns the slot for the requested section only", () => {
    expect(findSlotForCohortSubject(slots, "Aptitude", "BCA - Semester 2 - Section A (2026-2029)")?.id).toBe("a");
    expect(findSlotForCohortSubject(slots, "Aptitude", "BCA - Semester 2 - Section B (2026-2029)")?.id).toBe("b");
  });

  it("matches student-style cohort labels without batch suffix", () => {
    expect(isCohortMatching("BCA - Semester 2 - A", "BCA - Semester 2 - Section A (2026-2029)")).toBe(true);
    expect(findSlotForCohortSubject(slots, "Aptitude", "BCA - Semester 2 - A")?.id).toBe("a");
  });

  it("refuses another cohort or department when no matching slot exists", () => {
    expect(findSlotForCohortSubject(slots, "Aptitude", "BCA - Semester 6 (2026-2029)")).toBeUndefined();
    expect(findSlotForCohortSubject(slots, "Aptitude", "MBA - Semester 4 (2026-2028)")).toBeUndefined();
  });
});

describe("SME Mathematics mapping", () => {
  const sme = {
    id: "sme_5",
    name: "Vidhya S",
    subject: "Computer Science",
    head_subject_group: "Computer Science, Data Science, BCA, Mathematics",
    mentor_group: "Computer Science",
  };
  const mentors = [
    { id: "m_math", name: "Infanta Jasmine Rushmitha T", mentor_group: "Mathematics", department: "Mathematics", subjects: "Aptitude, Applied Operations Research" },
  ];
  const subjectsCatalog = [
    { name: "Applied Operations Research", department: "MBA", mentor_group: "Mathematics", subject_group: "Mathematics" },
    { name: "Aptitude", department: "BCA", mentor_group: "Aptitude", subject_group: "Aptitude" },
  ];

  it("scopes Mathematics mentors and plans to the SME", () => {
    const scope = resolveSmeWorkspaceScope({ sme, subjectGroups: [], mentors, subjectsCatalog });
    expect(scope.allowedMentorIds.has("m_math")).toBe(true);
    expect(isWeeklyPlanInSmeScope({ subject: "Applied Operations Research", mentor_id: "m_math" }, scope)).toBe(true);
    expect(isWeeklyPlanInSmeScope({ subject: "Aptitude", mentor_id: "m_math" }, scope)).toBe(true);
  });
});

describe("audit-fix regression guards", () => {
  const weeklyPlanSource = readFileSync("src/components/WeeklyPlanStudio.tsx", "utf8");
  const planPopupSource = readFileSync("src/components/weekly-plan/PlanViewPopup.tsx", "utf8");
  const studentSource = readFileSync("src/components/StudentDashboard.tsx", "utf8");
  const useRoleTabSource = readFileSync("src/hooks/useRoleTab.ts", "utf8");

  it("has no native window.confirm in weekly plan studio", () => {
    expect(weeklyPlanSource).not.toContain("window.confirm");
    expect(weeklyPlanSource).toContain("confirmAction({");
  });

  it("routes subject-kind slot lookup through the cohort-scoped helper", () => {
    expect(weeklyPlanSource).toContain("findSlotForCohortSubject(");
    expect(planPopupSource).toContain("findSlotForCohortSubject(");
  });

  it("uses cohort matching for student assigned mentor and interviews", () => {
    expect(studentSource).toContain("teachesStudentCohort");
    expect(studentSource).toContain("isCohortMatching(inv.class_group");
  });

  it("normalizes tab URLs and scopes popstate to the role base path", () => {
    expect(useRoleTabSource).toContain("baseSegments");
    expect(useRoleTabSource).toContain("canonicalTab");
  });
});
