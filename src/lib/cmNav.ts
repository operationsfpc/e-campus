import {
  Activity,
  AlertTriangle,
  Award,
  BadgeCheck,
  BarChart3,
  BookOpenCheck,
  CalendarCheck2,
  CalendarDays,
  CalendarRange,
  CircleUser,
  Code2,
  Fingerprint,
  GraduationCap,
  IndianRupee,
  Layers,
  LayoutDashboard,
  Presentation,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  UserPen,
  UsersRound,
  Video,
  type LucideIcon,
} from "lucide-react";

export interface CmNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** One-line description shown on the mobile "More" grid. */
  hint: string;
}

export interface CmNavGroup {
  id: string;
  title: string;
  icon: LucideIcon;
  items: CmNavItem[];
}

/**
 * One source for the CM/KAM navigation. The desktop sidebar, the phone bottom
 * bar and the "More" grid all read this, which is what stopped them agreeing:
 * the More grid was a hand-typed list and fell seven tabs behind the sidebar.
 */
export function cmNavGroups(isKAMView: boolean): CmNavGroup[] {
  return [
    {
      id: "dashboard",
      title: "Overview",
      icon: LayoutDashboard,
      items: [{ id: "overview", label: "Dashboard", icon: LayoutDashboard, hint: "Campus health at a glance" }],
    },
    {
      id: "academics",
      title: "Academics",
      icon: BookOpenCheck,
      items: [
        { id: "academic_tracker", label: "Academic Tracker", icon: BookOpenCheck, hint: "Curriculum logs & weekly marks ledger" },
        { id: "exams_and_marks", label: "Exams & Marks", icon: Award, hint: "Exam schedule and result entry" },
        { id: "config", label: "Academic Setup", icon: SlidersHorizontal, hint: "Departments, subjects & day orders" },
        { id: "curriculum", label: "Batches & Sections", icon: Layers, hint: "Syllabus breakdown & metrics" },
      ],
    },
    {
      id: "faculty",
      title: "Faculty",
      icon: UsersRound,
      items: [
        { id: "faculty", label: "Subject Allocation", icon: UsersRound, hint: "Assign mentors to subjects" },
        { id: "concerns", label: "Concerns", icon: AlertTriangle, hint: "Student & mentor performance details" },
        { id: "handovers", label: "Approvals", icon: CalendarCheck2, hint: "Swaps, leaves & late punches" },
        { id: "faculty_weekly_plan", label: "Weekly Plan", icon: CalendarRange, hint: "Mentor weekly teaching plans" },
        { id: "mentor_skill_tracker", label: "Faculty Skills", icon: BadgeCheck, hint: "Mentor skill submissions" },
        { id: "mentor_attendance", label: "Faculty Attendance", icon: Fingerprint, hint: "Punch-in/out logs & punctuality" },
        { id: "demo_schedule", label: "Demo Schedule", icon: Presentation, hint: "Demo sessions and L&D allocation" },
      ],
    },
    {
      id: "schedules",
      title: "Schedules",
      icon: CalendarDays,
      items: [
        { id: "timetable", label: "Timetable", icon: CalendarDays, hint: "Slot booking across the campus" },
        { id: "monitoring", label: "Attendance", icon: Activity, hint: "Class attendance tracking" },
        { id: "interviews", label: "Interviews", icon: Video, hint: "Placement interview scheduling" },
      ],
    },
    {
      id: "students",
      title: "Students",
      icon: GraduationCap,
      items: [
        { id: "students_list", label: "Students", icon: GraduationCap, hint: isKAMView ? "Student roster, attendance, marks & fees" : "Enrolled student directory" },
        { id: "tracker", label: "Skill Tracker", icon: Target, hint: "Weekly submissions & assessments" },
        { id: "coding_progress", label: "Coding Progress", icon: Code2, hint: "LeetCode & HackerRank progress" },
        { id: "profile_edits", label: "Profile Requests", icon: UserPen, hint: "Review student edit requests" },
      ],
    },
    {
      id: "fees",
      title: "Fees",
      icon: IndianRupee,
      items: [{ id: "fees", label: "Fees", icon: IndianRupee, hint: "Track student fee dues" }],
    },
    {
      id: "reports",
      title: isKAMView ? "Campus Insights" : "Campus Insight",
      icon: BarChart3,
      items: [
        {
          id: "reports",
          label: "Campus Insights",
          icon: BarChart3,
          hint: "Performance metrics & exports",
        },
      ],
    },
    {
      id: "audit",
      title: "Audit",
      icon: ShieldCheck,
      items: [{ id: "audit", label: "Audit & NPS", icon: ShieldCheck, hint: "Domain audits, reviews, tickets & NPS" }],
    },
    {
      id: "events",
      title: "Events",
      icon: Sparkles,
      items: [{ id: "events", label: "Events", icon: Sparkles, hint: "Campus events, exams & milestones" }],
    },
    {
      id: "profile",
      title: "Profile",
      icon: CircleUser,
      items: [{ id: "profile", label: "Profile", icon: CircleUser, hint: "Account details" }],
    },
  ];
}

/** The four destinations that stay on the phone bottom bar; "More" is the fifth slot. */
export const CM_PRIMARY_TAB_IDS = ["overview", "timetable", "faculty", "handovers"] as const;

export interface CmMobileTab {
  id: string;
  label: string;
  icon: LucideIcon;
}

const PRIMARY_ICONS: Record<string, LucideIcon> = {
  overview: LayoutDashboard,
  timetable: CalendarDays,
  faculty: UsersRound,
  handovers: CalendarCheck2,
};

export function cmMobileTabs(isKAMView: boolean): CmMobileTab[] {
  return CM_PRIMARY_TAB_IDS.map((id) => {
    const leaf = cmLeafById(cmNavGroups(isKAMView), id);
    return { id, label: leaf?.label ?? id, icon: PRIMARY_ICONS[id] ?? SlidersHorizontal };
  });
}

/**
 * Everything a phone cannot reach from the bottom bar. Derived rather than
 * typed so a new sidebar leaf is automatically one tap away in the grid.
 */
export function cmMoreTabs(isKAMView: boolean): CmNavItem[] {
  const primaries = new Set<string>(CM_PRIMARY_TAB_IDS);
  return cmNavGroups(isKAMView)
    .flatMap((group) => group.items)
    .filter((item) => !primaries.has(item.id));
}

export function cmMoreTabIds(isKAMView: boolean): string[] {
  return cmMoreTabs(isKAMView).map((item) => item.id);
}

export function cmLeafById(groups: CmNavGroup[], id: string): CmNavItem | undefined {
  return groups.flatMap((group) => group.items).find((item) => item.id === id);
}
