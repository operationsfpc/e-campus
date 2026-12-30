import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  SKILL_ASSESSMENT_TEMPLATE_HEADERS,
  buildSkillAssessmentTemplateFilename,
  matchStudentForAssessment,
  normalizeAssessmentDate,
  normalizeAssessmentUrl,
  parseCandidateScore,
  validateSkillAssessmentRows,
} from "@/lib/skillAssessmentImport";

const h = vi.hoisted(() => {
  const runs: { sql: string; params: any[] }[] = [];
  const allQueries: { sql: string; params: any[] }[] = [];
  const authState = {
    role: "mentor",
    id: "m1",
    reference_id: "m1",
    college_id: "col_1",
  };
  const students = [
    {
      id: "st_1",
      name: "Arun Kumar",
      email: "arun@example.com",
      register_number: "24BCA001",
      roll_number: "01",
      department: "BCA",
      semester: "Semester 4",
      section: "A",
      classgroup: "BCA - Semester 4 - A",
      status: "Active",
    },
    {
      id: "st_2",
      name: "Priya S",
      email: "priya@example.com",
      register_number: "24BCA002",
      roll_number: "02",
      department: "BCA",
      semester: "Semester 4",
      section: "A",
      classgroup: "BCA - Semester 4 - A",
      status: "Active",
    },
  ];

  const makeDb = () => ({
    all: async (sql: string, params: any[] = []) => {
      allQueries.push({ sql, params });
      if (sql.includes("FROM students")) return students;
      return [];
    },
    get: async () => null,
    run: async (sql: string, params: any[] = []) => {
      runs.push({ sql, params });
      return { changes: 1 };
    },
    transaction: async (cb: (tx: any) => Promise<any>) =>
      cb({
        run: async (sql: string, ...params: any[]) => {
          runs.push({ sql, params });
          return { changes: 1 };
        },
      }),
  });

  return { runs, allQueries, authState, students, makeDb };
});

vi.mock("@/lib/db", () => ({ getDb: async () => h.makeDb() }));
vi.mock("@/lib/authGuard", () => ({
  normalizeRole: (r: string) => String(r || "").toLowerCase(),
  requireAuth: async () => ({ auth: { user: { ...h.authState } } }),
}));
vi.mock("@/lib/migrations", () => ({ ensureMigration: async () => {} }));

import { GET, POST } from "@/app/api/skill-assessments/route";

