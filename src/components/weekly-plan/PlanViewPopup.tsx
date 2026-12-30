"use client";

import React, { useMemo } from "react";
import { Dialog } from "@/components/ui/dialog";
import { parseSessionPlan } from "@/components/WeeklyPlanStudio";
import { groupSessionTasksByDay, formatShortDate, computeWeekWrap, type DailySessionTask, type DayGroup } from "@/lib/weeklyPlanSchedule";
import { useApp } from "@/context/AppContext";
import { findSlotForCohortSubject, parseCohort, resolveSubjectKindBadge } from "@/lib/utils";
import { SubjectKindBadgePill } from "@/components/ui/subject-kind-badge";
import type { WeeklyPlanRecord } from "@/components/WeeklyPlanStudio";
import {
  CalendarRange,
  X,
  Edit2,
  Download,
  CheckCircle2,
  AlertCircle,
  Clock3,
  Send,
  BookOpen,
  Users,
  Calendar,
  FileText,
  ExternalLink,
  Lock,
} from "lucide-react";

export interface PlanViewPopupProps {
  open: boolean;
  onClose: () => void;
  plan: WeeklyPlanRecord | null;
  /** Called when user clicks "Edit" — loads plan into the full editor */
  onEdit?: (plan: WeeklyPlanRecord) => void;
  /** Called when user clicks "Export" — downloads plan as xlsx */
  onExport?: (plan: WeeklyPlanRecord) => void;
  /** Plan reference token (WP-xxx) for display */
  planRef?: string;
}

/** Status badge styling shared across the popup */
const STATUS_STYLES: Record<string, { bg: string; text: string; border: string; icon: React.ReactNode }> = {
  Verified: {
    bg: "bg-emerald-50",
    text: "text-emerald-800",
    border: "border-emerald-200",
    icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />,
  },
  Submitted: {
    bg: "bg-amber-50",
    text: "text-amber-800",
    border: "border-amber-200",
    icon: <Send className="h-3.5 w-3.5 text-amber-600" />,
  },
  "Needs Revision": {
    bg: "bg-rose-50",
    text: "text-rose-800",
    border: "border-rose-200",
    icon: <AlertCircle className="h-3.5 w-3.5 text-rose-600" />,
  },
  Draft: {
    bg: "bg-slate-50",
    text: "text-slate-700",
    border: "border-slate-200",
    icon: <FileText className="h-3.5 w-3.5 text-slate-500" />,
  },
};

