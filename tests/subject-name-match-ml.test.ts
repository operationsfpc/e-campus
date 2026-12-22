import { describe, it, expect } from "vitest";
import { isSubjectNameMatch } from "@/lib/utils";

describe("isSubjectNameMatch — ML vs Machine Learning vs Lab", () => {
  it("treats a bare 'ML' as Machine Learning theory", () => {
    expect(isSubjectNameMatch("ML", "Machine Learning")).toBe(true);
    expect(isSubjectNameMatch("Machine Learning", "ML")).toBe(true);
  });

  it("never pairs ML theory with a Machine Learning lab", () => {
    expect(isSubjectNameMatch("ML", "Lab - Machine Learning")).toBe(false);
    expect(isSubjectNameMatch("Lab - Machine Learning", "ML")).toBe(false);
    expect(isSubjectNameMatch("Machine Learning", "Lab - Machine Learning")).toBe(false);
  });

  it("still pairs two lab spellings of the same lab", () => {
    expect(isSubjectNameMatch("Lab - Machine Learning", "Machine Learning Lab")).toBe(true);
  });

  it("does not pair ML theory with an unrelated lab", () => {
    expect(isSubjectNameMatch("ML", "AI & ML  Lab")).toBe(false);
  });
});
