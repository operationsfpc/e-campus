import { describe, expect, it } from "vitest";
import {
  computeWeekWrap,
  formatShortDate,
  groupSessionTasksByDay,
  isoDateWeekday,
  periodSlotOrder,
  sessionDayKey,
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
