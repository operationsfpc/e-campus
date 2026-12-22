import {
  BookOpenCheck,
  Calendar,
  CalendarRange,
  ClipboardEdit,
  ClipboardList,
  Clock,
  FileText,
  FolderDown,
  Home,
  Menu,
  Sparkles,
  Target,
  TrendingUp,
  User,
  Video,
  type LucideIcon,
} from "lucide-react";

export type MentorPrimaryTabId =
  | "home"
  | "timetable"
  | "attendance"
  | "weekly_plan"
  | "academic_tracker"
  | "materials"
  | "tracker"
  | "exams"
  | "student_log"
  | "interviews"
  | "my_skill_tracker"
  | "demo_evaluations"
  | "handovers"
  | "profile";

export interface MentorNavItem {
  id: MentorPrimaryTabId;
  label: string;
  /** Shorter label used only when space-constrained on the 5-item phone bottom bar. */
  mobileLabel?: string;
  icon: LucideIcon;
  /** Tooltip / aria description shown on desktop SidebarNavItem when present. */
  description?: string;
  /** Subtitle shown inside the Ctrl/Cmd-K quick-jump palette. */
  jumpDesc: string;
  /** Subtitle shown on mobile More cards (defaults to jumpDesc). */
  moreDesc?: string;
  /** Badge palette classes used in the mobile More grid. */
  moreColor?: string;
  /** Pinned directly onto the 5-tab mobile bottom bar alongside More. */
  mobilePrimary?: boolean;
}

export interface MentorNavSection {
  title: string;
  collapsible?: boolean;
  items: MentorNavItem[];
}

/**
 * Single source of truth for Mentor workspace navigation labels across the
 * desktop sidebar, Ctrl/Cmd-K jump palette, phone bottom bar, and More drawer.
 */
export const MENTOR_NAV_SECTIONS: MentorNavSection[] = [
  {
    title: "Daily Classroom",
    items: [
      {
        id: "home",
        label: "Home",
        icon: Home,
        jumpDesc: "Today's agenda, punch & workload",
        mobilePrimary: true,
      },
      {
        id: "timetable",
        label: "Timetable",
        icon: Calendar,
        jumpDesc: "Weekly timetable \u2014 request a handover from here",
        mobilePrimary: true,
      },
      {
        id: "attendance",
        label: "Student Attendance",
        mobileLabel: "Attendance",
        icon: ClipboardList,
        jumpDesc: "Past attendance records",
        mobilePrimary: true,
      },
    ],
  },
  {
    title: "Academic & Curriculum",
    items: [
      {
        id: "weekly_plan",
        label: "Weekly Teaching Plan",
        icon: CalendarRange,
        jumpDesc: "Submit & track plans for subject-matter expert (SME) verification",
        moreDesc: "Author & track syllabus delivery roadmaps",
        moreColor: "text-amber-600 bg-amber-50",
      },
      {
        id: "academic_tracker",
        label: "Academic Tracker",
        icon: BookOpenCheck,
        description: "Log date-wise period topics, units & marks",
        jumpDesc: "Log date-wise period topics, units & marks",
        moreDesc: "Log date-wise period topics, units & conduct",
        moreColor: "text-emerald-600 bg-emerald-50",
      },
      {
        id: "materials",
        label: "Study Materials",
        icon: FolderDown,
        jumpDesc: "Publish notes, PPTs & question banks",
        moreDesc: "Publish notes, PPTs & question banks",
        moreColor: "text-blue-600 bg-blue-50",
      },
    ],
  },
  {
    title: "Students & Evaluations",
    items: [
      {
        id: "tracker",
        label: "Skill Development Tracker",
        mobileLabel: "Skills",
        icon: Target,
        description: "Weekly skill tasks & submissions per subject",
        jumpDesc: "Weekly skill tasks & submissions per subject",
        mobilePrimary: true,
      },
      {
        id: "exams",
        label: "Exams & Marks",
        icon: FileText,
        jumpDesc: "Enter CIA (Continuous Internal Assessment) & exam marks",
        moreDesc: "Enter CIA (Continuous Internal Assessment) & exam marks",
        moreColor: "text-amber-700 bg-amber-50",
      },
      {
        id: "student_log",
        label: "Student Log",
        icon: ClipboardEdit,
        jumpDesc: "Record achievements, marks & conduct per student",
        moreDesc: "Record student achievements, test marks & conduct logs",
        moreColor: "text-amber-600 bg-amber-50",
      },
      {
        id: "interviews",
        label: "Interviews",
        icon: Video,
        jumpDesc: "Evaluate student interviews",
        moreDesc: "Evaluate student interviews & Google Meet",
        moreColor: "text-amber-700 bg-amber-50",
      },
    ],
  },
  {
    title: "My Development & Requests",
    collapsible: true,
    items: [
      {
        id: "my_skill_tracker",
        label: "My Skill Development",
        icon: TrendingUp,
        description: "Your skill tasks, subject-matter expert feedback & demo prep",
        jumpDesc: "Your skill tasks, subject-matter expert feedback & demo prep",
        moreDesc: "Track your skill tasks, subject-matter expert feedback & demo results",
        moreColor: "text-teal-600 bg-teal-50",
      },
      {
        id: "demo_evaluations",
        label: "Demo Evaluations",
        icon: Sparkles,
        jumpDesc: "Scheduled demos & evaluations needing reschedule",
        moreDesc: "View scheduled demos and completed SME evaluations",
        moreColor: "text-pink-600 bg-pink-50",
      },
      {
        id: "handovers",
        label: "Leaves & Handovers",
        icon: Clock,
        description: "Leave, swap & coverage requests \u2014 all managed here",
        jumpDesc: "Leave, swap & coverage requests \u2014 sent and received",
        moreDesc: "Leave, swap & coverage requests \u2014 all managed here",
        moreColor: "text-amber-600 bg-zinc-100",
      },
      {
        id: "profile",
        label: "Profile",
        icon: User,
        jumpDesc: "Your profile, subjects & assigned classes",
        moreDesc: "View profile stats, subjects & assigned classes",
        moreColor: "text-slate-600 bg-slate-100",
      },
    ],
  },
];

