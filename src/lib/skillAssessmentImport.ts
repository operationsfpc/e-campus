import { isValidYmdDate } from "./skillTaskDates";

export const SKILL_ASSESSMENT_TEMPLATE_HEADERS = [
  "Student Name",
  "Email",
  "Roll",
  "Test Start Date",
  "Test Link",
  "Test Name",
  "Candidate Score",
] as const;

export interface AssessmentStudentCandidate {
  id: string;
  name?: string | null;
  email?: string | null;
  register_number?: string | null;
  roll_number?: string | null;
  classGroup?: string | null;
  department?: string | null;
  semester?: string | null;
  status?: string | null;
}

export interface ParsedAssessmentFields {
  studentId: string;
  studentName: string;
  email: string;
  roll: string;
  rawTestStartDate: unknown;
  rawTestLink: unknown;
  testName: string;
  rawCandidateScore: unknown;
  subject: string;
  rawWeekNumber: unknown;
}

export interface NormalizedAssessmentRow {
  rowIndex: number;
  studentId: string;
  studentName: string;
  email: string;
  roll: string;
  matchedBy: "student_id" | "register_number" | "roll_number" | "email" | null;
  testStartDate: string | null;
  testLink: string | null;
  testName: string;
  candidateScore: number | null;
  subject: string;
  weekNumber: number | null;
  errors: string[];
  warnings: string[];
}

const BLANK_SENTINELS = new Set(["", "-", "—", "–", "n/a", "na", "nil", "none", "null", "undefined"]);

function normalizeKey(key: string): string {
  return String(key || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function normalizeIdToken(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

function isBlankValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "number") return false;
  if (value instanceof Date) return Number.isNaN(value.getTime());
  return BLANK_SENTINELS.has(String(value).trim().toLowerCase());
}

/**
 * Picks the first non-empty field matching any normalized header alias.
 */
function pickField(normalizedMap: Map<string, unknown>, aliases: string[]): unknown {
  for (const alias of aliases) {
    const key = normalizeKey(alias);
    if (normalizedMap.has(key)) {
      const value = normalizedMap.get(key);
      if (value !== undefined && value !== null && String(value).trim() !== "") {
        return value;
      }
    }
  }
  return "";
}

export function extractAssessmentRowFields(rawRow: Record<string, unknown>): ParsedAssessmentFields {
  const normalizedMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(rawRow || {})) {
    normalizedMap.set(normalizeKey(k), v);
  }

  return {
    studentId: String(pickField(normalizedMap, ["Student ID", "student_id", "ID"])).trim(),
    studentName: String(
      pickField(normalizedMap, ["Student Name", "Students Name", "Candidate Name", "Name", "student_name"])
    ).trim(),
    email: String(
      pickField(normalizedMap, ["Email", "Student Email", "Mail ID", "Email ID", "student_email", "Candidate Email"])
    )
      .trim()
      .toLowerCase(),
    roll: String(
      pickField(normalizedMap, [
        "Roll",
        "Roll No",
        "Roll Number",
        "Register No",
        "Register Number",
        "Reg No",
        "Reg Number",
        "roll_number",
        "register_number",
      ])
    ).trim(),
    rawTestStartDate: pickField(normalizedMap, [
      "Test Start Date",
      "Start Date",
      "Assessment Date",
      "Test Date",
      "Date",
      "test_start_date",
    ]),
    rawTestLink: pickField(normalizedMap, [
      "Test Link",
      "Assessment Link",
      "Test URL",
      "Link",
      "URL",
      "test_link",
    ]),
    testName: String(
      pickField(normalizedMap, ["Test Name", "Assessment Name", "Quiz Name", "Exam Name", "test_name"])
    ).trim(),
    rawCandidateScore: pickField(normalizedMap, [
      "Candidate Score",
      "Score",
      "Marks",
      "Obtained Score",
      "Points",
      "candidate_score",
    ]),
    subject: String(pickField(normalizedMap, ["Subject", "Skill Subject", "Course"])).trim(),
    rawWeekNumber: pickField(normalizedMap, ["Week Number", "Week", "week_number"]),
  };
}

/**
 * Normalizes spreadsheet date inputs to YYYY-MM-DD, supporting Excel serials,
 * ISO dates, and Indian DD/MM/YYYY | DD-MM-YYYY | DD.MM.YYYY formats.
 */
