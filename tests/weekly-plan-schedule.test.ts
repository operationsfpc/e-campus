import { describe, expect, it } from "vitest";
import {
  buildPlanRefMap,
  computeWeekWrap,
  countQueueBuckets,
  daysWaiting,
  formatPlanRef,
  formatShortDate,
  groupSessionTasksByDay,
  isoDateWeekday,
  periodSlotOrder,
  planQueueBucket,
  planQueueTimestamp,
  planRefSubjectToken,
  sessionDayKey,
  sortPlansForQueue,
  type DailySessionTask
} from "@/lib/weeklyPlanSchedule";

const task = (over: Partial<DailySessionTask> = {}): DailySessionTask => ({
  day: "Monday",
  date: "2026-01-12",
  periodSlot: "09:00 - 09:50",
  topic: "Arrays",
  objectives: "",
  teachingMode: "Theory",
  status: "Planned",
  conductedStatus: "Pending",
  ...over
});

describe("weekly plan schedule helpers", () => {
  describe("periodSlotOrder", () => {
    it("orders by slot start time and pushes unknown slots last", () => {
      expect(periodSlotOrder("11:00 - 11:50")).toBeGreaterThan(periodSlotOrder("09:00 - 09:50"));
      expect(periodSlotOrder("09:00 AM - 09:50 AM")).toBe(periodSlotOrder("09:00 - 09:50"));
      expect(periodSlotOrder("Period 1")).toBeGreaterThan(periodSlotOrder("09:00 - 09:50"));
      expect(periodSlotOrder(undefined)).toBeGreaterThan(periodSlotOrder("Period 1"));
    });
  });

  describe("sessionDayKey", () => {
    it("prefers the date, then the weekday, then Unscheduled", () => {
      expect(sessionDayKey(task())).toBe("2026-01-12");
      expect(sessionDayKey(task({ date: undefined }))).toBe("Monday");
      expect(sessionDayKey(task({ date: undefined, day: "" }))).toBe("Unscheduled");
    });
  });

  describe("date labels", () => {
    it("formats ISO dates and rejects junk", () => {
      expect(isoDateWeekday("2026-01-12")).toBe("Monday");
      expect(isoDateWeekday("not-a-date")).toBe("");
      expect(formatShortDate("2026-01-12")).toBe("12 Jan");
      expect(formatShortDate("")).toBe("");
    });
  });

  describe("groupSessionTasksByDay", () => {
    it("returns nothing for an empty or missing session plan", () => {
      expect(groupSessionTasksByDay([])).toEqual([]);
      expect(groupSessionTasksByDay(undefined as unknown as DailySessionTask[])).toEqual([]);
    });

    it("groups by date and orders days chronologically regardless of input order", () => {
      const groups = groupSessionTasksByDay([
        task({ date: "2026-01-13", day: "Tuesday", periodSlot: "09:00 - 09:50" }),
        task({ date: "2026-01-12", day: "Monday", periodSlot: "09:00 - 09:50" }),
        task({ date: "2026-01-12", day: "Monday", periodSlot: "11:00 - 11:50", topic: "Lists" })
      ]);

      expect(groups.map(g => g.key)).toEqual(["2026-01-12", "2026-01-13"]);
      expect(groups[0].tasks).toHaveLength(2);
      expect(groups[0].tasks.map(t => t.topic)).toEqual(["Arrays", "Lists"]);
    });

    it("orders the periods inside a day by slot time, not array order", () => {
      const groups = groupSessionTasksByDay([
        task({ periodSlot: "14:00 - 14:50", topic: "Afternoon" }),
        task({ periodSlot: "09:00 - 09:50", topic: "Morning" }),
        task({ periodSlot: "11:00 - 11:50", topic: "Midday" })
      ]);

      expect(groups[0].tasks.map(t => t.topic)).toEqual(["Morning", "Midday", "Afternoon"]);
    });

    it("groups legacy day-only rows in Monday-to-Saturday order", () => {
      const groups = groupSessionTasksByDay([
        task({ day: "Friday", date: undefined }),
        task({ day: "Monday", date: undefined }),
        task({ day: "Wednesday", date: undefined })
      ]);

      expect(groups.map(g => g.day)).toEqual(["Monday", "Wednesday", "Friday"]);
    });

    it("counts only topics that were actually filled in", () => {
      const groups = groupSessionTasksByDay([
        task({ topic: "Arrays", conductedStatus: "Completed" }),
        task({ topic: "   ", conductedStatus: "Completed" }),
        task({ topic: "", conductedStatus: "Pending" })
      ]);

      const [day] = groups;
      expect(day.planned).toBe(1);
      expect(day.conducted).toBe(1);
      expect(day.pending).toBe(0);
      expect(day.pct).toBe(100);
      // Blank rows still render, they are just not part of the denominator.
      expect(day.tasks).toHaveLength(3);
    });

    it("computes day percentages and treats a fully holiday day as a holiday", () => {
      const groups = groupSessionTasksByDay([
        task({ date: "2026-01-12", topic: "A", conductedStatus: "Completed" }),
        task({ date: "2026-01-12", topic: "B", conductedStatus: "Pending" }),
        task({
          date: "2026-01-13",
          day: "Tuesday",
          topic: "",
          periodSlot: "Holiday",
          dayOrder: "Holiday"
        })
      ]);

      expect(groups[0].pct).toBe(50);
      expect(groups[0].pending).toBe(1);
      expect(groups[1].isHoliday).toBe(true);
      expect(groups[1].planned).toBe(0);
      expect(groups[1].pct).toBe(0);
    });
  });

  describe("computeWeekWrap", () => {
    it("returns a zeroed wrap for an empty week", () => {
      const wrap = computeWeekWrap([]);
      expect(wrap).toMatchObject({
        planned: 0,
        conducted: 0,
        pending: 0,
        days: 0,
        completionPct: 0,
        holidays: 0,
        totalRows: 0,
        unassigned: 0
      });
      expect(wrap.firstDate).toBeUndefined();
    });

    it("rolls up the week, excludes holidays and rounds the percentage", () => {
      const groups = groupSessionTasksByDay([
        // Day 1: 3 planned, 2 conducted
        task({ date: "2026-01-12", periodSlot: "09:00 - 09:50", topic: "A", conductedStatus: "Completed" }),
        task({ date: "2026-01-12", periodSlot: "10:00 - 10:50", topic: "B", conductedStatus: "Completed" }),
        task({ date: "2026-01-12", periodSlot: "11:00 - 11:50", topic: "C", conductedStatus: "Pending" }),
        // Day 2: 1 planned, 0 conducted
        task({ date: "2026-01-13", topic: "D", conductedStatus: "Pending" }),
        // Day 3: holiday
        task({ date: "2026-01-14", topic: "", periodSlot: "Holiday", dayOrder: "Holiday" })
      ]);

      const wrap = computeWeekWrap(groups);
      expect(wrap.planned).toBe(4);
      expect(wrap.conducted).toBe(2);
      expect(wrap.pending).toBe(2);
      expect(wrap.days).toBe(2);
      expect(wrap.holidays).toBe(1);
      expect(wrap.completionPct).toBe(50);
      expect(wrap.firstDate).toBe("2026-01-12");
      expect(wrap.lastDate).toBe("2026-01-14");
    });

    it("counts undated topics as unscheduled", () => {
      const groups = groupSessionTasksByDay([task({ date: undefined, day: "Monday", topic: "X" })]);
      const wrap = computeWeekWrap(groups);
      expect(wrap.planned).toBe(1);
      expect(wrap.unassigned).toBe(1);
      expect(wrap.firstDate).toBeUndefined();
    });

    it("keeps totals stable when a day is collapsed in the UI", () => {
      // Collapsing only hides rows; the wrap is derived from every group.
      const groups = groupSessionTasksByDay([
        task({ date: "2026-01-12", topic: "A", conductedStatus: "Completed" }),
        task({ date: "2026-01-13", topic: "B", conductedStatus: "Pending" })
      ]);
      const before = computeWeekWrap(groups);
      const after = computeWeekWrap(groups);
      expect(after).toEqual(before);
      expect(before.planned).toBe(2);
    });
  });
});

