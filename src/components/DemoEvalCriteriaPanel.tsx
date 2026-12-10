"use client";

import React, { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/queryKeys";
import { apiFetch } from "@/lib/apiFetch";
import { evaluateThresholdRule } from "@/lib/demoScoring";
import { Panel } from "./Panel";
import {
  CheckSquare,
  Target,
  Pencil,
  Trash2,
  Lock,
} from "lucide-react";

/**
 * Phase C (Demo Workflow Redesign): per-department CRUD for demo evaluation
 * criteria. Rendered as the "Evaluation Criteria" tab in SMEDashboard.
 *
 * Criteria types:
 *  - checkbox   → SME manually ticks/leaves unticked at evaluation time
 *  - score_rule → auto-evaluated against the final marks (threshold on `scale`)
 */

export interface DemoEvalCriterion {
  id: string;
  department: string;
  label: string;
  type: "checkbox" | "score_rule";
  threshold?: number | null;
  scale?: number | null;
  is_system?: number;
  is_active?: number;
  sort_order?: number;
}

export interface ChecklistEntry {
  criterionId: string;
  label: string;
  type: "checkbox" | "score_rule";
  met: boolean;
}

/** Fetch active criteria for a department, seeding defaults only when none exist. */
export async function fetchCriteriaForDepartment(department: string): Promise<DemoEvalCriterion[]> {
  if (!department) return [];
  const getCriteria = async (): Promise<DemoEvalCriterion[]> => {
    const json = await apiFetch<any>(`/api/demo-eval-criteria?department=${encodeURIComponent(department)}`);
    return json.success ? (json.criteria || []) : [];
  };

  try {
    const existing = await getCriteria();
    if (existing.length > 0) return existing;

    await apiFetch("/api/demo-eval-criteria", {
      method: "POST",
      body: { action: "seed", department }
    });
    return await getCriteria();
  } catch (_) {
    return [];
  }
}

/**
 * Checklist block rendered inside the SME evaluation modal.
 * checkbox rows are manually ticked; score_rule rows auto-evaluate from `marks`.
 */
export function EvaluationChecklist({
  department,
  marks,
  totalMaxMarks = 100,
  entries,
  onChange
}: {
  department: string;
  marks: number;
  totalMaxMarks?: number;
  entries: ChecklistEntry[];
  onChange: (next: ChecklistEntry[]) => void;
}) {
  const [criteria, setCriteria] = useState<DemoEvalCriterion[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchCriteriaForDepartment(department).then((rows) => {
      if (cancelled) return;
      setCriteria(rows);
      // Initialise entries preserving existing ticks, adding new criteria, dropping removed ones
      onChange(
        rows.map((c) => {
          const prev = entries.find((e) => e.criterionId === c.id);
          if (c.type === "score_rule") {
            const threshold = c.threshold ?? 0;
            const scale = c.scale ?? 5;
            const { met } = evaluateThresholdRule(marks, totalMaxMarks, threshold, scale);
            return { criterionId: c.id, label: c.label, type: c.type, met };
          }
          return { criterionId: c.id, label: c.label, type: c.type, met: prev?.met ?? false };
        })
      );
      setLoading(false);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [department]);

  // Live score_rule re-evaluation as marks or totalMaxMarks change
  useEffect(() => {
    if (criteria.length === 0) return;
    const next = criteria.map((c) => {
      const prev = entries.find((e) => e.criterionId === c.id);
      if (c.type === "score_rule") {
        const threshold = c.threshold ?? 0;
        const scale = c.scale ?? 5;
        const { met } = evaluateThresholdRule(marks, totalMaxMarks, threshold, scale);
        return { criterionId: c.id, label: c.label, type: c.type, met };
      }
      return prev || { criterionId: c.id, label: c.label, type: c.type, met: false };
    });
    const changed = JSON.stringify(next) !== JSON.stringify(entries);
    if (changed) onChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marks, totalMaxMarks, criteria]);

  if (loading) {
    return (
      <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-100 dark:border-slate-800 text-[10px] font-bold text-slate-400 text-center">
        Loading compliance criteria for {department}…
      </div>
    );
  }

  if (criteria.length === 0) return null;

  return (
    <div className="space-y-2 p-3.5 bg-indigo-600/5 dark:bg-indigo-600/10 rounded-xl border border-indigo-600/20 dark:border-indigo-600/30">
      <span className="text-[9.5px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider block mb-2">
        Compliance Checklist — {department} (unmet items escalate to KAM / CM)
      </span>
      {entries.map((entry) => {
        const criterionMeta = criteria.find((c) => c.id === entry.criterionId);
        const scale = criterionMeta?.scale ?? 5;
        const threshold = criterionMeta?.threshold ?? 3.5;
        const { scaledScore } =
          entry.type === "score_rule"
            ? evaluateThresholdRule(marks, totalMaxMarks, threshold, scale)
            : { scaledScore: 0 };

        return (
          <div key={entry.criterionId} className="flex items-center justify-between gap-3">
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex-1 flex items-center gap-2">
              {entry.type === "checkbox" ? (
                <input
                  type="checkbox"
                  checked={entry.met}
                  onChange={(e) =>
                    onChange(entries.map((x) => x.criterionId === entry.criterionId ? { ...x, met: e.target.checked } : x))
                  }
                  className="h-4 w-4 rounded accent-indigo-600 cursor-pointer"
                />
              ) : (
                <Target className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              )}
              <span>
                {entry.label}
                {entry.type === "score_rule" && (
                  <span className="ml-1.5 text-[10px] font-extrabold text-slate-500 dark:text-slate-400">
                    (&gt;= {threshold}/{scale})
                  </span>
                )}
              </span>
            </label>
            {entry.type === "score_rule" && (
              <span
                className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase ${
                  entry.met
                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900"
                    : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-900"
                }`}
              >
                {scaledScore}/{scale} {entry.met ? "Pass" : "Fail"}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Full criteria manager: department picker + CRUD list. Used as the SME
 * "Evaluation Criteria" tab.
 */
export function DemoEvalCriteriaPanel({
  departments,
  smeName
}: {
  departments: string[];
  smeName?: string;
}) {
  const queryClient = useQueryClient();
  const visibleDepartments = ["General"];
  const [selectedDept, setSelectedDept] = useState<string>(visibleDepartments[0]);
  const criteriaQuery = useQuery({
    queryKey: qk.demoCriteria(selectedDept),
    enabled: !!selectedDept,
    queryFn: () => fetchCriteriaForDepartment(selectedDept),
  });
  const criteria = criteriaQuery.data || [];
  const loading = criteriaQuery.isFetching;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editThreshold, setEditThreshold] = useState<string>("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (departments.length > 0 && selectedDept !== "General") {
      setSelectedDept("General");
    }
  }, [departments, selectedDept]);

  const load = (dept: string) =>
    queryClient.invalidateQueries({ queryKey: qk.demoCriteria(dept) });

  const callApi = async (payload: any) => {
    setBusy(true);
    try {
      await apiFetch("/api/demo-eval-criteria", {
        method: "POST",
        body: { ...payload, createdBy: smeName, updatedBy: smeName, deletedBy: smeName }
      });
      await load(selectedDept);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title="EVALUATION CRITERIA"
    >
      <div className="space-y-5">
        {/* Department selector */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Department:</span>
          {visibleDepartments.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setSelectedDept(d)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                selectedDept === d
                  ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-600/20"
                  : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-bold"
              }`}
            >
              {d}
            </button>
          ))}
        </div>

        {/* Fixed system criteria note */}
        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 rounded-xl text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 flex items-start gap-2.5">
          <Lock className="h-4 w-4 shrink-0 mt-0.5 text-slate-400" />
          <span>
            The five mandatory compliance checks (tracker sheet, weekly plan, demo-per-plan, mark threshold, mentor certification program) are fixed system criteria and cannot be edited or deleted.
          </span>
        </div>

        {/* Criteria list */}
        {loading ? (
          <div className="py-8 text-center text-xs font-bold text-slate-400 italic">Loading criteria…</div>
        ) : criteria.length === 0 ? (
          <div className="py-8 text-center text-xs font-bold text-slate-400 italic bg-white dark:bg-[var(--surface-1)] border border-slate-100 dark:border-slate-800 rounded-2xl">
            No criteria configured for {selectedDept} yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {criteria.map((c) => (
              <div
                key={c.id}
                className={`p-3.5 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-3 transition-all ${
                  c.is_system === 1
                    ? "border-slate-200/60 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/20"
                    : "border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[var(--surface-1)] hover:border-indigo-600/40"
                }`}
              >
                {editingId === c.id ? (
                  <div className="flex-1 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                    />
                    {c.type === "score_rule" && (
                      <input
                        type="number"
                        step="0.1"
                        value={editThreshold}
                        onChange={(e) => setEditThreshold(e.target.value)}
                        className="w-24 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-center"
                      />
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await callApi({
                          action: "update",
                          id: c.id,
                          label: editLabel.trim() || c.label,
                          threshold: c.type === "score_rule" ? parseFloat(editThreshold) : undefined
                        });
                        setEditingId(null);
                      }}
                      className="px-3 py-1.5 rounded-lg text-[10px] font-black bg-emerald-600 text-white cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1.5 rounded-lg text-[10px] font-black border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2.5 min-w-0">
                      {c.type === "checkbox" ? (
                        <CheckSquare className={`h-4 w-4 shrink-0 ${c.is_system === 1 ? "text-slate-400" : "text-indigo-600 dark:text-indigo-400"}`} />
                      ) : (
                        <Target className={`h-4 w-4 shrink-0 ${c.is_system === 1 ? "text-slate-400" : "text-violet-600"}`} />
                      )}
                      <span className={`text-xs font-black truncate ${c.is_system === 1 ? "text-slate-600 dark:text-slate-300" : "text-slate-900 dark:text-white"}`}>{c.label}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[8.5px] font-black uppercase shrink-0 ${
                          c.type === "checkbox"
                            ? "bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 border border-indigo-600/20"
                            : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900"
                        }`}>
                        {c.type === "checkbox" ? "Manual" : `≥ ${c.threshold}/${c.scale ?? 5}`}
                      </span>
                      {c.is_system === 1 && (
                        <span className="px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase shrink-0 bg-slate-200 dark:bg-slate-800 text-slate-500 border border-slate-300 dark:border-slate-700 flex items-center gap-0.5">
                          <Lock className="h-2.5 w-2.5" /> Fixed
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {c.is_system !== 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(c.id);
                              setEditLabel(c.label);
                              setEditThreshold(String(c.threshold ?? ""));
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-600/10 cursor-pointer transition-all"
                            title="Edit"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => callApi({ action: "delete", id: c.id })}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer transition-all disabled:opacity-50"
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
