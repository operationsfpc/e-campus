"use client";

import { chart } from "@/lib/chartPalette";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp, Slot, StudentAttendance } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/apiFetch";
import { qk } from "@/lib/queryKeys";
import { getLocalDateStr } from "@/lib/localDate";
import { getServerNow, getServerDateStr, getServerTimestamp, isPastServerDeadline } from "@/lib/serverTime";
import { resolveSkillTaskWindow } from "@/lib/skillTaskDates";
import { getExamTimeRange, getExamTimelineStatus } from "@/lib/examScheduleTime";
import { matchesStudentToClassGroup, resolveCourseInchargeForCohort } from "@/lib/utils";
import { StudentSkillAssessmentView } from "@/components/student/StudentSkillAssessmentView";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "./Button";
import {
  Calendar,
  CalendarCheck,
  CalendarDays,
  CircleUser,
  LayoutDashboard,
  Library,
  Target,
  User,
  Clock,
  BookOpen,
  CheckCircle,
  CheckCircle2,
  XCircle,
  AlertCircle,
  MapPin,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Search,
  Download,
  Book,
  FileText,
  MessageSquare,
  CreditCard,
  Sparkles,
  Award,
  Activity,
  CheckSquare,
  ArrowUpRight,
  Check,
  X,
  GraduationCap,
  Upload,
  RefreshCw,
  Menu,
  Loader2,
  Video,
  ExternalLink,
  LockKeyhole,
  Percent,
  AlertTriangle,
  Copy
} from "lucide-react";
import { formatTimeLabel, calculateShiftSchedule, resolveClassGroupDetailsFromState, parseDbDate, isCohortMatch, isCohortMatching, getDeptFromClassGroup, isSubjectNameMatch, evaluateDailyStudentAttendance, isExamDate, isSkillSubject, calculateWeekOffsetForDate, isSlotOverlappingExamWindow, parseTimeToMinutes, mapDayOrderToDayName, resolveRecordSection, normalizeClassGroup as normalizeClassGroupCanonical, toSemesterNumber } from "@/lib/utils";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { CourseInfoButton } from "./CourseInfoModal";
import { StudentMonthlyNpsCard } from "@/components/student/StudentMonthlyNpsCard";
import { StudentODPanel } from "@/components/student/StudentODPanel";
import { StudentPortalHeader } from "@/components/student/StudentPortalHeader";
import { resolveStudentClassDetails } from "@/lib/studentClassDetails";
import { SidebarNavItem } from "@/components/dashboard/SidebarNavItem";
import { QuickJumpPalette, QuickJumpTrigger, useQuickJump } from "@/components/dashboard/QuickJump";

const ACADEMIC_WEEK_MAX_MARKS = 30;

function hasRecordedNumber(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  const raw = String(value).trim();
  if (!raw) return false;
  return Number.isFinite(Number(raw));
}

function hasRecordedText(value: unknown): boolean {
  return value !== null && value !== undefined && String(value).trim().length > 0;
}

function isSkillEntryGraded(entry: any): boolean {
  if (!entry) return false;
  return hasRecordedNumber(entry.marks) || hasRecordedText(entry.viva_assessment);
}

function isSkillEntryCompleted(entry: any): boolean {
  if (!entry) return false;
  return hasRecordedText(entry.submission_url) || isSkillEntryGraded(entry);
}

function normalizeAttendanceDate(value: unknown): string {
  return String(value || "").trim().slice(0, 10);
}

function normalizeDayType(value: unknown): string {
  return String(value || "").trim().toLowerCase();
}

function isDayTypeHoliday(config: any): boolean {
  return normalizeDayType(config?.day_type) === "holiday";
}

function isDayTypeEvent(config: any): boolean {
  return normalizeDayType(config?.day_type) === "event";
}

function isDayTypeExam(config: any): boolean {
  const t = normalizeDayType(config?.day_type);
  return t === "exam_day" || t === "exam";
}

function hasDayOrder(config: any): boolean {
  const raw = String(config?.day_order || "").trim();
  return raw.length > 0 && raw.toLowerCase() !== "none";
}

function pickDayAttendanceRecord(records: any[]): any | null {
  if (!Array.isArray(records) || records.length === 0) return null;
  const priority = ["present", "od", "late", "absent"];
  for (const status of priority) {
    const match = records.find((r) => String(r?.status || "").trim().toLowerCase() === status);
    if (match) return match;
  }
  return records[0];
}

/** Inclusive ISO date list for an OD/leave request (capped so bad data cannot loop). */
function expandDateRange(start: unknown, end: unknown): string[] {
  const from = normalizeAttendanceDate(start);
  if (!from) return [];
  const to = normalizeAttendanceDate(end) || from;
  const startMs = Date.parse(`${from}T00:00:00Z`);
  const endMs = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return [from];
  const out: string[] = [];
  for (let ms = startMs; ms <= endMs && out.length < 62; ms += 86400000) {
    out.push(new Date(ms).toISOString().slice(0, 10));
  }
  return out;
}

type OdDayState = "pending" | "approved";

/** Maps each YYYY-MM-DD in an OD/leave range to its strongest state. */
function buildOdDayMap(requests: any[]): Map<string, OdDayState> {
  const map = new Map<string, OdDayState>();
  for (const req of Array.isArray(requests) ? requests : []) {
    const status = String(req?.status || "").trim().toLowerCase();
    const state: OdDayState | null =
      status === "approved" ? "approved"
        : ["pending_mentor", "pending_cm", "pending"].includes(status) ? "pending"
          : null;
    if (!state) continue;
    const start = req?.start_date ?? req?.startDate ?? req?.dateStr ?? req?.datestr;
    const end = req?.end_date ?? req?.endDate ?? req?.dateStr ?? req?.datestr;
    for (const dateStr of expandDateRange(start, end)) {
      if (map.get(dateStr) === "approved") continue;
      map.set(dateStr, state);
    }
  }
  return map;
}

function isDayTypeTraining(config: any): boolean {
  const t = normalizeDayType(config?.day_type);
  return t === "training" || t === "workshop" || t === "seminar";
}


function matchesInterviewStudent(record: any, student: any, allowNameFallback: boolean = true): boolean {
  if (!record || !student) return false;
  const sid = String(student.id || "").trim();
  const recId = String(record.student_id || "").trim();
  const roll = String(student.roll_number || "").trim();
  const recRoll = String(record.roll_number || "").trim();
  const reg = String(student.register_number || "").trim();
  const recReg = String(record.register_number || "").trim();
  if (sid && recId && recId !== "batch_all") {
    if (recId === sid) return true;
    if (roll && recRoll && recRoll === roll) return true;
    if (reg && recReg && recReg === reg) return true;
    return false;
  }
  if (roll && recRoll && recRoll === roll) return true;
  if (reg && recReg && recReg === reg) return true;
  if (allowNameFallback) {
    const name = String(student.name || "").trim().toLowerCase();
    const recName = String(record.student_name || "").trim().toLowerCase();
    if (name && recName && recName === name) return true;
  }
  return false;
}

function isInterviewRelevantToStudent(inv: any, student: any, coursesList: any[] = [], subjectsList: any[] = []): boolean {
  if (!inv || !student) return false;
  const status = String(inv.status || "").trim().toLowerCase();
  if (["draft", "rejected", "cancelled", "declined"].includes(status)) return false;
  const slots = Array.isArray(inv.student_slots) ? inv.student_slots : [];
  const evals = Array.isArray(inv.evaluations) ? inv.evaluations : [];
  if (slots.length > 0) return slots.some((s: any) => matchesInterviewStudent(s, student));
  if (evals.length > 0) return evals.some((e: any) => matchesInterviewStudent(e, student, false));
  const invStudentId = String(inv.student_id || "").trim();
  if (invStudentId && invStudentId !== "batch_all") {
    return matchesInterviewStudent({ student_id: invStudentId }, student, false);
  }
  if (inv.class_group && student.classGroup) {
    const cg = String(inv.class_group).trim();
    const scg = String(student.classGroup).trim();
    if (cg.toLowerCase() === scg.toLowerCase()) return true;
    if (isCohortMatching(cg, scg, coursesList, subjectsList)) return true;
  }
  if (invStudentId === "batch_all" && !inv.class_group) {
    return !inv.college_id || inv.college_id === student.college_id;
  }
  return false;
}

// Library Books Interface
interface BookItem {
  id: string;
  title: string;
  author: string;
  subject: string;
  shelf: string;
  status: "Available" | "Issued";
  expectedReturn?: string;
}

// Official HackerRank Hexagon SVG Logo
const HackerRankLogo: React.FC<{ className?: string }> = ({ className = "h-5 w-5" }) => (
  <svg viewBox="0 0 32 32" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
    <path
      d="M16 0L1.713 8.248v15.504L16 32l14.287-8.248V8.248L16 0z"
      fill="#00EA64"
    />
    <path
      d="M13.882 22.353h-2.824V9.647h2.824v4.941h4.236V9.647h2.824v12.706h-2.824v-5.224h-4.236v5.224z"
      fill="#000000"
    />
  </svg>
);

// Official LeetCode Emblem SVG Logo
const LeetCodeLogo: React.FC<{ className?: string }> = ({ className = "h-5 w-5" }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
    <path
      d="M13.483 0a1.374 1.374 0 0 0-.961.438L7.116 6.226l-3.854 4.126a5.266 5.266 0 0 0-1.209 2.104 5.35 5.35 0 0 0-.125.513 5.527 5.527 0 0 0 .062 2.362 5.83 5.83 0 0 0 .349 1.017 5.938 5.938 0 0 0 1.271 1.818l4.277 4.193.039.038c2.248 2.165 5.852 2.133 8.063-.074l2.396-2.392c.54-.54.54-1.414.003-1.955a1.378 1.378 0 0 0-1.951-.003l-2.396 2.392a3.021 3.021 0 0 1-4.205.038l-.02-.019-4.276-4.193a3.14 3.14 0 0 1-.671-.963 3.04 3.04 0 0 1-.186-1.265 2.923 2.923 0 0 1 .636-1.11l3.854-4.126 5.406-5.788a1.37 1.37 0 0 0-.012-1.936A1.365 1.365 0 0 0 13.483 0z"
      fill="#FFA116"
    />
    <path
      d="M9.833 11.233a1.38 1.38 0 0 0-1.38 1.38 1.38 1.38 0 0 0 1.38 1.38h11.78a1.38 1.38 0 0 0 1.38-1.38 1.38 1.38 0 0 0-1.38-1.38h-11.78z"
      fill={chart.white}
    />
  </svg>
);

export interface StudentDashboardProps {
  activeTab?: "dashboard" | "schedule" | "exams" | "materials" | "library" | "fees" | "profile" | "tracker" | "interviews" | "on_duty" | "more_menu";
  onTabChange?: (tab: "dashboard" | "schedule" | "exams" | "materials" | "library" | "fees" | "profile" | "tracker" | "interviews" | "on_duty" | "more_menu") => void;
}

