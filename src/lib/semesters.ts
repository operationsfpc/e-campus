/**
 * Semester option lists (MD-M20).
 *
 * These dropdowns used to be re-typed as literal arrays in ten places across
 * MentorDashboard, CAMDashboard and AdminDashboard, with some sites listing six
 * semesters and others eight. A change to the academic structure therefore had
 * to be made in every copy, and a three-year programme could offer semesters it
 * does not have.
 */

export const MAX_PROGRAM_YEARS = 4;

export function getSemestersForCourse(years?: number | string | null): string[] {
  const parsed = typeof years === "string" ? parseInt(years, 10) : years;
  const safeYears = Number.isFinite(parsed as number)
    ? Math.min(Math.max(Math.trunc(parsed as number), 1), MAX_PROGRAM_YEARS)
    : 3;
  return Array.from({ length: safeYears * 2 }, (_, i) => `Semester ${i + 1}`);
}

/**
 * Academic-term parity used across the portal: the odd semester runs
 * June–November, the even semester December–May (see CAMDashboard's
 * calculateSemesterForCourse, which this generalises).
 */
export function getCurrentTermParity(date: Date = new Date()): "odd" | "even" {
  const month = date.getMonth() + 1;
  return month >= 6 && month <= 11 ? "odd" : "even";
}

/**
 * The semester of academic year `year` (1-based) that is running NOW:
 * Year 1 → Semester 1 (odd term) or Semester 2 (even term), etc. This is
 * the correct default when a form asks "which semester of this year" —
 * hardcoding the year's first (odd) semester silently misfiles even-term
 * cohorts (the Kamaraj Sem 2/4 bug).
 */
export function getCurrentTermSemesterForYear(year: number, date: Date = new Date()): number {
  const safeYear = Math.max(1, Math.trunc(year) || 1);
  return getCurrentTermParity(date) === "even" ? safeYear * 2 : safeYear * 2 - 1;
}

/**
 * The semester a cohort that started on `course.start_date` has reached
 * today, clamped to the programme length. Null when the course carries no
 * usable start date (callers should fall back to enrolled-student data or
 * require an explicit choice, not Semester 1).
 */
export function getCurrentSemesterForCourse(
  course?: { start_date?: string | null; years?: number | string | null } | null,
  date: Date = new Date()
): number | null {
  if (!course?.start_date) return null;
  const start = new Date(course.start_date);
  if (Number.isNaN(start.getTime())) return null;
  const years = typeof course.years === "string" ? parseInt(course.years, 10) : course.years;
  const maxSem = (Number.isFinite(years as number) ? Math.max(1, Math.trunc(years as number)) : 3) * 2;
  let yearIndex = date.getFullYear() - start.getFullYear();
  if (date.getMonth() + 1 < 6) yearIndex -= 1;
  yearIndex = Math.max(0, yearIndex);
  const sem = getCurrentTermParity(date) === "odd" ? 2 * yearIndex + 1 : 2 * yearIndex + 2;
  return Math.min(maxSem, Math.max(1, sem));
}

/** Longest programme the portal supports — used when no course/department is in scope. */
export const ALL_SEMESTERS = getSemestersForCourse(MAX_PROGRAM_YEARS);

/** Fallback for three-year programmes. */
export const DEFAULT_SEMESTERS = getSemestersForCourse(3);