describe("skillAssessmentImport helpers", () => {
  it("exposes exact requested template headers", () => {
    expect(SKILL_ASSESSMENT_TEMPLATE_HEADERS).toEqual([
      "Student Name",
      "Email",
      "Roll",
      "Test Start Date",
      "Test Link",
      "Test Name",
      "Candidate Score",
    ]);
  });

  it("builds department-based filenames cleanly", () => {
    expect(
      buildSkillAssessmentTemplateFilename({
        department: "BCA",
        semester: "Semester 4",
        section: "A",
        subject: "ML",
      })
    ).toBe("Skill_Assessment_Template_BCA_Semester_4_Sec_A_ML.xlsx");

    expect(
      buildSkillAssessmentTemplateFilename({
        department: "B.Sc CS with AI",
        semester: "Semester 4",
        section: "",
      })
    ).toBe("Skill_Assessment_Template_B_Sc_CS_with_AI_Semester_4_All_Sections.xlsx");
  });

  it("normalizes dates from Excel serials, ISO, and Indian formats while rejecting typos", () => {
    expect(normalizeAssessmentDate("2026-12-27")).toEqual({ value: "2026-12-27" });
    expect(normalizeAssessmentDate("27/12/2026")).toEqual({ value: "2026-12-27" });
    expect(normalizeAssessmentDate("27.12.26")).toEqual({ value: "2026-12-27" });
    expect(normalizeAssessmentDate(46383).value).toBe("2026-12-27");
    expect(normalizeAssessmentDate("2026-02-30").error).toBeTruthy();
    expect(normalizeAssessmentDate("16.12.206").error).toBeTruthy();
    expect(normalizeAssessmentDate("")).toEqual({ value: null });
  });

  it("validates http/https URLs and rejects placeholder null links", () => {
    expect(normalizeAssessmentUrl("https://hackerrank.com/test/123")).toEqual({
      value: "https://hackerrank.com/test/123",
    });
    expect(normalizeAssessmentUrl("")).toEqual({ value: null });
    expect(normalizeAssessmentUrl("https://personagenerator.com/null/null").error).toBeTruthy();
    expect(normalizeAssessmentUrl("javascript:alert(1)").error).toBeTruthy();
  });

  it("parses candidate scores safely", () => {
    expect(parseCandidateScore("85.5")).toEqual({ value: 85.5 });
    expect(parseCandidateScore(0)).toEqual({ value: 0 });
    expect(parseCandidateScore("")).toEqual({ value: null });
    expect(parseCandidateScore(-5).error).toBeTruthy();
    expect(parseCandidateScore("abc").error).toBeTruthy();
  });

  it("matches students strictly by id -> register_number -> roll_number -> email", () => {
    expect(
      matchStudentForAssessment(
        { studentId: "", roll: "24BCA001", email: "wrong@example.com" },
        h.students
      ).matchedBy
    ).toBe("register_number");

    expect(
      matchStudentForAssessment(
        { studentId: "", roll: "02", email: "" },
        h.students
      ).matchedBy
    ).toBe("roll_number");

    expect(
      matchStudentForAssessment(
        { studentId: "", roll: "UNKNOWN", email: "priya@example.com" },
        h.students
      ).matchedBy
    ).toBe("email");

    expect(
      matchStudentForAssessment(
        { studentId: "", roll: "NOPE", email: "nope@example.com" },
        h.students
      ).student
    ).toBeNull();
  });

  it("validates rows and applies defaults only to blank fields", () => {
    const out = validateSkillAssessmentRows(
      [
        {
          "Student Name": "Arun Kumar",
          Email: "arun@example.com",
          Roll: "24BCA001",
          "Test Start Date": "",
          "Test Link": "",
          "Test Name": "",
          "Candidate Score": "78",
        },
      ],
      h.students,
      {
        defaultTestName: "Aptitude Test 1",
        defaultTestStartDate: "2026-12-27",
        defaultTestLink: "https://example.com/test-1",
        defaultSubject: "Aptitude",
      }
    );
    expect(out[0].errors).toEqual([]);
    expect(out[0].testName).toBe("Aptitude Test 1");
    expect(out[0].testStartDate).toBe("2026-12-27");
    expect(out[0].testLink).toBe("https://example.com/test-1");
    expect(out[0].candidateScore).toBe(78);
    expect(out[0].subject).toBe("Aptitude");
  });
});

describe("/api/skill-assessments", () => {
  beforeEach(() => {
    h.runs.length = 0;
    h.allQueries.length = 0;
    h.authState.role = "mentor";
    h.authState.id = "m1";
    h.authState.reference_id = "m1";
    h.authState.college_id = "col_1";
  });

  it("imports valid rows, deduplicates duplicate entries in same file, and reports invalid rows", async () => {
    const req = new Request("http://localhost/api/skill-assessments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "bulk_import",
        collegeId: "col_1",
        department: "BCA",
        semester: "Semester 4",
        section: "A",
        classGroup: "BCA - Semester 4 - A",
        subject: "ML",
        rows: [
          {
            "Student Name": "Arun Kumar",
            Email: "arun@example.com",
            Roll: "24BCA001",
            "Test Start Date": "27/12/2026",
            "Test Link": "https://example.com/ml-test",
            "Test Name": "ML Skill Test 1",
            "Candidate Score": "80",
          },
          {
            "Student Name": "Arun Kumar",
            Email: "arun@example.com",
            Roll: "24BCA001",
            "Test Start Date": "27/12/2026",
            "Test Link": "https://example.com/ml-test",
            "Test Name": "ML Skill Test 1",
            "Candidate Score": "92",
          },
          {
            "Student Name": "Ghost Student",
            Email: "ghost@example.com",
            Roll: "999",
            "Test Start Date": "2026-12-27",
            "Test Link": "",
            "Test Name": "ML Skill Test 1",
            "Candidate Score": "50",
          },
        ],
      }),
    });

    const res = await POST(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.importedCount).toBe(1);
    expect(json.errorCount).toBe(1);
    expect(h.runs.length).toBe(1);
    expect(h.runs[0].sql).toContain("INSERT INTO skill_assessments");
    expect(h.runs[0].params).toContain(92);
  });

  it("scopes GET requests for students strictly to their own student_id", async () => {
    h.authState.role = "student";
    h.authState.id = "u_st_1";
    h.authState.reference_id = "st_1";

    const res = await GET(new Request("http://localhost/api/skill-assessments?collegeId=col_1"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    const q = h.allQueries[0];
    expect(q.sql).toContain("student_id = ?");
    expect(q.params).toContain("st_1");
  });
});
