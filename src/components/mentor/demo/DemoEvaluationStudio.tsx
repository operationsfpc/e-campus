"use client";

import React, { useState } from "react";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { getInstitutionDateStr } from "@/lib/localDate";
import { Calendar, GraduationCap, Sparkles, Video } from "lucide-react";

export interface DemoEvaluationStudioProps {
  todayStr: string;
  handleOpenRescheduleModal: (session: any) => void;
}

export const DemoEvaluationStudio: React.FC<DemoEvaluationStudioProps> = ({
  todayStr,
  handleOpenRescheduleModal,
}) => {
  const { currentMentor, coursesList, smes, demoSessions, demoSwapRequests, demoReallocations, resolveDemoSwap } = useApp();
  const { toast } = useToast();
  void toast;
  const [resolvingDemoSwapId, setResolvingDemoSwapId] = useState<string | null>(null);
  if (!currentMentor) return null;
  return (
    <>
        {(() => {
          const myDemos = demoSessions.filter(ds => ds.mentorId === currentMentor.id);
          const pendingDemos = myDemos.filter(d => d.status !== "completed");
          const completedDemos = myDemos.filter(d => d.status === "completed");

          const totalDemos = myDemos.length;
          const completedCount = completedDemos.length;
          const avgScore = completedCount > 0
            ? Math.round(completedDemos.reduce((sum, d) => sum + (d.marks || 0), 0) / completedCount)
            : 0;

          return (
            <div className="space-y-6 font-sans">


              {/* Statistics Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card flex items-center gap-4">
                  <div className="p-3 bg-amber-50 border border-amber-200 text-amber-600 rounded-xl">
                    <Calendar className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wide">Total Scheduled</span>
                    <p className="text-2xl font-black text-slate-800">{totalDemos}</p>
                  </div>
                </div>

                <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card flex items-center gap-4">
                  <div className="p-3 bg-rose-50 border border-rose-100 text-rose-600 rounded-xl">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wide">Evaluations Done</span>
                    <p className="text-2xl font-black text-slate-800">{completedCount}</p>
                  </div>
                </div>

                <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card flex items-center gap-4">
                  <div className="p-3 bg-emerald-50 border border-emerald-100 text-emerald-600 rounded-xl">
                    <GraduationCap className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wide">Average Score</span>
                    <p className="text-2xl font-black text-slate-800">{completedCount > 0 ? `${avgScore} / 100` : "N/A"}</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                {/* Left Column: Upcoming Evaluations (1/3 width) */}
                <div className="lg:col-span-1 space-y-4">
                  <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card space-y-4">
                    <h3 className="text-xs font-black text-slate-800 uppercase tracking-widest border-b border-slate-100 pb-2">Upcoming Reviews</h3>

                    {pendingDemos.length > 0 ? (
                      <div className="space-y-4">
                        {pendingDemos.map(demo => {
                          const courseObj = (coursesList || []).find((c: any) =>
                            (c.name || "").toLowerCase().trim() === (demo.subject || "").toLowerCase().trim() ||
                            (c.code || "").toLowerCase().trim() === (demo.subject || "").toLowerCase().trim()
                          );
                          const smeObj = (smes || []).find((s: any) => s.id === demo.smeId || s.name === demo.smeName);
                          const effectiveMeetLink = demo.meet_link || smeObj?.google_meet_link || courseObj?.google_meet_link || null;
                          const pendingRealloc = (demoReallocations || []).find(
                            (r: any) => (r.demo_session_id === demo.id || r.demoSessionId === demo.id) && r.status === "pending"
                          );

                          return (
                          <div key={demo.id} className="p-4 bg-slate-50/50 border border-slate-100 rounded-xl space-y-2">
                            <div className="flex justify-between items-center gap-2">
                              <span className="px-2 py-0.5 bg-amber-50 border border-amber-200 text-amber-600 text-[8px] font-black uppercase rounded truncate">
                                {demo.subject}
                              </span>
                              {pendingRealloc ? (
                                <span className="px-2 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 text-[8px] font-black uppercase rounded shrink-0 animate-pulse">
                                  Reschedule Pending Approval
                                </span>
                              ) : demo.status === "reallocation_required" ? (
                                <span className="px-2 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 text-[8px] font-black uppercase rounded shrink-0">
                                  Reschedule Required
                                </span>
                              ) : demo.status === "not_conducted" ? (
                                <span className="px-2 py-0.5 bg-rose-100 text-rose-900 border border-rose-300 text-[8px] font-black uppercase rounded shrink-0">
                                  Not Conducted / Missed
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 text-[8px] font-black uppercase rounded border border-emerald-200 shrink-0">
                                  {demo.status === "confirmed" ? "Confirmed" : "Scheduled"}
                                </span>
                              )}
                            </div>
                            <div>
                              <p className="text-[11.5px] font-bold text-slate-800">{demo.dateStr}</p>
                              <p className="text-[10px] text-slate-500 font-semibold">{demo.timeSlot}</p>
                            </div>
                            <div className="text-[9.5px] text-slate-500 font-medium">
                              Evaluator: <span className="font-bold text-slate-700">{demo.smeName}</span>
                            </div>

                            {/* Proposed Slot Details if Pending L&D Review */}
                            {pendingRealloc && (
                              <div className="p-2.5 bg-amber-50 dark:bg-amber-950/20 rounded-lg border border-amber-200 dark:border-amber-900/40 text-[10px] text-amber-800 dark:text-amber-300 space-y-0.5">
                                <span className="font-black uppercase text-[8.5px] block text-amber-700">Proposed Slot (Awaiting L&D):</span>
                                <span className="font-bold block">{pendingRealloc.proposed_date_str || pendingRealloc.proposedDateStr} • {pendingRealloc.proposed_time_slot || pendingRealloc.proposedTimeSlot}</span>
                                <span className="text-[9px] text-slate-500 italic block">Session will auto-update upon L&D approval.</span>
                              </div>
                            )}

                            {/* Course Google Meet Join Button (Active & Upcoming/Today Sessions Only) */}
                            {(() => {
                              const todayStr = getInstitutionDateStr();
                              const isPastDemo = Boolean(demo.dateStr && demo.dateStr < todayStr);
                              const canJoinDemo = !isPastDemo &&
                                demo.status !== "not_conducted" &&
                                demo.status !== "reallocation_required" &&
                                demo.status !== "completed" &&
                                demo.status !== "cancelled";

                              return canJoinDemo && effectiveMeetLink ? (
                                <a
                                  href={effectiveMeetLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-full mt-2 py-1.5 px-3 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold rounded-lg flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                                >
                                  <Video className="h-3.5 w-3.5" />
                                  Join Course Google Meet
                                </a>
                              ) : null;
                            })()}

                            {/* Action Controls - Strict Procedure Only */}
                            {pendingRealloc ? (
                              <div className="w-full mt-2 py-1.5 px-2 bg-slate-100 text-slate-500 rounded-lg text-[10px] font-bold text-center border border-slate-200">
                                Reschedule Pending L&D Review
                              </div>
                            ) : (demo.status === "reallocation_required" || demo.status === "not_conducted") ? (
                              <button
                                type="button"
                                onClick={() => handleOpenRescheduleModal(demo)}
                                className="w-full mt-2 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-black rounded-lg shadow-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                              >
                                <Calendar className="h-3.5 w-3.5" />
                                Request Reschedule →
                              </button>
                            ) : (
                              <div className="mt-2">
                                <button
                                  type="button"
                                  onClick={() => handleOpenRescheduleModal(demo)}
                                  className="w-full py-1.5 bg-sunken hover:bg-white text-slate-700 text-[10px] font-black rounded-lg border border-slate-200 inset-shadow-well flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                                >
                                  <Calendar className="h-3 w-3 text-slate-500" />
                                  Reschedule
                                </button>
                              </div>
                            )}
                          </div>
                        ); })}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 italic text-center py-6">No upcoming L&D reviews scheduled.</p>
                    )}

                    {/* Received Proposals */}
                    {(() => {
                      const received = demoSwapRequests?.filter(
                        (r: any) => r.proposedMentorId === currentMentor.id && r.status === "pending_peer"
                      ) || [];
                      if (received.length === 0) return null;
                      return (
                        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                          <h4 className="text-[10px] font-black uppercase text-amber-500 tracking-wider">Swap Proposals Received</h4>
                          {received.map((req: any) => (
                            <div key={req.id} className="p-3 bg-amber-50/20 border border-amber-200 rounded-xl space-y-2 text-xs">
                              <p className="font-semibold text-slate-800 dark:text-slate-100">
                                {req.mentorName} wants to swap:
                              </p>
                              <p className="text-[10.5px] text-slate-500">{req.subject} • {req.dateStr} • {req.timeSlot}</p>
                              {req.reason && <p className="text-[10px] text-slate-400 italic">"{req.reason}"</p>}
                              <div className="flex gap-2 pt-1">
                                <button
                                  disabled={resolvingDemoSwapId === req.id}
                                  onClick={async () => {
                                    if (resolvingDemoSwapId) return;
                                    setResolvingDemoSwapId(req.id);
                                    try {
                                      const res = await resolveDemoSwap(req.id, "rejected");
                                      if (res.success) toast("Proposal rejected.", "success");
                                      else toast(res.message || "Failed to reject the proposal.", "error");
                                    } finally {
                                      setResolvingDemoSwapId(null);
                                    }
                                  }}
                                  className="flex-1 py-1 text-[10px] font-bold border border-slate-200 hover:bg-slate-100 rounded-lg text-slate-600 transition-all cursor-pointer text-center disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  Reject
                                </button>
                                <button
                                  disabled={resolvingDemoSwapId === req.id}
                                  onClick={async () => {
                                    if (resolvingDemoSwapId) return;
                                    setResolvingDemoSwapId(req.id);
                                    try {
                                      const res = await resolveDemoSwap(req.id, "pending_sme");
                                      if (res.success) toast("Proposal accepted! Awaiting SME approval.", "success");
                                      else toast(res.message || "Failed to accept the proposal.", "error");
                                    } finally {
                                      setResolvingDemoSwapId(null);
                                    }
                                  }}
                                  className="flex-1 py-1 text-[10px] font-bold bg-zinc-900 hover:bg-zinc-800 text-white border border-white/10 rounded-lg transition-all cursor-pointer text-center disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  Accept
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}

                    {/* Sent Proposals Status */}
                    {(() => {
                      const sent = demoSwapRequests?.filter(
                        (r: any) => r.mentorId === currentMentor.id && r.swapType === "internal"
                      ) || [];
                      if (sent.length === 0) return null;
                      return (
                        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                          <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Sent Swap Requests</h4>
                          <div className="space-y-2">
                            {sent.map((req: any) => (
                              <div key={req.id} className="p-2.5 bg-slate-50 border border-slate-100 rounded-xl flex items-center justify-between text-[11px] gap-2">
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-700 dark:text-slate-300 truncate">Peer: {req.proposedMentorName}</p>
                                  <p className="text-[9.5px] text-slate-400">{req.dateStr} • {req.timeSlot}</p>
                                </div>
                                <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase shrink-0 ${req.status === "approved"
                                  ? "bg-emerald-100 text-emerald-700"
                                  : req.status === "rejected"
                                    ? "bg-rose-100 text-rose-700"
                                    : req.status === "pending_sme"
                                      ? "bg-amber-100 text-amber-700"
                                      : "bg-amber-100 text-amber-700"
                                  }`}>
                                  {req.status === "pending_peer" ? "Peer Pend" : req.status === "pending_sme" ? "SME Pend" : req.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Right Column: Completed Evaluations & Feedback (2/3 width) */}
                <div className="lg:col-span-2 space-y-4">
                  <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card space-y-4">
                    <h3 className="text-xs font-black text-slate-800 uppercase tracking-widest border-b border-slate-100 pb-2">Completed Evaluations</h3>

                    {completedDemos.length > 0 ? (
                      <div className="space-y-4">
                        {completedDemos.map(demo => (
                          <div key={demo.id} className="p-5 border border-slate-100 hover:border-amber-300 rounded-xl bg-white transition-all shadow-card flex flex-col md:flex-row justify-between gap-4">
                            <div className="space-y-2 flex-grow">
                              <div className="flex items-center gap-2">
                                <span className="px-2 py-0.5 bg-zinc-100 border border-zinc-200 text-zinc-900 text-[8.5px] font-black uppercase rounded-lg">
                                  {demo.subject}
                                </span>
                                <span className="text-[9.5px] font-semibold text-slate-400">{demo.dateStr} • {demo.timeSlot}</span>
                              </div>
                              <div className="text-[10px] text-slate-500 font-medium">
                                Evaluator: <span className="font-bold text-slate-700">{demo.smeName}</span> • Cohort: <span className="font-bold text-slate-700">{demo.stream}</span>
                              </div>
                              {(() => {
                                // Phase C: show which department compliance criteria were flagged
                                let flagged: string[] = [];
                                try {
                                  const list = typeof demo.checklist === "string" ? JSON.parse(demo.checklist) : demo.checklist;
                                  if (Array.isArray(list)) flagged = list.filter((c: any) => c && c.met === false && c.label).map((c: any) => c.label);
                                } catch (_) { }
                                return flagged.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5 mt-2">
                                    {flagged.map((label, i) => (
                                      <span key={i} className="px-2 py-0.5 bg-rose-50 border border-rose-200 text-rose-700 text-[8.5px] font-black uppercase rounded-lg">
                                        Not Met: {label}
                                      </span>
                                    ))}
                                  </div>
                                ) : null;
                              })()}
                              {demo.comments && (
                                <div className="p-3 bg-slate-50 border border-slate-100 rounded-xl mt-2 text-xs text-slate-700 font-medium leading-relaxed italic">
                                  &ldquo;{demo.comments}&rdquo;
                                </div>
                              )}
                            </div>
                            <div className="shrink-0 flex items-center md:justify-end">
                              <div className="px-4 py-2 bg-emerald-50 border border-emerald-100 text-emerald-700 rounded-xl text-center shadow-xs">
                                <div className="text-[9px] font-black uppercase text-emerald-600 tracking-wider">Score</div>
                                <div className="text-lg font-black">{demo.marks} / 100</div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 italic text-center py-10">No completed evaluations found.</p>
                    )}
                  </div>
                </div>

              </div>
            </div>
          );
        })()}
    </>
  );
};
