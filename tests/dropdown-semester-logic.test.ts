import { describe, expect, it } from "vitest";
import {
  formatSemesterLabel,
  getExplicitSemesterNumber,
  isSameSemester,
  toSemesterNumber,
} from "../src/lib/utils";
import {
  getCurrentSemesterForCourse,
  getCurrentTermSemesterForYear,
} from "../src/lib/semesters";

describe("explicit semester numbers (never inferred from year)", () => {
  it("reads digit and roman explicit semester tokens", () => {
    expect(getExplicitSemesterNumber("BCA - Semester 2 - A")).toBe(2);
    expect(getExplicitSemesterNumber("Sem IV")).toBe(4);
    expect(getExplicitSemesterNumber("SEMESTER 6")).toBe(6);
    expect(getExplicitSemesterNumber(3)).toBe(3);
  });

  it("returns 0 for year-only labels instead of inventing the odd semester", () => {
    expect(getExplicitSemesterNumber("II BCA - A")).toBe(0);
    expect(getExplicitSemesterNumber("III BCA")).toBe(0);
    expect(getExplicitSemesterNumber("Year 2")).toBe(0);
    expect(getExplicitSemesterNumber("2nd Year")).toBe(0);
    expect(getExplicitSemesterNumber("")).toBe(0);
    expect(getExplicitSemesterNumber(undefined)).toBe(0);
  });
});

describe("toSemesterNumber / isSameSemester format tolerance", () => {
  it("normalizes stored format variants to one number", () => {
    expect(toSemesterNumber("Semester 2")).toBe(2);
    expect(toSemesterNumber("Sem 2")).toBe(2);
    expect(toSemesterNumber("2")).toBe(2);
    expect(toSemesterNumber("IV")).toBe(4);
    expect(toSemesterNumber("sem-iv")).toBe(4);
    expect(toSemesterNumber("Year 2")).toBe(0);
  });

  it("matches roman against digit spellings and rejects different semesters", () => {
    expect(isSameSemester("Sem IV", "Semester 4")).toBe(true);
    expect(isSameSemester("Semester 2", "Sem 2")).toBe(true);
    expect(isSameSemester("Semester 2", "Semester 4")).toBe(false);
    expect(formatSemesterLabel("Sem 3")).toBe("Semester 3");
    expect(formatSemesterLabel("Year 1")).toBe("");
  });
});

describe("current-term semester defaults", () => {
  const evenTerm = new Date(2026, 11, 15); // 15 Dec 2026 — even semester (Dec–May)
  const oddTerm = new Date(2026, 7, 10); // 10 Aug 2026 — odd semester (Jun–Nov)

  it("maps an academic year to the running semester for that term", () => {
    expect(getCurrentTermSemesterForYear(1, evenTerm)).toBe(2);
    expect(getCurrentTermSemesterForYear(2, evenTerm)).toBe(4);
    expect(getCurrentTermSemesterForYear(3, evenTerm)).toBe(6);
    expect(getCurrentTermSemesterForYear(1, oddTerm)).toBe(1);
    expect(getCurrentTermSemesterForYear(2, oddTerm)).toBe(3);
  });

  it("derives a cohort's current semester from its course start date", () => {
    // Started Jul 2025: Year 1 in 2025-26 (Sem 2 by Dec 2025), Year 2 from Jul 2026.
    expect(getCurrentSemesterForCourse({ start_date: "2025-07-01", years: 3 }, evenTerm)).toBe(4);
    expect(getCurrentSemesterForCourse({ start_date: "2026-07-01", years: 3 }, evenTerm)).toBe(2);
    expect(getCurrentSemesterForCourse({ start_date: "2025-07-01", years: 3 }, oddTerm)).toBe(3);
    expect(getCurrentSemesterForCourse({ start_date: "2023-07-01", years: 3 }, evenTerm)).toBe(6);
    expect(getCurrentSemesterForCourse({ years: 3 }, evenTerm)).toBeNull();
    expect(getCurrentSemesterForCourse(null, evenTerm)).toBeNull();
  });
});