export const MENTOR_PRIMARY_BOTTOM_TAB_IDS: MentorPrimaryTabId[] = MENTOR_NAV_SECTIONS
  .flatMap((section) => section.items)
  .filter((item) => item.mobilePrimary)
  .map((item) => item.id);

export function mentorJumpTabs(): Array<{ id: MentorPrimaryTabId; label: string; desc: string }> {
  return MENTOR_NAV_SECTIONS.flatMap((section) =>
    section.items.map((item) => ({
      id: item.id,
      label: item.label,
      desc: item.jumpDesc,
    }))
  );
}

export function mentorMobileBottomTabs(): Array<{
  id: MentorPrimaryTabId | "more_menu";
  label: string;
  icon: LucideIcon;
}> {
  const primary = MENTOR_NAV_SECTIONS.flatMap((section) => section.items)
    .filter((item) => item.mobilePrimary)
    .map((item) => ({
      id: item.id,
      label: item.mobileLabel || item.label,
      icon: item.icon,
    }));
  return [...primary, { id: "more_menu", label: "More", icon: Menu }];
}

export function mentorMoreSections(): Array<{
  title: string;
  items: Array<{ id: MentorPrimaryTabId; label: string; desc: string; icon: LucideIcon; color: string }>;
}> {
  return MENTOR_NAV_SECTIONS.map((section) => ({
    title: section.title,
    items: section.items
      .filter((item) => !item.mobilePrimary)
      .map((item) => ({
        id: item.id,
        label: item.label,
        desc: item.moreDesc || item.jumpDesc,
        icon: item.icon,
        color: item.moreColor || "text-slate-600 bg-slate-100",
      })),
  })).filter((section) => section.items.length > 0);
}

const MENTOR_LABEL_BY_ID = new Map<string, string>(
  MENTOR_NAV_SECTIONS.flatMap((section) => section.items).map((item) => [item.id, item.label])
);

export function mentorTabLabel(tabId: string): string {
  return MENTOR_LABEL_BY_ID.get(tabId) || String(tabId).replace(/_/g, " ");
}
