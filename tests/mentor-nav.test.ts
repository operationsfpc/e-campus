import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import {
  MENTOR_NAV_SECTIONS,
  MENTOR_PRIMARY_BOTTOM_TAB_IDS,
  mentorJumpTabs,
  mentorMobileBottomTabs,
  mentorMoreSections,
  mentorTabLabel,
} from "../src/lib/mentorNav";

const mentorDashboardSource = readFileSync("src/components/MentorDashboard.tsx", "utf8");
const dashboardLayoutSource = readFileSync("src/components/DashboardLayout.tsx", "utf8");

const allSidebarItems = MENTOR_NAV_SECTIONS.flatMap((section) => section.items);

describe("Mentor navigation single-source model", () => {
  it("exposes every sidebar tab from mobile navigation (bottom bar + More)", () => {
    const primaryIds = new Set(mentorMobileBottomTabs().map((t) => t.id));
    const moreIds = new Set(mentorMoreSections().flatMap((s) => s.items.map((i) => i.id)));
    const reachable = new Set([...primaryIds, ...moreIds]);

    const stranded = allSidebarItems.filter((item) => !reachable.has(item.id));
    expect(stranded).toEqual([]);
  });

  it("never duplicates bottom-bar tabs inside the More grid", () => {
    const primarySet = new Set(MENTOR_PRIMARY_BOTTOM_TAB_IDS);
    const moreItems = mentorMoreSections().flatMap((s) => s.items);
    expect(moreItems.filter((item) => primarySet.has(item.id))).toEqual([]);
  });

  it("keeps desktop sidebar, Ctrl+K jump palette, and More grid labels identical", () => {
    const jumpById = new Map(mentorJumpTabs().map((item) => [item.id, item.label]));
    const moreById = new Map(
      mentorMoreSections().flatMap((s) => s.items.map((item) => [item.id, item.label]))
    );

    for (const item of allSidebarItems) {
      expect(jumpById.get(item.id)).toBe(item.label);
      expect(mentorTabLabel(item.id)).toBe(item.label);
      if (!item.mobilePrimary) {
        expect(moreById.get(item.id)).toBe(item.label);
      }
    }
  });

  it("uses standardized canonical Mentor labels with no stale phrasing", () => {
    const labelById = new Map(allSidebarItems.map((item) => [item.id, item.label]));
    expect(labelById.get("attendance")).toBe("Attendance");
    expect(labelById.get("weekly_plan")).toBe("Weekly Plan");
    expect(labelById.get("academic_tracker")).toBe("Academic Tracker");
    expect(labelById.get("materials")).toBe("Materials");
    expect(labelById.get("tracker")).toBe("Skill Tracker");
    expect(labelById.get("exams")).toBe("Exams & Marks");
    expect(labelById.get("interviews")).toBe("Interviews");
    expect(labelById.get("my_skill_tracker")).toBe("My Skills");
    expect(labelById.get("demo_evaluations")).toBe("Demos");
    expect(labelById.get("handovers")).toBe("Leaves & Swaps");
    expect(labelById.get("profile")).toBe("Profile");

    const staleLabels = [
      "Log Lessons Taught",
      "Grade Skill Tasks",
      "My Skill Goals",
      "Interview Module",
      "Study Materials Hub",
      "Exam Marks Entry",
      "Student Matrix",
    ];
    for (const stale of staleLabels) {
      expect(mentorDashboardSource).not.toContain(`"${stale}"`);
      expect(allSidebarItems.map((i) => i.label)).not.toContain(stale);
    }
  });

  it("maps every navigation ID in MENTOR_TAB_IDS inside MentorDashboard", () => {
    const match = mentorDashboardSource.match(/const MENTOR_TAB_IDS = \[([^\]]+)\]/);
    expect(match, "MENTOR_TAB_IDS array found").toBeTruthy();
    const declared = new Set([...match![1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]));
    const missing = allSidebarItems.filter((item) => !declared.has(item.id));
    expect(missing).toEqual([]);
  });

  it("wires MentorDashboard and DashboardLayout to Mentor Workspace naming", () => {
    expect(mentorDashboardSource).toContain("const MENTOR_SIDEBAR_SECTIONS = MENTOR_NAV_SECTIONS;");
    expect(mentorDashboardSource).toContain("const tabs = mentorMobileBottomTabs();");
    expect(mentorDashboardSource).toContain("const MENTOR_MORE_SECTIONS = mentorMoreSections();");
    expect(mentorDashboardSource).toContain("Loading Mentor Workspace…");
    expect(mentorDashboardSource).not.toContain("Faculty Workspace");
    expect(dashboardLayoutSource).toContain('normalizeRoleValue(currentRole) === "mentor" && "Mentor Workspace"');
    expect(dashboardLayoutSource).not.toContain("Faculty Workspace");
  });

  it("keeps Mentor sidebar section headers muted slate instead of remapped amber/mint accent", () => {
    const navMatch = mentorDashboardSource.match(/<nav className=\{`sidebar-role-mentor[\s\S]*?<\/nav>/);
    expect(navMatch, "desktop mentor sidebar nav found").toBeTruthy();
    expect(navMatch![0]).not.toContain("text-amber-400");
    expect(navMatch![0]).toContain("text-slate-500");
    expect(navMatch![0]).not.toContain('"px-3"');
  });
});
