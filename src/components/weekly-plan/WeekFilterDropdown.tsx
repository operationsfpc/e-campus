"use client";

import React from "react";
import { CalendarDays } from "lucide-react";

export interface WeekOption {
  weekNumber: number;
  startDate?: string;
  endDate?: string;
  planCount: number;
  isCurrent: boolean;
}

export interface WeekFilterDropdownProps {
  weeks: WeekOption[];
  value: string; // "all" or week number as string
  onChange: (value: string) => void;
  label?: string;
}

function formatDateRange(start?: string, end?: string): string {
  if (!start || !end) return "";
  try {
    const s = new Date(start + "T00:00:00");
    const e = new Date(end + "T00:00:00");
    const sM = s.toLocaleString("default", { month: "short" });
    const eM = e.toLocaleString("default", { month: "short" });
    if (sM === eM) return `${sM} ${s.getDate()}–${e.getDate()}`;
    return `${sM} ${s.getDate()} – ${eM} ${e.getDate()}`;
  } catch {
    return `${start} to ${end}`;
  }
}

export const WeekFilterDropdown: React.FC<WeekFilterDropdownProps> = ({
  weeks,
  value,
  onChange,
  label = "Week",
}) => {
  const currentWeek = weeks.find(w => w.isCurrent);

  return (
    <div className="flex items-center gap-2">
      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
        <CalendarDays className="h-3 w-3" />
        {label}
      </label>
      <select
        aria-label="Academic Week Filter"
        value={value}
        onChange={e => onChange(e.target.value)}
        className="min-w-[200px] px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 cursor-pointer shadow-xs"
      >
        <option value="all">All Weeks ({weeks.reduce((s, w) => s + w.planCount, 0)} plans)</option>
        {weeks.map(w => {
          const dateLabel = w.startDate && w.endDate ? ` (${formatDateRange(w.startDate, w.endDate)})` : "";
          const currentLabel = w.isCurrent ? " ← current" : "";
          return (
            <option key={w.weekNumber} value={String(w.weekNumber)}>
              Week {w.weekNumber}{dateLabel} — {w.planCount} plan{w.planCount === 1 ? "" : "s"}{currentLabel}
            </option>
          );
        })}
      </select>
      {currentWeek && (
        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
          Today: Week {currentWeek.weekNumber}
        </span>
      )}
    </div>
  );
};

export default WeekFilterDropdown;