import { describe, expect, it } from "vitest";
import { isActiveStudentStatus, normalizeStudentStatus } from "@/lib/studentStatus";

describe("studentStatus helpers", () => {
  it("treats blank/null/Active statuses as active", () => {
    expect(isActiveStudentStatus(undefined)).toBe(true);
    expect(isActiveStudentStatus(null)).toBe(true);
    expect(isActiveStudentStatus("")).toBe(true);
    expect(isActiveStudentStatus("Active")).toBe(true);
    expect(isActiveStudentStatus("  active ")).toBe(true);
  });

  it("excludes Graduated, Left, and Discontinued students case-insensitively", () => {
    expect(isActiveStudentStatus("Graduated")).toBe(false);
    expect(isActiveStudentStatus("graduated")).toBe(false);
    expect(isActiveStudentStatus("Left")).toBe(false);
    expect(isActiveStudentStatus(" LEFT ")).toBe(false);
    expect(isActiveStudentStatus("Discontinued")).toBe(false);
    expect(normalizeStudentStatus(" Left ")).toBe("left");
  });
});
