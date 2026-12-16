"use client";

import React from "react";
import { Mentor, Slot, ApprovedHandover, HandoverRequest } from "@/context/AppContext";
import { isAnyPendingCmRequest } from "@/lib/requestStatus";
import { BookOpen } from "lucide-react";

export interface HandoverLedgerSwapTarget {
  otherMentorId: string;
  otherMentorName: string;
  subject: string;
  month: string;
  balance: number;
  compensatesHandoverId?: string;
}

export interface HandoverLedgerProps {
  currentMentorId: string;
  approvedHandovers: ApprovedHandover[];
  mentors: Mentor[];
  slots: Slot[];
  requests: HandoverRequest[];
  onAskSwap: (target: HandoverLedgerSwapTarget) => void;
}

export const HandoverLedger: React.FC<HandoverLedgerProps> = ({
  currentMentorId,
  approvedHandovers,
  mentors,
  slots,
  requests,
  onAskSwap,
}) => {
  return (
                <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-card space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <BookOpen className="h-5 w-5 text-amber-500" />
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">Compensation &amp; Workload Balance Ledger</h3>
                        <p className="text-xs text-slate-400 font-semibold mt-0.5">
                          Track classes handed over or covered, and pending hour compensations.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-600">Given (-)</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-600">Covered (+)</span>
                    </div>
                  </div>

                  {(() => {
                    interface LedgerRecord {
                      otherName: string;
                      otherId: string;
                      subject: string;
                      month: string;
                      given: number;
                      received: number;
                    }
                    const ledgerMap = new Map<string, LedgerRecord>();
                    const getLedgerKey = (otherId: string, subject: string, month: string) =>
                      `${otherId}_#_${subject}_#_${month}`;
                    const currentMonthStr = new Date().toISOString().slice(0, 7);

                    const cleanSubjectName = (name: string) =>
                      name.replace(/\s*-\s*(Semester|Sem)\s+\d+/i, "")
                        .replace(/\s*-\s*Year\s+\d+/i, "")
                        .replace(/\s*-\s*[IVXLCDM]+$/g, "")
                        .trim();

                    // Handed-over classes (giver = this mentor)
                    approvedHandovers.forEach(h => {
                      if (h.originalMentorId === currentMentorId) {
                        const otherId = h.coverStaffId;
                        const otherMentor = mentors.find(m => m.id === otherId);
                        const otherName = otherMentor?.name || h.coverStaffName || "Staff";
                        const slot = slots.find(s => s.id === h.slotId);
                        const subject = cleanSubjectName(h.course || (slot ? slot.course : "Unknown Subject"));
                        const month = h.ledger_month || (h.dateStr || "").slice(0, 7);
                        const key = getLedgerKey(otherId, subject, month);
                        const record = ledgerMap.get(key) || { otherName, otherId, subject, month, given: 0, received: 0 };
                        record.given += 1;
                        ledgerMap.set(key, record);
                      }
                    });

                    // Covered classes (receiver = this mentor)
                    approvedHandovers.forEach(h => {
                      if (h.coverStaffId === currentMentorId) {
                        const otherId = h.originalMentorId;
                        const otherMentor = mentors.find(m => m.id === otherId);
                        const otherName = otherMentor?.name || "Staff";
                        const slot = slots.find(s => s.id === h.slotId);
                        const subject = cleanSubjectName(h.course || (slot ? slot.course : "Unknown Subject"));
                        const month = h.ledger_month || (h.dateStr || "").slice(0, 7);
                        const key = getLedgerKey(otherId, subject, month);
                        const record = ledgerMap.get(key) || { otherName, otherId, subject, month, given: 0, received: 0 };
                        record.received += 1;
                        ledgerMap.set(key, record);
                      }
                    });

                    const ledgerList = Array.from(ledgerMap.values()).map(data => ({
                      ...data,
                      balance: data.received - data.given // + means you covered more (they owe you / credit); - means you gave more (you owe them / debit)
                    }));

                    const formatMonthLabel = (mStr: string) => {
                      if (!mStr) return "";
                      const [yr, mn] = mStr.split("-");
                      return new Date(parseInt(yr), parseInt(mn) - 1, 1)
                        .toLocaleString("default", { month: "short", year: "numeric" });
                    };

                    if (ledgerList.length === 0) {
                      return (
                        <div className="text-center py-6 border border-slate-100 rounded-xl bg-slate-50/30">
                          <p className="text-xs text-slate-500 italic">No approved handover history to calculate balance.</p>
                        </div>
                      );
                    }

                    return (
                      <div className="overflow-x-auto border border-slate-200 rounded-xl shadow-xs scroll-touch">
                        <table className="w-full border-collapse text-left text-xs min-w-[700px]">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[9.5px] whitespace-nowrap">
                              <th className="p-3">Month</th>
                              <th className="p-3">Subject</th>
                              <th className="p-3">Faculty Member</th>
                              <th className="p-3 text-center">Given (−)</th>
                              <th className="p-3 text-center">Covered (+)</th>
                              <th className="p-3 text-right">Balance</th>
                              <th className="p-3 text-right">Compensation Status</th>
                              <th className="p-3 text-center">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {ledgerList.map((row, idx) => {
                              const isPastMonth = row.month < currentMonthStr;
                              return (
                                <tr key={idx} className="hover:bg-slate-50/50 transition-colors text-slate-700">
                                  <td className="p-3 font-semibold whitespace-nowrap">{formatMonthLabel(row.month)}</td>
                                  <td className="p-3 font-medium text-slate-600">{row.subject}</td>
                                  <td className="p-3 font-bold text-slate-800">{row.otherName}</td>
                                  <td className="p-3 text-center">
                                    {row.given > 0
                                      ? <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 font-black whitespace-nowrap">−{row.given} hr{row.given > 1 ? "s" : ""}</span>
                                      : <span className="text-slate-300 font-semibold">—</span>}
                                  </td>
                                  <td className="p-3 text-center">
                                    {row.received > 0
                                      ? <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 font-black whitespace-nowrap">+{row.received} hr{row.received > 1 ? "s" : ""}</span>
                                      : <span className="text-slate-300 font-semibold">—</span>}
                                  </td>
                                  <td className={`p-3 text-right font-black text-sm whitespace-nowrap ${row.balance > 0 ? "text-emerald-600" : row.balance < 0 ? "text-rose-600" : "text-slate-500"}`}>
                                    {row.balance > 0 ? `+${row.balance}` : row.balance < 0 ? `-${Math.abs(row.balance)}` : "0"}
                                  </td>
                                  <td className="p-3 text-right whitespace-nowrap">
                                    {row.balance === 0 ? (
                                      <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[9.5px] font-black uppercase inline-flex items-center">Balanced</span>
                                    ) : isPastMonth ? (
                                      <span className="px-2.5 py-1 rounded-md bg-red-50 text-rose-700 border border-red-200 text-[9.5px] font-black uppercase inline-flex items-center">
                                        {row.balance < 0 ? `You owe ${Math.abs(row.balance)} hr` : `Owed ${row.balance} hr`} — Overdue
                                      </span>
                                    ) : row.balance < 0 ? (
                                      <span className="px-2.5 py-1 rounded-md bg-amber-50 text-amber-700 border border-amber-200 text-[9.5px] font-black uppercase inline-flex items-center">
                                        Compensate {Math.abs(row.balance)} hr to {row.otherName.split(" ")[0]}
                                      </span>
                                    ) : (
                                      <span className="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9.5px] font-black uppercase inline-flex items-center">
                                        {row.otherName.split(" ")[0]} owes you {row.balance} hr
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-3 text-center whitespace-nowrap">
                                    {row.balance < 0 ? (
                                      (() => {
                                        // Check if there's already a pending swap offer for this pair
                                        const pendingSwap = requests.find(
                                          r => r.requestorId === currentMentorId &&
                                            r.targetStaffId === row.otherId &&
                                            r.request_type === "swap_compensate" &&
                                            (isAnyPendingCmRequest(r.status))
                                        );
                                        return pendingSwap ? (
                                          <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-600 text-[9px] font-black uppercase">Offer Sent</span>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => onAskSwap({ otherMentorId: row.otherId, otherMentorName: row.otherName, subject: row.subject, month: row.month, balance: row.balance })}
                                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white border border-white/10 text-[9.5px] font-black uppercase tracking-wide transition-colors shadow-sm"
                                          >
                                            ↔ Ask Swap
                                          </button>
                                        );
                                      })()
                                    ) : (
                                      <span className="text-slate-300 text-[9px]">—</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </div>
  );
};
