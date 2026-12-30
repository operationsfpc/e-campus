import {
  Activity,
  Award,
  BadgeCheck,
  BarChart3,
  BookOpenCheck,
  CalendarCheck2,
  CalendarDays,
  CalendarRange,
  Fingerprint,
  GraduationCap,
  IndianRupee,
  Layers,
  LayoutDashboard,
  Presentation,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  UserPen,
  UsersRound,
  Video,
  type LucideIcon,
} from "lucide-react";

export interface KamSubTab {
  id: string;
  label: string;
  hint?: string;
  icon?: LucideIcon;
}

export interface KamPillar {
  id: string;
  label: string;
  icon: LucideIcon;
  hint: string;
  defaultTab: string;
  subTabs?: KamSubTab[];
}

/**
 * Minimal, executive 7-pillar navigation model dedicated to Key Account Managers (KAM).
 * Completely decoupled from Campus Manager (CM) operational workflows.
 */
export const KAM_PILLARS: KamPillar[] = [
  {
    id: "overview",
    label: "Overview",
    icon: LayoutDashboard,
    hint: "Multi-campus health, SLA targets & live telemetry",
    defaultTab: "overview",
  },
  {
    id: "academics",
    label: "Academics",
    icon: BookOpenCheck,
    hint: "Curriculum pacing, CIA assessments & exam results",
    defaultTab: "academic_tracker",
    subTabs: [
      { id: "academic_tracker", label: "Academic Tracker", hint: "Curriculum logs & delivery pace", icon: BookOpenCheck },
      { id: "exams_and_marks", label: "Exams & Marks", hint: "Exam schedules, pass % and marks ledger", icon: Award },
      { id: "config", label: "Academic Setup", hint: "Active day orders, periods & shifts", icon: SlidersHorizontal },
      { id: "curriculum", label: "Batches & Sections", hint: "Cohort distribution & curriculum syllabus", icon: Layers },
    ],
  },
  {
    id: "faculty",
    label: "Faculty",
    icon: UsersRound,
    hint: "Mentor allocations, workload & weekly lesson plans",
    defaultTab: "faculty",
    subTabs: [
      { id: "faculty", label: "Subject Allocation", hint: "Workload distribution & mentor matrix", icon: UsersRound },
      { id: "faculty_weekly_plan", label: "Weekly Plan", hint: "Faculty syllabus delivery plans", icon: CalendarRange },
      { id: "handovers", label: "Approvals", hint: "Approvals queue for swaps and leaves", icon: CalendarCheck2 },
      { id: "mentor_attendance", label: "Faculty Attendance", hint: "Punch-in/out logs & punctuality", icon: Fingerprint },
      { id: "mentor_skill_tracker", label: "Faculty Skills", hint: "Mentor skill submissions", icon: BadgeCheck },
      { id: "demo_schedule", label: "Demo Schedule", hint: "Demo evaluations & rubric scores", icon: Presentation },
    ],
  },
  {
    id: "campus_log",
    label: "Concerns",
    icon: ShieldAlert,
    hint: "Cross-campus student details, mentor evaluations & performance tracking",
    defaultTab: "campus_log",
  },
  {
    id: "schedules",
    label: "Schedules",
    icon: CalendarDays,
    hint: "Live campus schedules, slot matrix & attendance logs",
    defaultTab: "timetable",
    subTabs: [
      { id: "timetable", label: "Timetable", hint: "Room & slot allocations across cohorts", icon: CalendarDays },
      { id: "monitoring", label: "Attendance", hint: "Real-time student attendance tracking", icon: Activity },
      { id: "interviews", label: "Interviews", hint: "Mock interview schedule & evaluator feedback", icon: Video },
    ],
  },
  {
    id: "students",
    label: "Students",
    icon: GraduationCap,
    hint: "Student roster, attendance, exam marks & fee ledger",
    defaultTab: "students",
    subTabs: [
      { id: "students", label: "Students", hint: "Student roster with inline inspection", icon: GraduationCap },
      { id: "tracker", label: "Skill Tracker", hint: "Weekly skill tasks & coding telemetry", icon: Target },
      { id: "profile_edits", label: "Profile Requests", hint: "Student profile update requests", icon: UserPen },
    ],
  },
  {
    id: "fees",
    label: "Fees",
    icon: IndianRupee,
    hint: "Contract milestone realization & outstanding dues",
    defaultTab: "fees",
  },
  {
    id: "audit",
    label: "Audit & Reports",
    icon: ShieldCheck,
    hint: "Compliance, NPS, tickets & comparative analytics",
    defaultTab: "audit",
    subTabs: [
      { id: "audit", label: "Audit & NPS", hint: "Compliance grading, tickets & client feedback", icon: ShieldCheck },
      { id: "reports", label: "Analytics", hint: "Cross-campus performance analytics & exports", icon: BarChart3 },
      { id: "events", label: "Events", hint: "Hackathons, placement drives & academic calendar", icon: Sparkles },
    ],
  },
];

export interface KamNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  hint: string;
}

export const KAM_NAV_ITEMS: KamNavItem[] = KAM_PILLARS.map(p => ({
  id: p.id,
  label: p.label,
  icon: p.icon,
  hint: p.hint,
}));

/**
 * Resolves any tab ID (including child sub-tabs like 'exams_and_marks') to its parent pillar.
 */
export function findKamPillarForTab(tabId: string): KamPillar {
  const normalized = tabId === "students_list" ? "students" : tabId;
  for (const pillar of KAM_PILLARS) {
    if (pillar.id === normalized || pillar.defaultTab === normalized) return pillar;
    if (pillar.subTabs?.some(s => s.id === normalized)) return pillar;
  }
  return KAM_PILLARS[0];
}

/**
 * Resolves the active sub-tab for a pillar.
 */
export function getActiveSubTabForPillar(pillar: KamPillar, currentTab: string): string {
  const normalized = currentTab === "students_list" ? "students" : currentTab;
  if (pillar.subTabs?.some(s => s.id === normalized)) {
    return normalized;
  }
  return pillar.defaultTab;
}
