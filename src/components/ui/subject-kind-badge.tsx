import React from "react";
import type { SubjectKindBadge, SubjectKindTone } from "@/lib/utils";

export const subjectKindToneClass: Record<SubjectKindTone, string> = {
  sky: "bg-amber-50 border-amber-200 text-amber-700",
  violet: "bg-emerald-50 border-emerald-200 text-emerald-700",
  teal: "bg-slate-100 border-slate-300 text-slate-700",
  slate: "bg-slate-50 border-slate-200 text-slate-600",
};

export interface SubjectKindBadgePillProps {
  kind: SubjectKindBadge | null | undefined;
  className?: string;
  /** `sm` = tight inline pill for dense timetable cells. */
  size?: "sm" | "md";
}

/**
 * Shared Theory / Lab / Skill / General pill. Keep this as the single source
 * of tone mapping so every schedule surface reads the same way.
 */
export function SubjectKindBadgePill({ kind, className = "", size = "md" }: SubjectKindBadgePillProps) {
  if (!kind) return null;
  const sizeClass = size === "sm" ? "px-1 py-0 text-[9px]" : "px-1.5 py-0.5 text-[10px]";
  return (
    <span
      className={`shrink-0 rounded border font-semibold uppercase tracking-wide ${sizeClass} ${subjectKindToneClass[kind.tone]} ${className}`.trim()}
      title={`Subject type: ${kind.label}`}
    >
      {kind.label}
    </span>
  );
}
