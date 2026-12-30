import { describe, it, expect } from "vitest";
import { getSubjectKindBadge, resolveSubjectKindBadge } from "@/lib/utils";

describe("getSubjectKindBadge", () => {
  it("maps explicit DB subject types to friendly labels and tones", () => {
    expect(getSubjectKindBadge("ACADEMIC", "Some Course")).toEqual({ label: "Theory", tone: "sky" });
    expect(getSubjectKindBadge("SKILL", "Some Course")).toEqual({ label: "Skill", tone: "violet" });
    expect(getSubjectKindBadge("LAB", "Some Course")).toEqual({ label: "Lab", tone: "teal" });
    expect(getSubjectKindBadge("GENERAL", "Some Course")).toEqual({ label: "General", tone: "slate" });
  });

  it("is case-insensitive and trims the type", () => {
    expect(getSubjectKindBadge("  skill ", "")).toEqual({ label: "Skill", tone: "violet" });
    expect(getSubjectKindBadge("lab", "")).toEqual({ label: "Lab", tone: "teal" });
  });

  it("trusts the explicit DB type over name keywords", () => {
    // "AI - PR & CR Lab" is stored as SKILL in the DB
    expect(getSubjectKindBadge("SKILL", "AI - PR & CR Lab")).toEqual({ label: "Skill", tone: "violet" });
    expect(getSubjectKindBadge("LAB", "Advanced Data Structures Lab")).toEqual({ label: "Lab", tone: "teal" });
  });

  it("falls back to the subject name when the type is missing or unknown", () => {
    expect(getSubjectKindBadge(null, "Machine Learning Lab")).toEqual({ label: "Lab", tone: "teal" });
    expect(getSubjectKindBadge("", "Advanced Data Structures Lab")).toEqual({ label: "Lab", tone: "teal" });
    expect(getSubjectKindBadge(undefined, "Soft Skills")).toEqual({ label: "Skill", tone: "violet" });
    expect(getSubjectKindBadge(null, "Image Processing")).toEqual({ label: "Theory", tone: "sky" });
    expect(getSubjectKindBadge("WEIRD", "ML")).toEqual({ label: "Theory", tone: "sky" });
  });

  it("defaults to Theory when neither type nor name is usable", () => {
    expect(getSubjectKindBadge(null, "")).toEqual({ label: "Theory", tone: "sky" });
    expect(getSubjectKindBadge(undefined, undefined)).toEqual({ label: "Theory", tone: "sky" });
  });
});

describe("resolveSubjectKindBadge", () => {
  const subjects = [
    { name: "ML", type: "SKILL", department: "BCA", semester: "Semester 4" },
    { name: "Machine Learning", type: "ACADEMIC", department: "BCA", semester: "Semester 4" },
    { name: "Machine Learning", type: "SKILL", department: "BCA", semester: "Semester 5" },
    { name: "Lab - Machine Learning", type: "LAB", department: "BCA", semester: "Semester 4" },
    { name: "Image Processing", type: "ACADEMIC", department: "BCA", semester: "Semester 6" },
  ];
  const bcaSem4 = { department: "BCA", semester: "Semester 4" };

  it("prefers the exact subject row over a fuzzy alias in the same class", () => {
    expect(resolveSubjectKindBadge("ML", bcaSem4, subjects)).toEqual({ label: "Skill", tone: "violet" });
    expect(resolveSubjectKindBadge("Machine Learning", bcaSem4, subjects)).toEqual({ label: "Theory", tone: "sky" });
    expect(resolveSubjectKindBadge("Lab - Machine Learning", bcaSem4, subjects)).toEqual({ label: "Lab", tone: "teal" });
  });

  it("uses department + semester to disambiguate duplicate names", () => {
    expect(
      resolveSubjectKindBadge("Machine Learning", { department: "BCA", semester: "Semester 5" }, subjects)
    ).toEqual({ label: "Skill", tone: "violet" });
  });

  it("returns null for an empty course and falls back to the name for unknown courses", () => {
    expect(resolveSubjectKindBadge("", bcaSem4, subjects)).toBeNull();
    expect(resolveSubjectKindBadge("Unknown Lab", bcaSem4, subjects)).toEqual({ label: "Lab", tone: "teal" });
  });
});
