import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Tables must scroll naturally with the page. The shared Table primitive (and
 * per-table wrappers) must allow horizontal scrolling for wide tables but must
 * NEVER clamp height / trap vertical wheel or touch scrolling in an inner
 * scroll container.
 */
const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

describe("natural table scrolling", () => {
  it("Table primitive scrolls horizontally without a vertical height clamp", () => {
    const src = read("src/components/ui/table.tsx");
    const wrapperLine = src.split("\n").find((l) => l.includes("relative w-full"));
    expect(wrapperLine).toBeTruthy();
    expect(wrapperLine).toContain("overflow-x-auto");
    expect(wrapperLine).not.toContain("overflow-y-auto");
    expect(wrapperLine).not.toContain("max-h-[60dvh]");
  });

  it("table container overrides do not clamp height", () => {
    const files = [
      "src/components/WeeklyPlanStudio.tsx",
      "src/components/admin/operations/MonitoringTab.tsx",
      "src/components/LndAllocationDashboard.tsx",
      "src/components/SkillTrackerPanel.tsx",
    ];
    for (const file of files) {
      const src = read(file);
      const tableTags = src.match(/<Table[^>]*containerClassName="[^"]*"/g) || [];
      for (const tag of tableTags) {
        expect(tag, `${file}: ${tag}`).not.toMatch(/containerClassName="[^"]*max-h-/);
        expect(tag, `${file}: ${tag}`).not.toMatch(/containerClassName="[^"]*overflow-y-auto/);
      }
    }
  });

  it("modal and page table wrappers use horizontal scroll only", () => {
    const files = [
      "src/components/mentor/StudentDirectoryModal.tsx",
      "src/components/mentor/StudentLogStudio.tsx",
      "src/components/mentor/tracker/SkillTrackerStudio.tsx",
      "src/components/kam/mentors/KAMMentorAttendanceView.tsx",
      "src/components/kam/students/StudentsRegistryTable.tsx",
      "src/components/admin/SemesterDateSettings.tsx",
      "src/components/mentor/timetable/TimetableView.tsx",
      "src/components/StudentDashboard.tsx",
    ];
    for (const file of files) {
      const src = read(file);
      expect(src, file).not.toMatch(/max-h-\[min\((50|55|60|62)dvh/);
      expect(src, file).not.toMatch(/overflow-auto max-h-\[70vh\]/);
    }
  });
});
