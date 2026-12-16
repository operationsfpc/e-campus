import {
  getInstitutionDateStr,
  getInstitutionDateStrOffset,
  getLocalDateStr,
  shiftDateStr,
} from "./localDate";
import { parseDbDate } from "./utils";

export interface SkillTaskDateLike {
  date_from?: string | Date | null;
  date_to?: string | Date | null;
  created_at?: string | Date | null;
  updated_at?: string | Date | null;
}

const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function coerceDateInput(value?: string | Date | null): string {
  if (!value) return "";
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : getInstitutionDateStr(value);
  }
  return typeof value === "string" ? value.trim() : "";
}

/** Validates YYYY-MM-DD syntax and real calendar existence (e.g. rejects 2026-02-30). */
export function isValidYmdDate(value?: string | null): value is string {
  if (!value || typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!YMD_PATTERN.test(trimmed)) return false;
  const [y, m, d] = trimmed.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return !Number.isNaN(utc.getTime()) && utc.toISOString().slice(0, 10) === trimmed;
}

/** Counts inclusive calendar days between two valid YYYY-MM-DD dates (minimum 1). */
export function countInclusiveTaskDays(dateFrom: string, dateTo: string): number {
  if (!isValidYmdDate(dateFrom) || !isValidYmdDate(dateTo)) return 0;
  const [fy, fm, fd] = dateFrom.split("-").map(Number);
  const [ty, tm, td] = dateTo.split("-").map(Number);
  const diffDays = Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / (24 * 60 * 60 * 1000)
  );
  return diffDays >= 0 ? diffDays + 1 : 0;
}

/** Prefill dates for the Mentor Assign / Edit Skill Task modal. */
export function getDefaultSkillTaskDateRange(task?: SkillTaskDateLike | null): {
  dateFrom: string;
  dateTo: string;
} {
  if (!task) {
    return {
      dateFrom: getLocalDateStr(),
      dateTo: getInstitutionDateStrOffset(7),
    };
  }
  const rawFrom = coerceDateInput(task.date_from);
  const rawTo = coerceDateInput(task.date_to);
  const fallbackFrom =
    task.created_at || task.updated_at
      ? getInstitutionDateStr(parseDbDate(task.created_at || task.updated_at || undefined))
      : getLocalDateStr();
  const dateFrom = isValidYmdDate(rawFrom) ? rawFrom : fallbackFrom;
  const dateTo = isValidYmdDate(rawTo) ? rawTo : shiftDateStr(dateFrom, 7);
  return { dateFrom, dateTo };
}

/**
 * Resolves display dates and server-authoritative IST window bounds for a weekly skill task.
 * Legacy rows without date_from / date_to preserve the historical 7-day window from creation/update.
 * Supports both ISO strings (JSON) and native Date objects (node-pg timestamp columns).
 */
export function resolveSkillTaskWindow(task: SkillTaskDateLike) {
  const rawFrom = coerceDateInput(task.date_from);
  const rawTo = coerceDateInput(task.date_to);
  const hasExplicitFrom = isValidYmdDate(rawFrom);
  const hasExplicitTo = isValidYmdDate(rawTo);

  const fallbackTimestamp = task.created_at || task.updated_at || undefined;
  const fallbackAssignedDate =
    hasExplicitFrom && hasExplicitTo ? parseDbDate(rawFrom) : parseDbDate(fallbackTimestamp);
  const dateFromStr = hasExplicitFrom
    ? rawFrom
    : getInstitutionDateStr(fallbackAssignedDate);
  const dateToStr = hasExplicitTo
    ? rawTo
    : shiftDateStr(dateFromStr, 7);

  const startEpoch = hasExplicitFrom
    ? new Date(`${rawFrom}T00:00:00+05:30`).getTime()
    : fallbackAssignedDate.getTime();

  const deadlineEpoch = hasExplicitTo
    ? new Date(`${rawTo}T23:59:59.999+05:30`).getTime()
    : hasExplicitFrom
      ? new Date(`${shiftDateStr(rawFrom, 7)}T23:59:59.999+05:30`).getTime()
      : parseDbDate(task.updated_at || task.created_at || undefined).getTime() +
        7 * 24 * 60 * 60 * 1000;

  return {
    hasExplicitFrom,
    hasExplicitTo,
    dateFromStr,
    dateToStr,
    assignedDateObj: hasExplicitFrom ? parseDbDate(rawFrom) : fallbackAssignedDate,
    deadlineDateObj: hasExplicitTo || hasExplicitFrom ? parseDbDate(dateToStr) : new Date(deadlineEpoch),
    startEpoch,
    deadlineEpoch,
  };
}
