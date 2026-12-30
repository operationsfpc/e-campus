"use client";

import React, { useMemo, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatShortDate, type DailySessionTask } from "@/lib/weeklyPlanSchedule";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  Send,
  X,
} from "lucide-react";

export interface SubmitPlanPreviousRecord {
  id: string;
  week_number: number;
  start_date?: string;
  end_date?: string;
  status: "Draft" | "Submitted" | "Verified" | "Needs Revision" | string;
  verified_by?: string | null;
  sme_remarks?: string | null;
  cam_feedback?: string | null;
  session_plan?: string | DailySessionTask[];
}

export interface SubmitPlanModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  submitting: boolean;
  weekNumber: number;
  classGroup: string;
  subject: string;
  startDate?: string;
  endDate?: string;
  currentStatus: "Draft" | "Submitted" | "Verified" | "Needs Revision";
  tasks: DailySessionTask[];
  previousPlans: SubmitPlanPreviousRecord[];
  parseTasks: (raw?: string | DailySessionTask[]) => DailySessionTask[];
}

const isHolidayRow = (t: DailySessionTask) =>
  t.periodSlot === "Holiday" ||
  String(t.dayOrder || "").toLowerCase().includes("holiday");

const statusTone = (status: string) => {
  if (status === "Verified") return { dot: "bg-emerald-500", text: "text-emerald-700" };
  if (status === "Needs Revision") return { dot: "bg-rose-500", text: "text-rose-700" };
  if (status === "Submitted") return { dot: "bg-amber-500", text: "text-amber-700" };
  return { dot: "bg-slate-300", text: "text-slate-600" };
};

const formatDateSpan = (start?: string, end?: string) => {
  if (start && end) return `${formatShortDate(start)} – ${formatShortDate(end)}`;
  if (start) return formatShortDate(start);
  return "—";
};

