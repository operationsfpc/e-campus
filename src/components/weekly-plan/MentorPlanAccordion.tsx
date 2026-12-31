"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { WeeklyPlanRecord } from "@/components/WeeklyPlanStudio";
import { parseSessionPlan } from "@/components/WeeklyPlanStudio";
import { groupSessionTasksByDay, formatWeekDateRange, computeWeekWrap } from "@/lib/weeklyPlanSchedule";
import {
  CalendarRange,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Send,
  FileText,
  BookOpen,
  Building2,
} from "lucide-react";

/* ─── Types ─── */

interface MentorGroup {
  mentorId: string;
  mentorName: string;
  department: string;
  plans: WeeklyPlanRecord[];
}

interface WeekGroup {
  weekNumber: number;
  startDate?: string;
  endDate?: string;
  plans: WeeklyPlanRecord[];
}

interface DepartmentGroup {
  department: string;
  mentors: MentorGroup[];
  plans: WeeklyPlanRecord[];
}

export interface MentorPlanAccordionProps {
  plans: WeeklyPlanRecord[];
  /** Called when user clicks a plan to view details */
  onViewPlan?: (plan: WeeklyPlanRecord) => void;
  /** Optional filter: only show plans for this week */
  filterWeek?: number | null;
  /**
   * "mentor" (default) groups plans by mentor, then week.
   * "single" skips the mentor header and shows week rows directly (mentor archive).
   * "department" groups plans by department → mentor, with plans listed flat
   * inside a single accordion level (no week sub-accordion).
   */
  mode?: "mentor" | "single" | "department";
  /** Plan highlighted by keyboard navigation (CM/SME viewer). */
  highlightedPlanId?: string | null;
}

/* ─── Status Badge ─── */

const STATUS_TONES: Record<string, { pill: string; dot: string }> = {
  Verified: {
    pill: "bg-emerald-50 border-emerald-200 text-emerald-800",
    dot: "bg-emerald-500",
  },
  Submitted: {
    pill: "bg-amber-50 border-amber-200 text-amber-800",
    dot: "bg-amber-500",
  },
  "Needs Revision": {
    pill: "bg-rose-50 border-rose-200 text-rose-800",
    dot: "bg-rose-500",
  },
  Draft: {
    pill: "bg-slate-50 border-slate-200 text-slate-700",
    dot: "bg-slate-400",
  },
};

