import { describe, it, expect } from "vitest";
import { getSubjectKindBadge } from "@/lib/utils";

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
