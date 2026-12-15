import { describe, it, expect } from "vitest";
import {
  parseCohort,
  resolveRecordSection,
  resolveStudentYearNumber,
  resolveClassGroupDetailsFromState,
  isCohortMatch,
  isCohortMatching,
  matchesStudentToClassGroup,
  matchCanonicalCourse,
  getAvailableSectionsForCourse,
} from "@/lib/utils";

describe("Student & Section Cohort Helpers", () => {
  const kamrajCourses = [
    { id: "crs_dept_kamraj_bca", name: "BCA", code: "BCA", years: 3, sections: "A,B" },
    { id: "crs_dept_kamraj_bsc_cs_ai", name: "B.Sc Computer Science with AI", code: "BSC-CS-AI", years: 3, sections: null },
    { id: "dept_Clg_t_test", name: "test", code: "T", years: 3, sections: null },
  ];

  it("extracts sections accurately without misparsing unsectioned Roman cohorts", () => {
    expect(parseCohort("I BCA - A").section).toBe("A");
    expect(parseCohort("II BCA - B").section).toBe("B");
    expect(parseCohort("test - Semester 1 - Sec A").section).toBe("A");
    expect(parseCohort("BCA - Semester 1 - Sec B (2026-2029)").section).toBe("B");
    expect(parseCohort("III BCA").section).toBe("");
    expect(parseCohort("II B.Sc Cs With AI").section).toBe("");
  });

  it("never matches Section A with Section B in isCohortMatching", () => {
    expect(isCohortMatching("I BCA - A", "I BCA - B", kamrajCourses)).toBe(false);
    expect(isCohortMatching("BCA - Semester 1 - A", "BCA - Semester 1 - B", kamrajCourses)).toBe(false);
    expect(isCohortMatching("test - Semester 1 - Sec A", "test - Semester 1 - Sec B", kamrajCourses)).toBe(false);
    expect(isCohortMatching("I BCA - A", "BCA - Semester 1 - Sec A", kamrajCourses)).toBe(true);
  });

  it("resolves section from either section field or classGroup and year from explicit semester fallback", () => {
    expect(resolveRecordSection({ section: "a", classGroup: "BCA - Semester 1" })).toBe("A");
    expect(resolveRecordSection({ section: "", classGroup: "II BCA - B" })).toBe("B");
    expect(resolveRecordSection({ section: null, classGroup: "III BCA" })).toBe("");

    expect(resolveStudentYearNumber({ classGroup: "A", semester: "Semester 5" })).toBe(3);
    expect(resolveStudentYearNumber({ classGroup: "II BCA - A", semester: "Semester 3" })).toBe(2);
    expect(resolveStudentYearNumber({ classGroup: "test - Semester 1 - Sec A", semester: "Semester 1" })).toBe(1);
  });

  it("matches students strictly to assigned class groups and sections", () => {
    const stuSecA = { department: "BCA", classGroup: "I BCA - A", semester: "Semester 1", section: "A" };
    const stuSecB = { department: "BCA", classGroup: "I BCA - B", semester: "Semester 1", section: "B" };
    const stuShortA = { department: "test", classGroup: "A", semester: "Semester 1", shift: "shift_1", section: "A" };

    expect(matchesStudentToClassGroup(stuSecA, "I BCA - A", kamrajCourses)).toBe(true);
    expect(matchesStudentToClassGroup(stuSecB, "I BCA - A", kamrajCourses)).toBe(false);
    expect(matchesStudentToClassGroup(stuShortA, "test - Semester 1 - Sec A", kamrajCourses)).toBe(true);
    expect(matchesStudentToClassGroup(stuShortA, "test - Semester 1 - Sec B", kamrajCourses)).toBe(false);
  });

  it("derives sections from both DB student.section and course.sections scoped by year", () => {
    const students = [
      { department: "BCA", classGroup: "I BCA - A", semester: "Semester 1", section: "A" },
      { department: "BCA", classGroup: "I BCA - B", semester: "Semester 1", section: "B" },
      { department: "BCA", classGroup: "III BCA", semester: "Semester 5", section: "" },
      { department: "test", classGroup: "A", semester: "Semester 1", section: "A" },
      { department: "test", classGroup: "test - Semester 1 - Sec B", semester: "Semester 1", section: "B" },
    ];

    expect(getAvailableSectionsForCourse(kamrajCourses[0], students, "Year 1")).toEqual(["A", "B"]);
    expect(getAvailableSectionsForCourse(kamrajCourses[0], students, "Year 3")).toEqual([]);
    expect(getAvailableSectionsForCourse(kamrajCourses[2], students, "Year 1")).toEqual(["A", "B"]);
  });

  it("never cross-matches BBA Digital Marketing with B.Sc Computer Science with AI", () => {
    const courses = [
      { id: "crs_dept_kamraj_bcom_hons", name: "B.Com. (Hons.)", code: "BCOM-H", years: 3 },
      { id: "crs_dept_kamraj_bsc_cs_ai", name: "B.Sc Computer Science with AI", code: "BSC-CS-AI", years: 3 },
      { id: "crs_dept_kamraj_bba_dm", name: "BBA Digital Marketing", code: "BBA-DM", years: 3 },
      { id: "crs_dept_kamraj_bca", name: "BCA", code: "BCA", years: 3 },
      { id: "crs_dept_kamraj_it", name: "Information Technology", code: "IT", years: 3 },
    ];
    const bsc = courses[1];
    const bba = courses[2];
    const itCourse = courses[4];

    expect(matchCanonicalCourse("B.Sc Computer Science with AI", [bba])).toBeNull();
    expect(matchCanonicalCourse("BBA Digital Marketing", [bsc])).toBeNull();
    expect(matchCanonicalCourse("II B.Sc Cs With AI", [bba])).toBeNull();
    expect(matchCanonicalCourse("II BBA Digital Marketing", [bsc])).toBeNull();
    expect(matchCanonicalCourse("II B.Sc Cs With AI", courses)?.id).toBe(bsc.id);
    expect(matchCanonicalCourse("II BBA Digital Marketing", courses)?.id).toBe(bba.id);
    expect(matchCanonicalCourse("IT", [bba, bsc, itCourse])?.id).toBe(itCourse.id);
    expect(matchCanonicalCourse("BBA Digital Marketing", [itCourse])).toBeNull();
    expect(matchCanonicalCourse("B.Sc Computer Science with AI", [itCourse])).toBeNull();

    expect(resolveClassGroupDetailsFromState("II B.Sc Cs With AI", [], courses).department).toBe("B.Sc Computer Science with AI");
    expect(resolveClassGroupDetailsFromState("BCA - Semester 2 - A", [], courses).section).toBe("A");
  });

  it("never conflates odd and even semesters of the same academic year (Sem 1 vs 2, Sem 3 vs 4, Sem 5 vs 6)", () => {
    expect(isCohortMatch("BCA - Semester 3 - A", "BCA - Semester 4 - A")).toBe(false);
    expect(isCohortMatch("BBA Digital Marketing - Semester 1", "BBA Digital Marketing - Semester 2")).toBe(false);
    expect(isCohortMatch("BCA - Semester 5", "BCA - Semester 6")).toBe(false);
    expect(isCohortMatch("BCA - Semester 4 - A", "BCA - Semester 4 - Section A (2026-2029)")).toBe(true);

    expect(isCohortMatching("BCA - Semester 3 - A", "BCA - Semester 4 - A", kamrajCourses)).toBe(false);
    expect(isCohortMatching("BCA - Semester 1 - A", "BCA - Semester 2 - A", kamrajCourses)).toBe(false);
    expect(isCohortMatching("BCA - Semester 5", "BCA - Semester 6", kamrajCourses)).toBe(false);

    const sem4Student = {
      department: "BCA",
      classGroup: "BCA - Semester 4 - A",
      semester: "Semester 4",
      section: "A",
    };
    expect(matchesStudentToClassGroup(sem4Student, "BCA - Semester 3 - A", kamrajCourses)).toBe(false);
    expect(matchesStudentToClassGroup(sem4Student, "BCA - Semester 4 - A", kamrajCourses)).toBe(true);
  });
});
