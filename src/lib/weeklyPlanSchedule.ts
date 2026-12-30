import { parseTimeToMinutes } from "@/lib/utils";

/**
 * Pure view-model helpers for the weekly plan schedule (day-wise grouping + weekly wrap).
 *
 * These live outside WeeklyPlanStudio.tsx on purpose: the day grouping, ordering and
 * roll-up maths are the part most likely to regress, and they can be unit tested here
 * without pulling in React, lucide-react or the app contexts.
 */

export type TeachingMode =
  | "Theory"
  | "Lab / Practical"
  | "Hands-on Coding"
  | "Project Work"
  | "Assessment / Quiz"
  | "Revision";

export interface DailySessionTask {
  slotId?: string;
  day: string;
  dayOrder?: string;
  /** "cam" = assigned via CAM daily config. Undefined when CAM has NOT set one — the UI then shows nothing. */
  dayOrderSource?: "cam";
  date?: string;
  periodSlot?: string;
  topic: string;
  objectives: string;
  teachingMode: TeachingMode;
  materialUrl?: string;
  status: "Planned" | "Completed" | "Rescheduled";
  conductedStatus?: "Completed" | "Pending";
  /** Delivery outcome synced from academic_tracker via weekly_plan_id */
  deliveryStatus?: "as_planned" | "with_changes" | "not_conducted" | "pending";
  actualTopic?: string;
  deliveryRemarks?: string;
  matchedTracker?: unknown;
}

/** One calendar day of the week, with its periods already ordered by slot time. */
export interface DayGroup {
  /** Stable key: the ISO date when known, else the weekday name, else "Unscheduled". */
  key: string;
  /** Weekday name, e.g. "Monday" (may be empty for legacy rows). */
  day: string;
  /** ISO date (YYYY-MM-DD) when the plan carries one. */
  date?: string;
  /** "Day 1" .. "Day 6", "None", or undefined when the CM has not configured it. */
  dayOrder?: string;
  /** True when every row of this day is a holiday row. */
  isHoliday: boolean;
  tasks: DailySessionTask[];
  /** Periods with a non-empty topic (same predicate as the audit KPI cards). */
  planned: number;
  /** Planned periods that are marked Completed in the academic tracker. */
  conducted: number;
  pending: number;
  /** completed / planned, 0 when nothing is planned. */
  pct: number;
}

/** Week level roll-up rendered in the wrap strip and the wrap-up footer row. */
export interface WeekWrap {
  planned: number;
  conducted: number;
  pending: number;
  /** Number of days that actually have at least one planned period. */
  days: number;
  completionPct: number;
  firstDate?: string;
  lastDate?: string;
  /** Planned periods that carry no date at all. */
  unassigned: number;
  /** Number of all-holiday days. */
  holidays: number;
  /** Non-holiday rows, including blank ones. */
  totalRows: number;
}

const WEEKDAY_INDEX: Record<string, number> = {
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
  sunday: 7
};

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Helper: A row is a holiday marker (CM marked the day off) rather than a teaching period.
export function isHolidayTask(task: DailySessionTask): boolean {
  const slot = String(task?.periodSlot || "").toLowerCase();
  const order = String(task?.dayOrder || "").toLowerCase();
  return slot.includes("holiday") || order.includes("holiday");
}

// Helper: A period counts as "planned" only when the mentor wrote a topic.
export function isTaskPlanned(task: DailySessionTask): boolean {
  return Boolean(String(task?.topic || "").trim());
}

// Helper: Conducted = tracker says as_planned/with_changes (never not_conducted), or legacy Completed.
export function isTaskConducted(task: DailySessionTask): boolean {
  if (task?.deliveryStatus === "not_conducted") return false;
  if (task?.deliveryStatus === "as_planned" || task?.deliveryStatus === "with_changes") return true;
  return task?.conductedStatus === "Completed" || task?.status === "Completed";
}

// Helper: Sort key for a period slot inside a day ("09:00 - 09:50" -> 540 minutes).
// Unparseable / empty slots sort last but keep their original relative order.
export function periodSlotOrder(slot?: string): number {
  const s = String(slot || "").trim();
  if (!s) return Number.MAX_SAFE_INTEGER;
  const minutes = parseTimeToMinutes(s);
  return minutes > 0 ? minutes : Number.MAX_SAFE_INTEGER - 1;
}

// Helper: Grouping key — date first, then weekday name for legacy plans, then Unscheduled.
export function sessionDayKey(task: DailySessionTask): string {
  const date = String(task?.date || "").trim();
  if (date) return date;
  const day = String(task?.day || "").trim();
  return day || "Unscheduled";
}

