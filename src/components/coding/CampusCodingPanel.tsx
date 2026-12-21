"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiFetch";
import { AlertCircle, Code2, Eye, Loader2, RefreshCw, Search, Users } from "lucide-react";
import { CodingQuestionDrawer } from "./CodingQuestionDrawer";

export interface CampusCodingPanelProps {
  collegeId: string;
  collegeName?: string;
}

export const CampusCodingPanel: React.FC<CampusCodingPanelProps> = ({ collegeId, collegeName }) => {
  const [audience, setAudience] = useState<"students" | "mentors">("students");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [drawerTarget, setDrawerTarget] = useState<{
    type: "student" | "mentor";
    id: string;
    name: string;
  } | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["coding-stats-overview", collegeId, collegeName || ""],
    enabled: Boolean(collegeId),
    queryFn: async () => {
      const params = new URLSearchParams({ scope: "overview", collegeId });
      if (collegeName) params.set("collegeName", collegeName);
      return apiFetch<any>(`/api/coding-stats/details?${params.toString()}`);
    },
    staleTime: 2 * 60 * 1000,
  });

  const data = overviewQuery.data;
  const studentsList: any[] = data?.students || [];
  const mentorsList: any[] = data?.mentors || [];

  const classOptions = useMemo(() => {
    const set = new Set<string>();
    studentsList.forEach((s) => {
      if (s.classGroup) set.add(s.classGroup);
    });
    return Array.from(set).sort();
  }, [studentsList]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const source = audience === "students" ? studentsList : mentorsList;
    return source
      .filter((r) => {
        if (audience === "students" && classFilter !== "all" && r.classGroup !== classFilter) return false;
        if (q && !`${r.name} ${r.email} ${r.id} ${r.department || ""} ${r.classGroup || ""}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const scoreA = (a.leetcode?.solvedTotal || 0) + (a.hackerrank?.solved || 0);
        const scoreB = (b.leetcode?.solvedTotal || 0) + (b.hackerrank?.solved || 0);
        return scoreB - scoreA;
      });
  }, [audience, studentsList, mentorsList, search, classFilter]);

  const summary = useMemo(() => {
    const source = audience === "students" ? studentsList : mentorsList;
    let lcActive = 0, lcTotal = 0, hrActive = 0, hrTotal = 0;
    for (const r of source) {
      if (r.leetcode?.solvedTotal > 0) lcActive++;
      lcTotal += r.leetcode?.solvedTotal || 0;
      if (r.hackerrank?.solved > 0) hrActive++;
      hrTotal += r.hackerrank?.solved || 0;
    }
    return { total: source.length, lcActive, lcTotal, hrActive, hrTotal };
  }, [audience, studentsList, mentorsList]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700">
            <Code2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-black text-slate-900">LeetCode &amp; HackerRank Progress</h2>
            <p className="text-xs text-slate-500 font-medium">
              Question-level solved progress across students and mentors{collegeName ? ` · ${collegeName}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setAudience("students");
                setClassFilter("all");
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all inline-flex items-center gap-1.5 ${
                audience === "students" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Students ({studentsList.length})
            </button>
            <button
              type="button"
              onClick={() => setAudience("mentors")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all inline-flex items-center gap-1.5 ${
                audience === "mentors" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Mentors ({mentorsList.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => overviewQuery.refetch()}
            disabled={overviewQuery.isFetching}
            className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
            title="Refresh coding stats"
          >
            <RefreshCw className={`h-4 w-4 ${overviewQuery.isFetching ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {data?.configured === false || data?.unreachable ? (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <p className="font-bold">Coding analytics database unavailable</p>
            <p className="mt-0.5 text-amber-800">{data?.message || "Set HACKERRANK_LEETCODE_DB_URL in environment variables to enable live coding analytics."}</p>
          </div>
        </div>
      ) : null}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[10px] font-black uppercase text-slate-400">Active LC Solvers</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{summary.lcActive} <span className="text-xs font-bold text-slate-400">/ {summary.total}</span></div>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <div className="text-[10px] font-black uppercase text-amber-700">Total LC Solved</div>
          <div className="text-2xl font-black text-amber-900 mt-1">{summary.lcTotal.toLocaleString()}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[10px] font-black uppercase text-slate-400">Active HR Participants</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{summary.hrActive} <span className="text-xs font-bold text-slate-400">/ {summary.total}</span></div>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-4">
          <div className="text-[10px] font-black uppercase text-emerald-700">Total HR Qs Solved</div>
          <div className="text-2xl font-black text-emerald-900 mt-1">{summary.hrTotal.toLocaleString()}</div>
        </div>
      </div>

      {/* Filters + Table */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${audience}...`}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold focus:outline-none focus:border-amber-500"
            />
          </div>
          {audience === "students" && classOptions.length > 0 && (
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700"
              aria-label="Filter by class"
            >
              <option value="all">All Classes</option>
              {classOptions.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          )}
        </div>

        {overviewQuery.isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-amber-500" />
            <span>Loading coding progress…</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400 font-medium">No matching {audience} found.</div>
        ) : (
          <div className="overflow-x-auto max-h-[60vh]">
            <table className="w-full text-left text-xs border-collapse min-w-[720px]">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 uppercase text-[10px] font-black border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Name</th>
                  <th className="py-3 px-4">{audience === "students" ? "Class / Dept" : "Department"}</th>
                  <th className="py-3 px-4 text-center">LeetCode (E/M/H)</th>
                  <th className="py-3 px-4 text-center">HackerRank (Solved / Contests)</th>
                  <th className="py-3 px-4 text-right">Questions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{r.name}</div>
                      <div className="text-[10.5px] text-slate-400 font-mono">{r.email || r.id}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 font-semibold">
                      {audience === "students" ? (r.classGroup || r.department || "—") : (r.department || "—")}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {r.leetcode ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                          <span>{r.leetcode.solvedTotal}</span>
                          <span className="text-[10px] text-amber-700 font-mono">
                            ({r.leetcode.solvedEasy}/{r.leetcode.solvedMedium}/{r.leetcode.solvedHard})
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {r.hackerrank ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold">
                          <span>{r.hackerrank.solved}</span>
                          <span className="text-[10px] text-emerald-700 font-mono">
                            / {r.hackerrank.contestsCount} contest{r.hackerrank.contestsCount === 1 ? "" : "s"}
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setDrawerTarget({
                            type: audience === "students" ? "student" : "mentor",
                            id: r.id,
                            name: r.name,
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View Solved
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {drawerTarget && (
        <CodingQuestionDrawer
          open={Boolean(drawerTarget)}
          onClose={() => setDrawerTarget(null)}
          personType={drawerTarget.type}
          personId={drawerTarget.id}
          personName={drawerTarget.name}
          collegeId={collegeId}
        />
      )}
    </div>
  );
};