describe("review queue helpers", () => {
  describe("planRefSubjectToken / formatPlanRef", () => {
    it("derives a short uppercase subject token", () => {
      expect(planRefSubjectToken("Communication Skills")).toBe("COMM");
      expect(planRefSubjectToken("CS301")).toBe("CS30");
      expect(planRefSubjectToken("  data-structures ")).toBe("DATA");
      expect(planRefSubjectToken("")).toBe("GEN");
      expect(planRefSubjectToken(null)).toBe("GEN");
      expect(planRefSubjectToken("!!!")).toBe("GEN");
    });

    it("formats WP-<week>-<SUBJ4>-<ID4>", () => {
      expect(formatPlanRef({ id: "wpm_abc123def456", week_number: 14, subject: "Communication Skills" }))
        .toBe("WP-14-COMM-F456");
      expect(formatPlanRef({ id: "x9", week_number: 3, subject: "CS301" })).toBe("WP-3-CS30-X9");
      expect(formatPlanRef({ id: "abcdef", week_number: 0, subject: "" })).toBe("WP-?-GEN-CDEF");
      expect(formatPlanRef({ id: "", week_number: 2, subject: "Math" })).toBe("WP-2-MATH-????");
    });

    it("widens the id tail on request", () => {
      expect(formatPlanRef({ id: "prefix-tail99", week_number: 5, subject: "Physics" }, 6))
        .toBe("WP-5-PHYS-TAIL99");
    });
  });

  describe("buildPlanRefMap", () => {
    it("maps every plan id to a unique ref, widening on collision", () => {
      const plans = [
        { id: "aaa1111xxxx", week_number: 7, subject: "Chemistry" },
        { id: "bbb2222xxxx", week_number: 7, subject: "Chemistry" },
        { id: "ccc3333yyyy", week_number: 7, subject: "Chemistry" }
      ];
      const refs = buildPlanRefMap(plans);
      const values = [...refs.values()];
      expect(new Set(values).size).toBe(values.length);
      expect(refs.get("aaa1111xxxx")).toMatch(/^WP-7-CHEM-/);
      // The colliding pair must differ beyond the 4-char tail.
      expect(refs.get("aaa1111xxxx")).not.toBe(refs.get("bbb2222xxxx"));
    });

    it("ignores empty ids and duplicates", () => {
      const refs = buildPlanRefMap([
        { id: "", week_number: 1, subject: "Bio" },
        { id: "id-one-1234", week_number: 1, subject: "Bio" },
        { id: "id-one-1234", week_number: 1, subject: "Bio" }
      ]);
      expect(refs.size).toBe(1);
      expect(refs.get("id-one-1234")).toBe("WP-1-BIO-1234");
    });
  });

  describe("planQueueBucket", () => {
    it("maps statuses to queue buckets, case-insensitively", () => {
      expect(planQueueBucket("Submitted")).toBe("pending");
      expect(planQueueBucket("submitted")).toBe("pending");
      expect(planQueueBucket("Verified")).toBe("verified");
      expect(planQueueBucket("Needs Revision")).toBe("revision");
      expect(planQueueBucket("Draft")).toBe("draft");
      expect(planQueueBucket("")).toBe("draft");
      expect(planQueueBucket(null)).toBe("draft");
      expect(planQueueBucket("Something Else")).toBe("draft");
    });
  });

  describe("sortPlansForQueue", () => {
    const plan = (status: string, submitted_at: string) => ({ status, submitted_at, updated_at: submitted_at });

    it("pins revisions first, then pending FIFO, then verified newest-first", () => {
      const input = [
        { ...plan("Verified", "2026-03-10T00:00:00Z"), id: "v-new" },
        { ...plan("Submitted", "2026-03-08T00:00:00Z"), id: "p-new" },
        { ...plan("Needs Revision", "2026-03-09T00:00:00Z"), id: "r-1" },
        { ...plan("Submitted", "2026-03-05T00:00:00Z"), id: "p-old" },
        { ...plan("Verified", "2026-03-01T00:00:00Z"), id: "v-old" },
        { ...plan("Needs Revision", "2026-03-02T00:00:00Z"), id: "r-old" }
      ];

      const sorted = sortPlansForQueue(input);
      expect(sorted.map(p => p.id)).toEqual(["r-old", "r-1", "p-old", "p-new", "v-new", "v-old"]);
      // Input is not mutated.
      expect(input[0].id).toBe("v-new");
    });

    it("falls back to updated_at / created_at when submitted_at is absent", () => {
      const sorted = sortPlansForQueue([
        { status: "Submitted", created_at: "2026-03-09T00:00:00Z", id: "newer" },
        { status: "Submitted", updated_at: "2026-03-01T00:00:00Z", id: "older" }
      ]);
      expect(sorted.map(p => p.id)).toEqual(["older", "newer"]);
    });
  });

  describe("daysWaiting / planQueueTimestamp", () => {
    it("counts whole days and never goes negative", () => {
      const now = Date.parse("2026-03-15T12:00:00Z");
      expect(daysWaiting({ submitted_at: "2026-03-15T00:00:00Z" }, now)).toBe(0);
      expect(daysWaiting({ submitted_at: "2026-03-12T12:00:00Z" }, now)).toBe(3);
      expect(daysWaiting({ submitted_at: "2026-03-20T00:00:00Z" }, now)).toBe(0);
      expect(daysWaiting({}, now)).toBeNull();
      expect(daysWaiting({ submitted_at: "not-a-date" }, now)).toBeNull();
    });

    it("prefers submitted_at, then updated_at, then created_at", () => {
      expect(planQueueTimestamp({
        submitted_at: "2026-03-10T00:00:00Z",
        updated_at: "2026-03-12T00:00:00Z"
      })).toBe(Date.parse("2026-03-10T00:00:00Z"));
      expect(planQueueTimestamp({ created_at: "2026-03-01T00:00:00Z" }))
        .toBe(Date.parse("2026-03-01T00:00:00Z"));
      expect(planQueueTimestamp({})).toBe(0);
    });

    it("ages a revision from when it was sent back, not the original submission", () => {
      const now = Date.parse("2026-03-15T12:00:00Z");
      const revision = {
        status: "Needs Revision",
        submitted_at: "2026-03-01T00:00:00Z",
        verified_at: "2026-03-14T12:00:00Z"
      };
      expect(planQueueTimestamp(revision)).toBe(Date.parse("2026-03-14T12:00:00Z"));
      expect(daysWaiting(revision, now)).toBe(1);
      // Pending ignores a stale verified_at and ages from submission.
      expect(planQueueTimestamp({
        status: "Submitted",
        submitted_at: "2026-03-10T00:00:00Z",
        verified_at: "2026-03-01T00:00:00Z"
      })).toBe(Date.parse("2026-03-10T00:00:00Z"));
    });
  });

  describe("countQueueBuckets", () => {
    it("counts every bucket plus the total", () => {
      const counts = countQueueBuckets([
        { status: "Submitted" },
        { status: "Submitted" },
        { status: "Needs Revision" },
        { status: "Verified" },
        { status: "Draft" },
        { status: "Unknown" }
      ]);
      expect(counts).toEqual({ pending: 2, revision: 1, verified: 1, draft: 2, total: 6 });
      expect(countQueueBuckets([])).toEqual({ pending: 0, revision: 0, verified: 0, draft: 0, total: 0 });
    });
  });

  describe("one-number consistency", () => {
    it("wrap totals never exceed planned and pct stays in range", () => {
      // The queue cell, wrap strip and header KPI all read computeWeekWrap; guard the
      // arithmetic that previously produced impossible "3 / 2 Conducted" ratios.
      const groups = groupSessionTasksByDay([
        task({ date: "2026-01-12", topic: "A", conductedStatus: "Completed" }),
        task({ date: "2026-01-12", topic: "", conductedStatus: "Completed" }),
        task({ date: "2026-01-12", topic: "B", conductedStatus: "Pending" }),
        task({ date: "2026-01-13", topic: "C", conductedStatus: "Completed" })
      ]);
      const wrap = computeWeekWrap(groups);
      expect(wrap.planned).toBe(3);
      expect(wrap.conducted).toBe(2);
      expect(wrap.conducted).toBeLessThanOrEqual(wrap.planned);
      expect(wrap.completionPct).toBeGreaterThanOrEqual(0);
      expect(wrap.completionPct).toBeLessThanOrEqual(100);
      expect(wrap.pending).toBe(wrap.planned - wrap.conducted);
    });
  });
});