export function normalizeAssessmentDate(raw: unknown): { value: string | null; error?: string } {
  if (isBlankValue(raw)) return { value: null };

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { value: null, error: "Invalid date value" };
    const ymd = raw.toISOString().slice(0, 10);
    const year = Number(ymd.slice(0, 4));
    if (year < 2020 || year > 2035) {
      return { value: null, error: `Suspicious year (${year}) in date "${ymd}"` };
    }
    return { value: ymd };
  }

  // Excel serial number (e.g. 46375)
  if (typeof raw === "number" || /^\d{5}(\.\d+)?$/.test(String(raw).trim())) {
    const serial = Number(raw);
    if (Number.isFinite(serial) && serial >= 30000 && serial <= 70000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000;
      const ymd = new Date(utcMs).toISOString().slice(0, 10);
      const year = Number(ymd.slice(0, 4));
      if (isValidYmdDate(ymd) && year >= 2020 && year <= 2035) {
        return { value: ymd };
      }
      return { value: null, error: `Out-of-range Excel date "${ymd}"` };
    }
  }

  const text = String(raw).trim();

  // ISO YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss...
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const ymd = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    const year = Number(isoMatch[1]);
    if (!isValidYmdDate(ymd)) return { value: null, error: `Invalid calendar date "${text}"` };
    if (year < 2020 || year > 2035) return { value: null, error: `Suspicious year (${year}) in "${text}"` };
    return { value: ymd };
  }

  // Indian DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (2- or 4-digit year)
  const dmyMatch = text.match(/^(\d{1,2})[./\-](\d{1,2})[./\-](\d{2,4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (dmyMatch[3].length === 2) year = 2000 + year;
    if (year < 2020 || year > 2035) {
      return { value: null, error: `Suspicious year (${year}) in date "${text}"` };
    }
    const ymd = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!isValidYmdDate(ymd)) return { value: null, error: `Invalid calendar date "${text}"` };
    return { value: ymd };
  }

  return { value: null, error: `Unrecognized date format "${text}" (use YYYY-MM-DD or DD/MM/YYYY)` };
}

/**
 * Validates optional HTTP/HTTPS test links and rejects placeholder URLs like /null/null.
 */
export function normalizeAssessmentUrl(raw: unknown): { value: string | null; error?: string } {
  if (isBlankValue(raw)) return { value: null };
  const text = String(raw).trim();
  if (/\/null(\/|$)/i.test(text)) {
    return { value: null, error: `Invalid placeholder URL "${text}"` };
  }
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { value: null, error: `Test link must start with http:// or https:// ("${text}")` };
    }
    if (!parsed.hostname || (!parsed.hostname.includes(".") && parsed.hostname !== "localhost")) {
      return { value: null, error: `Invalid host in test link "${text}"` };
    }
    return { value: text };
  } catch {
    return { value: null, error: `Invalid URL "${text}"` };
  }
}

export function parseCandidateScore(raw: unknown): { value: number | null; error?: string } {
  if (isBlankValue(raw)) return { value: null };
  const cleaned = String(raw).replace(/,/g, "").trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { value: null, error: `Invalid score "${String(raw).trim()}"` };
  }
  if (num < 0) {
    return { value: null, error: `Candidate score cannot be negative (${num})` };
  }
  return { value: Math.round(num * 100) / 100 };
}

export function parseOptionalWeekNumber(raw: unknown): { value: number | null; error?: string } {
  if (isBlankValue(raw)) return { value: null };
  const num = Number(String(raw).trim().replace(/^w(?:eek)?\s*/i, ""));
  if (!Number.isInteger(num) || num < 1 || num > 15) {
    return { value: null, error: `Week must be between 1 and 15 ("${String(raw).trim()}")` };
  }
  return { value: num };
}

