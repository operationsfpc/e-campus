"use client";

import React, { useMemo, useState } from "react";
import type { WeeklyPlanRecord } from "@/components/WeeklyPlanStudio";
import { parseSessionPlan } from "@/components/WeeklyPlanStudio";
import { groupSessionTasksByDay, formatShortDate, computeWeekWrap, formatWeekDateRange } from "@/lib/weeklyPlanSchedule";
import {
  CalendarRange,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Send,
  FileText,
  Users,
  BookOpen,
  Clock3,
  ExternalLink,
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

export interface MentorPlanAccordionProps {
  plans: WeeklyPlanRecord[];
  /** Called when user clicks a plan to view details */
  onViewPlan?: (plan: WeeklyPlanRecord) => void;
  /** Optional filter: only show plans for this week */
  filterWeek?: number | null;
}

/* ─── Status Badge ─── */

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

/* ─── Week Row (inside mentor accordion) ─── */

const WeekRow: React.FC<{
  week: WeekGroup;
  onViewPlan?: (plan: WeeklyPlanRecord) => void;
}> = ({ week, onViewPlan }) => {
  const [expanded, setExpanded] = useState(false);
  const dateLabel = week.startDate && week.endDate
    ? formatWeekDateRange(week.startDate, week.endDate)
    : "No dates";

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden">
      {/* Week header — clickable */}
      <button
        type="button"
        onClick={() => setExpanded(e => !e)}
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
        <div className="flex items-center gap-1.5 shrink-0">
          {week.plans.map((p, i) => <StatusBadge key={i} status={p.status} />)}
        </div>
      </button>

      {/* Expanded content — plan cards */}
      {expanded && (
        <div className="px-4 py-3 space-y-2.5 bg-white">
          {week.plans.map((plan) => {
            const tasks = parseSessionPlan(plan.session_plan);
            const groups = groupSessionTasksByDay(tasks);
            const wrap = computeWeekWrap(groups);
            const filled = tasks.filter(t => t.topic?.trim()).length;

            return (
              <div key={plan.id} className="border border-slate-100 rounded-lg p-3 hover:border-slate-200 transition-colors">
                {/* Plan header */}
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

                {/* Compact stats */}
                <div className="flex items-center gap-3 text-[10px] font-semibold text-slate-500">
                  <span>{filled}/{tasks.length} periods</span>
                  <span className="text-emerald-600">{wrap.conducted} done</span>
                  {wrap.pending > 0 && <span className="text-amber-600">{wrap.pending} pending</span>}
                  {plan.verified_by && plan.status === "Verified" && (
                    <span className="text-emerald-600">by {plan.verified_by}</span>
                  )}
                </div>

                {/* SME remarks if any */}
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

/* ─── Mentor Accordion ─── */

const MentorAccordion: React.FC<{
  group: MentorGroup;
  weekFilter: number | null;
  onViewPlan?: (plan: WeeklyPlanRecord) => void;
}> = ({ group, weekFilter, onViewPlan }) => {
  const [expanded, setExpanded] = useState(true); // mentors start expanded

  // Group plans by week number
  const weekGroups = useMemo(() => {
    const filtered = weekFilter
      ? group.plans.filter(p => Number(p.week_number) === weekFilter)
      : group.plans;

    const map = new Map<number, WeekGroup>();
    for (const p of filtered) {
      const w = Number(p.week_number);
      if (!map.has(w)) {
        map.set(w, { weekNumber: w, startDate: p.start_date, endDate: p.end_date, plans: [] });
      }
      const g = map.get(w)!;
      g.plans.push(p);
      // Use earliest start / latest end
      if (p.start_date && (!g.startDate || p.start_date < g.startDate)) g.startDate = p.start_date;
      if (p.end_date && (!g.endDate || p.end_date > g.endDate)) g.endDate = p.end_date;
    }
    return Array.from(map.values()).sort((a, b) => a.weekNumber - b.weekNumber);
  }, [group.plans, weekFilter]);

  // Aggregate stats
  const totalPlans = weekGroups.reduce((sum, g) => sum + g.plans.length, 0);
  const verifiedCount = group.plans.filter(p => p.status === "Verified").length;
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    group.plans.forEach(p => { counts[p.status] = (counts[p.status] || 0) + 1; });
    return counts;
  }, [group.plans]);

  return (
    <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
      {/* Mentor header — clickable */}
      <button
        type="button"
        onClick={() => setExpanded(e => !e)}
        className="w-full flex items-center justify-between px-5 py-3.5 bg-white hover:bg-slate-50/70 transition-colors cursor-pointer text-left"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-zinc-900 text-amber-400 flex items-center justify-center shrink-0">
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
              {verifiedCount > 0 && (
                <>
                  <span>·</span>
                  <span className="text-emerald-600">{verifiedCount} verified</span>
                </>
              )}
            </div>
          </div>
        </div>
        {/* Status pills */}
        <div className="flex items-center gap-1.5 shrink-0">
          {Object.entries(statusCounts).map(([status, count]) => (
            <span key={status} className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
              status === "Verified" ? "bg-emerald-100 text-emerald-800" :
              status === "Submitted" ? "bg-amber-100 text-amber-800" :
              status === "Needs Revision" ? "bg-rose-100 text-rose-800" :
              "bg-slate-100 text-slate-600"
            }`}>
              {count} {status}
            </span>
          ))}
        </div>
      </button>

      {/* Expanded — week rows */}
      {expanded && (
        <div className="px-4 pb-4 pt-1 space-y-2 bg-slate-50/30">
          {weekGroups.length === 0 ? (
            <div className="py-6 text-center text-xs font-medium text-slate-400 italic">
              No plans for the selected week.
            </div>
          ) : (
            weekGroups.map(wg => (
              <WeekRow key={wg.weekNumber} week={wg} onViewPlan={onViewPlan} />
            ))
          )}
        </div>
      )}
    </div>
  );
};

/* ─── Main Export ─── */

export const MentorPlanAccordion: React.FC<MentorPlanAccordionProps> = ({
  plans,
  onViewPlan,
  filterWeek = null,
}) => {
  // Group plans by mentor
  const mentorGroups = useMemo(() => {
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
    // Sort mentors by name
    return Array.from(map.values()).sort((a, b) => a.mentorName.localeCompare(b.mentorName));
  }, [plans]);

  if (mentorGroups.length === 0) {
    return (
      <div className="py-12 text-center">
        <CalendarRange className="h-8 w-8 text-slate-300 mx-auto mb-2" />
        <p className="text-xs font-bold text-slate-400">No weekly plans found</p>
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
        />
      ))}
    </div>
  );
};

export default MentorPlanAccordion;