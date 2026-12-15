import { describe, it, expect } from "vitest";
import {
  parseSections,
  serializeSections,
  isValidSectionToken,
  batchYearsError,
  batchYearsWarning,
} from "@/lib/utils";

describe("parseSections", () => {
  it("parses comma-separated codes", () => {
    expect(parseSections("A,B")).toEqual(["A", "B"]);
  });

  it("handles comma, semicolon and slash separators with whitespace and lowercase", () => {
    expect(parseSections("a; b / c")).toEqual(["A", "B", "C"]);
  });

  it("returns [] for empty/nullish input", () => {
    expect(parseSections("")).toEqual([]);
    expect(parseSections(null)).toEqual([]);
    expect(parseSections(undefined)).toEqual([]);
    expect(parseSections(" , ; / ")).toEqual([]);
  });

  it("dedupes preserving first-seen order", () => {
    expect(parseSections("B,A,b")).toEqual(["B", "A"]);
  });

  it("preserves legacy multi-word tokens unchanged (lenient load)", () => {
    expect(parseSections("A B,C")).toEqual(["A B", "C"]);
  });
});

describe("serializeSections", () => {
  it("joins canonically with trim/uppercase/dedupe", () => {
    expect(serializeSections([" a ", "B", "a", ""])).toEqual("A,B");
  });

  it("empty input serializes to empty string", () => {
    expect(serializeSections([])).toEqual("");
    expect(serializeSections(null)).toEqual("");
    expect(serializeSections(undefined)).toEqual("");
  });

  it("round-trips through parseSections", () => {
    expect(serializeSections(parseSections("a;b/C"))).toEqual("A,B,C");
  });
});

describe("isValidSectionToken", () => {
  it("accepts short section codes (max 4 chars)", () => {
    expect(isValidSectionToken("A")).toBe(true);
    expect(isValidSectionToken("B1")).toBe(true);
    expect(isValidSectionToken("CS-A")).toBe(true);
    expect(isValidSectionToken("A1-B")).toBe(true);
  });

  it("rejects spaces, overlong tokens and empty strings", () => {
    expect(isValidSectionToken("A B")).toBe(false);
    expect(isValidSectionToken("ABCDE")).toBe(false);
    expect(isValidSectionToken("CSE-A")).toBe(false);
    expect(isValidSectionToken("")).toBe(false);
    expect(isValidSectionToken("a")).toBe(false);
  });
});

describe("batchYearsError", () => {
  it("treats empty values as not-yet-entered, not errors", () => {
    expect(batchYearsError("", "")).toBeNull();
    expect(batchYearsError("2026", "")).toBeNull();
    expect(batchYearsError(null, undefined)).toBeNull();
  });

  it("rejects non-4-digit years", () => {
    expect(batchYearsError("26", "")).toMatch(/4-digit/);
    expect(batchYearsError("2026", "abcd")).toMatch(/4-digit/);
  });

  it("rejects out-of-range years", () => {
    expect(batchYearsError("1999", "2002")).toMatch(/out of range/);
    expect(batchYearsError("2026", "2101")).toMatch(/out of range/);
  });

  it("rejects end year earlier than start year", () => {
    expect(batchYearsError("2029", "2026")).toMatch(/earlier/);
  });

  it("accepts a valid pair", () => {
    expect(batchYearsError("2026", "2029")).toBeNull();
  });
});

describe("batchYearsWarning", () => {
  it("is null when end matches start + years - 1", () => {
    expect(batchYearsWarning("2026", "2028", 3)).toBeNull();
  });

  it("warns when the pair disagrees with course duration", () => {
    const w = batchYearsWarning("2026", "2030", 3);
    expect(w).toMatch(/2028/);
  });

  it("stays silent for incomplete or invalid input", () => {
    expect(batchYearsWarning("", "", 3)).toBeNull();
    expect(batchYearsWarning("2029", "2026", 3)).toBeNull();
    expect(batchYearsWarning("2026", "2028", null)).toBeNull();
  });
});