export const SubmitPlanModal: React.FC<SubmitPlanModalProps> = ({
  open,
  onClose,
  onConfirm,
  submitting,
  weekNumber,
  classGroup,
  subject,
  startDate,
  endDate,
  currentStatus,
  tasks,
  previousPlans,
  parseTasks,
}) => {
  const [expandedWeekIds, setExpandedWeekIds] = useState<Set<string>>(() => new Set());

  const { teachingCount, filledCount, blankCount, holidayCount } = useMemo(() => {
    const holidays = tasks.filter(isHolidayRow).length;
    const teaching = tasks.filter((t) => !isHolidayRow(t));
    const filled = teaching.filter((t) => Boolean(t.topic && t.topic.trim())).length;
    return {
      teachingCount: teaching.length,
      filledCount: filled,
      blankCount: Math.max(0, teaching.length - filled),
      holidayCount: holidays,
    };
  }, [tasks]);

  const orderedPrevPlans = useMemo(
    () =>
      [...previousPlans]
        .filter((p) => p.week_number !== weekNumber)
        .sort((a, b) => b.week_number - a.week_number),
    [previousPlans, weekNumber]
  );

  const toggleExpanded = (key: string) => {
    setExpandedWeekIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (!open) return null;

  const isResubmit = currentStatus === "Needs Revision" || currentStatus === "Submitted";
  const heading = isResubmit ? `Re-submit Week ${weekNumber}` : `Submit Week ${weekNumber} to SME`;
  const confirmLabel = isResubmit ? `Confirm & Re-submit W${weekNumber}` : `Confirm & Submit W${weekNumber}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !submitting) onClose();
      }}
      ariaLabel={heading}
      overlayClassName="bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4"
      panelClassName="max-w-3xl max-h-[90dvh] bg-white rounded-2xl border border-slate-200 shadow-card p-0 space-y-0 flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h2 className="text-base font-bold tracking-tight text-slate-900 leading-tight">
            {heading}
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-semibold text-slate-700">{classGroup}</span>
            <span className="text-slate-300">·</span>
            <span>{subject}</span>
            {(startDate || endDate) && (
              <>
                <span className="text-slate-300">·</span>
                <span className="font-mono tabular-nums">{formatDateSpan(startDate, endDate)}</span>
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Close submission review"
          className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Hairline Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200 shrink-0">
        <div className="bg-slate-50/70 px-4 py-2">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">Topics</span>
          <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
            {filledCount}/{teachingCount}
          </span>
        </div>
        <div className="bg-slate-50/70 px-4 py-2">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">Blank</span>
          <span className={`font-mono tabular-nums text-sm font-bold ${blankCount > 0 ? "text-amber-700" : "text-slate-900"}`}>
            {blankCount}
          </span>
        </div>
        <div className="bg-slate-50/70 px-4 py-2">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">Holidays</span>
          <span className="font-mono tabular-nums text-sm font-bold text-slate-900">{holidayCount}</span>
        </div>
        <div className="bg-slate-50/70 px-4 py-2">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">Previous</span>
          <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
            {orderedPrevPlans.length} {orderedPrevPlans.length === 1 ? "week" : "weeks"}
          </span>
        </div>
      </div>

      {/* Blank-period inline warning (replaces native window.confirm) */}
      {blankCount > 0 && (
        <div className="px-5 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs text-amber-900 shrink-0" role="alert">
          <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
          <span>
            <strong className="font-semibold tabular-nums">{blankCount}</strong>{" "}
            {blankCount === 1 ? "period has" : "periods have"} no topic — SME will see &ldquo;No topic specified&rdquo;.
          </span>
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
        {/* Section 1: Current Week */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Week {weekNumber}
            </h3>
            <span className="text-[11px] font-medium text-slate-500 font-mono tabular-nums">
              {tasks.length} {tasks.length === 1 ? "row" : "rows"}
            </span>
          </div>

          <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <th className="py-2 px-3 w-28">Day</th>
                    <th className="py-2 px-3 w-36">Slot</th>
                    <th className="py-2 px-3">Topic</th>
                    <th className="py-2 px-3 w-28">Mode</th>
                    <th className="py-2 px-3 w-16 text-right">Link</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tasks.map((t, idx) => {
                    const holiday = isHolidayRow(t);
                    const hasTopic = Boolean(t.topic && t.topic.trim());
                    return (
                      <tr
                        key={idx}
                        className={
                          holiday
                            ? "bg-rose-50/40 text-rose-700"
                            : !hasTopic
                              ? "bg-amber-50/40"
                              : "bg-white"
                        }
                      >
                        <td className="py-2 px-3 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-700">
                          {t.date ? formatShortDate(t.date) : t.day || "—"}
                          {t.dayOrder && t.dayOrder !== "None" && !holiday ? (
                            <span className="text-slate-400"> · {t.dayOrder.replace(/^Day\s+/i, "D")}</span>
                          ) : null}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap text-[11px] font-medium text-slate-700">
                          {holiday ? "Holiday" : t.periodSlot || `Period ${idx + 1}`}
                        </td>
                        <td className="py-2 px-3">
                          {holiday ? (
                            <span className="text-[11px] italic text-rose-600">Holiday</span>
                          ) : hasTopic ? (
                            <span className="font-medium text-slate-900">{t.topic}</span>
                          ) : (
                            <span className="italic text-amber-800">No topic</span>
                          )}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap text-[11px] text-slate-600">
                          {holiday ? "—" : t.teachingMode || "Theory"}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {t.materialUrl ? (
                            <a
                              href={t.materialUrl}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-700 hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Section 2: Previous Weeks */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Previous Weeks
            </h3>
            <span className="text-[11px] font-medium text-slate-500 font-mono tabular-nums">
              {orderedPrevPlans.length}
            </span>
          </div>

          {orderedPrevPlans.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-xs text-slate-500">
              No previous weeks for this subject.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 overflow-hidden divide-y divide-slate-100 bg-white">
              {orderedPrevPlans.map((p) => {
                const key = p.id || `w-${p.week_number}`;
                const isOpen = expandedWeekIds.has(key);
                const pTasks = parseTasks(p.session_plan);
                const pTeaching = pTasks.filter((t) => !isHolidayRow(t));
                const pFilled = pTeaching.filter((t) => Boolean(t.topic && t.topic.trim())).length;
                const tone = statusTone(p.status);
                const note = p.sme_remarks || p.cam_feedback || (p.verified_by ? `by ${p.verified_by}` : "");

                return (
                  <div key={key}>
                    <button
                      type="button"
                      onClick={() => toggleExpanded(key)}
                      aria-expanded={isOpen}
                      className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-inset"
                    >
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      )}
                      <span className="font-mono tabular-nums text-xs font-bold text-slate-900 w-9 shrink-0">
                        W{p.week_number}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-600 w-32 shrink-0 hidden sm:inline">
                        {formatDateSpan(p.start_date, p.end_date)}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-700 w-14 shrink-0">
                        {pFilled}/{pTeaching.length}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 w-28">
                        <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${tone.dot}`} />
                        <span className={tone.text}>{p.status}</span>
                      </span>
                      <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden md:inline">
                        {note || "—"}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="bg-slate-50/70 border-t border-slate-100 px-4 py-2.5 space-y-1">
                        {pTasks.length === 0 ? (
                          <p className="text-[11px] italic text-slate-500">No periods recorded.</p>
                        ) : (
                          pTasks.map((pt, i) => (
                            <div key={i} className="flex items-start gap-2.5 text-[11px]">
                              <span className="font-mono tabular-nums text-slate-500 w-14 shrink-0">
                                {pt.date ? formatShortDate(pt.date) : `P${i + 1}`}
                              </span>
                              <span className="text-slate-500 w-28 shrink-0 truncate hidden sm:inline">
                                {isHolidayRow(pt) ? "Holiday" : pt.periodSlot || `Period ${i + 1}`}
                              </span>
                              <span className={pt.topic?.trim() ? "text-slate-800 font-medium" : "text-slate-400 italic"}>
                                {isHolidayRow(pt) ? "Holiday" : pt.topic?.trim() || "No topic"}
                              </span>
                            </div>
                          ))
                        )}
                        {(p.sme_remarks || p.cam_feedback) && (
                          <p className="pt-1.5 text-[11px] text-slate-600 italic border-t border-slate-200/70">
                            &ldquo;{p.sme_remarks || p.cam_feedback}&rdquo;
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Footer */}
      <div className="px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-end gap-2 shrink-0">
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          className="h-9 px-4 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
        >
          Cancel
        </button>
        <Button
          type="button"
          variant="brand"
          disabled={submitting}
          onClick={() => void onConfirm()}
          className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition inline-flex items-center gap-1.5 border-0 disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Submitting…</span>
            </>
          ) : (
            <>
              <Send className="h-3.5 w-3.5" />
              <span>{confirmLabel}</span>
            </>
          )}
        </Button>
      </div>
    </Dialog>
  );
};

export default SubmitPlanModal;
