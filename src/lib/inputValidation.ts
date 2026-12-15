export function isValidCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day;
}

export interface StrictClockTime {
  minutes: number;
  canonical: string;
}

/** Strict 12/24-hour clock parser for API boundaries. */
export function parseStrictClockTime(value: unknown): StrictClockTime | null {
  const match = String(value ?? "").trim().match(/^(\d{1,2})(?:(?::|\.)(\d{1,2}))?\s*(AM|PM)?$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  const suffix = match[3]?.toUpperCase();
  if (!Number.isInteger(minute) || minute > 59) return null;
  if (suffix) {
    if (hour < 1 || hour > 12) return null;
    if (suffix === "PM" && hour < 12) hour += 12;
    if (suffix === "AM" && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  const displayHour = hour % 12 || 12;
  return {
    minutes: hour * 60 + minute,
    canonical: `${String(displayHour).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`,
  };
}