const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const config: Record<string, { bg: string; text: string; icon: React.ReactNode }> = {
    Verified: { bg: "bg-emerald-50 border-emerald-200", text: "text-emerald-800", icon: <CheckCircle2 className="h-3 w-3 text-emerald-600" /> },
    Submitted: { bg: "bg-amber-50 border-amber-200", text: "text-amber-800", icon: <Send className="h-3 w-3 text-amber-600" /> },
    "Needs Revision": { bg: "bg-rose-50 border-rose-200", text: "text-rose-800", icon: <AlertCircle className="h-3 w-3 text-rose-600" /> },
    Draft: { bg: "bg-slate-50 border-slate-200", text: "text-slate-700", icon: <FileText className="h-3 w-3 text-slate-500" /> },
  };
  const c = config[status] || config.Draft;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${c.bg} ${c.text}`}>
      {c.icon}
      {status}
    </span>
  );
};

/* ─── Plan Row (flat, used inside department/mentor groups) ─── */

const PlanRow: React.FC<{
  plan: WeeklyPlanRecord;
  onViewPlan?: (plan: WeeklyPlanRecord) => void;
  highlightedPlanId?: string | null;
  showWeekLabel?: boolean;
}> = ({ plan, onViewPlan, highlightedPlanId, showWeekLabel = false }) => {
  const tasks = parseSessionPlan(plan.session_plan);
  const filled = tasks.filter(t => t.topic?.trim()).length;
  const isHighlighted = highlightedPlanId === plan.id;
  const dateLabel = plan.start_date && plan.end_date
    ? formatWeekDateRange(plan.start_date, plan.end_date)
    : "No dates";

  return (
    <div
      key={plan.id}
      data-plan-id={plan.id}
      tabIndex={-1}
      className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border rounded-lg px-3 py-2 transition-colors ${
        isHighlighted
          ? "border-amber-400 ring-2 ring-amber-400/40 bg-amber-50/30"
          : "border-slate-100 hover:border-slate-200 hover:bg-slate-50/40"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <BookOpen className="h-3 w-3 text-amber-500 shrink-0" />
        <span className="text-xs font-bold text-slate-800 truncate">{plan.subject}</span>
        <span className="hidden md:inline text-[10px] font-medium text-slate-400 truncate">· {plan.class_group}</span>
        {showWeekLabel && (
          <span className="text-[10px] font-mono font-semibold text-slate-600 bg-white px-1.5 py-0.5 rounded border border-slate-200 shrink-0">
            Week {plan.week_number}{dateLabel !== "No dates" ? ` · ${dateLabel}` : ""}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-[10px] font-semibold tabular-nums text-slate-500">
          {filled}/{tasks.length} periods
        </span>
        {plan.verified_by && plan.status === "Verified" && (
          <span className="hidden lg:inline text-[10px] text-slate-500">by {plan.verified_by}</span>
        )}
        {(plan.sme_remarks || plan.cam_feedback) && (
          <span
            className="text-[10px] font-bold text-amber-700"
            title={plan.sme_remarks || plan.cam_feedback}
          >
            feedback
          </span>
        )}
        <StatusBadge status={plan.status} />
        {onViewPlan && (
          <button
            type="button"
            onClick={() => onViewPlan(plan)}
            className="px-2 py-0.5 rounded text-[10px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 cursor-pointer transition-colors"
          >
            View
          </button>
        )}
      </div>
    </div>
  );
};

/* ─── Group plans by week, sorted ascending (default) or descending (archive). ─── */

const groupPlansByWeek = (
  plans: WeeklyPlanRecord[],
  weekFilter: number | null,
  order: "asc" | "desc" = "asc"
): WeekGroup[] => {
  const filtered = weekFilter
    ? plans.filter(p => Number(p.week_number) === weekFilter)
    : plans;

  const map = new Map<number, WeekGroup>();
  for (const p of filtered) {
    const w = Number(p.week_number);
    if (!map.has(w)) {
      map.set(w, { weekNumber: w, startDate: p.start_date, endDate: p.end_date, plans: [] });
    }
    const g = map.get(w)!;
    g.plans.push(p);
    if (p.start_date && (!g.startDate || p.start_date < g.startDate)) g.startDate = p.start_date;
    if (p.end_date && (!g.endDate || p.end_date > g.endDate)) g.endDate = p.end_date;
  }
  return Array.from(map.values()).sort((a, b) =>
    order === "desc" ? b.weekNumber - a.weekNumber : a.weekNumber - b.weekNumber
  );
};

/* ─── Week Row (inside mentor accordion / single archive) ─── */

const WeekRow: React.FC<{
  week: WeekGroup;
  onViewPlan?: (plan: WeeklyPlanRecord) => void;
  highlightedPlanId?: string | null;
}> = ({ week, onViewPlan, highlightedPlanId }) => {
  const [expanded, setExpanded] = useState(false);
  const hasHighlighted = highlightedPlanId ? week.plans.some(p => p.id === highlightedPlanId) : false;
  useEffect(() => {
    if (hasHighlighted) setExpanded(true);
  }, [hasHighlighted]);
  const dateLabel = week.startDate && week.endDate
    ? formatWeekDateRange(week.startDate, week.endDate)
    : "No dates";

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(e => !e)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between px-4 py-2.5 bg-slate-50/70 hover:bg-slate-100/70 transition-colors cursor-pointer text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {expanded ? <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
          <span className="text-xs font-black text-slate-800 shrink-0">Week {week.weekNumber}</span>
          <span className="text-[10px] font-mono font-semibold text-slate-500 bg-white px-1.5 py-0.5 rounded border border-slate-200 shrink-0">
            {dateLabel}
          </span>
          <span className="text-[10px] font-bold text-slate-400 shrink-0">
            {week.plans.length} plan{week.plans.length === 1 ? "" : "s"}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="px-4 py-3 space-y-2.5 bg-white">
          {week.plans.map((plan) => {
            const groups = groupSessionTasksByDay(parseSessionPlan(plan.session_plan));
            const wrap = computeWeekWrap(groups);
            const isHighlighted = highlightedPlanId === plan.id;

            return (
              <div
                key={plan.id}
                data-plan-id={plan.id}
                tabIndex={-1}
                className={`border rounded-lg p-3 transition-colors ${
                  isHighlighted
                    ? "border-amber-400 ring-2 ring-amber-400/40 bg-amber-50/30"
                    : "border-slate-100 hover:border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <BookOpen className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                    <span className="text-xs font-bold text-slate-800 truncate">{plan.subject}</span>
                    <span className="text-[10px] font-medium text-slate-400 truncate">· {plan.class_group}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge status={plan.status} />
                    {onViewPlan && (
                      <button
                        type="button"
                        onClick={() => onViewPlan(plan)}
                        className="px-2 py-0.5 rounded text-[10px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 cursor-pointer transition-colors"
                      >
                        View
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 text-[10px] font-semibold text-slate-500 flex-wrap">
                  <span>{wrap.planned} periods</span>
                  <span className="text-emerald-600">{wrap.conducted} done</span>
                  {wrap.pending > 0 && <span className="text-amber-600">{wrap.pending} pending</span>}
                  {plan.verified_by && plan.status === "Verified" && (
                    <span className="text-slate-500">by {plan.verified_by}</span>
                  )}
                </div>

                {(plan.sme_remarks || plan.cam_feedback) && (
                  <div className="mt-1.5 text-[10px] text-amber-700 font-medium italic truncate">
                    &ldquo;{plan.sme_remarks || plan.cam_feedback}&rdquo;
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ─── Mentor Accordion (mentor → week → plan) ─── */

const MentorAccordion: React.FC<{
  group: MentorGroup;
  weekFilter: number | null;
  onViewPlan?: (plan: WeeklyPlanRecord) => void;
  highlightedPlanId?: string | null;
}> = ({ group, weekFilter, onViewPlan, highlightedPlanId }) => {
  const [expanded, setExpanded] = useState(true);

  const weekGroups = useMemo(
    () => groupPlansByWeek(group.plans, weekFilter, "asc"),
    [group.plans, weekFilter]
  );

  const totalPlans = weekGroups.reduce((sum, g) => sum + g.plans.length, 0);
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    weekGroups.forEach(g => g.plans.forEach(p => { counts[p.status] = (counts[p.status] || 0) + 1; }));
    return counts;
  }, [weekGroups]);
  const statusEntries = Object.entries(statusCounts);
  const uniformStatus = statusEntries.length === 1 ? statusEntries[0][0] : null;

  return (
    <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
      <button
        type="button"
        onClick={() => setExpanded(e => !e)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between px-5 py-3.5 bg-white hover:bg-slate-50/70 transition-colors cursor-pointer text-left"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-black text-slate-900 truncate">{group.mentorName}</span>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide shrink-0">{group.department}</span>
            </div>
            <div className="flex items-center gap-2 mt-0.5 text-[10px] font-semibold text-slate-500">
              <span>{totalPlans} plan{totalPlans === 1 ? "" : "s"}</span>
              <span>·</span>
              <span>{weekGroups.length} week{weekGroups.length === 1 ? "" : "s"}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {uniformStatus ? (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                (STATUS_TONES[uniformStatus] || STATUS_TONES.Draft).pill
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${(STATUS_TONES[uniformStatus] || STATUS_TONES.Draft).dot}`} aria-hidden="true" />
              {uniformStatus === "Verified" ? "All verified" : `All ${uniformStatus.toLowerCase()}`}
            </span>
          ) : (
            statusEntries.map(([status, count]) => (
              <span
                key={status}
                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${
                  (STATUS_TONES[status] || STATUS_TONES.Draft).pill
                }`}
              >
                {count} {status}
              </span>
            ))
          )}
        </div>
      </button>

      {expanded && (
        <div className="px-4 pb-4 pt-1 space-y-2 bg-slate-50/30">
          {weekGroups.length === 0 ? (
            <div className="py-6 text-center text-xs font-medium text-slate-400 italic">
              No plans this week.
            </div>
          ) : (
            weekGroups.map(wg => (
              <WeekRow key={wg.weekNumber} week={wg} onViewPlan={onViewPlan} highlightedPlanId={highlightedPlanId} />
            ))
          )}
        </div>
      )}
    </div>
  );
};

/* ─── Single Mentor (Week rows only, newest week first) ─── */

const SingleMentorArchive: React.FC<{
  plans: WeeklyPlanRecord[];
  weekFilter: number | null;
  onViewPlan?: (plan: WeeklyPlanRecord) => void;
  highlightedPlanId?: string | null;
}> = ({ plans, weekFilter, onViewPlan, highlightedPlanId }) => {
  const weekGroups = useMemo(
    () => groupPlansByWeek(plans, weekFilter, "desc"),
    [plans, weekFilter]
  );

  if (weekGroups.length === 0) {
    return (
      <div className="py-10 text-center">
        <CalendarRange className="h-8 w-8 text-slate-300 mx-auto mb-2" />
        <p className="text-xs font-bold text-slate-400">No plans</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {weekGroups.map(wg => (
        <WeekRow key={wg.weekNumber} week={wg} onViewPlan={onViewPlan} highlightedPlanId={highlightedPlanId} />
      ))}
    </div>
  );
};

/* ─── Department Accordion (department → mentor → flat plan list) ─── */

const DepartmentAccordion: React.FC<{
  group: DepartmentGroup;
  expanded: boolean;
  onToggle: () => void;
  isMentorExpanded: (mentorKey: string) => boolean;
  onToggleMentor: (mentorKey: string) => void;
  onViewPlan?: (plan: WeeklyPlanRecord) => void;
  highlightedPlanId?: string | null;
}> = ({ group, expanded, onToggle, isMentorExpanded, onToggleMentor, onViewPlan, highlightedPlanId }) => {
  const totalPlans = group.plans.length;
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    group.plans.forEach(p => { counts[p.status] = (counts[p.status] || 0) + 1; });
    return counts;
  }, [group.plans]);
  const statusEntries = Object.entries(statusCounts);
  const uniformStatus = statusEntries.length === 1 ? statusEntries[0][0] : null;

  return (
    <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
      {/* Department header — clean light bar */}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-slate-50/80 hover:bg-slate-100/70 border-b border-slate-100 transition-colors cursor-pointer text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-7 w-7 rounded-lg bg-white border border-slate-200 text-slate-600 flex items-center justify-center shrink-0">
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0">
            <span className="block text-sm font-black text-slate-900 truncate">{group.department}</span>
            <span className="block text-[10px] font-semibold text-slate-500">
              {group.mentors.length} mentor{group.mentors.length === 1 ? "" : "s"} · {totalPlans} plan{totalPlans === 1 ? "" : "s"}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
          {uniformStatus ? (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                (STATUS_TONES[uniformStatus] || STATUS_TONES.Draft).pill
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${(STATUS_TONES[uniformStatus] || STATUS_TONES.Draft).dot}`} aria-hidden="true" />
              {uniformStatus === "Verified" ? "All verified" : `All ${uniformStatus.toLowerCase()}`}
            </span>
          ) : (
            statusEntries.map(([status, count]) => (
              <span
                key={status}
                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${
                  (STATUS_TONES[status] || STATUS_TONES.Draft).pill
                }`}
              >
                {count} {status}
              </span>
            ))
          )}
        </div>
      </button>

      {/* Expanded — mentor sub-groups with flat plan lists */}
      {expanded && (
        <div className="px-3 pb-3 pt-2 space-y-2.5 bg-slate-50/50">
          {group.mentors.length === 0 ? (
            <div className="py-6 text-center text-xs font-medium text-slate-400 italic">
              No mentors with plans in this department.
            </div>
          ) : (
            group.mentors.map(mg => {
              const mentorKey = `${group.department}::${mg.mentorId}`;
              const mentorExpanded = isMentorExpanded(mentorKey);
              const mgTotal = mg.plans.length;
              const mgVerified = mg.plans.filter(p => p.status === "Verified").length;
              return (
                <div key={mentorKey} className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => onToggleMentor(mentorKey)}
                    aria-expanded={mentorExpanded}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50/60 hover:bg-slate-100/70 transition-colors cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {mentorExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <span className="block text-sm font-bold text-slate-900 truncate">{mg.mentorName}</span>
                        <span className="block text-[10px] font-medium text-slate-500 truncate">{mg.department}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] font-semibold text-slate-500 shrink-0">
                      <span>{mgTotal} plan{mgTotal === 1 ? "" : "s"}</span>
                      <span className="text-emerald-600">{mgVerified} verified</span>
                    </div>
                  </button>
                  {mentorExpanded && (
                    <div className="px-3 pb-2.5 pt-1.5 space-y-1.5">
                      {mg.plans.map(plan => (
                        <PlanRow
                          key={plan.id}
                          plan={plan}
                          onViewPlan={onViewPlan}
                          highlightedPlanId={highlightedPlanId}
                          showWeekLabel
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

/* ─── Group plans by department → mentor (flat plan lists, no week sub-accordion) ─── */

const groupPlansByDepartment = (plans: WeeklyPlanRecord[]): DepartmentGroup[] => {
  const deptMap = new Map<string, DepartmentGroup>();
  const mentorMap = new Map<string, MentorGroup>();

  for (const p of plans) {
    const dept = p.department || "General";
    const mentorKey = p.mentor_id || p.mentor_name || "unknown";

    if (!deptMap.has(dept)) {
      deptMap.set(dept, { department: dept, mentors: [], plans: [] });
    }
    const deptGroup = deptMap.get(dept)!;
    deptGroup.plans.push(p);

    if (!mentorMap.has(mentorKey)) {
      mentorMap.set(mentorKey, {
        mentorId: p.mentor_id,
        mentorName: p.mentor_name || "Unknown Mentor",
        department: dept,
        plans: [],
      });
      deptGroup.mentors.push(mentorMap.get(mentorKey)!);
    }
    mentorMap.get(mentorKey)!.plans.push(p);
  }

  // Sort departments alphabetically
  const depts = Array.from(deptMap.values()).sort((a, b) => a.department.localeCompare(b.department));

  // Sort mentors within each department alphabetically
  depts.forEach(d => {
    d.mentors.sort((a, b) => a.mentorName.localeCompare(b.mentorName));
    // Sort plans within each mentor by week ascending
    d.mentors.forEach(m => {
      m.plans.sort((a, b) => Number(a.week_number || 0) - Number(b.week_number || 0));
    });
  });

  return depts;
};

/* ─── Group plans by mentor (mentor mode only) ─── */

const groupPlansByMentor = (plans: WeeklyPlanRecord[]): MentorGroup[] => {
  const map = new Map<string, MentorGroup>();
  for (const p of plans) {
    const key = p.mentor_id || p.mentor_name || "unknown";
    if (!map.has(key)) {
      map.set(key, {
        mentorId: p.mentor_id,
        mentorName: p.mentor_name || "Unknown Mentor",
        department: p.department || "",
        plans: [],
      });
    }
    map.get(key)!.plans.push(p);
  }
  return Array.from(map.values()).sort((a, b) => a.mentorName.localeCompare(b.mentorName));
};

/* ─── Main Export ─── */

export const MentorPlanAccordion: React.FC<MentorPlanAccordionProps> = ({
  plans,
  onViewPlan,
  filterWeek = null,
  mode = "mentor",
  highlightedPlanId = null,
}) => {
  // Always call hooks unconditionally before branching on mode.
  const deptGroups = useMemo(
    () => (mode === "department" ? groupPlansByDepartment(plans) : []),
    [mode, plans]
  );
  const mentorGroups = useMemo(
    () => (mode === "mentor" ? groupPlansByMentor(plans) : []),
    [mode, plans]
  );

  const [collapsedDepartments, setCollapsedDepartments] = useState<Set<string>>(new Set());
  const [collapsedMentors, setCollapsedMentors] = useState<Set<string>>(new Set());

  const toggleCollapsed = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    key: string
  ) => {
    setter(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Keep a keyboard-highlighted plan visible even after Collapse all.
  useEffect(() => {
    if (mode !== "department" || !highlightedPlanId) return;
    const group = deptGroups.find(g => g.plans.some(p => p.id === highlightedPlanId));
    if (!group) return;
    setCollapsedDepartments(prev => {
      if (!prev.has(group.department)) return prev;
      const next = new Set(prev);
      next.delete(group.department);
      return next;
    });
    const mentor = group.mentors.find(m => m.plans.some(p => p.id === highlightedPlanId));
    if (mentor) {
      const mentorKey = `${group.department}::${mentor.mentorId}`;
      setCollapsedMentors(prev => {
        if (!prev.has(mentorKey)) return prev;
        const next = new Set(prev);
        next.delete(mentorKey);
        return next;
      });
    }
  }, [highlightedPlanId, deptGroups, mode]);

  if (mode === "department") {
    if (deptGroups.length === 0) {
      return (
        <div className="py-12 text-center">
          <Building2 className="h-8 w-8 text-slate-300 mx-auto mb-2" />
          <p className="text-xs font-bold text-slate-400">No plans</p>
        </div>
      );
    }

    const expandAll = () => {
      setCollapsedDepartments(new Set());
      setCollapsedMentors(new Set());
    };
    const collapseAll = () => {
      setCollapsedDepartments(new Set(deptGroups.map(g => g.department)));
      setCollapsedMentors(
        new Set(deptGroups.flatMap(g => g.mentors.map(m => `${g.department}::${m.mentorId}`)))
      );
    };

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-500">
            {deptGroups.length} department{deptGroups.length === 1 ? "" : "s"} · {plans.length} plan{plans.length === 1 ? "" : "s"}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={expandAll}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors"
            >
              Expand all
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors"
            >
              Collapse all
            </button>
          </div>
        </div>
        {deptGroups.map(group => (
          <DepartmentAccordion
            key={group.department}
            group={group}
            expanded={!collapsedDepartments.has(group.department)}
            onToggle={() => toggleCollapsed(setCollapsedDepartments, group.department)}
            isMentorExpanded={(mentorKey) => !collapsedMentors.has(mentorKey)}
            onToggleMentor={(mentorKey) => toggleCollapsed(setCollapsedMentors, mentorKey)}
            onViewPlan={onViewPlan}
            highlightedPlanId={highlightedPlanId}
          />
        ))}
      </div>
    );
  }

  if (mode === "single") {
    return (
      <SingleMentorArchive
        plans={plans}
        weekFilter={filterWeek}
        onViewPlan={onViewPlan}
        highlightedPlanId={highlightedPlanId}
      />
    );
  }

  // mode === "mentor"
  if (mentorGroups.length === 0) {
    return (
      <div className="py-12 text-center">
        <CalendarRange className="h-8 w-8 text-slate-300 mx-auto mb-2" />
        <p className="text-xs font-bold text-slate-400">No plans</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {mentorGroups.map(group => (
        <MentorAccordion
          key={group.mentorId}
          group={group}
          weekFilter={filterWeek}
          onViewPlan={onViewPlan}
          highlightedPlanId={highlightedPlanId}
        />
      ))}
    </div>
  );
};

export default MentorPlanAccordion;