/** One day's worth of periods rendered as a compact read-only list */
const DaySection: React.FC<{ group: DayGroup }> = ({ group }) => {
  const isHoliday = group.isHoliday;
  return (
    <div className={`rounded-xl border overflow-hidden ${isHoliday ? "border-rose-200 bg-rose-50/30" : "border-slate-200 bg-white"}`}>
      {/* Day header */}
      <div className={`flex items-center justify-between px-3.5 py-2 border-b ${isHoliday ? "border-rose-200 bg-rose-50" : "border-slate-100 bg-slate-50/70"}`}>
        <div className="flex items-center gap-2">
          <span className={`text-xs font-black ${isHoliday ? "text-rose-700" : "text-slate-800"}`}>
            {group.day || "Unscheduled"}
          </span>
          {group.date && (
            <span className="text-[11px] font-mono tabular-nums font-medium text-slate-600 bg-white px-1.5 py-0.5 rounded border border-slate-200">
              {formatShortDate(group.date)}
            </span>
          )}
          {group.dayOrder && !isHoliday && (
            <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
              {group.dayOrder}
            </span>
          )}
          {isHoliday && (
            <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
              Holiday
            </span>
          )}
        </div>
        {!isHoliday && (
          <span className="text-[11px] font-semibold font-mono tabular-nums text-slate-500">
            {group.planned}/{group.tasks.length}
          </span>
        )}
      </div>

      {/* Periods */}
      {isHoliday ? (
        <div className="px-3.5 py-3 text-xs font-medium text-rose-600 italic">
          Holiday
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {group.tasks.map((task, idx) => (
            <div key={idx} className="px-3.5 py-2.5 flex items-start gap-2.5">
              {/* Period number */}
              <span className="inline-flex items-center justify-center h-5 w-6 rounded bg-amber-50 text-amber-800 font-mono tabular-nums font-bold text-[11px] border border-amber-200 shrink-0 mt-0.5">
                P{idx + 1}
              </span>
              {/* Content */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-mono tabular-nums font-medium text-slate-500">
                    {task.periodSlot || `Period ${idx + 1}`}
                  </span>
                  {task.teachingMode && (
                    <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                      {task.teachingMode}
                    </span>
                  )}
                  {task.conductedStatus === "Completed" && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" /> Done
                    </span>
                  )}
                </div>
                <p className={`text-xs font-semibold mt-0.5 ${task.topic ? "text-slate-800" : "text-slate-400 italic"}`}>
                  {task.topic || "No topic"}
                </p>
                {task.objectives && (
                  <p className="text-[11px] text-slate-500 font-medium mt-0.5 line-clamp-2">
                    {task.objectives}
                  </p>
                )}
                {task.materialUrl && (
                  <a
                    href={task.materialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 hover:text-amber-900 mt-1"
                  >
                    <ExternalLink className="h-3 w-3" /> Material
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const PlanViewPopup: React.FC<PlanViewPopupProps> = ({
  open,
  onClose,
  plan,
  onEdit,
  onExport,
  planRef,
}) => {
  // Parse session plan and group by day
  const { tasks, dayGroups, wrap } = useMemo(() => {
    if (!plan) return { tasks: [], dayGroups: [], wrap: computeWeekWrap([]) };
    const parsed = parseSessionPlan(plan.session_plan);
    const groups = groupSessionTasksByDay(parsed);
    const w = computeWeekWrap(groups);
    return { tasks: parsed, dayGroups: groups, wrap: w };
  }, [plan]);

  const { slots, subjectsList, coursesList } = useApp();

  if (!open || !plan) return null;

  const statusStyle = STATUS_STYLES[plan.status] || STATUS_STYLES.Draft;
  const filledCount = tasks.filter(t => t.topic && t.topic.trim().length > 0).length;
  const cohort = parseCohort(plan.class_group || "");
  const planSlot = findSlotForCohortSubject(slots, plan.subject, plan.class_group, coursesList, subjectsList);
  const planSubjectKind = resolveSubjectKindBadge(
    plan.subject,
    planSlot || {
      department: cohort.courseName,
      semester: cohort.semester ? `Semester ${cohort.semester}` : "",
    },
    subjectsList
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      ariaLabel={`Weekly Plan — Week ${plan.week_number} — ${plan.subject}`}
      overlayClassName="bg-slate-950/60 backdrop-blur-sm animate-fadeIn"
      panelClassName="max-w-3xl max-h-[90dvh] p-0 space-y-0 overflow-hidden flex flex-col rounded-2xl animate-scaleUp"
    >
      {/* ─── Header ─── */}
      <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex items-start justify-between gap-3 shrink-0">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-slate-900 text-amber-400 border border-amber-500/30 flex items-center justify-center shrink-0 shadow-xs">
            <CalendarRange className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-black text-slate-900">
                Week {plan.week_number} — {plan.subject}
              </h2>
              <SubjectKindBadgePill kind={planSubjectKind} className="text-[11px] font-bold" />
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}>
                {statusStyle.icon}
                {plan.status}
              </span>
            </div>
            <div className="flex items-center gap-3 flex-wrap mt-1 text-[11px] font-medium text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Users className="h-3 w-3" /> {plan.class_group}
              </span>
              {plan.start_date && plan.end_date && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3" /> {plan.start_date} → {plan.end_date}
                </span>
              )}
              {plan.mentor_name && (
                <span className="inline-flex items-center gap-1">
                  <BookOpen className="h-3 w-3" /> {plan.mentor_name}
                </span>
              )}
              {plan.status === "Verified" && plan.verified_by && (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                  <CheckCircle2 className="h-3 w-3" /> Approved by {plan.verified_by}
                </span>
              )}
            </div>
            {planRef && (
              <p className="text-[11px] font-mono font-semibold text-slate-500 mt-1">
                Ref: {planRef}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close plan view"
          className="h-9 w-9 min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* ─── Hairline Summary Strip ─── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200 shrink-0">
        <div className="bg-white px-4 py-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Planned</div>
          <div className="font-mono tabular-nums text-sm font-bold text-slate-900">{wrap.planned}</div>
        </div>
        <div className="bg-white px-4 py-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Conducted</div>
          <div className="font-mono tabular-nums text-sm font-bold text-emerald-700">{wrap.conducted}</div>
        </div>
        <div className="bg-white px-4 py-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Pending</div>
          <div className="font-mono tabular-nums text-sm font-bold text-amber-700">{wrap.pending}</div>
        </div>
        <div className="bg-white px-4 py-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Topics</div>
          <div className="font-mono tabular-nums text-sm font-bold text-slate-900">{filledCount}/{tasks.length}</div>
        </div>
      </div>

      {/* ─── SME Remarks (if any) ─── */}
      {(plan.sme_remarks || plan.cam_feedback) && (
        <div className="px-5 py-3 border-b border-slate-100 bg-amber-50/40 shrink-0">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs">
              <span className="font-black text-amber-900 uppercase">SME Feedback: </span>
              <span className="text-amber-800 font-medium italic">
                &ldquo;{plan.sme_remarks || plan.cam_feedback}&rdquo;
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ─── Skill Verdict (if any) ─── */}
      {plan.skill_verdict && plan.skill_verdict.verdict !== "pending" && (
        <div className="px-5 py-3 border-b border-slate-100 bg-white shrink-0">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-black text-slate-700 uppercase">Skill Verdict: </span>
            <span className={`font-black uppercase ${
              plan.skill_verdict.verdict === "cleared" ? "text-emerald-700" :
              plan.skill_verdict.verdict === "not_cleared" ? "text-rose-700" : "text-amber-700"
            }`}>
              {plan.skill_verdict.verdict}
            </span>
            {plan.skill_verdict.score != null && (
              <span className="text-slate-600 font-semibold">— Score: {plan.skill_verdict.score}</span>
            )}
          </div>
          {plan.skill_verdict.remarks && (
            <p className="text-[11px] text-slate-600 font-medium italic mt-1">
              &ldquo;{plan.skill_verdict.remarks}&rdquo;
            </p>
          )}
        </div>
      )}

      {/* ─── Day-wise Schedule (scrollable) ─── */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 min-h-0">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <Clock3 className="h-3.5 w-3.5" />
          Schedule
        </h3>
        {dayGroups.length === 0 ? (
          <div className="py-8 text-center text-xs font-medium text-slate-400 italic">
            No periods configured.
          </div>
        ) : (
          dayGroups.map((group, idx) => (
            <DaySection key={group.key || idx} group={group} />
          ))
        )}
      </div>

      {/* ─── Submission History (collapsible) ─── */}
      {plan.review_history && plan.review_history.length > 0 && (
        <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 shrink-0">
          <details className="group">
            <summary className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 cursor-pointer hover:text-slate-700 transition-colors">
              <Clock3 className="h-3.5 w-3.5" />
              History ({plan.review_history.length})
            </summary>
            <div className="mt-2 space-y-1.5">
              {plan.review_history.map((entry, i) => {
                const isVerified = String(entry.status || "").toLowerCase() === "verified";
                return (
                  <div
                    key={entry.id || i}
                    className={`flex items-start gap-2 p-2 rounded-lg border text-[11px] ${
                      isVerified ? "bg-emerald-50 border-emerald-100" : "bg-rose-50 border-rose-100"
                    }`}
                  >
                    <div className={`h-4 w-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                      isVerified ? "bg-emerald-200 text-emerald-700" : "bg-rose-200 text-rose-700"
                    }`}>
                      {isVerified ? <CheckCircle2 className="h-2.5 w-2.5" /> : <AlertCircle className="h-2.5 w-2.5" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-semibold ${isVerified ? "text-emerald-800" : "text-rose-800"}`}>
                          {entry.status}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                          {entry.created_at ? String(entry.created_at).replace("T", " ").split(".")[0] : ""}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500">by {entry.actor_name || "Reviewer"}</span>
                      {entry.remarks && (
                        <p className="text-[11px] text-slate-600 mt-0.5 italic line-clamp-2">&ldquo;{entry.remarks}&rdquo;</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </details>
        </div>
      )}

      {/* ─── Footer Actions ─── */}
      <div className="px-5 py-3.5 border-t border-slate-100 bg-white flex items-center justify-between gap-3 shrink-0">
        <div className="text-[11px] text-slate-500 font-medium font-mono tabular-nums">
          {plan.status === "Verified" ? (
            <span className="inline-flex items-center gap-1 text-slate-600 font-sans font-semibold">
              <Lock className="h-3 w-3" /> Read-only
            </span>
          ) : plan.status === "Needs Revision" ? (
            <span className="inline-flex items-center gap-1 text-rose-700 font-sans font-semibold">
              <AlertCircle className="h-3 w-3" /> Revision required
            </span>
          ) : (
            <span>{filledCount}/{tasks.length} topics</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {onExport && tasks.length > 0 && (
            <button
              type="button"
              onClick={() => onExport(plan)}
              className="px-3 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3 w-3" />
              Export
            </button>
          )}
          {onEdit && plan.status !== "Verified" && (
            <button
              type="button"
              onClick={() => onEdit(plan)}
              className="px-4 py-1.5 min-h-[36px] rounded-lg text-[11px] font-black text-white bg-slate-900 hover:bg-slate-800 shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Edit2 className="h-3 w-3" />
              Edit Plan
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
};

export default PlanViewPopup;