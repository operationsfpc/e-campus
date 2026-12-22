/**
 * Student statuses excluded from active class rosters (attendance, trackers,
 * student logs, semester promotion, and campus coding overviews).
 *
 * CM Student Directory can still filter for and view these records explicitly.
 */
export const INACTIVE_STUDENT_STATUSES = new Set([
  "graduated",
  "left",
  "discontinued",
]);

export function normalizeStudentStatus(status?: string | null): string {
  return String(status || "Active").trim().toLowerCase();
}

export function isActiveStudentStatus(status?: string | null): boolean {
  return !INACTIVE_STUDENT_STATUSES.has(normalizeStudentStatus(status));
}
