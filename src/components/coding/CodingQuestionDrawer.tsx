"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/apiFetch";
import { AlertCircle, CheckCircle2, Code2, ExternalLink, Loader2, Search, Trophy, X } from "lucide-react";

export interface CodingQuestionDrawerProps {
  open: boolean;
  onClose: () => void;
  personType: "student" | "mentor";
  personId: string;
  personName: string;
  collegeId?: string;
}

export const CodingQuestionDrawer: React.FC<CodingQuestionDrawerProps> = ({
  open,
  onClose,
  personType,
  personId,
  personName,
  collegeId,
}) => {
  const [tab, setTab] = useState<"leetcode" | "hackerrank">("leetcode");
  const [search, setSearch] = useState("");
  const [lcDiff, setLcDiff] = useState<"all" | "Easy" | "Medium" | "Hard">("all");
  const [lcTopic, setLcTopic] = useState("all");
  const [hrStatus, setHrStatus] = useState<"all" | "solved" | "attempted">("all");
  const [hrContest, setHrContest] = useState("all");

  const query = useQuery({
    queryKey: ["coding-stats-details", personType, personId, collegeId || ""],
    enabled: open && Boolean(personId),
    queryFn: async () => {
      const params = new URLSearchParams({
        scope: "detail",
        personType,
        id: personId,
      });
      if (collegeId) params.set("collegeId", collegeId);
      return apiFetch<any>(`/api/coding-stats/details?${params.toString()}`);
    },
    staleTime: 2 * 60 * 1000,
  });

  const data = query.data;
  const lc = data?.leetcode || { problems: [], monthlyActivity: [] };
  const hr = data?.hackerrank || { questions: [], contests: [] };

  const lcTopics = useMemo<string[]>(() => {
    const s = new Set<string>();
    (lc.problems || []).forEach((p: any) => {
      if (p.topic) s.add(p.topic);
    });
    return Array.from(s).sort();
  }, [lc.problems]);

  const filteredLc = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (lc.problems || []).filter((p: any) => {
      if (lcDiff !== "all" && String(p.difficulty || "").toLowerCase() !== lcDiff.toLowerCase()) return false;
      if (lcTopic !== "all" && p.topic !== lcTopic) return false;
      if (q && !`${p.title} ${p.topic} ${p.domain}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [lc.problems, lcDiff, lcTopic, search]);

  const filteredHr = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (hr.questions || []).filter((item: any) => {
      if (hrStatus === "solved" && !item.solved) return false;
      if (hrStatus === "attempted" && (!item.attempted || item.solved)) return false;
      if (hrContest !== "all" && item.contestSlug !== hrContest) return false;
      if (q && !`${item.question} ${item.topic} ${item.category} ${item.contestName}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [hr.questions, hrStatus, hrContest, search]);

  const diffBadge = (diff: string) => {
    const d = String(diff || "").toLowerCase();
    if (d === "easy") return "bg-emerald-50 text-emerald-700 border-emerald-200";
    if (d === "medium") return "bg-amber-50 text-amber-700 border-amber-200";
    if (d === "hard") return "bg-rose-50 text-rose-700 border-rose-200";
    return "bg-slate-100 text-slate-600 border-slate-200";
  };

  if (!open) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      ariaLabel={`Coding progress for ${personName}`}
      overlayClassName="bg-slate-950/60 backdrop-blur-sm p-3 sm:p-5"
      panelClassName="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden p-0 space-y-0"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Code2 className="h-4 w-4 text-amber-600 shrink-0" />
            <h3 className="text-sm font-black text-slate-900 truncate">{personName}</h3>
            <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider bg-slate-200/80 text-slate-700">
              {personType}
            </span>
          </div>
          <div className="flex items-center gap-3 mt-1 text-[11px] font-semibold text-slate-500 flex-wrap">
            {lc.profileUrl && (
              <a href={lc.profileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-amber-700 hover:underline">
                LeetCode{lc.username ? ` (@${lc.username})` : ""} <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {hr.profileUrl && (
              <a href={hr.profileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-emerald-700 hover:underline">
                HackerRank{hr.username ? ` (@${hr.username})` : ""} <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close coding progress"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {query.isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-amber-500" />
            <span>Loading solved questions…</span>
          </div>
        ) : data?.configured === false || data?.unreachable ? (
          <div className="m-5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            <div>
              <p className="font-bold">Coding analytics unavailable</p>
              <p className="mt-0.5 font-medium text-amber-800">{data?.message || "External analytics database is not configured."}</p>
            </div>
          </div>
        ) : (
          <>
            {/* KPI Strip */}
            <div className="px-5 py-3 grid grid-cols-2 sm:grid-cols-6 gap-2 border-b border-slate-100 bg-white shrink-0">
              <div className="p-2 rounded-xl bg-amber-50/70 border border-amber-200/60">
                <div className="text-[9px] font-black uppercase text-amber-700">LC Solved</div>
                <div className="text-lg font-black text-slate-900">{lc.solvedTotal || 0}</div>
              </div>
              <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-200/60">
                <div className="text-[9px] font-black uppercase text-emerald-700">Easy</div>
                <div className="text-lg font-black text-emerald-900">{lc.solvedEasy || 0}</div>
              </div>
              <div className="p-2 rounded-xl bg-amber-50/70 border border-amber-200/60">
                <div className="text-[9px] font-black uppercase text-amber-700">Medium</div>
                <div className="text-lg font-black text-amber-900">{lc.solvedMedium || 0}</div>
              </div>
              <div className="p-2 rounded-xl bg-rose-50/70 border border-rose-200/60">
                <div className="text-[9px] font-black uppercase text-rose-700">Hard</div>
                <div className="text-lg font-black text-rose-900">{lc.solvedHard || 0}</div>
              </div>
              <div className="p-2 rounded-xl bg-teal-50/70 border border-teal-200/60">
                <div className="text-[9px] font-black uppercase text-teal-700">HR Solved</div>
                <div className="text-lg font-black text-teal-900">{hr.totalSolved || 0}</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[9px] font-black uppercase text-slate-500">HR Contests</div>
                <div className="text-lg font-black text-slate-900">{hr.contestsCount || 0}</div>
              </div>
            </div>

            {/* Tabs + Search + Filters */}
            <div className="px-5 py-2.5 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="inline-flex bg-slate-200/70 p-0.5 rounded-xl">
                <button
                  type="button"
                  onClick={() => setTab("leetcode")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    tab === "leetcode" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  LeetCode ({(lc.problems || []).length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab("hackerrank")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    tab === "hackerrank" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  HackerRank ({(hr.questions || []).length})
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search question or topic…"
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-amber-500 w-48"
                  />
                </div>
                {tab === "leetcode" ? (
                  <>
                    <select
                      value={lcDiff}
                      onChange={(e) => setLcDiff(e.target.value as any)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700"
                      aria-label="Difficulty filter"
                    >
                      <option value="all">All Difficulties</option>
                      <option value="Easy">Easy</option>
                      <option value="Medium">Medium</option>
                      <option value="Hard">Hard</option>
                    </select>
                    <select
                      value={lcTopic}
                      onChange={(e) => setLcTopic(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 max-w-[160px]"
                      aria-label="Topic filter"
                    >
                      <option value="all">All Topics</option>
                      {lcTopics.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </>
                ) : (
                  <>
                    <select
                      value={hrStatus}
                      onChange={(e) => setHrStatus(e.target.value as any)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700"
                      aria-label="Status filter"
                    >
                      <option value="all">All Statuses</option>
                      <option value="solved">Solved</option>
                      <option value="attempted">Attempted Only</option>
                    </select>
                    <select
                      value={hrContest}
                      onChange={(e) => setHrContest(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 max-w-[200px]"
                      aria-label="Contest filter"
                    >
                      <option value="all">All Contests</option>
                      {(hr.contests || []).map((c: any) => (
                        <option key={c.slug} value={c.slug}>
                          {c.contestName} ({c.solved})
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
            </div>

            {/* Question List */}
            <div className="flex-1 overflow-y-auto p-4">
              {tab === "leetcode" ? (
                filteredLc.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400 font-medium">
                    {(lc.problems || []).length === 0
                      ? "No tracked LeetCode practice completions synced for this profile yet."
                      : "No LeetCode problems match your filters."}
                  </div>
                ) : (
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-black border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">Problem</th>
                        <th className="py-2 px-3">Difficulty</th>
                        <th className="py-2 px-3">Topic</th>
                        <th className="py-2 px-3">Domain</th>
                        <th className="py-2 px-3 text-right">Solved On</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLc.map((p: any) => (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-bold text-slate-800">
                            {p.url ? (
                              <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-amber-700 hover:underline">
                                <span>{p.title}</span>
                                <ExternalLink className="h-3 w-3 text-slate-400 shrink-0" />
                              </a>
                            ) : (
                              p.title
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-black ${diffBadge(p.difficulty)}`}>
                              {p.difficulty}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 font-semibold">{p.topic || "—"}</td>
                          <td className="py-2.5 px-3 text-slate-500">{p.domain || "—"}</td>
                          <td className="py-2.5 px-3 text-right text-slate-500 font-mono text-[11px]">
                            {p.completedAt ? new Date(p.completedAt).toLocaleDateString() : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : filteredHr.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400 font-medium">
                  {(hr.questions || []).length === 0
                    ? "No HackerRank question-level progress synced for this profile yet."
                    : "No HackerRank questions match your filters."}
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-black border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">Question</th>
                      <th className="py-2 px-3">Contest</th>
                      <th className="py-2 px-3">Topic</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3 text-right">Points</th>
                      <th className="py-2 px-3 text-right">First Solved</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredHr.map((item: any, idx: number) => (
                      <tr key={`${item.contestSlug}_${item.question}_${idx}`} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-bold text-slate-800">{item.question}</td>
                        <td className="py-2.5 px-3 text-slate-600 text-[11px]">{item.contestName}</td>
                        <td className="py-2.5 px-3 text-slate-600 font-semibold">{item.topic || item.category || "—"}</td>
                        <td className="py-2.5 px-3">
                          {item.solved ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black bg-emerald-50 text-emerald-700 border-emerald-200">
                              <CheckCircle2 className="h-3 w-3" /> Solved
                            </span>
                          ) : item.attempted ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black bg-amber-50 text-amber-700 border-amber-200">
                              Attempted
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full border text-[10px] font-black bg-slate-100 text-slate-500 border-slate-200">
                              Pending
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-700">
                          {item.points} / {item.maxScore || 0}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-500 font-mono text-[11px]">
                          {item.firstSolvedAt ? new Date(item.firstSolvedAt).toLocaleDateString() : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <Trophy className="h-3.5 w-3.5 text-amber-500" />
                {tab === "leetcode"
                  ? `Showing ${filteredLc.length} of ${(lc.problems || []).length} tracked problems${lc.lastSyncedAt ? ` · Synced ${new Date(lc.lastSyncedAt).toLocaleDateString()}` : ""}`
                  : `Showing ${filteredHr.length} of ${(hr.questions || []).length} questions${hr.lastSyncedAt ? ` · Synced ${new Date(hr.lastSyncedAt).toLocaleDateString()}` : ""}`}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1 rounded-lg bg-slate-900 text-white font-bold text-xs cursor-pointer hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
};
