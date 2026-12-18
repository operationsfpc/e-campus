import { describe, it, expect } from "vitest";
import {
  parseCohort,
  matchesStudentToClassGroup,
  toSemesterNumber,
} from "@/lib/utils";

/**
 * Regression guard for the mentor attendance roster showing "0 students" for
 * Roman-prefix classGroup labels (e.g. "III BCA").
 *
 * Root cause: those labels carry no "Sem N" token, so classGroup-string matching
 * (isClassGroupMatch / resolveClassGroupDetailsFromState) can only GUESS a
 * semester from the year and fabricates the odd one (Year 3 → "Sem V"), which
 * never equals the slot's even "Semester 6". The student's stored `semester`
 * field is authoritative, so the roster falls back to matchesStudentToClassGroup,
 * which matches on course + real semester.
 *
 * These tests pin the fallback mechanism the roster relies on.
 */

const kamrajCourses = [
  { id: "crs_dept_kamraj_bca", name: "BCA", code: "BCA" },
  { id: "crs_dept_kamraj_bcom_hons", name: "B.Com. (Hons.)", code: "BCOM-H" },
  { id: "crs_dept_kamraj_bba_dm", name: "BBA Digital Marketing", code: "BBA-DM" },
];
const kamrajSubjects = [
  { semester: "Semester 1" }, { semester: "Semester 2" }, { semester: "Semester 3" },
  { semester: "Semester 4" }, { semester: "Semester 5" }, { semester: "Semester 6" },
];

describe("Mentor roster — Roman-prefix classGroup matching", () => {
  it("matches III BCA (Semester 6) to a BCA Semester 6 slot via the stored semester field", () => {
    const student = { classGroup: "III BCA", department: "BCA", semester: "Semester 6", section: "A" };
    // The classGroup string alone yields no semester token:
    expect(parseCohort("III BCA").semester).toBe(0);
    // …but the authoritative semester field resolves it:
    expect(toSemesterNumber(student.semester)).toBe(6);
    expect(matchesStudentToClassGroup(student, "BCA - Semester 6 (2026-2029)", kamrajCourses, kamrajSubjects)).toBe(true);
  });

  it("matches every Roman-prefix group to its even-semester slot", () => {
    const cases: Array<[string, string, string, string]> = [
      ["III BCA", "BCA", "Semester 6", "BCA - Semester 6 (2026-2029)"],
      ["I BCA - B", "BCA", "Semester 2", "BCA - Semester 2 - Section B (2026-2029)"],
      ["I Bcom", "B.Com. (Hons.)", "Semester 2", "B.Com. (Hons.) - Semester 2 (2026-2029)"],
      ["II Bcom", "B.Com. (Hons.)", "Semester 4", "B.Com. (Hons.) - Semester 4 (2026-2029)"],
      ["II BBA", "BBA Digital Marketing", "Semester 4", "BBA Digital Marketing - Semester 4 (2026-2029)"],
    ];
    for (const [classGroup, department, semester, slotCG] of cases) {
      const student = { classGroup, department, semester, section: null };
      expect(matchesStudentToClassGroup(student, slotCG, kamrajCourses, kamrajSubjects)).toBe(true);
    }
  });

  it("does NOT pull a student into a different-semester slot", () => {
    // I BBA are Semester 1 students — they must not appear in a Semester 2 slot.
    const student = { classGroup: "I BBA", department: "BBA Digital Marketing", semester: "Semester 1", section: "A" };
    expect(matchesStudentToClassGroup(student, "BBA Digital Marketing - Semester 2 (2026-2029)", kamrajCourses, kamrajSubjects)).toBe(false);
  });

  it("still enforces section boundaries (no Section A → Section B leakage)", () => {
    const stuB = { classGroup: "BCA - Semester 4 - B", department: "BCA", semester: "Semester 4", section: "B" };
    expect(matchesStudentToClassGroup(stuB, "BCA - Semester 4 - Section A (2026-2029)", kamrajCourses, kamrajSubjects)).toBe(false);
    expect(matchesStudentToClassGroup(stuB, "BCA - Semester 4 - Section B (2026-2029)", kamrajCourses, kamrajSubjects)).toBe(true);
  });
});