// Helper: "2026-01-12" -> "Monday". Returns "" for anything that is not an ISO date.
export function isoDateWeekday(date?: string): string {
  const d = String(date || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "";
  const parsed = new Date(`${d}T00:00:00`);
  if (isNaN(parsed.getTime())) return "";
  return WEEKDAY_NAMES[parsed.getDay()];
}

// Helper: "2026-01-12" -> "12 Jan". Returns "" when the input is not an ISO date.
export function formatShortDate(date?: string): string {
  const d = String(date || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "";
  const month = parseInt(d.slice(5, 7), 10);
  const day = parseInt(d.slice(8, 10), 10);
  if (!month || !day) return "";
  return `${day} ${MONTH_SHORT[month - 1] || ""}`.trim();
}

// Helper: Group a flat session_plan into ordered days (Tue before Mon input still renders Mon first).
export function groupSessionTasksByDay(tasks: DailySessionTask[]): DayGroup[] {
  if (!Array.isArray(tasks) || tasks.length === 0) return [];

  const buckets = new Map<string, { group: DayGroup; firstIndex: number; raw: DailySessionTask[] }>();

  tasks.forEach((task, index) => {
    const key = sessionDayKey(task);
    let bucket = buckets.get(key);

    if (!bucket) {
      bucket = {
        firstIndex: index,
        raw: [],
        group: {
          key,
          day: String(task?.day || "").trim(),
          date: String(task?.date || "").trim() || undefined,
          dayOrder: String(task?.dayOrder || "").trim() || undefined,
          isHoliday: false,
          tasks: [],
          planned: 0,
          conducted: 0,
          pending: 0,
          pct: 0
        }
      };
      buckets.set(key, bucket);
    }

    if (!bucket.group.date) {
      bucket.group.date = String(task?.date || "").trim() || undefined;
    }
    if (!bucket.group.day) {
      bucket.group.day = String(task?.day || "").trim();
    }
    if (!bucket.group.dayOrder) {
      bucket.group.dayOrder = String(task?.dayOrder || "").trim() || undefined;
    }

    bucket.raw.push(task);
  });

  const entries = Array.from(buckets.values()).map(bucket => {
    // Order periods inside the day by slot start time, falling back to arrival order.
    const ordered = bucket.raw
      .map((task, i) => ({ task, i }))
      .sort((a, b) => periodSlotOrder(a.task.periodSlot) - periodSlotOrder(b.task.periodSlot) || a.i - b.i)
      .map(entry => entry.task);

    const teachingTasks = ordered.filter(task => !isHolidayTask(task));
    const plannedTasks = teachingTasks.filter(isTaskPlanned);
    const planned = plannedTasks.length;
    const conducted = plannedTasks.filter(isTaskConducted).length;

    return {
      firstIndex: bucket.firstIndex,
      group: {
        ...bucket.group,
        tasks: ordered,
        // A day is a holiday only when it has no real teaching rows at all.
        isHoliday: teachingTasks.length === 0,
        planned,
        conducted,
        pending: Math.max(0, planned - conducted),
        pct: planned > 0 ? Math.round((conducted / planned) * 100) : 0
      } as DayGroup
    };
  });

  entries.sort((a, b) => {
    const rankA = a.group.date ? 0 : a.group.key === "Unscheduled" ? 2 : 1;
    const rankB = b.group.date ? 0 : b.group.key === "Unscheduled" ? 2 : 1;
    if (rankA !== rankB) return rankA - rankB;

    if (rankA === 0) {
      const cmp = String(a.group.date).localeCompare(String(b.group.date));
      if (cmp !== 0) return cmp;
    } else if (rankA === 1) {
      const wa = WEEKDAY_INDEX[a.group.day.toLowerCase()] ?? 99;
      const wb = WEEKDAY_INDEX[b.group.day.toLowerCase()] ?? 99;
      if (wa !== wb) return wa - wb;
    }

    return a.firstIndex - b.firstIndex;
  });

  return entries.map(entry => entry.group);
}

/* ────────────────────────────── Review queue ────────────────────────────── */

/** Minimum fields a plan needs to get a stable, human-readable reference. */
export interface PlanRefInput {
  id: string;
  week_number?: number | null;
  subject?: string | null;
}

/** "Communication Skills" -> "COMM" (<=4 alphanumerics, "GEN" when nothing usable). */
export function planRefSubjectToken(subject?: string | null): string {
  const token = String(subject || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
  return token || "GEN";
}

/**
 * Human-readable plan reference: `WP-<week>-<SUBJ4>-<last N of id>`.
 * The id tail is what makes it unique; subject/week are what makes it recognisable.
 */
export function formatPlanRef(plan: PlanRefInput, idChars = 4): string {
  const id = String(plan?.id || "").replace(/[^A-Za-z0-9]/g, "");
  const week = Number(plan?.week_number);
  const weekToken = Number.isFinite(week) && week > 0 ? String(week) : "?";
  const tail = id.slice(-Math.max(4, idChars)).toUpperCase() || "????";
  return `WP-${weekToken}-${planRefSubjectToken(plan?.subject)}-${tail}`;
}

/**
 * Map every plan id to a unique reference. Collisions (same week/subject/id tail)
 * are resolved by widening the id tail, so two plans never share a token.
 */
export function buildPlanRefMap(plans: PlanRefInput[]): Map<string, string> {
  const owners = new Map<string, string>();
  const out = new Map<string, string>();

  for (const plan of plans || []) {
    const id = String(plan?.id || "");
    if (!id || out.has(id)) continue;

    let picked = "";
    for (const chars of [4, 6, 8, Math.max(4, id.length)]) {
      const candidate = formatPlanRef(plan, chars);
      const owner = owners.get(candidate);
      if (!owner || owner === id) {
        picked = candidate;
        break;
      }
    }
    if (!picked) picked = formatPlanRef(plan, Math.max(4, id.length));

    owners.set(picked, id);
    out.set(id, picked);
  }

  return out;
}

export type PlanQueueBucket = "pending" | "revision" | "verified" | "draft";

/** Status -> queue bucket. Unknown statuses fall into "draft" so they stay visible. */
export function planQueueBucket(status?: string | null): PlanQueueBucket {
  const s = String(status || "").trim().toLowerCase();
  if (s === "verified") return "verified";
  if (s === "needs revision") return "revision";
  if (s === "submitted") return "pending";
  return "draft";
}

export interface QueuePlanLike {
  status?: string | null;
  submitted_at?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  verified_at?: string | null;
}

/**
 * Epoch ms of the moment the plan entered its current queue bucket (0 when unknown).
 * Pending ages from submission; a revision ages from when the SME sent it back
 * (verified_at), not from the original submission, so being touched again does not
 * reset the mentor-blocked clock (or the reverse: an old submission must not make a
 * fresh revision look ancient).
 */
export function planQueueTimestamp(plan: QueuePlanLike): number {
  const bucket = planQueueBucket(plan?.status);
  const raw =
    bucket === "revision"
      ? plan?.verified_at || plan?.updated_at || plan?.submitted_at || plan?.created_at || ""
      : bucket === "verified"
      ? plan?.verified_at || plan?.submitted_at || plan?.updated_at || plan?.created_at || ""
      : plan?.submitted_at || plan?.updated_at || plan?.created_at || "";
  const ts = Date.parse(String(raw));
  return Number.isFinite(ts) ? ts : 0;
}

const QUEUE_WEIGHT: Record<PlanQueueBucket, number> = {
  // Revision requests are actionable first: the mentor is blocked on them.
  revision: 0,
  pending: 1,
  verified: 2,
  draft: 3
};

/**
 * Order for the review queue: revision requests, then pending (oldest first — FIFO,
 * so nothing waits forever), then verified/draft (newest first).
 */
export function sortPlansForQueue<T extends QueuePlanLike>(plans: T[]): T[] {
  return [...(plans || [])].sort((a, b) => {
    const bucketA = planQueueBucket(a.status);
    const bucketB = planQueueBucket(b.status);
    if (bucketA !== bucketB) return QUEUE_WEIGHT[bucketA] - QUEUE_WEIGHT[bucketB];

    const timeA = planQueueTimestamp(a);
    const timeB = planQueueTimestamp(b);
    if (timeA !== timeB) {
      return bucketA === "revision" || bucketA === "pending" ? timeA - timeB : timeB - timeA;
    }
    return 0;
  });
}

/** Whole days a plan has been sitting in the queue, or null when it has no timestamp. */
export function daysWaiting(plan: QueuePlanLike, now: Date | number): number | null {
  const ts = planQueueTimestamp(plan);
  if (!ts) return null;
  const nowMs = typeof now === "number" ? now : now.getTime();
  return Math.max(0, Math.floor((nowMs - ts) / 86_400_000));
}

export interface QueueCounts {
  pending: number;
  revision: number;
  verified: number;
  draft: number;
  total: number;
}

export function countQueueBuckets(plans: QueuePlanLike[]): QueueCounts {
  const counts: QueueCounts = { pending: 0, revision: 0, verified: 0, draft: 0, total: 0 };
  (plans || []).forEach(plan => {
    counts[planQueueBucket(plan.status)] += 1;
    counts.total += 1;
  });
  return counts;
}

// Helper: Week level roll-up over the grouped days (holidays excluded from the denominator).
export function computeWeekWrap(groups: DayGroup[]): WeekWrap {
  let planned = 0;
  let conducted = 0;
  let days = 0;
  let holidays = 0;
  let unassigned = 0;
  let totalRows = 0;
  const dates: string[] = [];

  (groups || []).forEach(group => {
    // Holidays stay inside the week span, so they still contribute to first/last date.
    if (group.date) dates.push(group.date);

    if (group.isHoliday) {
      holidays += 1;
      return;
    }
    totalRows += group.tasks.length;
    planned += group.planned;
    conducted += group.conducted;
    if (group.planned > 0) days += 1;
    unassigned += group.tasks.filter(task => isTaskPlanned(task) && !String(task.date || "").trim()).length;
  });

  dates.sort();

  return {
    planned,
    conducted,
    pending: Math.max(0, planned - conducted),
    days,
    completionPct: planned > 0 ? Math.round((conducted / planned) * 100) : 0,
    firstDate: dates[0],
    lastDate: dates[dates.length - 1],
    unassigned,
    holidays,
    totalRows
  };
}

/* ─── Week Date Mapping Utilities ─── */

/**
 * Derive the date range for a given week number from the plans themselves.
 * Returns the min start_date and max end_date across all plans for that week,
 * or null if no plans exist for that week.
 */
export function getWeekDateRangeFromPlans(
  plans: Array<{ week_number: number; start_date?: string; end_date?: string }>
): Map<number, { start: string; end: string }> {
  const map = new Map<number, { start: string; end: string }>();
  for (const p of plans) {
    const w = Number(p.week_number);
    if (!w || !p.start_date || !p.end_date) continue;
    const existing = map.get(w);
    if (!existing) {
      map.set(w, { start: p.start_date, end: p.end_date });
    } else {
      if (p.start_date < existing.start) existing.start = p.start_date;
      if (p.end_date > existing.end) existing.end = p.end_date;
    }
  }
  return map;
}

/**
 * Get the current week number based on today's date falling within a plan's date range.
 * Returns null if no plan covers today.
 */
export function getCurrentWeekFromPlans(
  plans: Array<{ week_number: number; start_date?: string; end_date?: string }>
): number | null {
  const today = new Date().toISOString().split("T")[0];
  for (const p of plans) {
    if (p.start_date && p.end_date && p.start_date <= today && p.end_date >= today) {
      return Number(p.week_number);
    }
  }
  return null;
}

/**
 * Count plans per week number.
 */
export function getWeekCounts(
  plans: Array<{ week_number: number }>
): Map<number, number> {
  const map = new Map<number, number>();
  for (const p of plans) {
    const w = Number(p.week_number);
    if (w > 0) map.set(w, (map.get(w) || 0) + 1);
  }
  return map;
}

/**
 * Get sorted unique week numbers from plans (data-driven, not hardcoded 1-16).
 */
export function getAvailableWeeks(
  plans: Array<{ week_number: number }>
): number[] {
  const set = new Set<number>();
  for (const p of plans) {
    const w = Number(p.week_number);
    if (w > 0) set.add(w);
  }
  return Array.from(set).sort((a, b) => a - b);
}

/**
 * Format a date range for display in the week dropdown.
 * e.g., "Dec 21-25" or "Dec 14 — Jan 3"
 */
export function formatWeekDateRange(start?: string, end?: string): string {
  if (!start || !end) return "";
  try {
    const s = new Date(start + "T00:00:00");
    const e = new Date(end + "T00:00:00");
    const sMonth = s.toLocaleString("default", { month: "short" });
    const eMonth = e.toLocaleString("default", { month: "short" });
    if (sMonth === eMonth) {
      return `${sMonth} ${s.getDate()}-${e.getDate()}`;
    }
    return `${sMonth} ${s.getDate()} — ${eMonth} ${e.getDate()}`;
  } catch {
    return `${start} to ${end}`;
  }
}
