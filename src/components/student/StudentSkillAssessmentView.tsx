"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ExternalLink, FileSpreadsheet, Loader2, Search } from "lucide-react";
import { apiFetch } from "@/lib/apiFetch";
import { qk } from "@/lib/queryKeys";

interface StudentSkillAssessmentRow {
  id: string;
  subject: string;
  week_number: number | null;
  test_name: string;
  test_start_date: string | null;
  test_link: string | null;
  candidate_score: number | null;
  updated_at: string | null;
}

export interface StudentSkillAssessmentViewProps {
  collegeId?: string;
  studentId?: string;
}

export const StudentSkillAssessmentView: React.FC<StudentSkillAssessmentViewProps> = ({
  collegeId = "",
  studentId = "",
}) => {
  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("all");

  const query = useQuery({
    queryKey: [...qk.skillAssessments(collegeId || "self", "all", "all", "all", "all"), studentId || "me"],
    enabled: Boolean(studentId),
    queryFn: async () => {
      const qs = collegeId ? `?collegeId=${encodeURIComponent(collegeId)}` : "";
      const res = await apiFetch(`/api/skill-assessments${qs}`);
      if (!res?.success) throw new Error(res?.message || "Failed to load skill assessments.");
      return (res.assessments || []) as StudentSkillAssessmentRow[];
    },
  });

  const rows = query.data ?? [];
  const subjects = useMemo(
    () => Array.from(new Set(rows.map((r) => (r.subject || "").trim()).filter(Boolean))).sort(),
    [rows]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (subjectFilter !== "all" && r.subject !== subjectFilter) return false;
      if (!q) return true;
      return (
        String(r.test_name || "").toLowerCase().includes(q) ||
        String(r.subject || "").toLowerCase().includes(q)
      );
    });
  }, [rows, search, subjectFilter]);

  const scored = filtered.filter((r) => r.candidate_score !== null && r.candidate_score !== undefined);
  const avgScore =
    scored.length > 0
      ? (scored.reduce((s, r) => s + Number(r.candidate_score), 0) / scored.length).toFixed(2)
      : "—";

  return (
    <div className="space-y-5 animate-fadeIn font-sans">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
        <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-card">
          <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider block">
            Assessments
          </span>
          <div className="text-xl font-black text-slate-900 mt-1">{filtered.length}</div>
        </div>
        <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-card">
          <span className="text-[11px] text-emerald-700 font-bold uppercase tracking-wider block">
            Scored
          </span>
          <div className="text-xl font-black text-emerald-900 mt-1">{scored.length}</div>
        </div>
        <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-card col-span-2 sm:col-span-1">
          <span className="text-[11px] text-amber-700 font-bold uppercase tracking-wider block">
            Average Score
          </span>
          <div className="text-xl font-black text-slate-900 mt-1">{avgScore}</div>
        </div>
      </div>

      <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search test name or subject..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-white font-medium text-slate-800 focus:outline-none focus:border-amber-500"
            />
          </div>
          {subjects.length > 0 && (
            <select
              aria-label="Filter by subject"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white font-bold text-slate-700 cursor-pointer focus:outline-none focus:border-amber-500"
            >
              <option value="all">All Subjects</option>
              {subjects.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          )}
        </div>

        {query.isLoading ? (
          <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
            <span className="text-xs font-medium">Loading your skill assessments...</span>
          </div>
        ) : query.isError ? (
          <div className="py-6 px-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{(query.error as Error)?.message || "Could not load assessments."}</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center bg-slate-50/70 border border-dashed border-slate-200 rounded-xl space-y-2">
            <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-xs font-bold text-slate-700">No skill assessments recorded yet</p>
            <p className="text-[11px] text-slate-500">
              Your upcoming test links and scores will appear here once uploaded by your mentor.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs min-w-[680px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px]">
                <tr>
                  <th className="p-3 w-[52px] text-center">S.No</th>
                  <th className="p-3">Test Name</th>
                  <th className="p-3">Subject</th>
                  <th className="p-3">Test Start Date</th>
                  <th className="p-3 text-center">Test Link</th>
                  <th className="p-3 text-center">Candidate Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-slate-50/60">
                    <td className="p-3 text-center font-bold text-slate-500">{idx + 1}</td>
                    <td className="p-3 font-bold text-slate-900">{row.test_name}</td>
                    <td className="p-3 font-semibold text-slate-700">
                      {row.subject}
                      {row.week_number ? (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                          W{row.week_number}
                        </span>
                      ) : null}
                    </td>
                    <td className="p-3 font-mono text-slate-600">{row.test_start_date || "—"}</td>
                    <td className="p-3 text-center">
                      {row.test_link ? (
                        <a
                          href={row.test_link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 hover:underline"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open Test</span>
                        </a>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      {row.candidate_score !== null && row.candidate_score !== undefined ? (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-black">
                          {row.candidate_score}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">Pending</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