export function matchStudentForAssessment<T extends AssessmentStudentCandidate>(
  fields: Pick<ParsedAssessmentFields, "studentId" | "roll" | "email">,
  students: T[]
): { student: T | null; matchedBy: NormalizedAssessmentRow["matchedBy"]; reason?: string } {
  const idToken = normalizeIdToken(fields.studentId);
  const rollToken = normalizeIdToken(fields.roll);
  const emailToken = fields.email.trim().toLowerCase();

  if (idToken) {
    const found = students.find((s) => normalizeIdToken(s.id) === idToken);
    if (found) return { student: found, matchedBy: "student_id" };
  }

  if (rollToken) {
    const byReg = students.find((s) => normalizeIdToken(s.register_number) === rollToken);
    if (byReg) return { student: byReg, matchedBy: "register_number" };

    const byRoll = students.find((s) => normalizeIdToken(s.roll_number) === rollToken);
    if (byRoll) return { student: byRoll, matchedBy: "roll_number" };

    const byId = students.find((s) => normalizeIdToken(s.id) === rollToken);
    if (byId) return { student: byId, matchedBy: "student_id" };
  }

  if (emailToken) {
    const byEmail = students.find((s) => String(s.email || "").trim().toLowerCase() === emailToken);
    if (byEmail) return { student: byEmail, matchedBy: "email" };
  }

  if (!idToken && !rollToken && !emailToken) {
    return { student: null, matchedBy: null, reason: "Missing Roll and Email to identify student" };
  }

  return {
    student: null,
    matchedBy: null,
    reason: `No student matched Roll "${fields.roll || "—"}" or Email "${fields.email || "—"}"`,
  };
}

export interface ValidateAssessmentDefaults {
  defaultTestName?: string;
  defaultTestStartDate?: string;
  defaultTestLink?: string;
  defaultSubject?: string;
  defaultWeekNumber?: number | null;
}

export function validateSkillAssessmentRows(
  rawRows: Record<string, unknown>[],
  students: AssessmentStudentCandidate[],
  defaults: ValidateAssessmentDefaults = {}
): NormalizedAssessmentRow[] {
  return rawRows.map((raw, idx) => {
    const fields = extractAssessmentRowFields(raw);
    const errors: string[] = [];
    const warnings: string[] = [];

    const match = matchStudentForAssessment(fields, students);
    if (!match.student) {
      errors.push(match.reason || "Student not found");
    }

    const testName = fields.testName || (defaults.defaultTestName || "").trim();
    if (!testName) {
      errors.push("Test Name is required");
    }

    const parsedDate = normalizeAssessmentDate(fields.rawTestStartDate);
    let testStartDate = parsedDate.value;
    if (parsedDate.error) {
      errors.push(parsedDate.error);
    } else if (!testStartDate && defaults.defaultTestStartDate) {
      const defDate = normalizeAssessmentDate(defaults.defaultTestStartDate);
      if (defDate.error) errors.push(defDate.error);
      else testStartDate = defDate.value;
    }

    const parsedLink = normalizeAssessmentUrl(fields.rawTestLink);
    let testLink = parsedLink.value;
    if (parsedLink.error) {
      errors.push(parsedLink.error);
    } else if (!testLink && defaults.defaultTestLink) {
      const defLink = normalizeAssessmentUrl(defaults.defaultTestLink);
      if (defLink.error) errors.push(defLink.error);
      else testLink = defLink.value;
    }

    const parsedScore = parseCandidateScore(fields.rawCandidateScore);
    if (parsedScore.error) {
      errors.push(parsedScore.error);
    } else if (parsedScore.value === null) {
      warnings.push("Score blank");
    }

    const parsedWeek = parseOptionalWeekNumber(fields.rawWeekNumber);
    let weekNumber = parsedWeek.value;
    if (parsedWeek.error) {
      errors.push(parsedWeek.error);
    } else if (weekNumber === null && defaults.defaultWeekNumber) {
      weekNumber = defaults.defaultWeekNumber;
    }

    const subject = fields.subject || (defaults.defaultSubject || "").trim() || "Skill Assessment";

    return {
      rowIndex: idx + 2, // 1-based Excel row number (header = row 1)
      studentId: match.student?.id || fields.studentId,
      studentName: match.student?.name || fields.studentName,
      email: match.student?.email || fields.email,
      roll:
        match.student?.register_number ||
        match.student?.roll_number ||
        fields.roll ||
        match.student?.id ||
        "",
      matchedBy: match.matchedBy,
      testStartDate,
      testLink,
      testName,
      candidateScore: parsedScore.value,
      subject,
      weekNumber,
      errors,
      warnings,
    };
  });
}

export function buildSkillAssessmentTemplateFilename(parts: {
  department?: string;
  semester?: string;
  section?: string;
  subject?: string;
}): string {
  const clean = (v?: string) =>
    String(v || "")
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  const segments = [
    "Skill_Assessment_Template",
    clean(parts.department) || "Department",
    clean(parts.semester),
    parts.section ? `Sec_${clean(parts.section)}` : "All_Sections",
    parts.subject ? clean(parts.subject) : "",
  ].filter(Boolean);
  return `${segments.join("_")}.xlsx`;
}
