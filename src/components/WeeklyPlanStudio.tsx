"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiFetch";
import { qk } from "@/lib/queryKeys";
import {
  CalendarRange,
  Calendar,
  Clock,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  FileText,
  User,
  Building2,
  Plus,
  Trash2,
  Save,
  Send,
  Download,
  Upload,
  Search,
  Filter,
  RefreshCw,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Check,
  X,
  MessageSquare,
  ShieldCheck,
  FileSpreadsheet,
  Layers,
  Sparkles,
  Edit2,
  BarChart3,
  HelpCircle,
  ArrowRight,
  Info,
  CheckCircle,
  Clock3,
  SlidersHorizontal,
  CalendarDays,
  Copy,
  Loader2
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  ActionDropdownButton
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/context/ToastContext";
import { useApp } from "@/context/AppContext";
import { getCollegePeriodTimeSlots, isCohortMatching, isSkillSubject, parseCohort, parseTimeToMinutes, isTimeSlotMatch, getExplicitSemesterNumber, toSemesterNumber, findSlotForCohortSubject, resolveSubjectKindBadge } from "@/lib/utils";
import { SubjectKindBadgePill } from "@/components/ui/subject-kind-badge";
import { isWeeklyPlanInSmeScope, type ResolvedSmeScope } from "@/lib/smeScope";
import {
  buildPlanRefMap,
  formatPlanRef,
  computeWeekWrap,
  countQueueBuckets,
  formatShortDate,
  groupSessionTasksByDay,
  isoDateWeekday,
  planQueueBucket,
  sortPlansForQueue,
  getWeekDateRangeFromPlans,
  getCurrentWeekFromPlans,
  getWeekCounts,
  getAvailableWeeks,
  formatWeekDateRange,
  type DailySessionTask,
  type DayGroup,
  type PlanQueueBucket,
  type QueueCounts,
  type WeekWrap
} from "@/lib/weeklyPlanSchedule";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Dialog } from "@/components/ui/dialog";
import { PlanViewPopup } from "@/components/weekly-plan/PlanViewPopup";
import { SubmitPlanModal } from "@/components/weekly-plan/SubmitPlanModal";
import { MentorPlanAccordion } from "@/components/weekly-plan/MentorPlanAccordion";
import { WeekFilterDropdown, type WeekOption } from "@/components/weekly-plan/WeekFilterDropdown";

const isExactSubjectMatch = (a?: string | null, b?: string | null): boolean => {
  const n1 = String(a || "").toLowerCase().replace(/\s+/g, " ").trim();
  const n2 = String(b || "").toLowerCase().replace(/\s+/g, " ").trim();
  return Boolean(n1 && n2 && n1 === n2);
};

/** Client-minted plan id in the server's WP_<ms>_<hex> format. Every plan-creation
 *  request carries an id; the server reads by it (then by week/class/subject) before
 *  writing, so re-saves update the same row instead of duplicating it. */
const newPlanId = () =>
  `WP_${Date.now()}_${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}`;

// Cohort matcher that never merges different sections (e.g. Section A vs Section B)
const isCohortWithSectionMatch = (a?: string | null, b?: string | null): boolean => {
  const s1 = String(a || "").trim();
  const s2 = String(b || "").trim();
  if (!s1 || !s2) return false;
  if (s1.toLowerCase() === s2.toLowerCase()) return true;
  const sec1 = parseCohort(s1).section || "";
  const sec2 = parseCohort(s2).section || "";
  if (sec1 !== sec2) return false;
  return isCohortMatching(s1, s2);
};

/* Re-exported so existing imports of DailySessionTask from this module keep working. */
export type { DailySessionTask, DayGroup, WeekWrap } from "@/lib/weeklyPlanSchedule";

export interface WeeklyPlanRecord {
  id: string;
  college_id: string;
  mentor_id: string;
  mentor_name?: string;
  department?: string;
  subject: string;
  class_group: string;
  week_number: number;
  start_date?: string;
  end_date?: string;
  unit?: string;
  topics_planned?: string;
  session_plan: string | DailySessionTask[];
  learning_objectives?: string;
  teaching_mode?: string;
  material_url?: string;
  status: "Draft" | "Submitted" | "Verified" | "Needs Revision";
  cam_feedback?: string;
  sme_remarks?: string;
  verified_by?: string;
  verified_at?: string;
  created_at?: string;
  updated_at?: string;
  /** Mentor Skill Development Tracker enrichment from /api/weekly-plan GET */
  subject_type?: "Skill" | "Academic";
  /** Last review-relevant timestamp (updated_at) surfaced by GET for queue aging. */
  submitted_at?: string;
  /** Append-only decision trail (SME/CM verify + revision requests). */
  review_history?: PlanReviewEntry[];
  revision_count?: number;
  skill_verdict?: {
    verdict: "pending" | "cleared" | "not_cleared" | "needs_revision";
    score: number | null;
    remarks: string | null;
    verified_by: string | null;
    verified_at: string | null;
  };
}

export interface WeeklyPlanAuditSummary {
  totalPlans: number;
  totalPlannedTopics: number;
  completedPlannedTopics: number;
  pendingPlannedTopics: number;
  completionPercentage: number;
  smeStatusBreakdown: {
    verified: number;
    submitted: number;
    needsRevision: number;
    draft: number;
  };
  demos?: {
    total: number;
    completed: number;
    pending: number;
    list?: any[];
  };
  conductedTrackerCount?: number;
}

export const TEACHING_MODES = [
  "Theory",
  "Lab / Practical",
  "Hands-on Coding",
  "Project Work",
  "Assessment / Quiz",
  "Revision"
] as const;

export const DAY_ORDER_OPTIONS = [
  "Day 1",
  "Day 2",
  "Day 3",
  "Day 4",
  "Day 5",
  "Day 6"
];

// Helper: Normalize Excel Date serials, slash, or dash strings to YYYY-MM-DD
export function parseExcelDate(val: any): string {
  if (!val) return "";
  if (typeof val === "number") {
    // Excel date serial number to JS Date
    const jsDate = new Date(Math.round((val - 25569) * 86400 * 1000));
    if (!isNaN(jsDate.getTime())) {
      return jsDate.toISOString().split("T")[0];
    }
  }
  const s = String(val).trim();
  // Check if DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, "0");
    const m = dmyMatch[2].padStart(2, "0");
    const y = dmyMatch[3];
    return `${y}-${m}-${d}`;
  }
  // Check if YYYY-MM-DD
  const ymdMatch = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymdMatch) {
    const y = ymdMatch[1];
    const m = ymdMatch[2].padStart(2, "0");
    const d = ymdMatch[3].padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return s;
}

// Helper: Fuzzy normalize Teaching Mode
export function normalizeTeachingMode(val: any): "Theory" | "Lab / Practical" | "Hands-on Coding" | "Project Work" | "Assessment / Quiz" | "Revision" {
  const s = String(val || "").toLowerCase();
  if (s.includes("lab") || s.includes("practical")) return "Lab / Practical";
  if (s.includes("coding") || s.includes("hands")) return "Hands-on Coding";
  if (s.includes("quiz") || s.includes("test") || s.includes("assess")) return "Assessment / Quiz";
  if (s.includes("project")) return "Project Work";
  if (s.includes("revision")) return "Revision";
  return "Theory";
}