const STUDENT_NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, desc: "Today's classes, tasks & alerts" },
  { id: "schedule", label: "Timetable", icon: CalendarDays, desc: "Weekly class timetable" },
  { id: "interviews", label: "Interviews", icon: Video, desc: "Mock interview schedule & feedback" },
  { id: "tracker", label: "Skill Tracker", icon: Target, desc: "Weekly skill tasks & submissions" },
  { id: "exams", label: "Exams & Marks", icon: Award, desc: "Exam schedule and marks" },
  { id: "materials", label: "Materials", icon: Library, desc: "Notes, PPTs & question banks" },
  { id: "fees", label: "Fees", icon: CreditCard, desc: "Fee statement & dues" },
  { id: "on_duty", label: "On Duty", icon: CalendarCheck, desc: "On-duty & leave requests" },
  { id: "profile", label: "Profile", icon: CircleUser, desc: "Your details & edit requests" },
] as const;

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  activeTab: propActiveTab,
  onTabChange
}) => {
  const {
    slots,
    studentAttendance,
    currentStudent,
    timeSlots,
    daysOfWeek,
    weekDates,
    weekOffset,
    setWeekOffset,
    subjectsList,
    mentors,
    approvedHandovers,
    currentShift,
    setCurrentShift,
    updateStudent,
    interviews,
    interviewEvaluations,
    colleges,
    coursesList,
    weeklyTasks,
    studentTracker,
    gradeStudentTask,
    weeklyAcademicTasks,
    studentAcademicTracker,
    academicTracker,
    gradeStudentAcademicTask,
    reloadStudentAcademicTracker,
    reloadAcademicTracker
  } = useApp();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [localActiveTab, setLocalActiveTab] = useState<"dashboard" | "schedule" | "exams" | "materials" | "library" | "fees" | "profile" | "tracker" | "interviews" | "on_duty" | "more_menu">("dashboard");

  const studentTabAliases: Record<string, typeof localActiveTab> = {
    "home": "dashboard",
    "overview": "dashboard",
    "dashboard": "dashboard",
    "timetable": "schedule",
    "schedule": "schedule",
    "marks": "exams",
    "exams": "exams",
    "tasks": "tracker",
    "submissions": "tracker",
    "tracker": "tracker",
    "interview": "interviews",
    "interviews": "interviews",
    "on-duty": "on_duty",
    "on_duty": "on_duty",
    "od": "on_duty",
    "fee": "fees",
    "fees": "fees",
    "dues": "fees",
    "books": "library",
    "library": "library",
    "profile": "profile",
    "materials": "materials"
  };
  const STUDENT_TAB_IDS = ["dashboard", "schedule", "exams", "materials", "library", "fees", "profile", "tracker", "interviews", "on_duty", "more_menu"];
  // Unknown slugs (e.g. a stale notification link stored in the DB) fall back to the
  // default tab instead of rendering an empty workspace.
  const resolvedPropTab = (() => {
    if (!propActiveTab) return undefined;
    const mapped: string = studentTabAliases[propActiveTab] || propActiveTab;
    return STUDENT_TAB_IDS.includes(mapped) ? mapped : undefined;
  })();
  const activeTab = (resolvedPropTab || localActiveTab) as typeof localActiveTab;
  const setActiveTab = onTabChange || setLocalActiveTab;
  const STUDENT_JUMP_TABS = useMemo(
    () => STUDENT_NAV_ITEMS.map((item) => ({ id: item.id, label: item.label, desc: item.desc })),
    []
  );
  const {
    isOpen: isJumpOpen,
    setIsOpen: setIsJumpOpen,
    query: jumpQuery,
    setQuery: setJumpQuery,
    open: openJump,
  } = useQuickJump();

  // The academic-tracker slices are left off the login bundle (multi-megabyte, never
  // first paint). This is the only student surface that renders them, so pull just those
  // slices the first time the tracker tab is opened. Gate on the RESOLVED tab: in the
  // routed flow activeTab comes from the URL, so localActiveTab never changes on its own.
  useEffect(() => {
    if (activeTab !== "tracker") return;
    if (studentAcademicTracker.length === 0 || academicTracker.length === 0) {
      void reloadStudentAcademicTracker();
      void reloadAcademicTracker();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const [examClockNow, setExamClockNow] = useState(() => getServerNow());

  useEffect(() => {
    if (activeTab !== "exams") return;
    const refreshExamClock = () => setExamClockNow(getServerNow());
    const interval = window.setInterval(refreshExamClock, 30_000);
    document.addEventListener("visibilitychange", refreshExamClock);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshExamClock);
    };
  }, [activeTab]);

  const [highlightedDate, setHighlightedDate] = useState<string | null>(null);
  const [highlightedWeek, setHighlightedWeek] = useState<number | null>(null);

  // Handle notification jumps, search queries, and dynamic class/tab switching
  useEffect(() => {
    const handleNavigation = (targetUrl?: string, targetDate?: string, tabHint?: string) => {
      let urlStr = targetUrl || (typeof window !== "undefined" ? window.location.search : "");
      let dateParam = targetDate;
      let tabParam = tabHint;

      const params = new URLSearchParams(
        urlStr.includes("?")
          ? urlStr.split("?")[1]
          : (typeof window !== "undefined" ? window.location.search : "")
      );

      if (!dateParam) {
        dateParam = params.get("date") || undefined;
      }
      if (!tabParam) {
        tabParam = params.get("tab") || undefined;
      }

      const catParam = params.get("category");
      const subjParam = params.get("subject");
      const weekParam = params.get("week");
      const targetIdParam = params.get("targetId");

      if (catParam === "skill" || catParam === "academic") {
        setStudentTrackerCategory(catParam);
      }
      if (subjParam) {
        if (catParam === "academic") {
          setStudentAcadSubject(subjParam);
        } else {
          const matchSub =
            assignedMentorSubjects.find(
              (s) => s.toLowerCase().trim() === subjParam.toLowerCase().trim()
            ) ||
            studentSubjects.find(
              (s) => s.name.toLowerCase().trim() === subjParam.toLowerCase().trim()
            )?.name ||
            subjParam;
          setStudentTrackerSubject(matchSub);
        }
      }
      if (weekParam) {
        const wkNum = parseInt(weekParam, 10);
        if (!isNaN(wkNum)) {
          setStudentTrackerWeek(wkNum);
          setHighlightedWeek(wkNum);
          let attempts = 0;
          const scrollTarget = () => {
            attempts++;
            const el =
              document.getElementById(`skill-task-week-${wkNum}`) ||
              document.getElementById(`acad-task-week-${wkNum}`);
            if (el) {
              el.scrollIntoView({ behavior: "smooth", block: "center" });
            } else if (attempts < 10) {
              setTimeout(scrollTarget, 100);
            }
          };
          setTimeout(scrollTarget, 100);
          setTimeout(() => setHighlightedWeek(null), 6000);
        }
      }
      if (targetIdParam) {
        let attempts = 0;
        const scrollTargetId = () => {
          attempts++;
          const el = document.getElementById(targetIdParam);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
          } else if (attempts < 10) {
            setTimeout(scrollTargetId, 100);
          }
        };
        setTimeout(scrollTargetId, 100);
      }

      if (dateParam) {
        const offset = calculateWeekOffsetForDate(dateParam);
        setWeekOffset(offset);
        setHighlightedDate(dateParam);
        setActiveTab("schedule");

        // Auto scroll to target date row after render
        setTimeout(() => {
          const el = document.getElementById(`date-row-${dateParam}`);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }, 300);

        setTimeout(() => {
          setHighlightedDate(null);
        }, 6000);
      } else if (tabParam && ["dashboard", "schedule", "marks", "exams", "library", "fees", "profile", "tracker", "interviews"].includes(tabParam)) {
        setActiveTab(tabParam as any);
      }
    };

    // 1. Check intent stored from notification click
    if (typeof window !== "undefined") {
      try {
        const stored = sessionStorage.getItem("fp_notif_target");
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Date.now() - (parsed.timestamp || 0) < 30000) {
            handleNavigation(parsed.url, parsed.date);
          }
          sessionStorage.removeItem("fp_notif_target");
        } else {
          handleNavigation();
        }
      } catch (_) {
        handleNavigation();
      }
    }

    // 2. Global event listener for instant reactive navigation while on this page
    const onNavEvent = (e: any) => {
      if (e?.detail) {
        handleNavigation(e.detail.url, e.detail.date);
      }
    };
    window.addEventListener("fp_navigate_target", onNavEvent);
    return () => window.removeEventListener("fp_navigate_target", onNavEvent);
  }, [activeTab, setActiveTab, setWeekOffset]);

  const [isCollapsed, setIsCollapsed] = useState(false);
  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("fp_sidebar_collapsed") === "true";
      setIsCollapsed(stored);
    }
  }, []);

  // Student Tracker states (Skill vs Academic)
  const [studentTrackerCategory, setStudentTrackerCategory] = useState<"skill" | "academic" | "assessment">("academic");
  const [studentTrackerSubject, setStudentTrackerSubject] = useState("");
  const [studentAcadSubject, setStudentAcadSubject] = useState("");
  const [studentTrackerWeek, setStudentTrackerWeek] = useState<number>(1);
  const [submittingUrlMap, setSubmittingUrlMap] = useState<Record<number, boolean>>({});
  const [studentUploadType, setStudentUploadType] = useState<Record<number, "url" | "file">>({});
  const [submissionFileDrafts, setSubmissionFileDrafts] = useState<Record<string, File | undefined>>({});
  // Academic marks submission draft + loading state per week
  const [acadMarksDraft, setAcadMarksDraft] = useState<Record<number, { quiz?: number; assessment?: number; assignment?: number }>>({});
  const [submittingAcadMarks, setSubmittingAcadMarks] = useState<Record<number, boolean>>({});

  // State for OPAC library search
  const [librarySearch, setLibrarySearch] = useState("");

  // State for Dues payment
  const [paidFees, setPaidFees] = useState<Record<string, boolean>>({});

  const [examSubTab, setExamSubTab] = useState<"schedule" | "results">("results");
  const [marksTypeFilter, setMarksTypeFilter] = useState<string>("all");
  const [marksSearchTerm, setMarksSearchTerm] = useState<string>("");
  const [selectedMobileDayDateStr, setSelectedMobileDayDateStr] = useState<string>("");

  const studentExamScope = `${currentStudent?.department || ""}|${currentStudent?.classGroup || ""}|${currentStudent?.semester || ""}`;
  const studentExamsQuery = useQuery({
    queryKey: qk.studentExams(currentStudent?.id || "none", currentStudent?.college_id || "none", studentExamScope),
    enabled: !!currentStudent?.id && !!currentStudent?.college_id,
    queryFn: async () => {
      const params = new URLSearchParams({
        college_id: currentStudent!.college_id!,
        department: currentStudent!.department || "",
      });
      if (currentStudent!.classGroup) params.set("class_group", currentStudent!.classGroup);
      if (currentStudent!.semester) params.set("semester", currentStudent!.semester);
      const [examsData, marksData] = await Promise.all([
        apiFetch(`/api/exams?${params.toString()}`),
        apiFetch(`/api/exams/marks?student_id=${encodeURIComponent(currentStudent!.id)}`),
      ]);
      return {
        exams: examsData?.success ? (examsData.exams || []) : [],
        marks: marksData?.success ? (marksData.marks || []) : [],
      };
    },
  });
  const studentExamsList = studentExamsQuery.data?.exams || [];
  const studentMarksList = studentExamsQuery.data?.marks || [];
  const examsLoading = studentExamsQuery.isFetching;

  const dailyConfigsQuery = useQuery({
    queryKey: qk.dailyConfigs(currentStudent?.college_id || colleges[0]?.id || ""),
    queryFn: async () => {
      const data = await apiFetch(`/api/daily-configs?college_id=${encodeURIComponent(currentStudent?.college_id || colleges[0]?.id || "")}`);
      return data?.success ? (data.configs || []) : [];
    },
  });
  const dailyConfigsList = dailyConfigsQuery.data || [];
  const findDailyConfigByDate = (dateStr: unknown) => {
    const target = normalizeAttendanceDate(dateStr);
    if (!target) return undefined;
    return dailyConfigsList.find((c: any) => normalizeAttendanceDate(c.dateStr ?? c.datestr) === target);
  };

  useEffect(() => {
    const handleUpdates = () => {
      queryClient.invalidateQueries({ queryKey: ["student-exams"] });
      queryClient.invalidateQueries({ queryKey: ["daily-configs"] });
    };
    window.addEventListener("fp_exams_updated", handleUpdates);
    window.addEventListener("fp_schedule_updated", handleUpdates);
    return () => {
      window.removeEventListener("fp_exams_updated", handleUpdates);
      window.removeEventListener("fp_schedule_updated", handleUpdates);
    };
  }, [queryClient]);

  const [payingFeeId, setPayingFeeId] = useState<string | null>(null);

  // Profile edit state
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [editName, setEditName] = useState(currentStudent?.name || "");
  const [editEmail, setEditEmail] = useState(currentStudent?.email || "");
  const [editId, setEditId] = useState(currentStudent?.id || "");
  const [editDepartment, setEditDepartment] = useState(currentStudent?.department || "");
  const [editClassGroup, setEditClassGroup] = useState(currentStudent?.classGroup || "");
  const [editCollegeId, setEditCollegeId] = useState(currentStudent?.college_id || colleges[0]?.id || "");
  const [editRegisterNumber, setEditRegisterNumber] = useState(currentStudent?.register_number || "");
  const [editRollNumber, setEditRollNumber] = useState(currentStudent?.roll_number || "");
  const [editTenthMark, setEditTenthMark] = useState(currentStudent?.tenth_mark || "");
  const [editEleventhMark, setEditEleventhMark] = useState(currentStudent?.eleventh_mark || "");
  const [editTwelfthMark, setEditTwelfthMark] = useState(currentStudent?.twelfth_mark || "");
  const [editAcademicGroup, setEditAcademicGroup] = useState(currentStudent?.academic_group || "");
  const [editMedium, setEditMedium] = useState(currentStudent?.medium || "");
  const [editBloodGroup, setEditBloodGroup] = useState(currentStudent?.blood_group || "");
  const [editDob, setEditDob] = useState(currentStudent?.dob || "");
  const [editPhone, setEditPhone] = useState(currentStudent?.phone || "");
  const [editParentPhone, setEditParentPhone] = useState(currentStudent?.parent_phone || "");
  const [editAadharNumber, setEditAadharNumber] = useState(currentStudent?.aadhar_number || "");
  const [editLinkedinLink, setEditLinkedinLink] = useState(currentStudent?.linkedin_link || "");
  const [editGithubId, setEditGithubId] = useState(currentStudent?.github_id || "");
  const [editProjectDriveLink, setEditProjectDriveLink] = useState(currentStudent?.project_drive_link || "");
  const [editHackerrankLink, setEditHackerrankLink] = useState(currentStudent?.hackerrank_link || "");
  const [editLeetcodeLink, setEditLeetcodeLink] = useState(currentStudent?.leetcode_link || "");
  const [editFigmaLink, setEditFigmaLink] = useState(currentStudent?.figma_link || "");

  const profileEditPolicyQuery = useQuery<{ classes: string[] }>({
    queryKey: ["profile-edit-policy"],
    queryFn: async () => {
      const data = await apiFetch("/api/profile-edit-policy");
      return { classes: data?.success && Array.isArray(data.classes) ? data.classes : [] };
    },
    staleTime: 60_000,
  });
  const allowedProfileEditClasses = profileEditPolicyQuery.data?.classes || [];

  // State for Bunk Target Slider
  const [bunkTarget, setBunkTarget] = useState(75);

  // Pagination states
  const [booksPage, setBooksPage] = useState(1);
  const [booksPageSize, setBooksPageSize] = useState(25);

  // State for Class Attendance Calendar Month Navigation
  const [attendanceMonthOffset, setAttendanceMonthOffset] = useState<number>(0);
  const [selectedAttendanceDate, setSelectedAttendanceDate] = useState<string | null>(null);

  const studentInterviewsQuery = useQuery<any[]>({
    queryKey: qk.studentInterviews(
      currentStudent?.id || "none",
      `${currentStudent?.classGroup || ""}|${currentStudent?.college_id || ""}`
    ),
    enabled: !!currentStudent?.id,
    queryFn: async () => {
      const data = await apiFetch(`/api/interviews?role=student&studentId=${encodeURIComponent(currentStudent!.id)}&classGroup=${encodeURIComponent(currentStudent!.classGroup || "")}&collegeId=${encodeURIComponent(currentStudent!.college_id || "")}`);
      return data?.success ? (data.interviews || []) : [];
    },
  });
  const studentInterviews = studentInterviewsQuery.data || [];
  const studentInterviewsList = studentInterviews;

  const studentAchievementsQuery = useQuery({
    queryKey: qk.studentAchievements(currentStudent?.id || "none"),
    enabled: !!currentStudent?.id,
    queryFn: async () => {
      const data = await apiFetch(`/api/achievements?studentId=${encodeURIComponent(currentStudent!.id)}`);
      return data?.success && Array.isArray(data.records) ? (data.records as any[]) : [];
    },
  });
  const studentAchievements = studentAchievementsQuery.data || [];
  const loadingStudentAchievements = studentAchievementsQuery.isFetching;

  // HackerRank & LeetCode Contest links (Fetched dynamically per college from external database)
  const contestQuery = useQuery({
    queryKey: qk.contestLinks(
      currentStudent?.college_id || "",
      colleges?.find(c => c.id === currentStudent?.college_id)?.name || "",
      currentStudent?.department || "",
      currentStudent?.classGroup || ""
    ),
    enabled: !!currentStudent,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (currentStudent!.college_id) params.set("collegeId", currentStudent!.college_id);
      const clgObj = colleges?.find(c => c.id === currentStudent!.college_id);
      if (clgObj?.name) params.set("collegeName", clgObj.name);
      if (currentStudent!.department) params.set("department", currentStudent!.department);
      if (currentStudent!.classGroup) params.set("classGroup", currentStudent!.classGroup);
      const data = await apiFetch(`/api/student/contest-links?${params.toString()}`);
      return data?.success ? data : null;
    },
  });
  const contestData = contestQuery.data || null;
  const loadingContests = contestQuery.isFetching;

  // Live LeetCode & HackerRank student performance data
  const codingStatsQuery = useQuery({
    queryKey: qk.studentCodingStats(
      currentStudent?.id || "none",
      [
        currentStudent?.register_number || currentStudent?.roll_number || "",
        currentStudent?.email || "",
        currentStudent?.name || "",
        currentStudent?.college_id || "",
        currentStudent?.leetcode_link || "",
        currentStudent?.hackerrank_link || "",
      ].join("|")
    ),
    enabled: !!currentStudent,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (currentStudent!.id) params.set("studentId", currentStudent!.id);
      const reg = currentStudent!.register_number || currentStudent!.roll_number;
      if (reg) params.set("registerNumber", reg);
      if (currentStudent!.email) params.set("email", currentStudent!.email);
      if (currentStudent!.name) params.set("name", currentStudent!.name);
      if (currentStudent!.college_id) params.set("collegeId", currentStudent!.college_id);
      const clgObj = colleges?.find(c => c.id === currentStudent!.college_id);
      if (clgObj?.name) params.set("collegeName", clgObj.name);
      if (currentStudent!.leetcode_link) params.set("leetcodeUrl", currentStudent!.leetcode_link);
      if (currentStudent!.hackerrank_link) params.set("hackerrankUrl", currentStudent!.hackerrank_link);
      const data = await apiFetch(`/api/coding-stats?${params.toString()}`);
      return data?.success ? data : null;
    },
  });
  const codingStatsData = codingStatsQuery.data || null;
  const loadingCodingStats = codingStatsQuery.isFetching;

  const [codingDetailTab, setCodingDetailTab] = useState<"leetcode" | "hackerrank">("leetcode");
  const [codingDetailSearch, setCodingDetailSearch] = useState("");
  const codingDetailsQuery = useQuery({
    queryKey: ["student-coding-details", currentStudent?.id || "none", currentStudent?.college_id || ""],
    enabled: !!currentStudent?.id && activeTab === "profile",
    queryFn: async () => {
      const params = new URLSearchParams({
        scope: "detail",
        personType: "student",
        id: currentStudent!.id,
      });
      if (currentStudent!.college_id) params.set("collegeId", currentStudent!.college_id);
      const clgObj = colleges?.find((c) => c.id === currentStudent!.college_id);
      if (clgObj?.name) params.set("collegeName", clgObj.name);
      return apiFetch<any>(`/api/coding-stats/details?${params.toString()}`);
    },
    staleTime: 2 * 60 * 1000,
  });
  const codingDetailsData = codingDetailsQuery.data || null;
  const loadingCodingDetails = codingDetailsQuery.isFetching;

  useEffect(() => {
    if (currentStudent) {
      setEditName(currentStudent.name);
      setEditEmail(currentStudent.email || "");
      setEditId(currentStudent.id);
      setEditDepartment(currentStudent.department || "");
      setEditClassGroup(currentStudent.classGroup || "");
      setEditCollegeId(currentStudent.college_id || colleges[0]?.id || "");
      setEditRegisterNumber(currentStudent.register_number || "");
      setEditRollNumber(currentStudent.roll_number || "");
      setEditTenthMark(currentStudent.tenth_mark || "");
      setEditEleventhMark(currentStudent.eleventh_mark || "");
      setEditTwelfthMark(currentStudent.twelfth_mark || "");
      setEditAcademicGroup(currentStudent.academic_group || "");
      setEditMedium(currentStudent.medium || "");
      setEditBloodGroup(currentStudent.blood_group || "");
      setEditDob(currentStudent.dob || "");
      setEditPhone(currentStudent.phone || "");
      setEditParentPhone(currentStudent.parent_phone || "");
      setEditAadharNumber(currentStudent.aadhar_number || "");
      setEditLinkedinLink(currentStudent.linkedin_link || "");
      setEditGithubId(currentStudent.github_id || "");
      setEditProjectDriveLink(currentStudent.project_drive_link || "");
      setEditHackerrankLink(currentStudent.hackerrank_link || "");
      setEditLeetcodeLink(currentStudent.leetcode_link || "");
      setEditFigmaLink(currentStudent.figma_link || "");
    }
  }, [currentStudent]);

  const startEditingProfile = () => {
    if (currentStudent) {
      setEditName(currentStudent.name);
      setEditEmail(currentStudent.email || "");
      setEditId(currentStudent.id);
      setEditDepartment(currentStudent.department || "");
      setEditClassGroup(currentStudent.classGroup || "");
      setEditCollegeId(currentStudent.college_id || colleges[0]?.id || "");
      setEditRegisterNumber(currentStudent.register_number || "");
      setEditRollNumber(currentStudent.roll_number || "");
      setEditTenthMark(currentStudent.tenth_mark || "");
      setEditEleventhMark(currentStudent.eleventh_mark || "");
      setEditTwelfthMark(currentStudent.twelfth_mark || "");
      setEditAcademicGroup(currentStudent.academic_group || "");
      setEditMedium(currentStudent.medium || "");
      setEditBloodGroup(currentStudent.blood_group || "");
      setEditDob(currentStudent.dob || "");
      setEditPhone(currentStudent.phone || "");
      setEditParentPhone(currentStudent.parent_phone || "");
      setEditAadharNumber(currentStudent.aadhar_number || "");
      setEditLinkedinLink(currentStudent.linkedin_link || "");
      setEditGithubId(currentStudent.github_id || "");
      setEditProjectDriveLink(currentStudent.project_drive_link || "");
      setEditHackerrankLink(currentStudent.hackerrank_link || "");
      setEditLeetcodeLink(currentStudent.leetcode_link || "");
      setEditFigmaLink(currentStudent.figma_link || "");
      setIsEditingProfile(true);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingProfile) return;
    if (!editName.trim()) {
      toast("Name is required.", "warning");
      return;
    }
    setIsSavingProfile(true);
    try {
      const res = await updateStudent({
        id: editId,
        name: editName,
        email: editEmail,
        role: "student",
        department: editDepartment,
        classGroup: editClassGroup,
        college_id: editCollegeId,
        register_number: editRegisterNumber,
        roll_number: editRollNumber,
        tenth_mark: editTenthMark,
        eleventh_mark: editEleventhMark,
        twelfth_mark: editTwelfthMark,
        academic_group: editAcademicGroup,
        medium: editMedium,
        blood_group: editBloodGroup,
        dob: editDob,
        phone: editPhone,
        parent_phone: editParentPhone,
        // ROLE_UI_AUDIT S1 (P0): never send Aadhaar from student self-edit — the
        // field is CAM/Admin-managed. Omitting it keeps the stored value intact.
        linkedin_link: editLinkedinLink,
        github_id: editGithubId,
        project_drive_link: editProjectDriveLink,
        hackerrank_link: editHackerrankLink,
        leetcode_link: editLeetcodeLink,
        figma_link: editFigmaLink
      });
      if (res.success) {
        toast("Profile updated successfully!", "success");
        setIsEditingProfile(false);
      } else {
        toast("Error: " + res.message, "error");
      }
    } catch (err: any) {
      toast("Error updating profile: " + (err.message || "Network error"), "error");
    } finally {
      setIsSavingProfile(false);
    }
  };

  if (!currentStudent) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-[60vh] p-6 text-center">
        <div className="h-12 w-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-amber-500 mb-4 animate-pulse">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
        <h3 className="text-base font-bold text-slate-900 mb-1">Loading Student Portal…</h3>
        <p className="text-xs text-slate-500 max-w-sm">
          Fetching your academic timetable, attendance history, and course records.
        </p>
      </div>
    );
  }

  // Helper: normalize a classGroup string for fuzzy comparison (uses canonical cohort normalization)
  const normalizeClassGroup = (cg: string): string => {
    if (!cg) return "";
    return normalizeClassGroupCanonical(cg)
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  };

  const studentGroupNorm = normalizeClassGroup(currentStudent.classGroup);
  const studentSectionNorm = resolveRecordSection(currentStudent);
  const matchesStudentTaskCohort = useCallback((taskGroup?: string) => {
    if (!taskGroup) return false;
    const taskSection = resolveRecordSection({ class_group: taskGroup });
    if (studentSectionNorm && taskSection && studentSectionNorm !== taskSection) return false;
    if (normalizeClassGroup(taskGroup) === studentGroupNorm) return true;
    return matchesStudentToClassGroup(currentStudent, taskGroup, coursesList, subjectsList);
  }, [currentStudent, studentGroupNorm, studentSectionNorm, coursesList, subjectsList]);

  // Helper to parse student's classGroup into clean components
  const getStudentClassDetails = (classGroup?: string) =>
    resolveStudentClassDetails(
      classGroup,
      currentStudent?.semester,
      subjectsList,
      coursesList
    );

  const studentClassDetails = getStudentClassDetails(currentStudent?.classGroup);
  const studentSubjects = useMemo(() => subjectsList.filter(s => {
    if (s.college_id && currentStudent?.college_id && s.college_id !== currentStudent.college_id) return false;
    if (s.semester && studentClassDetails.sem) {
      const subjectSemNum = toSemesterNumber(s.semester);
      const studentSemNum = toSemesterNumber(studentClassDetails.sem);
      if (subjectSemNum > 0 && studentSemNum > 0) {
        if (subjectSemNum !== studentSemNum) return false;
      } else if (s.semester.toLowerCase().trim() !== studentClassDetails.sem.toLowerCase().trim()) {
        return false;
      }
    }
    if (!studentClassDetails.course) return true;
    const sDept = (s.department || "").toLowerCase().trim();
    const cLower = studentClassDetails.course.toLowerCase().trim();
    return sDept === cLower || sDept.includes(cLower) || cLower.includes(sDept);
  }), [subjectsList, currentStudent, studentClassDetails.sem, studentClassDetails.course]);

  // 1. Get all slots for student's class group — using robust fuzzy + cohort matching
  const myClassSlots = useMemo(() => slots.filter((s) => {
    if (!currentStudent) return false;

    // Check college_id if set on slot and student
    if (s.college_id && currentStudent.college_id && s.college_id !== currentStudent.college_id) {
      return false;
    }

    // Strict section matching across both student.section/slot.section and embedded classGroup section
    const studentSec = resolveRecordSection(currentStudent);
    const slotSec = resolveRecordSection(s);
    if (studentSec && slotSec && studentSec !== slotSec) {
      return false;
    }

    // A. Direct or normalized classGroup match
    if (s.classGroup) {
      if (normalizeClassGroup(s.classGroup) === studentGroupNorm) return true;
      if (isCohortMatching(s.classGroup, currentStudent.classGroup, coursesList, subjectsList)) return true;
    }

    // B. Department and semester fallback matching
    const studentDept = currentStudent.department || "";
    const studentSem = currentStudent.semester || (currentStudent.classGroup ? currentStudent.classGroup.match(/Semester\s*\d+/i)?.[0] : "") || "";

    const slotDept = s.department || (s.classGroup ? getDeptFromClassGroup(s.classGroup) : "");
    const slotSem = s.semester || (s.classGroup ? s.classGroup.match(/Semester\s*\d+/i)?.[0] : "") || "";

    if (studentDept && slotDept && studentSem && slotSem) {
      const dMatch = studentDept.toLowerCase().trim() === slotDept.toLowerCase().trim() ||
        getDeptFromClassGroup(studentDept).toLowerCase() === getDeptFromClassGroup(slotDept).toLowerCase();
      const sMatch = studentSem.toLowerCase().trim() === slotSem.toLowerCase().trim();
      if (dMatch && sMatch) return true;
    }

    // C. Subject match fallback: slot course matches one of student's semester subjects
    // Only for slots without an explicit conflicting cohort — otherwise shared subjects
    // (Aptitude, Communication, Mock Interview, etc.) leak other departments' slots and mentors.
    if (s.classGroup) return false;
    if (studentDept && slotDept && !(studentDept.toLowerCase().trim() === slotDept.toLowerCase().trim() ||
      getDeptFromClassGroup(studentDept).toLowerCase() === getDeptFromClassGroup(slotDept).toLowerCase())) {
      return false;
    }
    if (s.course && studentClassDetails?.sem) {
      const isSubjMatch = studentSubjects.some(sub => isSubjectNameMatch(sub.name, s.course));
      if (isSubjMatch) return true;
    }

    return false;
  }), [slots, currentStudent, studentGroupNorm, coursesList, subjectsList, studentSubjects, studentClassDetails.sem]);

  // Authoritative Batch Incharge (Faculty Coordinator) designated for this student's course/department
  const studentBatchIncharge = useMemo(() => {
    if (!currentStudent) return null;
    const studentDept = (currentStudent.department || "").trim().toLowerCase();
    const studentCg = (currentStudent.classGroup || "").trim().toLowerCase();
    const studentColId = currentStudent.college_id;

    const matchedCourse = (coursesList || []).find(c => {
      const colMatch = !studentColId || !c.college_id || c.college_id === studentColId;
      if (!colMatch) return false;
      const cName = (c.name || "").trim().toLowerCase();
      const cCode = (c.code || "").trim().toLowerCase();
      if (studentDept && (cName === studentDept || (cCode && cCode === studentDept))) return true;
      if (studentCg && (studentCg.startsWith(cName) || (cCode && studentCg.startsWith(cCode)))) return true;
      return false;
    }) || (coursesList || []).find(c => {
      const cName = (c.name || "").trim().toLowerCase();
      return studentDept && cName === studentDept;
    });

    if (matchedCourse) {
      const studentSec = resolveRecordSection(currentStudent);
      const resolved = resolveCourseInchargeForCohort(
        matchedCourse.incharge_mentor_id,
        matchedCourse.incharge_mentor_name,
        { semester: currentStudent.semester || studentClassDetails.sem || "", section: studentSec }
      );
      if (resolved.name) {
        return {
          id: resolved.id,
          name: resolved.name,
          courseName: matchedCourse.name
        };
      }
      if (resolved.id) {
        const m = (mentors || []).find(men => men.id === resolved.id);
        if (m?.name) {
          return {
            id: m.id,
            name: m.name,
            courseName: matchedCourse.name
          };
        }
      }
    }

    return null;
  }, [currentStudent, coursesList, mentors]);

  // Synchronize the current active shift with the student's actual timetable slot shift
  useEffect(() => {
    let studentShift: "shift_1" | "shift_2" | "general" = "general";
    if (myClassSlots.length > 0) {
      studentShift = myClassSlots[0].shift as "shift_1" | "shift_2" | "general";
    } else if (currentStudent?.classGroup) {
      const groupLower = currentStudent.classGroup.toLowerCase();
      if (groupLower.includes("shift 1") || groupLower.includes("shift_1")) {
        studentShift = "shift_1";
      } else if (groupLower.includes("shift 2") || groupLower.includes("shift_2")) {
        studentShift = "shift_2";
      }
    }

    if (studentShift && currentShift !== studentShift) {
      setCurrentShift(studentShift);
    }
  }, [myClassSlots, currentStudent, currentShift, setCurrentShift]);

  useEffect(() => {
    if (studentSubjects.length > 0 && !studentTrackerSubject) {
      setStudentTrackerSubject(studentSubjects[0].name);
    }
  }, [studentSubjects, studentTrackerSubject]);

  // 2. Get all attendance records for this student (Memoized)
  const myAttendance = useMemo(() => {
    return studentAttendance.filter((a) => a.studentId === currentStudent.id);
  }, [studentAttendance, currentStudent.id]);

  // Daily-evaluated Stats Calculations (1 period absent = full day absent, exam day single marking is enough)
  const evaluatedDailyStats = useMemo(() => {
    const recordsByDate = new Map<string, any[]>();
    myAttendance.forEach(att => {
      const key = normalizeAttendanceDate(att.dateStr);
      const arr = recordsByDate.get(key) || [];
      arr.push(att);
      recordsByDate.set(key, arr);
    });

    let totalDays = 0;
    let presentDays = 0;
    let absentDays = 0;

    recordsByDate.forEach((recs, dStr) => {
      const d = parseDbDate(dStr);
      const isSunday = d.getDay() === 0;
      const isExam = isExamDate(dStr, dailyConfigsList, myAttendance);
      if (isSunday && !isExam) return; // Skip invalid Sunday records

      totalDays++;
      const evalRes = evaluateDailyStudentAttendance(recs, 0, isExam);
      presentDays += evalRes.presentDays;
      absentDays += evalRes.absentDays;
    });

    const overallPercentage = totalDays > 0 ? (presentDays / totalDays) * 100 : 100;
    return {
      totalClasses: totalDays,
      presentClasses: presentDays,
      absentClasses: absentDays,
      overallPercentage
    };
  }, [myAttendance, dailyConfigsList]);

  const totalClasses = evaluatedDailyStats.totalClasses;
  const presentClasses = evaluatedDailyStats.presentClasses;
  const absentClasses = evaluatedDailyStats.absentClasses;
  const overallPercentage = evaluatedDailyStats.overallPercentage;

  // Compute Bunk / Attendance Projection calculations (Memoized)
  const bunkStats = useMemo(() => {
    if (totalClasses === 0) return { status: "no_data", value: 0 };

    if (overallPercentage >= bunkTarget) {
      const targetRatio = bunkTarget / 100;
      const maxTotal = Math.floor(presentClasses / targetRatio);
      const safeSkip = maxTotal - totalClasses;
      return {
        status: "safe",
        value: safeSkip >= 0 ? safeSkip : 0
      };
    } else {
      const targetPct = bunkTarget;
      const numerator = targetPct * totalClasses - 100 * presentClasses;
      const denominator = 100 - targetPct;
      const requiredConsecutive = Math.ceil(numerator / denominator);
      return {
        status: "shortage",
        value: requiredConsecutive >= 0 ? requiredConsecutive : 0
      };
    }
  }, [totalClasses, overallPercentage, presentClasses, bunkTarget]);

  // Group attendance by Course (Memoized)
  const courseStats = useMemo(() => {
    const statsObj: Record<string, { present: number; absent: number; od: number; total: number }> = {};

    myClassSlots.forEach((slot) => {
      if (slot.course && !statsObj[slot.course]) {
        statsObj[slot.course] = { present: 0, absent: 0, od: 0, total: 0 };
      }
    });

    myAttendance.forEach((att) => {
      const slot = slots.find((s) => s.id === att.slotId);
      if (slot && slot.course) {
        if (!statsObj[slot.course]) {
          statsObj[slot.course] = { present: 0, absent: 0, od: 0, total: 0 };
        }
        const status = String(att.status || "").trim().toLowerCase();
        if (status === "present" || status === "late") {
          statsObj[slot.course].present++;
        } else if (status === "od") {
          statsObj[slot.course].od++;
        } else {
          statsObj[slot.course].absent++;
        }
        statsObj[slot.course].total++;
      }
    });

    return statsObj;
  }, [myClassSlots, myAttendance, slots]);

  // Student OD / leave requests (drives the calendar "Leave" colour before attendance is marked).
  // Must stay above attendanceCalendarData, which reads studentOdRequests.
  const studentOdQuery = useQuery({
    queryKey: qk.studentOd(currentStudent?.id || "none"),
    enabled: !!currentStudent?.id,
    queryFn: async () => {
      const data = await apiFetch<any>("/api/requests/leave");
      return data?.success && Array.isArray(data.requests) ? (data.requests as any[]) : [];
    },
    staleTime: 60 * 1000,
  });
  const studentOdRequests = studentOdQuery.data || [];

  // Memoized Attendance Calendar Month view for Dashboard Class Attendance
  const attendanceCalendarData = useMemo(() => {
    const baseDate = new Date();
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth() + attendanceMonthOffset, 1);
    const year = d.getFullYear();
    const month = d.getMonth();
    const monthName = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    const todayStr = getLocalDateStr();

    // Monday = 0, Tuesday = 1, ... Sunday = 6
    const firstDayIndex = (d.getDay() + 6) % 7;
    const totalDaysInMonth = new Date(year, month + 1, 0).getDate();

    const mentorsById = new Map<string, string>();
    (mentors || []).forEach((m: any) => {
      if (m?.id) mentorsById.set(String(m.id), String(m.name || "Faculty"));
    });

    const slotsById = new Map<string, Slot>();
    (slots || []).forEach((s: Slot) => {
      if (s?.id) slotsById.set(String(s.id), s);
    });

    const recordsByDate = new Map<string, any[]>();
    myAttendance.forEach((att: any) => {
      const ds = String(att.dateStr || att.datestr || "").slice(0, 10);
      if (!ds) return;
      const arr = recordsByDate.get(ds) || [];
      arr.push(att);
      recordsByDate.set(ds, arr);
    });

    const odDayMap = buildOdDayMap(studentOdRequests);

    const interviewDayMap = new Map<string, string>();
    (studentInterviewsList || []).forEach((inv: any) => {
      if (!isInterviewRelevantToStudent(inv, currentStudent, coursesList, subjectsList)) return;
      const ds = normalizeAttendanceDate(inv.target_date);
      if (!ds) return;
      if (!interviewDayMap.has(ds)) {
        interviewDayMap.set(ds, String(inv.subject || "Mock Interview"));
      }
    });

    type PeriodRow = {
      key: string;
      time: string;
      startMin: number;
      course: string;
      mentorName: string;
      status: "present" | "absent" | "od" | "late" | "not_marked";
      markedByMentor: boolean;
      notes?: string;
    };

    type DayEntry = {
      type: "pad" | "day";
      day?: number;
      dateStr?: string;
      status?: "present" | "partial_absent" | "absent" | "od" | "unmarked_past" | "holiday" | "event" | "exam" | "training" | "leave_pending" | "leave_approved" | "unmarked";
      dayConfig?: any;
      pCount?: number;
      aCount?: number;
      odCount?: number;
      lateCount?: number;
      unmarkedCount?: number;
      totalScheduled?: number;
      totalMarked?: number;
      isSunday?: boolean;
      isFuture?: boolean;
      isToday?: boolean;
      isHolidayDay?: boolean;
      isEventDay?: boolean;
      isExamDay?: boolean;
      isTrainingDay?: boolean;
      isInterviewDay?: boolean;
      interviewSubject?: string;
      leaveState?: OdDayState;
      holidayName?: string;
      periods?: PeriodRow[];
      key: string;
    };

    const days: DayEntry[] = [];
    for (let i = 0; i < firstDayIndex; i++) {
      days.push({ type: "pad", key: `pad-${i}` });
    }

    let monthPresentDays = 0;
    let monthAbsentDays = 0;
    let monthOdDays = 0;
    let monthUnmarkedDays = 0;
    let monthTotalMarked = 0;

    const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

    for (let day = 1; day <= totalDaysInMonth; day++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const dayDate = new Date(year, month, day);
      const isSunday = dayDate.getDay() === 0;
      const defaultWeekday = weekdayNames[dayDate.getDay()];
      const isFuture = dateStr > todayStr;
      const isToday = dateStr === todayStr;

      const dayConfig = findDailyConfigByDate(dateStr);
      const isHoliday = isSunday || isDayTypeHoliday(dayConfig);
      const isEvent = isDayTypeEvent(dayConfig);
      const isExam = isDayTypeExam(dayConfig);

      const dayRecs = !isSunday || isExam || isEvent ? (recordsByDate.get(dateStr) || []) : [];

      // Resolve scheduled periods for this date via Day Order (falling back to weekday)
      const effectiveDayName = isHoliday
        ? ""
        : hasDayOrder(dayConfig)
          ? mapDayOrderToDayName(dayConfig.day_order, defaultWeekday)
          : defaultWeekday;

      const scheduledSlots = (!isHoliday && effectiveDayName)
        ? myClassSlots.filter((s) => String(s.day || "").toLowerCase() === effectiveDayName.toLowerCase())
        : [];

      const usedRecIds = new Set<string>();
      const recBySlotId = new Map<string, any>();
      dayRecs.forEach((rec: any) => {
        const sid = String(rec.slotId || rec.slotid || "");
        if (sid) recBySlotId.set(sid, rec);
      });

      const periods: PeriodRow[] = [];

      scheduledSlots.forEach((slot) => {
        const rec = recBySlotId.get(String(slot.id));
        if (rec?.id) usedRecIds.add(String(rec.id));
        const rawStatus = String(rec?.status || "").toLowerCase().trim();
        const status: PeriodRow["status"] =
          !rec ? "not_marked"
            : rawStatus === "present" ? "present"
            : rawStatus === "absent" ? "absent"
            : rawStatus === "od" ? "od"
            : rawStatus === "late" ? "late"
            : "absent";
        const markerId = String(rec?.markedBy || rec?.markedby || slot.mentorId || "");
        const startTimeStr = String(slot.time || "").split(/\s*-\s*/)[0] || "";
        periods.push({
          key: `${dateStr}-${slot.id}`,
          time: String(slot.time || "—"),
          startMin: parseTimeToMinutes(startTimeStr),
          course: String(slot.course || "Class"),
          mentorName: mentorsById.get(markerId) || "Faculty",
          status,
          markedByMentor: !!rec,
          notes: rec?.notes ? String(rec.notes) : undefined,
        });
      });

      // Include any marked attendance records whose slot wasn't matched above (e.g. extra/substituted slot)
      dayRecs.forEach((rec: any, idx: number) => {
        if (rec?.id && usedRecIds.has(String(rec.id))) return;
        const sid = String(rec.slotId || rec.slotid || "");
        if (sid && scheduledSlots.some((s) => String(s.id) === sid)) return;
        const linkedSlot = slotsById.get(sid);
        const rawStatus = String(rec?.status || "").toLowerCase().trim();
        const status: PeriodRow["status"] =
          rawStatus === "present" ? "present"
            : rawStatus === "absent" ? "absent"
            : rawStatus === "od" ? "od"
            : rawStatus === "late" ? "late"
            : "absent";
        const timeStr = String(linkedSlot?.time || "—");
        const startTimeStr = timeStr.split(/\s*-\s*/)[0] || "";
        const markerId = String(rec?.markedBy || rec?.markedby || linkedSlot?.mentorId || "");
        periods.push({
          key: `${dateStr}-extra-${rec?.id || idx}`,
          time: timeStr,
          startMin: parseTimeToMinutes(startTimeStr),
          course: String(rec?.coveredSubject || rec?.coveredsubject || linkedSlot?.course || "Class"),
          mentorName: mentorsById.get(markerId) || "Faculty",
          status,
          markedByMentor: true,
          notes: rec?.notes ? String(rec.notes) : undefined,
        });
      });

      periods.sort((a, b) => a.startMin - b.startMin);

      const pCount = periods.filter((p) => p.status === "present").length;
      const aCount = periods.filter((p) => p.status === "absent").length;
      const odCount = periods.filter((p) => p.status === "od").length;
      const lateCount = periods.filter((p) => p.status === "late").length;
      const unmarkedCount = periods.filter((p) => p.status === "not_marked").length;
      const totalMarked = pCount + aCount + odCount + lateCount;
      const totalScheduled = periods.length;

      const leaveState = odDayMap.get(dateStr);
      const interviewSubject = interviewDayMap.get(dateStr);
      const isInterviewDay = Boolean(interviewSubject);
      const isTrainingDay = isDayTypeTraining(dayConfig);
      const isHolidayFlag = !isSunday && isDayTypeHoliday(dayConfig);
      const isEventFlag = isDayTypeEvent(dayConfig);
      const isExamFlag = isDayTypeExam(dayConfig);

      let status: DayEntry["status"] = "unmarked";

      if (totalMarked > 0) {
        monthTotalMarked++;
        if (aCount > 0) {
          status = (pCount > 0 || odCount > 0 || lateCount > 0) ? "partial_absent" : "absent";
          monthAbsentDays++;
        } else if (odCount > 0 && pCount === 0 && lateCount === 0) {
          status = "od";
          monthOdDays++;
          monthPresentDays++;
        } else {
          status = "present";
          monthPresentDays++;
        }
      } else if (leaveState === "pending") {
        status = "leave_pending";
      } else if (isHoliday) {
        status = isSunday ? "unmarked" : "holiday";
      } else if (isTrainingDay) {
        status = "training";
      } else if (isEvent) {
        status = "event";
      } else if (isExam) {
        status = "exam";
      } else if (isInterviewDay) {
        status = "event";
      } else if (leaveState === "approved") {
        status = "leave_approved";
        monthPresentDays++;
        monthTotalMarked++;
      } else if (!isFuture && totalScheduled > 0) {
        status = "unmarked_past";
        monthUnmarkedDays++;
      }

      days.push({
        type: "day",
        day,
        dateStr,
        status,
        dayConfig,
        pCount,
        aCount,
        odCount,
        lateCount,
        unmarkedCount,
        totalScheduled,
        totalMarked,
        isSunday,
        isFuture,
        isToday,
        isHolidayDay: isHolidayFlag,
        isEventDay: isEventFlag,
        isExamDay: isExamFlag,
        isTrainingDay,
        isInterviewDay,
        interviewSubject,
        leaveState: leaveState || (status === "od" ? "approved" : undefined),
        holidayName: isHolidayFlag ? (dayConfig?.notes || "Holiday") : undefined,
        periods,
        key: dateStr
      });
    }

    const monthPercentage = monthTotalMarked > 0 ? Math.round((monthPresentDays / monthTotalMarked) * 100) : 100;

    return {
      monthName,
      days,
      monthPresentDays,
      monthAbsentDays,
      monthOdDays,
      monthUnmarkedDays,
      monthTotalMarked,
      monthPercentage
    };
  }, [attendanceMonthOffset, myAttendance, dailyConfigsList, myClassSlots, mentors, slots, studentOdRequests, studentInterviewsList, currentStudent, coursesList, subjectsList]);

  // Cohort Weekly Tasks for Dashboard View
  const dashboardCohortTasks = useMemo(() => {
    const nowMs = getServerTimestamp();
    return (weeklyTasks || []).filter(task => {
      if (!matchesStudentTaskCohort(task.class_group)) return false;
      if (task.date_to) {
        const win = resolveSkillTaskWindow(task);
        return nowMs <= win.deadlineEpoch + 7 * 24 * 60 * 60 * 1000;
      }
      if (!task.created_at) return false;
      const ageDays = (nowMs - parseDbDate(task.created_at).getTime()) / (1000 * 3600 * 24);
      return Number.isFinite(ageDays) && ageDays >= 0 && ageDays <= 14;
    }).sort((a, b) => resolveSkillTaskWindow(b).startEpoch - resolveSkillTaskWindow(a).startEpoch).slice(0, 4);
  }, [weeklyTasks, matchesStudentTaskCohort]);

  // Subjects with mentor-assigned weekly tasks or marked as skill subjects for this student's class group
  const assignedMentorSubjects = useMemo(() => {
    const matchingTasks = (weeklyTasks || []).filter(task => matchesStudentTaskCohort(task.class_group));
    const taskSubjects = matchingTasks.map(t => t.subject).filter(Boolean);
    const scoredSubjects = (studentTracker || [])
      .filter(entry =>
        entry.student_id === currentStudent?.id &&
        (!entry.class_group || matchesStudentTaskCohort(entry.class_group))
      )
      .map(entry => entry.subject)
      .filter(Boolean);

    // Also include enrolled semester subjects that are explicitly marked as skill subjects
    const skillEnrolledSubjects = (studentSubjects || []).filter(s => isSkillSubject(s)).map(s => s.name);

    // Deduplicate case-insensitively (preferring timetable / task spelling)
    const seen = new Set<string>();
    const combined: string[] = [];
    for (const raw of [...taskSubjects, ...scoredSubjects, ...skillEnrolledSubjects]) {
      const clean = String(raw || "").trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      combined.push(clean);
    }
    return combined;
  }, [weeklyTasks, studentTracker, currentStudent?.id, studentSubjects, matchesStudentTaskCohort]);

  // Automatically sync studentTrackerSubject with assignedMentorSubjects (exact match only)
  useEffect(() => {
    if (assignedMentorSubjects.length > 0) {
      const target = studentTrackerSubject.toLowerCase().trim();
      if (!target || !assignedMentorSubjects.some((s) => s.toLowerCase().trim() === target)) {
        setStudentTrackerSubject(assignedMentorSubjects[0]);
      }
    } else if (studentSubjects.length > 0 && !studentTrackerSubject) {
      const skillSub = studentSubjects.find((s) => isSkillSubject(s));
      if (skillSub) {
        setStudentTrackerSubject(skillSub.name);
      }
    }
  }, [assignedMentorSubjects, studentSubjects, studentTrackerSubject]);



  // Campus working_days is authoritative: only 6-day campuses display Saturday.
  const effectiveWeekDates = useMemo(() => {
    if (weekDates.length >= 6) return weekDates;
    if (weekDates.length === 0) return weekDates;

    const mon = new Date(weekDates[0].dateStr);
    const sat = new Date(mon);
    sat.setDate(mon.getDate() + 5);
    const satDateStr = sat.toISOString().split("T")[0];

    const activeCollege = colleges.find(c => c.id === currentStudent?.college_id);
    const is6DaysCollege = Number(activeCollege?.working_days) === 6;

    if (is6DaysCollege) {
      return [
        ...weekDates,
        {
          day: "Saturday",
          dateStr: satDateStr,
          formatted: sat.toLocaleDateString("en-US", { month: "short", day: "numeric" })
        }
      ];
    }

    return weekDates;
  }, [weekDates, colleges, currentStudent]);

  // Helper to resolve the active day for a calendar date, accounting for CAM Day Order overrides
  const getMappedDayForDate = (dateStr: string, defaultDay: string) => {
    const dailyConfig = findDailyConfigByDate(dateStr);

    // If it's a holiday, return a special holiday flag
    if (isDayTypeHoliday(dailyConfig)) {
      return "holiday";
    }

    if (hasDayOrder(dailyConfig)) {
      return mapDayOrderToDayName(dailyConfig.day_order, defaultDay);
    }

    return defaultDay;
  };

  // Helper to find slot attendance for a specific day/date and time slot
  const getAttendanceForCell = (day: string, dateStr: string, time: string) => {
    const dailyConfig = findDailyConfigByDate(dateStr);
    const targetDateStr = normalizeAttendanceDate(dateStr);
    const attendanceDateOf = (a: any) => normalizeAttendanceDate(a?.dateStr ?? a?.datestr);

    // 1. Holiday handling
    if (isDayTypeHoliday(dailyConfig)) {
      return {
        type: "holiday" as const,
        config: dailyConfig,
        attendance: null,
        slot: null,
        handover: null
      };
    }

    const queryDay = getMappedDayForDate(dateStr, day);
    const queryDayNorm = String(queryDay || "").trim().toLowerCase();

    // Look for date-level attendance (e.g. exam / event / general day attendance)
    const dayAttendance = pickDayAttendanceRecord(myAttendance.filter((a) => attendanceDateOf(a) === targetDateStr));

    const normalizeTimeStr = (t?: string) => {
      if (!t) return "";
      return t.toLowerCase()
        .replace(/\./g, ":")
        .replace(/\s+/g, "")
        .replace(/^0/, "");
    };

    const normCellTime = normalizeTimeStr(time);

    // Find the slot for this class group at this time using flexible time matching
    const slot = myClassSlots.find((s) => {
      if (String(s.day || "").trim().toLowerCase() !== queryDayNorm) return false;
      if (s.time === time) return true;

      const normSlotTime = normalizeTimeStr(s.time);
      if (normSlotTime === normCellTime) return true;

      // Compare start times e.g. "9:00 AM" vs "09:00 AM - 10:00 AM"
      const cellStart = formatTimeLabel(time).toLowerCase().replace(/[^a-z0-9]/g, "");
      const slotStart = formatTimeLabel(s.time).toLowerCase().replace(/[^a-z0-9]/g, "");
      if (cellStart && slotStart && cellStart === slotStart) return true;

      return false;
    });

    // Check if there is an active exam for this student on this date whose start & end time window overlaps this specific period slot
    const examsOnDate = (studentExamsList || []).filter((ex: any) => normalizeAttendanceDate(ex.exam_date) === targetDateStr);
    const overlappingExam = examsOnDate.find((ex: any) =>
      isSlotOverlappingExamWindow(time, ex.start_time, ex.end_time)
    );

    if (overlappingExam) {
      return {
        type: "exam" as const,
        config: dailyConfig || null,
        exam: overlappingExam,
        attendance: dayAttendance || (slot ? myAttendance.find((a) => a.slotId === slot.id && attendanceDateOf(a) === targetDateStr) : null) || null,
        slot: slot || null,
        handover: null
      };
    }

    if (!slot) {
      if (isDayTypeEvent(dailyConfig)) {
        return {
          type: "event" as const,
          config: dailyConfig,
          exam: null,
          attendance: dayAttendance || null,
          slot: null,
          handover: null
        };
      }
      return null;
    }

    // Check if there is an approved handover (substitution) for this slot on this date
    const handover = (approvedHandovers || []).find((h) => h.slotId === slot.id && normalizeAttendanceDate(h.dateStr) === targetDateStr);

    // Find if student has an attendance marked for this slot on this date or day-level attendance
    const att = myAttendance.find((a) => a.slotId === slot.id && attendanceDateOf(a) === targetDateStr) ||
      (isDayTypeEvent(dailyConfig) ? dayAttendance : null);

    return {
      type: "slot" as const,
      slot,
      handover,
      exam: null,
      attendance: att || null,
      config: dailyConfig || null
    };
  };

  // Generate timetable rows with break/lunch intervals dynamically
  const rows: (
    | { type: "slot"; time: string; index?: number }
    | { type: "break" | "lunch"; label: string; timeRange: string }
  )[] = [];

  const collegeObj = colleges.find(c => c.id === currentStudent.college_id);
  const details = getStudentClassDetails(currentStudent.classGroup);

  const getCleanSemesterKey = (sem?: string) => {
    if (!sem) return "";
    const clean = sem.toLowerCase().trim();
    if (clean.includes("sem i") || clean.includes("sem 1") || clean.includes("semester 1") || clean.includes("semester i")) return "Semester 1";
    if (clean.includes("sem ii") || clean.includes("sem 2") || clean.includes("semester 2") || clean.includes("semester ii")) return "Semester 2";
    if (clean.includes("sem iii") || clean.includes("sem 3") || clean.includes("semester 3") || clean.includes("semester iii")) return "Semester 3";
    if (clean.includes("sem iv") || clean.includes("sem 4") || clean.includes("semester 4") || clean.includes("semester iv")) return "Semester 4";
    if (clean.includes("sem v") || clean.includes("sem 5") || clean.includes("semester 5") || clean.includes("semester v")) return "Semester 5";
    if (clean.includes("sem vi") || clean.includes("sem 6") || clean.includes("semester 6") || clean.includes("semester vi")) return "Semester 6";
    if (clean.includes("sem vii") || clean.includes("sem 7") || clean.includes("semester 7") || clean.includes("semester vii")) return "Semester 7";
    if (clean.includes("sem viii") || clean.includes("sem 8") || clean.includes("semester 8") || clean.includes("semester viii")) return "Semester 8";
    return sem;
  };

  let activeParams: any = null;
  if (collegeObj && collegeObj.shift_configs) {
    try {
      const parsed = JSON.parse(collegeObj.shift_configs);
      const semKey = getCleanSemesterKey(details.sem);
      if (semKey && parsed.semester_configs?.[semKey]?.custom_shift_params?.[currentShift]) {
        activeParams = parsed.semester_configs[semKey].custom_shift_params[currentShift];
      } else if (semKey && parsed.semesters?.[semKey]?.[currentShift]) {
        activeParams = parsed.semesters[semKey][currentShift]?.custom_shift_params || null;
      }
      if (!activeParams && parsed.custom_shift_params?.[currentShift]) {
        activeParams = parsed.custom_shift_params[currentShift];
      }
    } catch (_) { }
  }

  let scheduleItems: any[] = [];
  if (activeParams) {
    const res = calculateShiftSchedule(activeParams);
    if (res && !res.error && res.items.length > 0) {
      scheduleItems = res.items;
    }
  }

  if (scheduleItems.length > 0) {
    scheduleItems.forEach((item) => {
      if (item.type === "period") {
        rows.push({
          type: "slot",
          time: `${item.startTimeStr} - ${item.endTimeStr}`,
          index: item.index
        });
      } else {
        rows.push({
          type: "break",
          label: item.name,
          timeRange: `${item.startTimeStr} - ${item.endTimeStr}`
        });
      }
    });
  } else {
    // Dynamic chronological fallback matching actual time gaps
    const fallbackSlots = timeSlots || [];
    fallbackSlots.forEach((time, index) => {
      rows.push({ type: "slot", time });

      if (index < fallbackSlots.length - 1) {
        const partsCur = time.split(/\s*-\s*/);
        const partsNext = fallbackSlots[index + 1].split(/\s*-\s*/);

        if (partsCur.length >= 2 && partsNext.length >= 1) {
          const parseTimeMinutes = (tStr: string) => {
            if (!tStr) return { mins: 0, formatted: "" };
            const cleaned = tStr.trim();
            const match = cleaned.match(/(\d+)(?::|\.)(\d+)\s*(AM|PM)?/i);
            if (!match) return { mins: 0, formatted: cleaned };
            let h = parseInt(match[1], 10);
            const m = parseInt(match[2], 10);
            const isPM = (match[3] || "").toUpperCase() === "PM" || (cleaned.toLowerCase().includes("pm") && !cleaned.toLowerCase().includes("am"));
            const period = isPM ? "PM" : "AM";
            let h24 = h;
            if (isPM && h24 !== 12) h24 += 12;
            if (!isPM && h24 === 12) h24 = 0;
            const mins = h24 * 60 + m;
            const formatted = `${h}:${m.toString().padStart(2, "0")} ${period}`;
            return { mins, formatted };
          };

          const endCur = parseTimeMinutes(partsCur[1]);
          const startNext = parseTimeMinutes(partsNext[0]);
          const diffMins = startNext.mins - endCur.mins;

          if (diffMins > 5) {
            const isLunch = diffMins >= 35 || (endCur.mins >= 700 && endCur.mins <= 800);
            rows.push({
              type: isLunch ? "lunch" : "break",
              label: isLunch ? "Lunch Break" : "Break",
              timeRange: `${endCur.formatted} - ${startNext.formatted}`
            });
          }
        }
      }
    });
  }

  // Dynamically map library resources from active DB subjectsList
  const libraryBooks: BookItem[] = useMemo(() => {
    const list = studentSubjects.length > 0 ? studentSubjects : (subjectsList || []);
    return list.map((subj, idx) => ({
      id: `BK-${subj.id || (idx + 1)}`,
      title: `${subj.name} — Curriculum Textbook & Reference Guide`,
      author: "Dept. Curriculum Faculty & Board of Studies",
      subject: subj.name,
      shelf: `Rack ${String.fromCharCode(65 + (idx % 8))}-${(idx % 4) + 1}`,
      status: "Available" as const
    }));
  }, [studentSubjects, subjectsList]);

  // ─── Today's Schedule & Up-Next Class Summary ───
  const todayScheduleInfo = useMemo(() => {
    const todayStr = getLocalDateStr();
    const todayDate = new Date();
    const dayName = todayDate.toLocaleDateString("en-US", { weekday: "long" });
    const dayConfig = findDailyConfigByDate(todayStr);

    if (isDayTypeHoliday(dayConfig)) {
      return {
        isHoliday: true,
        holidayName: dayConfig.notes || "Campus Holiday",
        slots: [],
        activeSlot: null,
        isCurrent: false,
        totalSlotsToday: 0,
        dayOrder: null,
        dayFormatted: todayDate.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
      };
    }

    const slotCols = rows.filter((r): r is { type: "slot"; time: string; index?: number } => r.type === "slot");
    let pNum = 0;
    const todaySlotsWithData = slotCols.map((col) => {
      pNum++;
      const cell = getAttendanceForCell(dayName, todayStr, col.time);
      if (!cell || !cell.slot) return null;
      const mentorName = cell.handover?.coverStaffName || (mentors.find((m) => m.id === cell.slot!.mentorId)?.name) || "Faculty";
      return {
        periodNumber: pNum,
        time: col.time,
        cell,
        course: cell.handover?.course || cell.slot.course,
        mentor: mentorName,
        location: cell.slot.location,
        attendanceStatus: cell.attendance?.status || null
      };
    }).filter((s): s is NonNullable<typeof s> => !!s && !!s.course);

    const now = new Date();
    const currentMins = now.getHours() * 60 + now.getMinutes();

    let currentSlot: typeof todaySlotsWithData[0] | null = null;
    let nextSlot: typeof todaySlotsWithData[0] | null = null;

    for (const s of todaySlotsWithData) {
      const parts = s.time.split(/\s*-\s*/);
      if (parts.length >= 2) {
        const startMins = parseTimeToMinutes(parts[0].trim());
        const endMins = parseTimeToMinutes(parts[1].trim());
        if (startMins && endMins) {
          if (currentMins >= startMins && currentMins <= endMins) {
            currentSlot = s;
            break;
          } else if (currentMins < startMins && !nextSlot) {
            nextSlot = s;
          }
        }
      }
    }

    const activeOrNext = currentSlot || nextSlot || (todaySlotsWithData.length > 0 ? todaySlotsWithData[0] : null);
    const isCurrent = !!currentSlot;

    return {
      isHoliday: false,
      holidayName: null,
      dayOrder: hasDayOrder(dayConfig) ? dayConfig.day_order : null,
      dayFormatted: todayDate.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
      slots: todaySlotsWithData,
      activeSlot: activeOrNext,
      isCurrent,
      totalSlotsToday: todaySlotsWithData.length
    };
  }, [dailyConfigsList, rows, getAttendanceForCell, mentors]);


  // Filter OPAC Books based on query
  const filteredBooks = libraryBooks.filter((book) => {
    const q = librarySearch.toLowerCase();
    return (
      String(book.title || "").toLowerCase().includes(q) ||
      String(book.author || "").toLowerCase().includes(q) ||
      String(book.subject || "").toLowerCase().includes(q) ||
      String(book.id || "").toLowerCase().includes(q)
    );
  });

  // Real fee state from /api/fees
  const feeQuery = useQuery({
    queryKey: qk.studentFees(currentStudent?.id || "none"),
    enabled: !!currentStudent?.id,
    queryFn: async () => apiFetch(`/api/fees?role=student&studentId=${encodeURIComponent(currentStudent!.id)}`),
  });
  const feeData = feeQuery.data || null;
  const feeLoading = feeQuery.isFetching;
  const pendingFeeCount = (Number(feeData?.stats?.unpaidCount) || 0) + (Number(feeData?.stats?.partialCount) || 0);
  const feeOutstandingAmount = (() => {
    const stats = feeData?.stats;
    if (!stats) return 0;
    const raw = stats.totalOutstanding ?? stats.totalUnpaidAmount ?? stats.pendingAmount ?? 0;
    const amount = Number(raw);
    return Number.isFinite(amount) ? Math.max(0, amount) : 0;
  })();
  const [feePayModal, setFeePayModal] = useState<any | null>(null);
  const [feePayAmount, setFeePayAmount] = useState("");
  const [feePayMethod, setFeePayMethod] = useState("online");
  const [feePaySubmitting, setFeePaySubmitting] = useState(false);
  const [feePaySuccess, setFeePaySuccess] = useState<string | null>(null);
  const feePaymentIntentRef = useRef<{ signature: string; key: string } | null>(null);

  // Subject Materials (Unit-Wise Study Hub) Real State
  const [selectedMaterialSubject, setSelectedMaterialSubject] = useState<string>("");
  const [selectedMaterialUnit, setSelectedMaterialUnit] = useState<number | "all">("all");
  const [materialTypeFilter, setMaterialTypeFilter] = useState<string>("all");
  const [materialSearchQuery, setMaterialSearchQuery] = useState("");
  const [previewMaterial, setPreviewMaterial] = useState<any | null>(null);

  // Study Materials & Mock Interviews Pagination
  const [materialsPage, setMaterialsPage] = useState<number>(1);
  const [materialsPageSize, setMaterialsPageSize] = useState<number>(12);
  const [interviewsPage, setInterviewsPage] = useState<number>(1);
  const [interviewsPageSize, setInterviewsPageSize] = useState<number>(6);

  useEffect(() => {
    setMaterialsPage(1);
  }, [selectedMaterialSubject, selectedMaterialUnit, materialTypeFilter, materialSearchQuery]);

  const materialsQuery = useQuery<any[]>({
    queryKey: qk.studentMaterials(currentStudent?.college_id || "all", selectedMaterialSubject || "none"),
    enabled: activeTab === "materials" && !!selectedMaterialSubject,
    queryFn: async () => {
      const params = new URLSearchParams({ subject: selectedMaterialSubject });
      if (currentStudent?.college_id) params.set("collegeId", currentStudent.college_id);
      const data = await apiFetch(`/api/materials?${params.toString()}`);
      return data?.success ? (data.materials || []) : [];
    },
    placeholderData: (prev) => prev,
  });
  const materialsList = materialsQuery.data || [];
  const materialsLoading = materialsQuery.isFetching;

  useEffect(() => {
    if (studentSubjects.length > 0 && !selectedMaterialSubject) {
      setSelectedMaterialSubject(studentSubjects[0].name);
    }
  }, [studentSubjects, selectedMaterialSubject]);

  const handleFeePayment = async () => {
    if (!feePayModal || !feePayAmount || !currentStudent) return;
    const amt = Number(feePayAmount);
    const outstanding = Number(feePayModal.amount) - Number(feePayModal.paid_amount);
    if (!Number.isFinite(amt) || amt < 1 || amt > outstanding) {
      toast(`Enter an amount between ₹1 and ₹${Math.max(0, outstanding)}.`, "error");
      return;
    }
    const signature = `${feePayModal.id}:${amt}:${feePayMethod}`;
    if (feePaymentIntentRef.current?.signature !== signature) {
      feePaymentIntentRef.current = {
        signature,
        key: globalThis.crypto?.randomUUID?.() || `fee_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      };
    }
    setFeePaySubmitting(true);
    try {
      const res = await fetch("/api/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feeId: feePayModal.id,
          studentId: currentStudent.id,
          amount: amt,
          paymentMethod: feePayMethod,
          idempotencyKey: feePaymentIntentRef.current.key,
        }),
      });
      const json = await res.json();
      if (json.success) {
        feePaymentIntentRef.current = null;
        setFeePaySuccess(json.receiptNo || "Recorded");
        await feeQuery.refetch();
      } else {
        toast(json.message || "Payment could not be recorded.", "error");
      }
    } catch (err: any) {
      toast(err?.message || "Payment could not be recorded.", "error");
    } finally { setFeePaySubmitting(false); }
  };

  // Student Interview Hub reads the same cached query as the calendar widgets.
  const loadingStudentInterviews = studentInterviewsQuery.isFetching;
  const recentPendingSkillTasks = weeklyTasks.filter(task => {
    if (!matchesStudentTaskCohort(task.class_group)) return false;
    if (!task.date_from && !task.date_to && !task.created_at && !task.updated_at) return false;
    const win = resolveSkillTaskWindow(task);
    const nowMs = getServerTimestamp();
    if (nowMs > win.deadlineEpoch) return false;
    const taskWeek = Number(task.week_number);
    const taskSubject = String(task.subject || "").toLowerCase().trim();
    const entry = studentTracker.find(e =>
      e.student_id === currentStudent?.id &&
      Number(e.week_number) === taskWeek &&
      String(e.subject || "").toLowerCase().trim() === taskSubject
    );
    if (entry?.submission_url && String(entry.submission_url).trim()) return false;
    return !isSkillEntryGraded(entry);
  });

  return (
    <div className="flex-1 flex flex-col md:flex-row bg-warm-canvas text-slate-800 min-h-full">
      {/* Dynamic sidebar for student portal modules */}
      {(() => {
        const pendingTrackerCount = recentPendingSkillTasks.length;

        const getNotificationCount = (tabId: string) => {
          if (tabId === "tracker") return pendingTrackerCount;
          if (tabId === "fees") return pendingFeeCount;
          return 0;
        };

        return (
          <aside className={`hidden md:flex shrink-0 flex-col justify-between sticky top-[5.5rem] z-30 floating-sidebar transition-all duration-300 ${isCollapsed ? "w-20 p-3" : "w-64 p-6"}`}>
            <div className="flex flex-col flex-1 min-h-0 overflow-y-auto pr-0.5">
              <QuickJumpTrigger collapsed={isCollapsed} onOpen={openJump} />
              {/* Sidebar Link items */}
              <nav className="sidebar-role-student space-y-1 pt-2">
                {STUDENT_NAV_ITEMS.map((tab) => (
                  <SidebarNavItem
                    key={tab.id}
                    id={tab.id}
                    label={tab.label}
                    icon={tab.icon}
                    active={activeTab === tab.id || (tab.id === "materials" && activeTab === "library")}
                    collapsed={isCollapsed}
                    href={`/student/${tab.id}`}
                    count={getNotificationCount(tab.id)}
                    onSelect={(id) => {
                      if (id === "tracker") {
                        setStudentTrackerCategory("skill");
                      }
                      setActiveTab(id as typeof activeTab);
                    }}
                  />
                ))}
              </nav>
            </div>

            {/* User profile card & collapse button at bottom */}
            <div className="border-t border-slate-100/85 pt-4 space-y-3 shrink-0">
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setIsCollapsed((prev) => {
                    const next = !prev;
                    localStorage.setItem("fp_sidebar_collapsed", String(next));
                    return next;
                  })}
                  className="h-8.5 w-8.5 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-50 shadow-xs transition-all cursor-pointer"
                  title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
                >
                  {isCollapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </aside>
        );
      })()}

      {/* Mobile Bottom Navigation — visible only on small screens */}
      <nav className="sidebar-role-student flex md:hidden fixed bottom-0 inset-x-0 z-50 mobile-bottom-nav safe-area-bottom" aria-label="Student sections">
        <div className="flex w-full justify-around items-center py-2 px-0.5">
          {[
            { id: "dashboard", label: "Home", icon: Activity },
            { id: "schedule", label: "Schedule", icon: Calendar },
            { id: "tracker", label: "Skills", icon: GraduationCap },
            { id: "on_duty", label: "On Duty", icon: CalendarDays },
            { id: "materials", label: "Materials", icon: Book },
            { id: "more_menu", label: "More", icon: Menu },
          ].map(t => {
            const Icon = t.icon;
            const isActive = activeTab === t.id || (t.id === "materials" && activeTab === "library") || (t.id === "more_menu" && ["exams", "fees", "profile"].includes(activeTab));
            const pendingCount = t.id === "tracker"
              ? recentPendingSkillTasks.length
              : t.id === "fees" ? pendingFeeCount : 0;
            return (
              <a
                key={t.id}
                href={`/student/${t.id}`}
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.button === 1) return;
                  e.preventDefault();
                  if (t.id === "tracker") {
                    setStudentTrackerCategory("skill");
                  }
                  setActiveTab(t.id as typeof activeTab);
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[3.5rem] flex-1 rounded-xl transition-all cursor-pointer ${isActive ? "text-slate-950" : "text-slate-400"
                  }`}
              >
                <div className="relative">
                  <Icon className={`h-4.5 w-4.5 transition-transform ${isActive ? "scale-110 text-amber-500" : ""}`} />
                  {pendingCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 h-3 w-3 bg-rose-500 text-white text-[7px] font-bold rounded-full flex items-center justify-center">
                      {pendingCount}
                    </span>
                  )}
                </div>
                <span className={`text-[8px] font-semibold tracking-wide leading-none ${isActive ? "text-slate-950" : "text-slate-400"}`}>
                  {t.label}
                </span>
                {isActive && <span className="absolute top-0 inset-x-1 h-0.5 bg-amber-500 rounded-full" />}
              </a>
            );
          })}
        </div>
      </nav>

      <main className="flex-1 min-w-0 floating-main-panel p-4 md:p-6 lg:p-8 space-y-6 pb-20 md:pb-12 scroll-touch">
        {/* Portal Header Summary — shared across every student page */}
        <StudentPortalHeader
          title={
            activeTab === "dashboard" ? "Dashboard"
            : activeTab === "schedule" ? "Class Timetable"
            : activeTab === "interviews" ? "Mock Interviews"
            : activeTab === "tracker" ? "Skill Development"
            : activeTab === "exams" ? "Exams & Marks"
            : (activeTab === "materials" || activeTab === "library") ? "Study Materials"
            : activeTab === "fees" ? "Fee Details"
            : activeTab === "profile" ? "My Profile"
            : activeTab === "on_duty" ? "On Duty"
            : activeTab === "more_menu" ? "More Options"
            : "Student Portal"
          }
          classGroup={currentStudent.classGroup}
          semester={currentStudent.semester}
          inchargeName={studentBatchIncharge?.name}
        >
          {/* HackerRank Direct Department Contest Link */}
          {contestData?.hackerrank?.contestUrl && (
            <a
              href={contestData.hackerrank.contestUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center h-8 w-8 rounded-xl bg-slate-900 hover:bg-slate-800 transition-all hover:scale-105 shadow-2xs group cursor-pointer"
              title={contestData.hackerrank.contestName ? `HackerRank: ${contestData.hackerrank.contestName}` : "HackerRank Contest"}
            >
              <HackerRankLogo className="h-5 w-5 drop-shadow-sm group-hover:scale-105 transition-transform" />
            </a>
          )}

          {/* LeetCode Direct Contest Link */}
          {contestData?.leetcode?.contestUrl && (
            <a
              href={contestData.leetcode.contestUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center h-8 w-8 rounded-xl bg-slate-900 hover:bg-slate-800 transition-all hover:scale-105 shadow-2xs group cursor-pointer"
              title="LeetCode Contest"
            >
              <LeetCodeLogo className="h-5 w-5 drop-shadow-sm group-hover:scale-105 transition-transform" />
            </a>
          )}
        </StudentPortalHeader>

        {/* Tab More Menu: Grid of remaining tabs */}
        {activeTab === "more_menu" && (
          <div className="space-y-6 animate-fadeIn pb-10">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

              <a
                href="/student/interviews"
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.button === 1) return;
                  e.preventDefault();
                  setActiveTab("interviews");
                }}
                className="p-5 bg-white border border-slate-100 rounded-2xl text-left hover:border-amber-400 hover:ring-2 hover:ring-amber-500/20 transition-all flex items-center gap-4 shadow-card cursor-pointer group"
              >
                <div className="h-10 w-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-700 shrink-0 group-hover:scale-105 transition-transform">
                  <Award className="h-5 w-5" />
                </div>
                <div>
                  <span className="block text-xs font-bold text-slate-800">My Interviews</span>
                  <span className="text-[10px] text-slate-500 font-medium">Join Google Meet, view slots & rubric scores</span>
                </div>
              </a>

              <a
                href="/student/exams"
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.button === 1) return;
                  e.preventDefault();
                  setActiveTab("exams");
                }}
                className="p-5 bg-white border border-slate-100 rounded-2xl text-left hover:border-amber-400 hover:ring-2 hover:ring-amber-500/20 transition-all flex items-center gap-4 shadow-card cursor-pointer group"
              >
                <div className="h-10 w-10 rounded-xl bg-rose-50 flex items-center justify-center text-rose-500 shrink-0 group-hover:scale-105 transition-transform">
                  <BookOpen className="h-5 w-5" />
                </div>
                <div>
                  <span className="block text-xs font-bold text-slate-800">Examinations & Test Marks</span>
                  <span className="text-[10px] text-slate-500 font-medium">View test marks, scorecards & timetables</span>
                </div>
              </a>

              <a
                href="/student/materials"
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.button === 1) return;
                  e.preventDefault();
                  setActiveTab("materials");
                }}
                className="p-5 bg-white border border-slate-100 rounded-2xl text-left hover:border-amber-400 hover:ring-2 hover:ring-amber-500/20 transition-all flex items-center gap-4 shadow-card cursor-pointer group"
              >
                <div className="h-10 w-10 rounded-xl bg-rose-50 flex items-center justify-center text-rose-500 shrink-0 group-hover:scale-105 transition-transform">
                  <Book className="h-5 w-5" />
                </div>
                <div>
                  <span className="block text-xs font-bold text-slate-800">Subject Materials</span>
                  <span className="text-[10px] text-slate-500 font-medium">Unit-wise notes, slides & question banks</span>
                </div>
              </a>

              <a
                href="/student/fees"
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.button === 1) return;
                  e.preventDefault();
                  setActiveTab("fees");
                }}
                className="p-5 bg-white border border-slate-100 rounded-2xl text-left hover:border-amber-400 hover:ring-2 hover:ring-amber-500/20 transition-all flex items-center gap-4 shadow-card cursor-pointer group"
              >
                <div className="h-10 w-10 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0 group-hover:scale-105 transition-transform">
                  <CreditCard className="h-5 w-5" />
                </div>
                <div>
                  <span className="block text-xs font-bold text-slate-800">Fees</span>
                  <span className="text-[10px] text-slate-500 font-medium">
                    {pendingFeeCount > 0
                      ? `${pendingFeeCount} fee record${pendingFeeCount === 1 ? "" : "s"} pending`
                      : "Semester fees, receipts & payment links"}
                  </span>
                </div>
              </a>

              <a
                href="/student/profile"
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.button === 1) return;
                  e.preventDefault();
                  setActiveTab("profile");
                }}
                className="p-5 bg-white border border-slate-100 rounded-2xl text-left hover:border-amber-400 hover:ring-2 hover:ring-amber-500/20 transition-all flex items-center gap-4 shadow-card cursor-pointer group sm:col-span-2"
              >
                <div className="h-10 w-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 shrink-0 group-hover:scale-105 transition-transform">
                  <User className="h-5 w-5" />
                </div>
                <div>
                  <span className="block text-xs font-bold text-slate-800">My Profile</span>
                  <span className="text-[10px] text-slate-500 font-medium">Personal info and settings</span>
                </div>
              </a>
            </div>
          </div>
        )}

        {activeTab === "on_duty" && <StudentODPanel role="student" />}

        {/* Tab 1: Dashboard Attendance & Bunk Predictor */}
        {activeTab === "dashboard" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-fadeIn">
            {/* Left Columns (Col Span 2) */}
            <div className="lg:col-span-2 space-y-6">

              {/* Up-Next / Today's Schedule Glance Hero Card */}
              <div className="bg-white rounded-2xl border border-slate-100 shadow-card p-5 relative overflow-hidden transition-all hover:shadow-card-lg">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-amber-50 text-amber-500 shrink-0">
                      <Clock className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-widest block">
                          Today's Schedule • {todayScheduleInfo.dayFormatted}
                        </span>
                        {todayScheduleInfo.dayOrder && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[9.5px] font-black uppercase">
                            {todayScheduleInfo.dayOrder}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-black text-slate-900 leading-snug">
                        {todayScheduleInfo.isHoliday
                          ? todayScheduleInfo.holidayName || "Campus Holiday"
                          : todayScheduleInfo.activeSlot
                            ? todayScheduleInfo.activeSlot.course
                            : todayScheduleInfo.totalSlotsToday > 0
                              ? "Classes Completed for Today"
                              : "No Scheduled Classes Today"}
                      </h3>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {todayScheduleInfo.activeSlot && !todayScheduleInfo.isHoliday && (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border ${todayScheduleInfo.isCurrent
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-amber-50 text-amber-700 border-amber-200"
                          }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${todayScheduleInfo.isCurrent
                            ? "bg-emerald-500 animate-pulse"
                            : "bg-amber-500"
                            }`}
                        />
                        {todayScheduleInfo.isCurrent ? "In Progress" : "Up Next"}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab("schedule")}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <span>Timetable</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {todayScheduleInfo.activeSlot && !todayScheduleInfo.isHoliday ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 pt-1 text-xs">
                    <div className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Period</span>
                      <span className="font-extrabold text-slate-800">
                        Period {todayScheduleInfo.activeSlot.periodNumber}
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Timing</span>
                      <span className="font-bold text-slate-700">
                        {formatTimeLabel(todayScheduleInfo.activeSlot.time)}
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Faculty Mentor</span>
                      <span className="font-bold text-slate-700 truncate block">
                        {todayScheduleInfo.activeSlot.mentor || "Assigned Faculty"}
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Location / Status</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-700 truncate">
                          {todayScheduleInfo.activeSlot.location || "Classroom"}
                        </span>
                        {todayScheduleInfo.activeSlot.attendanceStatus && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase shrink-0 ${todayScheduleInfo.activeSlot.attendanceStatus === "present"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                              }`}
                          >
                            {todayScheduleInfo.activeSlot.attendanceStatus}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 text-xs text-slate-500 font-medium">
                    {todayScheduleInfo.isHoliday
                      ? "Enjoy your holiday! Check the weekly timetable for upcoming class schedules."
                      : todayScheduleInfo.totalSlotsToday > 0
                        ? `All ${todayScheduleInfo.totalSlotsToday} periods for today have concluded. Great job!`
                        : "No lecture periods are scheduled for your cohort today. Use this time for study materials or mock interviews."}
                  </div>
                )}
              </div>

              {/* Real-Time Overview Cards Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                {/* 3. Academic Mock Interviews Summary Tile */}
                {(() => {
                  const relevantInterviews = (studentInterviewsList || []).filter((inv: any) =>
                    isInterviewRelevantToStudent(inv, currentStudent, coursesList, subjectsList)
                  );
                  const upcomingInterview = relevantInterviews.find((inv: any) => inv.status !== "evaluated") || relevantInterviews[0];
                  const evaluatedCount = relevantInterviews.filter((inv: any) =>
                    inv.status === "evaluated" ||
                    (Array.isArray(inv.evaluations) && inv.evaluations.some((e: any) => matchesInterviewStudent(e, currentStudent, false)))
                  ).length;

                  return (
                    <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-card relative flex flex-col justify-between group hover:shadow-card-lg transition-all">
                      <div className="flex items-start justify-between">
                        <div className="space-y-1">
                          <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-widest block">Mock Interviews</span>
                          <span className="text-lg font-black text-slate-900">
                            {upcomingInterview ? upcomingInterview.subject || "Interview Round" : "No Pending Rounds"}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab("interviews")}
                          className="p-2 bg-sunken border border-slate-200 inset-shadow-well text-slate-700 rounded-full shrink-0 shadow-2xs hover:bg-white cursor-pointer"
                          title="Open Interviews"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5 text-slate-600" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between mt-3 pt-2 border-t border-slate-100">
                        <span className="text-[10.5px] font-bold text-slate-500">
                          {upcomingInterview?.target_date ? `Date: ${upcomingInterview.target_date}` : `${evaluatedCount} Evaluated`}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-slate-100 text-slate-900 border border-slate-200">
                          {upcomingInterview ? upcomingInterview.status || "Scheduled" : "Active"}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* 4. Fees & Dues Standing Tile */}
                {(() => {
                  const unpaidAmt = feeOutstandingAmount;
                  const isClear = unpaidAmt <= 0;

                  return (
                    <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-card relative flex flex-col justify-between group hover:shadow-card-lg transition-all">
                      <div className="flex items-start justify-between">
                        <div className="space-y-1">
                          <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-widest block">Semester Fees</span>
                          <span className="text-xl font-black text-slate-900">
                            {isClear ? "All Dues Cleared" : `₹${unpaidAmt.toLocaleString("en-IN")}`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab("fees")}
                          className="p-2 bg-sunken border border-slate-200 inset-shadow-well text-slate-700 rounded-full shrink-0 shadow-2xs hover:bg-white cursor-pointer"
                          title="Open Fees"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5 text-slate-600" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between mt-3 pt-2 border-t border-slate-100">
                        <span className="text-[10.5px] font-bold text-slate-500">
                          {isClear ? "Receipts available" : "Pending installment"}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${isClear ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"
                          }`}>
                          {isClear ? "Clear" : "Unpaid"}
                        </span>
                      </div>
                    </div>
                  );
                })()}

              </div>

              {/* Monthly class feedback (feeds admin Reports & Insight → Student NPS) */}
              <StudentMonthlyNpsCard studentId={currentStudent?.id || ""} />

              {/* Curriculum Tasks & Weekly Submissions */}
              <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-card space-y-5">
                <div className="flex items-center justify-between border-b border-slate-100/80 pb-4">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900 tracking-tight">Curriculum Tasks & Submissions</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setStudentTrackerCategory("skill");
                      setActiveTab("tracker");
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-extrabold cursor-pointer shadow-xs transition-all hover:scale-105"
                  >
                    <span>Open Tracker</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Tasks List from DB / Context */}
                <div className="space-y-3.5">
                  {dashboardCohortTasks.length > 0 ? (
                    dashboardCohortTasks.map((task) => {
                      const studentSub = (studentTracker || []).find(
                        (st) =>
                          st.student_id === currentStudent.id &&
                          Number(st.week_number) === Number(task.week_number) &&
                          String(st.subject || "").toLowerCase().trim() === String(task.subject || "").toLowerCase().trim()
                      );
                      const isGraded = isSkillEntryGraded(studentSub);
                      const isSubmitted = !!studentSub?.submission_url && String(studentSub.submission_url).trim().length > 0;
                      const formattedDate = task.created_at ? parseDbDate(task.created_at).toLocaleDateString() : undefined;

                      return (
                        <div
                          key={task.id || `${task.subject}-${task.week_number}`}
                          className="flex items-center justify-between p-4 bg-slate-50/50 border border-slate-100 rounded-xl hover:bg-slate-50 hover:shadow-xs transition-all duration-200"
                        >
                          <div className="flex items-start gap-3.5 min-w-0">
                            <div className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 text-[10px] font-black uppercase ${isGraded
                              ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                              : isSubmitted
                                ? "bg-slate-100 text-slate-900 border border-slate-200"
                                : "bg-amber-100 text-amber-800 border border-amber-200"
                              }`}>
                              W{task.week_number}
                            </div>
                            <div className="min-w-0">
                              <span className="text-xs font-bold text-slate-800 block truncate leading-tight">
                                {task.task_name}
                              </span>
                              <div className="flex items-center gap-2 mt-1">
                                <span className="text-[9.5px] text-slate-400 font-extrabold uppercase tracking-wider">
                                  {task.subject}
                                </span>
                                {formattedDate && (
                                  <span className="text-[9.5px] text-slate-400 font-medium flex items-center gap-0.5">
                                    • Assigned: {formattedDate}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span className={`px-2.5 py-1 rounded-full text-[9px] font-extrabold uppercase tracking-wider select-none ${isGraded
                              ? "bg-emerald-100 text-emerald-800 border border-emerald-200/50"
                              : isSubmitted
                                ? "bg-amber-50 text-amber-800 border border-amber-200/50"
                                : "bg-amber-50 text-amber-700 border border-amber-200/50"
                              }`}>
                              {isGraded
                                ? (hasRecordedNumber(studentSub?.marks) ? `Recorded score: ${studentSub?.marks}` : "Viva recorded")
                                : isSubmitted ? "Submitted" : "Pending"}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                window.dispatchEvent(new CustomEvent("fp_navigate_target", {
                                  detail: { url: `/student/tracker?category=skill&subject=${encodeURIComponent(task.subject)}&week=${task.week_number}` }
                                }));
                                setActiveTab("tracker");
                              }}
                              className="p-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-900 cursor-pointer shadow-2xs transition-colors"
                              title="Go to submission"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5 text-slate-500" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-center py-8 px-4 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                      <FileText className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                      <p className="text-xs font-bold text-slate-700">No active weekly submissions</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">Assigned faculty tasks and lab practicals will appear here.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setStudentTrackerCategory("skill");
                          setActiveTab("tracker");
                        }}
                        className="mt-3 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <span>View Skill Tracker</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

            </div>

            {/* Right Column (Col Span 1) */}
            <div className="lg:col-span-1 space-y-6">

              {/* Class Attendance Calendar Card with Dates & Ticks */}
              <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-card space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900 tracking-tight">Class attendance</h2>
                    <span className="text-[10px] text-slate-400 font-bold block mt-0.5">
                      {attendanceCalendarData.monthName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setAttendanceMonthOffset(prev => prev - 1)}
                      className="p-1.5 rounded-lg bg-sunken hover:bg-white border border-slate-200 inset-shadow-well/80 text-slate-600 cursor-pointer shadow-2xs transition-colors"
                      title="Previous Month"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setAttendanceMonthOffset(0)}
                      className={`px-2 py-1 text-[9px] font-black rounded-lg border transition-all cursor-pointer ${attendanceMonthOffset === 0
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                        }`}
                    >
                      Current
                    </button>
                    <button
                      type="button"
                      onClick={() => setAttendanceMonthOffset(prev => prev + 1)}
                      className="p-1.5 rounded-lg bg-sunken hover:bg-white border border-slate-200 inset-shadow-well/80 text-slate-600 cursor-pointer shadow-2xs transition-colors"
                      title="Next Month"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {/* Calendar 7-Day Header */}
                  <div className="grid grid-cols-7 text-center text-[9px] font-black text-slate-400 uppercase tracking-wider">
                    <span>Mon</span>
                    <span>Tue</span>
                    <span>Wed</span>
                    <span>Thu</span>
                    <span>Fri</span>
                    <span>Sat</span>
                    <span>Sun</span>
                  </div>

                  {/* Calendar Date Grid */}
                  <div className="grid grid-cols-7 gap-1.5">
                    {attendanceCalendarData.days.map((item) => {
                      if (item.type === "pad") {
                        return <div key={item.key} className="h-12 w-full" />;
                      }

                      const dayNum = item.day;
                      const status = item.status;
                      const dateStr = item.dateStr || "";
                      const pCount = item.pCount || 0;
                      const aCount = item.aCount || 0;
                      const odCount = item.odCount || 0;
                      const totalMarked = item.totalMarked || 0;
                      const totalScheduled = item.totalScheduled || 0;
                      const unmarkedCount = item.unmarkedCount || 0;
                      const isSelected = selectedAttendanceDate === dateStr;
                      const openDay = () => setSelectedAttendanceDate(dateStr);
                      const baseBtn = `h-12 rounded-xl relative flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 tabular-nums ${isSelected ? "ring-2 ring-slate-900" : ""}`;

                      const tone =
                        status === "present" ? "bg-emerald-50 border border-emerald-200 text-emerald-900 hover:bg-emerald-100/80"
                          : status === "partial_absent" ? "bg-amber-50 border border-amber-300 text-amber-950 hover:bg-amber-100/80"
                          : status === "absent" ? "bg-rose-50 border border-rose-200 text-rose-900 hover:bg-rose-100/80"
                          : status === "od" ? "bg-teal-50 border border-teal-300 text-teal-900 hover:bg-teal-100/80"
                          : status === "leave_approved" ? "bg-teal-50/70 border border-dashed border-teal-300 text-teal-800 hover:bg-teal-100/70"
                          : status === "leave_pending" ? "bg-yellow-50 border border-dashed border-yellow-400 text-yellow-900 hover:bg-yellow-100/80"
                          : status === "holiday" ? "bg-rose-50/70 border border-dashed border-rose-300 text-rose-700 hover:bg-rose-100/70"
                          : status === "event" ? "bg-violet-50 border border-violet-200 text-violet-800 hover:bg-violet-100/80"
                          : status === "exam" ? "bg-sky-50 border border-sky-200 text-sky-800 hover:bg-sky-100/80"
                          : status === "training" ? "bg-indigo-50 border border-indigo-200 text-indigo-800 hover:bg-indigo-100/80"
                          : status === "unmarked_past" ? "bg-slate-50 border border-dashed border-slate-300 text-slate-600 hover:bg-slate-100"
                          : "border border-slate-100 bg-slate-50/40 text-slate-500 hover:bg-slate-100/70";

                      const subLabel =
                        status === "present" ? (unmarkedCount > 0 ? `${pCount}/${totalScheduled}` : `${pCount}/${totalMarked}`)
                          : status === "partial_absent" ? `${pCount}/${totalScheduled || totalMarked}`
                          : status === "absent" ? `0/${totalScheduled || totalMarked}`
                          : status === "od" ? "OD"
                          : status === "leave_approved" ? "Leave"
                          : status === "leave_pending" ? "Leave?"
                          : status === "holiday" ? "H"
                          : status === "event" ? (item.isInterviewDay ? "Interview" : "Event")
                          : status === "exam" ? "Ex"
                          : status === "training" ? "Training"
                          : status === "unmarked_past" ? "—"
                          : item.isSunday ? "Sun" : "";

                      const dotItems: Array<{ key: string; cls: string; label: string }> = [];
                      if (item.isHolidayDay) dotItems.push({ key: "holiday", cls: "bg-rose-500", label: `Holiday${item.holidayName ? `: ${item.holidayName}` : ""}` });
                      if (item.leaveState === "pending") dotItems.push({ key: "leave", cls: "bg-yellow-400", label: "Leave request pending" });
                      if (item.leaveState === "approved" && status !== "od") dotItems.push({ key: "leave-ok", cls: "bg-teal-500", label: "Approved leave" });
                      if (item.isInterviewDay) dotItems.push({ key: "interview", cls: "bg-fuchsia-500", label: `Interview${item.interviewSubject ? `: ${item.interviewSubject}` : ""}` });
                      if (item.isEventDay && status !== "event") dotItems.push({ key: "event", cls: "bg-violet-500", label: "Campus event" });
                      if (item.isExamDay && status !== "exam") dotItems.push({ key: "exam", cls: "bg-sky-500", label: "Exam day" });
                      if (item.isTrainingDay && status !== "training") dotItems.push({ key: "training", cls: "bg-indigo-500", label: "Training / workshop" });
                      const visibleDots = dotItems.slice(0, 4);

                      const titleParts = [`${dateStr} — ${status === "leave_pending" ? "Leave request pending" : status === "leave_approved" ? "Approved leave" : status === "od" ? `On Duty (${odCount}OD)` : status === "present" ? `Present (${pCount}P${odCount ? ` · ${odCount}OD` : ""})` : status === "partial_absent" ? `Partial absent (${pCount}P · ${aCount}A)` : status === "absent" ? `Full day absent (${aCount}A)` : status === "holiday" ? `Holiday${item.holidayName ? ` (${item.holidayName})` : ""}` : status === "event" ? (item.isInterviewDay ? "Interview day" : "Campus event") : status === "exam" ? "Exam day" : status === "training" ? "Training day" : status === "unmarked_past" ? `Not marked yet (${totalScheduled} scheduled)` : item.isSunday ? "Sunday" : item.isFuture ? "Upcoming" : "No attendance recorded"}`];
                      if (unmarkedCount > 0 && status !== "unmarked_past") titleParts.push(`${unmarkedCount} period${unmarkedCount === 1 ? "" : "s"} not marked`);
                      if (dotItems.length) titleParts.push(dotItems.map((d) => d.label).join(" · "));
                      const title = `${titleParts.join(". ")}. Click for details.`;

                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={openDay}
                          aria-label={title}
                          title={title}
                          className={`${baseBtn} ${tone}`}
                        >
                          <span className={`text-[11px] leading-none ${status === "present" || status === "absent" || status === "partial_absent" ? "font-bold" : "font-semibold"}`}>{dayNum}</span>
                          {subLabel && (
                            <span className="text-[9.5px] font-bold leading-none tracking-tight">
                              {status === "present" && <Check className="mr-0.5 inline h-2.5 w-2.5 stroke-[3]" />}
                              {status === "absent" && <X className="mr-0.5 inline h-2.5 w-2.5 stroke-[3]" />}
                              {subLabel}
                            </span>
                          )}
                          {visibleDots.length > 0 && (
                            <span className="flex items-center justify-center gap-0.5">
                              {visibleDots.map((d) => (
                                <span key={d.key} className={`h-1 w-1 rounded-full ${d.cls}`} />
                              ))}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Calendar Legend & Stats Bar */}
                <div className="space-y-2.5 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 tabular-nums">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
                        Present <strong className="text-slate-900">{attendanceCalendarData.monthPresentDays}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-rose-500 shrink-0" />
                        Absent <strong className="text-slate-900">{attendanceCalendarData.monthAbsentDays}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-teal-500 shrink-0" />
                        OD <strong className="text-slate-900">{attendanceCalendarData.monthOdDays}</strong>
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 text-xs font-bold">
                      {attendanceCalendarData.monthPercentage}%
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-emerald-100 border border-emerald-300 shrink-0" />
                      Present
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-rose-100 border border-rose-300 shrink-0" />
                      Absent
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-amber-100 border border-amber-400 shrink-0" />
                      Partial absent
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-teal-100 border border-teal-400 shrink-0" />
                      On duty
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-teal-50 border border-dashed border-teal-400 shrink-0" />
                      Leave approved
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-yellow-100 border border-yellow-400 shrink-0" />
                      Leave pending
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-rose-50 border border-dashed border-rose-300 shrink-0" />
                      Holiday
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-violet-100 border border-violet-300 shrink-0" />
                      Event
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-sky-100 border border-sky-300 shrink-0" />
                      Exam
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-indigo-100 border border-indigo-300 shrink-0" />
                      Training
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-slate-100 border border-dashed border-slate-400 shrink-0" />
                      Not marked
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-500 shrink-0" />
                      Interview
                    </span>
                    <span className="ml-auto text-slate-500">Click date for details</span>
                  </div>
                </div>

                {/* Day Attendance Detail Dialog */}
                {selectedAttendanceDate && (() => {
                  const detail = attendanceCalendarData.days.find((x) => x.type === "day" && x.dateStr === selectedAttendanceDate);
                  if (!detail) return null;
                  const formattedHeading = parseDbDate(selectedAttendanceDate).toLocaleDateString("en-IN", {
                    weekday: "long",
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  });
                  const periods = detail.periods || [];
                  const pCount = detail.pCount || 0;
                  const aCount = detail.aCount || 0;
                  const odCount = detail.odCount || 0;
                  const lateCount = detail.lateCount || 0;
                  const unmarkedCount = detail.unmarkedCount || 0;
                  const totalMarked = detail.totalMarked || 0;
                  const missedPeriods = periods.filter((p) => p.status === "absent");

                  const verdict =
                    detail.status === "present"
                      ? { label: "Present", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" }
                      : detail.status === "partial_absent"
                        ? { label: `Absent (${aCount} missed)`, cls: "bg-amber-50 text-amber-900 border-amber-300" }
                        : detail.status === "absent"
                          ? { label: "Full Day Absent", cls: "bg-rose-50 text-rose-800 border-rose-200" }
                          : detail.status === "od"
                            ? { label: "On Duty", cls: "bg-amber-50 text-amber-900 border-amber-200" }
                            : detail.status === "holiday"
                              ? { label: "Holiday", cls: "bg-rose-50 text-rose-700 border-rose-200" }
                              : detail.status === "event"
                                ? { label: "Event Day", cls: "bg-amber-50 text-amber-800 border-amber-200" }
                                : detail.status === "exam"
                                  ? { label: "Exam Day", cls: "bg-amber-50 text-amber-900 border-amber-200" }
                                  : detail.status === "unmarked_past"
                                    ? { label: "Not Marked Yet", cls: "bg-slate-100 text-slate-700 border-slate-300" }
                                    : { label: detail.isSunday ? "Sunday Off" : "Upcoming", cls: "bg-slate-100 text-slate-600 border-slate-200" };

                  const reasonText =
                    detail.status === "partial_absent"
                      ? `Marked absent in ${aCount} period${aCount === 1 ? "" : "s"} (${missedPeriods.map((p) => formatTimeLabel(p.time)).join(", ")}). Any single absent period counts the full day as Absent.`
                      : detail.status === "absent"
                        ? `All ${aCount} marked period${aCount === 1 ? "" : "s"} were marked Absent by faculty.`
                        : detail.status === "unmarked_past"
                          ? `Your mentor has not marked attendance for this day yet (${periods.length} period${periods.length === 1 ? "" : "s"} scheduled).`
                          : detail.status === "present"
                            ? unmarkedCount > 0
                              ? `Present in all ${pCount} marked period${pCount === 1 ? "" : "s"}. ${unmarkedCount} period${unmarkedCount === 1 ? " is" : "s are"} not marked by mentor yet.`
                              : `Attended all ${pCount + odCount + lateCount} period${pCount + odCount + lateCount === 1 ? "" : "s"}.`
                            : detail.status === "od"
                              ? `Recorded as On Duty for ${odCount} period${odCount === 1 ? "" : "s"}.`
                              : detail.status === "holiday"
                                ? (detail.dayConfig?.notes || "College holiday — no regular classes.")
                                : detail.status === "event"
                                  ? (detail.dayConfig?.notes || "Campus event day.")
                                  : detail.status === "exam"
                                    ? (detail.dayConfig?.notes || "Exam day.")
                                    : detail.isSunday
                                      ? "Weekly holiday — no classes scheduled."
                                      : "Upcoming day — attendance not open yet.";

                  const dayMeta = [
                    detail.dayConfig && hasDayOrder(detail.dayConfig) ? detail.dayConfig.day_order : null,
                    detail.dayConfig?.session_mode ? String(detail.dayConfig.session_mode) : null,
                  ].filter(Boolean).join(" · ");

                  return (
                    <Dialog
                      open={true}
                      onOpenChange={(next) => { if (!next) setSelectedAttendanceDate(null); }}
                      ariaLabel={`Attendance details for ${formattedHeading}`}
                      overlayClassName="bg-slate-950/60 backdrop-blur-sm p-4"
                      panelClassName="max-w-lg w-full bg-white rounded-2xl border border-slate-200 p-0 overflow-hidden max-h-[85vh] flex flex-col"
                    >
                      <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100 shrink-0">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-extrabold text-slate-900 tracking-tight">{formattedHeading}</h3>
                            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${verdict.cls}`}>
                              {verdict.label}
                            </span>
                          </div>
                          {dayMeta && (
                            <p className="text-xs font-medium text-slate-500 mt-1">{dayMeta}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedAttendanceDate(null)}
                          aria-label="Close attendance details"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer transition-colors shrink-0"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 shrink-0">
                        <p className="text-xs leading-relaxed text-slate-700 font-medium">{reasonText}</p>
                      </div>

                      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
                        {periods.length === 0 ? (
                          <div className="px-5 py-10 text-center">
                            <p className="text-sm font-semibold text-slate-700">No periods scheduled</p>
                            <p className="text-xs text-slate-500 mt-1">There are no classes recorded for this date.</p>
                          </div>
                        ) : (
                          periods.map((p, idx) => {
                            const pill =
                              p.status === "present"
                                ? { label: "Present", cls: "bg-emerald-50 text-emerald-800 border-emerald-200", icon: CheckCircle2 }
                                : p.status === "absent"
                                  ? { label: "Absent", cls: "bg-rose-50 text-rose-800 border-rose-200", icon: XCircle }
                                  : p.status === "od"
                                    ? { label: "OD", cls: "bg-amber-50 text-amber-900 border-amber-200", icon: Clock }
                                    : p.status === "late"
                                      ? { label: "Late", cls: "bg-sky-50 text-sky-800 border-sky-200", icon: Clock }
                                      : { label: "Not marked", cls: "bg-slate-50 text-slate-600 border-dashed border-slate-300", icon: AlertCircle };
                            const PillIcon = pill.icon;
                            return (
                              <div
                                key={p.key}
                                className={`flex items-center justify-between gap-3 px-5 py-3 ${
                                  p.status === "absent" ? "bg-rose-50/40" : p.status === "not_marked" ? "bg-slate-50/40" : "bg-white"
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-500 tabular-nums shrink-0">P{idx + 1}</span>
                                    <span className="text-sm font-semibold text-slate-900 truncate">{p.course}</span>
                                  </div>
                                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
                                    {p.time} · {p.markedByMentor ? `Marked by ${p.mentorName}` : `Mentor: ${p.mentorName}`}
                                  </p>
                                  {p.notes && (
                                    <p className="text-xs text-slate-600 mt-0.5">{p.notes}</p>
                                  )}
                                </div>
                                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border shrink-0 ${pill.cls}`}>
                                  <PillIcon className="h-3.5 w-3.5" />
                                  {pill.label}
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-slate-100 bg-white shrink-0">
                        <p className="text-xs font-semibold text-slate-600 tabular-nums">
                          {totalMarked === 0 && periods.length > 0
                            ? `${unmarkedCount} not marked`
                            : `${pCount} Present · ${aCount} Absent${odCount ? ` · ${odCount} OD` : ""}${lateCount ? ` · ${lateCount} Late` : ""}${unmarkedCount ? ` · ${unmarkedCount} Not marked` : ""}`}
                        </p>
                        <button
                          type="button"
                          onClick={() => setSelectedAttendanceDate(null)}
                          className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition-colors"
                        >
                          Close
                        </button>
                      </div>
                    </Dialog>
                  );
                })()}
              </div>

              {/* My Schedule Card */}
              <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-card space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-extrabold text-slate-900 tracking-tight">My schedule</h2>
                  <span className="px-2 py-0.5 bg-slate-50 border border-slate-100 rounded-lg text-[9px] font-black text-slate-500 uppercase tracking-widest">
                    Today
                  </span>
                </div>

                <div className="space-y-4">
                  {/* Today's Scheduled Interview Banner if any */}
                  {(() => {
                    const todayStr = getLocalDateStr();
                    const todayInterview = studentInterviewsList.find(inv =>
                      normalizeAttendanceDate(inv.target_date) === todayStr &&
                      isInterviewRelevantToStudent(inv, currentStudent, coursesList, subjectsList)
                    );
                    if (!todayInterview) return null;

                    const mySlot = (todayInterview.student_slots || []).find((s: any) =>
                      matchesInterviewStudent(s, currentStudent)
                    );
                    const isInternal = todayInterview.type === "internal" || mySlot?.mode === "in_person";
                    const meetLink = !isInternal ? (mySlot?.gmeet_link || todayInterview.gmeet_link) : null;
                    const evaluator = mySlot?.mentor_name || todayInterview.mentor_name || "Faculty Evaluator";
                    const timing = mySlot?.slot_start_time || todayInterview.preferred_start_time || "Time TBA";

                    return (
                      <div className="p-4 bg-amber-50/80 border border-amber-200 rounded-xl flex items-center justify-between gap-4 shadow-xs">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-8.5 w-8.5 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center font-bold text-amber-800 text-xs shrink-0 select-none">
                            I
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-black text-slate-900 block truncate">{todayInterview.subject}</span>
                            <span className="text-[10px] text-amber-800 block truncate font-semibold mt-0.5">
                              Evaluator: {evaluator} • {timing} {isInternal ? "• In-Person" : ""}
                            </span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          {!isInternal && meetLink ? (
                            <a
                              href={meetLink}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white border border-white/10 rounded-lg text-[9.5px] font-black inline-flex items-center gap-1 shadow-2xs"
                            >
                              <Video className="w-3 h-3" /> Join Room
                            </a>
                          ) : isInternal ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 text-amber-800 rounded-lg text-[9.5px] font-bold border border-amber-200">
                              <User className="w-3 h-3 text-amber-700" /> In-Person
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 text-slate-600 rounded-lg text-[9.5px] font-bold border border-slate-200">
                              <Video className="w-3 h-3 text-slate-400" /> Link not shared yet
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {myClassSlots.map((slot, index) => {
                    const mentor = mentors.find(m => m.id === slot.mentorId);
                    const teacherName = mentor?.name || (slot.department ? `${slot.department} Faculty` : "Faculty Instructor");
                    const initial = teacherName.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase() || "FA";

                    return (
                      <div key={slot.id || index} className="p-4 bg-slate-50/50 border border-slate-100 rounded-xl flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-8.5 w-8.5 rounded-full bg-amber-50 border border-slate-100 flex items-center justify-center font-bold text-amber-600 text-xs shrink-0 select-none">
                            {initial}
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-slate-800 block truncate">{slot.course || "Scheduled Period"}</span>
                            <span className="text-[10px] text-slate-500 block truncate font-semibold mt-0.5">{teacherName}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-[9.5px] font-extrabold text-slate-500 block">{slot.time.split(" - ")[0]}</span>
                          <span className="inline-block px-2 py-0.5 bg-slate-100 border border-slate-200/50 rounded-lg text-[8.5px] font-extrabold text-slate-600 mt-1 font-mono uppercase">
                            {slot.location || "Classroom"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  {myClassSlots.length === 0 && !studentInterviews.some(inv => inv.target_date === getLocalDateStr()) && (
                    <div className="text-center py-6 text-slate-400 text-xs italic font-semibold">
                      No classes scheduled for today.
                    </div>
                  )}
                </div>
              </div>

            </div>

          </div>
        )}


        {/* Tab 2: e-Campus Timetable */}
        {activeTab === "schedule" && (() => {
          const activeMobileDate = effectiveWeekDates.find(d => d.dateStr === selectedMobileDayDateStr)
            || effectiveWeekDates.find(d => d.dateStr === getLocalDateStr())
            || effectiveWeekDates[0];

          return (
            <div className="bg-white border border-slate-100 rounded-2xl p-4 md:p-6 space-y-4 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Weekly Class Timetable</h2>
                </div>

                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/60 shadow-inner shrink-0">
                  <button
                    type="button"
                    onClick={() => setWeekOffset(weekOffset - 1)}
                    className="min-h-[36px] min-w-[36px] p-2 hover:bg-white rounded-lg text-slate-600 hover:text-amber-600 transition-all cursor-pointer flex items-center justify-center"
                    title="Previous Week"
                    aria-label="Previous Week"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs font-bold text-slate-800 px-3 min-w-[130px] text-center select-none font-sans">
                    {weekOffset === 0 ? "Current Week" : `${effectiveWeekDates[0]?.formatted} – ${effectiveWeekDates[effectiveWeekDates.length - 1]?.formatted}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setWeekOffset(weekOffset + 1)}
                    className="min-h-[36px] min-w-[36px] p-2 hover:bg-white rounded-lg text-slate-600 hover:text-amber-600 transition-all cursor-pointer flex items-center justify-center"
                    title="Next Week"
                    aria-label="Next Week"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Mobile Day Selector & Daily Period Cards (block md:hidden) */}
              <div className="block md:hidden space-y-4">
                {/* Horizontal Day Tabs */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar -mx-1 px-1">
                  {effectiveWeekDates.map((date) => {
                    const isSelected = activeMobileDate?.dateStr === date.dateStr;
                    const isToday = date.dateStr === getLocalDateStr();
                    const dayConfig = findDailyConfigByDate(date.dateStr);
                    const isHoliday = isDayTypeHoliday(dayConfig);
                    const isExam = isDayTypeExam(dayConfig);

                    return (
                      <button
                        key={date.dateStr}
                        type="button"
                        onClick={() => setSelectedMobileDayDateStr(date.dateStr)}
                        className={`flex-1 min-w-[62px] min-h-[50px] py-2 px-1.5 rounded-xl flex flex-col items-center justify-center text-center transition-all cursor-pointer border ${
                          isSelected
                            ? "bg-amber-600 text-white border-amber-600 shadow-sm"
                            : isToday
                            ? "bg-amber-50 text-amber-900 border-amber-300"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        <span className={`text-xs font-extrabold uppercase leading-none ${isSelected ? "text-white" : "text-slate-900"}`}>
                          {date.day.slice(0, 3)}
                        </span>
                        <span className={`text-[10px] font-bold mt-1 leading-none ${isSelected ? "text-amber-100" : "text-slate-500"}`}>
                          {date.formatted}
                        </span>
                        {isHoliday && (
                          <span className={`mt-1 h-1.5 w-1.5 rounded-full ${isSelected ? "bg-white" : "bg-rose-500"}`} />
                        )}
                        {isExam && !isHoliday && (
                          <span className={`mt-1 h-1.5 w-1.5 rounded-full ${isSelected ? "bg-white" : "bg-amber-500"}`} />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Selected Day Content */}
                {(() => {
                  if (!activeMobileDate) return null;
                  const dayConfig = findDailyConfigByDate(activeMobileDate.dateStr);
                  const isHoliday = isDayTypeHoliday(dayConfig);
                  const isExamDay = isDayTypeExam(dayConfig);

                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between px-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-black text-slate-900">
                            {activeMobileDate.day}
                          </span>
                          <span className="text-xs text-slate-500 font-semibold">
                            {activeMobileDate.formatted}
                          </span>
                        </div>
                        {hasDayOrder(dayConfig) && !isHoliday && (
                          <span className="px-2 py-0.5 rounded-full text-xs font-black uppercase bg-amber-50 text-amber-800 border border-amber-200">
                            {dayConfig.day_order}
                          </span>
                        )}
                      </div>

                      {isHoliday && (
                        <div className="p-4 rounded-xl border border-dashed border-rose-200 bg-rose-50/60 text-center">
                          <p className="text-xs font-black uppercase text-rose-700">Campus Holiday</p>
                          <p className="text-xs text-rose-600 mt-1">{dayConfig?.notes || "No Classes Scheduled"}</p>
                        </div>
                      )}

                      {!isHoliday && (
                        <div className="space-y-2.5">
                          {rows.map((col, idx) => {
                            if (col.type === "break" || col.type === "lunch") {
                              return (
                                <div key={`m-break-${idx}`} className="py-2 px-3 rounded-lg bg-slate-50 border border-dashed border-slate-200 flex items-center justify-between text-xs text-slate-500">
                                  <span className="font-bold uppercase tracking-wider">{col.label}</span>
                                  <span className="text-[11px] font-medium">{formatTimeLabel(col.timeRange)}</span>
                                </div>
                              );
                            }
                            if (col.type !== "slot") return null;

                            const time = col.time;
                            const cellData = getAttendanceForCell(activeMobileDate.day, activeMobileDate.dateStr, time);

                            // Interview check
                            const interviewForSlot = studentInterviews?.find((inv: any) => {
                              if (!isInterviewRelevantToStudent(inv, currentStudent, coursesList, subjectsList)) return false;
                              if (normalizeAttendanceDate(inv.target_date) !== activeMobileDate.dateStr) return false;
                              const prefTime = inv.preferred_start_time || "08:20 AM - 09:10 AM";
                              const slotTimeNorm = time.replace(/\s+/g, "").toLowerCase();
                              const prefTimeNorm = prefTime.replace(/\s+/g, "").toLowerCase();
                              if (slotTimeNorm.includes(prefTimeNorm) || prefTimeNorm.includes(slotTimeNorm)) return true;
                              if (inv.student_slots && inv.student_slots.some((s: any) =>
                                (matchesInterviewStudent(s, currentStudent)) &&
                                (s.slot_start_time?.includes(time) || time.includes(s.slot_start_time))
                              )) return true;
                              const startHourMin = prefTime.split("-")[0].trim().toLowerCase().replace(".", ":");
                              const cellStartHourMin = time.split("-")[0].trim().toLowerCase().replace(".", ":");
                              if (startHourMin && cellStartHourMin && (startHourMin.includes(cellStartHourMin) || cellStartHourMin.includes(startHourMin))) return true;
                              if ((time.startsWith("8.20") || time.startsWith("08:20") || time.startsWith("9.00") || time.startsWith("09:00")) && (inv.status === "assigned" || inv.status === "completed" || inv.status === "pending_verification")) return true;
                              return false;
                            });

                            if (interviewForSlot) {
                              const isCompleted = interviewForSlot.status === "completed";
                              const mySlot = (interviewForSlot.student_slots || []).find((s: any) =>
                                matchesInterviewStudent(s, currentStudent)
                              );
                              const isInternal = interviewForSlot.type === "internal" || mySlot?.mode === "in_person";
                              const meetLink = !isInternal ? (mySlot?.gmeet_link || interviewForSlot.gmeet_link) : null;
                              const evaluatorName = mySlot?.mentor_name || interviewForSlot.mentor_name || "Faculty Evaluator";

                              return (
                                <div key={`m-slot-${time}`} className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-amber-800 font-mono">
                                      {formatTimeLabel(time)}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-slate-900 border border-amber-200">
                                      Interview ({interviewForSlot.type?.toUpperCase() || "EXTERNAL"})
                                    </span>
                                  </div>
                                  <div>
                                    <p className="text-sm font-extrabold text-slate-900">{interviewForSlot.subject}</p>
                                    <p className="text-xs text-amber-800 font-medium mt-0.5">Evaluator: {evaluatorName}</p>
                                  </div>
                                  <div className="flex items-center justify-between pt-2 border-t border-amber-200/60">
                                    {!isInternal && meetLink ? (
                                      <a
                                        href={meetLink}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="min-h-[44px] px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                                      >
                                        <Video className="w-3.5 h-3.5" /> Join GMeet
                                      </a>
                                    ) : (
                                      <span className="text-xs font-medium text-amber-800 font-mono">
                                        {isInternal ? "In-Person Campus Session" : (mySlot?.slot_start_time || "Time TBA")}
                                      </span>
                                    )}
                                    <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                                      isCompleted ? "bg-emerald-100 text-emerald-800 border border-emerald-300" : "bg-amber-50 text-amber-800 border border-amber-200"
                                    }`}>
                                      {isCompleted ? "Evaluated" : "Scheduled"}
                                    </span>
                                  </div>
                                </div>
                              );
                            }

                            if (cellData?.type === "exam") {
                              const examInfo = cellData.exam;
                              return (
                                <div key={`m-slot-${time}`} className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-amber-800 font-mono">
                                      {examInfo?.session_time || formatTimeLabel(time)}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-slate-900 text-white">
                                      Exam: {examInfo?.exam_type || "Assessment"}
                                    </span>
                                  </div>
                                  <div>
                                    <p className="text-sm font-extrabold text-slate-900">
                                      {examInfo?.subject_name || cellData.config?.notes || "Assessment Session"}
                                    </p>
                                    {examInfo?.hall_room && (
                                      <p className="text-xs text-amber-800 font-medium mt-0.5">
                                        Room: {examInfo.hall_room}
                                      </p>
                                    )}
                                  </div>
                                  {cellData.attendance && (
                                    <div className="pt-2 border-t border-amber-200/60 flex justify-end">
                                      <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                                        cellData.attendance.status === "present" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                                      }`}>
                                        {cellData.attendance.status}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              );
                            }

                            if (!cellData || !cellData.slot) {
                              return (
                                <div key={`m-slot-${time}`} className="p-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs text-slate-400">
                                  <span className="font-mono font-medium">{formatTimeLabel(time)}</span>
                                  <span className="italic font-medium">Free Period</span>
                                </div>
                              );
                            }

                            const subjectTitle = cellData.handover?.course || cellData.slot.course;
                            const mentorName = cellData.handover ? cellData.handover.coverStaffName : (mentors.find((m) => m.id === cellData.slot.mentorId)?.name || "Faculty");
                            const locationStr = cellData.slot.location ? cellData.slot.location : "Classroom";

                            return (
                              <div key={`m-slot-${time}`} className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-xs space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold text-slate-500 font-mono">
                                    {formatTimeLabel(time)}
                                  </span>
                                  <span className="flex items-center gap-1 text-xs text-slate-600 font-semibold bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                                    <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                                    {locationStr}
                                  </span>
                                </div>
                                <div>
                                  <h3 className="text-sm font-extrabold text-amber-600 leading-snug">
                                    {subjectTitle}
                                  </h3>
                                  <p className="text-xs text-slate-600 font-medium mt-0.5">
                                    Faculty: {mentorName}
                                  </p>
                                </div>
                                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                                  <span className="text-[11px] text-slate-400">Attendance</span>
                                  {cellData.attendance ? (
                                    <span className={`px-2 py-0.5 rounded text-xs font-black uppercase ${
                                      cellData.attendance.status === "present"
                                        ? "bg-emerald-50 border border-emerald-200 text-emerald-700"
                                        : "bg-rose-50 border border-rose-200 text-rose-700"
                                    }`}>
                                      {cellData.attendance.status}
                                    </span>
                                  ) : (
                                    <span className="text-xs text-slate-400 italic">Unmarked</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Desktop Timetable Matrix (hidden md:block) */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 shadow-sm relative no-scrollbar">
                <table className="w-full table-fixed border-collapse text-left min-w-[800px]">
                  <thead>
                    <tr className="text-xs text-slate-500 font-bold uppercase">
                      <th className="sticky top-0 left-0 z-30 p-4 w-[12%] text-slate-700 bg-slate-100/95 backdrop-blur-xs border-r border-b border-slate-200">Day / Date</th>
                      {(() => {
                        let slotCounter = 0;
                        return rows.map((col, idx) => {
                          if (col.type === "break" || col.type === "lunch") {
                            return (
                              <th key={idx} className="sticky top-0 z-20 p-4 text-xs font-bold text-slate-400 uppercase tracking-wider text-center select-none bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 w-[8%]">
                                <div>{col.label}</div>
                                <div className="text-[10px] text-slate-400 font-normal mt-0.5">{formatTimeLabel(col.timeRange)}</div>
                              </th>
                            );
                          }
                          if (col.type === "slot") {
                            slotCounter++;
                            return (
                              <th key={col.time} className="sticky top-0 z-20 p-4 text-xs font-bold text-slate-700 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200 w-[12%]">
                                <div>Period {slotCounter}</div>
                                <div className="text-[11px] text-slate-400 font-normal mt-0.5">{formatTimeLabel(col.time)}</div>
                              </th>
                            );
                          }
                          return null;
                        });
                      })()}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {effectiveWeekDates.map((date) => {
                      const dayConfig = findDailyConfigByDate(date.dateStr);
                      const isHighlighted = highlightedDate === date.dateStr;

                      return (
                        <tr
                          key={date.day}
                          id={`date-row-${date.dateStr}`}
                          className={`h-24 transition-all duration-500 ${isHighlighted
                            ? "bg-amber-500/10 ring-2 ring-amber-500 ring-inset shadow-md"
                            : "hover:bg-slate-50/10"
                            }`}
                        >
                          {/* First Cell: Day / Date */}
                          <td className="sticky left-0 z-10 p-3 text-xs font-bold text-slate-700 border-r border-slate-200 bg-slate-50/95 backdrop-blur-xs align-middle">
                            <div className="flex flex-col justify-center items-center">
                              <span className="text-sm font-black text-slate-900 leading-none">{date.day}</span>
                              <span className="text-[10px] text-slate-400 font-extrabold uppercase mt-1 leading-none">{date.formatted}</span>
                              {isDayTypeHoliday(dayConfig) && (
                                <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-100 text-rose-700 border border-rose-200 shrink-0" title={dayConfig.notes || "Holiday"}>
                                  Holiday
                                </span>
                              )}
                              {isDayTypeEvent(dayConfig) && (
                                <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-700 border border-amber-200 shrink-0" title={dayConfig.notes || "Campus Event"}>
                                  Event
                                </span>
                              )}
                              {isDayTypeExam(dayConfig) && (
                                <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200 shrink-0" title={dayConfig.notes || "Exam Day"}>
                                  Exam Day
                                </span>
                              )}
                              {hasDayOrder(dayConfig) && !isDayTypeHoliday(dayConfig) && (
                                <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                                  {dayConfig.day_order}
                                </span>
                              )}
                              {!hasDayOrder(dayConfig) && !isDayTypeHoliday(dayConfig) && (
                                <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-50 text-amber-700 border border-amber-200 shrink-0" title="Day order not configured">
                                  No Order
                                </span>
                              )}
                              {studentInterviews.some((inv: any) => inv.target_date === date.dateStr) && (
                                <span className="mt-1 px-1.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                                  Interview
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Columns */}
                          {rows.map((col, cIdx) => {
                            if (col.type === "break" || col.type === "lunch") {
                              return (
                                <td
                                  key={`break-${cIdx}`}
                                  className="p-2 text-center text-xs font-extrabold text-slate-500 bg-slate-50/5 uppercase tracking-widest italic select-none border-r border-slate-100 last:border-r-0 align-middle"
                                >
                                  {col.label}
                                </td>
                              );
                            }

                            if (col.type !== "slot") return null;
                            const time = col.time;
                            const cellData = getAttendanceForCell(date.day, date.dateStr, time);

                            // Check for student's scheduled interview session on this date & period
                            const interviewForSlot = studentInterviews?.find((inv: any) => {
                              if (!isInterviewRelevantToStudent(inv, currentStudent, coursesList, subjectsList)) return false;
                              if (normalizeAttendanceDate(inv.target_date) !== date.dateStr) return false;
                              const prefTime = inv.preferred_start_time || "08:20 AM - 09:10 AM";
                              const slotTimeNorm = time.replace(/\s+/g, "").toLowerCase();
                              const prefTimeNorm = prefTime.replace(/\s+/g, "").toLowerCase();
                              if (slotTimeNorm.includes(prefTimeNorm) || prefTimeNorm.includes(slotTimeNorm)) return true;

                              // Check student slots
                              if (inv.student_slots && inv.student_slots.some((s: any) =>
                                (matchesInterviewStudent(s, currentStudent)) &&
                                (s.slot_start_time?.includes(time) || time.includes(s.slot_start_time))
                              )) return true;

                              // Match by start hour
                              const startHourMin = prefTime.split("-")[0].trim().toLowerCase().replace(".", ":");
                              const cellStartHourMin = time.split("-")[0].trim().toLowerCase().replace(".", ":");
                              if (startHourMin && cellStartHourMin && (startHourMin.includes(cellStartHourMin) || cellStartHourMin.includes(startHourMin))) return true;

                              // If assigned and Period 1:
                              if ((time.startsWith("8.20") || time.startsWith("08:20") || time.startsWith("9.00") || time.startsWith("09:00")) && (inv.status === "assigned" || inv.status === "completed" || inv.status === "pending_verification")) return true;

                              return false;
                            });

                            if (interviewForSlot) {
                              const isCompleted = interviewForSlot.status === "completed";
                              const mySlot = (interviewForSlot.student_slots || []).find((s: any) =>
                                matchesInterviewStudent(s, currentStudent)
                              );
                              const isInternal = interviewForSlot.type === "internal" || mySlot?.mode === "in_person";
                              const meetLink = !isInternal ? (mySlot?.gmeet_link || interviewForSlot.gmeet_link) : null;
                              const evaluatorName = mySlot?.mentor_name || interviewForSlot.mentor_name || "Faculty Evaluator";
                              const slotTiming = mySlot?.slot_start_time || interviewForSlot.preferred_start_time || "Time TBA";

                              return (
                                <td key={time} className="p-1.5 h-24 border-r border-slate-100 last:border-r-0 align-top bg-white">
                                  <div className={`h-full flex flex-col justify-between p-2 rounded-xl border text-xs shadow-xs transition-all ${isCompleted
                                    ? "bg-emerald-50/80 border-emerald-300 text-emerald-950"
                                    : "bg-amber-50/80 border-amber-200 text-slate-900 hover:shadow-sm"
                                    }`}>
                                    <div>
                                      <div className="flex flex-wrap items-center gap-1 mb-1 max-w-full">
                                        <span className="px-1.5 py-0.5 rounded bg-amber-100/80 border border-amber-200 text-[10px] font-black text-amber-800 uppercase tracking-wide">
                                          INTERVIEW ({interviewForSlot.type?.toUpperCase() || "EXTERNAL"})
                                        </span>
                                      </div>
                                      <div className="font-extrabold text-xs leading-tight mb-1 text-slate-900 line-clamp-1" title={interviewForSlot.subject}>
                                        {interviewForSlot.subject}
                                      </div>
                                      <div className="text-[10px] text-amber-800 font-semibold truncate leading-none">
                                        Evaluator: {evaluatorName}
                                      </div>
                                    </div>

                                    <div className="flex items-center justify-between text-[10px] mt-1 pt-1.5 border-t border-amber-200/60 font-black uppercase">
                                      {!isInternal && meetLink ? (
                                        <a
                                          href={meetLink}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="text-amber-600 hover:underline inline-flex items-center gap-0.5 font-bold"
                                        >
                                          <Video className="w-2.5 h-2.5" /> GMeet
                                        </a>
                                      ) : (
                                        <span className="text-amber-700 font-mono">{isInternal ? "In-Person" : slotTiming}</span>
                                      )}
                                      <span className={`px-1.5 py-0.5 rounded text-[10px] ${isCompleted
                                        ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                        : "bg-amber-50 text-amber-800 border border-amber-200"
                                        }`}>
                                        {isCompleted ? "Evaluated" : "Scheduled"}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                              );
                            }

                            if (cellData?.type === "holiday") {
                              return (
                                <td key={time} className="p-1.5 h-24 border-r border-slate-100 last:border-r-0 align-middle bg-rose-50/10">
                                  <div className="h-full flex flex-col items-center justify-center p-2 rounded-xl border border-dashed border-rose-200 bg-rose-50/50 text-center">
                                    <span className="text-[10px] font-black uppercase text-rose-700">College Holiday</span>
                                    <span className="text-[10px] text-rose-500 font-medium truncate max-w-full mt-0.5">{cellData.config?.notes || "No Classes Scheduled"}</span>
                                  </div>
                                </td>
                              );
                            }

                            if (cellData?.type === "event") {
                              return (
                                <td key={time} className="p-1.5 h-24 border-r border-slate-100 last:border-r-0 align-top bg-amber-50/15">
                                  <div className="h-full flex flex-col justify-between p-2 rounded-xl border border-amber-200 bg-amber-50/60 shadow-xs">
                                    <div>
                                      <span className="px-1.5 py-0.5 rounded bg-amber-200/80 border border-amber-300 text-[10px] font-black text-amber-800 uppercase tracking-wide">
                                        CAMPUS EVENT
                                      </span>
                                      <div className="text-[11px] font-bold text-amber-950 mt-1 line-clamp-1">
                                        {cellData.config?.notes || "Campus Activity"}
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-between text-[10px] mt-1 pt-1 border-t border-amber-200/60 font-black uppercase">
                                      <span className="text-amber-700">Event Session</span>
                                      {cellData.attendance ? (
                                        <span className={`px-1.5 py-0.5 rounded ${cellData.attendance.status === "present"
                                          ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                          : "bg-rose-100 text-rose-800 border border-rose-300"
                                          }`}>
                                          {cellData.attendance.status}
                                        </span>
                                      ) : (
                                        <span className="text-amber-600/70 italic">Unmarked</span>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              );
                            }

                            if (cellData?.type === "exam") {
                              const examInfo = cellData.exam;
                              return (
                                <td key={time} className="p-1.5 h-24 border-r border-slate-100 last:border-r-0 align-top bg-amber-50/20">
                                  <div className="h-full flex flex-col justify-between p-2 rounded-xl border border-amber-200 bg-amber-50/70 shadow-xs">
                                    <div>
                                      <div className="flex items-center justify-between gap-1 mb-1">
                                        <span className="px-1.5 py-0.5 rounded bg-slate-900 text-[10px] font-black text-white uppercase tracking-wider">
                                          {examInfo?.exam_type || "EXAMINATION"}
                                        </span>
                                        {examInfo?.hall_room && (
                                          <span className="text-[10px] font-bold text-amber-800 truncate max-w-[80px]">
                                            {examInfo.hall_room}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-xs font-extrabold text-slate-900 line-clamp-1 leading-tight">
                                        {examInfo?.subject_name || cellData.config?.notes || "Assessment Session"}
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-between text-[10px] mt-1 pt-1 border-t border-amber-200/60 font-black uppercase">
                                      <span className="text-amber-800 font-mono">
                                        {examInfo?.session_time || formatTimeLabel(time)}
                                      </span>
                                      {cellData.attendance ? (
                                        <span className={`px-1.5 py-0.5 rounded text-[10px] ${cellData.attendance.status === "present"
                                          ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                          : "bg-rose-100 text-rose-800 border border-rose-300"
                                          }`}>
                                          {cellData.attendance.status}
                                        </span>
                                      ) : (
                                        <span className="text-amber-700/70 italic text-[10px]">Exam Mode</span>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              );
                            }

                            return (
                              <td key={time} className="p-1.5 h-24 border-r border-slate-100 last:border-r-0 align-top bg-white">
                                {!cellData || !cellData.slot ? (
                                  <div className="h-full flex items-center justify-center text-xs text-slate-400 italic border border-dashed border-slate-100 rounded-xl bg-slate-50/30">
                                    Free Period
                                  </div>
                                ) : (
                                  <div className="h-full flex flex-col justify-between p-2 rounded-xl border border-slate-100 bg-slate-50/20 shadow-sm relative overflow-hidden">
                                    <div className="space-y-1">
                                      <div className="text-xs font-extrabold text-amber-600 truncate" title={cellData.handover?.course || cellData.slot.course}>
                                        {cellData.handover?.course || cellData.slot.course}
                                      </div>
                                      <div className="text-[10px] text-slate-400 font-bold truncate">
                                        {cellData.handover ? (
                                          <span className="text-slate-700 font-extrabold">{cellData.handover.coverStaffName}</span>
                                        ) : (
                                          mentors.find((m) => m.id === cellData.slot.mentorId)?.name || "Faculty"
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex justify-between items-center text-[10px] mt-2 border-t border-slate-100 pt-1.5">
                                      <span className="flex items-center gap-0.5 text-slate-500 font-semibold bg-white border border-slate-200 px-1 rounded">
                                        <MapPin className="h-2 w-2 shrink-0" />
                                        {cellData.slot.location ? cellData.slot.location.split(" ")[0] : "Class"}
                                      </span>

                                      {cellData.attendance ? (
                                        <span
                                          className={`px-1 py-0.5 rounded text-[10px] font-black uppercase ${cellData.attendance.status === "present"
                                            ? "bg-emerald-50 border border-emerald-200 text-emerald-700"
                                            : "bg-rose-50 border border-rose-200 text-rose-700"
                                            }`}
                                        >
                                          {cellData.attendance.status}
                                        </span>
                                      ) : (
                                        <span className="text-[10px] text-slate-400 italic">Unmarked</span>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}



        {/* Tab: My Interviews & Evaluation Marks */}
        {activeTab === "interviews" && (
          <div className="space-y-6 font-sans">
            <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-card space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-black text-slate-900">Interview Sessions & Marks</h2>
                  <p className="text-xs text-slate-400 font-medium mt-0.5">
                    View scheduled interview dates, evaluator ratings (Communication, Technical, Content, Confidence), questions asked, and clearance status.
                  </p>
                </div>
              </div>

              {(() => {
                const myCohortInterviews = (interviews || []).filter((inv: any) =>
                  inv.status !== "cancelled" && inv.status !== "declined" && (
                    (inv.class_group && currentStudent.classGroup && (
                      inv.class_group.toLowerCase().trim() === currentStudent.classGroup.toLowerCase().trim() ||
                      isCohortMatching(inv.class_group, currentStudent.classGroup, coursesList, subjectsList)
                    )) ||
                    (inv.student_slots && inv.student_slots.some((s: any) => matchesInterviewStudent(s, currentStudent))) ||
                    inv.student_id === currentStudent.id
                  )
                );

                if (myCohortInterviews.length === 0) {
                  return (
                    <div className="text-center py-12 border border-slate-100 rounded-xl bg-slate-50/50">
                      <Award className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                      <p className="text-xs font-bold text-slate-700">No Interview Sessions Scheduled</p>
                      <p className="text-[10px] text-slate-400 font-semibold mt-0.5">Your cohort has no active interview allocations scheduled at this time.</p>
                    </div>
                  );
                }

                const totalInterviewsPages = Math.max(1, Math.ceil(myCohortInterviews.length / interviewsPageSize));
                const safeInterviewsPage = Math.min(Math.max(1, interviewsPage), totalInterviewsPages);
                const paginatedInterviews = myCohortInterviews.slice(
                  (safeInterviewsPage - 1) * interviewsPageSize,
                  safeInterviewsPage * interviewsPageSize
                );

                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {paginatedInterviews.map((inv: any) => {
                      const mySlot = (inv.student_slots || []).find(
                        (s: any) => matchesInterviewStudent(s, currentStudent)
                      );
                      const myEval = (interviewEvaluations || []).find(
                        (e: any) => e.interview_id === inv.id && matchesInterviewStudent(e, currentStudent, false)
                      );

                      const isInternal = inv.type === "internal" || mySlot?.mode === "in_person";
                      const isAllocated = Boolean(mySlot) || (!inv.student_slots?.length && inv.status === "assigned");
                      const assignedTime = mySlot ? `${mySlot.slot_start_time} - ${mySlot.slot_end_time}` : (inv.preferred_start_time || "Time TBA");
                      const assignedMentor = mySlot?.mentor_name || inv.mentor_name || "Assigned Faculty Evaluator";
                      const meetLink = !isInternal ? (mySlot?.gmeet_link || inv.gmeet_link) : null;
                      const isVerified = inv.status === "completed";

                      return (
                        <div key={inv.id} className="p-5 rounded-xl border border-slate-100 bg-slate-50/30 space-y-3.5 shadow-xs">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <span className="text-[9px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                              {(inv.type || "internal").toUpperCase()} INTERVIEW
                            </span>
                            <span className="text-[10px] font-bold text-slate-500 bg-white px-2.5 py-0.5 rounded-lg border border-slate-200">
                              Target Date: {inv.target_date}
                            </span>
                          </div>

                          <div>
                            <h3 className="font-extrabold text-sm text-slate-900">{inv.subject}</h3>
                            <p className="text-[11px] text-slate-500 font-medium mt-0.5">Topics: {inv.topics || "General Technical & Viva Review"}</p>
                          </div>

                          {/* Allocation & Time Slot Window */}
                          {isAllocated ? (
                            <div className="bg-white p-3.5 rounded-2xl border border-slate-100 space-y-2 shadow-card">
                              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                                <span className="flex items-center gap-1.5 text-amber-700">
                                  <Clock className="w-3.5 h-3.5" /> Assigned Time: {assignedTime}
                                </span>
                                <span className="text-[10px] text-slate-500">
                                  Evaluator: <strong className="text-slate-800">{assignedMentor}</strong>
                                </span>
                              </div>

                              {!isInternal && meetLink ? (
                                <div className="pt-1 flex items-center justify-between">
                                  <span className="text-[10px] font-semibold text-slate-400">Virtual Meeting Room:</span>
                                  <a
                                    href={meetLink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 bg-slate-900 hover:bg-slate-800 text-white border border-white/10 text-[11px] font-black px-3 py-1.5 rounded-lg transition-all shadow-2xs"
                                  >
                                    <Sparkles className="w-3.5 h-3.5" /> Join Live Google Meet
                                  </a>
                                </div>
                              ) : isInternal ? (
                                <div className="pt-1 flex items-center justify-between">
                                  <span className="text-[10px] font-semibold text-slate-500">Evaluation Mode:</span>
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg text-[10px] font-bold border border-slate-200">
                                    <User className="w-3 h-3 text-amber-600" /> In-Person Evaluation (Faculty Cabin)
                                  </span>
                                </div>
                              ) : (
                                <div className="pt-1 flex items-center justify-between">
                                  <span className="text-[10px] font-semibold text-slate-400">Virtual Meeting Room:</span>
                                  <span className="text-[10px] font-bold text-slate-500">Link will be shared by your evaluator</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-center text-[11px] font-semibold text-amber-800">
                              You are unallocated in this current batch (Capacity limited to {inv.allocated_students || inv.student_count || 10} students). You will be scheduled in the next upcoming cycle.
                            </div>
                          )}

                          {/* Evaluation Status & Multi-criteria Scores */}
                          {myEval ? (
                            <div className="bg-white p-3.5 rounded-2xl border border-slate-100 space-y-2.5 shadow-card">
                              <div className="flex items-center justify-between">
                                <span className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${myEval.status === "Cleared" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" :
                                  myEval.status === "Needs Improvement" ? "bg-amber-50 text-amber-700 border border-amber-200" :
                                    "bg-rose-50 text-rose-700 border border-rose-200"
                                  }`}>
                                  {isVerified ? `Conducted & Verified — ${myEval.status}` : `Conducted — Pending CM Verification`}
                                </span>
                                <span className="text-xs font-black text-amber-700">Total Score: {myEval.total_score || 0}/10 ({Math.round((Number(myEval.total_score) || 0) * 10)}%)</span>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-center text-[10px] bg-slate-50 p-2 rounded-lg font-bold border border-slate-100">
                                <div><span className="text-slate-400 block text-[8px]">COMM.</span>{myEval.communication_score}/10</div>
                                <div><span className="text-slate-400 block text-[8px]">CONTENT</span>{myEval.content_score}/10</div>
                                <div><span className="text-slate-400 block text-[8px]">TECH</span>{myEval.technical_score}/10</div>
                                <div><span className="text-slate-400 block text-[8px]">CONF.</span>{myEval.confidence_score}/10</div>
                              </div>

                              {myEval.questions_asked && (() => {
                                let qList: any[] = [];
                                try {
                                  const parsed = typeof myEval.questions_asked === "string" ? JSON.parse(myEval.questions_asked) : myEval.questions_asked;
                                  if (Array.isArray(parsed)) qList = parsed;
                                } catch (_) { }

                                if (qList.length > 0) {
                                  return (
                                    <div className="space-y-1.5 pt-1">
                                      <span className="text-[10px] font-black uppercase text-slate-400 block">Questions &amp; Ratings:</span>
                                      <div className="space-y-1">
                                        {qList.map((q: any, qi: number) => (
                                          <div key={q.id || qi} className="text-[10.5px] bg-slate-50 p-2 rounded-lg border border-slate-200/80 flex items-center justify-between gap-2">
                                            <span className="text-slate-700 font-semibold truncate">
                                              <strong className="text-amber-600 font-mono">Q{qi + 1}:</strong> {q.question || "Technical Question"}
                                            </span>
                                            <span className="text-[10px] font-black text-amber-700 bg-white px-1.5 py-0.5 rounded border border-slate-200 shrink-0">
                                              {q.score ?? 7}/10
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  );
                                }

                                return (
                                  <div className="text-[10.5px] text-slate-600">
                                    <strong>Questions Asked:</strong> &ldquo;{myEval.questions_asked}&rdquo;
                                  </div>
                                );
                              })()}
                              {myEval.remarks && (
                                <div className="text-[10.5px] text-amber-700 italic">
                                  <strong>Evaluator Remarks:</strong> &ldquo;{myEval.remarks}&rdquo;
                                </div>
                              )}
                            </div>
                          ) : isAllocated ? (
                            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center text-[11px] font-bold text-amber-800">
                              Scheduled & Ready — Awaiting Evaluation by {assignedMentor}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>

                  {myCohortInterviews.length > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <Pagination
                        currentPage={safeInterviewsPage}
                        totalItems={myCohortInterviews.length}
                        pageSize={interviewsPageSize}
                        onPageChange={setInterviewsPage}
                        onPageSizeChange={(newSize) => {
                          setInterviewsPageSize(newSize);
                          setInterviewsPage(1);
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })()}
            </div>
          </div>
        )}

        {/* Tab 5: Examinations, Test Marks & Assessment Hub */}
        {activeTab === "exams" && (() => {
          const allExams = studentExamsList || [];
          const pastExams = allExams.filter((ex: any) => getExamTimelineStatus(ex, examClockNow) === "completed");
          const upcomingExams = allExams.filter((ex: any) => getExamTimelineStatus(ex, examClockNow) !== "completed");
          const displayMarks = studentMarksList || [];

          // Compute summary stats for student results
          let totalMarks = 0;
          let totalMaxMarks = 0;
          let passedCount = 0;
          let arrearsCount = 0;
          let absentCount = 0;

          displayMarks.forEach((m: any) => {
            if (m.is_absent) {
              absentCount++;
              arrearsCount++;
            } else if (m.marks_obtained !== null && m.marks_obtained !== undefined) {
              totalMarks += parseFloat(m.marks_obtained);
              totalMaxMarks += parseFloat(m.max_marks || 50);
              const passM = parseFloat(m.passing_marks || (m.max_marks * 0.4) || 20);
              if (parseFloat(m.marks_obtained) >= passM) passedCount++;
              else arrearsCount++;
            }
          });

          const overallPct = totalMaxMarks > 0 ? ((totalMarks / totalMaxMarks) * 100).toFixed(1) : "—";

          const availableExamTypes = Array.from(
            new Set([
              ...displayMarks.map((m: any) => m.exam_type),
              ...allExams.map((ex: any) => ex.exam_type),
            ].filter(Boolean))
          ).sort();

          const examGroups = availableExamTypes.map((type: string) => {
            const typeMarks = displayMarks.filter((m: any) => m.exam_type === type);
            const typeScheduled = allExams.filter((ex: any) => ex.exam_type === type);

            // Scheduled exams not yet evaluated
            const evaluatedSubjectKeys = new Set(
              typeMarks.map((m: any) => (m.subject_code || m.subject_name || "").toLowerCase())
            );
            const pendingExams = typeScheduled.filter((ex: any) => {
              const key = (ex.subject_code || ex.subject_name || "").toLowerCase();
              return key ? !evaluatedSubjectKeys.has(key) : true;
            });

            // Calculate metrics for this exam type
            let scoreTotal = 0;
            let maxTotal = 0;
            let passCount = 0;
            let arrearCount = 0;
            let evalCount = 0;

            typeMarks.forEach((m: any) => {
              if (m.is_absent) {
                arrearCount++;
                evalCount++;
              } else if (m.marks_obtained !== null && m.marks_obtained !== undefined) {
                evalCount++;
                const s = parseFloat(m.marks_obtained);
                const mx = parseFloat(m.max_marks || 50);
                const passM = parseFloat(m.passing_marks || (mx * 0.4) || 20);
                scoreTotal += s;
                maxTotal += mx;
                if (s >= passM) passCount++;
                else arrearCount++;
              }
            });

            const allDates = [
              ...typeMarks.map((m: any) => m.exam_date),
              ...typeScheduled.map((ex: any) => ex.exam_date),
            ].filter(Boolean).sort();
            const minDate = allDates[0];
            const maxDate = allDates[allDates.length - 1];
            const dateRangeStr = minDate ? (minDate === maxDate ? minDate : `${minDate} → ${maxDate}`) : "";

            // Filter rows by marksSearchTerm if active
            const q = marksSearchTerm.toLowerCase().trim();
            const matchesQuery = (subName: string, subCode: string, evalBy?: string) => {
              if (!q) return true;
              return (
                type.toLowerCase().includes(q) ||
                (subName || "").toLowerCase().includes(q) ||
                (subCode || "").toLowerCase().includes(q) ||
                (evalBy || "").toLowerCase().includes(q)
              );
            };

            const filteredTypeMarks = typeMarks.filter((m: any) =>
              matchesQuery(m.subject_name, m.subject_code, m.evaluated_by)
            );
            const filteredPendingExams = pendingExams.filter((ex: any) =>
              matchesQuery(ex.subject_name, ex.subject_code)
            );

            const totalSubjects = typeMarks.length + pendingExams.length;
            const hasMatches = !q || filteredTypeMarks.length > 0 || filteredPendingExams.length > 0;

            return {
              type,
              typeMarks: filteredTypeMarks,
              pendingExams: filteredPendingExams,
              totalSubjects,
              evalCount,
              scoreTotal,
              maxTotal,
              passCount,
              arrearCount,
              pct: maxTotal > 0 ? ((scoreTotal / maxTotal) * 100).toFixed(1) : null,
              dateRangeStr,
              hasMatches,
            };
          }).filter((g: any) => {
            if (marksTypeFilter !== "all" && g.type !== marksTypeFilter) return false;
            if (marksSearchTerm.trim() && !g.hasMatches) return false;
            return true;
          });

          return (
            <div className="space-y-5 font-sans">
              {/* Header Navigation & Sub-Tabs */}
              <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-amber-500">
                      <BookOpen className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                        Examinations & Test Marks Hub
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 text-[9px] font-black uppercase inline-flex items-center gap-1">
                          <span>{currentStudent?.department || "Department"}</span>
                          {currentStudent?.department && (
                            <CourseInfoButton course={currentStudent.department} collegeId={currentStudent.college_id} size="xs" />
                          )}
                        </span>
                      </h2>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Track your test marks, evaluated scores, pass/fail status, evaluator feedback, and upcoming assessment timetables.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Sub-tab pills */}
                    <div className="flex items-center p-1 bg-slate-100 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setExamSubTab("results")}
                        className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${examSubTab === "results"
                          ? "bg-slate-900 text-white shadow-xs"
                          : "text-slate-500 hover:text-slate-800"
                          }`}
                      >
                        Test Marks & Scorecard ({displayMarks.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setExamSubTab("schedule")}
                        className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${examSubTab === "schedule"
                          ? "bg-slate-900 text-white shadow-xs"
                          : "text-slate-500 hover:text-slate-800"
                          }`}
                      >
                        Upcoming Tests Schedule ({upcomingExams.length})
                      </button>
                    </div>
                  </div>
                </div>

                {/* Scorecard Quick KPIs (When on results view) */}
                {examSubTab === "results" && displayMarks.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-black uppercase tracking-wider text-amber-800">Evaluated Tests</span>
                        <Award className="h-4 w-4 text-amber-500" />
                      </div>
                      <span className="text-xl font-black text-slate-950 mt-1 block">{displayMarks.length}</span>
                      <span className="text-[10px] text-amber-600 font-medium">Recorded scorecards</span>
                    </div>
                    <div className="p-3.5 bg-emerald-50/80 border border-emerald-200 rounded-xl">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-black uppercase tracking-wider text-emerald-800">Passed</span>
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      </div>
                      <span className="text-xl font-black text-emerald-950 mt-1 block">{passedCount}</span>
                      <span className="text-[10px] text-emerald-700 font-medium">Cleared cutoff</span>
                    </div>
                    <div className={`p-3.5 rounded-xl border ${arrearsCount > 0 ? "bg-rose-50 border-rose-200" : "bg-teal-50 border-teal-200"}`}>
                      <div className="flex items-center justify-between">
                        <span className={`text-[9px] font-black uppercase tracking-wider ${arrearsCount > 0 ? "text-rose-800" : "text-teal-800"}`}>
                          Arrears / Re-Appear
                        </span>
                        {arrearsCount > 0 ? (
                          <AlertTriangle className="h-4 w-4 text-rose-500" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4 text-teal-600" />
                        )}
                      </div>
                      <span className={`text-xl font-black mt-1 block ${arrearsCount > 0 ? "text-rose-950" : "text-teal-950"}`}>
                        {arrearsCount > 0 ? arrearsCount : "0 (All Cleared)"}
                      </span>
                      <span className={`text-[10px] font-medium ${arrearsCount > 0 ? "text-rose-600" : "text-teal-700"}`}>
                        {arrearsCount > 0 ? "Needs re-assessment" : "All tests passed"}
                      </span>
                    </div>
                    <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-xl">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] font-black uppercase tracking-wider text-amber-800">Cumulative Score</span>
                        <Percent className="h-4 w-4 text-amber-700" />
                      </div>
                      <span className="text-xl font-black text-slate-900 mt-1 block">{overallPct}%</span>
                      <span className="text-[10px] text-amber-800 font-medium">
                        {totalMarks.toFixed(0)} / {totalMaxMarks.toFixed(0)} Total Marks
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* VIEW 1: ASSESSMENT RESULTS & SCORECARD (EXAM-WISE) */}
              {examSubTab === "results" && (
                <div className="space-y-4">
                  {/* Filter and search bar */}
                  {availableExamTypes.length > 0 && (
                    <div className="bg-white border border-slate-100 rounded-2xl p-3 shadow-card flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-extrabold uppercase text-slate-400 mr-1">Filter Test:</span>
                        <button
                          type="button"
                          onClick={() => setMarksTypeFilter("all")}
                          className={`px-2.5 py-1 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${marksTypeFilter === "all"
                            ? "bg-slate-900 text-white shadow-2xs ring-1 ring-slate-800"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            }`}
                        >
                          All ({displayMarks.length})
                        </button>
                        {availableExamTypes.map((t: string) => {
                          const count = displayMarks.filter((m: any) => m.exam_type === t).length;
                          return (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setMarksTypeFilter(t)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${marksTypeFilter === t
                                ? "bg-slate-900 text-white shadow-2xs ring-1 ring-slate-800"
                                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                }`}
                            >
                              {t} ({count})
                            </button>
                          );
                        })}
                      </div>

                      <div className="relative min-w-[200px] flex-1 sm:flex-initial">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                        <input
                          type="text"
                          placeholder="Search subject or test..."
                          value={marksSearchTerm}
                          onChange={(e) => setMarksSearchTerm(e.target.value)}
                          className="w-full pl-8 pr-3 py-1.5 text-xs bg-sunken border border-slate-200 inset-shadow-well rounded-lg text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-1 focus:ring-amber-500 focus:bg-white transition-all"
                        />
                      </div>
                    </div>
                  )}

                  {/* Exam-wise Grouped Cards */}
                  {examsLoading ? (
                    <div className="bg-white border border-slate-100 rounded-2xl p-10 text-center text-slate-400 font-bold shadow-card">
                      Loading evaluated test scores...
                    </div>
                  ) : availableExamTypes.length === 0 ? (
                    <div className="bg-white border border-slate-100 rounded-2xl p-10 text-center text-slate-400 shadow-card">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <BookOpen className="h-8 w-8 text-slate-300" />
                        <p className="font-bold text-slate-600 text-sm">No Test Marks Published Yet</p>
                        <p className="text-xs text-slate-400 max-w-md">
                          As your subject mentors evaluate your test papers, your marks, percentages, and feedback will be posted here in real-time.
                        </p>
                      </div>
                    </div>
                  ) : examGroups.length === 0 ? (
                    <div className="bg-white border border-slate-100 rounded-2xl p-10 text-center text-slate-500 text-xs shadow-card">
                      No test marks matching your current filter.{" "}
                      <button
                        type="button"
                        onClick={() => {
                          setMarksTypeFilter("all");
                          setMarksSearchTerm("");
                        }}
                        className="text-amber-600 underline font-bold cursor-pointer"
                      >
                        Reset filters
                      </button>
                    </div>
                  ) : (
                    examGroups.map((group: any) => {
                      return (
                        <div
                          key={group.type}
                          className="bg-white border border-slate-100 rounded-2xl shadow-card overflow-hidden transition-all hover:border-slate-300"
                        >
                          {/* Group Header */}
                          <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-50 via-amber-50/20 to-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <div className="h-10 w-10 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center font-black text-xs shadow-xs uppercase">
                                {group.type.slice(0, 4)}
                              </div>
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className="text-sm font-black text-slate-900 tracking-tight">{group.type}</h3>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-slate-100 text-slate-900 border border-slate-200">
                                    {group.evalCount} / {group.totalSubjects} Evaluated
                                  </span>
                                  {group.pct !== null && (
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${parseFloat(group.pct) >= 75
                                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                        : parseFloat(group.pct) >= 40
                                          ? "bg-amber-50 text-amber-800 border border-amber-200"
                                          : "bg-rose-50 text-rose-700 border border-rose-200"
                                        }`}
                                    >
                                      Avg {group.pct}%
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 font-medium mt-0.5 flex items-center gap-2 flex-wrap">
                                  {group.dateRangeStr && <span>{group.dateRangeStr}</span>}
                                  {group.arrearCount > 0 && (
                                    <span className="text-rose-500 font-bold">• {group.arrearCount} Needs Attention</span>
                                  )}
                                  {group.arrearCount === 0 && group.evalCount > 0 && (
                                    <span className="text-emerald-600 font-bold">• All Cleared</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Group Score Metrics */}
                            {group.maxTotal > 0 && (
                              <div className="flex items-center gap-3 bg-white px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs shadow-2xs">
                                <div className="text-right">
                                  <div className="text-[9px] font-black uppercase text-slate-400">Total Scored</div>
                                  <div className="font-mono font-black text-slate-900">
                                    {group.scoreTotal.toFixed(0)} / {group.maxTotal.toFixed(0)}
                                  </div>
                                </div>
                                <div className="h-6 w-px bg-slate-200" />
                                <div className="text-right">
                                  <div className="text-[9px] font-black uppercase text-slate-400">Pass Rate</div>
                                  <div
                                    className={`font-mono font-black ${group.arrearCount === 0 ? "text-emerald-600" : "text-amber-600"
                                      }`}
                                  >
                                    {group.evalCount > 0 ? `${group.passCount}/${group.evalCount}` : "—"}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Group Subject Scorecards Table */}
                          <div className="overflow-x-auto scroll-touch">
                            <Table className="w-full border-collapse text-left text-xs min-w-[700px]">
                              <TableHeader>
                                <TableRow className="bg-sunken border-b border-slate-200 text-slate-500 font-bold uppercase text-[9px] whitespace-nowrap">
                                  <TableHead className="p-3">Subject Details</TableHead>
                                  <TableHead className="p-3">Test Date & Time</TableHead>
                                  <TableHead className="p-3 text-center">Marks Scored</TableHead>
                                  <TableHead className="p-3 text-center">Score %</TableHead>
                                  <TableHead className="p-3 text-center">Grade</TableHead>
                                  <TableHead className="p-3 text-center">Status</TableHead>
                                  <TableHead className="p-3">Evaluator & Remarks</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody className="divide-y divide-slate-100 bg-white font-medium">
                                {/* 1. Evaluated Marks */}
                                {group.typeMarks.map((m: any, idx: number) => {
                                  const isAbs = Boolean(m.is_absent);
                                  const marksNum =
                                    m.marks_obtained !== null && m.marks_obtained !== undefined
                                      ? parseFloat(m.marks_obtained)
                                      : null;
                                  const maxM = parseFloat(m.max_marks || 50);
                                  const passM = parseFloat(m.passing_marks || (maxM * 0.4) || 20);
                                  const pct = marksNum !== null && maxM > 0 ? Math.round((marksNum / maxM) * 100) : 0;
                                  const isPass = marksNum !== null && marksNum >= passM;

                                  return (
                                    <tr key={m.id || `mark-${idx}`} className="hover:bg-slate-50/60 transition-colors">
                                      <td className="p-3">
                                        <div className="font-extrabold text-slate-900">{m.subject_name}</div>
                                        {m.subject_code && (
                                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">{m.subject_code}</div>
                                        )}
                                      </td>
                                      <td className="p-3 text-slate-700 font-bold whitespace-nowrap">
                                        {m.exam_date}
                                        <div className="text-[10px] text-slate-400 font-normal">{getExamTimeRange(m)}</div>
                                      </td>
                                      <td className="p-3 text-center font-extrabold">
                                        {isAbs ? (
                                          <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-600 font-mono text-[11px] font-black">
                                            ABSENT
                                          </span>
                                        ) : marksNum !== null ? (
                                          <div className="inline-flex items-baseline gap-1 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-lg">
                                            <span
                                              className={`font-mono text-sm font-black ${isPass ? "text-slate-900" : "text-rose-600"
                                                }`}
                                            >
                                              {marksNum}
                                            </span>
                                            <span className="text-slate-400 font-medium text-[10.5px]">/ {maxM}</span>
                                          </div>
                                        ) : (
                                          <span className="text-amber-600 italic text-[11px]">Pending evaluation</span>
                                        )}
                                      </td>
                                      <td className="p-3 text-center">
                                        {isAbs || marksNum === null ? (
                                          <span className="text-slate-400">—</span>
                                        ) : (
                                          <div className="flex flex-col items-center gap-1">
                                            <span className="font-black text-slate-800 text-[11px]">{pct}%</span>
                                            <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                              <div
                                                className={`h-full rounded-full transition-all ${pct >= 75
                                                  ? "bg-emerald-500"
                                                  : pct >= passM
                                                    ? "bg-amber-500"
                                                    : "bg-rose-500"
                                                  }`}
                                                style={{ width: `${Math.min(pct, 100)}%` }}
                                              />
                                            </div>
                                          </div>
                                        )}
                                      </td>
                                      <td className="p-3 text-center">
                                        <span
                                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${isAbs
                                            ? "bg-slate-100 text-slate-600"
                                            : m.grade === "O" || m.grade === "A+" || m.grade === "A"
                                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                              : m.grade === "B+" || m.grade === "B"
                                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                                : isPass
                                                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                                                  : "bg-rose-50 text-rose-700 border border-rose-200"
                                            }`}
                                        >
                                          {isAbs ? "AB" : m.grade || (isPass ? "PASS" : "RA")}
                                        </span>
                                      </td>
                                      <td className="p-3 text-center">
                                        <span
                                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[9.5px] font-black uppercase ${isAbs
                                            ? "bg-rose-50 text-rose-700 border border-rose-200"
                                            : isPass
                                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                              : "bg-rose-50 text-rose-700 border border-rose-200"
                                            }`}
                                        >
                                          {isAbs ? "Absent" : isPass ? "Passed" : "Re-Appear"}
                                        </span>
                                      </td>
                                      <td className="p-3 text-[11px] text-slate-600 max-w-[200px]">
                                        <div className="font-bold text-slate-800">{m.evaluated_by || "Subject Mentor"}</div>
                                        {m.remarks ? (
                                          <div className="text-slate-500 text-[10px] italic mt-0.5 line-clamp-2">{m.remarks}</div>
                                        ) : (
                                          <div className="text-slate-400 text-[10px] italic">Verified</div>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}

                                {/* 2. Scheduled Pending Exams */}
                                {group.pendingExams.map((ex: any, idx: number) => {
                                  const timelineStatus = getExamTimelineStatus(ex, examClockNow);
                                  return (
                                    <tr
                                      key={ex.id || `pending-${idx}`}
                                      className="hover:bg-amber-50/20 transition-colors bg-slate-50/40"
                                    >
                                      <td className="p-3">
                                        <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                                          <span>{ex.subject_name}</span>
                                        </div>
                                        {ex.subject_code && (
                                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">{ex.subject_code}</div>
                                        )}
                                      </td>
                                      <td className="p-3 text-slate-600 font-medium whitespace-nowrap">
                                        {ex.exam_date}
                                        <div className="text-[10px] text-slate-400 font-normal">{getExamTimeRange(ex)}</div>
                                      </td>
                                      <td className="p-3 text-center">
                                        <span className="text-amber-600 italic text-[11px] font-medium">
                                          Pending evaluation
                                        </span>
                                      </td>
                                      <td className="p-3 text-center text-slate-400">—</td>
                                      <td className="p-3 text-center">
                                        <span className={`px-2 py-0.5 rounded text-[9.5px] font-bold uppercase ${timelineStatus === "completed" ? "bg-slate-100 text-slate-500" : timelineStatus === "in_progress" ? "bg-emerald-50 text-emerald-700" : timelineStatus === "cancelled" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>
                                          {timelineStatus === "completed" ? "Concluded" : timelineStatus === "in_progress" ? "In Progress" : timelineStatus === "cancelled" ? "Cancelled" : "Scheduled"}
                                        </span>
                                      </td>
                                      <td className="p-3 text-center">
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9.5px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                                          Pending
                                        </span>
                                      </td>
                                      <td className="p-3 text-[11px] text-slate-400 italic">
                                        Awaiting faculty evaluation
                                      </td>
                                    </tr>
                                  );
                                })}
                              </TableBody>
                            </Table>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* VIEW 2: UPCOMING TESTS SCHEDULE */}
              {examSubTab === "schedule" && (() => {
                const examTableRows = (exams: any[], isPast: boolean) =>
                  exams.map((ex: any, idx: number) => {
                    return (
                      <tr key={ex.id || idx} className={`hover:bg-slate-50/60 transition-colors ${isPast ? "opacity-60" : ""}`}>
                        <td className="p-3">
                          <div className="flex flex-col gap-1">
                            <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-700 text-[10.5px] font-extrabold w-max">
                              {ex.exam_type}
                            </span>
                            {isPast && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-500 text-[8.5px] font-black uppercase w-max">
                                Completed
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="font-extrabold text-slate-900 truncate max-w-[240px]">{ex.subject_name}</div>
                          {ex.subject_code && (
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">{ex.subject_code}</div>
                          )}
                        </td>
                        <td className="p-3 text-slate-700 font-bold whitespace-nowrap">
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-1.5">
                              <Calendar className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                              <span>{ex.exam_date}</span>
                            </div>
                          </div>
                        </td>
                        <td className="p-3 text-slate-600">
                          <div className="flex items-center gap-1.5 text-[10.5px]">
                            <Clock className="h-3 w-3 text-slate-400 shrink-0" />
                            <span className="font-semibold text-slate-800">{getExamTimeRange(ex)}</span>
                          </div>
                        </td>
                        <td className="p-3">
                          <span className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded text-[10.5px] text-slate-700 font-bold">
                            Target: Out of {ex.max_marks || 50} Marks
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          {getExamTimelineStatus(ex, examClockNow) === "completed" ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-black uppercase">
                              <Check className="h-3 w-3" />
                              Concluded
                            </span>
                          ) : getExamTimelineStatus(ex, examClockNow) === "in_progress" ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-black uppercase">
                              <Clock className="h-3 w-3" />
                              In Progress
                            </span>
                          ) : getExamTimelineStatus(ex, examClockNow) === "cancelled" ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-black uppercase">
                              Cancelled
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-black uppercase">
                              <Clock className="h-3 w-3" />
                              Scheduled
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  });

                return (
                  <div className="space-y-4">
                    {/* Upcoming exams */}
                    <div className="bg-white border border-slate-100 rounded-2xl shadow-card overflow-hidden">
                      <div className="px-4 py-2.5 bg-amber-50/60 border-b border-amber-200 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black uppercase text-amber-700 tracking-wider">Upcoming Scheduled Tests</span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 text-[9px] font-black">{upcomingExams.length}</span>
                        </div>
                        <span className="text-[11px] text-amber-600 font-bold">Prepare well for your assessments!</span>
                      </div>
                      <div className="overflow-x-auto scroll-touch">
                        <Table className="w-full border-collapse text-left text-xs min-w-[650px]">
                          <TableHeader>
                            <TableRow className="bg-sunken border-b border-slate-200 text-slate-500 font-bold uppercase text-[9px] whitespace-nowrap">
                              <TableHead className="p-3">Exam / Assessment</TableHead>
                              <TableHead className="p-3">Subject Details</TableHead>
                              <TableHead className="p-3">Exam Date</TableHead>
                              <TableHead className="p-3">Session & Timings</TableHead>
                              <TableHead className="p-3">Total Marks</TableHead>
                              <TableHead className="p-3 text-center">Status</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody className="divide-y divide-slate-100 bg-white font-medium">
                            {examsLoading ? (
                              <TableRow>
                                <TableCell colSpan={6} className="p-8 text-center text-slate-400 font-bold">
                                  Loading your assessment schedule...
                                </TableCell>
                              </TableRow>
                            ) : upcomingExams.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={6} className="p-8 text-center text-slate-400 italic">
                                  No upcoming examination schedules published for your enrolled courses.
                                </TableCell>
                              </TableRow>
                            ) : examTableRows(upcomingExams, false)}
                          </TableBody>
                        </Table>
                      </div>
                    </div>

                    {/* Past exams — only shown if any exist */}
                    {pastExams.length > 0 && (
                      <div className="bg-white border border-slate-100 rounded-2xl shadow-card overflow-hidden">
                        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
                          <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Past Tests & Examinations</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[9px] font-black">{pastExams.length}</span>
                        </div>
                        <div className="overflow-x-auto scroll-touch">
                          <Table className="w-full border-collapse text-left text-xs min-w-[650px]">
                            <TableHeader>
                              <TableRow className="bg-sunken border-b border-slate-200 text-slate-500 font-bold uppercase text-[9px] whitespace-nowrap">
                                <TableHead className="p-3">Exam / Assessment</TableHead>
                                <TableHead className="p-3">Subject Details</TableHead>
                                <TableHead className="p-3">Exam Date</TableHead>
                                <TableHead className="p-3">Session & Timings</TableHead>
                                <TableHead className="p-3">Total Marks</TableHead>
                                <TableHead className="p-3 text-center">Status</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody className="divide-y divide-slate-100 bg-white font-medium">
                              {examTableRows(pastExams, true)}
                            </TableBody>
                          </Table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          );
        })()}

        {/* Tab 6: Subject Materials (Unit-wise Study Hub) */}
        {(activeTab === "materials" || activeTab === "library") && (
          <div className="space-y-6 animate-fadeIn">
            {/* Subject Selector & Header */}
            <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="h-8 w-8 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-amber-500 shrink-0">
                      <BookOpen className="h-4 w-4" />
                    </div>
                    <h2 className="text-base font-black text-slate-900 tracking-tight">
                      Subject Materials & Unit-wise Study Hub
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/60 text-[9px] font-black uppercase">
                      Curriculum Notes & PPTs
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 font-semibold mt-1">
                    Access verified unit-wise lecture notes, PPT presentations, question banks, and reference guides uploaded by course faculty.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => materialsQuery.refetch()}
                    className="p-2 rounded-xl bg-sunken hover:bg-white border border-slate-200 inset-shadow-well text-slate-600 cursor-pointer shadow-2xs transition-colors"
                    title="Refresh Materials"
                  >
                    <RefreshCw className={`h-4 w-4 ${materialsLoading ? "animate-spin text-amber-600" : ""}`} />
                  </button>
                </div>
              </div>

              {/* Enrolled Subject Selector Pills */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] text-slate-400 font-black uppercase tracking-wider block">
                    Select Course Subject ({studentSubjects.length || 1})
                  </label>
                  <span className="text-[10px] text-slate-500 font-bold">
                    {studentClassDetails.sem} • {studentClassDetails.year}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {studentSubjects.map((subj) => {
                    const isSelected = selectedMaterialSubject.toLowerCase().trim() === subj.name.toLowerCase().trim();
                    return (
                      <button
                        key={subj.id || subj.name}
                        type="button"
                        onClick={() => setSelectedMaterialSubject(subj.name)}
                        className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 border shadow-xs ${isSelected
                          ? "bg-slate-900 border-slate-900 text-white ring-2 ring-amber-500/40 scale-105"
                          : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                          }`}
                      >
                        <GraduationCap className={`h-3.5 w-3.5 shrink-0 ${isSelected ? "text-amber-400" : "text-slate-400"}`} />
                        <span>{subj.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Unit Tabs & Filters Bar */}
            <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Unit 1 to 5 Filter Tabs */}
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/80 p-1 rounded-xl border border-slate-200/60">
                  <button
                    type="button"
                    onClick={() => setSelectedMaterialUnit("all")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${selectedMaterialUnit === "all"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-900"
                      }`}
                  >
                    All Units
                  </button>
                  {[1, 2, 3, 4, 5].map((unitNum) => (
                    <button
                      key={`unit_tab_${unitNum}`}
                      type="button"
                      onClick={() => setSelectedMaterialUnit(unitNum)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${selectedMaterialUnit === unitNum
                        ? "bg-slate-900 text-white shadow-xs"
                        : "text-slate-500 hover:text-slate-900"
                        }`}
                    >
                      Unit {unitNum}
                    </button>
                  ))}
                </div>

                {/* Search Bar */}
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search topics, unit notes..."
                    value={materialSearchQuery}
                    onChange={(e) => setMaterialSearchQuery(e.target.value)}
                    className="w-full pl-8.5 pr-4 py-2 border border-slate-200 inset-shadow-well rounded-xl bg-sunken focus:bg-white text-xs outline-none focus:ring-1 focus:ring-amber-500 font-bold placeholder-slate-400"
                  />
                </div>
              </div>

              {/* Material Type Pills */}
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wider mr-1">Filter Type:</span>
                {[
                  { id: "all", label: "All Formats" },
                  { id: "notes", label: "PDF Notes" },
                  { id: "ppt", label: "Slides (PPT)" },
                  { id: "question_bank", label: "Question Banks" }
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setMaterialTypeFilter(t.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer border ${materialTypeFilter === t.id
                      ? "bg-amber-50 border-amber-200 text-amber-700"
                      : "bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100"
                      }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Materials Grid List */}
            {(() => {
              const filteredList = (materialsList || []).filter((item) => {
                const itemSubject = String(item.subject || "");
                const selectedSubject = String(selectedMaterialSubject || "");
                const matchesSubject = itemSubject.toLowerCase().trim() === selectedSubject.toLowerCase().trim() || isSubjectNameMatch(itemSubject, selectedSubject);
                const itemUnit = item.unit_number === null || item.unit_number === undefined || String(item.unit_number).trim() === ""
                  ? NaN
                  : Number(item.unit_number);
                const matchesUnit = selectedMaterialUnit === "all" || (Number.isFinite(itemUnit) && itemUnit === Number(selectedMaterialUnit));
                const matchesType = materialTypeFilter === "all" || String(item.material_type || "") === materialTypeFilter;
                const query = String(materialSearchQuery || "").trim().toLowerCase();
                const matchesSearch =
                  !query ||
                  String(item.title || "").toLowerCase().includes(query) ||
                  String(item.description || "").toLowerCase().includes(query) ||
                  String(item.uploaded_by || "").toLowerCase().includes(query);

                return matchesSubject && matchesUnit && matchesType && matchesSearch;
              });

              if (materialsLoading) {
                return (
                  <div className="py-20 text-center text-sm font-bold text-slate-400 flex flex-col items-center justify-center gap-3">
                    <Loader2 className="h-7 w-7 text-amber-600 animate-spin" />
                    <span>Loading subject study materials...</span>
                  </div>
                );
              }

              if (filteredList.length === 0) {
                return (
                  <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-12 text-center space-y-3">
                    <div className="h-12 w-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                      <BookOpen className="h-6 w-6" />
                    </div>
                    <h3 className="text-sm font-black text-slate-800">No Study Materials Found</h3>
                    <p className="text-xs text-slate-400 max-w-md mx-auto">
                      {selectedMaterialUnit !== "all"
                        ? `No uploads for Unit ${selectedMaterialUnit} in ${selectedMaterialSubject}. Try another unit or filter.`
                        : `No materials published for ${selectedMaterialSubject}. Check back soon.`}
                    </p>
                  </div>
                );
              }

              const totalMaterialsPages = Math.max(1, Math.ceil(filteredList.length / materialsPageSize));
              const safeMaterialsPage = Math.min(Math.max(1, materialsPage), totalMaterialsPages);
              const paginatedMaterials = filteredList.slice(
                (safeMaterialsPage - 1) * materialsPageSize,
                safeMaterialsPage * materialsPageSize
              );

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {paginatedMaterials.map((mat) => {
                    const isPPT = mat.material_type === "ppt";
                    const isQuestionBank = mat.material_type === "question_bank";
                    const formattedDate = mat.created_at ? parseDbDate(mat.created_at).toLocaleDateString() : "Active Semester";

                    return (
                      <div
                        key={mat.id}
                        className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card hover:shadow-card-lg hover:border-amber-400/40 transition-all flex flex-col justify-between space-y-4 group"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <span className="px-2.5 py-1 rounded-xl bg-slate-900 text-white font-black text-[10px] uppercase tracking-wider shadow-2xs">
                                Unit {mat.unit_number}
                              </span>
                              <span className={`px-2.5 py-1 rounded-xl text-[9.5px] font-black uppercase tracking-wider border ${isPPT
                                ? "bg-amber-50 text-amber-800 border-amber-200"
                                : isQuestionBank
                                  ? "bg-amber-50 text-amber-800 border-amber-200"
                                  : "bg-amber-50 text-amber-800 border-amber-200"
                                }`}>
                                {isPPT ? "Lecture PPT" : isQuestionBank ? "Question Bank" : "PDF Notes"}
                              </span>
                            </div>

                            <span className="text-[10px] font-bold text-slate-400">
                              {mat.file_size || "2.4 MB"}
                            </span>
                          </div>

                          <div>
                            <h3 className="text-sm font-black text-slate-900 group-hover:text-amber-500 transition-colors leading-snug">
                              {mat.title}
                            </h3>
                            {mat.description && (
                              <p className="text-xs text-slate-500 font-medium leading-relaxed mt-1.5 line-clamp-3">
                                {mat.description}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <span className="text-[10px] text-slate-400 font-bold block truncate">
                              Faculty: <strong className="text-slate-700">{mat.uploaded_by || "Course Mentor"}</strong>
                            </span>
                            <span className="text-[9px] text-slate-400 font-medium block">
                              Published: {formattedDate}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (mat.file_url || mat.external_url) {
                                  window.open(mat.file_url || mat.external_url, "_blank");
                                } else {
                                  toast(`Downloading "${mat.title}" (${mat.file_size || "PDF"})`, "success");
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white border border-white/10 text-xs font-bold shadow-xs cursor-pointer transition-all hover:scale-105"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>Download</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {filteredList.length > 0 && (
                  <div className="pt-2 border-t border-slate-100">
                    <Pagination
                      currentPage={safeMaterialsPage}
                      totalItems={filteredList.length}
                      pageSize={materialsPageSize}
                      onPageChange={setMaterialsPage}
                      onPageSizeChange={(newSize) => {
                        setMaterialsPageSize(newSize);
                        setMaterialsPage(1);
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })()}
          </div>
        )}

        {/* Tab 7: Fees & Dues (Real Data) */}
        {activeTab === "fees" && (() => {
          const fmtR = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 0 });

          if (feeLoading && !feeData) return <div className="py-16 text-center text-sm text-slate-400">Loading your fee details…</div>;

          if (!feeData) return (
            <div className="bg-white border border-slate-100 rounded-2xl p-6 space-y-4 shadow-card font-sans">
              <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Fees & Online Payments</h2>
              <p className="text-[11px] text-slate-400 mt-1">Could not load fee data. Try refreshing.</p>
              <button onClick={() => feeQuery.refetch()} className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer transition-colors">Retry</button>
            </div>
          );

          const { fees, payments, stats } = feeData;
          const safePayUrl = (raw?: string | null): string => {
            const v = String(raw ?? "").trim();
            if (!v) return "";
            try {
              const u = new URL(v);
              return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
            } catch {
              return "";
            }
          };
          const campusPayLink = safePayUrl(feeData.collegePayLink);
          const studentRegNo = String(feeData.student?.register_number || currentStudent?.register_number || "").trim();
          const hasExternalPayLink = Boolean(campusPayLink) || fees.some((f: any) => Boolean(safePayUrl(f.pay_link)));

          return (
            <div className="space-y-5 font-sans">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { label: "Total Fees", value: fmtR(stats.totalFees), color: "text-slate-800", bg: "bg-slate-50" },
                  { label: "Paid", value: fmtR(stats.totalPaid), color: "text-emerald-700", bg: "bg-slate-50" },
                  { label: "Due", value: fmtR(stats.totalOutstanding), color: "text-slate-500", bg: "bg-slate-50" },
                  { label: "Status", value: pendingFeeCount > 0 ? `${pendingFeeCount} Pending` : "All Clear", color: pendingFeeCount > 0 ? "text-amber-700" : "text-emerald-700", bg: "bg-slate-50" },
                ].map(({ label, value, color, bg }) => (
                  <div key={label} className={`rounded-xl p-3.5 border border-slate-100 ${bg}`}>
                    <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">{label}</p>
                    <p className={`text-base font-extrabold mt-1 ${color}`}>{value}</p>
                  </div>
                ))}
              </div>

              <div className="bg-white border border-slate-100 rounded-2xl p-5 space-y-3 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider">Fee Breakdown</h3>
                  <div className="flex items-center gap-2">
                    {hasExternalPayLink && studentRegNo && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(studentRegNo).then(
                            () => toast("Registration number copied.", "success"),
                            () => toast(`Reg No: ${studentRegNo}`, "info")
                          );
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="Copy registration number for online payment"
                      >
                        <span className="text-slate-400">Reg No:</span>
                        <span className="font-mono text-slate-900">{studentRegNo}</span>
                        <Copy className="h-3 w-3 text-slate-400" />
                      </button>
                    )}
                    <button onClick={() => feeQuery.refetch()} className="p-1.5 rounded-xl border border-slate-200 text-slate-400 hover:text-amber-600 cursor-pointer transition-colors"><RefreshCw className="h-3 w-3" /></button>
                  </div>
                </div>
                {fees.map((fee: any) => {
                  const effectivePayLink = safePayUrl(fee.pay_link) || campusPayLink;
                  return (
                  <div key={fee.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-slate-100 bg-slate-50/50 gap-3">
                    <div className="space-y-0.5">
                      <h4 className="text-xs font-extrabold text-slate-800">{fee.term_name}</h4>
                      <div className="flex items-center gap-3 text-[10px] text-slate-400 font-bold">
                        <span>Total: <span className="text-slate-700">{fmtR(fee.amount)}</span></span>
                        <span>•</span>
                        <span>Paid: <span className="text-slate-800">{fmtR(fee.paid_amount)}</span></span>
                        {fee.due_date && <><span>•</span><span>Due: <span className="font-mono text-slate-600">{fee.due_date}</span></span></>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                      {fee.status === "paid" ? (
                        <span className="px-3 py-1 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Paid</span>
                      ) : (
                        <>
                          {fee.status === "partial" && <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">Partial</span>}
                          {effectivePayLink ? (
                            <a
                              href={effectivePayLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="py-2 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-extrabold shadow-xs transition-all cursor-pointer inline-flex items-center gap-1.5 text-center"
                            >
                              Pay Now <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setFeePayModal(fee);
                                setFeePayAmount(String(fee.amount - fee.paid_amount));
                                setFeePaySuccess(null);
                              }}
                              className="py-2 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-extrabold shadow-xs transition-all cursor-pointer inline-block text-center"
                            >
                              Pay Now
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  );
                })}
                {fees.length === 0 && <p className="text-xs text-slate-400 text-center py-6">No fee records found.</p>}
              </div>

              {payments.length > 0 && (
                <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card">
                  <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-4">Payment History</h3>
                  <div className="space-y-2">
                    {[...payments].sort((a: any, b: any) => new Date(b.payment_date).getTime() - new Date(a.payment_date).getTime()).map((p: any) => (
                      <div key={p.id} className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                        <div>
                          <p className="font-bold text-slate-700">{p.receipt_no}</p>
                          <p className="text-[10px] text-slate-400 font-mono mt-0.5">{p.reference_no}</p>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[9px] font-bold capitalize">{p.payment_method}</span>
                        <div className="text-right">
                          <p className="font-extrabold text-slate-800">{fmtR(p.amount)}</p>
                          <p className="text-[10px] text-slate-400">{new Date(p.payment_date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {feePayModal && (
                <Dialog
                  open={true}
                  onOpenChange={(next) => { if (!next) setFeePayModal(null); }}
                  ariaLabel="Pay fee online"
                  overlayClassName="bg-slate-950/60 backdrop-blur-sm"
                  panelClassName="max-w-md max-h-[90vh] p-6 space-y-0"
                >
                  {feePaySuccess ? (
                    <div className="text-center space-y-4">
                      <div className="h-14 w-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                        <CheckCircle2 className="h-8 w-8 text-emerald-600" />
                      </div>
                      <h3 className="text-lg font-extrabold text-slate-800">Payment Successful!</h3>
                      <p className="text-sm text-slate-500">Receipt No: <span className="font-bold text-slate-900">{feePaySuccess}</span></p>
                      <button onClick={() => setFeePayModal(null)} className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer transition-colors">Close</button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between mb-5">
                        <div>
                          <h3 className="text-base font-extrabold text-slate-800">Pay Fee Online</h3>
                          <p className="text-xs text-slate-500 mt-0.5">{feePayModal.term_name}</p>
                        </div>
                        <button onClick={() => setFeePayModal(null)} aria-label="Close payment dialog" className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center cursor-pointer hover:bg-slate-200"><X className="h-4 w-4 text-slate-500" /></button>
                      </div>
                      <div className="space-y-4">
                        <div className="flex justify-between text-sm p-3 rounded-xl bg-slate-50 border border-slate-100">
                          <span className="font-semibold text-slate-600">Outstanding Balance</span>
                          <span className="font-extrabold text-slate-900">{"₹" + (feePayModal.amount - feePayModal.paid_amount).toLocaleString("en-IN")}</span>
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-600 block mb-1">Amount (₹)</label>
                          <input aria-label="Amount (₹)" type="number" value={feePayAmount} onChange={e => setFeePayAmount(e.target.value)} max={feePayModal.amount - feePayModal.paid_amount} placeholder="Enter amount" className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-sunken inset-shadow-well text-sm font-medium focus:outline-none focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500" />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-slate-600 block mb-1">Payment Method</label>
                          <div className="grid grid-cols-2 gap-2">
                            {["online", "card"].map(m => (
                              <button key={m} type="button" onClick={() => setFeePayMethod(m)} className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border capitalize ${feePayMethod === m ? "bg-slate-900 text-white border-slate-900 shadow-xs" : "bg-sunken text-slate-600 border-slate-200 inset-shadow-well hover:bg-white"}`}>{m === "online" ? "UPI / Net Banking" : "Card Payment"}</button>
                            ))}
                          </div>
                        </div>
                        <div className="flex gap-3 pt-1">
                          <button onClick={() => setFeePayModal(null)} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-600 cursor-pointer hover:bg-slate-50">Cancel</button>
                          <button onClick={handleFeePayment} disabled={!feePayAmount || feePaySubmitting} className="flex-1 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold cursor-pointer disabled:opacity-50">
                            {feePaySubmitting ? "Processing…" : "Confirm Payment"}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </Dialog>
              )}
            </div>
          );
        })()}

        {/* Student Tracker / Skill Development Tab */}
        {activeTab === "tracker" && (() => {
          // Helper to calculate task stats and new indicator for any subject
          const getSubjectTaskStats = (subjName: string) => {
            const targetSubj = String(subjName || "").toLowerCase().trim();
            const matchingTasks = (weeklyTasks || []).filter(task =>
              matchesStudentTaskCohort(task.class_group) &&
              String(task.subject || "").toLowerCase().trim() === targetSubj
            );

            const entries = (studentTracker || []).filter(
              e =>
                e.student_id === currentStudent?.id &&
                (!e.class_group || matchesStudentTaskCohort(e.class_group)) &&
                String(e.subject || "").toLowerCase().trim() === targetSubj
            );

            const submittedCount = matchingTasks.filter(t => entries.some(e =>
              Number(e.week_number) === Number(t.week_number) && isSkillEntryCompleted(e)
            )).length;
            const gradedEntries = entries.filter(e => isSkillEntryGraded(e));
            const numericGradedEntries = entries.filter(e => hasRecordedNumber(e.marks));
            const pendingCount = matchingTasks.filter(t => recentPendingSkillTasks.some(pending => pending.id === t.id)).length;

            const hasNew = matchingTasks.some(t => {
              const entry = entries.find(e => Number(e.week_number) === Number(t.week_number));
              if (isSkillEntryCompleted(entry)) return false;
              if (!t.created_at) return true;
              const tDate = parseDbDate(t.created_at);
              const diffDays = (new Date().getTime() - tDate.getTime()) / (1000 * 3600 * 24);
              return diffDays <= 7;
            });

            const totalMarks = numericGradedEntries.reduce((sum, e) => sum + Number(e.marks), 0);
            const avgScore = numericGradedEntries.length > 0 ? (totalMarks / numericGradedEntries.length).toFixed(1) : null;

            return {
              totalAssigned: matchingTasks.length,
              submittedCount,
              gradedCount: gradedEntries.length,
              pendingCount,
              hasNew,
              avgScore
            };
          };

          const activeSubjectStats = getSubjectTaskStats(studentTrackerSubject);

          const isSubjMatch = (s1?: string, s2?: string) => {
            if (!s1 || !s2) return false;
            return isSubjectNameMatch(s1, s2) || s1.toLowerCase().trim() === s2.toLowerCase().trim();
          };

          const isCgMatch = (taskCg?: string, studentCg?: string, studentDept?: string) => {
            if (!taskCg) return true;
            if (!studentCg && !studentDept) return true;
            const targetSection = resolveRecordSection({ class_group: taskCg });
            const currentSection = resolveRecordSection(currentStudent);
            if (targetSection && targetSection !== currentSection) return false;
            if (studentCg && (
              isCohortMatching(taskCg, studentCg, coursesList, subjectsList) ||
              isCohortMatch(taskCg, studentCg) ||
              taskCg.toLowerCase().trim() === studentCg.toLowerCase().trim()
            )) {
              return true;
            }
            if (studentDept) {
              const dNorm = studentDept.toLowerCase().trim();
              const cgNorm = taskCg.toLowerCase().trim();
              if (cgNorm.includes(dNorm) || dNorm.includes(cgNorm)) return true;
            }
            return false;
          };

          const studentAcadSubjects = studentSubjects.filter(s => !isSkillSubject(s));
          const availableAcadSubjects = studentAcadSubjects;
          const activeAcadSubjName = studentAcadSubject || availableAcadSubjects[0]?.name || "";
          const studentEmail = (currentStudent?.email || "").toLowerCase().trim();
          const studentId = (currentStudent?.id || "").toLowerCase().trim();
          const visibleWeeks = (weeks: number[]) => [...new Set(weeks.filter(week => Number.isInteger(week) && week > 0))].sort((a, b) => a - b);
          const academicWeeks = visibleWeeks([
            ...(weeklyAcademicTasks || []).filter(task =>
              isCgMatch(task.class_group, currentStudent?.classGroup, currentStudent?.department) &&
              isSubjMatch(task.subject, activeAcadSubjName)
            ).map(task => Number(task.week_number)),
            ...(studentAcademicTracker || []).filter(entry =>
              ((entry.student_email && entry.student_email.toLowerCase().trim() === studentEmail) ||
                (entry.student_id && entry.student_id.toLowerCase().trim() === studentId)) &&
              isSubjMatch(entry.subject, activeAcadSubjName)
            ).map(entry => Number(entry.week_number))
          ]);
          const isExactSubj = (s1?: string, s2?: string) => {
            if (!s1 || !s2) return false;
            return s1.toLowerCase().trim() === s2.toLowerCase().trim();
          };
          const skillWeeks = visibleWeeks([
            ...(weeklyTasks || []).filter(task =>
              matchesStudentTaskCohort(task.class_group) &&
              isExactSubj(task.subject, studentTrackerSubject)
            ).map(task => Number(task.week_number)),
            ...(studentTracker || []).filter(entry =>
              entry.student_id === currentStudent?.id &&
              (!entry.class_group || matchesStudentTaskCohort(entry.class_group)) &&
              isExactSubj(entry.subject, studentTrackerSubject)
            ).map(entry => Number(entry.week_number))
          ]);

          // Academic stats for student
          const getAcadSubjectStats = (subjName: string) => {
            const matchingTasks = (weeklyAcademicTasks || []).filter(task =>
              isCgMatch(task.class_group, currentStudent?.classGroup, currentStudent?.department) &&
              isSubjMatch(task.subject, subjName)
            );

            const studentEmail = (currentStudent?.email || "").toLowerCase().trim();
            const studentId = (currentStudent?.id || "").toLowerCase().trim();
            const entries = (studentAcademicTracker || []).filter(
              e => ((e.student_email && e.student_email.toLowerCase().trim() === studentEmail) ||
                (e.student_id && e.student_id.toLowerCase().trim() === studentId)) &&
                isSubjMatch(e.subject, subjName)
            );

            const evaluatedEntries = entries.filter(e =>
              hasRecordedNumber(e.total_marks) || hasRecordedNumber(e.quiz_marks) || hasRecordedNumber(e.assessment_marks) || hasRecordedNumber(e.assignment_marks)
            );
            const totalScoreSum = evaluatedEntries.reduce((sum, e) => {
              if (hasRecordedNumber(e.total_marks)) return sum + Number(e.total_marks);
              return sum + (Number(e.quiz_marks) || 0) + (Number(e.assessment_marks) || 0) + (Number(e.assignment_marks) || 0);
            }, 0);
            const avgPct = evaluatedEntries.length > 0
              ? Math.round((totalScoreSum / (evaluatedEntries.length * ACADEMIC_WEEK_MAX_MARKS)) * 100)
              : null;

            return {
              totalAssigned: matchingTasks.length,
              evaluatedCount: evaluatedEntries.length,
              totalScoreSum,
              avgPct
            };
          };

          return (
            <div className="space-y-6 font-sans">
              {/* Category Switcher: Slim underline tabs */}
              <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 overflow-x-auto no-scrollbar">
                {[
                  { id: "academic" as const, label: "Academic Subjects", icon: BookOpen },
                  { id: "skill" as const, label: "Skill Development Tasks", icon: GraduationCap },
                  { id: "assessment" as const, label: "Skill - Assessment", icon: FileText },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = studentTrackerCategory === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStudentTrackerCategory(tab.id)}
                      className={`relative px-3.5 py-2.5 text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap border-b-2 -mb-px ${
                        active
                          ? "border-slate-900 text-slate-900"
                          : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? "text-amber-600" : "text-slate-400"}`} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* ────────────────────────────────────────────────────────────────────────── */}
              {/* SUB-VIEW 1: ACADEMIC WEEKLY TASKS & 3-COMPONENT EVALUATIONS                */}
              {/* ────────────────────────────────────────────────────────────────────────── */}
              {studentTrackerCategory === "academic" && (
                <div className="space-y-6 animate-fadeIn">
                  {/* Subject Selector Bar */}
                  <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wider block">
                        Select Academic Course
                      </label>
                      <span className="text-[10px] text-slate-400 font-bold font-mono">
                        User: {currentStudent?.email}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {availableAcadSubjects.map(sub => {
                        const isSelected = activeAcadSubjName.toLowerCase().trim() === sub.name.toLowerCase().trim();
                        const stats = getAcadSubjectStats(sub.name);

                        return (
                          <button
                            key={sub.id || sub.name}
                            type="button"
                            onClick={() => setStudentAcadSubject(sub.name)}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 border ${isSelected
                              ? "bg-slate-900 border-slate-900 text-white shadow-xs"
                              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                              }`}
                          >
                            <BookOpen className={`h-3.5 w-3.5 ${isSelected ? "text-white" : "text-slate-400"}`} />
                            <span>{sub.name}</span>
                          </button>
                        );
                      })}
                      {availableAcadSubjects.length === 0 && (
                        <p className="text-xs text-slate-400 italic py-2">No academic courses enrolled in this semester.</p>
                      )}
                    </div>
                  </div>



                  {/* Academic tasks and saved marks for the selected subject */}
                  <div className="space-y-4">
                    {academicWeeks.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">No academic tasks or marks for this subject.</p>}
                    {academicWeeks.map(wk => {
                      const task = (weeklyAcademicTasks || []).find(
                        t => isCgMatch(t.class_group, currentStudent?.classGroup, currentStudent?.department) &&
                          isSubjMatch(t.subject, activeAcadSubjName) &&
                          Number(t.week_number) === Number(wk)
                      );

                      const studentEmail = (currentStudent?.email || "").toLowerCase().trim();
                      const studentId = (currentStudent?.id || "").toLowerCase().trim();
                      const entry = (studentAcademicTracker || []).find(
                        e => ((e.student_email && e.student_email.toLowerCase().trim() === studentEmail) ||
                          (e.student_id && e.student_id.toLowerCase().trim() === studentId)) &&
                          isSubjMatch(e.subject, activeAcadSubjName) &&
                          Number(e.week_number) === Number(wk)
                      );

                      const qMarks = entry?.quiz_marks;
                      const asMarks = entry?.assessment_marks;
                      const agMarks = entry?.assignment_marks;
                      const totalMarks = hasRecordedNumber(entry?.total_marks)
                        ? Number(entry?.total_marks)
                        : ((hasRecordedNumber(qMarks) || hasRecordedNumber(asMarks) || hasRecordedNumber(agMarks))
                          ? ((Number(qMarks) || 0) + (Number(asMarks) || 0) + (Number(agMarks) || 0))
                          : null);

                      const isEvaluated = hasRecordedNumber(totalMarks);
                      const isSubmitted = !!entry?.submission_url && String(entry.submission_url).trim().length > 0;

                      return (
                        <div
                          key={`acad_wk_${wk}`}
                          id={`acad-task-week-${wk}`}
                          className={`bg-white border rounded-xl p-5 shadow-card space-y-4 hover:shadow-card transition-all duration-300 scroll-mt-24 ${highlightedWeek === wk
                            ? "border-amber-500 ring-4 ring-amber-500/20 shadow-md scale-[1.01]"
                            : "border-slate-200"
                            }`}
                        >
                          {/* Week Card Header */}
                          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-3">
                              <span className="h-7 w-7 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 font-black text-xs flex items-center justify-center shrink-0 font-mono">
                                W{wk}
                              </span>
                              <div>
                                <h4 className="text-xs font-black text-slate-800 uppercase tracking-wide flex items-center gap-2">
                                  Week {wk} Academic Evaluation
                                  {(() => {
                                    if (!task) return null;
                                    const targetTaskDate = task.task_date || task.created_at?.slice(0, 10);
                                    const stAttLogs = (myAttendance || []).filter(a => {
                                      const slot = (slots || []).find(sl => sl.id === a.slotId);
                                      const subj = a.coveredSubject || slot?.course || "";
                                      return isSubjectNameMatch(subj, activeAcadSubjName);
                                    });
                                    const exactDateLog = targetTaskDate ? stAttLogs.find(a => a.dateStr === targetTaskDate) : null;
                                    const sortedLogs = [...stAttLogs].sort((a, b) => (b.dateStr || "").localeCompare(a.dateStr || ""));
                                    const effectiveLog = exactDateLog || sortedLogs[0];
                                    let liveAtt = "Present";
                                    if (effectiveLog) {
                                      const st = (effectiveLog.status || "").toLowerCase();
                                      liveAtt = st === "absent" ? "Absent" : st === "od" ? "OD" : "Present";
                                    } else if (entry?.attendance_status) {
                                      liveAtt = entry.attendance_status;
                                    }

                                    return (
                                      <span className={`px-2 py-0.5 rounded text-[8.5px] font-black uppercase border ${liveAtt === "Absent"
                                        ? "bg-rose-50 text-rose-700 border-rose-200"
                                        : liveAtt === "OD"
                                          ? "bg-blue-50 text-blue-700 border-blue-200"
                                          : liveAtt === "Present"
                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                            : "bg-slate-100 text-slate-500 border-slate-200"
                                        }`}>
                                        {liveAtt}
                                      </span>
                                    );
                                  })()}
                                </h4>
                              </div>
                            </div>

                            {/* Overall Score Badge */}
                            <div>
                              {isEvaluated ? (
                                <div className="flex items-center gap-2">
                                  <span className="text-[9px] text-slate-400 font-extrabold uppercase tracking-wide">Evaluated</span>
                                  <span className={`inline-flex items-center px-3 py-1 rounded-lg border text-xs font-black ${totalMarks! >= 24
                                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                    : totalMarks! >= 15
                                      ? "bg-amber-50 border-amber-200 text-amber-800"
                                      : "bg-rose-50 border-rose-200 text-rose-800"
                                    }`}>
                                    Total Score: {totalMarks} / 30
                                  </span>
                                </div>
                              ) : isSubmitted ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-xs font-bold">
                                  <CheckCircle className="h-3.5 w-3.5" />
                                  <span>Work Submitted (Awaiting Marks)</span>
                                </span>
                              ) : task ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-xs font-bold">
                                  <Clock className="h-3.5 w-3.5" />
                                  <span>Task Assigned</span>
                                </span>
                              ) : (
                                <span className="px-2.5 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-400 text-xs font-medium">
                                  No Task Guidelines
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Task Topics & Marks Grid */}
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                            {/* Left: Mentor Assigned Topics & Guidelines */}
                            <div className="space-y-3">
                              {task ? (
                                <>
                                  <div className="space-y-1">
                                    <span className="text-[9px] text-slate-400 font-extrabold uppercase tracking-wider block">
                                      Weekly Focus &amp; Overview
                                    </span>
                                    <p className="text-xs font-bold text-slate-800 leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100">
                                      {task.task_name}
                                    </p>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                                    {task.quiz_topic && (
                                      <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-xl space-y-1.5 shadow-2xs">
                                        <span className="text-[9.5px] font-black text-amber-800 uppercase block">Quiz Component</span>
                                        {task.quiz_topic.startsWith("http") ? (
                                          <a
                                            href={task.quiz_topic}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-900 bg-amber-100/90 px-2 py-0.5 rounded hover:bg-amber-200 transition-colors"
                                          >
                                            <span>Open Quiz</span>
                                            <ExternalLink className="h-3 w-3" />
                                          </a>
                                        ) : (
                                          <span className="font-bold text-slate-800 text-[11px] block">{task.quiz_topic === "Enabled" ? "Active (0–10)" : task.quiz_topic}</span>
                                        )}
                                      </div>
                                    )}
                                    {task.assessment_topic && (
                                      <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-xl space-y-1.5 shadow-2xs">
                                        <span className="text-[9.5px] font-black text-amber-800 uppercase block">Assessment Component</span>
                                        {task.assessment_topic.startsWith("http") ? (
                                          <a
                                            href={task.assessment_topic}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-900 bg-amber-50/90 px-2 py-0.5 rounded hover:bg-amber-100 transition-colors"
                                          >
                                            <span>Open Test Link</span>
                                            <ExternalLink className="h-3 w-3" />
                                          </a>
                                        ) : (
                                          <span className="font-bold text-slate-800 text-[11px] block">{task.assessment_topic === "Enabled" ? "Active (0–10)" : task.assessment_topic}</span>
                                        )}
                                      </div>
                                    )}
                                    {task.assignment_topic && (
                                      <div className="p-2.5 bg-emerald-50/80 border border-emerald-200 rounded-xl space-y-1.5 shadow-2xs">
                                        <span className="text-[9.5px] font-black text-emerald-800 uppercase block">Assignment Component</span>
                                        {task.assignment_topic.startsWith("http") ? (
                                          <a
                                            href={task.assignment_topic}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-900 bg-emerald-100/90 px-2 py-0.5 rounded hover:bg-emerald-200 transition-colors"
                                          >
                                            <span>Open Assignment</span>
                                            <ExternalLink className="h-3 w-3" />
                                          </a>
                                        ) : (
                                          <span className="font-bold text-slate-800 text-[11px] block">{task.assignment_topic === "Enabled" ? "Active (0–10)" : task.assignment_topic}</span>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {task.task_pdf_url && (
                                    <a
                                      href={task.task_pdf_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-600 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg hover:bg-amber-100 transition-colors"
                                    >
                                      <FileText className="h-3.5 w-3.5 text-amber-600" />
                                      <span>View Task Material / PDF</span>
                                    </a>
                                  )}
                                </>
                              ) : (
                                <div className="py-4 text-center bg-slate-50/50 rounded-lg border border-dashed border-slate-200">
                                  <p className="text-xs text-slate-400 font-medium">No guidelines for Week {wk}.</p>
                                </div>
                              )}
                            </div>

                            {/* Right: Evaluated 3-Component Score Breakdown */}
                            <div className="space-y-3 lg:border-l lg:border-slate-100 lg:pl-5">
                              <span className="text-[9px] text-slate-400 font-extrabold uppercase tracking-wider block">
                                Your Evaluated Component Marks (Scoped to {currentStudent?.email})
                              </span>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
                                {/* Quiz Box */}
                                <div className="p-3 bg-amber-50/40 border border-amber-200 rounded-xl space-y-1">
                                  <span className="text-[9px] font-extrabold text-amber-800 uppercase block">Quiz</span>
                                  <div className="text-base font-black text-amber-950">
                                    {qMarks !== undefined && qMarks !== null ? `${qMarks} / 10` : "—"}
                                  </div>
                                </div>

                                {/* Assessment Box */}
                                <div className="p-3 bg-amber-50/40 border border-amber-200 rounded-xl space-y-1">
                                  <span className="text-[9px] font-extrabold text-amber-800 uppercase block">Assessment</span>
                                  <div className="text-base font-black text-slate-900">
                                    {asMarks !== undefined && asMarks !== null ? `${asMarks} / 10` : "—"}
                                  </div>
                                </div>

                                {/* Assignment Box */}
                                <div className="p-3 bg-emerald-50/40 border border-emerald-200 rounded-xl space-y-1">
                                  <span className="text-[9px] font-extrabold text-emerald-800 uppercase block">Assignment</span>
                                  <div className="text-base font-black text-emerald-950">
                                    {agMarks !== undefined && agMarks !== null ? `${agMarks} / 10` : "—"}
                                  </div>
                                </div>
                              </div>

                                {/* Academic Marks Submission Form */}
                                {task && !isEvaluated && !isSubmitted && (
                                  <div className="mt-4 bg-white border border-slate-100 rounded-xl p-4 shadow-card space-y-3">
                                    <span className="text-[9px] text-slate-400 font-extrabold uppercase tracking-wider block">
                                      Enter Your Marks (0–10 each)
                                    </span>
                                    <form
                                      onSubmit={async (e) => {
                                        e.preventDefault();
                                        const formData = new FormData(e.target as HTMLFormElement);
                                        const quizVal = Number(formData.get("quizMarks")) || 0;
                                        const assessmentVal = Number(formData.get("assessmentMarks")) || 0;
                                        const assignmentVal = Number(formData.get("assignmentMarks")) || 0;

                                        setSubmittingAcadMarks(prev => ({ ...prev, [wk]: true }));
                                        const res = await gradeStudentAcademicTask({
                                          studentEmail: (currentStudent?.email || "").toLowerCase().trim(),
                                          studentId: (currentStudent?.id || "").toLowerCase().trim(),
                                          classGroup: currentStudent?.classGroup || "",
                                          subject: activeAcadSubjName,
                                          weekNumber: wk,
                                          quizMarks: quizVal,
                                          assessmentMarks: assessmentVal,
                                          assignmentMarks: assignmentVal
                                        });
                                        setSubmittingAcadMarks(prev => ({ ...prev, [wk]: false }));
                                        if (!res.success) {
                                          toast(res.message || "Failed to submit marks.", "error");
                                        } else {
                                          setAcadMarksDraft(prev => {
                                            const next = { ...prev };
                                            delete next[wk];
                                            return next;
                                          });
                                          toast("Marks submitted successfully!", "success");
                                        }
                                      }}
                                      className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                                    >
                                      {/* Quiz Input */}
                                      <div className="space-y-2">
                                        <label className="text-[9px] font-black text-amber-800 uppercase block">Quiz</label>
                                        <input
                                          type="number"
                                          name="quizMarks"
                                          min={0}
                                          max={10}
                                          step={1}
                                          defaultValue={acadMarksDraft[wk]?.quiz ?? qMarks ?? ""}
                                          onChange={(e) => {
                                            const raw = e.target.value;
                                            setAcadMarksDraft(prev => ({ ...prev, [wk]: { ...prev[wk], quiz: raw === "" ? undefined : Number(raw) } }));
                                          }}
                                          disabled={submittingAcadMarks[wk]}
                                          required
                                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-500 bg-white"
                                        />
                                      </div>

                                      {/* Assessment Input */}
                                      <div className="space-y-2">
                                        <label className="text-[9px] font-black text-amber-800 uppercase block">Assessment</label>
                                        <input
                                          type="number"
                                          name="assessmentMarks"
                                          min={0}
                                          max={10}
                                          step={1}
                                          defaultValue={acadMarksDraft[wk]?.assessment ?? asMarks ?? ""}
                                          onChange={(e) => {
                                            const raw = e.target.value;
                                            setAcadMarksDraft(prev => ({ ...prev, [wk]: { ...prev[wk], assessment: raw === "" ? undefined : Number(raw) } }));
                                          }}
                                          disabled={submittingAcadMarks[wk]}
                                          required
                                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-500 bg-white"
                                        />
                                      </div>

                                      {/* Assignment Input */}
                                      <div className="space-y-2">
                                        <label className="text-[9px] font-black text-emerald-800 uppercase block">Assignment</label>
                                        <input
                                          type="number"
                                          name="assignmentMarks"
                                          min={0}
                                          max={10}
                                          step={1}
                                          defaultValue={acadMarksDraft[wk]?.assignment ?? agMarks ?? ""}
                                          onChange={(e) => {
                                            const raw = e.target.value;
                                            setAcadMarksDraft(prev => ({ ...prev, [wk]: { ...prev[wk], assignment: raw === "" ? undefined : Number(raw) } }));
                                          }}
                                          disabled={submittingAcadMarks[wk]}
                                          required
                                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-500 bg-white"
                                        />
                                      </div>

                                      {/* Submit Button */}
                                      <div className="col-span-3 flex items-end">
                                        <button
                                          type="submit"
                                          disabled={submittingAcadMarks[wk]}
                                          className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white border border-white/10 text-xs font-bold rounded-lg cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
                                        >
                                          {submittingAcadMarks[wk] ? "Saving…" : "Submit Marks"}
                                        </button>
                                      </div>
                                    </form>
                                  </div>
                                )}

                              {/* Mentor Remarks & Feedback */}
                              {entry?.feedback?.trim() && (
                                <div className="bg-amber-50/70 border border-amber-200/80 p-3.5 rounded-lg space-y-1.5">
                                  <span className="text-[10px] text-amber-800 font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                                    <MessageSquare className="h-3.5 w-3.5 text-amber-600" />
                                    Mentor Remarks &amp; Feedback
                                  </span>
                                  <p className="text-xs font-medium text-slate-800 leading-relaxed whitespace-pre-wrap">
                                    {entry.feedback.trim()}
                                  </p>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ────────────────────────────────────────────────────────────────────────── */}
              {/* SUB-VIEW 3: SKILL - ASSESSMENT                                            */}
              {/* ────────────────────────────────────────────────────────────────────────── */}
              {studentTrackerCategory === "assessment" && (
                <StudentSkillAssessmentView
                  collegeId={currentStudent?.college_id || ""}
                  studentId={currentStudent?.id || ""}
                />
              )}

              {/* ────────────────────────────────────────────────────────────────────────── */}
              {/* SUB-VIEW 2: SKILL DEVELOPMENT TASKS                                       */}
              {/* ────────────────────────────────────────────────────────────────────────── */}
              {studentTrackerCategory === "skill" && (() => {
                const orderedSkillSubjects = [...assignedMentorSubjects].sort((a, b) => {
                  const sa = getSubjectTaskStats(a);
                  const sb = getSubjectTaskStats(b);
                  if (sb.pendingCount !== sa.pendingCount) return sb.pendingCount - sa.pendingCount;
                  const workA = sa.totalAssigned + sa.gradedCount;
                  const workB = sb.totalAssigned + sb.gradedCount;
                  if (workB !== workA) return workB - workA;
                  return a.localeCompare(b);
                });

                return (
                <div className="space-y-4">
                  {/* Single-line Course Switcher */}
                  {orderedSkillSubjects.length > 0 ? (
                    <div className="space-y-3">
                      <div
                        role="tablist"
                        aria-label="Skill courses"
                        className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
                      >
                        {orderedSkillSubjects.map((subName) => {
                          const isSelected =
                            studentTrackerSubject.toLowerCase().trim() === subName.toLowerCase().trim();
                          const subStats = getSubjectTaskStats(subName);
                          const cleanSubId = subName.toLowerCase().replace(/[^a-z0-9]/g, "-");

                          return (
                            <button
                              key={subName}
                              id={`skill-subject-btn-${cleanSubId}`}
                              data-subject={subName}
                              role="tab"
                              aria-selected={isSelected}
                              type="button"
                              onClick={() => setStudentTrackerSubject(subName)}
                              className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                                isSelected
                                  ? "bg-slate-900 border-slate-900 text-white"
                                  : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300"
                              }`}
                            >
                              <span>{subName}</span>
                              {subStats.pendingCount > 0 ? (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums leading-none ${
                                    isSelected
                                      ? "bg-amber-400 text-slate-950"
                                      : "bg-amber-100 text-amber-900"
                                  }`}
                                >
                                  {subStats.pendingCount} pending
                                </span>
                              ) : subStats.gradedCount > 0 ? (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums leading-none ${
                                    isSelected ? "bg-white/15 text-emerald-200" : "bg-emerald-50 text-emerald-800"
                                  }`}
                                >
                                  {subStats.avgScore ?? subStats.gradedCount}
                                </span>
                              ) : subStats.totalAssigned > 0 ? (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums leading-none ${
                                    isSelected ? "bg-white/15 text-slate-200" : "bg-slate-100 text-slate-600"
                                  }`}
                                >
                                  {subStats.submittedCount}/{subStats.totalAssigned}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>

                      {/* Hairline Course Summary Strip */}
                      {(activeSubjectStats.totalAssigned > 0 || activeSubjectStats.gradedCount > 0) && (
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-1 pb-2 border-b border-slate-200 text-xs text-slate-600 tabular-nums">
                          <span>
                            <strong className="text-slate-900 font-bold">{activeSubjectStats.totalAssigned}</strong> assigned
                          </span>
                          <span>
                            <strong className="text-slate-900 font-bold">{activeSubjectStats.submittedCount}</strong> submitted
                          </span>
                          <span>
                            <strong className={activeSubjectStats.pendingCount > 0 ? "text-amber-700 font-bold" : "text-slate-900 font-bold"}>
                              {activeSubjectStats.pendingCount}
                            </strong> pending
                          </span>
                          {activeSubjectStats.avgScore !== null && (
                            <span className="ml-auto">
                              Score <strong className="text-emerald-700 font-bold">{activeSubjectStats.avgScore}</strong>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-sm text-slate-500">
                      No Skill Development subjects are assigned for this semester yet.
                    </div>
                  )}

                  {/* Weeks Task Cards List */}
                  <div className="space-y-3">
                    {skillWeeks.length === 0 && orderedSkillSubjects.length > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-white px-5 py-8 text-center">
                        <p className="text-sm font-semibold text-slate-700">No tasks or evaluations yet</p>
                        <p className="text-xs text-slate-500 mt-1">
                          When your mentor assigns a task or records an evaluation for {studentTrackerSubject}, it will appear here.
                        </p>
                      </div>
                    )}
                    {skillWeeks.map(wk => {
                      const trackerSubjectTarget = String(studentTrackerSubject || "").toLowerCase().trim();
                      const task = weeklyTasks.find(
                        t => matchesStudentTaskCohort(t.class_group) &&
                          String(t.subject || "").toLowerCase().trim() === trackerSubjectTarget &&
                          Number(t.week_number) === Number(wk)
                      );

                      const entry = studentTracker.find(
                        e => e.student_id === currentStudent?.id &&
                          (!e.class_group || matchesStudentTaskCohort(e.class_group)) &&
                          String(e.subject || "").toLowerCase().trim() === trackerSubjectTarget &&
                          Number(e.week_number) === Number(wk)
                      );

                      const currentUrl = entry?.submission_url || "";
                      const uploadDraftKey = `${studentTrackerSubject}|${wk}`;
                      const isSubmitting = submittingUrlMap[wk] || false;
                      const isGraded = entry?.marks !== undefined && entry?.marks !== null;
                      const isSubmitted = !!currentUrl;

                      const taskWindow = task ? resolveSkillTaskWindow(task) : null;
                      const isNewTask = Boolean(
                        task &&
                        taskWindow &&
                        !isSubmitted &&
                        !isGraded &&
                        getServerTimestamp() <= taskWindow.deadlineEpoch
                      );

                      return (
                        <div
                          key={wk}
                          id={`skill-task-week-${wk}`}
                          className={`bg-white border rounded-xl overflow-hidden transition-colors scroll-mt-24 ${highlightedWeek === wk
                            ? "border-amber-500 ring-2 ring-amber-500/20"
                            : isNewTask
                              ? "border-amber-300"
                              : "border-slate-200"
                            }`}
                        >
                          {/* Task Card Header */}
                          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-100">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="h-7 px-2 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 font-bold text-xs tabular-nums flex items-center justify-center shrink-0">
                                W{wk}
                              </span>
                              <div className="flex items-center gap-2 flex-wrap min-w-0">
                                <h4 className="text-sm font-bold text-slate-900 truncate">
                                  {task ? `Week ${wk} Practical Task` : `Week ${wk} Evaluation`}
                                </h4>
                                {isNewTask && (
                                  <span className="px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded-full text-[11px] font-semibold">
                                    New
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Status / Grade Badge */}
                            <div className="shrink-0">
                              {isGraded ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold tabular-nums">
                                  <CheckCircle className="h-3.5 w-3.5" />
                                  <span>Evaluated · {entry.marks}</span>
                                </span>
                              ) : isSubmitted ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                                  <CheckCircle className="h-3.5 w-3.5" />
                                  <span>Submitted</span>
                                </span>
                              ) : task ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
                                  <Clock className="h-3.5 w-3.5" />
                                  <span>Pending</span>
                                </span>
                              ) : (
                                <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-xs font-semibold">
                                  Recorded
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="p-5">

                          {task ? (
                            (() => {
                              const resolvedWin = taskWindow || resolveSkillTaskWindow(task);
                              const taskAssignedDate = resolvedWin.assignedDateObj;
                              const deadlineDate = resolvedWin.deadlineDateObj;
                              const isPastDeadline = isPastServerDeadline(resolvedWin.deadlineEpoch);
                              const isUpcoming = resolvedWin.hasExplicitFrom && getServerTimestamp() < resolvedWin.startEpoch;

                              return (
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                                  {/* Left Column: Task Details */}
                                  <div className="space-y-3">
                                    <div className="space-y-1">
                                      <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider block">Instructions</span>
                                      <p className="text-xs font-medium text-slate-800 leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100">
                                        {task.task_name}
                                      </p>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-4 text-xs">
                                      <div className="space-y-0.5">
                                        <span className="text-[8px] text-slate-400 font-bold uppercase tracking-wider block">Date From</span>
                                        <span className="font-semibold text-slate-700">{taskAssignedDate.toLocaleDateString()}</span>
                                      </div>
                                      <div className="space-y-0.5">
                                        <span className="text-[8px] text-slate-400 font-bold uppercase tracking-wider block">Due Date</span>
                                        <span className={`font-semibold ${isPastDeadline ? "text-rose-600" : isUpcoming ? "text-slate-600" : "text-amber-600"}`}>
                                          {deadlineDate.toLocaleDateString()}
                                          {isPastDeadline ? " (Expired)" : isUpcoming ? " (Upcoming)" : ""}
                                        </span>
                                      </div>
                                    </div>

                                    {task.task_pdf_url && (
                                      <div className="pt-1">
                                        <a
                                          href={task.task_pdf_url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-2 px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-lg text-xs font-bold tracking-wider transition-all duration-200 cursor-pointer"
                                        >
                                          <FileText className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                                          <span>Reference Document / PDF</span>
                                        </a>
                                      </div>
                                    )}
                                  </div>

                                  {/* Right Column: Submission Area & Feedback */}
                                  <div className="space-y-3 lg:border-l lg:border-slate-100 lg:pl-5">
                                    <div className="space-y-2">
                                      <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider block">Student Submission</span>

                                      {currentUrl ? (
                                        <div className="rounded-lg border border-slate-100 p-3.5 bg-slate-50 space-y-2.5">
                                          <div className="flex items-start justify-between gap-3">
                                            <div className="space-y-1 min-w-0">
                                              <span className="text-[8px] text-slate-400 font-bold uppercase tracking-wider block">Submitted Link / File</span>
                                              {currentUrl.startsWith("data:") || currentUrl.startsWith("/api/student-tracker/file?") ? (
                                                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                                                  <FileText className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                                  <a
                                                    href={currentUrl}
                                                    download={`Week_${wk}_Submission`}
                                                    className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 hover:underline truncate"
                                                  >
                                                    <span>Download Attached Document</span>
                                                    <Download className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                                                  </a>
                                                </div>
                                              ) : (
                                                <a
                                                  href={currentUrl}
                                                  target="_blank"
                                                  rel="noreferrer"
                                                  className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 hover:underline truncate max-w-full"
                                                >
                                                  <span className="truncate">{currentUrl}</span>
                                                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                                                </a>
                                              )}
                                            </div>
                                            <span
                                              title="Submitted work is locked and cannot be changed. Contact your mentor if a correction is required."
                                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-black text-[9px] uppercase tracking-wide shrink-0"
                                            >
                                              <LockKeyhole className="h-3 w-3" /> Locked
                                            </span>
                                          </div>

                                          {entry?.updated_at && (
                                            <div className="flex items-center gap-1 text-[9px] text-slate-400 font-medium border-t border-slate-200 pt-2">
                                              <Clock className="h-3 w-3 text-slate-400" />
                                              <span>Submitted on: {parseDbDate(entry.updated_at).toLocaleString()}</span>
                                            </div>
                                          )}
                                        </div>
                                      ) : (
                                        <div className="space-y-2.5">
                                          {/* Toggle URL / File */}
                                          <div className="flex gap-2">
                                            <button
                                              type="button"
                                              disabled={isSubmitting}
                                              onClick={() => setStudentUploadType(prev => ({ ...prev, [wk]: "url" }))}
                                              className={`flex-1 py-1.5 text-xs font-bold rounded-lg border transition-all cursor-pointer ${(studentUploadType[wk] || "url") === "url"
                                                ? "bg-amber-50 border-amber-200 text-amber-700"
                                                : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                                                }`}
                                            >
                                              Web Link / URL
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isSubmitting}
                                              onClick={() => setStudentUploadType(prev => ({ ...prev, [wk]: "file" }))}
                                              className={`flex-1 py-1.5 text-xs font-bold rounded-lg border transition-all cursor-pointer ${studentUploadType[wk] === "file"
                                                ? "bg-amber-50 border-amber-200 text-amber-700"
                                                : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                                                }`}
                                            >
                                              Upload Document
                                            </button>
                                          </div>

                                          {(studentUploadType[wk] || "url") === "url" ? (
                                            <form
                                              onSubmit={async (e) => {
                                                e.preventDefault();
                                                const form = e.target as HTMLFormElement;
                                                const input = form.elements.namedItem("submissionUrl") as HTMLInputElement;
                                                const url = input.value.trim();
                                                if (!url) return;

                                                setSubmittingUrlMap(prev => ({ ...prev, [wk]: true }));
                                                const res = await gradeStudentTask({
                                                  studentId: currentStudent?.id || "",
                                                  classGroup: currentStudent?.classGroup || "",
                                                  subject: studentTrackerSubject,
                                                  weekNumber: wk,
                                                  submissionUrl: url
                                                });
                                                setSubmittingUrlMap(prev => ({ ...prev, [wk]: false }));
                                                if (!res.success) {
                                                  toast(res.message || "Failed to submit URL.", "error");
                                                } else {
                                                  setSubmissionFileDrafts(prev => {
                                                    const next = { ...prev };
                                                    delete next[uploadDraftKey];
                                                    return next;
                                                  });
                                                  toast("Work submitted successfully!", "success");
                                                }
                                              }}
                                              className="flex gap-2"
                                            >
                                              <input
                                                type="url"
                                                name="submissionUrl"
                                                defaultValue={currentUrl.startsWith("http") ? currentUrl : ""}
                                                placeholder="https://github.com/..."
                                                required
                                                disabled={isSubmitting}
                                                className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-500 bg-white"
                                              />
                                              <button
                                                type="submit"
                                                disabled={isSubmitting}
                                                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white border border-white/10 text-xs font-bold rounded-lg cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
                                              >
                                                {isSubmitting ? "Saving..." : "Submit"}
                                              </button>
                                            </form>
                                          ) : (
                                            <div className="space-y-2 mt-1.5">
                                              <label className="flex flex-col items-center justify-center w-full h-20 border border-dashed border-slate-300 rounded-lg cursor-pointer bg-slate-50 hover:bg-slate-100 transition-all">
                                                <div className="flex flex-col items-center justify-center pt-2 pb-2">
                                                  <Upload className="w-4 h-4 mb-1 text-slate-400" />
                                                  <p className="text-xs text-slate-600 font-semibold">Tap to select document</p>
                                                  <p className="text-[9px] text-slate-400">PDF, DOCX, ZIP (MAX. 10MB)</p>
                                                </div>
                                                <input
                                                  type="file"
                                                  className="hidden"
                                                  accept=".pdf,.docx,.doc,.zip,.rar"
                                                  disabled={isSubmitting}
                                                  onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    e.target.value = "";
                                                    if (!file) return;
                                                    if (file.size > 10 * 1024 * 1024) {
                                                      toast("Select a file under 10 MB.", "warning");
                                                      e.target.value = "";
                                                      return;
                                                    }
                                                    setSubmissionFileDrafts(prev => ({ ...prev, [uploadDraftKey]: file }));
                                                  }}
                                                />
                                              </label>
                                              {submissionFileDrafts[uploadDraftKey] && (
                                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
                                                  <span className="min-w-0 truncate text-[11px] font-semibold text-slate-700" title={submissionFileDrafts[uploadDraftKey]?.name}>
                                                    Ready to submit: {submissionFileDrafts[uploadDraftKey]?.name}
                                                  </span>
                                                  <div className="flex shrink-0 items-center gap-2">
                                                    <button
                                                      type="button"
                                                      disabled={isSubmitting}
                                                      onClick={() => setSubmissionFileDrafts(prev => {
                                                        const next = { ...prev };
                                                        delete next[uploadDraftKey];
                                                        return next;
                                                      })}
                                                      className="rounded-md px-2 py-1 text-[10px] font-bold text-slate-600 hover:bg-white disabled:opacity-50"
                                                    >
                                                      Remove
                                                    </button>
                                                    <button
                                                      type="button"
                                                      disabled={isSubmitting}
                                                      onClick={async () => {
                                                        const file = submissionFileDrafts[uploadDraftKey];
                                                        if (!file) return;
                                                        setSubmittingUrlMap(prev => ({ ...prev, [wk]: true }));
                                                        try {
                                                          const dataUrl = await new Promise<string>((resolve, reject) => {
                                                            const reader = new FileReader();
                                                            reader.onload = () => resolve(String(reader.result || ""));
                                                            reader.onerror = () => reject(reader.error || new Error("Failed to read file."));
                                                            reader.readAsDataURL(file);
                                                          });
                                                          const res = await gradeStudentTask({
                                                            studentId: currentStudent?.id || "",
                                                            classGroup: currentStudent?.classGroup || "",
                                                            subject: studentTrackerSubject,
                                                            weekNumber: wk,
                                                            submissionUrl: dataUrl
                                                          });
                                                          if (!res.success) {
                                                            toast(res.message || "File upload failed.", "error");
                                                          } else {
                                                            setSubmissionFileDrafts(prev => {
                                                              const next = { ...prev };
                                                              delete next[uploadDraftKey];
                                                              return next;
                                                            });
                                                            toast(`Uploaded ${file.name} successfully.`, "success");
                                                          }
                                                        } catch (error: any) {
                                                          toast(error.message || "File upload failed.", "error");
                                                        } finally {
                                                          setSubmittingUrlMap(prev => ({ ...prev, [wk]: false }));
                                                        }
                                                      }}
                                                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-[10px] font-extrabold text-white hover:bg-slate-800 disabled:opacity-50"
                                                    >
                                                      {isSubmitting ? "Uploading..." : "Upload & Submit"}
                                                    </button>
                                                  </div>
                                                </div>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </div>

                                    {/* Mentor Remarks & Feedback */}
                                    {entry?.viva_assessment?.trim() && (
                                      <div className="bg-amber-50/70 border border-amber-200/80 p-3.5 rounded-lg space-y-1.5">
                                        <span className="text-[10px] text-amber-800 font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                                          <MessageSquare className="h-3.5 w-3.5 text-amber-600" />
                                          Mentor Remarks &amp; Feedback
                                        </span>
                                        <p className="text-xs font-medium text-slate-800 leading-relaxed whitespace-pre-wrap">
                                          {entry.viva_assessment.trim()}
                                        </p>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })()
                          ) : entry ? (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                              <div className="space-y-1.5 min-w-0 flex-1">
                                {entry.viva_assessment?.trim() ? (
                                  <p className="text-sm font-medium text-slate-800 leading-relaxed whitespace-pre-wrap">
                                    {entry.viva_assessment.trim()}
                                  </p>
                                ) : (
                                  <p className="text-sm font-medium text-slate-700">
                                    Evaluation score recorded for Week {wk}.
                                  </p>
                                )}
                                <p className="text-xs text-slate-500 tabular-nums">
                                  {[
                                    entry.graded_by ? `Evaluated by ${entry.graded_by}` : null,
                                    entry.updated_at ? `Updated ${parseDbDate(entry.updated_at).toLocaleDateString()}` : null,
                                  ].filter(Boolean).join(" · ") || "Synced from skill evaluation sheet"}
                                </p>
                              </div>
                              {isGraded && (
                                <div className="shrink-0 sm:text-right border-t sm:border-t-0 sm:border-l border-slate-100 pt-3 sm:pt-0 sm:pl-5">
                                  <span className="text-[11px] font-semibold text-slate-500 block">Recorded Score</span>
                                  <span className="text-2xl font-black text-slate-900 tabular-nums">{entry.marks}</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500">No task assigned for Week {wk}.</p>
                          )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                );
              })()}
            </div>
          );
        })()}

        {/* Tab 8: My Profile */}
        {activeTab === "profile" && currentStudent && (() => {
          const currentClassGroup = String(currentStudent.classGroup || "").trim();
          const isProfileEditAllowed = allowedProfileEditClasses.some((allowedClass) => {
            const allowed = String(allowedClass || "").trim();
            if (!allowed || !currentClassGroup) return false;
            if (allowed.toLowerCase() === currentClassGroup.toLowerCase()) return true;
            if (resolveRecordSection({ class_group: allowed }) && resolveRecordSection(currentStudent) &&
              resolveRecordSection({ class_group: allowed }) !== resolveRecordSection(currentStudent)) {
              return false;
            }
            return isCohortMatching(allowed, currentClassGroup, coursesList, subjectsList);
          });
          const assignedCollege = colleges.find(c => c.id === currentStudent.college_id);
          const teachesStudentCohort = (m: any) => Boolean(
            currentClassGroup && m.classes?.split(/,|\n/).map((c: string) => c.trim()).some((cg: string) =>
              cg && (
                cg.toLowerCase() === currentClassGroup.toLowerCase() ||
                isCohortMatching(cg, currentClassGroup, coursesList, subjectsList)
              )
            )
          );
          const assignedMentor = mentors.find(m =>
            teachesStudentCohort(m) &&
            (!m.college_id || !currentStudent.college_id || m.college_id === currentStudent.college_id)
          );

          const studentInitials = (currentStudent.name || "ST")
            .replace(/^\[[^\]]*\]\s*/, "")
            .split(" ")
            .map(n => n[0])
            .filter(Boolean)
            .join("")
            .slice(0, 2)
            .toUpperCase() || "ST";

          const completedTasksCount = (studentTracker || []).filter(
            e => e.student_id === currentStudent.id && isSkillEntryCompleted(e)
          ).length;

          const studentInterviewsCount = (studentInterviewsList || []).filter(
            (inv: any) => isInterviewRelevantToStudent(inv, currentStudent, coursesList, subjectsList)
          ).length;

          return (
            <div className="space-y-6 font-sans animate-fadeIn">
              {/* Profile Identity & Overview Hero */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {/* Profile Identity Card */}
                <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-card flex flex-col items-center justify-between text-center min-h-[300px]">
                  <div className="flex flex-col items-center space-y-4 w-full">
                    <div className="h-20 w-20 rounded-2xl bg-slate-900 border-4 border-amber-500 text-amber-400 flex items-center justify-center text-2xl font-black shadow-md uppercase">
                      {studentInitials}
                    </div>
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900 leading-tight">{currentStudent.name}</h2>
                      <p className="text-[10px] text-amber-600 font-bold uppercase tracking-wider mt-1">Student Scholar • Cohort Academic Member</p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                      <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-900 flex items-center gap-1.5">
                        <MapPin className="w-3 h-3 text-amber-600 shrink-0" />
                        <span>{assignedCollege?.name || "Assigned Campus"}</span>
                      </span>
                      {currentStudent.department && (
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700 flex items-center gap-1.5">
                          <GraduationCap className="w-3 h-3 text-slate-500 shrink-0" />
                          <span>{currentStudent.department}</span>
                        </span>
                      )}
                      {currentStudent.classGroup && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[10px] font-black text-amber-800 flex items-center gap-1.5">
                          <span>Group: {currentStudent.classGroup}</span>
                        </span>
                      )}
                      {studentBatchIncharge?.name && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[10px] font-bold text-slate-900 flex items-center gap-1.5 shadow-2xs">
                          <span>Incharge: {studentBatchIncharge.name}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="w-full border-t border-slate-100 pt-4 mt-4 text-left space-y-2.5">
                    <div className="flex justify-between items-center text-xs font-semibold">
                      <span className="text-slate-400">Register Number</span>
                      <span className="text-slate-800 font-mono text-[11px] font-bold">{currentStudent.register_number || "—"}</span>
                    </div>
                    <div className="flex justify-between items-center text-xs font-semibold">
                      <span className="text-slate-400">Roll Number</span>
                      <span className="text-slate-800 font-mono text-[11px]">{currentStudent.roll_number || "—"}</span>
                    </div>
                    <div className="flex justify-between items-center text-xs font-semibold">
                      <span className="text-slate-400">CAN ID</span>
                      <span className="text-slate-800 font-mono text-[11px] font-bold">{currentStudent.can_id || "—"}</span>
                    </div>
                    <div className="flex justify-between items-center text-xs font-semibold">
                      <span className="text-slate-400">Batch Incharge</span>
                      <span className="text-slate-800 text-[11px] font-bold truncate max-w-[150px]" title={studentBatchIncharge?.name || assignedMentor?.name || "Assigned by Campus"}>
                        {studentBatchIncharge?.name || assignedMentor?.name || "Assigned by Campus"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Academic Standing & Milestones Card */}
                <div className="md:col-span-2 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-card space-y-6 flex flex-col justify-between">
                  <div>
                    <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-4">Academic Credentials &amp; Standing</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Attendance Rate</span>
                        <span className="text-lg font-black text-slate-900 mt-0.5 block">{attendanceCalendarData.monthPercentage}%</span>
                        <span className="text-[9px] text-slate-500 font-semibold">{attendanceCalendarData.monthPresentDays} Days Present</span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Skill Submissions</span>
                        <span className="text-lg font-black text-amber-600 mt-0.5 block">
                          {completedTasksCount}
                        </span>
                        <span className="text-[9px] text-slate-500 font-semibold">Tasks Completed</span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Interviews</span>
                        <span className="text-lg font-black text-slate-900 mt-0.5 block">
                          {studentInterviewsCount}
                        </span>
                        <span className="text-[9px] text-slate-500 font-semibold">Scheduled / Evaluated</span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Medium of Study</span>
                        <span className="text-sm font-extrabold text-slate-900 mt-1 block truncate">
                          {currentStudent.medium || "English"}
                        </span>
                        <span className="text-[9px] text-slate-500 font-semibold truncate block">{currentStudent.academic_group || "General"}</span>
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-500/20 flex items-center justify-between flex-wrap gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center font-black text-sm">
                        <Sparkles className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="text-xs font-black text-slate-900">Career &amp; Placement Readiness</div>
                        <div className="text-[10px] font-semibold text-slate-500">
                          Keep your portfolio and coding links up-to-date for campus drive evaluations.
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {currentStudent.github_id && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">GitHub Linked</span>
                      )}
                      {currentStudent.linkedin_link && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">LinkedIn Linked</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-6">
              {/* Access Controller Banner */}
              <div className="flex justify-between items-center bg-white p-4.5 rounded-xl border border-slate-100 shadow-card flex-wrap gap-4">
                <div className="flex items-center gap-3">
                  <div className={`p-2.5 rounded-xl ${isProfileEditAllowed ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                    {isProfileEditAllowed ? <CheckCircle className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-slate-800">
                      {isProfileEditAllowed ? "Profile Editing Access Enabled" : "Profile Editing Access Locked"}
                    </h3>
                    <p className="text-[10px] text-slate-500 mt-0.5 font-semibold">
                      {isProfileEditAllowed
                        ? "You are permitted to modify your academic and personal registration credentials."
                        : "Editing has been disabled by your CM for your class group."}
                    </p>
                  </div>
                </div>

                {isProfileEditAllowed && !isEditingProfile && (
                  <button
                    type="button"
                    onClick={startEditingProfile}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white border border-white/10 rounded-xl text-xs font-extrabold shadow-sm transition-all hover:scale-[1.01] cursor-pointer"
                  >
                    Edit Profile Data
                  </button>
                )}
              </div>

              {/* Editing Action Row */}
              {isEditingProfile && (
                <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 p-4.5 rounded-xl justify-end flex-wrap">
                  <span className="text-xs font-bold text-amber-800 mr-auto">
                    Editing active. Tap Save to apply.
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsEditingProfile(false)}
                    disabled={isSavingProfile}
                    className="px-4 py-2 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl text-xs font-extrabold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="px-5 py-2 btn-gradient border border-amber-500/30 hover:border-amber-500/60 text-white rounded-xl text-xs font-extrabold shadow-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                  >
                    {isSavingProfile ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Saving…
                      </>
                    ) : (
                      "Save Changes"
                    )}
                  </button>
                </div>
              )}

              {/* Main Profile Info Row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

                {/* Section 1: Personal & Primary Identity */}
                <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-card space-y-5">
                  <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                    <User className="h-5 w-5 text-amber-600" />
                    <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">Personal & Identity Credentials</h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Full Name</span>
                      {isEditingProfile ? (
                        <input aria-label="Full Name"
                          type="text"
                          value={editName}
                          onChange={e => setEditName(e.target.value)}
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                          required
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-slate-800 block">{currentStudent.name}</span>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Register Number (Institutional)</span>
                      <span className="text-xs font-extrabold text-slate-800 block">{currentStudent.register_number || <span className="text-slate-400 italic">Not Assigned</span>}</span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Roll Number</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editRollNumber}
                          onChange={e => setEditRollNumber(e.target.value)}
                          placeholder="e.g. 21CS01"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-slate-800 block">{currentStudent.roll_number || <span className="text-slate-400 italic">Not Added</span>}</span>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Aadhar Card Number</span>
                      {/* ROLE_UI_AUDIT S1 (P0): Aadhaar is sensitive PII — students can no
                          longer edit it themselves; only CAM/Admin can change it. */}
                      <span className="text-xs font-extrabold text-slate-900 block font-mono">
                        {currentStudent.aadhar_number
                          ? `XXXX-XXXX-${currentStudent.aadhar_number.replace(/\D/g, "").slice(-4) || "XXXX"}`
                          : <span className="text-slate-400 italic font-sans">Not Added</span>}
                        <span className="ml-2 text-[9px] font-semibold text-slate-400 font-sans normal-case">(managed by campus office)</span>
                      </span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Date of Birth (DOB)</span>
                      {isEditingProfile ? (
                        <input aria-label="Date of Birth"
                          type="date"
                          value={editDob}
                          onChange={e => setEditDob(e.target.value)}
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-slate-900 block">{currentStudent.dob || <span className="text-slate-400 italic">Not Added</span>}</span>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Blood Group</span>
                      {isEditingProfile ? (
                        <select aria-label="Blood Group"
                          value={editBloodGroup}
                          onChange={e => setEditBloodGroup(e.target.value)}
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800 cursor-pointer"
                        >
                          <option value="">Select Group</option>
                          {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(bg => (
                            <option key={bg} value={bg}>{bg}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs font-extrabold text-slate-900 block">{currentStudent.blood_group || <span className="text-slate-400 italic">Not Added</span>}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 2: Contact Details */}
                <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-card space-y-5">
                  <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                    <Clock className="h-5 w-5 text-amber-700" />
                    <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">Contact & Communications</h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1 sm:col-span-2">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Primary Email</span>
                      {isEditingProfile ? (
                        <input aria-label="Primary Email"
                          type="email"
                          value={editEmail}
                          onChange={e => setEditEmail(e.target.value)}
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                          required
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-amber-600 block break-all">{currentStudent.email}</span>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Student Phone Number</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editPhone}
                          onChange={e => setEditPhone(e.target.value)}
                          placeholder="e.g. 9876543210"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-slate-900 block">{currentStudent.phone || <span className="text-slate-400 italic">Not Added</span>}</span>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Parent WhatsApp Number</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editParentPhone}
                          onChange={e => setEditParentPhone(e.target.value)}
                          placeholder="e.g. 8765432109"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-slate-900 block">{currentStudent.parent_phone || <span className="text-slate-400 italic">Not Added</span>}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 3: Academic History & Medium */}
                <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-card space-y-5 lg:col-span-2">
                  <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                    <BookOpen className="h-5 w-5 text-amber-600" />
                    <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">Academic Background & Marks</h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                    <div className="space-y-1 sm:col-span-2 lg:col-span-2">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Course Department</span>
                      {isEditingProfile ? (
                        <input aria-label="Course Department"
                          type="text"
                          value={editDepartment}
                          onChange={e => setEditDepartment(e.target.value)}
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                          required
                        />
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold text-slate-800 block">{currentStudent.department}</span>
                          <CourseInfoButton course={currentStudent.department} collegeId={currentStudent.college_id} size="xs" />
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">10th Mark (%)</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editTenthMark}
                          onChange={e => setEditTenthMark(e.target.value)}
                          placeholder="e.g. 92.4"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-slate-800 block">{currentStudent.tenth_mark ? `${currentStudent.tenth_mark}%` : <span className="text-slate-400 italic">Not Added</span>}</span>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">11th Mark (%)</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editEleventhMark}
                          onChange={e => setEditEleventhMark(e.target.value)}
                          placeholder="e.g. 88.5"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-slate-800 block">{currentStudent.eleventh_mark ? `${currentStudent.eleventh_mark}%` : <span className="text-slate-400 italic">Not Added</span>}</span>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">12th Mark (%)</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editTwelfthMark}
                          onChange={e => setEditTwelfthMark(e.target.value)}
                          placeholder="e.g. 94.0"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-slate-800 block">{currentStudent.twelfth_mark ? `${currentStudent.twelfth_mark}%` : <span className="text-slate-400 italic">Not Added</span>}</span>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">School Group</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editAcademicGroup}
                          onChange={e => setEditAcademicGroup(e.target.value)}
                          placeholder="e.g. Computer Science"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        <span className="text-xs font-extrabold text-slate-900 block">{currentStudent.academic_group || <span className="text-slate-400 italic">Not Added</span>}</span>
                      )}
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Medium of Study</span>
                      {isEditingProfile ? (
                        <select aria-label="Medium of Study"
                          value={editMedium}
                          onChange={e => setEditMedium(e.target.value)}
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800 cursor-pointer"
                        >
                          <option value="">Select Medium</option>
                          <option value="English">English</option>
                          <option value="Tamil">Tamil</option>
                          <option value="Other">Other</option>
                        </select>
                      ) : (
                        <span className="text-xs font-extrabold text-slate-900 block">{currentStudent.medium || <span className="text-slate-400 italic">Not Added</span>}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 4: Professional Portfolios & Practice Hubs */}
                <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-card space-y-5 lg:col-span-2">
                  <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                    <Sparkles className="h-5 w-5 text-amber-600" />
                    <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">Portfolios & Coding Profiles</h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
                    {/* LinkedIn */}
                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">LinkedIn Profile</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editLinkedinLink}
                          onChange={e => setEditLinkedinLink(e.target.value)}
                          placeholder="linkedin.com/in/username"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        (() => {
                          const val = currentStudent.linkedin_link;
                          if (!val) return <span className="text-xs text-slate-400 italic">Not Added</span>;
                          const href = val.startsWith("http") ? val : `https://${val}`;
                          return <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-amber-600 hover:underline break-all">{val}</a>;
                        })()
                      )}
                    </div>

                    {/* GitHub */}
                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block flex items-center gap-1.5">
                        GitHub ID
                        {(currentStudent.department?.toLowerCase().includes("computer") || /\bcs\b/i.test(currentStudent.department || "") || /\bcs\b/i.test(currentStudent.classGroup || "")) && (
                          <span className="px-1.5 py-0.2 rounded bg-rose-50 border border-rose-100 text-rose-700 text-[8px] font-extrabold uppercase shrink-0">Mandatory for CS</span>
                        )}
                      </span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editGithubId}
                          onChange={e => setEditGithubId(e.target.value)}
                          placeholder="e.g. githubusername"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        (() => {
                          const val = currentStudent.github_id;
                          if (!val) return <span className="text-xs text-slate-400 italic">Not Added</span>;
                          const href = `https://github.com/${val.replace(/@/, "")}`;
                          return <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-amber-600 hover:underline break-all">{val}</a>;
                        })()
                      )}
                    </div>

                    {/* Project Drive Link */}
                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Project Drive Link</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editProjectDriveLink}
                          onChange={e => setEditProjectDriveLink(e.target.value)}
                          placeholder="drive.google.com/..."
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        (() => {
                          const val = currentStudent.project_drive_link;
                          if (!val) return <span className="text-xs text-slate-400 italic">Not Added</span>;
                          const href = val.startsWith("http") ? val : `https://${val}`;
                          return <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-amber-600 hover:underline break-all">Google Drive Folder Link</a>;
                        })()
                      )}
                    </div>

                    {/* HackerRank Profile Link */}
                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">HackerRank Profile</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editHackerrankLink}
                          onChange={e => setEditHackerrankLink(e.target.value)}
                          placeholder="hackerrank.com/username"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        (() => {
                          const val = currentStudent.hackerrank_link;
                          if (!val) return <span className="text-xs text-slate-400 italic">Not Added</span>;
                          const href = val.startsWith("http") ? val : `https://${val}`;
                          return <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-amber-600 hover:underline break-all">{val}</a>;
                        })()
                      )}
                    </div>

                    {/* LeetCode Profile Link */}
                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">LeetCode Profile</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editLeetcodeLink}
                          onChange={e => setEditLeetcodeLink(e.target.value)}
                          placeholder="leetcode.com/username"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        (() => {
                          const val = currentStudent.leetcode_link;
                          if (!val) return <span className="text-xs text-slate-400 italic">Not Added</span>;
                          const href = val.startsWith("http") ? val : `https://${val}`;
                          return <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-amber-600 hover:underline break-all">{val}</a>;
                        })()
                      )}
                    </div>

                    {/* Figma Profile */}
                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Figma Profile</span>
                      {isEditingProfile ? (
                        <input
                          type="text"
                          value={editFigmaLink}
                          onChange={e => setEditFigmaLink(e.target.value)}
                          placeholder="figma.com/@username"
                          className="w-full px-3 py-1.5 border border-slate-200 rounded-xl bg-white text-xs font-bold focus:ring-1 focus:ring-amber-500 outline-none text-slate-800"
                        />
                      ) : (
                        (() => {
                          const val = currentStudent.figma_link;
                          if (!val) return <span className="text-xs text-slate-400 italic">Not Added</span>;
                          const href = val.startsWith("http") ? val : `https://${val}`;
                          return <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-amber-600 hover:underline break-all">{val}</a>;
                        })()
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Coding & Competitive Programming Performance Section */}
              <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-card space-y-6">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-amber-500 text-slate-950 flex items-center justify-center font-black text-sm shadow-xs">
                      &lt;/&gt;
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                        <span>Live Coding &amp; Contest Performance</span>
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Verified Standing
                        </span>
                      </h3>
                      <p className="text-[11px] text-slate-400 font-semibold mt-0.5">
                        Real-time algorithmic problems solved, college contest rankings, and verified competitive programming standing.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {codingStatsData?.collegeMatched && (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200">
                        {codingStatsData.collegeMatched}
                      </span>
                    )}
                  </div>
                </div>

                {loadingCodingStats && loadingCodingDetails ? (
                  <div className="p-8 text-center text-xs font-bold text-slate-400 animate-pulse flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
                    <span>Syncing latest LeetCode &amp; HackerRank metrics...</span>
                  </div>
                ) : (codingDetailsData?.configured === false || codingStatsData?.configured === false) ? (
                  <div className="p-6 rounded-xl border border-dashed border-amber-200 bg-amber-50/50 text-center space-y-1">
                    <p className="text-xs font-bold text-amber-900">Coding analytics database is not configured on this server</p>
                    <p className="text-xs text-amber-800/80">Ask Admin to set <code className="font-mono">HACKERRANK_LEETCODE_DB_URL</code> to display live LeetCode and HackerRank progress.</p>
                  </div>
                ) : (() => {
                  const lcInfo = codingDetailsData?.leetcode?.found ? codingDetailsData.leetcode : codingStatsData?.leetcode;
                  const hrDetail = codingDetailsData?.hackerrank;
                  const hrSummary = codingStatsData?.hackerrank;
                  const hrFound = Boolean(hrDetail?.found || hrSummary?.found);
                  const hrSolved = Number(hrDetail?.totalSolved ?? hrSummary?.solved ?? 0);
                  const hrAttempted = Number(hrDetail?.totalAttempted ?? hrSummary?.attempted ?? 0);
                  const hrPoints = Number(
                    hrSummary?.computedScore ??
                      (Array.isArray(hrDetail?.contests)
                        ? hrDetail.contests.reduce((acc: number, c: any) => acc + Number(c.points || 0), 0)
                        : 0)
                  );
                  const hrContestsCount = Number(hrDetail?.contestsCount || 0);
                  const hrUsername = hrDetail?.username || hrSummary?.username || null;
                  const hrProfileUrl =
                    hrDetail?.profileUrl ||
                    hrSummary?.profileUrl ||
                    contestData?.hackerrank?.contestUrl ||
                    "https://www.hackerrank.com/contests";
                  const lcProblems: any[] = Array.isArray(codingDetailsData?.leetcode?.problems) ? codingDetailsData.leetcode.problems : [];
                  const lcMonthly: any[] = Array.isArray(codingDetailsData?.leetcode?.monthlyActivity) ? codingDetailsData.leetcode.monthlyActivity : [];
                  const hrQuestions: any[] = Array.isArray(hrDetail?.questions) ? hrDetail.questions : [];
                  const q = codingDetailSearch.trim().toLowerCase();
                  const filteredLcProblems = lcProblems.filter((p) =>
                    !q || `${p.title || ""} ${p.difficulty || ""} ${p.topic || ""} ${p.domain || ""}`.toLowerCase().includes(q)
                  );
                  const filteredHrQuestions = hrQuestions.filter((item) =>
                    !q || `${item.question || ""} ${item.contestName || ""} ${item.topic || ""} ${item.category || ""}`.toLowerCase().includes(q)
                  );

                  return (
                  <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {/* LeetCode Card */}
                    <div className="p-5 rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50/40 via-white to-orange-50/30 shadow-xs space-y-4 relative overflow-hidden">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="h-9 w-9 rounded-xl bg-slate-900 border border-amber-500/30 flex items-center justify-center shadow-xs p-1.5">
                            <LeetCodeLogo className="h-6 w-6" />
                          </div>
                          <div>
                            <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">LeetCode Progress</h4>
                            <p className="text-xs text-slate-500 font-medium">
                              {lcInfo?.username ? `@${lcInfo.username}` : (currentStudent.leetcode_link ? "Linked Profile" : "Campus Algorithm Lab")}
                            </p>
                          </div>
                        </div>

                        {lcInfo?.ranking ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 tabular-nums">
                            Rank #{Number(lcInfo.ranking).toLocaleString()}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                            {lcInfo?.found ? "Active Solver" : "Unranked"}
                          </span>
                        )}
                      </div>

                      {/* Total Solved Hero Number */}
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-black text-slate-900 tabular-nums">
                          {lcInfo?.solvedTotal || 0}
                        </span>
                        <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                          Problems Solved
                        </span>
                      </div>

                      {/* Solved Difficulty Distribution Pills */}
                      <div className="grid grid-cols-3 gap-2">
                        <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200/70 text-center">
                          <span className="text-[11px] font-bold uppercase text-emerald-700 tracking-wider block">Easy</span>
                          <span className="text-sm font-black text-emerald-900 tabular-nums">{lcInfo?.solvedEasy || 0}</span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200/70 text-center">
                          <span className="text-[11px] font-bold uppercase text-amber-700 tracking-wider block">Medium</span>
                          <span className="text-sm font-black text-amber-900 tabular-nums">{lcInfo?.solvedMedium || 0}</span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200/70 text-center">
                          <span className="text-[11px] font-bold uppercase text-rose-700 tracking-wider block">Hard</span>
                          <span className="text-sm font-black text-rose-900 tabular-nums">{lcInfo?.solvedHard || 0}</span>
                        </div>
                      </div>

                      {/* Profile Action Link */}
                      <div className="pt-2 border-t border-amber-100 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 font-medium">
                          {lcInfo?.lastSyncedAt
                            ? `Last synced: ${new Date(lcInfo.lastSyncedAt).toLocaleDateString()}`
                            : "Auto-synced with institutional records"}
                        </span>
                        <a
                          href={lcInfo?.profileUrl || currentStudent.leetcode_link || contestData?.leetcode?.contestUrl || "https://leetcode.com"}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg hover:bg-amber-500 text-slate-950 text-xs font-black transition-all flex items-center gap-1 shadow-2xs shrink-0"
                          style={{ backgroundColor: chart.leetcode }}
                        >
                          <span>Open Profile</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>

                    {/* HackerRank Card */}
                    <div className="p-5 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/40 via-white to-teal-50/30 shadow-xs space-y-4 relative overflow-hidden">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="h-9 w-9 rounded-xl bg-slate-900 border border-emerald-500/30 flex items-center justify-center shadow-xs p-1.5">
                            <HackerRankLogo className="h-6 w-6" />
                          </div>
                          <div>
                            <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">HackerRank Progress</h4>
                            <p className="text-xs text-slate-500 font-medium truncate max-w-[200px]">
                              {hrContestsCount > 0
                                ? `${hrContestsCount} Campus Contest${hrContestsCount === 1 ? "" : "s"}`
                                : (hrSummary?.contestName || "Campus Weekly Contest")}
                            </p>
                          </div>
                        </div>

                        {hrSummary?.rank ? (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 tabular-nums">
                            Rank #{hrSummary.rank}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                            {hrFound ? "Active" : "Not synced"}
                          </span>
                        )}
                      </div>

                      {/* Contest Score / Solved Hero Numbers */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="bg-white/80 p-3 rounded-xl border border-emerald-100">
                          <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider block">Total Score</span>
                          <span className="text-2xl font-black text-slate-900 tabular-nums">
                            {Math.round(hrPoints)}
                          </span>
                        </div>
                        <div className="bg-white/80 p-3 rounded-xl border border-emerald-100">
                          <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider block">Questions Solved</span>
                          <span className="text-2xl font-black text-emerald-700 tabular-nums">
                            {hrSolved}
                            <span className="text-xs font-bold text-slate-400 ml-1">
                              / {hrAttempted || hrSummary?.totalQuestions || "—"}
                            </span>
                          </span>
                        </div>
                      </div>

                      {/* Additional Metrics Strip */}
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-600 bg-emerald-50/50 p-2.5 rounded-xl border border-emerald-100 tabular-nums">
                        <span>Attempted: <strong className="text-slate-900">{hrAttempted} Tasks</strong></span>
                        <span className="truncate max-w-[180px]">User: <strong className="text-slate-900">{hrUsername || "Not linked"}</strong></span>
                      </div>

                      {/* Contest Action Link */}
                      <div className="pt-2 border-t border-emerald-100 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 font-medium">
                          {hrDetail?.lastSyncedAt || hrSummary?.lastScrapedAt
                            ? `Last synced: ${new Date(hrDetail?.lastSyncedAt || hrSummary?.lastScrapedAt).toLocaleDateString()}`
                            : "College Leaderboard Sync"}
                        </span>
                        <a
                          href={hrProfileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg hover:bg-emerald-400 text-slate-950 text-xs font-black transition-all flex items-center gap-1 shadow-2xs shrink-0"
                          style={{ backgroundColor: chart.codeforces }}
                        >
                          <span>Open Profile</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  </div>

                  {/* Question-Level Solved Progress Breakdown */}
                  <div className="border-t border-slate-100 pt-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setCodingDetailTab("leetcode")}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                            codingDetailTab === "leetcode"
                              ? "bg-white text-slate-900 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          LeetCode Solved ({lcProblems.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setCodingDetailTab("hackerrank")}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                            codingDetailTab === "hackerrank"
                              ? "bg-white text-slate-900 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          HackerRank Questions ({hrQuestions.length})
                        </button>
                      </div>

                      <div className="relative w-full sm:w-64">
                        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={codingDetailSearch}
                          onChange={(e) => setCodingDetailSearch(e.target.value)}
                          placeholder={codingDetailTab === "leetcode" ? "Search problem or topic..." : "Search question or contest..."}
                          className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    {loadingCodingDetails ? (
                      <div className="py-6 text-center text-xs font-semibold text-slate-500 flex items-center justify-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
                        Loading solved questions...
                      </div>
                    ) : codingDetailTab === "leetcode" ? (
                      <div className="space-y-3">
                        {lcMonthly.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Monthly Activity:</span>
                            {lcMonthly.slice(0, 6).map((m: any) => (
                              <span key={m.ym} className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700 tabular-nums">
                                {m.ym}: <strong className="text-slate-900">{m.submissions}</strong>
                              </span>
                            ))}
                          </div>
                        )}
                        {filteredLcProblems.length === 0 ? (
                          <p className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/40">
                            {lcProblems.length === 0
                              ? "No tracked LeetCode practice problems recorded yet."
                              : "No LeetCode problems match your search."}
                          </p>
                        ) : (
                          <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 max-h-80 overflow-y-auto">
                            {filteredLcProblems.map((p: any) => {
                              const diffCls =
                                p.difficulty === "Easy"
                                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                  : p.difficulty === "Medium"
                                    ? "bg-amber-50 text-amber-900 border-amber-200"
                                    : p.difficulty === "Hard"
                                      ? "bg-rose-50 text-rose-800 border-rose-200"
                                      : "bg-slate-100 text-slate-700 border-slate-200";
                              return (
                                <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white hover:bg-slate-50/70">
                                  <div className="min-w-0 flex-1">
                                    {p.url ? (
                                      <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-slate-900 hover:text-amber-700 hover:underline inline-flex items-center gap-1 truncate max-w-full">
                                        <span className="truncate">{p.title}</span>
                                        <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" />
                                      </a>
                                    ) : (
                                      <p className="text-xs font-bold text-slate-900 truncate">{p.title}</p>
                                    )}
                                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                      {[p.topic, p.domain, p.completedAt ? new Date(p.completedAt).toLocaleDateString() : null].filter(Boolean).join(" · ") || "LeetCode Problem"}
                                    </p>
                                  </div>
                                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${diffCls}`}>
                                    {p.difficulty || "Unknown"}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : filteredHrQuestions.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/40">
                        {hrQuestions.length === 0
                          ? "No HackerRank contest questions recorded yet."
                          : "No HackerRank questions match your search."}
                      </p>
                    ) : (
                      <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 max-h-80 overflow-y-auto">
                        {filteredHrQuestions.map((item: any, idx: number) => (
                          <div key={`${item.contestSlug}-${item.question}-${idx}`} className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white hover:bg-slate-50/70">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 truncate">{item.question}</p>
                              <p className="text-[11px] text-slate-500 truncate mt-0.5 tabular-nums">
                                {[
                                  item.contestName,
                                  item.topic || item.category || null,
                                  `${Math.round(item.points)}/${Math.round(item.maxScore || item.points || 0)} pts`,
                                  item.firstSolvedAt ? new Date(item.firstSolvedAt).toLocaleDateString() : null,
                                ].filter(Boolean).join(" · ")}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                                item.solved
                                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                  : item.attempted
                                    ? "bg-amber-50 text-amber-900 border-amber-200"
                                    : "bg-slate-100 text-slate-600 border-slate-200"
                              }`}
                            >
                              {item.solved ? "Solved" : item.attempted ? "Attempted" : "Pending"}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  </div>
                  );
                })()}
              </div>

              {/* Honors & Student Achievements Section */}
              <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-card space-y-5">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                      <Award className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                        <span>Honors, Accolades &amp; Achievements</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200">
                          {studentAchievements.length} Verified
                        </span>
                      </h3>
                      <p className="text-[11px] text-slate-400 font-semibold mt-0.5">
                        Hackathon wins, symposium recognitions, paper publications, and campus honors verified by Campus Management.
                      </p>
                    </div>
                  </div>
                </div>

                {loadingStudentAchievements ? (
                  <div className="p-8 text-center text-xs font-bold text-slate-400 animate-pulse">
                    Loading student accolades...
                  </div>
                ) : studentAchievements.length === 0 ? (
                  <div className="p-8 border border-dashed border-slate-200 rounded-2xl text-center space-y-2 bg-slate-50/50">
                    <Award className="h-8 w-8 text-slate-300 mx-auto" />
                    <h4 className="text-xs font-extrabold text-slate-700">No Verified Achievements Logged Yet</h4>
                    <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
                      Achievements recorded by the Campus Manager for hackathons, paper presentations, and sports meets will be highlighted here.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {studentAchievements.map((ach) => {
                      const isTopPrize = ["Winner", "1st Place", "Gold Medalist"].includes(ach.badge);
                      let achPhotosList: string[] = [];
                      if (ach.photos) {
                        try {
                          achPhotosList = typeof ach.photos === "string" ? JSON.parse(ach.photos) : (Array.isArray(ach.photos) ? ach.photos : []);
                        } catch (_) {
                          achPhotosList = [ach.photos];
                        }
                      }

                      return (
                        <div
                          key={ach.id}
                          className="p-5 rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50/50 shadow-card hover:shadow-card-lg transition-all flex flex-col justify-between space-y-3 relative overflow-hidden group"
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wide border ${isTopPrize
                                  ? "bg-amber-100 text-amber-800 border-amber-300"
                                  : ach.badge === "Runner-Up" || ach.badge === "2nd Place" || ach.badge === "Silver Medalist"
                                    ? "bg-slate-100 text-slate-800 border-slate-300"
                                    : ach.badge === "Paper Published" || ach.badge === "Certification"
                                      ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                      : "bg-amber-100 text-amber-800 border-amber-200"
                                  }`}
                              >
                                {ach.badge || "Accolade"}
                              </span>

                              <span className="text-[10.5px] font-mono font-bold text-slate-400">
                                {ach.date_str || "Verified"}
                              </span>
                            </div>

                            <div>
                              <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-amber-600 block">
                                {ach.category || "Accolade"}
                              </span>
                              <h4 className="text-sm font-black text-slate-900 leading-snug mt-0.5">
                                {ach.title}
                              </h4>
                              {ach.topic && (
                                <p className="text-xs font-bold text-slate-900 mt-1 flex items-center gap-1">
                                  <span className="text-[10px] uppercase font-black text-slate-400">Topic:</span>
                                  <span>{ach.topic}</span>
                                </p>
                              )}
                            </div>

                            {ach.event_name && (
                              <div className="p-2 rounded-xl bg-slate-100/70 border border-slate-200/60 text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                                <Sparkles className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                                <span className="truncate">Event: <strong className="text-slate-900">{ach.event_name}</strong></span>
                              </div>
                            )}

                            {ach.reward_prize && (
                              <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-black text-emerald-900 flex items-center gap-1.5">
                                <Award className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                <span>Prize: {ach.reward_prize}</span>
                              </div>
                            )}

                            {ach.description && (
                              <p className="text-xs text-slate-600 line-clamp-2 font-normal leading-relaxed">
                                {ach.description}
                              </p>
                            )}
                          </div>

                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap text-xs">
                            {ach.proof_link ? (
                              <a
                                href={ach.proof_link.startsWith("http") ? ach.proof_link : `https://${ach.proof_link}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 hover:text-amber-800 hover:underline"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                <span>Certificate Proof</span>
                              </a>
                            ) : (
                              <span className="text-[10px] text-slate-400 font-semibold">Campus Verified</span>
                            )}

                            {achPhotosList.length > 0 && (
                              <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                                {achPhotosList.length} photo(s)
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Attendance & Engagement Stats Card */}
              <div className="bg-pastel-blue p-6 rounded-2xl border-transparent shadow-sm space-y-6">
                <h3 className="text-xs font-black text-slate-600 uppercase tracking-widest font-sans">Attendance Performance Stats</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 text-center">
                  <div className="p-4 bg-white/80 rounded-xl border border-slate-100/40">
                    <span className="text-3xl font-extrabold text-slate-900">{overallPercentage.toFixed(1)}%</span>
                    <span className="text-[9px] text-slate-500 font-extrabold uppercase tracking-wider block mt-1">Average Attendance</span>
                  </div>
                  <div className="p-4 bg-white/80 rounded-xl border border-slate-100/40">
                    <span className="text-3xl font-extrabold text-slate-900">{(overallPercentage / 20).toFixed(2)}</span>
                    <span className="text-[9px] text-slate-500 font-extrabold uppercase tracking-wider block mt-1">Attendance GPA</span>
                  </div>
                  <div className="p-4 bg-white/80 rounded-xl border border-slate-100/40">
                    <span className="text-3xl font-extrabold text-slate-900">{totalClasses}</span>
                    <span className="text-[9px] text-slate-500 font-extrabold uppercase tracking-wider block mt-1">Total Slots Marked</span>
                  </div>
                  <div className="p-4 bg-white/80 rounded-xl border border-slate-100/40">
                    <span className="text-3xl font-extrabold text-slate-900">{presentClasses}</span>
                    <span className="text-[9px] text-slate-500 font-extrabold uppercase tracking-wider block mt-1">Present Intervals</span>
                  </div>
                </div>
              </div>
            </form>
          </div>
          );
        })()}
        {/* Tab: 1-on-1 Structured Interviews, GMeet & Rubric Assessment Hub */}
        {activeTab === "interviews" && (() => {
          // Flatten student slots and evaluations across both context and dynamic fetch
          const allSlots: any[] = [];
          const allEvals: any[] = [];

          // 1. From dynamically fetched interviews
          studentInterviewsList.forEach(iv => {
            if (Array.isArray(iv.student_slots)) {
              iv.student_slots.forEach((s: any) => {
                const isStudentMatch = matchesInterviewStudent(s, currentStudent);
                if (isStudentMatch) allSlots.push({ ...s, interviewType: iv.type, preferred_start_time: iv.preferred_start_time });
              });
            }
            if (Array.isArray(iv.evaluations)) {
              iv.evaluations.forEach((e: any) => {
                const isStudentMatch = matchesInterviewStudent(e, currentStudent);
                if (isStudentMatch) allEvals.push({ ...e, subject: iv.subject, target_date: iv.target_date, interviewType: iv.type });
              });
            }
          });

          // 2. From global context (fallback if dynamic not populated)
          if (allEvals.length === 0 && Array.isArray(interviewEvaluations)) {
            interviewEvaluations.forEach((e: any) => {
              if (matchesInterviewStudent(e, currentStudent)) {
                allEvals.push(e);
              }
            });
          }

          // Deduplicate
          const uniqueSlots = Array.from(new Map(allSlots.map(s => [s.id || `${s.interview_id}_${s.slot_start_time}`, s])).values());
          const uniqueEvals = Array.from(new Map(allEvals.map(e => [e.id || `${e.interview_id}_${e.student_id}`, e])).values());

          const upcomingSlots = uniqueSlots.filter(s => s.status !== "completed" && s.status !== "absent");
          const evaluatedCount = uniqueEvals.length;
          const clearedCount = uniqueEvals.filter(e => (e.status || "").toLowerCase().includes("clear")).length;
          const avgScore = evaluatedCount > 0
            ? (uniqueEvals.reduce((acc, e) => acc + (Number(e.total_score) || 0), 0) / evaluatedCount).toFixed(1)
            : "—";

          return (
            <div className="space-y-6 animate-fadeIn pb-12">
              {/* Header Card */}
              <div className="bg-white rounded-2xl p-6 border border-slate-100 shadow-card flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="h-12 w-12 rounded-2xl bg-slate-900 text-amber-500 flex items-center justify-center shadow-sm shrink-0 border border-slate-800">
                    <Award className="h-6 w-6" />
                  </div>
                  <div>
                    <h1 className="text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
                      1-on-1 Structured Technical Interviews
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200/80">
                        Live Portal
                      </span>
                    </h1>
                    <p className="text-xs text-slate-400 font-medium mt-0.5">
                      Individual 15-minute faculty assessments, real Google Meet video conferences, and multi-pillar rubric scorecards.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => studentInterviewsQuery.refetch()}
                    disabled={loadingStudentInterviews}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 text-xs font-bold transition-all cursor-pointer shadow-xs disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingStudentInterviews ? "animate-spin" : ""}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* KPI Analytics Summary Bar */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card flex items-center gap-3.5">
                  <div className="h-10 w-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                    <Calendar className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wider block">Upcoming Slots</span>
                    <span className="text-xl font-black text-slate-900">{upcomingSlots.length}</span>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card flex items-center gap-3.5">
                  <div className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wider block">Cleared Sessions</span>
                    <span className="text-xl font-black text-emerald-600">{clearedCount}</span>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card flex items-center gap-3.5">
                  <div className="h-10 w-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wider block">Avg Rubric Score</span>
                    <span className="text-xl font-black text-amber-700">{avgScore} {avgScore !== "—" ? "/ 10" : ""}</span>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-emerald-200 shadow-card flex items-center gap-3.5 bg-emerald-50/20">
                  <div className="h-10 w-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <Activity className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] text-emerald-700 font-extrabold uppercase tracking-wider block">Period Attendance Sync</span>
                    <span className="text-xs font-black text-emerald-800 flex items-center gap-1 mt-0.5">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                      Active & Synchronized
                    </span>
                  </div>
                </div>
              </div>

              {/* Section 1: Upcoming Scheduled Interview Slots */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <Video className="h-4 w-4 text-amber-600" />
                      Scheduled 15-Minute Interview Sessions
                    </h2>
                    <p className="text-[11px] text-slate-400 font-semibold mt-0.5">
                      Join your Google Meet call at your exact allocated time window. Your timetable period attendance will update automatically.
                    </p>
                  </div>
                  <span className="text-xs font-extrabold text-slate-400 bg-slate-100 px-2.5 py-1 rounded-full">
                    {upcomingSlots.length} Active
                  </span>
                </div>

                {upcomingSlots.length === 0 ? (
                  <div className="p-8 bg-white border border-dashed border-slate-200 rounded-2xl text-center space-y-3">
                    <div className="h-12 w-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                      <Calendar className="h-6 w-6" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-slate-800">No Upcoming Interviews Scheduled</h3>
                      <p className="text-xs text-slate-400 max-w-md mx-auto font-medium">
                        When an internal or external faculty evaluation is scheduled for your cohort, your dedicated 15-minute slot, Google Meet link, and calendar invite will appear here.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {upcomingSlots.map((slot) => {
                      const isInternal = slot.interviewType === "internal" || slot.mode === "in_person";
                      const meetUrl = !isInternal ? slot.gmeet_link : null;
                      const calUrl = !isInternal ? slot.gcal_link : null;

                      return (
                        <div
                          key={slot.id || `${slot.interview_id}_${slot.slot_start_time}`}
                          className="bg-white rounded-2xl border border-slate-100 shadow-card hover:shadow-card-lg transition-all duration-200 p-5 space-y-4 flex flex-col justify-between relative overflow-hidden group"
                        >
                          <div className="absolute top-0 inset-x-0 h-1 bg-amber-500" />

                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full inline-block mb-1.5 border ${isInternal
                                  ? "bg-teal-50 text-teal-700 border-teal-200/80"
                                  : "bg-amber-50 text-amber-800 border-amber-200/80"
                                  }`}>
                                  {isInternal ? "Internal Campus Evaluation (In-Person)" : "External Zone Panel (Virtual)"}
                                </span>
                                <h3 className="text-sm font-black text-slate-900 line-clamp-1">{slot.subject || "Technical Interview"}</h3>
                              </div>
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                                {slot.status || "Scheduled"}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
                              <div className="flex items-center gap-2 text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                                <Calendar className="h-4 w-4 text-amber-500 shrink-0" />
                                <div>
                                  <span className="text-[9px] font-extrabold text-slate-400 uppercase block">Date</span>
                                  <span className="font-bold text-slate-800">{slot.target_date || "Upcoming"}</span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                                <Clock className="h-4 w-4 text-amber-600 shrink-0" />
                                <div>
                                  <span className="text-[9px] font-extrabold text-slate-400 uppercase block">Allocated Slot</span>
                                  <span className="font-bold text-slate-800 truncate block">
                                    {slot.slot_start_time ? `${slot.slot_start_time} - ${slot.slot_end_time || ""}` : "Assigned Window"}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="p-2.5 rounded-xl bg-slate-50/80 border border-slate-100 text-xs flex items-center justify-between">
                              <span className="text-slate-500 font-medium">Evaluator:</span>
                              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                                <User className="h-3.5 w-3.5 text-slate-400" />
                                {slot.mentor_name || "Assigned Faculty Member"}
                              </span>
                            </div>

                            {isInternal && (
                              <div className="p-2.5 rounded-lg bg-teal-50/70 border border-teal-200 text-[10.5px] text-teal-900 flex items-start gap-2">
                                <MapPin className="h-4 w-4 text-teal-600 shrink-0 mt-0.5" />
                                <div>
                                  <strong className="block font-bold">Venue: In-Person Faculty Cabin / Lab</strong>
                                  <span>Report directly to the assigned faculty room for your 15-minute evaluation slot.</span>
                                </div>
                              </div>
                            )}

                            <div className="p-2 rounded-lg bg-emerald-50/60 border border-emerald-100 text-[10.5px] text-emerald-800 flex items-center gap-1.5">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              <span>Period Attendance will automatically mark <strong>Present</strong> upon faculty evaluation.</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                            {isInternal ? (
                              <div className="flex-1 py-2.5 px-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center gap-2">
                                <User className="h-4 w-4 text-teal-600" />
                                <span>In-Person Campus Interview</span>
                              </div>
                            ) : (
                              <>
                                {calUrl && (
                                  <a
                                    href={calUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-bold transition-all"
                                    title="Add to Google Calendar"
                                  >
                                    <Calendar className="h-3.5 w-3.5 text-amber-600" />
                                    <span className="hidden sm:inline">Add to Cal</span>
                                  </a>
                                )}
                                {meetUrl ? (
                                  <a
                                    href={meetUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex-1 btn-gradient py-2.5 rounded-xl text-xs font-extrabold text-white flex items-center justify-center gap-2 shadow-sm hover:opacity-95 transition-all cursor-pointer"
                                  >
                                    <Video className="h-4 w-4" />
                                    <span>Join Google Meet</span>
                                    <ExternalLink className="h-3 w-3 opacity-80" />
                                  </a>
                                ) : (
                                  <div className="flex-1 py-2.5 px-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-500 text-xs font-medium text-center">
                                    Virtual Room Link Pending
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Section 2: Completed Evaluations & Multi-Criteria Rubric Breakdown */}
              <div className="space-y-4 pt-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-amber-500" />
                      Interview Performance & Rubric Evaluations
                    </h2>
                    <p className="text-[11px] text-slate-400 font-semibold mt-0.5">
                      Scorecards, faculty remarks, and criteria breakdown.
                    </p>
                  </div>
                  <span className="text-xs font-extrabold text-slate-400 bg-slate-100 px-2.5 py-1 rounded-full">
                    {uniqueEvals.length} Completed
                  </span>
                </div>

                {uniqueEvals.length === 0 ? (
                  <div className="p-8 bg-white border border-dashed border-slate-200 rounded-2xl text-center space-y-2">
                    <div className="h-12 w-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                      <Award className="h-6 w-6" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-800">No Evaluations Recorded Yet</h3>
                    <p className="text-xs text-slate-400 max-w-sm mx-auto font-medium">
                      Your completed interview marks, rubrics, and faculty feedback will appear here once submitted.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {uniqueEvals.map((ev) => {
                      const isAbsent = ev.attendance === "absent" || (ev.status || "").toLowerCase() === "absent";
                      const isCleared = !isAbsent && (Number(ev.total_score) >= 6 || (ev.status || "").toLowerCase().includes("clear"));

                      return (
                        <div
                          key={ev.id || `${ev.interview_id}_${ev.student_id}`}
                          className="bg-white rounded-2xl border border-slate-100 shadow-card p-6 space-y-5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                  {ev.interviewType === "external" ? "External Evaluation" : "Internal Evaluation"}
                                </span>
                                <span className="text-xs text-slate-400 font-semibold">{ev.target_date || "Completed"}</span>
                              </div>
                              <h3 className="text-base font-extrabold text-slate-900 mt-1">{ev.subject || "Technical Interview"}</h3>
                              <p className="text-xs text-slate-500 font-medium">Evaluated by <strong className="text-slate-800">{ev.mentor_name || "Faculty Panel"}</strong></p>
                            </div>

                            <div className="flex items-center gap-3">
                              <div className="text-right">
                                <span className="text-[9px] text-slate-400 font-bold uppercase block">Overall Score</span>
                                <span className={`text-2xl font-black ${isAbsent ? "text-rose-600" : isCleared ? "text-emerald-600" : "text-amber-600"}`}>
                                  {isAbsent ? "0" : ev.total_score} <span className="text-xs text-slate-400 font-bold">/ 10</span>
                                </span>
                              </div>
                              <span className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider ${isAbsent
                                ? "bg-rose-50 text-rose-700 border border-rose-200"
                                : isCleared
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-amber-50 text-amber-700 border border-amber-200"
                                }`}>
                                {isAbsent ? "Absent" : isCleared ? "Cleared" : "Needs Work"}
                              </span>
                            </div>
                          </div>

                          {isAbsent ? (
                            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
                              <span>Candidate was recorded absent for this interview session. The timetable period attendance reflects <strong>Absent</strong>.</span>
                            </div>
                          ) : (
                            <>
                              {/* 4-Criteria Rubric Grid */}
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-center space-y-1">
                                  <span className="text-[9px] text-slate-400 font-extrabold uppercase tracking-wider block">Communication</span>
                                  <span className="text-lg font-black text-slate-800">{ev.communication_score ?? "—"} <span className="text-[10px] text-slate-400 font-bold">/ 10</span></span>
                                </div>
                                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-center space-y-1">
                                  <span className="text-[9px] text-slate-400 font-extrabold uppercase tracking-wider block">Content & Concept</span>
                                  <span className="text-lg font-black text-slate-800">{ev.content_score ?? "—"} <span className="text-[10px] text-slate-400 font-bold">/ 10</span></span>
                                </div>
                                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-center space-y-1">
                                  <span className="text-[9px] text-slate-400 font-extrabold uppercase tracking-wider block">Technical Skill</span>
                                  <span className="text-lg font-black text-slate-800">{ev.technical_score ?? "—"} <span className="text-[10px] text-slate-400 font-bold">/ 10</span></span>
                                </div>
                                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-center space-y-1">
                                  <span className="text-[9px] text-slate-400 font-extrabold uppercase tracking-wider block">Confidence</span>
                                  <span className="text-lg font-black text-slate-800">{ev.confidence_score ?? "—"} <span className="text-[10px] text-slate-400 font-bold">/ 10</span></span>
                                </div>
                              </div>

                              {/* Remarks */}
                              {ev.remarks && (
                                <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-100 space-y-1">
                                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Evaluator Feedback</span>
                                  <p className="text-xs text-slate-700 font-medium italic">"{ev.remarks}"</p>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </main>

      <QuickJumpPalette
        isOpen={isJumpOpen}
        onClose={() => setIsJumpOpen(false)}
        tabs={STUDENT_JUMP_TABS}
        query={jumpQuery}
        setQuery={setJumpQuery}
        onSelect={(id) => setActiveTab(id as any)}
        placeholderHint="Try “timetable”, “skills” or “fees”."
      />
    </div>
  );
};