// Helper: Compute calendar date for a given day offset from start date
export function getDateForDay(dayName: string, startDateStr?: string): string {
  if (!startDateStr) return "";
  try {
    const base = new Date(startDateStr + "T00:00:00");
    if (isNaN(base.getTime())) return "";

    const baseDow = base.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
    const dayMap: Record<string, number> = {
      Sunday: 0,
      Monday: 1,
      Tuesday: 2,
      Wednesday: 3,
      Thursday: 4,
      Friday: 5,
      Saturday: 6
    };
    const targetDow = dayMap[dayName];
    if (targetDow === undefined) return startDateStr;

    let offset = targetDow - baseDow;
    if (offset < 0) {
      offset += 7;
    }
    const target = new Date(base);
    target.setDate(base.getDate() + offset);
    const y = target.getFullYear();
    const m = String(target.getMonth() + 1).padStart(2, "0");
    const d = String(target.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  } catch {
    return "";
  }
}

// Helper: Map Day Order (Day 1..6) to weekday name
export function getMappedDayFromDayOrder(dayOrder: string, defaultDay: string): string {
  if (!dayOrder) return defaultDay;
  const match = dayOrder.match(/^Day (\d+)$/i);
  if (match) {
    const orderNum = parseInt(match[1], 10);
    const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    if (orderNum >= 1 && orderNum <= dayNames.length) {
      return dayNames[orderNum - 1];
    }
  }
  return defaultDay;
}

// Helper: Get Monday date string (YYYY-MM-DD) of the current week (or base date)
export function getMondayOfCurrentWeek(baseDateStr?: string): string {
  const base = baseDateStr ? new Date(baseDateStr + "T00:00:00") : new Date();
  const dow = base.getDay();
  const monday = new Date(base);
  monday.setDate(base.getDate() - (dow === 0 ? 6 : dow - 1));
  const y = monday.getFullYear();
  const m = String(monday.getMonth() + 1).padStart(2, "0");
  const d = String(monday.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// Helper: Auto-calculate week Monday & Saturday dates for Week N (standalone helper)
export function computeWeekWindow(weekNumber: number, baseDateStr?: string, workingDays: number = 6) {
  const base = baseDateStr ? new Date(baseDateStr + "T00:00:00") : new Date();
  const dow = base.getDay();
  const currentMonday = new Date(base);
  currentMonday.setDate(base.getDate() - (dow === 0 ? 6 : dow - 1));

  // Offset by academic week difference (assuming Week 1 starts around base)
  const targetMonday = new Date(currentMonday);
  targetMonday.setDate(currentMonday.getDate() + (weekNumber - 1) * 7);

  const targetEnd = new Date(targetMonday);
  targetEnd.setDate(targetMonday.getDate() + (workingDays === 6 ? 5 : 4));

  const format = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  return {
    start: format(targetMonday),
    end: format(targetEnd)
  };
}

// Helper: Auto-compute End Date from Start Date based on working days count
export function computeEndDateFromStart(startDateStr: string, workingDays: number = 6): string {
  if (!startDateStr) return "";
  try {
    const base = new Date(startDateStr + "T00:00:00");
    if (isNaN(base.getTime())) return "";
    const daysToAdd = Math.max(0, (workingDays || 6) - 1);
    const end = new Date(base);
    end.setDate(base.getDate() + daysToAdd);
    const y = end.getFullYear();
    const m = String(end.getMonth() + 1).padStart(2, "0");
    const d = String(end.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  } catch {
    return "";
  }
}

// Helper to parse session plan
export function parseSessionPlan(raw: string | DailySessionTask[] | undefined): DailySessionTask[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Local YYYY-MM-DD for "today" (never toISOString — that is UTC and can be a day off). */
function localTodayStr(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** A week whose end date is still in the future has no conducted evidence yet. */
function isFutureWeek(endDate?: string | null): boolean {
  const end = String(endDate || "").slice(0, 10);
  return Boolean(end && end > localTodayStr());
}

/** Date-only display for stored timestamps (drops the raw T-time noise). */
function formatDateOnly(raw?: string | null): string {
  const value = String(raw || "").trim();
  if (!value) return "";
  const ts = Date.parse(value);
  return Number.isFinite(ts) ? value.slice(0, 10) : value;
}

/** "3 days ago" style age for a timestamp, falling back to the raw date. */
export function formatSubmittedAt(raw?: string | null): string {
  const value = String(raw || "").trim();
  if (!value) return "Not recorded";
  const ts = Date.parse(value);
  if (!Number.isFinite(ts)) return value.slice(0, 10);
  const days = Math.floor((Date.now() - ts) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  return value.slice(0, 10);
}

/* =========================================================================
   MULTI-SELECT SEARCHABLE DROPDOWN (Course/Section & Subject)
   ========================================================================= */
interface ComboDropdownProps {
  label: string;
  values: string[];
  activeValue?: string;
  options: string[];
  onChange: (vals: string[]) => void;
  onFocusValue?: (val: string) => void;
  placeholder?: string;
  emptyMessage?: string;
}

const ComboDropdown: React.FC<ComboDropdownProps> = ({
  label,
  values,
  activeValue,
  options,
  onChange,
  onFocusValue,
  placeholder = "Search...",
  emptyMessage = "No options available"
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const filtered = options.filter(opt =>
    opt.toLowerCase().includes(query.trim().toLowerCase())
  );

  const allSelected = options.length > 0 && options.every(opt => values.includes(opt));

  const toggleOption = (opt: string) => {
    if (values.includes(opt)) {
      if (values.length > 1) {
        onChange(values.filter(v => v !== opt));
      } else {
        onFocusValue?.(opt);
      }
    } else {
      onChange([...values, opt]);
    }
  };

  const toggleAll = () => {
    if (options.length === 0) return;
    if (allSelected) {
      onChange([activeValue && options.includes(activeValue) ? activeValue : options[0]]);
    } else {
      onChange(options);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        className="w-full min-h-[38px] p-1.5 bg-sunken border border-slate-200 inset-shadow-well hover:bg-white rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 flex items-center justify-between gap-1.5 cursor-pointer text-left"
      >
        <div className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
          {values.length === 0 ? (
            <span className="text-slate-500 px-1.5 truncate font-medium">{placeholder}</span>
          ) : (
            values.map(val => {
              const isFocused = activeValue ? val === activeValue : false;
              return (
                <span
                  key={val}
                  title={isFocused ? `${val} — currently open for editing` : val}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border max-w-[200px] transition-colors ${
                    isFocused
                      ? "bg-slate-900 text-amber-400 border-amber-500/60"
                      : "bg-amber-100/80 text-amber-900 border-amber-200/80"
                  }`}
                >
                  <span className="truncate">{val}</span>
                </span>
              );
            })
          )}
        </div>
        <ChevronDown className={`h-3.5 w-3.5 text-slate-500 shrink-0 mr-1 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div role="listbox" aria-label={label} aria-multiselectable="true" className="absolute z-50 mt-1.5 w-full min-w-[250px] bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 flex items-center gap-1.5 bg-slate-50/70">
            <Search className="h-3.5 w-3.5 text-slate-500 shrink-0" />
            <input
              type="text"
              aria-label={`Search ${label}`}
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={placeholder}
              autoFocus
              className="w-full bg-transparent text-xs font-medium text-slate-800 outline-none"
            />
            {options.length > 1 && (
              <button
                type="button"
                onClick={toggleAll}
                className="px-2 py-0.5 rounded-md text-[11px] font-black uppercase bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 shrink-0 cursor-pointer"
              >
                {allSelected ? "Single" : `All (${options.length})`}
              </button>
            )}
          </div>
          <p className="px-3 py-1.5 text-[11px] font-medium text-slate-500 bg-white border-b border-slate-100">
            Tick items to include them. The dark “Viewing” item is the one open for editing.
          </p>
          <div className="max-h-60 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-2.5 text-[11px] text-slate-500 text-center">
                {options.length === 0 ? emptyMessage : "No matches"}
              </div>
            ) : (
              filtered.map(opt => {
                const isSelected = values.includes(opt);
                const isFocused = activeValue === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-current={isFocused ? "true" : undefined}
                    onClick={() => toggleOption(opt)}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-amber-50/80 text-amber-900 font-bold"
                        : "text-slate-700 hover:bg-slate-50 font-medium"
                    }`}
                  >
                    <span className="truncate flex items-center gap-1.5">
                      <span>{opt}</span>
                      {isFocused && values.length > 1 && (
                        <span className="px-1.5 py-0.2 rounded text-[11px] font-black uppercase bg-slate-900 text-amber-400">
                          Viewing
                        </span>
                      )}
                    </span>
                    <span
                      className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                        isSelected
                          ? "bg-amber-500 border-amber-500 text-white"
                          : "border-slate-300"
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* =========================================================================
   1. MENTOR WEEKLY PLAN STUDIO (Spreadsheet-Grade Teaching Period Roadmap)
   ========================================================================= */

export interface MentorWeeklyPlanStudioProps {
  mentorId: string;
  mentorName: string;
  collegeId?: string;
  collegeName?: string;
  department?: string;
  assignedClasses?: string[];
  assignedSubjects?: string[];
}

export const MentorWeeklyPlanStudio: React.FC<MentorWeeklyPlanStudioProps> = ({
  mentorId,
  mentorName,
  collegeId,
  collegeName,
  department,
  assignedClasses = [],
  assignedSubjects = []
}) => {
  const { toast, confirm: confirmAction } = useToast();
  const { colleges, slots, timeSlots: ctxTimeSlots, daysOfWeek: ctxDaysOfWeek, subjectsList, coursesList } = useApp();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const studioTopRef = useRef<HTMLDivElement>(null);

  const [saving, setSaving] = useState(false);
  const [dailyConfigsMap, setDailyConfigsMap] = useState<Map<string, any>>(new Map());
  const [dailyConfigsLoaded, setDailyConfigsLoaded] = useState(false);
  const [dailyAutoAdvance, setDailyAutoAdvance] = useState(true);
  const isDirtyRef = useRef(false);
  /** Mirrors isDirtyRef for rendering (unsaved indicator, Discard button, unload guard). */
  const [isDirty, setIsDirty] = useState(false);
  const markDirty = useCallback((value: boolean) => {
    isDirtyRef.current = value;
    setIsDirty(value);
  }, []);
  const lastPlanAutoSelectRef = useRef("");

  // Selection state — sequential week purely based on submission history (1, 2, 3...)
  const [selectedWeek, setSelectedWeek] = useState<number>(1);
  const [selectedClass, setSelectedClass] = useState<string>(assignedClasses[0] || "Default Cohort");
  const [selectedClasses, setSelectedClasses] = useState<string[]>(() =>
    assignedClasses[0] ? [assignedClasses[0]] : []
  );
  const [selectedSubject, setSelectedSubject] = useState<string>(assignedSubjects[0] || "General Subject");
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(() =>
    assignedSubjects[0] ? [assignedSubjects[0]] : []
  );
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [customDatesOverride, setCustomDatesOverride] = useState<boolean>(false);
  const [unitName, setUnitName] = useState<string>("Unit 1");
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [showDateModal, setShowDateModal] = useState<boolean>(false);
  /** Dates as they were when the modal opened, so Cancel truly reverts live edits. */
  const [dateSnapshot, setDateSnapshot] = useState<{ start: string; end: string }>({ start: "", end: "" });
  const [planUpdatedAt, setPlanUpdatedAt] = useState<string>("");
  const [archiveFilterScope, setArchiveFilterScope] = useState<"current" | "all">("current");
  const [archiveSearch, setArchiveSearch] = useState<string>("");
  /** Plan view popup — quick-view a plan without loading it into the full editor */
  const [viewPopupPlan, setViewPopupPlan] = useState<WeeklyPlanRecord | null>(null);
  /** Submit-to-SME review popup — shows current week + previous weeks before submitting */
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
  /** New upcoming week popup — shows the full editable week table with Save Draft / Submit inside the modal */
  const [showNewWeekModal, setShowNewWeekModal] = useState<boolean>(false);

  // Dynamically resolve college working days and period slots from system configuration
  const activeCollege = useMemo(() => colleges.find(c => c.id === collegeId), [colleges, collegeId]);
  const workingDaysCount = activeCollege?.working_days !== undefined ? Number(activeCollege.working_days) : 5;

  const availableDays = useMemo(() => {
    if (ctxDaysOfWeek && ctxDaysOfWeek.length > 0) {
      return ctxDaysOfWeek.slice(0, workingDaysCount);
    }
    return workingDaysCount === 5
      ? ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
      : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  }, [ctxDaysOfWeek, workingDaysCount]);

  const resolvedPeriodSlots = useMemo(() => {
    const dynamicSlots = getCollegePeriodTimeSlots(collegeId, colleges, slots);
    if (dynamicSlots && dynamicSlots.length > 0) return dynamicSlots;
    if (ctxTimeSlots && ctxTimeSlots.length > 0) return ctxTimeSlots;
    return [
      "Period 1 (08:30 - 09:25)",
      "Period 2 (09:25 - 10:20)",
      "Period 3 (10:40 - 11:35)",
      "Period 4 (11:35 - 12:30)",
      "Period 5 (01:25 - 02:20)",
      "Period 6 (02:20 - 03:15)"
    ];
  }, [collegeId, colleges, slots, ctxTimeSlots]);

  // Daily Tasks state
  const [dailyTasks, setDailyTasks] = useState<DailySessionTask[]>([]);

  const [currentPlanId, setCurrentPlanId] = useState<string | null>(null);
  const [currentStatus, setCurrentStatus] = useState<"Draft" | "Submitted" | "Verified" | "Needs Revision">("Draft");
  const [currentFeedback, setCurrentFeedback] = useState<string>("");
  const [verifiedBy, setVerifiedBy] = useState<string>("");
  const [verifiedAt, setVerifiedAt] = useState<string>("");

  // Cached weekly plans for this mentor (shared with the CM/SME viewer below).
  const plansQuery = useQuery({
    queryKey: qk.weeklyPlan(collegeId || "all", mentorId),
    enabled: !!collegeId && !!mentorId,
    queryFn: async () => {
      const data = await apiFetch(
        `/api/weekly-plan?collegeId=${encodeURIComponent(collegeId as string)}&mentorId=${encodeURIComponent(mentorId)}&includeAudit=true`
      );
      return data?.success && Array.isArray(data.plans) ? (data.plans as WeeklyPlanRecord[]) : [];
    },
  });
  // Memoised so downstream useMemo deps stay stable when the query cache is empty.
  const plans = useMemo(() => plansQuery.data || [], [plansQuery.data]);
  const loading = plansQuery.isFetching;
  const plansLoaded = plansQuery.isSuccess;

  // Warn before leaving the page with unsaved mentor edits.
  useEffect(() => {
    if (!isDirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  // A plan sent back for revision opens with its history expanded by default, so the
  // mentor sees the decision trail without hunting for it. They can still collapse it.
  useEffect(() => {
    if (currentStatus === "Needs Revision") setShowHistory(true);
  }, [currentStatus, currentPlanId]);

  // Real-time synchronization: invalidate instead of refetching on every focus.
  useEffect(() => {
    const handleSync = () => {
      queryClient.invalidateQueries({ queryKey: ["weekly-plan"] });
    };

    window.addEventListener("fp_weekly_plan_updated", handleSync);

    return () => {
      window.removeEventListener("fp_weekly_plan_updated", handleSync);
    };
  }, [queryClient]);

  // All plans for currently selected cohort + subject
  const matchingPlans = useMemo(() => {
    return plans
      .filter(p => {
        const classMatch = !selectedClass || selectedClass === "Default Cohort" || selectedClass === "All Classes" ||
          p.class_group.toLowerCase().trim() === selectedClass.toLowerCase().trim() ||
          isCohortWithSectionMatch(p.class_group, selectedClass);
        const subjectMatch = !selectedSubject || selectedSubject === "General Subject" || selectedSubject === "All Subjects" ||
          isExactSubjectMatch(p.subject, selectedSubject);
        return classMatch && subjectMatch;
      })
      .sort((a, b) => a.week_number - b.week_number);
  }, [plans, selectedClass, selectedSubject]);

  // Max week number and next sequential week
  const maxExistingWeek = useMemo(() => {
    return matchingPlans.length > 0 ? Math.max(...matchingPlans.map(p => p.week_number)) : 0;
  }, [matchingPlans]);

  const nextSequentialWeek = useMemo(() => {
    return maxExistingWeek + 1;
  }, [maxExistingWeek]);

  // Fetch daily configs (CAM Day Orders and Holidays) - Normalizes both dateStr & datestr
  useEffect(() => {
    if (!collegeId) return;
    apiFetch(`/api/daily-configs?college_id=${encodeURIComponent(collegeId)}`)
      .then(data => {
        if (data.success && Array.isArray(data.configs)) {
          const map = new Map<string, any>();
          data.configs.forEach((c: any) => {
            const dStr = c.dateStr || c.datestr;
            if (dStr) {
              map.set(dStr, {
                ...c,
                dateStr: dStr,
                day_order: c.day_order || c.dayorder || "None",
                day_type: c.day_type || c.daytype || "working"
              });
            }
          });
          setDailyConfigsMap(map);
          if (data.day_order_settings && typeof data.day_order_settings.auto_advance === "boolean") {
            setDailyAutoAdvance(data.day_order_settings.auto_advance);
          }
        }
      })
      .catch(e => console.warn("Could not load daily configs:", e))
      .finally(() => setDailyConfigsLoaded(true));
  }, [collegeId]);

  // Helper to resolve canonical class label from a timetable slot (preserving separate `section`)
  const formatSlotClassLabel = useCallback((slot: any): string => {
    const cg = String(slot?.classGroup || slot?.class_group || "").trim();
    const sec = String(slot?.section || "").trim().toUpperCase();
    if (!cg) return "";
    return sec && !parseCohort(cg).section ? `${cg} - ${sec}` : cg;
  }, []);

  // Mentor's available Course / Class & Section options:
  // Strictly from mentor's Timetable slots + existing saved plans (fallback to assignedClasses only if neither exists).
  const classOptions = useMemo(() => {
    const seen = new Map<string, string>();
    const addOption = (raw?: string | null) => {
      const clean = String(raw || "").trim();
      if (!clean || clean === "Default Cohort" || clean === "All Classes") return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    };

    (slots || []).forEach((s: any) => {
      if (mentorId && s.mentorId !== mentorId && s.mentor_id !== mentorId) return;
      if (collegeId && s.college_id && s.college_id !== collegeId) return;
      addOption(formatSlotClassLabel(s));
    });

    if (seen.size === 0) {
      plans.forEach(p => addOption(p.class_group));
    }
    if (seen.size === 0) {
      assignedClasses.forEach(addOption);
      if (seen.size === 0 && department) addOption(department);
    }

    return Array.from(seen.values());
  }, [slots, mentorId, collegeId, assignedClasses, plans, department, formatSlotClassLabel]);

  // Existing method: resolve selectable subjects filtered by chosen Course / Class & Section(s)
  // Strictly from mentor's Timetable slots + saved plans for those class(es); falls back to assignedSubjects only when slots/plans have none.
  const getSubjectsForClasses = useCallback((targetClasses: string[]): string[] => {
    const seen = new Map<string, string>();
    const addSubject = (raw?: string | null) => {
      const clean = String(raw || "").trim();
      if (!clean || clean === "General Subject" || clean === "All Subjects") return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    };

    const validTargets = targetClasses.filter(c => c && c !== "Default Cohort" && c !== "All Classes");
    const matchesAnyClass = (candidate: string) => {
      if (validTargets.length === 0) return true;
      const candNorm = candidate.toLowerCase().trim();
      return validTargets.some(cls =>
        candNorm === cls.toLowerCase().trim() || isCohortWithSectionMatch(candidate, cls)
      );
    };

    // 1. Subjects from mentor's timetable slots for selected class(es)
    (slots || []).forEach((s: any) => {
      if (mentorId && s.mentorId !== mentorId && s.mentor_id !== mentorId) return;
      if (collegeId && s.college_id && s.college_id !== collegeId) return;
      const slotCls = formatSlotClassLabel(s);
      if (slotCls && matchesAnyClass(slotCls)) {
        addSubject(s.course || s.subject);
      }
    });

    // 2. Fallback to existing saved weekly plans ONLY when mentor has no timetable slots for selected class(es)
    if (seen.size === 0) {
      plans.forEach(p => {
        if (p.class_group && matchesAnyClass(p.class_group)) {
          addSubject(p.subject);
        }
      });
    }

    // 3. Fallback to assignedSubjects ONLY when mentor has no slots or saved plans for selected class(es).
    // Semester tokens are compared as NUMBERS (roman "IV" and digit "4" are
    // the same semester); the old string compare never matched across
    // formats, and the final unfiltered tier then leaked every subject in.
    if (seen.size === 0) {
      const targetSemNums = new Set(
        validTargets
          .map(c => getExplicitSemesterNumber(c))
          .filter(n => n > 0)
      );
      assignedSubjects.forEach(subName => {
        if (targetSemNums.size === 0) {
          addSubject(subName);
          return;
        }
        const subObj = subjectsList.find(s => s.name.toLowerCase().trim() === subName.toLowerCase().trim());
        const subSemNum = toSemesterNumber(subObj?.semester);
        if (!subSemNum || targetSemNums.has(subSemNum)) {
          addSubject(subName);
        }
      });
    }

    return Array.from(seen.values());
  }, [slots, mentorId, collegeId, plans, assignedSubjects, subjectsList, formatSlotClassLabel]);

  const subjectOptions = useMemo(() => {
    const base = selectedClasses.length > 0 ? selectedClasses : (selectedClass ? [selectedClass] : []);
    return getSubjectsForClasses(base);
  }, [getSubjectsForClasses, selectedClasses, selectedClass]);

  // Helper to resolve Day Order for a date. Returns an EMPTY order when the
  // CAM has not assigned one for that date — we must NOT auto-generate a
  // fallback "Day N" value; only show what CAM actually set.
  const resolveDayOrderDetailed = useCallback((dateStr: string, dayName: string): { order: string; source: "cam" | "none" } => {
    if (dateStr && dailyConfigsMap.has(dateStr)) {
      const cfg = dailyConfigsMap.get(dateStr);
      const dOrder = cfg?.day_order || cfg?.dayorder;
      if (dOrder && dOrder !== "None") {
        return { order: dOrder, source: "cam" };
      }
    }
    return { order: "", source: "none" };
  }, [dailyConfigsMap]);

  // Helper for Excel & auto-filled sheets: returns CAM day order when configured,
  // or projects the Day 1..N cycle cleanly when CAM hasn't configured that date yet.
  const resolveDayOrderForExcel = useCallback((dateStr: string, dayName: string): { order: string; isHoliday: boolean; source: "cam" | "auto" } => {
    if (dateStr && dailyConfigsMap.has(dateStr)) {
      const cfg = dailyConfigsMap.get(dateStr);
      const isHoliday = cfg?.day_type === "holiday" || cfg?.daytype === "holiday";
      if (isHoliday) {
        return { order: "None / Holiday", isHoliday: true, source: "cam" };
      }
      const dOrder = cfg?.day_order || cfg?.dayorder;
      if (dOrder && dOrder !== "None") {
        return { order: dOrder, isHoliday: false, source: "cam" };
      }
    }

    // When the college's Auto-advance sequence toggle is off, never fabricate future day orders.
    if (!dailyAutoAdvance) {
      return { order: "", isHoliday: false, source: "auto" };
    }

    // Project from the latest configured working Day Order prior to `dateStr`
    const cycleLen = Math.max(1, workingDaysCount);
    if (dateStr) {
      const priorWorkingEntries = Array.from(dailyConfigsMap.entries())
        .filter(([d, c]) => {
          if (d >= dateStr) return false;
          const isHol = c?.day_type === "holiday" || c?.daytype === "holiday";
          const ord = String(c?.day_order || c?.dayorder || "");
          return !isHol && /^Day \d+$/i.test(ord);
        })
        .sort(([a], [b]) => b.localeCompare(a));

      if (priorWorkingEntries.length > 0) {
        const [anchorDate, anchorCfg] = priorWorkingEntries[0];
        const anchorMatch = String(anchorCfg.day_order || anchorCfg.dayorder).match(/^Day (\d+)$/i);
        if (anchorMatch) {
          let orderIdx = (parseInt(anchorMatch[1], 10) - 1) % cycleLen;
          const cursor = new Date(anchorDate + "T00:00:00");
          const target = new Date(dateStr + "T00:00:00");
          if (!isNaN(cursor.getTime()) && !isNaN(target.getTime())) {
            let guard = 0;
            while (cursor < target && guard < 120) {
              cursor.setDate(cursor.getDate() + 1);
              guard++;
              const y = cursor.getFullYear();
              const m = String(cursor.getMonth() + 1).padStart(2, "0");
              const dayNum = String(cursor.getDate()).padStart(2, "0");
              const dKey = `${y}-${m}-${dayNum}`;
              const cfg = dailyConfigsMap.get(dKey);
              const isHol = cfg?.day_type === "holiday" || cfg?.daytype === "holiday";
              if (cursor.getDay() !== 0 && !isHol) {
                orderIdx = (orderIdx + 1) % cycleLen;
              }
            }
            return { order: `Day ${orderIdx + 1}`, isHoliday: false, source: "auto" };
          }
        }
      }
    }

    const dayIdx = availableDays.indexOf(dayName);
    const fallbackOrderNum = dayIdx >= 0 ? (dayIdx % cycleLen) + 1 : 1;
    return { order: `Day ${fallbackOrderNum}`, isHoliday: false, source: "auto" };
  }, [dailyConfigsMap, workingDaysCount, availableDays, dailyAutoAdvance]);

  // 1. Helper to build default tasks for each working day in the week (supports 1 or more periods/day)
  const buildDefaultTasksForWeek = useCallback((
    customStartDate?: string,
    targetClass?: string,
    targetSubject?: string,
    includeAutoDayOrder: boolean = false
  ): DailySessionTask[] => {
    const mondayStr = customStartDate || startDate || getMondayOfCurrentWeek();
    const cls = targetClass ?? selectedClass;
    const subj = targetSubject ?? selectedSubject;
    const newTasks: DailySessionTask[] = [];
    const workingDatesFallback: { dayName: string; dateStr: string; dayOrder: string; dayOrderSource?: "cam" }[] = [];

    // Include Saturday when CAM explicitly configured it as a working/event/exam day
    // even on a 5-day campus (e.g. Dec 12 / Dec 19 Day 5).
    const daysToBuild = [...availableDays];
    if (!daysToBuild.some(d => d.toLowerCase() === "saturday")) {
      const satDateStr = getDateForDay("Saturday", mondayStr);
      const satCfg = dailyConfigsMap.get(satDateStr);
      const satType = String(satCfg?.day_type || satCfg?.daytype || "").toLowerCase();
      if (satCfg && satType && satType !== "holiday") {
        daysToBuild.push("Saturday");
      }
    }

    daysToBuild.forEach((dayName) => {
      const dateStr = getDateForDay(dayName, mondayStr);
      const dailyCfg = dailyConfigsMap.get(dateStr);
      const isHoliday = dailyCfg?.day_type === "holiday" || dailyCfg?.daytype === "holiday";
      const resolved = includeAutoDayOrder
        ? resolveDayOrderForExcel(dateStr, dayName)
        : resolveDayOrderDetailed(dateStr, dayName);
      const rawDayOrder = resolved.order;
      const dayOrderSource = resolved.source === "cam" ? "cam" as const : undefined;

      if (isHoliday) {
        newTasks.push({
          day: dayName,
          dayOrder: "None / Holiday",
          dayOrderSource: "cam",
          date: dateStr,
          periodSlot: "Holiday",
          topic: "Campus Holiday (No Sessions)",
          objectives: "Holiday observed as per CAM schedule",
          teachingMode: "Theory",
          materialUrl: "",
          status: "Planned"
        });
        return;
      }

      workingDatesFallback.push({
        dayName,
        dateStr,
        dayOrder: rawDayOrder,
        dayOrderSource
      });

      // Map CAM Day Order to timetable weekday when set; otherwise fall back to calendar weekday
      const mappedTimetableDay = rawDayOrder ? getMappedDayFromDayOrder(rawDayOrder, dayName) : dayName;

      // Find mentor slots for this mapped Day Order, sorted chronologically
      const daySlots = (slots || [])
        .filter(s => {
          if (s.mentorId !== mentorId && (s as any).mentor_id !== mentorId) return false;
          if (collegeId && s.college_id && s.college_id !== collegeId) return false;
          return String(s.day || "").toLowerCase().trim() === mappedTimetableDay.toLowerCase().trim();
        })
        .sort((a, b) => parseTimeToMinutes(a.time || "") - parseTimeToMinutes(b.time || ""));

      // Filter by subject/class (preserving section matching)
      const matchingSubjectSlots = daySlots.filter(s => {
        const slotCourse = s.course || (s as any).subject || "";
        const slotClass = formatSlotClassLabel(s);

        const matchesSubject = !subj ||
          subj === "General Subject" ||
          subj === "All Subjects" ||
          isExactSubjectMatch(slotCourse, subj);

        const matchesClass = !cls ||
          cls === "Default Cohort" ||
          cls === "All Classes" ||
          slotClass.toLowerCase().trim() === cls.toLowerCase().trim() ||
          isCohortWithSectionMatch(slotClass, cls);

        return matchesSubject && matchesClass;
      });

      const slotsToUse = matchingSubjectSlots.length > 0 ? matchingSubjectSlots : (
        (!subj || subj === "General Subject" || subj === "All Subjects") &&
        (!cls || cls === "Default Cohort" || cls === "All Classes")
          ? daySlots
          : []
      );

      if (slotsToUse.length > 0) {
        slotsToUse.forEach((slot, sIdx) => {
          newTasks.push({
            slotId: slot.id,
            day: dayName,
            dayOrder: rawDayOrder || undefined,
            dayOrderSource,
            date: dateStr,
            periodSlot: slot.time || resolvedPeriodSlots[sIdx % resolvedPeriodSlots.length] || `Period ${sIdx + 1}`,
            topic: "",
            objectives: "",
            teachingMode: "Theory",
            materialUrl: "",
            status: "Planned"
          });
        });
      }
    });

    // If the mentor has NO timetable slots at all in the system, generate 1 default period
    // per working day as a blank starter; when timetable slots exist, show only real timetable periods.
    const hasAnyMentorSlots = (slots || []).some(s =>
      (!mentorId || s.mentorId === mentorId || (s as any).mentor_id === mentorId) &&
      (!collegeId || !s.college_id || s.college_id === collegeId)
    );
    if (newTasks.length === 0 && !hasAnyMentorSlots && workingDatesFallback.length > 0) {
      workingDatesFallback.forEach((wd, idx) => {
        newTasks.push({
          day: wd.dayName,
          dayOrder: wd.dayOrder || undefined,
          dayOrderSource: wd.dayOrderSource,
          date: wd.dateStr,
          periodSlot: resolvedPeriodSlots[idx % resolvedPeriodSlots.length] || "Period 1",
          topic: "",
          objectives: "",
          teachingMode: "Theory",
          materialUrl: "",
          status: "Planned"
        });
      });
    }

    return newTasks;
  }, [availableDays, resolvedPeriodSlots, resolveDayOrderDetailed, resolveDayOrderForExcel, startDate, slots, mentorId, collegeId, selectedSubject, selectedClass, dailyConfigsMap, formatSlotClassLabel]);

  // Merge saved/typed task content onto authoritative timetable slots so periods/times always match the mentor's timetable
  const isHolidayTask = (t: DailySessionTask): boolean =>
    t.periodSlot === "Holiday" ||
    Boolean(t.dayOrder?.toLowerCase().includes("holiday")) ||
    t.topic === "Campus Holiday (No Sessions)";

  const mergeTasksWithTimetable = useCallback((savedTasks: DailySessionTask[], timetableTasks: DailySessionTask[]): DailySessionTask[] => {
    if (timetableTasks.length === 0) return savedTasks;
    const usedSavedIdx = new Set<number>();
    const merged = timetableTasks.map(tt => {
      if (isHolidayTask(tt)) return tt;
      const ttTime = (tt.periodSlot || "").toLowerCase().trim();
      let idx = savedTasks.findIndex((st, i) => !usedSavedIdx.has(i) && !isHolidayTask(st) && tt.slotId && st.slotId === tt.slotId && st.date === tt.date);
      if (idx === -1) {
        idx = savedTasks.findIndex((st, i) =>
          !usedSavedIdx.has(i) &&
          !isHolidayTask(st) &&
          st.date === tt.date &&
          ((st.periodSlot || "").toLowerCase().trim() === ttTime || isTimeSlotMatch(String(st.periodSlot || ""), String(tt.periodSlot || "")))
        );
      }
      if (idx === -1) {
        // Fallback by date (handles Admin regenerating slots with new slotIds/times so typed Draft topics are never lost)
        idx = savedTasks.findIndex((st, i) =>
          !usedSavedIdx.has(i) &&
          !isHolidayTask(st) &&
          st.date === tt.date &&
          Boolean(st.topic?.trim())
        );
      }
      if (idx !== -1) {
        usedSavedIdx.add(idx);
        const st = savedTasks[idx];
        return {
          ...tt,
          topic: st.topic || "",
          objectives: st.objectives || "",
          teachingMode: st.teachingMode || tt.teachingMode,
          materialUrl: st.materialUrl || "",
          status: st.status || tt.status
        };
      }
      return tt;
    });
    // Preserve manually-added extra period rows (ignore old holiday placeholders and stale slotted rows)
    savedTasks.forEach((st, i) => {
      if (!usedSavedIdx.has(i) && !st.slotId && !isHolidayTask(st) && st.topic && st.topic.trim().length > 0) {
        merged.push(st);
      }
    });
    return merged;
  }, []);

  // Derive non-overlapping week window anchored on existing plans for the selected (class, subject)
  const resolveSequentialWeekWindow = useCallback((
    targetWeek: number,
    cls: string,
    subj: string,
    plansList: WeeklyPlanRecord[]
  ) => {
    const pairPlans = plansList.filter(p =>
      (!cls || cls === "Default Cohort" || cls === "All Classes" || p.class_group.toLowerCase().trim() === cls.toLowerCase().trim() || isCohortWithSectionMatch(p.class_group, cls)) &&
      (!subj || subj === "General Subject" || subj === "All Subjects" || isExactSubjectMatch(p.subject, subj))
    );

    const priorWithDate = pairPlans
      .filter(p => p.week_number < targetWeek && p.start_date)
      .sort((a, b) => b.week_number - a.week_number)[0];

    const addDays = (dateStr: string, days: number): string => {
      const dt = new Date(`${dateStr}T00:00:00`);
      if (isNaN(dt.getTime())) return dateStr;
      dt.setDate(dt.getDate() + days);
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, "0");
      const d = String(dt.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    };

    let candidateStart = priorWithDate?.start_date
      ? addDays(priorWithDate.start_date, (targetWeek - priorWithDate.week_number) * 7)
      : computeWeekWindow(targetWeek, undefined, workingDaysCount).start;
    let candidateEnd = computeEndDateFromStart(candidateStart, workingDaysCount);

    // Avoid overlapping any already-saved plan for the same cohort & subject (prevents 409 on Save)
    let guard = 0;
    while (
      guard < 52 &&
      pairPlans.some(p =>
        p.week_number !== targetWeek &&
        p.start_date &&
        p.end_date &&
        p.start_date <= candidateEnd &&
        p.end_date >= candidateStart
      )
    ) {
      candidateStart = addDays(candidateStart, 7);
      candidateEnd = computeEndDateFromStart(candidateStart, workingDaysCount);
      guard++;
    }

    return { start: candidateStart, end: candidateEnd };
  }, [workingDaysCount]);

  const generateDefaultTasksForWeek = useCallback((customStartDate?: string, targetClass?: string, targetSubject?: string) => {
    setDailyTasks(buildDefaultTasksForWeek(customStartDate, targetClass, targetSubject, false));
  }, [buildDefaultTasksForWeek]);

  // 2. Load plan for a specific week number, cohort, and subject
  const loadPlanForWeek = useCallback((
    targetWeek: number,
    targetClass?: string,
    targetSubject?: string,
    plansList?: WeeklyPlanRecord[]
  ) => {
    const cls = targetClass ?? selectedClass;
    const subj = targetSubject ?? selectedSubject;
    const currentPlans = plansList ?? plans;
    markDirty(false);

    const match = currentPlans.find(
      p =>
        p.week_number === targetWeek &&
        (!cls || cls === "Default Cohort" || cls === "All Classes" || p.class_group.toLowerCase().trim() === cls.toLowerCase().trim() || isCohortWithSectionMatch(p.class_group, cls)) &&
        (!subj || subj === "General Subject" || subj === "All Subjects" || isExactSubjectMatch(p.subject, subj))
    );

    if (match) {
      setCurrentPlanId(match.id);
      setCurrentStatus(match.status);
      setCurrentFeedback(match.sme_remarks || match.cam_feedback || "");
      setVerifiedBy(match.verified_by || "");
      setVerifiedAt(match.verified_at || "");
      setPlanUpdatedAt(match.updated_at || match.created_at || "");
      setStartDate(match.start_date || "");
      setEndDate(match.end_date || (match.start_date ? computeEndDateFromStart(match.start_date, workingDaysCount) : ""));
      setUnitName(match.unit || `Unit ${Math.min(5, Math.ceil(targetWeek / 3))}`);

      const loadedTasks = parseSessionPlan(match.session_plan);
      const timetableTasks = buildDefaultTasksForWeek(match.start_date, cls, subj, false);
      if (loadedTasks.length > 0) {
        const normalizedLoaded = loadedTasks.map(t => {
          const date = t.date || getDateForDay(t.day, match.start_date);
          const resolved = resolveDayOrderDetailed(date, t.day);
          const isCamFromConfig = resolved.source === "cam" && resolved.order && resolved.order !== "None";
          const isCamSaved = t.dayOrder && t.dayOrder !== "None" && (t.dayOrderSource === "cam" || (t as any).dayOrderSource === "cam");

          return {
            ...t,
            date,
            dayOrder: isCamFromConfig ? resolved.order : (isCamSaved ? t.dayOrder : undefined),
            dayOrderSource: (isCamFromConfig || isCamSaved) ? ("cam" as const) : undefined
          };
        });
        const isDraft = !match.status || match.status === "Draft";
        setDailyTasks(
          isDraft && timetableTasks.length > 0
            ? mergeTasksWithTimetable(normalizedLoaded, timetableTasks)
            : normalizedLoaded
        );
      } else {
        setDailyTasks(timetableTasks);
      }
    } else {
      // New sequential week creation (auto derived from previous logs/plans)
      setCurrentPlanId(null);
      setCurrentStatus("Draft");
      setCurrentFeedback("");
      setVerifiedBy("");
      setVerifiedAt("");
      setPlanUpdatedAt("");
      setUnitName(`Unit ${Math.min(5, Math.ceil(targetWeek / 3))}`);

      // Derive sequential window anchored on prior saved plans so Week N never collides with Week N-1
      const weekWindow = resolveSequentialWeekWindow(targetWeek, cls, subj, currentPlans);
      const calculatedStart = weekWindow.start;
      const calculatedEnd = weekWindow.end;
      setStartDate(calculatedStart);
      setEndDate(calculatedEnd);
      generateDefaultTasksForWeek(calculatedStart, cls, subj);
    }
  }, [selectedClass, selectedSubject, plans, workingDaysCount, resolveDayOrderDetailed, generateDefaultTasksForWeek, resolveSequentialWeekWindow, buildDefaultTasksForWeek, mergeTasksWithTimetable, markDirty]);

  /** Navigation guard: typed work is never silently discarded by a misclick. */
  const guardCleanNavigation = useCallback((): boolean => {
    if (!isDirtyRef.current) return true;
    toast("You have unsaved changes. Save Draft or Discard them before switching.", "warning");
    return false;
  }, [toast]);

  // Handle explicit week switch by mentor
  const handleSelectWeek = (targetWeek: number) => {
    if (targetWeek !== selectedWeek && !guardCleanNavigation()) return;
    setSelectedWeek(targetWeek);
    loadPlanForWeek(targetWeek, selectedClass, selectedSubject, plans);
  };

  // Initial and reactive plan selection when plans load or selections change
  useEffect(() => {
    if (!plansLoaded || !dailyConfigsLoaded) return;
    if (isDirtyRef.current) return;

    // Filter matching plans for current class and subject
    const matched = plans.filter(p => {
      const classMatch = !selectedClass || selectedClass === "Default Cohort" || selectedClass === "All Classes" ||
        p.class_group.toLowerCase().trim() === selectedClass.toLowerCase().trim() ||
        isCohortWithSectionMatch(p.class_group, selectedClass);
      const subjectMatch = !selectedSubject || selectedSubject === "General Subject" || selectedSubject === "All Subjects" ||
        isExactSubjectMatch(p.subject, selectedSubject);
      return classMatch && subjectMatch;
    }).sort((a, b) => a.week_number - b.week_number);

    // Background refreshes rebuild `plans`; only re-select when the relevant content changed.
    const selectionSignature = [
      selectedClass,
      selectedSubject,
      `slots:${(slots || []).length}`,
      ...matched.map(p => `${p.id}:${p.week_number}:${p.status}:${p.updated_at || p.created_at || ""}`)
    ].join("|");
    if (lastPlanAutoSelectRef.current === selectionSignature) return;
    lastPlanAutoSelectRef.current = selectionSignature;

    if (matched.length === 0) {
      setSelectedWeek(1);
      loadPlanForWeek(1, selectedClass, selectedSubject, plans);
    } else {
      // Prioritize draft/revision, or if all are submitted/verified, auto-advance to next sequential week
      const activeDraft = matched.find(p => p.status === "Draft" || p.status === "Needs Revision");
      if (activeDraft) {
        setSelectedWeek(activeDraft.week_number);
        loadPlanForWeek(activeDraft.week_number, selectedClass, selectedSubject, plans);
      } else {
        const highestWk = Math.max(...matched.map(p => p.week_number));
        const nextWk = highestWk + 1;
        setSelectedWeek(nextWk);
        loadPlanForWeek(nextWk, selectedClass, selectedSubject, plans);
      }
    }
  }, [plansLoaded, dailyConfigsLoaded, selectedClass, selectedSubject, plans, loadPlanForWeek]);

  // Keep dropdown options updated when slots/plans/props arrive
  useEffect(() => {
    if (classOptions.length > 0 && (!selectedClass || selectedClass === "Default Cohort" || !classOptions.includes(selectedClass))) {
      const nextCls = classOptions[0];
      setSelectedClass(nextCls);
      setSelectedClasses(prev => (prev.length > 0 && prev.some(c => classOptions.includes(c)) ? prev.filter(c => classOptions.includes(c)) : [nextCls]));
    }
  }, [classOptions, selectedClass]);

  useEffect(() => {
    if (subjectOptions.length > 0 && (!selectedSubject || selectedSubject === "General Subject" || !subjectOptions.includes(selectedSubject))) {
      const nextSubj = subjectOptions[0];
      setSelectedSubject(nextSubj);
      setSelectedSubjects(prev => (prev.length > 0 && prev.some(s => subjectOptions.includes(s)) ? prev.filter(s => subjectOptions.includes(s)) : [nextSubj]));
    }
  }, [subjectOptions, selectedSubject]);

  // Helper to resolve initial week & load plan for any (cls, subj) pair
  const selectAndLoadClassSubject = useCallback((nextClass: string, nextSubject: string) => {
    if (!guardCleanNavigation()) return;
    setSelectedClass(nextClass);
    setSelectedSubject(nextSubject);

    const matched = plans.filter(p => {
      const classMatch = !nextClass || nextClass === "Default Cohort" || nextClass === "All Classes" ||
        p.class_group.toLowerCase().trim() === nextClass.toLowerCase().trim() ||
        isCohortWithSectionMatch(p.class_group, nextClass);
      const subjectMatch = !nextSubject || nextSubject === "General Subject" || nextSubject === "All Subjects" ||
        isExactSubjectMatch(p.subject, nextSubject);
      return classMatch && subjectMatch;
    }).sort((a, b) => a.week_number - b.week_number);

    if (matched.length === 0) {
      setSelectedWeek(1);
      loadPlanForWeek(1, nextClass, nextSubject, plans);
    } else {
      const activeDraft = matched.find(p => p.status === "Draft" || p.status === "Needs Revision");
      if (activeDraft) {
        setSelectedWeek(activeDraft.week_number);
        loadPlanForWeek(activeDraft.week_number, nextClass, nextSubject, plans);
      } else {
        const highestWk = Math.max(...matched.map(p => p.week_number));
        const nextWk = highestWk + 1;
        setSelectedWeek(nextWk);
        loadPlanForWeek(nextWk, nextClass, nextSubject, plans);
      }
    }
  }, [plans, loadPlanForWeek, guardCleanNavigation]);

  // When Class changes
  const handleClassChange = (newClass: string) => {
    const validSubjects = getSubjectsForClasses([newClass]);
    const nextSubject = validSubjects.includes(selectedSubject)
      ? selectedSubject
      : (validSubjects[0] || selectedSubject);
    if (nextSubject !== selectedSubject) {
      setSelectedSubjects(validSubjects.filter(s => selectedSubjects.includes(s)).length > 0
        ? selectedSubjects.filter(s => validSubjects.includes(s))
        : (nextSubject ? [nextSubject] : []));
    }
    selectAndLoadClassSubject(newClass, nextSubject);
  };

  // When Subject changes, ensure active Class actually teaches this subject
  const handleSubjectChange = (newSubject: string) => {
    const activeSubjects = getSubjectsForClasses([selectedClass]);
    const activeMatches = activeSubjects.some(s => isExactSubjectMatch(s, newSubject));
    let targetClass = selectedClass;
    if (!activeMatches) {
      const candidatePool = [...selectedClasses, ...classOptions];
      const compatibleClass = candidatePool.find(cls =>
        getSubjectsForClasses([cls]).some(s => isExactSubjectMatch(s, newSubject))
      );
      if (compatibleClass) targetClass = compatibleClass;
    }
    selectAndLoadClassSubject(targetClass, newSubject);
  };

  // When Start Date changes manually (Updates dates, Day Orders, and timetable slots while preserving typed topics!)
  const handleStartDateChange = (newStartDate: string) => {
    setStartDate(newStartDate);
    if (newStartDate) {
      const autoEnd = computeEndDateFromStart(newStartDate, workingDaysCount);
      setEndDate(autoEnd);
      markDirty(true);
    }
    setDailyTasks(prev => {
      const updated = prev.map(t => {
        const date = getDateForDay(t.day, newStartDate);
        const resolved = resolveDayOrderDetailed(date, t.day);
        return {
          ...t,
          date,
          dayOrder: resolved.source === "cam" ? resolved.order : undefined,
          dayOrderSource: resolved.source === "cam" ? ("cam" as const) : undefined
        };
      });

      if (!newStartDate) return updated;

      const freshTimetable = buildDefaultTasksForWeek(newStartDate, selectedClass, selectedSubject, false);
      if (freshTimetable.length > 0) {
        return mergeTasksWithTimetable(updated, freshTimetable);
      }

      const existingDays = new Set(updated.map(t => t.day));
      const missingTasks = freshTimetable.filter(t => !existingDays.has(t.day));
      if (missingTasks.length === 0) return updated;

      const dayRank = new Map(availableDays.map((day, idx) => [day, idx]));
      return [...updated, ...missingTasks].sort(
        (a, b) => (dayRank.get(a.day) ?? Number.MAX_SAFE_INTEGER) - (dayRank.get(b.day) ?? Number.MAX_SAFE_INTEGER)
      );
    });
  };

  // Check if CAM has assigned any Day Order for this week
  const hasAnyCamDayOrder = useMemo(() => {
    const mondayStr = startDate || getMondayOfCurrentWeek();
    return availableDays.some(day => {
      const dStr = getDateForDay(day, mondayStr);
      const res = resolveDayOrderDetailed(dStr, day);
      return res.source === "cam";
    });
  }, [availableDays, startDate, resolveDayOrderDetailed]);

  // Handle task field updates
  const updateDailyTask = (idx: number, field: keyof DailySessionTask, value: any) => {
    markDirty(true);
    setDailyTasks(prev => {
      const next = [...prev];
      let updatedTask = { ...next[idx], [field]: value };
      // If day was changed, automatically update the date and day order
      if (field === "day") {
        const newDate = getDateForDay(value, startDate);
        const resolved = resolveDayOrderDetailed(newDate, value);
        updatedTask = {
          ...updatedTask,
          date: newDate,
          dayOrder: resolved.source === "cam" ? resolved.order : undefined,
          dayOrderSource: resolved.source === "cam" ? ("cam" as const) : undefined
        };
      }
      // If date was changed directly, resolve day order
      if (field === "date") {
        const resolved = resolveDayOrderDetailed(value, updatedTask.day);
        updatedTask = {
          ...updatedTask,
          dayOrder: resolved.source === "cam" ? resolved.order : undefined,
          dayOrderSource: resolved.source === "cam" ? ("cam" as const) : undefined
        };
      }
      next[idx] = updatedTask;
      return next;
    });
  };

  // Add another period on the same day (1 day can have 1 or more periods)
  const addPeriodAfterIndex = (idx: number) => {
    markDirty(true);
    setDailyTasks(prev => {
      const refTask = prev[idx];
      if (!refTask) return prev;
      const usedSlotsForDay = new Set(
        prev.filter(t => t.date === refTask.date).map(t => t.periodSlot || "")
      );
      const nextSlot = resolvedPeriodSlots.find(s => !usedSlotsForDay.has(s))
        || resolvedPeriodSlots[usedSlotsForDay.size % resolvedPeriodSlots.length]
        || `Period ${usedSlotsForDay.size + 1}`;
      const newTask: DailySessionTask = {
        day: refTask.day,
        dayOrder: refTask.dayOrder,
        dayOrderSource: refTask.dayOrderSource,
        date: refTask.date,
        periodSlot: nextSlot,
        topic: "",
        objectives: "",
        teachingMode: refTask.teachingMode || "Theory",
        materialUrl: "",
        status: "Planned"
      };
      const next = [...prev];
      next.splice(idx + 1, 0, newTask);
      return next;
    });
  };

  // Remove an extra period row (keeps at least 1 period per day unless it's an added duplicate)
  const removePeriodAt = (idx: number) => {
    markDirty(true);
    setDailyTasks(prev => prev.filter((_, i) => i !== idx));
  };

  // Build unique <= 31 char Excel sheet name preserving distinguishing suffixes (e.g. Lab, section)
  const makeUniqueSheetName = (cls: string, subj: string, used: Set<string>): string => {
    const clean = (s: string) => s.replace(/[\\/*?:\[\]]/g, " ").replace(/\s+/g, " ").trim();
    const parsedCls = parseCohort(cls);
    const deptShort = clean(parsedCls.courseName || cls.split("-")[0] || cls).slice(0, 8);
    const semNum = parsedCls.semester > 0 ? String(parsedCls.semester) : "";
    const secTag = parsedCls.section ? `-${parsedCls.section}` : "";
    const shortCls = clean(`${deptShort}${semNum ? ` S${semNum}` : ""}${secTag}`).slice(0, 12);

    const subjClean = clean(subj).replace(/\bwith\b/gi, "").replace(/\s+/g, " ").trim();
    const maxSubjLen = Math.max(10, 31 - shortCls.length - 3);
    let shortSubj = subjClean;
    if (shortSubj.length > maxSubjLen) {
      const hasLab = /\blab\b/i.test(shortSubj);
      if (hasLab) {
        const stem = shortSubj.replace(/\blab\b/i, "").trim().slice(0, Math.max(4, maxSubjLen - 4)).trim();
        shortSubj = `${stem} Lab`;
      } else {
        shortSubj = shortSubj.slice(0, maxSubjLen).trim();
      }
    }

    const rawBase = `${shortSubj} - ${shortCls}`.trim() || "Weekly Plan";
    let candidate = rawBase.slice(0, 31);
    let counter = 2;
    while (used.has(candidate.toLowerCase()) || ["info", "summary"].includes(candidate.toLowerCase())) {
      const suffix = ` ${counter++}`;
      candidate = `${rawBase.slice(0, 31 - suffix.length)}${suffix}`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  };

  // ─── EXCEL TEMPLATE DOWNLOAD — Single Workbook with All Selected Sheets & Auto Day Orders ───
  const handleDownloadTemplate = async () => {
    try {
      const ExcelJS = (await import("exceljs")).default;

      const targetClasses = selectedClasses.length > 0 ? selectedClasses : [selectedClass];
      const targetSubjects = selectedSubjects.length > 0 ? selectedSubjects : [selectedSubject];

      // Build valid (class, subject) pairs, putting active (selectedClass, selectedSubject) first
      const pairMap = new Map<string, { cls: string; subj: string }>();
      const addPair = (cls: string, subj: string) => {
        if (!cls || !subj) return;
        const key = `${cls.toLowerCase().trim()}||${subj.toLowerCase().trim()}`;
        if (!pairMap.has(key)) pairMap.set(key, { cls, subj });
      };

      const activeClassValidSubjs = getSubjectsForClasses([selectedClass]);
      if (
        activeClassValidSubjs.some(
          vs => isExactSubjectMatch(vs, selectedSubject)
        )
      ) {
        addPair(selectedClass, selectedSubject);
      }
      for (const cls of targetClasses) {
        const validSubjs = getSubjectsForClasses([cls]);
        const matchedSubjs = targetSubjects.filter(s =>
          validSubjs.some(vs => isExactSubjectMatch(vs, s))
        );
        matchedSubjs.forEach(subj => addPair(cls, subj));
      }
      if (pairMap.size === 0) {
        addPair(selectedClass, selectedSubject);
      }

      const pairs = Array.from(pairMap.values());
      const wb = new ExcelJS.Workbook();
      wb.creator = mentorName || "FACE Prep E-Campus";
      wb.created = new Date();

      const usedSheetNames = new Set<string>();
      const sheetIndexRows: Array<{ sheetName: string; cls: string; subj: string; week: string; count: number }> = [];
      const weekLabel = `Week ${selectedWeek}`;
      const COLS = [
        "Date",
        "Day",
        "Day Order",
        "Week",
        "Period",
        "Time of Period",
        "Subject",
        "Subject Type",
        "Topic Planned *",
        "Description",
        "Teaching Mode",
        "Material Link"
      ];
      const periodDropdownFormula = resolvedPeriodSlots.length > 0
        ? `"${resolvedPeriodSlots.map(s => s.replace(/"/g, "")).join(",")}"`
        : "";
      const modeDropdownFormula = `"${TEACHING_MODES.join(",")}"`;

      pairs.forEach(({ cls, subj }) => {
        const isActivePair =
          cls.toLowerCase().trim() === selectedClass.toLowerCase().trim() &&
          subj.toLowerCase().trim() === selectedSubject.toLowerCase().trim();

        const existingPlan = plans.find(p =>
          p.week_number === selectedWeek &&
          (p.class_group.toLowerCase().trim() === cls.toLowerCase().trim() || isCohortWithSectionMatch(p.class_group, cls)) &&
          isExactSubjectMatch(p.subject, subj)
        );

        const baseStartDate = isActivePair
          ? (startDate || existingPlan?.start_date || computeWeekWindow(selectedWeek, undefined, workingDaysCount).start)
          : (existingPlan?.start_date || startDate || computeWeekWindow(selectedWeek, undefined, workingDaysCount).start);

        const timetableTasks = buildDefaultTasksForWeek(baseStartDate, cls, subj, true);
        const hasActiveTypedTopics = isActivePair && dailyTasks.some(t => t.topic && t.topic.trim().length > 0);
        let rawTasks: DailySessionTask[] = [];
        if (hasActiveTypedTopics) {
          rawTasks = timetableTasks.length > 0 ? mergeTasksWithTimetable(dailyTasks, timetableTasks) : dailyTasks;
        } else if (existingPlan) {
          const parsed = parseSessionPlan(existingPlan.session_plan);
          rawTasks = timetableTasks.length > 0
            ? mergeTasksWithTimetable(parsed, timetableTasks)
            : (parsed.length > 0 ? parsed : timetableTasks);
        } else {
          rawTasks = timetableTasks;
        }

        // Ensure every row has proper Date, Day, Day Order & Time of Period data automatically
        const templateTasks = rawTasks.map((t, idx) => {
          const rowDate = t.date || getDateForDay(t.day, baseStartDate);
          const dt = rowDate ? new Date(rowDate + "T00:00:00") : null;
          const rowDay = t.day || (dt && !isNaN(dt.getTime())
            ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dt.getDay()]
            : "Monday");
          const autoResolved = resolveDayOrderForExcel(rowDate, rowDay);
          const resolvedOrder = t.dayOrder && t.dayOrder !== "None"
            ? t.dayOrder
            : autoResolved.order;
          const resolvedTime = t.periodSlot || resolvedPeriodSlots[idx % resolvedPeriodSlots.length] || `Period ${idx + 1}`;
          return {
            ...t,
            day: rowDay,
            date: rowDate,
            dayOrder: resolvedOrder,
            periodSlot: resolvedTime
          };
        });

        const cohortForPair = parseCohort(cls);
        const slotForPair = findSlotForCohortSubject(slots, subj, cls, coursesList, subjectsList);
        const pairKind = resolveSubjectKindBadge(
          subj,
          slotForPair || {
            department: cohortForPair.courseName,
            semester: cohortForPair.semester ? `Semester ${cohortForPair.semester}` : "",
          },
          subjectsList
        );
        const pairTypeLabel = pairKind?.label || "Theory";

        const sheetName = makeUniqueSheetName(cls, subj, usedSheetNames);
        const wsPlan = wb.addWorksheet(sheetName, {
          views: [{ state: "frozen", xSplit: 0, ySplit: 2 }]
        });

        wsPlan.columns = [
          { key: "date",         width: 14 },
          { key: "day",          width: 12 },
          { key: "dayOrder",     width: 14 },
          { key: "week",         width: 10 },
          { key: "periodNo",     width: 9  },
          { key: "period",       width: 22 },
          { key: "subject",      width: 28 },
          { key: "subjectType",  width: 14 },
          { key: "topic",        width: 40 },
          { key: "desc",         width: 42 },
          { key: "teachingMode", width: 20 },
          { key: "materialUrl",  width: 32 }
        ];

        // Row 1: Title banner (stores full Subject · Class for lossless round-trip)
        wsPlan.mergeCells("A1:L1");
        const titleCell = wsPlan.getCell("A1");
        titleCell.value = `Weekly Teaching Plan  ·  ${subj}  ·  ${cls}`;
        titleCell.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
        titleCell.alignment = { vertical: "middle", horizontal: "center" };
        titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF3730A3" } };
        wsPlan.getRow(1).height = 30;

        // Row 2: Column headers
        const headerRow = wsPlan.getRow(2);
        headerRow.height = 22;
        COLS.forEach((h, ci) => {
          const cell = headerRow.getCell(ci + 1);
          cell.value = h;
          cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4F46E5" } };
          cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
          cell.border = {
            top:    { style: "thin",   color: { argb: "FF6366F1" } },
            bottom: { style: "medium", color: { argb: "FFFFFFFF" } },
            left:   { style: "thin",   color: { argb: "FF6366F1" } },
            right:  { style: "thin",   color: { argb: "FF6366F1" } }
          };
        });

        // Data rows with per-day P1, P2... numbering
        templateTasks.forEach((t, idx) => {
          const row = wsPlan.getRow(idx + 3);
          row.height = 20;
          const dayPeriodNo = templateTasks.slice(0, idx + 1).filter(x => x.date === t.date).length;

          const rowData: string[] = [
            t.date || "",
            t.day || "",
            t.dayOrder || "",
            weekLabel,
            `P${dayPeriodNo}`,
            t.periodSlot || "",
            subj,
            pairTypeLabel,
            t.topic || "",
            t.objectives || (t as any).description || "",
            t.teachingMode ? normalizeTeachingMode(t.teachingMode) : "Theory",
            t.materialUrl || ""
          ];

          const isAlt = idx % 2 !== 0;

          rowData.forEach((val, ci) => {
            const cell = row.getCell(ci + 1);
            cell.value = val;
            cell.font = { name: "Calibri", size: 10 };
            cell.alignment = { vertical: "middle", horizontal: ci < 8 || ci === 10 ? "center" : "left", wrapText: true };
            cell.border = {
              top:    { style: "hair", color: { argb: "FFE2E8F0" } },
              bottom: { style: "hair", color: { argb: "FFE2E8F0" } },
              left:   { style: "hair", color: { argb: "FFE2E8F0" } },
              right:  { style: "hair", color: { argb: "FFE2E8F0" } }
            };

            if (ci >= 8) {
              cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFBEB" } };
              cell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF92400E" } };
            } else {
              cell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: isAlt ? "FFF5F3FF" : "FFFFFFFF" }
              };
            }
          });
        });

        // Add dropdown validations for Time of Period & Teaching Mode
        const maxValidationRow = Math.max(templateTasks.length + 15, 30);
        if (periodDropdownFormula && periodDropdownFormula.length <= 255) {
          for (let r = 3; r <= maxValidationRow; r++) {
            wsPlan.getCell(r, 6).dataValidation = {
              type: "list",
              allowBlank: true,
              showErrorMessage: false,
              formulae: [periodDropdownFormula]
            };
          }
        }
        if (modeDropdownFormula && modeDropdownFormula.length <= 255) {
          for (let r = 3; r <= maxValidationRow; r++) {
            wsPlan.getCell(r, 11).dataValidation = {
              type: "list",
              allowBlank: true,
              showErrorMessage: false,
              formulae: [modeDropdownFormula]
            };
          }
        }

        sheetIndexRows.push({ sheetName, cls, subj, week: weekLabel, count: templateTasks.length });
      });

      // ── Info & Sheet Index Worksheet ──
      const wsInfo = wb.addWorksheet("Info");
      wsInfo.columns = [
        { key: "col1", width: 28 },
        { key: "col2", width: 32 },
        { key: "col3", width: 28 },
        { key: "col4", width: 12 },
        { key: "col5", width: 14 }
      ];

      const infoHdr = wsInfo.getRow(1);
      infoHdr.height = 20;
      ["Field", "Value"].forEach((h, ci) => {
        const c = infoHdr.getCell(ci + 1);
        c.value = h;
        c.font = { bold: true, color: { argb: "FFFFFFFF" } };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF3730A3" } };
        c.alignment = { vertical: "middle" };
      });

      const infoData: [string, string][] = [
        ["Faculty Name",   mentorName || "—"],
        ["Campus",         collegeName || collegeId || "—"],
        ["Week",           weekLabel],
        ["Total Sheets",   String(sheetIndexRows.length)],
        ["Instructions",   "Fill 'Topic Planned *' and 'Description' on each sheet (add rows with the same Date if a day has more periods). Do not modify the 'Info' sheet. Upload this single file back into Weekly Plan Studio."]
      ];

      infoData.forEach(([guide, details]) => {
        const r = wsInfo.addRow([guide, details]);
        r.height = 18;
        r.getCell(1).font = { name: "Calibri", size: 10, bold: true };
        r.getCell(2).font = { name: "Calibri", size: 10 };
        r.getCell(2).alignment = { wrapText: true };
      });

      wsInfo.addRow([]);
      const idxHdr = wsInfo.addRow(["Sheet Name", "Class / Cohort", "Subject", "Week", "Period Count"]);
      idxHdr.height = 20;
      idxHdr.eachCell((c: any) => {
        c.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4F46E5" } };
      });
      sheetIndexRows.forEach(item => {
        wsInfo.addRow([item.sheetName, item.cls, item.subj, item.week, item.count]);
      });

      // ── Write buffer → native Blob download ──
      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeLabel = pairs.length > 1
        ? `${pairs.length}_Sections`
        : selectedSubject.replace(/[^a-zA-Z0-9]/g, "_");
      a.download = `Weekly_Plan_Template_Week_${selectedWeek}_${safeLabel}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast(
        pairs.length > 1
          ? `Downloaded single Excel workbook with ${pairs.length} sheets & automatic Day Orders.`
          : "Styled Excel template downloaded successfully.",
        "success"
      );
    } catch (err: any) {
      toast("Failed to download template: " + err.message, "error");
    }
  };

  // ─── EXCEL BULK UPLOAD (SINGLE/MULTI-SHEET WORKBOOK + MULTI-PERIOD PER DAY) ───

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async evt => {
      try {
        const XLSX = await import("xlsx");
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: "binary" });

        // 1. Parse Sheet Index from "Info" worksheet if present
        const sheetMetaMap = new Map<string, { cls: string; subj: string }>();
        if (wb.Sheets["Info"]) {
          const infoRows: any[][] = XLSX.utils.sheet_to_json(wb.Sheets["Info"], { header: 1, defval: "" });
          const idxHeaderRow = infoRows.findIndex(
            r => String(r[0] || "").trim() === "Sheet Name" && String(r[1] || "").trim() === "Class / Cohort"
          );
          if (idxHeaderRow !== -1) {
            infoRows.slice(idxHeaderRow + 1).forEach(r => {
              const sName = String(r[0] || "").trim();
              const cls = String(r[1] || "").trim();
              const subj = String(r[2] || "").trim();
              if (sName && cls && subj) {
                sheetMetaMap.set(sName, { cls, subj });
              }
            });
          }
        }

        const planSheets = wb.SheetNames.filter(n => !["Info", "Summary"].includes(n));
        const targetSheetNames = planSheets.length > 0 ? planSheets : [wb.SheetNames[0]];

        const getDayNameFromDate = (dateStr: string) => {
          const dt = new Date(dateStr + "T00:00:00");
          if (isNaN(dt.getTime())) return "Monday";
          return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dt.getDay()] || "Monday";
        };

        const mergeRowsIntoTasks = (baseTasks: DailySessionTask[], rawRows: any[]) => {
          const updatedTasks = baseTasks.map(t => ({ ...t }));
          const matchedIndices = new Set<number>();
          let updatedCount = 0;

          rawRows.forEach((row) => {
            const rawSlotId = String(row["Slot ID"] || row["slotId"] || "").trim();
            const rawDate = row["Date"] || row["Date (YYYY-MM-DD)"] || "";
            const dateVal = parseExcelDate(rawDate);
            const periodSlot = String(row["Time of Period"] || row["Period Slot"] || "").trim();
            const rawDayOrder = String(row["Day Order"] || "").trim();
            const topic = String(row["Topic Planned *"] || row["Topic Planned"] || row["Topic"] || "").trim();
            const objectives = String(row["Description"] || row["Notes"] || row["Objectives"] || "").trim();
            const rawMode = String(row["Teaching Mode"] || row["Mode"] || "").trim();
            const teachingMode = rawMode ? normalizeTeachingMode(rawMode) : undefined;
            const materialUrl = String(row["Material Link"] || row["Link"] || "").trim();
            if (!topic && !objectives && !materialUrl) return;

            let matchIdx = -1;
            if (rawSlotId && dateVal) {
              matchIdx = updatedTasks.findIndex(
                (t, idx) => !matchedIndices.has(idx) && String(t.slotId || "") === rawSlotId && t.date === dateVal
              );
            }
            if (matchIdx === -1 && dateVal && periodSlot) {
              matchIdx = updatedTasks.findIndex(
                (t, idx) =>
                  !matchedIndices.has(idx) &&
                  t.date === dateVal &&
                  (String(t.periodSlot || "").toLowerCase().trim() === periodSlot.toLowerCase().trim() ||
                    isTimeSlotMatch(String(t.periodSlot || ""), periodSlot))
              );
            }
            // Only fall back to date-only match when the Excel row has NO Time of Period specified
            if (matchIdx === -1 && dateVal && !periodSlot) {
              matchIdx = updatedTasks.findIndex((t, idx) => !matchedIndices.has(idx) && t.date === dateVal);
            }

            if (matchIdx !== -1) {
              matchedIndices.add(matchIdx);
              updatedTasks[matchIdx] = {
                ...updatedTasks[matchIdx],
                ...(periodSlot ? { periodSlot } : {}),
                ...(rawDayOrder && !updatedTasks[matchIdx].dayOrder ? { dayOrder: rawDayOrder } : {}),
                topic: topic || updatedTasks[matchIdx].topic,
                objectives: objectives || updatedTasks[matchIdx].objectives,
                ...(teachingMode ? { teachingMode } : {}),
                ...(materialUrl ? { materialUrl } : {})
              };
              if (topic) updatedCount++;
            } else if (dateVal && topic) {
              // Extra period added in Excel for this day (1 day with 1+ periods)
              const dayName = getDayNameFromDate(dateVal);
              const resolvedCam = resolveDayOrderDetailed(dateVal, dayName);
              const resolvedExcel = resolveDayOrderForExcel(dateVal, dayName);
              const insertTask: DailySessionTask = {
                ...(rawSlotId ? { slotId: rawSlotId } : {}),
                day: dayName,
                dayOrder: resolvedCam.source === "cam" ? resolvedCam.order : (rawDayOrder || resolvedExcel.order),
                dayOrderSource: resolvedCam.source === "cam" ? "cam" : undefined,
                date: dateVal,
                periodSlot: periodSlot || resolvedPeriodSlots[0] || "Period 1",
                topic,
                objectives,
                teachingMode: teachingMode || "Theory",
                materialUrl: materialUrl || "",
                status: "Planned"
              };

              // Insert in chronological Time-of-Period order within that date
              const insertMin = parseTimeToMinutes(insertTask.periodSlot || "");
              const dateIndices = updatedTasks
                .map((t, idx) => ({ t, idx }))
                .filter(item => item.t.date === dateVal);
              if (dateIndices.length > 0) {
                const afterItem = dateIndices.find(item => parseTimeToMinutes(item.t.periodSlot || "") > insertMin);
                if (afterItem) {
                  updatedTasks.splice(afterItem.idx, 0, insertTask);
                } else {
                  updatedTasks.splice(dateIndices[dateIndices.length - 1].idx + 1, 0, insertTask);
                }
              } else {
                updatedTasks.push(insertTask);
              }
              updatedCount++;
            }
          });

          return { updatedTasks, updatedCount };
        };

        let activeUpdatedCount = 0;
        let savedOtherSheets = 0;
        let skippedVerifiedSheets = 0;
        const failedSheets: string[] = [];

        for (const sName of targetSheetNames) {
          const ws = wb.Sheets[sName];
          if (!ws) continue;

          const aoa: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
          if (!aoa || aoa.length === 0) continue;

          // Determine (sheetClass, sheetSubject) from Info index → Row 1 banner → active selection
          let meta = sheetMetaMap.get(sName);
          if (!meta) {
            const banner = String(aoa[0]?.[0] || "");
            const bannerParts = banner.split("·").map(p => p.trim());
            if (bannerParts.length >= 3 && bannerParts[0].toLowerCase().includes("weekly teaching plan")) {
              meta = { subj: bannerParts[1], cls: bannerParts.slice(2).join(" · ") };
            }
          }
          const sheetClass = meta?.cls || selectedClass;
          const sheetSubject = meta?.subj || selectedSubject;

          // Auto-detect whether Row 0 is title banner (range: 1) or headers (range: 0)
          const row0Text = aoa[0].map(c => String(c || "").toLowerCase()).join("|");
          const startRow = row0Text.includes("date") && row0Text.includes("topic") ? 0 : 1;
          const rawRows: any[] = XLSX.utils.sheet_to_json(ws, { defval: "", range: startRow });
          if (!rawRows || rawRows.length === 0) continue;

          const isActiveSheet =
            (sheetClass.toLowerCase().trim() === selectedClass.toLowerCase().trim() ||
              isCohortWithSectionMatch(sheetClass, selectedClass)) &&
            isExactSubjectMatch(sheetSubject, selectedSubject);

          if (isActiveSheet) {
            const seed = dailyTasks.length > 0
              ? dailyTasks
              : buildDefaultTasksForWeek(startDate, sheetClass, sheetSubject, true);
            const res = mergeRowsIntoTasks(seed, rawRows);
            activeUpdatedCount += res.updatedCount;
            setDailyTasks(res.updatedTasks);
            markDirty(true);
            if (res.updatedCount > 0) {
              setShowNewWeekModal(true);
            }
          } else {
            const existingOther = plans.find(p =>
              p.week_number === selectedWeek &&
              (p.class_group.toLowerCase().trim() === sheetClass.toLowerCase().trim() || isCohortWithSectionMatch(p.class_group, sheetClass)) &&
              isExactSubjectMatch(p.subject, sheetSubject)
            );
            if (existingOther?.status === "Verified") {
              skippedVerifiedSheets++;
              continue;
            }

            const weekWin = resolveSequentialWeekWindow(selectedWeek, sheetClass, sheetSubject, plans);
            const targetStart = existingOther?.start_date || startDate || weekWin.start;
            const targetEnd = existingOther?.end_date || endDate || weekWin.end;
            const existingTasks = existingOther ? parseSessionPlan(existingOther.session_plan) : [];
            const timetableSeed = buildDefaultTasksForWeek(targetStart, sheetClass, sheetSubject, true);
            const seed = timetableSeed.length > 0
              ? (existingTasks.length > 0 ? mergeTasksWithTimetable(existingTasks, timetableSeed) : timetableSeed)
              : existingTasks;
            const { updatedTasks, updatedCount } = mergeRowsIntoTasks(seed, rawRows);
            if (updatedCount === 0) continue;

            const saveRes = await apiFetch("/api/weekly-plan", {
              method: "POST",
              body: {
                // Every creation request carries an id; the server reads by it (and by
                // week/class/subject) before writing, so re-imports update, not duplicate.
                id: existingOther?.id || newPlanId(),
                collegeId,
                mentorId,
                mentorName,
                department: department || "",
                subject: sheetSubject,
                classGroup: sheetClass,
                weekNumber: selectedWeek,
                startDate: targetStart,
                endDate: targetEnd,
                unit: existingOther?.unit || `Unit ${Math.min(5, Math.ceil(selectedWeek / 3))}`,
                sessionPlan: updatedTasks,
                teachingMode: normalizeTeachingMode((updatedTasks as DailySessionTask[]).find(t => t.teachingMode)?.teachingMode),
                status: existingOther?.status === "Needs Revision" ? "Needs Revision" : "Draft"
              }
            });
            if (saveRes?.success) {
              savedOtherSheets++;
            } else {
              failedSheets.push(`${sheetClass} (${saveRes?.message || "save failed"})`);
            }
          }
        }

        if (savedOtherSheets > 0) {
          await queryClient.invalidateQueries({ queryKey: ["weekly-plan"] });
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("fp_weekly_plan_updated"));
          }
        }

        setTimeout(() => {
          if (activeUpdatedCount === 0 && savedOtherSheets === 0) {
            toast(
              failedSheets.length > 0
                ? `Could not save sheet(s): ${failedSheets.join("; ")}`
                : skippedVerifiedSheets > 0
                ? `${skippedVerifiedSheets} verified sheet(s) skipped (already approved). No editable rows updated.`
                : "No filled topic rows matched in the uploaded file.",
              failedSheets.length > 0 ? "error" : "warning"
            );
          } else {
            const parts: string[] = [];
            if (activeUpdatedCount > 0) parts.push(`${activeUpdatedCount} period(s) loaded in studio`);
            if (savedOtherSheets > 0) parts.push(`${savedOtherSheets} additional section sheet(s) saved as Draft`);
            if (skippedVerifiedSheets > 0) parts.push(`${skippedVerifiedSheets} approved sheet(s) kept locked`);
            if (failedSheets.length > 0) parts.push(`${failedSheets.length} failed (${failedSheets.join("; ")})`);
            toast(
              `Imported: ${parts.join(", ")}.`,
              failedSheets.length > 0 ? "warning" : "success"
            );
          }
        }, 0);

      } catch (err: any) {
        toast("Failed to parse Excel file: " + err.message, "error");
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    };
    reader.readAsBinaryString(file);
  };

  // Save Plan (as Draft or Submitted)
  const handleSavePlan = async (
    statusToSave: "Draft" | "Submitted",
    opts?: { skipBlankConfirm?: boolean }
  ): Promise<boolean> => {
    if (!selectedClass || !selectedSubject) {
      toast("Select cohort and subject.", "error");
      return false;
    }

    if (statusToSave === "Submitted") {
      const hasAtLeastOneTopic = dailyTasks.some(t => t.topic.trim().length > 0);
      if (!hasAtLeastOneTopic) {
        toast("Add a topic to at least one period before submitting.", "error");
        return false;
      }
      // "Topic Planned *" is real: blank periods must be a conscious choice, not a silent pass-through.
      if (!opts?.skipBlankConfirm) {
        const blankPeriods = dailyTasks.filter(t => !isHolidayTask(t) && !t.topic.trim());
        if (blankPeriods.length > 0) {
          const proceed = await confirmAction({
            title: "Submit with blank periods?",
            message: `${blankPeriods.length} of ${dailyTasks.length} periods have no topic planned yet. Submit anyway? The SME will see these as “No topic specified”.`,
            confirmLabel: "Submit anyway",
            cancelLabel: "Keep editing"
          });
          if (!proceed) return false;
        }
      }
    }

    setSaving(true);
    try {
      const payload = {
        // Always send an id: reuse the loaded plan's id, or mint one for a new plan.
        // The server reads by this id before writing, so saving twice updates one row.
        id: currentPlanId || newPlanId(),
        collegeId,
        mentorId,
        mentorName,
        department: department || "",
        subject: selectedSubject,
        classGroup: selectedClass,
        weekNumber: selectedWeek,
        startDate,
        endDate,
        unit: unitName,
        sessionPlan: dailyTasks,
        // Plan-level mode/material mirror the first taught period (per-row values ride in sessionPlan).
        teachingMode: normalizeTeachingMode(dailyTasks.find(t => !isHolidayTask(t))?.teachingMode),
        materialUrl: dailyTasks.find(t => t.materialUrl?.trim())?.materialUrl?.trim() || "",
        status: statusToSave
      };

      const data = await apiFetch("/api/weekly-plan", {
        method: "POST",
        body: payload
      });

      if (data.success) {
        markDirty(false);
        // Remember the server's row id immediately (it may have adopted an existing
        // plan for this week/class/subject) so the next save updates that same row.
        const savedId = data.plan?.id || payload.id;
        setCurrentPlanId(savedId);
        setCurrentStatus(statusToSave);
        setPlanUpdatedAt(data.plan?.updated_at || data.plan?.created_at || new Date().toISOString());
        const savedRef = formatPlanRef({ id: savedId, week_number: selectedWeek, subject: selectedSubject });
        toast(
          statusToSave === "Submitted"
            ? `Weekly plan submitted to SME for verification! Ref ${savedRef}.`
            : `Weekly plan saved as draft. Ref ${savedRef}.`,
          "success"
        );
        await queryClient.invalidateQueries({ queryKey: ["weekly-plan"] });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("fp_weekly_plan_updated"));
        }
        return true;
      } else {
        toast(data.message || "Failed to save weekly plan", "error");
        return false;
      }
    } catch (e: any) {
      toast("Error saving weekly plan: " + e.message, "error");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const filledPeriodsCount = dailyTasks.filter(t => t.topic.trim().length > 0).length;
  const blankTopicPeriodsCount = dailyTasks.filter(t => !isHolidayTask(t) && !t.topic.trim()).length;
  const completedInCurrentPlan = dailyTasks.filter(
    t => t.status === "Completed" || t.conductedStatus === "Completed"
  ).length;

  // Verified = permanently locked — SME has approved, mentor cannot edit
  const isVerified = currentStatus === "Verified";
  // Submitted = content locked but can be re-submitted after unlock
  const isLocked = currentStatus === "Submitted" || isVerified;
  // Editable states
  const isEditable = currentStatus === "Draft" || currentStatus === "Needs Revision";

  const handleUnlock = async () => {
    if (isVerified) return; // Verified plans cannot be unlocked by mentor
    // Persist the reopen immediately as a Draft save: until now this only flipped
    // local state, so the SME queue still showed "Submitted" and could verify the
    // stale version underneath the mentor's edits.
    const saved = await handleSavePlan("Draft");
    if (saved) {
      toast("Plan reopened and saved as Draft. The SME sees it as Draft until you re-submit.", "info");
    }
  };

  // Load a plan from the history archive table
  const handleOpenFromArchive = (plan: WeeklyPlanRecord) => {
    if (!guardCleanNavigation()) return;
    setSelectedClass(plan.class_group);
    setSelectedClasses(prev => (prev.includes(plan.class_group) ? prev : [...prev, plan.class_group]));
    setSelectedSubject(plan.subject);
    setSelectedSubjects(prev => (prev.includes(plan.subject) ? prev : [...prev, plan.subject]));
    setSelectedWeek(plan.week_number);
    loadPlanForWeek(plan.week_number, plan.class_group, plan.subject, plans);
    studioTopRef.current?.scrollIntoView({ behavior: "smooth" });
    toast(`Loaded Week ${plan.week_number} plan for ${plan.subject}.`, "info");
  };

  // Filtered archive plans
  const filteredArchivePlans = useMemo(() => {
    return plans.filter(p => {
      if (archiveFilterScope === "current") {
        const classMatch = !selectedClass || selectedClass === "Default Cohort" || selectedClass === "All Classes" ||
          p.class_group.toLowerCase().trim() === selectedClass.toLowerCase().trim() ||
          isCohortWithSectionMatch(p.class_group, selectedClass);
        const subjectMatch = !selectedSubject || selectedSubject === "General Subject" || selectedSubject === "All Subjects" ||
          isExactSubjectMatch(p.subject, selectedSubject);
        if (!classMatch || !subjectMatch) return false;
      }
      if (archiveSearch.trim()) {
        const q = archiveSearch.toLowerCase().trim();
        const matchSubj = (p.subject || "").toLowerCase().includes(q);
        const matchClass = (p.class_group || "").toLowerCase().includes(q);
        const matchWeek = String(p.week_number).includes(q) || `week ${p.week_number}`.includes(q);
        const matchRemarks = (p.sme_remarks || p.cam_feedback || "").toLowerCase().includes(q);
        if (!matchSubj && !matchClass && !matchWeek && !matchRemarks) return false;
      }
      return true;
    }).sort((a, b) => b.week_number - a.week_number);
  }, [plans, archiveFilterScope, archiveSearch, selectedClass, selectedSubject]);

  // Mentor-side plan references (same WP- tokens the SME copies) + real decision trail.
  const mentorPlanRefs = useMemo(() => buildPlanRefMap(plans), [plans]);
  const currentPlanRecord = currentPlanId
    ? plans.find(p => p.id === currentPlanId) || null
    : matchingPlans.find(p => p.week_number === selectedWeek) || null;

  const copyMentorPlanRef = useCallback(async (ref: string) => {
    if (!ref) return;
    try {
      await navigator.clipboard.writeText(ref);
      toast(`Plan reference ${ref} copied.`, "success");
    } catch {
      toast("Could not copy the plan reference.", "warning");
    }
  }, [toast]);

  const discardChanges = useCallback(() => {
    loadPlanForWeek(selectedWeek, selectedClass, selectedSubject, plans);
    toast("Unsaved changes discarded. The saved plan was reloaded.", "info");
  }, [loadPlanForWeek, selectedWeek, selectedClass, selectedSubject, plans, toast]);

  // Submission history from the real append-only review trail (same entries the SME
  // sees), anchored to submitted_at — the old two-entry synthesis lost revision cycles.
  const submissionLog: Array<{ action: string; by: string; at: string; remarks?: string; color: string; icon: string }> = (() => {
    const entries: Array<{ action: string; by: string; at: string; remarks?: string; color: string; icon: string }> = [];
    const submittedAt = currentPlanRecord?.submitted_at || "";
    if (currentPlanId && currentStatus !== "Draft" && submittedAt) {
      entries.push({ action: "Submitted to SME", by: mentorName, at: submittedAt, color: "amber", icon: "send" });
    }
    (currentPlanRecord?.review_history || []).forEach(entry => {
      const verified = String(entry.status || "").toLowerCase() === "verified";
      entries.push({
        action: verified ? "Verified" : entry.status || "Needs Revision",
        by: entry.actor_name || "Reviewer",
        at: entry.created_at || "",
        remarks: entry.remarks || undefined,
        color: verified ? "emerald" : "rose",
        icon: verified ? "check" : "alert"
      });
    });
    if (entries.length === 0 && verifiedAt && verifiedBy) {
      entries.push({
        action: currentStatus === "Verified" ? "Verified" : "Needs Revision",
        by: verifiedBy,
        at: verifiedAt,
        remarks: currentFeedback || undefined,
        color: currentStatus === "Verified" ? "emerald" : "rose",
        icon: currentStatus === "Verified" ? "check" : "alert"
      });
    }
    return entries;
  })();
  const hasLog = submissionLog.length > 0;

  const selectedSubjectKind = useMemo(() => {
    const cohort = parseCohort(selectedClass);
    const slot = findSlotForCohortSubject(slots, selectedSubject, selectedClass, coursesList, subjectsList);
    const slotLike = slot || {
      department: cohort.courseName,
      semester: cohort.semester ? `Semester ${cohort.semester}` : "",
    };
    return resolveSubjectKindBadge(selectedSubject, slotLike, subjectsList);
  }, [slots, selectedClass, selectedSubject, subjectsList, coursesList]);

  // The remark the mentor must address: the plan's own feedback column first, then the
  // latest recorded review-history remark (covers rows where the column was cleared).
  const revisionRemark = currentStatus === "Needs Revision"
    ? (currentFeedback || [...(currentPlanRecord?.review_history || [])].reverse().find(entry => entry.remarks?.trim())?.remarks || "")
    : "";
  const submitLabel = currentStatus === "Needs Revision"
    ? `Re-submit W${selectedWeek}`
    : currentStatus === "Submitted"
    ? `Re-submit W${selectedWeek}`
    : `Submit W${selectedWeek}`;

  const handleOpenSubmitModal = () => {
    if (!selectedClass || !selectedSubject) {
      toast("Select cohort and subject.", "error");
      return;
    }
    const hasAtLeastOneTopic = dailyTasks.some(t => t.topic.trim().length > 0);
    if (!hasAtLeastOneTopic) {
      toast("Add a topic to at least one period before submitting.", "error");
      return;
    }
    setShowSubmitModal(true);
  };

  const handleConfirmSubmit = async () => {
    const ok = await handleSavePlan("Submitted", { skipBlankConfirm: true });
    if (ok) setShowSubmitModal(false);
  };

  const isNewUpcomingWeek = !currentPlanId && isEditable;
  const teachingPeriodsCount = dailyTasks.filter(t => !isHolidayTask(t)).length;

  const selectedSubjectTypeLabel = selectedSubjectKind?.label || "Theory";

  const handleExportCurrentPlan = async () => {
    try {
      const XLSX = await import("xlsx");
      const rows = dailyTasks.map((t, i) => {
        const dayPeriodNo = dailyTasks.slice(0, i + 1).filter(x => x.date === t.date).length;
        return {
          "Date": t.date || "",
          "Day": t.day || "",
          "Day Order": t.dayOrder || "",
          "Week": `Week ${selectedWeek}`,
          "Period": `P${dayPeriodNo}`,
          "Time of Period": t.periodSlot || resolvedPeriodSlots[i % resolvedPeriodSlots.length] || "",
          "Subject": selectedSubject,
          "Subject Type": selectedSubjectTypeLabel,
          "Topic Planned *": t.topic || "",
          "Description": t.objectives || "",
          "Teaching Mode": t.teachingMode || "Theory",
          "Material Link": t.materialUrl || "",
          "SME Status": currentStatus
        };
      });
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, "Weekly Plan");
      const safeSubject = selectedSubject.replace(/[^a-zA-Z0-9]/g, "_");
      XLSX.writeFile(wb, `Plan_Week${selectedWeek}_${safeSubject}.xlsx`);
      toast("Plan exported.", "success");
    } catch (e: any) {
      toast("Export failed: " + e.message, "error");
    }
  };

  const renderPeriodTable = () => (
    <div className="overflow-x-auto">
      <Table className="w-full text-left border-collapse text-xs min-w-[960px]">
        <TableHeader>
          <TableRow className="bg-white text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
            <TableHead className="py-2 px-2.5 w-10 text-center">#</TableHead>
            <TableHead className="py-2 px-2.5 w-28">Date</TableHead>
            <TableHead className="py-2 px-2.5 w-32">Slot</TableHead>
            <TableHead className="py-2 px-2.5 w-44">Subject &amp; Type</TableHead>
            <TableHead className="py-2 px-2.5">Topic *</TableHead>
            <TableHead className="py-2 px-2.5 w-36">Notes</TableHead>
            <TableHead className="py-2 px-2.5 w-32">Mode</TableHead>
            <TableHead className="py-2 px-2.5 w-32">Link</TableHead>
            {isEditable && <TableHead className="py-2 px-2 w-10 text-right" aria-label="Actions" />}
          </TableRow>
        </TableHeader>
        <TableBody className="divide-y divide-slate-100">
          {dailyTasks.length === 0 ? (
            <TableRow>
              <TableCell colSpan={isEditable ? 9 : 8} className="py-10 text-center text-slate-500">
                {!dailyConfigsLoaded
                  ? "Loading schedule…"
                  : `No periods for ${selectedSubject} (${selectedClass}).`}
              </TableCell>
            </TableRow>
          ) : (
            dailyTasks.map((task, idx) => {
              const dayPeriodNum = dailyTasks.slice(0, idx + 1).filter(t => t.date === task.date).length;
              const sameDayCount = dailyTasks.filter(t => t.date === task.date).length;
              const isLastForDay = idx === dailyTasks.length - 1 || dailyTasks[idx + 1]?.date !== task.date;
              const isHolidayRow = task.periodSlot === "Holiday" || task.dayOrder?.toLowerCase().includes("holiday");
              const shortOrder =
                task.dayOrder && task.dayOrder !== "None"
                  ? task.dayOrder.replace(/^Day\s+/i, "D")
                  : "";

              return (
                <TableRow key={idx} className={isHolidayRow ? "bg-rose-50/30" : "hover:bg-slate-50/70 transition-colors"}>
                  {/* # */}
                  <TableCell className="py-2 px-2.5 text-center font-mono tabular-nums text-[11px] font-semibold text-slate-500">
                    P{dayPeriodNum}
                  </TableCell>

                  {/* Date · Day Order combined */}
                  <TableCell className="py-2 px-2.5 whitespace-nowrap">
                    <span className="font-mono tabular-nums text-[11px] font-medium text-slate-700">
                      {task.date ? formatShortDate(task.date) : "—"}
                    </span>
                    {shortOrder && (
                      <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[11px] font-semibold font-mono ${
                        isHolidayRow
                          ? "bg-rose-50 text-rose-700 border border-rose-200"
                          : "bg-amber-50 text-amber-800 border border-amber-200"
                      }`}>
                        {shortOrder}
                      </span>
                    )}
                  </TableCell>

                  {/* Period Slot */}
                  <TableCell className="py-2 px-2.5 whitespace-nowrap">
                    {isEditable && !isHolidayRow && !task.slotId ? (
                      <select
                        aria-label={`Period slot for ${task.date || task.day} P${dayPeriodNum}`}
                        value={task.periodSlot || resolvedPeriodSlots[idx % resolvedPeriodSlots.length] || `Period ${dayPeriodNum}`}
                        onChange={e => updateDailyTask(idx, "periodSlot", e.target.value)}
                        className="h-8 w-full px-2 bg-white border border-slate-200 rounded-lg text-[11px] font-medium text-slate-700 outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 cursor-pointer"
                      >
                        {Array.from(new Set([...resolvedPeriodSlots, task.periodSlot].filter(Boolean))).map(ps => (
                          <option key={ps} value={ps}>{ps}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] font-medium text-slate-700 font-mono tabular-nums">
                        {isHolidayRow ? "Holiday" : task.periodSlot || resolvedPeriodSlots[idx % resolvedPeriodSlots.length] || `P${dayPeriodNum}`}
                      </span>
                    )}
                  </TableCell>

                  {/* Subject & Type */}
                  <TableCell className="py-2 px-2.5">
                    {isHolidayRow ? (
                      <span className="text-slate-400 text-[11px]">—</span>
                    ) : (
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-slate-800 truncate max-w-[165px]" title={selectedSubject}>
                          {selectedSubject}
                        </div>
                        <SubjectKindBadgePill kind={selectedSubjectKind} className="text-[11px] font-bold mt-0.5" />
                      </div>
                    )}
                  </TableCell>

                  {/* Topic * */}
                  <TableCell className="py-1.5 px-2.5">
                    {isLocked ? (
                      <div className={`flex items-center gap-1.5 ${!isVerified ? "group" : ""}`}>
                        <span className={`flex-1 text-xs ${
                          task.topic ? "text-slate-900 font-medium" : "text-slate-400 italic"
                        }`}>
                          {task.topic || "—"}
                        </span>
                        {!isVerified && (
                          <button
                            type="button"
                            onClick={handleUnlock}
                            title="Edit"
                            className="h-6 w-6 rounded-md flex items-center justify-center text-slate-400 hover:text-amber-700 hover:bg-amber-50 opacity-0 group-hover:opacity-100 transition shrink-0 cursor-pointer"
                          >
                            <Edit2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <input
                        type="text"
                        aria-label={`Topic for ${task.date || task.day}, P${dayPeriodNum}`}
                        placeholder={isHolidayRow ? "Holiday" : "Topic *"}
                        disabled={isHolidayRow}
                        value={task.topic}
                        onChange={e => updateDailyTask(idx, "topic", e.target.value)}
                        className={`w-full h-8 px-2.5 bg-white border rounded-lg text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 disabled:bg-transparent disabled:border-transparent ${
                          !isHolidayRow && !task.topic.trim() ? "border-amber-300 bg-amber-50/30" : "border-slate-200"
                        }`}
                      />
                    )}
                  </TableCell>

                  {/* Notes */}
                  <TableCell className="py-1.5 px-2.5">
                    {isLocked ? (
                      <span className={`block text-[11px] truncate max-w-[180px] ${
                        task.objectives ? "text-slate-600" : "text-slate-400 italic"
                      }`} title={task.objectives || ""}>
                        {task.objectives || "—"}
                      </span>
                    ) : (
                      <input
                        type="text"
                        aria-label={`Notes for ${task.date || task.day}, P${dayPeriodNum}`}
                        placeholder="Notes"
                        disabled={isHolidayRow}
                        value={task.objectives}
                        onChange={e => updateDailyTask(idx, "objectives", e.target.value)}
                        className="w-full h-8 px-2 bg-white border border-slate-200 rounded-lg text-[11px] text-slate-700 outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 disabled:bg-transparent disabled:border-transparent"
                      />
                    )}
                  </TableCell>

                  {/* Mode */}
                  <TableCell className="py-1.5 px-2.5">
                    {isHolidayRow ? (
                      <span className="text-slate-400 text-[11px]">—</span>
                    ) : isLocked ? (
                      <span className="text-[11px] font-medium text-slate-700 whitespace-nowrap">
                        {task.teachingMode || "Theory"}
                      </span>
                    ) : (
                      <select
                        aria-label={`Teaching mode for ${task.date || task.day}, P${dayPeriodNum}`}
                        value={normalizeTeachingMode(task.teachingMode)}
                        onChange={e => updateDailyTask(idx, "teachingMode", e.target.value)}
                        className="w-full h-8 px-2 bg-white border border-slate-200 rounded-lg text-[11px] font-medium text-slate-700 outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 cursor-pointer"
                      >
                        {TEACHING_MODES.map(mode => (
                          <option key={mode} value={mode}>{mode}</option>
                        ))}
                      </select>
                    )}
                  </TableCell>

                  {/* Material Link */}
                  <TableCell className="py-1.5 px-2.5">
                    {isHolidayRow ? (
                      <span className="text-slate-400 text-[11px]">—</span>
                    ) : isLocked ? (
                      task.materialUrl ? (
                        <a
                          href={task.materialUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 hover:underline"
                        >
                          <ExternalLink className="h-3 w-3 shrink-0" />
                          <span>Open</span>
                        </a>
                      ) : (
                        <span className="text-slate-400 text-[11px]">—</span>
                      )
                    ) : (
                      <input
                        type="url"
                        aria-label={`Material link for ${task.date || task.day}, P${dayPeriodNum}`}
                        placeholder="https://…"
                        value={task.materialUrl || ""}
                        onChange={e => updateDailyTask(idx, "materialUrl", e.target.value)}
                        className="w-full h-8 px-2 bg-white border border-slate-200 rounded-lg text-[11px] text-slate-700 outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                      />
                    )}
                  </TableCell>

                  {/* Remove only for legacy manually-added rows without a timetable slotId */}
                  {isEditable && (
                    <TableCell className="py-1.5 px-2 text-right whitespace-nowrap">
                      {!isHolidayRow && sameDayCount > 1 && !task.slotId ? (
                        <button
                          type="button"
                          onClick={() => removePeriodAt(idx)}
                          title="Remove extra row"
                          aria-label="Remove extra row"
                          className="h-7 w-7 rounded-md text-slate-400 hover:text-rose-700 hover:bg-rose-50 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </TableCell>
                  )}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );

  // Reserve room for the fixed mobile submit bar (below) so the last row / archive
  // table is never hidden behind it. The bar only exists below `md`.
  return (
    <div
      ref={studioTopRef}
      className={`space-y-4 font-sans ${isEditable ? "pb-[calc(9rem_+_env(safe-area-inset-bottom))] md:pb-0" : ""}`}
    >
      {/* ─── Header & Context Card (flat, minimal wording) ─── */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold tracking-tight text-slate-900">Weekly Plan</h2>
              {isVerified ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                  <span>Verified{verifiedBy ? ` · ${verifiedBy}` : ""}</span>
                </span>
              ) : (
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  currentStatus === "Needs Revision"
                    ? "bg-rose-50 text-rose-700 border-rose-200"
                    : currentStatus === "Submitted"
                      ? "bg-amber-50 text-amber-800 border-amber-200"
                      : "bg-slate-50 text-slate-600 border-slate-200"
                }`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${
                    currentStatus === "Needs Revision"
                      ? "bg-rose-500"
                      : currentStatus === "Submitted"
                        ? "bg-amber-500"
                        : "bg-slate-400"
                  }`} />
                  <span>{currentStatus}</span>
                </span>
              )}
              {isDirty && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-900 border border-amber-200">
                  Unsaved
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 font-medium mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{mentorName}</span>
              {collegeName && (
                <>
                  <span className="text-slate-300">·</span>
                  <span>{collegeName}</span>
                </>
              )}
              {currentPlanId && (
                <>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => copyMentorPlanRef(mentorPlanRefs.get(currentPlanId) || currentPlanId)}
                    aria-label={`Copy plan reference ${mentorPlanRefs.get(currentPlanId) || currentPlanId}`}
                    title="Copy reference"
                    className="inline-flex items-center gap-1 font-mono text-slate-600 hover:text-amber-700 cursor-pointer"
                  >
                    <span>{mentorPlanRefs.get(currentPlanId) || currentPlanId}</span>
                    <Copy className="h-2.5 w-2.5" />
                  </button>
                </>
              )}
              {!isDirty && planUpdatedAt && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="tabular-nums">{formatSubmittedAt(planUpdatedAt)}</span>
                </>
              )}
              {hasLog && (
                <>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => setShowHistory(h => !h)}
                    className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-semibold cursor-pointer"
                  >
                    <span>History ({submissionLog.length})</span>
                    <ChevronDown className={`h-3 w-3 transition-transform ${showHistory ? "rotate-180" : ""}`} />
                  </button>
                </>
              )}
            </p>
          </div>

          {/* Action bar: max 3 primary controls */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {!isVerified && (
              <>
                <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".xlsx,.xls" className="hidden" />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="h-9 px-3 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5 text-slate-500" />
                      <span>Import</span>
                      <ChevronDown className="h-3 w-3 text-slate-400" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[160px]">
                    <DropdownMenuItem onClick={handleDownloadTemplate} className="gap-2 text-xs font-medium cursor-pointer">
                      <Download className="h-3.5 w-3.5 text-slate-500" />
                      <span>Template (.xlsx)</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => fileInputRef.current?.click()} className="gap-2 text-xs font-medium cursor-pointer">
                      <Upload className="h-3.5 w-3.5 text-slate-500" />
                      <span>Upload Excel</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}

            {isEditable && isDirty && (
              <button
                type="button"
                disabled={saving}
                onClick={discardChanges}
                className="h-9 px-2.5 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                Discard
              </button>
            )}
          </div>
        </div>

        {/* Compact inline status notes (1 line each, zero filler prose) */}
        {(() => {
          const subj = subjectsList.find((s: any) => s.name.toLowerCase().trim() === selectedSubject.toLowerCase().trim());
          const isSkill = (subj?.type || "").toLowerCase() === "skill" || isSkillSubject(subj || selectedSubject);
          if (!isSkill) return null;
          const verdict = matchingPlans.find(p => p.week_number === selectedWeek)?.skill_verdict;
          if (!verdict || verdict.verdict === "pending") {
            return (
              <div className="mt-2.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                <Clock3 className="h-3 w-3 text-slate-400 shrink-0" />
                <span>Skill verdict: <strong className="text-slate-700">Pending SME</strong></span>
              </div>
            );
          }
          const styles: Record<string, string> = {
            cleared: "bg-emerald-50 border-emerald-200 text-emerald-800",
            not_cleared: "bg-rose-50 border-rose-200 text-rose-800",
            needs_revision: "bg-amber-50 border-amber-200 text-amber-800"
          };
          const labels: Record<string, string> = {
            cleared: "Cleared",
            not_cleared: "Not Cleared",
            needs_revision: "Needs Revision"
          };
          return (
            <div className={`mt-2.5 px-3 py-1.5 rounded-lg border flex items-center gap-2 text-xs flex-wrap ${styles[verdict.verdict] || styles.cleared}`}>
              <span className="font-semibold">Skill: {labels[verdict.verdict] || verdict.verdict}</span>
              {verdict.score != null && <span className="font-mono tabular-nums font-semibold">· {verdict.score}</span>}
              {verdict.remarks && <span className="italic opacity-90">&ldquo;{verdict.remarks}&rdquo;</span>}
              {verdict.verified_by && <span className="text-[11px] opacity-75">· {verdict.verified_by}</span>}
            </div>
          );
        })()}

        {isVerified && currentFeedback && (
          <div className="mt-2.5 px-3 py-1.5 rounded-lg bg-emerald-50/70 border border-emerald-200 flex items-center gap-2 text-xs text-emerald-900">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span className="font-semibold shrink-0">SME:</span>
            <span className="italic truncate">&ldquo;{currentFeedback}&rdquo;</span>
          </div>
        )}

        {/* Collapsible History Log */}
        {hasLog && showHistory && (
          <div className="mt-2.5 space-y-1.5 border-t border-slate-100 pt-2.5">
            {submissionLog.map((entry, i) => (
              <div
                key={i}
                className={`flex items-start gap-2 px-2.5 py-2 rounded-lg border text-xs ${
                  entry.color === "emerald" ? "bg-emerald-50/70 border-emerald-100" :
                  entry.color === "rose"    ? "bg-rose-50/70 border-rose-100" :
                                             "bg-amber-50/70 border-amber-200"
                }`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-semibold text-[11px] ${
                      entry.color === "emerald" ? "text-emerald-800" :
                      entry.color === "rose"    ? "text-rose-800" :
                                                 "text-amber-800"
                    }`}>{entry.action} · {entry.by}</span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                      {String(entry.at).replace("T", " ").split(".")[0]}
                    </span>
                  </div>
                  {entry.remarks && (
                    <p className="text-[11px] text-slate-600 mt-0.5 italic">&ldquo;{entry.remarks}&rdquo;</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ─── Compact Context Row ─── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-3 mt-3 border-t border-slate-100 items-end">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Class &amp; Section
            </label>
            <ComboDropdown
              label="Class & Section"
              values={selectedClasses}
              activeValue={selectedClass}
              options={classOptions}
              onFocusValue={val => handleClassChange(val)}
              onChange={vals => {
                const newlyAdded = vals.length > selectedClasses.length
                  ? vals.find(v => !selectedClasses.includes(v))
                  : undefined;
                setSelectedClasses(vals);
                const validSubjs = getSubjectsForClasses(vals);
                const nextSelectedSubjs = selectedSubjects.filter(s => validSubjs.includes(s));
                const ensuredSubjs = nextSelectedSubjs.length > 0
                  ? nextSelectedSubjs
                  : (validSubjs[0] ? [validSubjs[0]] : []);
                if (ensuredSubjs.length > 0) setSelectedSubjects(ensuredSubjs);

                if (newlyAdded) {
                  handleClassChange(newlyAdded);
                } else if (vals.length > 0 && !vals.includes(selectedClass)) {
                  handleClassChange(vals[0]);
                } else if (vals.length > 0 && ensuredSubjs[0] && !validSubjs.includes(selectedSubject)) {
                  handleSubjectChange(ensuredSubjs[0]);
                }
              }}
              placeholder="Select class..."
              emptyMessage="No classes assigned"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Subject
            </label>
            <ComboDropdown
              label="Subject"
              values={selectedSubjects}
              activeValue={selectedSubject}
              options={subjectOptions}
              onFocusValue={val => handleSubjectChange(val)}
              onChange={vals => {
                setSelectedSubjects(vals);
                if (vals.length > 0 && !vals.includes(selectedSubject)) {
                  handleSubjectChange(vals[0]);
                } else if (vals.length > selectedSubjects.length) {
                  const newlyAdded = vals.find(v => !selectedSubjects.includes(v));
                  if (newlyAdded) handleSubjectChange(newlyAdded);
                }
              }}
              placeholder="Select subject..."
              emptyMessage="No subjects mapped"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Dates
            </label>
            <button
              type="button"
              onClick={() => {
                setDateSnapshot({ start: startDate, end: endDate });
                setShowDateModal(true);
              }}
              className="w-full h-9 px-2.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 transition-colors flex items-center justify-between gap-2 cursor-pointer"
              title="Edit week start date"
            >
              <span className="flex items-center gap-1.5 truncate font-mono tabular-nums text-[11px]">
                <CalendarRange className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span className="truncate">
                  {startDate && endDate ? `${formatShortDate(startDate)} – ${formatShortDate(endDate)}` : "Set dates"}
                </span>
              </span>
              <span className="text-[11px] font-semibold text-amber-700 shrink-0">
                {workingDaysCount}d
              </span>
            </button>
          </div>
        </div>

        {/* ─── Teaching Dates Modal ─── */}
        {showDateModal && (
          <Dialog
            open={true}
            onOpenChange={(next) => {
              if (!next) {
                handleStartDateChange(dateSnapshot.start);
                setEndDate(dateSnapshot.end);
                setShowDateModal(false);
              }
            }}
            ariaLabel={`Week ${selectedWeek} Dates`}
            overlayClassName="bg-slate-950/60 backdrop-blur-sm animate-fadeIn"
            panelClassName="max-w-sm max-h-[90vh] p-5 space-y-4 rounded-2xl animate-scaleUp"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Week {selectedWeek} Dates · {workingDaysCount}d
              </h3>
              <button
                type="button"
                onClick={() => {
                  handleStartDateChange(dateSnapshot.start);
                  setEndDate(dateSnapshot.end);
                  setShowDateModal(false);
                }}
                aria-label="Close"
                className="h-8 w-8 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Start</label>
                <input
                  type="date"
                  aria-label="Start Date"
                  value={startDate}
                  onChange={e => handleStartDateChange(e.target.value)}
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800 outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 cursor-pointer"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">End (auto)</label>
                <input
                  type="date"
                  aria-label="End Date"
                  value={endDate}
                  readOnly
                  aria-readonly="true"
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-500 outline-none cursor-not-allowed"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  handleStartDateChange(dateSnapshot.start);
                  setEndDate(dateSnapshot.end);
                  setShowDateModal(false);
                }}
                className="h-9 px-3.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setShowDateModal(false)}
                className="h-9 px-3.5 rounded-lg text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer"
              >
                Apply
              </button>
            </div>
          </Dialog>
        )}

        {/* ─── Slim Single-Line Week Pills (click any week to open popup) ─── */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {matchingPlans.map(p => {
            const isActive = p.week_number === selectedWeek;
            const dot =
              p.status === "Verified"
                ? "bg-emerald-500"
                : p.status === "Needs Revision"
                  ? "bg-rose-500"
                  : p.status === "Submitted"
                    ? "bg-amber-500"
                    : "bg-slate-300";

            return (
              <button
                key={p.id || p.week_number}
                type="button"
                onClick={() => {
                  if (p.week_number !== selectedWeek && !guardCleanNavigation()) return;
                  setSelectedWeek(p.week_number);
                  loadPlanForWeek(p.week_number, selectedClass, selectedSubject, plans);
                  setShowNewWeekModal(true);
                }}
                title={`Week ${p.week_number} · ${p.status}`}
                className={`h-8 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition ${
                  isActive
                    ? "bg-amber-50 border-amber-400 text-slate-900 font-bold"
                    : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:border-slate-300 font-medium"
                }`}
              >
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full shrink-0 ${dot}`} />
                <span className="font-mono tabular-nums">W{p.week_number}</span>
                {p.start_date && p.end_date && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 hidden sm:inline">
                    {formatShortDate(p.start_date)}–{formatShortDate(p.end_date)}
                  </span>
                )}
              </button>
            );
          })}

          {!matchingPlans.some(p => p.week_number === nextSequentialWeek) && (
            <button
              type="button"
              onClick={() => {
                if (selectedWeek !== nextSequentialWeek || currentPlanId) {
                  if (!guardCleanNavigation()) return;
                  setSelectedWeek(nextSequentialWeek);
                  loadPlanForWeek(nextSequentialWeek, selectedClass, selectedSubject, plans);
                }
                setShowNewWeekModal(true);
              }}
              title={`Week ${nextSequentialWeek} (Upcoming)`}
              className={`h-8 px-2.5 rounded-lg border border-dashed text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition ${
                selectedWeek === nextSequentialWeek && !currentPlanId
                  ? "bg-amber-50 border-amber-500 text-amber-800 font-bold"
                  : "bg-slate-50 border-slate-300 text-amber-700 hover:bg-amber-50/50 hover:border-amber-400 font-semibold"
              }`}
            >
              <span className="font-mono tabular-nums">W{nextSequentialWeek}</span>
              <span className="text-[11px] font-medium text-amber-700/80">New</span>
            </button>
          )}
        </div>
      </div>

      {/* ─── Archive (compact toolbar, zero filler) ─── */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-slate-500" />
            <span>Archive</span>
          </h3>

          <div className="flex items-center gap-2">
            <label htmlFor="archive-scope-filter" className="sr-only">Archive scope</label>
            <select
              id="archive-scope-filter"
              value={archiveFilterScope}
              onChange={e => setArchiveFilterScope(e.target.value as "current" | "all")}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 pr-7 text-xs font-semibold text-slate-700 cursor-pointer focus:outline-none focus:ring-1 focus:ring-amber-500"
            >
              <option value="current">Current ({matchingPlans.length})</option>
              <option value="all">All ({plans.length})</option>
            </select>

            <div className="relative flex-1 sm:w-56">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                aria-label="Search archive"
                value={archiveSearch}
                onChange={e => setArchiveSearch(e.target.value)}
                placeholder="Search…"
                className="w-full h-8 pl-8 pr-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
              />
            </div>
          </div>
        </div>

        <div className="mt-3">
          <MentorPlanAccordion
            plans={filteredArchivePlans}
            mode="department"
            onViewPlan={(p) => setViewPopupPlan(p)}
          />
        </div>
      </div>

      {/* Week Plan Popup (opens for any week pill or after Excel upload; Submit sits inside) */}
      {showNewWeekModal && (
        <Dialog
          open={showNewWeekModal}
          onOpenChange={(next) => {
            if (!next && !saving) setShowNewWeekModal(false);
          }}
          ariaLabel={`Week ${selectedWeek} — ${selectedSubject}`}
          overlayClassName="bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4"
          panelClassName="max-w-5xl max-h-[90dvh] bg-white rounded-2xl border border-slate-200 shadow-card p-0 space-y-0 flex flex-col overflow-hidden"
        >
          {/* Popup Header */}
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0 bg-white">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold tracking-tight text-slate-900 font-mono tabular-nums">
                  W{selectedWeek} · {teachingPeriodsCount} {teachingPeriodsCount === 1 ? "period" : "periods"}
                </h2>
                <span className="text-slate-300">·</span>
                <span className="text-sm font-semibold text-slate-800 truncate">{selectedSubject}</span>
                <SubjectKindBadgePill kind={selectedSubjectKind} className="text-[11px] font-bold" />
                {isVerified ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                    <span>Verified{verifiedBy ? ` · ${verifiedBy}` : ""}</span>
                  </span>
                ) : (
                  <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    currentStatus === "Needs Revision"
                      ? "bg-rose-50 text-rose-700 border-rose-200"
                      : currentStatus === "Submitted"
                        ? "bg-amber-50 text-amber-800 border-amber-200"
                        : "bg-slate-50 text-slate-600 border-slate-200"
                  }`}>
                    {currentStatus}
                  </span>
                )}
                {isEditable && blankTopicPeriodsCount > 0 && (
                  <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full tabular-nums">
                    {blankTopicPeriodsCount} blank
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-slate-700">{selectedClass}</span>
                {(startDate || endDate) && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono tabular-nums">
                      {startDate && endDate ? `${formatShortDate(startDate)} – ${formatShortDate(endDate)}` : startDate || endDate}
                    </span>
                  </>
                )}
                <span className="text-slate-300">·</span>
                <span>{workingDaysCount}d</span>
                {currentPlanId && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono">{mentorPlanRefs.get(currentPlanId) || currentPlanId}</span>
                  </>
                )}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isEditable && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="h-8 px-2.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5 text-slate-500" />
                      <span className="hidden sm:inline">Import</span>
                      <ChevronDown className="h-3 w-3 text-slate-400" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[160px]">
                    <DropdownMenuItem onClick={handleDownloadTemplate} className="gap-2 text-xs font-medium cursor-pointer">
                      <Download className="h-3.5 w-3.5 text-slate-500" />
                      <span>Template (.xlsx)</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => fileInputRef.current?.click()} className="gap-2 text-xs font-medium cursor-pointer">
                      <Upload className="h-3.5 w-3.5 text-slate-500" />
                      <span>Upload Excel</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {dailyTasks.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleExportCurrentPlan()}
                  className="h-8 px-2.5 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-slate-500" />
                  <span className="hidden sm:inline">Export</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowNewWeekModal(false)}
                disabled={saving}
                aria-label="Close"
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {currentStatus === "Needs Revision" ? (
            <div className="px-4 sm:px-5 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs text-amber-900 shrink-0" role="status">
              <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
              <span>
                <strong className="font-semibold">Revision:</strong> {revisionRemark || "See History for SME remark."}
              </span>
            </div>
          ) : isEditable && blankTopicPeriodsCount > 0 ? (
            <div className="px-4 sm:px-5 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs text-amber-900 shrink-0">
              <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
              <span>
                <strong className="font-semibold tabular-nums">{blankTopicPeriodsCount}</strong>{" "}
                {blankTopicPeriodsCount === 1 ? "period has" : "periods have"} no topic — SME will see &ldquo;No topic specified&rdquo;.
              </span>
            </div>
          ) : null}

          {/* Popup Scrollable Content: exact timetable periods + collapsible previous weeks */}
          <div className="flex-1 min-h-0 overflow-y-auto bg-white">
            {renderPeriodTable()}

            {matchingPlans.filter(p => p.week_number !== selectedWeek).length > 0 && (
              <details className="border-t border-slate-200 bg-slate-50/50">
                <summary className="px-4 sm:px-5 py-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer select-none">
                  Previous Weeks ({matchingPlans.filter(p => p.week_number !== selectedWeek).length})
                </summary>
                <div className="px-4 sm:px-5 pb-3 divide-y divide-slate-200/70">
                  {[...matchingPlans]
                    .filter(p => p.week_number !== selectedWeek)
                    .sort((a, b) => b.week_number - a.week_number)
                    .map(p => {
                      const pTasks = parseSessionPlan(p.session_plan).filter(t => !isHolidayTask(t));
                      const pFilled = pTasks.filter(t => Boolean(t.topic && t.topic.trim())).length;
                      const dot =
                        p.status === "Verified"
                          ? "bg-emerald-500"
                          : p.status === "Needs Revision"
                            ? "bg-rose-500"
                            : p.status === "Submitted"
                              ? "bg-amber-500"
                              : "bg-slate-300";
                      return (
                        <div key={p.id || p.week_number} className="py-2 flex items-center gap-3 text-xs">
                          <span className="font-mono tabular-nums font-bold text-slate-800 w-9 shrink-0">W{p.week_number}</span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-500 w-28 shrink-0 hidden sm:inline">
                            {p.start_date && p.end_date ? `${formatShortDate(p.start_date)}–${formatShortDate(p.end_date)}` : "—"}
                          </span>
                          <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-700 w-12 shrink-0">
                            {pFilled}/{pTasks.length}
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 shrink-0">
                            <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
                            <span>{p.status}</span>
                          </span>
                          <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden md:inline">
                            {p.sme_remarks || p.cam_feedback || (p.verified_by ? `by ${p.verified_by}` : "—")}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </details>
            )}
          </div>

          {/* Popup Footer: Save Draft + Submit directly inside the popup */}
          <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-mono tabular-nums text-slate-500 font-medium">
              {filledPeriodsCount}/{teachingPeriodsCount} topics
            </span>
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              {isVerified ? (
                <button
                  type="button"
                  onClick={() => setShowNewWeekModal(false)}
                  className="h-9 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                >
                  Close
                </button>
              ) : currentStatus === "Submitted" ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleUnlock}
                    className="h-9 px-3.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-xs font-semibold text-amber-800 transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewWeekModal(false)}
                    className="h-9 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setShowNewWeekModal(false)}
                    className="h-9 px-3.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      const ok = await handleSavePlan("Draft");
                      if (ok) setShowNewWeekModal(false);
                    }}
                    className="h-9 px-3.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Save Draft</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      const ok = await handleSavePlan("Submitted", { skipBlankConfirm: true });
                      if (ok) setShowNewWeekModal(false);
                    }}
                    className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 flex-1 sm:flex-initial"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Submitting…</span>
                      </>
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" />
                        <span>{submitLabel}</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </Dialog>
      )}

      {/* Submit to SME Review Popup (current week + previous weeks) */}
      <SubmitPlanModal
        open={showSubmitModal}
        onClose={() => setShowSubmitModal(false)}
        onConfirm={handleConfirmSubmit}
        submitting={saving}
        weekNumber={selectedWeek}
        classGroup={selectedClass}
        subject={selectedSubject}
        startDate={startDate}
        endDate={endDate}
        currentStatus={currentStatus}
        tasks={dailyTasks}
        previousPlans={matchingPlans}
        parseTasks={parseSessionPlan}
      />

      {/* ─── Plan View Popup (quick-view without loading into editor) ─── */}
      <PlanViewPopup
        open={!!viewPopupPlan}
        onClose={() => setViewPopupPlan(null)}
        plan={viewPopupPlan}
        planRef={viewPopupPlan ? mentorPlanRefs.get(viewPopupPlan.id) || viewPopupPlan.id : undefined}
        onEdit={(p) => {
          setViewPopupPlan(null);
          handleOpenFromArchive(p);
        }}
        onExport={async (p) => {
          try {
            const XLSX = await import("xlsx");
            const pTasks = parseSessionPlan(p.session_plan);
            const rows = pTasks.map((t: DailySessionTask, i: number) => ({
              "#": `P${i + 1}`,
              "Week": `Week ${p.week_number}`,
              "Date": t.date || "",
              "Day Order": t.dayOrder || "",
              "Period Slot": t.periodSlot || "",
              "Topic Planned": t.topic || "",
              "Description": t.objectives || "",
              "Teaching Mode": t.teachingMode || "",
              "Material Link": t.materialUrl || "",
              "SME Status": p.status,
            }));
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.json_to_sheet(rows);
            XLSX.utils.book_append_sheet(wb, ws, "Weekly Plan");
            const safeSubject = p.subject.replace(/[^a-zA-Z0-9]/g, "_");
            XLSX.writeFile(wb, `Plan_Week${p.week_number}_${safeSubject}.xlsx`);
            toast("Plan exported.", "success");
          } catch (e: any) {
            toast("Export failed: " + e.message, "error");
          }
        }}
      />
    </div>
  );
};

/* =========================================================================
   WEEKLY WRAP STRIP + DAY-WISE SCHEDULE TABLE
   Shared by the plan inspection modal so a reviewer can read a week the way it
   was taught: day by day, with a roll-up for the day and for the week.
   ========================================================================= */

/** Shared empty set so a freshly opened plan keeps a stable reference and every day starts expanded. */
const EMPTY_DAY_KEYS: Set<string> = new Set();

/** Single status treatment (dot + label) shared by the queue row, inspection header and decision panel. */
const PlanStatusLabel: React.FC<{ status: string }> = ({ status }) => {
  const tone =
    status === "Verified"
      ? { dot: "bg-emerald-500", text: "text-emerald-700" }
      : status === "Needs Revision"
      ? { dot: "bg-rose-500", text: "text-rose-700" }
      : status === "Submitted"
      ? { dot: "bg-amber-500", text: "text-amber-700" }
      : { dot: "bg-slate-300", text: "text-slate-500" };
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full shrink-0 ${tone.dot}`} />
      <span className={`text-[11px] font-bold ${tone.text}`}>{status}</span>
    </span>
  );
};

interface PlanWrapStripProps {
  wrap: WeekWrap;
  /** Weeks that have not happened yet show schedule, not delivery, evidence. */
  isFutureWeek?: boolean;
}

/** One hairline-divided strip instead of five separate metric cards. */
const PlanWrapStrip: React.FC<PlanWrapStripProps> = ({ wrap, isFutureWeek: futureWeek }) => {
  const cells: { label: string; value: string; sub?: string }[] = [
    { label: "Planned", value: String(wrap.planned), sub: "periods with a topic" },
    futureWeek
      ? { label: "Conducted", value: "—", sub: "week not started yet" }
      : { label: "Conducted", value: String(wrap.conducted), sub: "in tracker" },
    futureWeek
      ? { label: "Schedule", value: wrap.firstDate ? formatShortDate(wrap.firstDate) : "Upcoming", sub: "starts" }
      : { label: "Pending", value: String(wrap.pending), sub: "backlog / upcoming" },
    {
      label: "Days",
      value: String(wrap.days),
      sub: [
        wrap.holidays > 0 ? `${wrap.holidays} ${wrap.holidays === 1 ? "holiday" : "holidays"}` : "teaching days",
        wrap.unassigned > 0 ? `${wrap.unassigned} unscheduled` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
      {cells.map(cell => (
        <div key={cell.label} className="bg-white px-3 py-2.5">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">{cell.label}</span>
          <span className="block text-base font-black tabular-nums text-slate-900 leading-snug">{cell.value}</span>
          <span className="block text-[11px] font-medium text-slate-500">{cell.sub}</span>
        </div>
      ))}
      <div className="bg-white px-3 py-2.5">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">Completion</span>
        {futureWeek ? (
          <>
            <span className="block text-base font-black tabular-nums text-slate-500 leading-snug">—</span>
            <span className="block text-[11px] font-medium text-slate-500">not started</span>
          </>
        ) : (
          <>
            <span className="block text-base font-black tabular-nums text-slate-900 leading-snug">{wrap.completionPct}%</span>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(0, wrap.completionPct))}%` }}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};

interface DayWiseScheduleTableProps {
  groups: DayGroup[];
  /** Keys of the days the reviewer collapsed; every day starts open. */
  collapsed: Set<string>;
  onToggleDay: (key: string) => void;
}

const DayWiseScheduleTable: React.FC<DayWiseScheduleTableProps> = ({
  groups,
  collapsed,
  onToggleDay
}) => (
  <Table className="w-full text-xs min-w-[720px]">
    <TableHeader>
      <TableRow className="bg-white text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
        <TableHead className="py-2 px-3 w-10 text-center">#</TableHead>
        <TableHead className="py-2 px-3 w-36">Period</TableHead>
        <TableHead className="py-2 px-3 w-24">Mode</TableHead>
        <TableHead className="py-2 px-3">Topic planned</TableHead>
        <TableHead className="py-2 px-3 w-40">Tracker</TableHead>
      </TableRow>
    </TableHeader>

    <TableBody className="divide-y-0">
      {groups.map((group, groupIdx) => {
        const isOpen = !collapsed.has(group.key);
        const weekday = group.day || isoDateWeekday(group.date);
        const shortDate = formatShortDate(group.date);
        const positionalLabel = `Day ${groupIdx + 1}`;
        // CAM-set order only matters when it differs from the sequential position.
        const camOrder =
          group.dayOrder && group.dayOrder !== "None" && group.dayOrder !== positionalLabel
            ? group.dayOrder
            : "";
        const dayMeta = [weekday, shortDate].filter(Boolean).join(" · ");

        return (
          <React.Fragment key={group.key}>
            {/* ── Day group header (click to collapse) ── */}
            <TableRow className="bg-slate-50 hover:bg-slate-100/70 border-y border-slate-200">
              <TableCell colSpan={5} className="p-0">
                <button
                  type="button"
                  onClick={() => onToggleDay(group.key)}
                  aria-expanded={isOpen}
                  aria-label={`${isOpen ? "Collapse" : "Expand"} ${positionalLabel}${weekday ? ` (${weekday})` : ""}`}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-inset"
                >
                  <span className="flex items-center gap-2 flex-wrap min-w-0">
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                    )}
                    <span className="text-[12px] font-black text-slate-900 whitespace-nowrap">
                      {positionalLabel}
                    </span>
                    {dayMeta ? (
                      <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">{dayMeta}</span>
                    ) : (
                      <span className="text-[11px] font-medium italic text-slate-500 whitespace-nowrap">Unscheduled</span>
                    )}
                    {camOrder && (
                      <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                        CAM order: {camOrder}
                      </span>
                    )}
                  </span>

                  <span className="flex items-center gap-2.5 shrink-0">
                    {group.isHoliday ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 whitespace-nowrap">
                        <AlertCircle className="h-3 w-3" />
                        <span>Holiday</span>
                      </span>
                    ) : group.planned > 0 ? (
                      group.date && group.date > localTodayStr() ? (
                        <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                          <span className="font-black text-slate-700">{group.planned}</span> planned · upcoming
                        </span>
                      ) : (
                      <>
                        <span className="text-[11px] font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                          <span className="font-black text-slate-900">{group.conducted}</span> of {group.planned} conducted
                          {group.pending > 0 && <span className="text-amber-700 font-bold"> · {group.pending} pending</span>}
                        </span>
                        <span className="hidden sm:block w-16 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                          <span
                            className="block h-full rounded-full bg-emerald-500 transition-all duration-500"
                            style={{ width: `${Math.min(100, group.pct)}%` }}
                          />
                        </span>
                        <span className="text-[11px] font-bold text-slate-500 tabular-nums w-8 text-right">
                          {group.pct}%
                        </span>
                      </>
                      )
                    ) : (
                      <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">No periods</span>
                    )}
                  </span>
                </button>
              </TableCell>
            </TableRow>

            {/* ── Periods of this day ── */}
            {isOpen &&
              group.tasks.map((task, taskIdx) => {
                const conducted = task.conductedStatus === "Completed" || task.status === "Completed";
                const holidayRow = task.periodSlot === "Holiday" || String(task.dayOrder || "").toLowerCase().includes("holiday");
                const planned = Boolean(String(task.topic || "").trim());

                return (
                  <TableRow key={`${group.key}-${taskIdx}`} className={conducted && planned ? "bg-emerald-50/20" : ""}>
                    <TableCell className="py-2 px-3 text-center">
                      <span className="text-[11px] font-bold tabular-nums text-slate-500">{taskIdx + 1}</span>
                    </TableCell>
                    <TableCell className="py-2 px-3">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 text-[11px] whitespace-nowrap">
                        <Clock className="h-3 w-3 text-slate-500 shrink-0" />
                        <span>{task.periodSlot || `Period ${taskIdx + 1}`}</span>
                      </span>
                    </TableCell>
                    <TableCell className="py-2 px-3">
                      {holidayRow ? (
                        <span className="text-slate-500 italic text-[11px]">—</span>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                          {task.teachingMode || "—"}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="py-2 px-3">
                      <div className={`font-semibold ${planned ? "text-slate-800" : "text-slate-500 italic"}`}>
                        {planned ? task.topic : "No topic specified"}
                      </div>
                      {task.objectives && (
                        <div className="text-[11px] text-slate-500 mt-0.5">{task.objectives}</div>
                      )}
                      {task.materialUrl && (
                        <a
                          href={task.materialUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="inline-flex items-center gap-1 mt-0.5 text-[11px] font-bold text-amber-700 hover:underline"
                        >
                          <ExternalLink className="h-2.5 w-2.5" />
                          <span>Material</span>
                        </a>
                      )}
                    </TableCell>
                    <TableCell className="py-2 px-3">
                      {(() => {
                        const ds = task.deliveryStatus;
                        if (holidayRow) {
                          return <span className="text-rose-600 italic text-[11px]">Holiday</span>;
                        }
                        if (!planned) {
                          return <span className="text-slate-500 italic text-[11px]">—</span>;
                        }
                        if (ds === "not_conducted") {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-700 whitespace-nowrap">
                              <AlertCircle className="h-3 w-3" />
                              <span>Not Conducted</span>
                            </span>
                          );
                        }
                        if (ds === "with_changes") {
                          return (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800 whitespace-nowrap">
                                <CheckCircle className="h-3 w-3" />
                                <span>With Changes</span>
                              </span>
                              {task.actualTopic && task.actualTopic.toLowerCase().trim() !== String(task.topic || "").toLowerCase().trim() && (
                                <div className="text-[11px] text-amber-900 font-medium mt-0.5">
                                  Actual: {task.actualTopic}
                                </div>
                              )}
                            </div>
                          );
                        }
                        if (ds === "as_planned" || conducted) {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-700 whitespace-nowrap">
                              <CheckCircle className="h-3 w-3" />
                              <span>As Planned</span>
                            </span>
                          );
                        }
                        if (group.date && group.date > localTodayStr()) {
                          return (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 whitespace-nowrap">
                              <Clock className="h-3 w-3" />
                              <span>Scheduled</span>
                            </span>
                          );
                        }
                        return (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 whitespace-nowrap">
                            <Clock className="h-3 w-3" />
                            <span>Pending</span>
                          </span>
                        );
                      })()}
                      {/* The tracker row this verdict came from, so the evidence is visible. */}
                      {(() => {
                        const evidence = task.matchedTracker as any;
                        if (!evidence || !planned) return null;
                        const bits = [evidence.date, evidence.period_slot, evidence.class_group]
                          .map((v: any) => String(v || "").trim())
                          .filter(Boolean);
                        if (bits.length === 0) return null;
                        return (
                          <div className="text-[11px] font-medium text-slate-500 mt-0.5 whitespace-nowrap">
                            {bits.join(" · ")}
                          </div>
                        );
                      })()}
                    </TableCell>
                  </TableRow>
                );
              })}

          </React.Fragment>
        );
      })}
    </TableBody>
  </Table>
);

/* =========================================================================
   2. MANAGER & SME WEEKLY PLAN VIEWER (For CAM, SME, and KAM to view & verify)
   ========================================================================= */
export interface PlanReviewEntry {
  id: string;
  status: string;
  remarks: string;
  actor_name: string | null;
  actor_role: string | null;
  created_at: string | null;
  legacy: boolean;
}

export type PlanQueueTab = PlanQueueBucket | "all";

const QUEUE_TABS: { key: PlanQueueTab; label: string }[] = [
  { key: "pending", label: "Pending review" },
  { key: "revision", label: "Needs revision" },
  { key: "verified", label: "Verified" },
  { key: "draft", label: "Drafts" },
  { key: "all", label: "All plans" }
];

/** Neutral bucket wording for CM/KAM (C-F18): states are described, not SME "review" work. */
const NEUTRAL_QUEUE_LABELS: Record<PlanQueueTab, string> = {
  pending: "Awaiting SME review",
  revision: "Awaiting mentor update",
  verified: "Verified",
  draft: "Drafts",
  all: "All plans"
};

const PlanQueueTabs: React.FC<{
  active: PlanQueueTab;
  counts: QueueCounts;
  onChange: (tab: PlanQueueTab) => void;
  neutral?: boolean;
}> = ({ active, counts, onChange, neutral = false }) => (
  <div role="group" aria-label={neutral ? "Weekly plans filter" : "Review queue filter"} className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl overflow-x-auto">
    {QUEUE_TABS.map(tab => {
      const count = tab.key === "all" ? counts.total : counts[tab.key];
      const isActive = active === tab.key;
      const label = neutral ? NEUTRAL_QUEUE_LABELS[tab.key] : tab.label;
      return (
        <button
          key={tab.key}
          type="button"
          aria-pressed={isActive}
          aria-current={isActive ? "true" : undefined}
          onClick={() => onChange(tab.key)}
          className={`px-3 py-2 min-h-[40px] rounded-lg text-[11px] font-bold whitespace-nowrap transition cursor-pointer inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
            isActive ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <span>{label}</span>
          <span
            aria-label={`${count} plans`}
            className={`px-1.5 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
              tab.key === "revision" && count > 0
                ? "bg-rose-100 text-rose-700"
                : tab.key === "pending" && count > 0
                ? "bg-amber-100 text-amber-800"
                : isActive
                ? "bg-slate-100 text-slate-700"
                : "bg-white/70 text-slate-600"
            }`}
          >
            {count}
          </span>
        </button>
      );
    })}
  </div>
);

const PlanReviewHistory: React.FC<{ entries: PlanReviewEntry[] }> = ({ entries }) => {
  if (!entries || entries.length === 0) {
    return (
      <p className="text-[11px] text-slate-500 font-medium italic">
        No review decisions yet.
      </p>
    );
  }

  return (
    <ol className="space-y-2.5">
      {entries.map(entry => {
        const verified = entry.status.toLowerCase() === "verified";
        return (
          <li key={entry.id} className="flex gap-2.5">
            <span
              className={`mt-2 h-1.5 w-1.5 rounded-full shrink-0 ${verified ? "bg-emerald-500" : "bg-rose-500"}`}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`text-[11px] font-black uppercase tracking-wide ${
                    verified ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {verified ? "Verified" : entry.status}
                </span>
                <span className="text-[11px] font-bold text-slate-600">
                  by {entry.actor_name || "Reviewer"}
                  {entry.actor_role ? ` (${entry.actor_role})` : ""}
                </span>
                {entry.created_at && (
                  <span className="text-[11px] font-medium text-slate-500">
                    {String(entry.created_at).slice(0, 10)}
                  </span>
                )}
                {entry.legacy && (
                  <span className="px-1 py-0.5 rounded text-[11px] font-bold bg-slate-100 text-slate-500">
                    earlier decision
                  </span>
                )}
              </div>
              {entry.remarks && (
                <p className="text-[11px] text-slate-600 mt-0.5 break-words">{entry.remarks}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
};

export interface WeeklyPlanViewerProps {
  collegeId?: string;
  collegeName?: string;
  role: "cm" | "sme" | "kam" | "admin";
  reviewerName: string;
  allowedCollegeIds?: string[];
  allColleges?: { id: string; name: string }[];
  smeScope?: ResolvedSmeScope;
}

export const WeeklyPlanViewer: React.FC<WeeklyPlanViewerProps> = ({
  collegeId,
  collegeName,
  role,
  reviewerName,
  allowedCollegeIds,
  allColleges = [],
  smeScope
}) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { slots, subjectsList, coursesList } = useApp();

  const resolvePlanSubjectKind = (subject: string, classGroup?: string | null) => {
    const cohort = parseCohort(classGroup || "");
    const slot = findSlotForCohortSubject(slots, subject, classGroup, coursesList, subjectsList);
    const slotLike = slot || {
      department: cohort.courseName,
      semester: cohort.semester ? `Semester ${cohort.semester}` : "",
    };
    return resolveSubjectKindBadge(subject, slotLike, subjectsList);
  };

  // Filters
  const [selectedCollege, setSelectedCollege] = useState<string>(collegeId || "all");
  const [selectedWeek, setSelectedWeek] = useState<string>("all");

  // Keep the campus scope in sync when the parent's collegeId prop changes
  // (previously the viewer kept showing the previous campus's queue).
  useEffect(() => {
    setSelectedCollege(collegeId || "all");
    setSelectedWeek("all");
  }, [collegeId]);
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Review queue: the status filter is the tab itself, so there is one source of truth.
  // Default to "all" so the CM/SME never sees an empty queue on first load.
  const [activeTab, setActiveTab] = useState<PlanQueueTab>("all");

  // SME Review / Verification State
  const [selectedPlanForReview, setSelectedPlanForReview] = useState<WeeklyPlanRecord | null>(null);
  const [feedbackInput, setFeedbackInput] = useState<string>("");
  const [submittingReview, setSubmittingReview] = useState<boolean>(false);
  const [reviewError, setReviewError] = useState<string>("");
  /** Per-plan remarks drafts, so Esc/backdrop/Cancel never silently discards typed remarks. */
  const remarksDraftsRef = useRef<Record<string, string>>({});
  const reviewRemarksRef = useRef<HTMLTextAreaElement | null>(null);
  /** Skill verdict the reviewer picked for the open skill plan (required before Verify). */
  const [skillDecision, setSkillDecision] = useState<"cleared" | "not_cleared" | null>(null);
  // CM "Request changes" only (C-F19) — mirrors the SME panel, writes cam_feedback.
  const [cmRequestPlan, setCmRequestPlan] = useState<WeeklyPlanRecord | null>(null);
  const [cmFeedbackInput, setCmFeedbackInput] = useState<string>("");
  const [submittingCmRequest, setSubmittingCmRequest] = useState<boolean>(false);
  const [cmRequestError, setCmRequestError] = useState<string>("");
  /** CM remarks drafts kept apart from the SME drafts above, so one reviewer's note never loads as the other's. */
  const cmRemarksDraftsRef = useRef<Record<string, string>>({});
  const cmRemarksRef = useRef<HTMLTextAreaElement | null>(null);
  /** Plan row emphasised by j/k keyboard navigation in the review queue. */
  const [highlightedPlanId, setHighlightedPlanId] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState<string | null>(null);

  // Detail Drawer
  const [inspectingPlan, setInspectingPlan] = useState<WeeklyPlanRecord | null>(null);

  // Day-wise schedule: days the reviewer collapsed (empty = every day starts open).
  // Scoped by plan id so opening another plan starts fully expanded without an effect.
  const [collapsedDays, setCollapsedDays] = useState<{ planId: string | null; keys: Set<string> }>({
    planId: null,
    keys: new Set()
  });
  const activePlanId = inspectingPlan?.id ?? null;
  const collapsedDayKeys = collapsedDays.planId === activePlanId ? collapsedDays.keys : EMPTY_DAY_KEYS;

  const toggleDayGroup = useCallback(
    (key: string) => {
      setCollapsedDays(prev => {
        const base = prev.planId === activePlanId ? prev.keys : EMPTY_DAY_KEYS;
        const next = new Set(base);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return { planId: activePlanId, keys: next };
      });
    },
    [activePlanId]
  );

  const plansQuery = useQuery({
    queryKey: qk.weeklyPlan(selectedCollege || "all", "all"),
    queryFn: async () => {
      const q =
        selectedCollege && selectedCollege !== "all"
          ? `?collegeId=${encodeURIComponent(selectedCollege)}&includeAudit=true`
          : `?includeAudit=true`;
      const data = await apiFetch(`/api/weekly-plan${q}`);
      return data?.success && Array.isArray(data.plans)
        ? (data.plans as WeeklyPlanRecord[])
        : [];
    },
  });

  // Memoised so downstream useMemo deps stay stable when the query cache is empty.
  const plans = useMemo(() => plansQuery.data || [], [plansQuery.data]);
  const loading = plansQuery.isFetching;

  useEffect(() => {
    const handleSync = () => {
      queryClient.invalidateQueries({ queryKey: ["weekly-plan"] });
    };
    window.addEventListener("fp_weekly_plan_updated", handleSync);
    return () => {
      window.removeEventListener("fp_weekly_plan_updated", handleSync);
    };
  }, [queryClient]);

  /** Stable human tokens per plan (WP-<week>-<SUBJ4>-<ID4>), collision-free. */
  const planRefs = useMemo(() => buildPlanRefMap(plans), [plans]);

  /**
   * One parse of session_plan per plan, reused by the queue cells, the KPI cards and
   * both dialogs. Previously the table, the KPI cards and the modal each counted
   * differently, so the same plan could show three different "conducted" numbers.
   */
  const planSchedule = useMemo(() => {
    const map = new Map<string, { groups: DayGroup[]; wrap: WeekWrap; topicsText: string }>();
    plans.forEach(plan => {
      const groups = groupSessionTasksByDay(parseSessionPlan(plan.session_plan));
      const wrap = computeWeekWrap(groups);
      const topicsText = groups
        .flatMap(group => group.tasks.map(task => String(task.topic || "")))
        .join(" ")
        .toLowerCase();
      map.set(plan.id, { groups, wrap, topicsText });
    });
    return map;
  }, [plans]);

  const emptySchedule = useMemo(
    () => ({ groups: [] as DayGroup[], wrap: computeWeekWrap([]), topicsText: "" }),
    []
  );

  // Scope filters (everything except status and search). Tab counts are computed
  // from this set, so searching one mentor never shrinks the queue totals.
  const baseScopePlans = useMemo(() => {
    return plans.filter(p => {
      if (role === "sme" && smeScope?.hasScope && !isWeeklyPlanInSmeScope(p, smeScope)) {
        return false;
      }
      const planCollegeId = String(p.college_id || "").toLowerCase();
      if (allowedCollegeIds && allowedCollegeIds.length > 0 && !allowedCollegeIds.some(id => String(id).toLowerCase() === planCollegeId)) {
        return false;
      }
      if (selectedCollege !== "all" && planCollegeId !== String(selectedCollege).toLowerCase()) {
        return false;
      }
      if (selectedWeek !== "all" && String(p.week_number) !== selectedWeek) {
        return false;
      }
      return true;
    });
  }, [plans, role, smeScope, allowedCollegeIds, selectedCollege, selectedWeek]);

  // Search narrows the visible rows only (labelled separately as “N matching”).
  const scopePlans = useMemo(() => {
    if (!searchQuery.trim()) return baseScopePlans;
    const q = searchQuery.toLowerCase().trim();
    return baseScopePlans.filter(p => {
      const ref = (planRefs.get(p.id) || "").toLowerCase();
      const rawId = String(p.id || "").toLowerCase();
      const matchMentor = (p.mentor_name || "").toLowerCase().includes(q);
      const matchSubj = (p.subject || "").toLowerCase().includes(q);
      const matchClass = (p.class_group || "").toLowerCase().includes(q);
      const matchDept = (p.department || "").toLowerCase().includes(q);
      const matchRemarks = `${p.sme_remarks || ""} ${p.cam_feedback || ""}`.toLowerCase().includes(q);
      const matchTopics = (planSchedule.get(p.id)?.topicsText || "").includes(q);
      return matchMentor || matchSubj || matchClass || matchDept || matchRemarks ||
        matchTopics || ref.includes(q) || rawId.includes(q);
    });
  }, [baseScopePlans, searchQuery, planRefs, planSchedule]);

  const queueCounts = useMemo(() => countQueueBuckets(baseScopePlans), [baseScopePlans]);

  // Week filter options: data-driven (only weeks that have plans), with date ranges and counts.
  const availableWeeks = useMemo(() => getAvailableWeeks(plans), [plans]);
  const weekDateRanges = useMemo(() => getWeekDateRangeFromPlans(plans), [plans]);
  const weekCounts = useMemo(() => getWeekCounts(plans), [plans]);

  // Auto-select the current week (the week whose date range covers today) on first load.
  const currentWeek = useMemo(() => getCurrentWeekFromPlans(plans), [plans]);
  const hasAutoSelected = useRef(false);
  useEffect(() => {
    if (!hasAutoSelected.current && currentWeek !== null) {
      setSelectedWeek(String(currentWeek));
      hasAutoSelected.current = true;
    }
  }, [currentWeek]);

  // Reset auto-select flag when campus changes (so the new campus gets its own auto-select).
  useEffect(() => {
    hasAutoSelected.current = false;
  }, [collegeId]);

  // Queue ordering: revisions first, then pending FIFO, then verified newest-first.
  const filteredPlans = useMemo(
    () =>
      sortPlansForQueue(scopePlans).filter(
        p => activeTab === "all" || planQueueBucket(p.status) === activeTab
      ),
    [scopePlans, activeTab]
  );

  // One-line scope summary under the header (same maths as the per-plan wrap);
  // the queue tabs already carry the per-status counts.
  const totalCount = baseScopePlans.length;

  // Conducted evidence only counts weeks that have happened — future plans are
  // judged on plan quality, not on delivery that cannot have occurred yet.
  let plannedTopicsSum = 0;
  let conductedTopicsSum = 0;
  baseScopePlans.forEach(p => {
    if (isFutureWeek(p.end_date)) return;
    const wrap = planSchedule.get(p.id)?.wrap;
    if (!wrap) return;
    plannedTopicsSum += wrap.planned;
    conductedTopicsSum += wrap.conducted;
  });

  const pendingTopicsSum = Math.max(0, plannedTopicsSum - conductedTopicsSum);
  const completionPercentage = plannedTopicsSum > 0
    ? Math.round((conductedTopicsSum / plannedTopicsSum) * 100)
    : 0;

  // Day-wise grouping + weekly wrap for the plan currently open in either dialog
  const inspectionSchedule = (inspectingPlan && planSchedule.get(inspectingPlan.id)) || emptySchedule;
  const inspectionGroups = inspectionSchedule.groups;
  const inspectionWrap = inspectionSchedule.wrap;

  const reviewSchedule = (selectedPlanForReview && planSchedule.get(selectedPlanForReview.id)) || emptySchedule;
  const reviewGroups = reviewSchedule.groups;
  const reviewWrap = reviewSchedule.wrap;

  // "Now" for queue aging tracks the last successful fetch, so ages refresh with data.

  const copyPlanRef = useCallback(async (ref: string) => {
    if (!ref) return;
    try {
      await navigator.clipboard.writeText(ref);
      setCopiedRef(ref);
      window.setTimeout(() => setCopiedRef(current => (current === ref ? null : current)), 1600);
    } catch {
      toast("Could not copy the plan reference.", "warning");
    }
  }, [toast]);

  /**
   * Open the decision panel for a plan. The schedule is rendered next to the form, so
   * the reviewer never has to decide from a summary that hides what they are approving.
   */
  const openReviewPanel = useCallback((plan: WeeklyPlanRecord) => {
    setInspectingPlan(null);
    setSelectedPlanForReview(plan);
    // Restore any remarks draft stashed for this plan instead of overwriting typed work.
    setFeedbackInput(remarksDraftsRef.current[plan.id] ?? plan.sme_remarks ?? "");
    setReviewError("");
    setSkillDecision(
      plan.skill_verdict?.verdict === "cleared" || plan.skill_verdict?.verdict === "not_cleared"
        ? plan.skill_verdict.verdict
        : plan.skill_verdict?.verdict === "needs_revision"
        ? "not_cleared"
        : null
    );
  }, []);

  const closeReviewPanel = useCallback(() => {
    // Stash unsaved remarks per plan so Esc/backdrop/Cancel never discards them.
    if (selectedPlanForReview && feedbackInput !== (selectedPlanForReview.sme_remarks || "")) {
      remarksDraftsRef.current[selectedPlanForReview.id] = feedbackInput;
    }
    setSelectedPlanForReview(null);
    setReviewError("");
    setSubmittingReview(false);
  }, [selectedPlanForReview, feedbackInput]);

  // Land keyboard focus on the remarks box when the decision panel opens.
  useEffect(() => {
    if (!selectedPlanForReview) return;
    const raf = window.requestAnimationFrame(() => reviewRemarksRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [selectedPlanForReview]);

  // Same for the CM request-changes dialog.
  useEffect(() => {
    if (!cmRequestPlan) return;
    const raf = window.requestAnimationFrame(() => cmRemarksRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [cmRequestPlan]);

  /**
   * CM "Request changes" (C-F19). The WeeklyPlanViewer only ever runs for
   * cm/sme/kam/admin, so role === "cm" here is never the mentor-author.
   * API finding (src/app/api/weekly-plan/route.ts PATCH): allowedRoles include
   * "cm" (only mentors are 403'd), status must be "Verified" | "Needs Revision"
   * — there is no remarks-only/status-preserving PATCH — and a CM body with
   * camFeedback writes only the cam_feedback column, leaving sme_remarks intact.
   * So this sends a real Needs Revision decision with CAS, and never a skill
   * verdict (that column belongs to the SME decision). Gated in the detail
   * footer to non-Draft, non-Verified plans so a CM never flips a locked
   * Verified plan back.
   */
  const openCmRequestPanel = useCallback((plan: WeeklyPlanRecord) => {
    setInspectingPlan(null);
    setCmRequestPlan(plan);
    setCmFeedbackInput(cmRemarksDraftsRef.current[plan.id] ?? plan.cam_feedback ?? "");
    setCmRequestError("");
  }, []);

  const closeCmRequestPanel = useCallback(() => {
    if (cmRequestPlan && cmFeedbackInput !== (cmRequestPlan.cam_feedback || "")) {
      cmRemarksDraftsRef.current[cmRequestPlan.id] = cmFeedbackInput;
    }
    setCmRequestPlan(null);
    setCmRequestError("");
    setSubmittingCmRequest(false);
  }, [cmRequestPlan, cmFeedbackInput]);

  const handleCmRequestChanges = async () => {
    if (!cmRequestPlan) return;

    const trimmed = cmFeedbackInput.trim();
    if (!trimmed) {
      setCmRequestError("Explain what update is needed before requesting changes.");
      window.requestAnimationFrame(() => cmRemarksRef.current?.focus());
      return;
    }

    setSubmittingCmRequest(true);
    setCmRequestError("");
    try {
      const data = await apiFetch("/api/weekly-plan", {
        method: "PATCH",
        body: {
          id: cmRequestPlan.id,
          status: "Needs Revision",
          // CM column only: SME remarks must survive a CM request (and vice versa).
          camFeedback: trimmed,
          verifiedBy: reviewerName,
          expectedStatus: cmRequestPlan.status,
          expectedUpdatedAt: cmRequestPlan.updated_at
        }
      });
      if (data.success) {
        const decidedPlan = cmRequestPlan;
        const decidedRef = planRefs.get(decidedPlan.id) || decidedPlan.id;
        toast(
          `Changes requested for Week ${decidedPlan.week_number} (${decidedRef}). The mentor has been asked to update this plan; SME remarks are preserved.`,
          "success"
        );
        delete cmRemarksDraftsRef.current[decidedPlan.id];
        setCmRequestPlan(null);
        setCmRequestError("");
        await queryClient.invalidateQueries({ queryKey: ["weekly-plan"] });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("fp_weekly_plan_updated"));
        }
        setHighlightedPlanId(decidedPlan.id);
      } else {
        setCmRequestError(data.message || "Failed to request changes.");
        toast(data.message || "Failed to request changes", "error");
        if (data.code === "STALE_PLAN") {
          await queryClient.invalidateQueries({ queryKey: ["weekly-plan"] });
        }
      }
    } catch (e: any) {
      setCmRequestError(e?.message || "Network error while requesting changes.");
      toast("Error: " + (e?.message || "network error"), "error");
    } finally {
      setSubmittingCmRequest(false);
    }
  };

  // Keep the j/k highlight visible: scroll the plan card into view.
  useEffect(() => {
    if (!highlightedPlanId || inspectingPlan || selectedPlanForReview) return;
    const idx = filteredPlans.findIndex(p => p.id === highlightedPlanId);
    if (idx < 0) return;
    const raf = window.requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-plan-id="${highlightedPlanId}"]`);
      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [highlightedPlanId, filteredPlans, inspectingPlan, selectedPlanForReview]);

  // Queue keyboard nav: j/k move (with paging), Enter inspects the focused row,
  // a/r open the decision panel for the highlighted plan only (Esc is handled by Dialog).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (inspectingPlan || selectedPlanForReview) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const ids = filteredPlans.map(p => p.id);
      if (ids.length === 0) return;
      const currentIdx = highlightedPlanId ? ids.indexOf(highlightedPlanId) : -1;

      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        const delta = e.key === "j" ? 1 : -1;
        const nextIdx = currentIdx === -1
          ? (delta > 0 ? 0 : ids.length - 1)
          : Math.min(ids.length - 1, Math.max(0, currentIdx + delta));
        setHighlightedPlanId(ids[nextIdx]);
        return;
      }

      if (e.key === "Enter") {
        // Native button/link activation wins; Enter on the row (or body) inspects.
        if (target?.closest?.("button, a")) return;
        const rowId = (target?.closest?.("[data-plan-id]") as HTMLElement | null)?.dataset.planId;
        const plan =
          (rowId ? filteredPlans.find(p => p.id === rowId) : undefined) ||
          (currentIdx >= 0 ? filteredPlans[currentIdx] : undefined);
        if (!plan) {
          toast("Highlight a plan with j/k first, then press Enter to inspect it.", "warning");
          return;
        }
        e.preventDefault();
        setHighlightedPlanId(plan.id);
        setInspectingPlan(plan);
        return;
      }

      if ((e.key === "a" || e.key === "r") && (role === "sme" || role === "admin")) {
        if (currentIdx === -1) {
          toast("Highlight a plan with j/k first, then press a or r.", "warning");
          return;
        }
        const plan = filteredPlans[currentIdx];
        // Drafts are not submitted yet — there is nothing to approve or send back.
        if (!plan || planQueueBucket(plan.status) === "draft") return;
        e.preventDefault();
        openReviewPanel(plan);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filteredPlans, highlightedPlanId, inspectingPlan, selectedPlanForReview, role, openReviewPanel, toast]);

  /**
   * One decision, one request. `expectedStatus` / `expectedUpdatedAt` make the server
   * reject a decision taken against a plan another reviewer already moved.
   */
  const handleReviewAction = async (decision: "verify" | "revision") => {
    if (!selectedPlanForReview) return;

    const status = decision === "verify" ? "Verified" : "Needs Revision";
    const isSkillPlan = (selectedPlanForReview.subject_type || "Academic") === "Skill";
    const trimmed = feedbackInput.trim();

    const focusRemarks = () => window.requestAnimationFrame(() => reviewRemarksRef.current?.focus());

    if (decision === "revision" && !trimmed) {
      setReviewError("Explain what must change before requesting a revision.");
      focusRemarks();
      return;
    }
    if (isSkillPlan && decision === "verify" && !skillDecision) {
      setReviewError("Choose a skill verdict (Cleared / Not Cleared) before verifying this skill plan.");
      return;
    }
    if (isSkillPlan && decision === "verify" && !trimmed) {
      setReviewError("Skill plans need remarks before they can be verified.");
      focusRemarks();
      return;
    }

    // The verdict the reviewer chose is what gets recorded. Deriving it from the
    // PLAN decision instead silently inverted an explicit "Not Cleared" into
    // "Cleared" on verify (and "Cleared" into "not_cleared" on revision).
    const skillVerdict = isSkillPlan
      ? (skillDecision ?? (decision === "verify" ? "cleared" : "not_cleared"))
      : undefined;

    setSubmittingReview(true);
    setReviewError("");
    try {
      const data = await apiFetch("/api/weekly-plan", {
        method: "PATCH",
        body: {
          id: selectedPlanForReview.id,
          status,
          // Only the SME column is written: the CM's feedback must survive an SME decision.
          smeRemarks: trimmed,
          verifiedBy: reviewerName,
          expectedStatus: selectedPlanForReview.status,
          expectedUpdatedAt: selectedPlanForReview.updated_at,
          skillVerdict
        }
      });
      if (data.success) {
        // Next actionable plan in the active bucket (the dialog itself never swaps
        // plans silently — it closes and the next row is highlighted in the queue).
        const decidedPlan = selectedPlanForReview;
        const candidates = filteredPlans.filter(plan => {
          if (plan.id === decidedPlan.id) return false;
          const bucket = planQueueBucket(plan.status);
          return activeTab === "all"
            ? bucket === "pending" || bucket === "revision"
            : bucket === activeTab;
        });
        const nextPlan = candidates[0] || null;
        const nextRef = nextPlan ? planRefs.get(nextPlan.id) || nextPlan.id : "";
        const decidedRef = planRefs.get(decidedPlan.id) || decidedPlan.id;

        toast(
          decision === "verify"
            ? `Week ${decidedPlan.week_number} plan verified (${decidedRef}).${nextPlan ? ` Next: ${nextPlan.mentor_name || "Faculty"} · Week ${nextPlan.week_number} (${nextRef}) highlighted.` : ""}`
            : `Revision requested for Week ${decidedPlan.week_number} (${decidedRef}).${nextPlan ? ` Next: ${nextPlan.mentor_name || "Faculty"} · Week ${nextPlan.week_number} (${nextRef}) highlighted.` : ""}`,
          "success"
        );

        delete remarksDraftsRef.current[decidedPlan.id];
        setSelectedPlanForReview(null);
        setReviewError("");

        await queryClient.invalidateQueries({ queryKey: ["weekly-plan"] });
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("fp_weekly_plan_updated"));
        }

        if (nextPlan) {
          setHighlightedPlanId(nextPlan.id);
        }
      } else {
        setReviewError(data.message || "Failed to update the review.");
        toast(data.message || "Failed to update review", "error");
        if (data.code === "STALE_PLAN") {
          await queryClient.invalidateQueries({ queryKey: ["weekly-plan"] });
        }
      }
    } catch (e: any) {
      setReviewError(e?.message || "Network error while saving the decision.");
      toast("Error: " + (e?.message || "network error"), "error");
    } finally {
      setSubmittingReview(false);
    }
  };

  // Export to Excel — day-ordered rows + a per-plan weekly wrap sheet
  const handleExportExcel = async () => {
    try {
      const XLSX = await import("xlsx");

      const rows: Record<string, any>[] = [];
      const wrapRows: Record<string, any>[] = [];

      filteredPlans.forEach(plan => {
        const schedule = planSchedule.get(plan.id);
        const wrap = schedule?.wrap || computeWeekWrap([]);
        const base = {
          "Plan Ref": planRefs.get(plan.id) || plan.id,
          "Plan ID": plan.id,
          "Campus ID": plan.college_id,
          "Faculty Name": plan.mentor_name || "—",
          "Department": plan.department || "—",
          "Class / Cohort": plan.class_group,
          "Subject": plan.subject,
          "Week": `Week ${plan.week_number}`,
          "Start Date": plan.start_date || "—",
          "End Date": plan.end_date || "—",
          "Unit": plan.unit || "—",
          "SME Status": plan.status,
          "SME Remarks": plan.sme_remarks || "—",
          "CAM Feedback": plan.cam_feedback || "—",
          "Revisions Requested": plan.revision_count ?? 0
        };

        wrapRows.push({
          "Plan Ref": base["Plan Ref"],
          "Faculty Name": base["Faculty Name"],
          "Class / Cohort": base["Class / Cohort"],
          "Subject": base["Subject"],
          "Week": base["Week"],
          "Planned Periods": wrap.planned,
          // Future weeks have no delivery evidence yet — say so instead of 0%.
          "Conducted Periods": isFutureWeek(plan.end_date) ? "—" : wrap.conducted,
          "Pending Periods": isFutureWeek(plan.end_date) ? "—" : wrap.pending,
          "Teaching Days": wrap.days,
          "Completion %": isFutureWeek(plan.end_date) ? "—" : wrap.completionPct,
          "Holidays": wrap.holidays,
          "Unscheduled Periods": wrap.unassigned,
          "SME Status": base["SME Status"]
        });

        if (!schedule || schedule.groups.length === 0) {
          rows.push({
            ...base,
            "Day": "—",
            "Day Order": "—",
            "Date": "—",
            "Period Slot": "—",
            "Daily Topic": plan.topics_planned || "—",
            "Learning Objectives": "—",
            "Teaching Mode": "—",
            "Tracker Conducted Status": "—",
            "Material Link": "—"
          });
          return;
        }

        // Groups are already date-ordered and periods are time-ordered by the helper,
        // so the sheet reads Monday → Saturday instead of JSON insertion order.
        schedule.groups.forEach((group, groupIdx) => {
          group.tasks.forEach(task => {
            rows.push({
              ...base,
              "Day": `Day ${groupIdx + 1}${group.day ? ` (${group.day})` : ""}`,
              "Day Order": group.dayOrder || "—",
              "Date": group.date || "—",
              "Period Slot": task.periodSlot || "—",
              "Daily Topic": task.topic || "—",
              "Learning Objectives": task.objectives || "—",
              "Teaching Mode": task.teachingMode || "—",
              "Tracker Conducted Status": group.isHoliday
                ? "Holiday"
                : task.deliveryStatus === "not_conducted"
                ? "Not Conducted"
                : task.deliveryStatus === "with_changes"
                ? "With Changes"
                : task.deliveryStatus === "as_planned" || task.conductedStatus === "Completed" || task.status === "Completed"
                ? "As Planned"
                : group.date && group.date > localTodayStr()
                ? "Scheduled"
                : "Pending",
              "Actual Topic Conducted": task.actualTopic || "—",
              "Material Link": task.materialUrl || "—"
            });
          });
        });
      });

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Day-wise Plan");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(wrapRows), "Weekly Wrap");
      XLSX.writeFile(wb, `Weekly_Plans_${new Date().toISOString().split("T")[0]}.xlsx`);
      toast("Exported weekly plans to Excel.", "success");
    } catch (err: any) {
      toast("Export failed: " + err.message, "error");
    }
  };

  const isSME = role === "sme" || role === "admin";
  const isViewOnly = role === "cm" || role === "kam";

  return (
    <div className="space-y-5 font-sans">
      {/* ─── Top Role & Scope Banner ─── */}
      <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h2 className="text-base font-black tracking-tight text-slate-900">
                {isSME ? "SME Weekly Teaching Plan Verification" : "Faculty weekly plans"}
              </h2>
              {isSME && smeScope?.label && (
                <span className="text-[11px] font-semibold text-amber-700">
                  {smeScope.label}
                </span>
              )}
              {collegeName && (
                <span className="text-[11px] font-medium text-slate-500">
                  {collegeName}
                </span>
              )}
            </div>
            {!isSME && (
              <p className="mt-1 text-[11px] font-medium text-slate-500">
                Read faculty weekly plans for your campus and check delivery. Where an update is needed, a CM can request
                changes from the mentor in the plan detail; SME verification of submitted plans is unchanged.
              </p>
            )}
            {/* One-line scope summary; per-status counts live on the queue tabs below. */}
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-medium text-slate-500">
              <span>
                <span className="font-black tabular-nums text-slate-900">{totalCount}</span> plans
              </span>
              {plannedTopicsSum > 0 ? (
                <>
                  <span aria-hidden="true" className="text-slate-300">•</span>
                  <span>
                    <span className="font-black tabular-nums text-slate-900">{conductedTopicsSum} of {plannedTopicsSum}</span> periods conducted ({completionPercentage}%)
                  </span>
                  <span aria-hidden="true" className="text-slate-300">•</span>
                  <span>
                    <span className="font-black tabular-nums text-slate-900">{pendingTopicsSum}</span> pending
                  </span>
                </>
              ) : (
                <span className="text-slate-500 italic">no periods planned yet</span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <ActionDropdownButton />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem
                  onClick={() => plansQuery.refetch()}
                  disabled={loading}
                  className="gap-2 cursor-pointer text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                  <span>Refresh Data</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handleExportExcel}
                  className="gap-2 cursor-pointer text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export (.xlsx)</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>


        {/* ─── Review queue: tabs carry the status filter, counts are live ─── */}
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
            <PlanQueueTabs active={activeTab} counts={queueCounts} onChange={setActiveTab} neutral={!isSME} />
            {/* Shortcut legend for every role (C-F20); SME keeps the fuller a/r keys. */}
            <span className="inline-flex flex-wrap items-center gap-1 text-[11px] font-medium text-slate-500">
              <kbd className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono font-bold text-slate-600">j</kbd>/<kbd className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono font-bold text-slate-600">k</kbd> move ·
              <kbd className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono font-bold text-slate-600">Enter</kbd> open
              {isSME && (
                <> · <kbd className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono font-bold text-slate-600">a</kbd>/<kbd className="px-1 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono font-bold text-slate-600">r</kbd> open review</>
              )}
            </span>

            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                aria-label="Search plans"
                placeholder="Search plan ref, mentor, subject, cohort, topic or remark…"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-2 bg-sunken border border-slate-200 inset-shadow-well focus:bg-white rounded-xl text-xs font-medium text-slate-800 outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-5 w-5 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-600 flex items-center justify-center cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

        {isSME && (
          <p className="text-[11px] leading-relaxed text-slate-600">
            <span className="font-mono font-bold text-slate-800">WP-…</span> is the plan reference — click it to copy.{" "}
            <span className="font-bold text-slate-800">Day 1, Day 2…</span> is this week&apos;s calendar order;{" "}
            <span className="font-bold text-slate-800">“CAM order”</span> is the teaching-day order CAM set for that date.{" "}
            Verified plans are locked.
          </p>
        )}
        {searchQuery.trim() && (
          <p role="status" className="text-[11px] font-semibold text-slate-600">
            {filteredPlans.length} matching in this tab · tab counts above are before search
          </p>
        )}

        {/* ─── Scope filters ─── */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {allColleges.length > 1 && (
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Campus
              </label>
              <select
                aria-label="Campus / College"
                value={selectedCollege}
                onChange={e => { setSelectedCollege(e.target.value); setSelectedWeek("all"); }}
                className="w-auto min-w-[190px] px-2.5 py-1.5 bg-sunken border border-slate-200 inset-shadow-well focus:bg-white rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 cursor-pointer"
              >
                <option value="all">All Campuses</option>
                {allColleges
                  .filter(c => !allowedCollegeIds || allowedCollegeIds.length === 0 || allowedCollegeIds.some(id => String(id).toLowerCase() === String(c.id).toLowerCase()))
                  .map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Week filter — clean dropdown with date ranges */}
          <WeekFilterDropdown
            weeks={availableWeeks.map(w => ({
              weekNumber: w,
              startDate: weekDateRanges.get(w)?.start,
              endDate: weekDateRanges.get(w)?.end,
              planCount: weekCounts.get(w) || 0,
              isCurrent: w === currentWeek,
            }))}
            value={selectedWeek}
            onChange={setSelectedWeek}
          />

        </div>
        </div>
      </div>

      {/* ─── Accordion View (mentor-grouped with weeks inside) ─── */}
      <div className="bg-white border border-slate-100 rounded-2xl shadow-card p-4 sm:p-5">
        {loading && plans.length === 0 ? (
          <div className="space-y-3" aria-busy="true">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={`skeleton-${idx}`} className="animate-pulse rounded-2xl border border-slate-200 p-4">
                <div className="h-3 w-1/3 rounded bg-slate-100" />
                <div className="mt-3 h-3 w-1/2 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : filteredPlans.length === 0 ? (
          <div className="py-12 text-center">
            {activeTab === "pending" ? (
              <>
                <CheckCircle2 className="h-6 w-6 text-emerald-600 mx-auto mb-2" />
                <p className="text-xs font-black text-slate-700">
                  {isSME ? "Queue clear — nothing waiting on you." : "Nothing awaiting SME review."}
                </p>
                <p className="text-[11px] text-slate-500 font-medium">
                  New submissions appear here the moment a mentor sends a plan.
                </p>
              </>
            ) : activeTab === "revision" ? (
              <>
                <AlertCircle className="h-6 w-6 text-rose-400 mx-auto mb-2" />
                <p className="text-xs font-black text-slate-700">
                  {isSME ? "No plans need revision." : "No plans awaiting a mentor update."}
                </p>
                <p className="text-[11px] text-slate-500 font-medium">
                  {isSME
                    ? "Plans you send back are pinned here until the mentor re-submits."
                    : "Plans the mentor has been asked to update appear here until they re-submit."}
                </p>
              </>
            ) : activeTab === "verified" ? (
              <>
                <ShieldCheck className="h-6 w-6 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-black text-slate-700">Nothing verified yet.</p>
                <p className="text-[11px] text-slate-500 font-medium">
                  Decisions you take are recorded here with their trail.
                </p>
              </>
            ) : activeTab === "draft" ? (
              <>
                <FileSpreadsheet className="h-6 w-6 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-black text-slate-700">No drafts in scope.</p>
                <p className="text-[11px] text-slate-500 font-medium">
                  Drafts are plans mentors saved but have not submitted yet — nothing to review here.
                </p>
              </>
            ) : (
              <>
                <FileSpreadsheet className="h-6 w-6 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-black text-slate-700">No plans match these filters.</p>
                <p className="text-[11px] text-slate-500 font-medium">
                  Try a different campus, week, or clear the search box.
                </p>
              </>
            )}
          </div>
        ) : (
          <MentorPlanAccordion
            plans={filteredPlans}
            mode="department"
            onViewPlan={(plan) => setInspectingPlan(plan)}
            highlightedPlanId={highlightedPlanId}
          />
        )}
      </div>

      {/* ─── Detailed Plan Inspection Modal with Clean Period Schedule Table ─── */}
      {inspectingPlan && (
        <Dialog
          open={true}
          onOpenChange={(next) => { if (!next) setInspectingPlan(null); }}
          ariaLabel="Weekly Plan Details"
          overlayClassName="bg-slate-950/60 backdrop-blur-sm animate-fadeIn"
          panelClassName="max-w-5xl max-h-[90vh] flex flex-col overflow-hidden rounded-2xl p-0 space-y-0 animate-scaleUp"
        >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 bg-white">
              <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-black tracking-tight text-slate-900">
                      Week {inspectingPlan.week_number} Plan: {inspectingPlan.subject}
                    </h3>
                    <SubjectKindBadgePill kind={resolvePlanSubjectKind(inspectingPlan.subject, inspectingPlan.class_group)} className="text-[11px] font-black" />
                    <button
                      type="button"
                      onClick={() => copyPlanRef(planRefs.get(inspectingPlan.id) || inspectingPlan.id)}
                      title="Copy plan reference"
                      aria-label={`Copy plan reference ${planRefs.get(inspectingPlan.id) || inspectingPlan.id}`}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-[11px] font-bold text-slate-600 hover:text-amber-700 cursor-pointer"
                    >
                      <span>{planRefs.get(inspectingPlan.id) || inspectingPlan.id}</span>
                      {copiedRef === (planRefs.get(inspectingPlan.id) || inspectingPlan.id) ? (
                        <Check className="h-2.5 w-2.5 text-emerald-700" />
                      ) : (
                        <Copy className="h-2.5 w-2.5 text-slate-500" />
                      )}
                    </button>
                    <PlanStatusLabel status={inspectingPlan.status} />
                    {role === "cm" ? (
                      <span className="text-[11px] font-bold text-amber-700">
                        Can request changes
                      </span>
                    ) : isViewOnly && (
                      <span className="text-[11px] font-bold text-slate-500">
                        View only
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Faculty: <span className="font-bold text-slate-800">{inspectingPlan.mentor_name}</span> • Cohort:{" "}
                    <span className="font-bold text-slate-800">{inspectingPlan.class_group}</span>
                    {(inspectingPlan.start_date || inspectingPlan.end_date) && (
                      <span>
                        {" "}
                        • Dates: {inspectingPlan.start_date} to {inspectingPlan.end_date}
                      </span>
                    )}
                  </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingPlan(null)}
                aria-label="Close plan details"
                className="h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 rounded-full bg-slate-200/70 hover:bg-slate-300 text-slate-600 flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 overflow-y-auto space-y-5">
              {/* ─── Plan meta: what was submitted, when, and by whom ─── */}
              <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Unit</span>
                  <span className="text-[11px] font-bold text-slate-800">{inspectingPlan.unit || "Not set"}</span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Submitted</span>
                  <span className="text-[11px] font-bold text-slate-800">{formatSubmittedAt(inspectingPlan.submitted_at)}</span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Revisions asked</span>
                  <span className="text-[11px] font-bold text-slate-800">{inspectingPlan.revision_count ?? 0}</span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Last reviewer</span>
                  <span className="text-[11px] font-bold text-slate-800">{inspectingPlan.verified_by || "Not reviewed"}</span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Material</span>
                  {inspectingPlan.material_url ? (
                    <a
                      href={inspectingPlan.material_url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>Open link</span>
                    </a>
                  ) : (
                    <span className="text-[11px] font-medium text-slate-500">None</span>
                  )}
                </div>
              </div>

              {(inspectingPlan.learning_objectives || inspectingPlan.topics_planned) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                  {inspectingPlan.topics_planned && (
                    <div>
                      <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Topics planned
                      </div>
                      <p className="text-[12px] font-medium leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                        {inspectingPlan.topics_planned}
                      </p>
                    </div>
                  )}
                  {inspectingPlan.learning_objectives && (
                    <div>
                      <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Learning objectives
                      </div>
                      <p className="text-[12px] font-medium leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                        {inspectingPlan.learning_objectives}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* ─── Weekly wrap: planned / conducted / pending / days / completion ─── */}
              <PlanWrapStrip wrap={inspectionWrap} isFutureWeek={isFutureWeek(inspectingPlan.end_date)} />

              {/* ─── Day-wise teaching schedule & conduction audit ─── */}
              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <h4 className="text-sm font-bold tracking-tight text-slate-900">
                    Day-wise schedule
                    <span className="ml-2 text-[11px] font-medium text-slate-500">cross-checked with the academic tracker</span>
                  </h4>
                  {inspectionGroups.length > 1 && (
                    <span className="text-[11px] font-medium text-slate-500">
                      Tap day to collapse
                    </span>
                  )}
                </div>

                {inspectionGroups.length === 0 ? (
                  <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center">
                    <CalendarDays className="h-7 w-7 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-bold text-slate-500">No periods planned for this week.</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      The mentor has not filled any topic for this week yet.
                    </p>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <DayWiseScheduleTable
                      groups={inspectionGroups}
                      collapsed={collapsedDayKeys}
                      onToggleDay={toggleDayGroup}
                    />
                  </div>
                )}
              </div>

              {/* Remarks & Verification Details */}
              {(inspectingPlan.sme_remarks || inspectingPlan.cam_feedback) && (
                <div>
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {isSME ? "SME remarks & feedback" : "Remarks & feedback"}
                  </span>
                  <p className="mt-1 whitespace-pre-wrap text-[12px] font-medium leading-relaxed text-slate-700">
                    {inspectingPlan.sme_remarks || inspectingPlan.cam_feedback}
                  </p>
                  {inspectingPlan.verified_by && (
                    <span className="mt-1 block text-[11px] font-medium text-slate-500">
                      Reviewed by {inspectingPlan.verified_by} on {inspectingPlan.verified_at}
                    </span>
                  )}
                </div>
              )}

              {/* Attributable decision trail */}
              <div>
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Review history
                </span>
                <PlanReviewHistory entries={inspectingPlan.review_history || []} />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-t border-slate-100 bg-white">
              <span className="font-mono text-[11px] font-bold text-slate-500">{planRefs.get(inspectingPlan.id) || inspectingPlan.id}</span>
              <div className="flex items-center gap-2">
                {role === "cm" && planQueueBucket(inspectingPlan.status) !== "draft" && inspectingPlan.status !== "Verified" && (
                  <button
                    type="button"
                    onClick={() => openCmRequestPanel(inspectingPlan)}
                    className="px-4 py-2 min-h-[40px] rounded-xl text-rose-700 bg-rose-50 border border-rose-300 hover:bg-rose-100 text-xs font-black transition-colors cursor-pointer flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                  >
                    <AlertCircle className="h-4 w-4" />
                    <span>Request changes</span>
                  </button>
                )}
                {isSME && planQueueBucket(inspectingPlan.status) !== "draft" && (
                  <button
                    type="button"
                    onClick={() => openReviewPanel(inspectingPlan)}
                    className="px-4 py-2 min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-900 text-white text-xs font-black transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Review &amp; decide</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInspectingPlan(null)}
                  className="px-4 py-2 min-h-[40px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
        </Dialog>
      )}

      {/* ─── CM Request Changes Panel (C-F19) ─── */}
      {cmRequestPlan && (
        <Dialog
          open={true}
          onOpenChange={(next) => { if (!next) closeCmRequestPanel(); }}
          ariaLabel="Request changes to weekly plan"
          overlayClassName="bg-slate-950/60 backdrop-blur-sm animate-fadeIn"
          panelClassName="max-w-xl max-h-[90vh] rounded-2xl p-0 animate-scaleUp overflow-hidden flex flex-col"
        >
          <div className="p-4 sm:p-6 space-y-4 overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-black tracking-tight text-slate-900">
                  Request changes — Week {cmRequestPlan.week_number} plan
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5 flex items-center gap-1.5 flex-wrap">
                  <span>Faculty: {cmRequestPlan.mentor_name} • {cmRequestPlan.subject}</span>
                  <SubjectKindBadgePill kind={resolvePlanSubjectKind(cmRequestPlan.subject, cmRequestPlan.class_group)} />
                  <span>• {planRefs.get(cmRequestPlan.id) || cmRequestPlan.id}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={closeCmRequestPanel}
                aria-label="Close request changes"
                className="h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-[11px] leading-relaxed text-slate-600 font-medium">
              This marks the plan <span className="font-bold text-slate-800">Needs Revision</span> and asks the mentor
              to update it. Your note is saved as CM feedback; any SME remarks stay unchanged, and the SME still
              verifies the re-submitted plan.
            </p>

            {(cmRequestPlan.sme_remarks || cmRequestPlan.cam_feedback) && (
              <div>
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Previous remarks &amp; feedback
                </span>
                <p className="mt-1 whitespace-pre-wrap text-[12px] font-medium leading-relaxed text-slate-700">
                  {cmRequestPlan.sme_remarks || cmRequestPlan.cam_feedback}
                </p>
              </div>
            )}

            <div>
              <label htmlFor="cm-request-remarks" className="block text-xs font-bold text-slate-700 mb-1">
                What update is needed? <span aria-hidden="true" className="text-rose-700">*</span>
              </label>
              <p id="cm-request-help" className="text-[11px] text-slate-600 font-medium mb-1.5">
                Required — the mentor sees this note when the plan is sent back.
              </p>
              <textarea
                id="cm-request-remarks"
                ref={cmRemarksRef}
                aria-invalid={cmRequestError ? true : undefined}
                aria-describedby={cmRequestError ? "cm-request-help cm-request-error" : "cm-request-help"}
                rows={4}
                placeholder="Explain what the mentor should update..."
                value={cmFeedbackInput}
                onChange={e => setCmFeedbackInput(e.target.value)}
                className={`w-full p-3 bg-sunken inset-shadow-well focus:bg-white rounded-xl text-xs text-slate-800 outline-none focus:ring-1 focus:ring-rose-400 border ${cmRequestError ? "border-rose-400" : "border-slate-200"}`}
              />
            </div>

            {cmRequestError && (
              <div id="cm-request-error" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium" role="alert">
                {cmRequestError}
              </div>
            )}

            <div>
              <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                Review history
              </span>
              <PlanReviewHistory entries={cmRequestPlan.review_history || []} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 px-4 sm:px-6 py-3.5 border-t border-slate-100 shrink-0">
            <button
              type="button"
              disabled={submittingCmRequest}
              onClick={closeCmRequestPanel}
              className="px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submittingCmRequest}
              onClick={handleCmRequestChanges}
              className="px-4 py-2 min-h-[48px] rounded-xl text-xs font-black text-rose-700 bg-rose-50 border border-rose-300 hover:bg-rose-100 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 flex items-center gap-1.5"
            >
              <AlertCircle className="h-4 w-4" />
              <span>{submittingCmRequest ? "Saving…" : "Request changes"}</span>
            </button>
          </div>
        </Dialog>
      )}

      {/* ─── SME Review & Verification Decision Panel (Split Surface) ─── */}
      {selectedPlanForReview && isSME && (
        <Dialog
          open={true}
          onOpenChange={(next) => { if (!next) closeReviewPanel(); }}
          ariaLabel="Review weekly plan"
          overlayClassName="bg-slate-950/60 backdrop-blur-sm animate-fadeIn"
          panelClassName="max-w-6xl max-h-[90vh] rounded-2xl p-0 animate-scaleUp overflow-hidden"
        >
          <div className="flex flex-col lg:flex-row w-full h-full">
            {/* Left: schedule / evidence (stacked on mobile) */}
            <div className="lg:w-[58%] flex flex-col min-h-0">
            <div className="p-4 sm:p-6 space-y-4 overflow-y-auto">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-black tracking-tight text-slate-900">
                    Week {selectedPlanForReview.week_number} plan — Review &amp; decide
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Faculty: {selectedPlanForReview.mentor_name} • Week {selectedPlanForReview.week_number} •{" "}
                    {selectedPlanForReview.subject}
                    <SubjectKindBadgePill
                      kind={resolvePlanSubjectKind(selectedPlanForReview.subject, selectedPlanForReview.class_group)}
                      className="ml-1.5 text-[11px] font-black"
                    />
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeReviewPanel}
                  aria-label="Close review"
                  className="h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div>
                {/* Current status + plan meta, one quiet row */}
                <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Status</span>
                    <PlanStatusLabel status={selectedPlanForReview.status} />
                  </span>
                  <span className="inline-flex items-baseline gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Ref</span>
                    <span className="font-mono text-[11px] font-bold text-slate-800">{planRefs.get(selectedPlanForReview.id) || selectedPlanForReview.id}</span>
                  </span>
                  <span className="inline-flex items-baseline gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Submitted</span>
                    <span className="text-[11px] font-bold text-slate-800">{formatSubmittedAt(selectedPlanForReview.submitted_at)}</span>
                  </span>
                  <span className="inline-flex items-baseline gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Revisions</span>
                    <span className="text-[11px] font-bold text-slate-800">{selectedPlanForReview.revision_count ?? 0}</span>
                  </span>
                  <span className="inline-flex items-baseline gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Unit</span>
                    <span className="text-[11px] font-bold text-slate-800">{selectedPlanForReview.unit || "Not set"}</span>
                  </span>
                  <span className="inline-flex items-baseline gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Last reviewer</span>
                    <span className="text-[11px] font-bold text-slate-800">{selectedPlanForReview.verified_by || "Not reviewed"}</span>
                  </span>
                  <span className="inline-flex items-baseline gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Material</span>
                    {selectedPlanForReview.material_url ? (
                      <a
                        href={selectedPlanForReview.material_url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Open link</span>
                      </a>
                    ) : (
                      <span className="text-[11px] font-medium text-slate-600">None</span>
                    )}
                  </span>
                </div>

                {(selectedPlanForReview.learning_objectives || selectedPlanForReview.topics_planned) && (
                  <div className="mb-3 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                    {selectedPlanForReview.topics_planned && (
                      <div>
                        <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Topics planned
                        </div>
                        <p className="text-[12px] font-medium leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                          {selectedPlanForReview.topics_planned}
                        </p>
                      </div>
                    )}
                    {selectedPlanForReview.learning_objectives && (
                      <div>
                        <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Learning objectives
                        </div>
                        <p className="text-[12px] font-medium leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                          {selectedPlanForReview.learning_objectives}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                <PlanWrapStrip wrap={reviewWrap} isFutureWeek={isFutureWeek(selectedPlanForReview.end_date)} />
                {reviewGroups.length === 0 ? (
                  <div className="mt-3 border border-dashed border-slate-200 rounded-xl p-6 text-center">
                    <CalendarDays className="h-6 w-6 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-bold text-slate-500">No periods yet.</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">The mentor has not added sessions for this week.</p>
                  </div>
                ) : (
                  <div className="mt-3 border border-slate-200 rounded-xl overflow-hidden">
                    <DayWiseScheduleTable groups={reviewGroups} collapsed={collapsedDayKeys} onToggleDay={toggleDayGroup} />
                  </div>
                )}

                {(selectedPlanForReview.sme_remarks || selectedPlanForReview.cam_feedback) && (
                  <div className="mt-4">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Previous remarks &amp; feedback
                    </span>
                    <p className="mt-1 whitespace-pre-wrap text-[12px] font-medium leading-relaxed text-slate-700">
                      {selectedPlanForReview.sme_remarks || selectedPlanForReview.cam_feedback}
                    </p>
                    {selectedPlanForReview.verified_by && (
                      <span className="mt-1 block text-[11px] font-medium text-slate-600">
                        Reviewed by {selectedPlanForReview.verified_by} on {formatDateOnly(selectedPlanForReview.verified_at)}
                      </span>
                    )}
                  </div>
                )}

              </div>
            </div>
            {/* Right: decision */}
            <div className="lg:w-[42%] border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col min-h-0 bg-white">
              <div className="p-4 sm:p-6 space-y-4 overflow-y-auto">
              <div>
                <label htmlFor="sme-review-remarks" className="block text-xs font-bold text-slate-700 mb-1">
                  Remarks <span aria-hidden="true" className="text-rose-700">*</span>
                  <span className="ml-1 font-medium text-slate-500">(required to request a revision)</span>
                </label>
                <p id="remarks-help" className="text-[11px] text-slate-600 font-medium mb-1.5">
                  {(selectedPlanForReview.subject_type || "Academic") === "Skill"
                    ? "Required to request a revision and to verify a skill plan. Optional otherwise."
                    : "Required to request a revision. Optional when verifying."}
                </p>
                <textarea
                  id="sme-review-remarks"
                  ref={reviewRemarksRef}
                  aria-invalid={reviewError ? true : undefined}
                  aria-describedby={reviewError ? "remarks-help review-error" : "remarks-help"}
                  rows={4}
                  placeholder="Write your remarks, feedback, or approval note..."
                  value={feedbackInput}
                  onChange={e => setFeedbackInput(e.target.value)}
                  className={`w-full p-3 bg-sunken inset-shadow-well focus:bg-white rounded-xl text-xs text-slate-800 outline-none focus:ring-1 focus:ring-amber-400 border ${reviewError ? "border-rose-400" : "border-slate-200"}`}
                />
              </div>

                {(selectedPlanForReview.subject_type || "Academic") === "Skill" && (
                  <div>
                    <div className="text-xs font-bold text-slate-700 mb-1.5">Skill verdict</div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={submittingReview}
                        onClick={() => setSkillDecision("cleared")}
                        aria-pressed={skillDecision === "cleared"}
                        className={`px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold border cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                          skillDecision === "cleared"
                            ? "bg-emerald-50 border-emerald-400 text-emerald-800"
                            : "bg-white border-slate-300 text-slate-700 hover:bg-emerald-50"
                        }`}
                      >
                        Cleared
                      </button>
                      <button
                        type="button"
                        disabled={submittingReview}
                        onClick={() => setSkillDecision("not_cleared")}
                        aria-pressed={skillDecision === "not_cleared"}
                        className={`px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold border cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                          skillDecision === "not_cleared"
                            ? "bg-rose-50 border-rose-400 text-rose-800"
                            : "bg-white border-slate-300 text-slate-700 hover:bg-rose-50"
                        }`}
                      >
                        Not Cleared
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1.5 font-medium">
                      The skill verdict you choose is recorded together with your plan decision.
                    </p>
                  </div>
                )}

                <div>
                  <span className="block text-xs font-bold text-slate-700 mb-1.5">Decision</span>
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={submittingReview}
                      onClick={() => handleReviewAction("verify")}
                      className="w-full px-3 py-2 min-h-[48px] rounded-xl text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 shadow-xs cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 flex items-center justify-center gap-1.5"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{submittingReview ? "Saving…" : "Verify plan"}</span>
                    </button>
                    <p className="text-[11px] text-slate-600 font-medium -mt-1">
                      Locks {planRefs.get(selectedPlanForReview.id) || selectedPlanForReview.id} as Verified. The mentor cannot edit it afterwards.
                    </p>
                    <button
                      type="button"
                      disabled={submittingReview}
                      onClick={() => handleReviewAction("revision")}
                      className="w-full px-3 py-2 min-h-[48px] rounded-xl text-xs font-black text-rose-700 bg-rose-50 border border-rose-300 hover:bg-rose-100 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 flex items-center justify-center gap-1.5"
                    >
                      <AlertCircle className="h-3.5 w-3.5" />
                      <span>{submittingReview ? "Saving…" : "Request revision"}</span>
                    </button>
                    <p className="text-[11px] text-slate-600 font-medium -mt-1">
                      Sends the plan back to the mentor with your remarks. The mentor must address them, then re-submit.
                    </p>
                  </div>
                </div>

                {reviewError && (
                  <div id="review-error" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium" role="alert">
                    {reviewError}
                  </div>
                )}

                <div>
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Review history
                  </span>
                  <PlanReviewHistory entries={selectedPlanForReview.review_history || []} />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 px-4 sm:px-6 py-3.5 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  disabled={submittingReview}
                  onClick={closeReviewPanel}
                  className="px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200"
                >
                  Cancel
                </button>
              </div>
            </div>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
};
