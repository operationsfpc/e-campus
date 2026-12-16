"use client";

// NOTE: Slice 6 extraction — shared attendance/timetable state still lives in
// MentorDashboard and is passed in as props. Tighten these types when the
// attendance state moves into its own hook (planned consolidation).
import React from "react";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { chart } from "@/lib/chartPalette";
import { formatTimeLabel } from "@/lib/utils";
import { isAnyPendingCmRequest, isLateAttendanceRequest } from "@/lib/requestStatus";
import { Pagination } from "@/components/ui/Pagination";
import { Dialog } from "@/components/ui/dialog";
import { AlertCircle, AlertTriangle, ArrowRight, BellRing, Calendar, CalendarCheck2, CalendarRange, Check, CheckCircle, ChevronLeft, ChevronRight, ClipboardList, Clock, ExternalLink, Filter, Loader2, Lock, MapPin, RefreshCw, Save, Search, Send, Unlock, X } from "lucide-react";

export interface AttendanceStudioProps {
  activeTab: any;
  attCalendarClassFilter: any;
  attCalendarMonth: any;
  attendanceFilterStatus: any;
  attendanceMode: any;
  attendanceSearchTerm: any;
  attendanceType: any;
  attendanceTypeSub: any;
  camRequestReason: any;
  customSubjName: any;
  dayConfigDetails: any;
  formError: any;
  handoverSubject: any;
  isAttendanceStudioOpen: any;
  isCamEditRequestModalOpen: any;
  isDayConfigSet: any;
  isModalOpen: any;
  isRemindingCm: any;
  isSubmittingAttendance: any;
  lastRemindedCmAt: any;
  localAttendance: any;
  matchedPlannedTask: any;
  modalTab: any;
  originalAttendance: any;
  planActualTopic: any;
  planVerificationChoice: any;
  reasonText: any;
  selectedCell: any;
  selectedSubjName: any;
  swapSubmitting: any;
  targetStaffId: any;
  todayStr: any;
  weeklyPlansLoaded: any;
  memoizedCoveringStaff: any[];
  memoizedFilteredStudents: any[];
  memoizedMarkedSessions: any[];
  memoizedSelectedCellAttendance: any[];
  memoizedSelectedCellStudents: any[];
  lateAttendanceCamApprovedSet: Set<string>;
  lateAttendanceCamPendingSet: Set<string>;
  checkAttendanceWindow: (...args: any[]) => any;
  getAgendaClassesForDay: (day: string) => any[];
  getCanonicalSubjectName: (...args: any[]) => any;
  getShortClassGroup: (...args: any[]) => any;
  getYearForClass: (...args: any[]) => any;
  handleCellClick: (...args: any[]) => any;
  handleRemindCm: (...args: any[]) => any;
  submitAction: (e: React.FormEvent) => Promise<void>;
  setActiveTab: React.Dispatch<React.SetStateAction<any>>;
  setAttCalendarClassFilter: React.Dispatch<React.SetStateAction<any>>;
  setAttCalendarMonth: React.Dispatch<React.SetStateAction<any>>;
  setAttendanceFilterStatus: React.Dispatch<React.SetStateAction<any>>;
  setAttendanceSearchTerm: React.Dispatch<React.SetStateAction<any>>;
  setCamRequestReason: React.Dispatch<React.SetStateAction<any>>;
  setFormError: React.Dispatch<React.SetStateAction<any>>;
  setIsAttendanceStudioOpen: React.Dispatch<React.SetStateAction<any>>;
  setIsCamEditRequestModalOpen: React.Dispatch<React.SetStateAction<any>>;
  setIsModalOpen: React.Dispatch<React.SetStateAction<any>>;
  setIsSubmittingAttendance: React.Dispatch<React.SetStateAction<any>>;
  setLocalAttendance: React.Dispatch<React.SetStateAction<Record<string, "present" | "absent" | "od" | "not_marked">>>;
  setModalTab: React.Dispatch<React.SetStateAction<any>>;
  setOriginalAttendance: React.Dispatch<React.SetStateAction<any>>;
  setPlanActualTopic: React.Dispatch<React.SetStateAction<any>>;
  setPlanVerificationChoice: React.Dispatch<React.SetStateAction<any>>;
  setReasonText: React.Dispatch<React.SetStateAction<any>>;
  setSelectedCell: React.Dispatch<React.SetStateAction<any>>;
  setSwapSubmitting: React.Dispatch<React.SetStateAction<any>>;
  setTargetStaffId: React.Dispatch<React.SetStateAction<any>>;
}

export const AttendanceStudio: React.FC<AttendanceStudioProps> = ({
  activeTab,
  attCalendarClassFilter,
  attCalendarMonth,
  attendanceFilterStatus,
  attendanceMode,
  attendanceSearchTerm,
  attendanceType,
  attendanceTypeSub,
  camRequestReason,
  customSubjName,
  dayConfigDetails,
  formError,
  handoverSubject,
  isAttendanceStudioOpen,
  isCamEditRequestModalOpen,
  isDayConfigSet,
  isModalOpen,
  isRemindingCm,
  isSubmittingAttendance,
  lastRemindedCmAt,
  localAttendance,
  matchedPlannedTask,
  modalTab,
  originalAttendance,
  planActualTopic,
  planVerificationChoice,
  reasonText,
  selectedCell,
  selectedSubjName,
  swapSubmitting,
  targetStaffId,
  todayStr,
  weeklyPlansLoaded,
  memoizedCoveringStaff,
  memoizedFilteredStudents,
  memoizedMarkedSessions,
  memoizedSelectedCellAttendance,
  memoizedSelectedCellStudents,
  lateAttendanceCamApprovedSet,
  lateAttendanceCamPendingSet,
  checkAttendanceWindow,
  getAgendaClassesForDay,
  getCanonicalSubjectName,
  getShortClassGroup,
  getYearForClass,
  handleCellClick,
  handleRemindCm,
  submitAction,
  setActiveTab,
  setAttCalendarClassFilter,
  setAttCalendarMonth,
  setAttendanceFilterStatus,
  setAttendanceSearchTerm,
  setCamRequestReason,
  setFormError,
  setIsAttendanceStudioOpen,
  setIsCamEditRequestModalOpen,
  setIsModalOpen,
  setIsSubmittingAttendance,
  setLocalAttendance,
  setModalTab,
  setOriginalAttendance,
  setPlanActualTopic,
  setPlanVerificationChoice,
  setReasonText,
  setSelectedCell,
  setSwapSubmitting,
  setTargetStaffId,
}) => {
  const { requests, approvedHandovers, currentMentor, weekDates, requestHandover, students, studentAttendance, markAttendance, refreshData, refreshAttendance, saveAcademicTrackerEntry, attendanceLockEnabled } = useApp();
  const { toast, confirm: showConfirm } = useToast();
  void chart;
  if (!currentMentor) return null;
  return (
    <>
        {/* Attendance tab page content — only on the attendance tab. The period-action and
            roster modals below stay mounted globally so Home/Timetable clicks can open them. */}
        {activeTab === "attendance" && (() => {
          const markedSessions = memoizedMarkedSessions;

          // Unique months from all sessions
          const allMonths = Array.from(new Set(
            markedSessions.map(s => (s.dateStr ? s.dateStr.slice(0, 7) : "")).filter(Boolean)
          )).sort((a, b) => (b || "").localeCompare(a || ""));

          // Unique class groups
          const allClassGroups = Array.from(new Set(
            markedSessions.map(s => s.slot?.classGroup).filter(Boolean)
          )) as string[];

          // Apply filters
          const filtered = markedSessions.filter(s => {
            if (attCalendarClassFilter !== "all" && s.slot?.classGroup !== attCalendarClassFilter) return false;
            if (attCalendarMonth && !s.dateStr.startsWith(attCalendarMonth)) return false;
            return true;
          });

          // Group by date for timeline view
          const groupedByDate = new Map<string, typeof markedSessions>();
          filtered.forEach(s => {
            const arr = groupedByDate.get(s.dateStr) || [];
            arr.push(s);
            groupedByDate.set(s.dateStr, arr);
          });
          const sortedDates = Array.from(groupedByDate.keys()).sort((a, b) => (b || "").localeCompare(a || ""));

          // Month summary
          const monthPresent = filtered.reduce((a, s) => a + s.presentCount, 0);
          const monthAbsent = filtered.reduce((a, s) => a + s.absentCount, 0);
          const monthTotal = monthPresent + monthAbsent;
          const monthAvg = monthTotal > 0 ? Math.round((monthPresent / monthTotal) * 100) : 0;

          const selectedMonthLabel = attCalendarMonth
            ? new Date(attCalendarMonth + "-01").toLocaleString("default", { month: "long", year: "numeric" })
            : "All Time";

          return (
            <div className="space-y-4 font-sans">

              {/* Top control bar */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                <div>
                  <h2 className="text-base font-black text-slate-900">Student Attendance</h2>
                  <p className="text-[11px] text-slate-400 font-medium mt-0.5">
                    {filtered.length} session{filtered.length !== 1 ? "s" : ""} · {monthAvg}% avg · {monthPresent}P / {monthAbsent}A
                    {attCalendarClassFilter !== "all" && <span className="ml-1 text-amber-600">· {attCalendarClassFilter}</span>}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Class filter */}
                  <select aria-label="Class filter"
                    value={attCalendarClassFilter}
                    onChange={e => setAttCalendarClassFilter(e.target.value)}
                    className="text-[11px] font-bold px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-amber-500 cursor-pointer shadow-xs"
                  >
                    <option value="all">All Classes</option>
                    {allClassGroups.map(cg => (
                      <option key={cg} value={cg}>{cg}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Today's Classes & Attendance Action Strip */}
              {(() => {
                const todayDateObj = weekDates.find(d => d.dateStr === todayStr);
                const todayClasses = todayDateObj ? getAgendaClassesForDay(todayDateObj.day) : [];
                if (todayClasses.length === 0) return null;
                return (
                  <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-card space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CalendarCheck2 className="h-4 w-4 text-amber-500" />
                        <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">Today&apos;s Classes</h3>
                      </div>
                      <span className="text-[10px] font-bold text-slate-400">{todayDateObj?.formatted || todayStr}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {todayClasses.map((item, idx) => {
                        const slot = item.slot;
                        const hasAtt = studentAttendance.some(a => a.slotId === slot.id && a.dateStr === todayStr);
                        const camKey = `${slot.id}|${todayStr}`;
                        const approvedLateCamReq = lateAttendanceCamApprovedSet.has(camKey);
                        const pendingLateCamReq = lateAttendanceCamPendingSet.has(camKey);
                        const windowCheck = checkAttendanceWindow(todayStr, slot.time);
                        const isFuture = !windowCheck.open && windowCheck.reason === "future";
                        const isDeadlineExpired = !windowCheck.open && windowCheck.reason === "expired" && !approvedLateCamReq;
                        const { name: cgShort } = getShortClassGroup(slot.classGroup);

                        return (
                          <div key={`${slot.id}-${idx}`} className="p-3 rounded-xl border border-slate-100 bg-slate-50/50 flex items-center justify-between gap-2.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 mb-0.5">
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 uppercase truncate max-w-[90px]">{cgShort}</span>
                                <span className="text-[10px] font-semibold text-slate-400 truncate">{formatTimeLabel(slot.time)}</span>
                              </div>
                              <p className="text-xs font-bold text-slate-800 truncate">{getCanonicalSubjectName(slot.course)}</p>
                            </div>
                            <div className="shrink-0">
                              {hasAtt ? (
                                <button
                                  type="button"
                                  onClick={() => todayDateObj && handleCellClick(todayDateObj.day, todayStr, todayDateObj.formatted, slot.time)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer hover:bg-emerald-100 transition-colors"
                                >
                                  <CheckCircle className="h-3 w-3" />
                                  Marked
                                </button>
                              ) : isFuture ? (
                                <span className="px-2 py-1 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-bold inline-block">
                                  Upcoming
                                </span>
                              ) : pendingLateCamReq ? (
                                <span className="px-2 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold inline-block">
                                  Campus Manager (CM) Pending
                                </span>
                              ) : isDeadlineExpired ? (
                                <button
                                  type="button"
                                  onClick={() => todayDateObj && handleCellClick(todayDateObj.day, todayStr, todayDateObj.formatted, slot.time)}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold cursor-pointer hover:bg-rose-100 transition-colors"
                                >
                                  Request CM (Campus Manager)
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => todayDateObj && handleCellClick(todayDateObj.day, todayStr, todayDateObj.formatted, slot.time)}
                                  className="px-2.5 py-1.5 rounded-lg bg-zinc-900 text-white text-[10px] font-bold cursor-pointer hover:bg-zinc-800 transition-colors shadow-xs"
                                >
                                  Mark Attendance
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Month filter chips — horizontal scroll */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setAttCalendarMonth("")}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer border ${!attCalendarMonth ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-500 border-slate-200 hover:border-slate-400"}`}
                >
                  All Time
                </button>
                {allMonths.map(m => {
                  const label = new Date(m + "-01").toLocaleString("default", { month: "short", year: "2-digit" });
                  const isActive = attCalendarMonth === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setAttCalendarMonth(isActive ? "" : m)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer border ${isActive ? "bg-zinc-900 text-white border-amber-500" : "bg-white text-slate-500 border-slate-200 hover:border-amber-300 hover:text-amber-600"}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Empty state */}
              {sortedDates.length === 0 && (
                <div className="bg-white border border-slate-100 rounded-2xl p-12 flex flex-col items-center gap-3 text-center shadow-card">
                  <div className="h-14 w-14 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center">
                    <ClipboardList className="h-6 w-6 text-slate-300" />
                  </div>
                  <p className="text-sm font-bold text-slate-500">No attendance sessions found</p>
                  <p className="text-xs text-slate-400">Mark attendance from the timetable to see data here.</p>
                </div>
              )}

              {/* Daily timeline feed */}
              <div className="space-y-5">
                {sortedDates.map(dateStr => {
                  const sessions = groupedByDate.get(dateStr)!;
                  const dateObj = new Date(dateStr + "T00:00:00");
                  const isToday = dateStr === todayStr;
                  const dayLabel = dateObj.toLocaleDateString("en-US", { weekday: "long" });
                  const dateLabel = dateObj.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
                  const dayPresent = sessions.reduce((a, s) => a + s.presentCount, 0);
                  const dayAbsent = sessions.reduce((a, s) => a + s.absentCount, 0);
                  const dayPct = (dayPresent + dayAbsent) > 0 ? Math.round((dayPresent / (dayPresent + dayAbsent)) * 100) : 0;

                  return (
                    <div key={dateStr}>
                      {/* Date section header */}
                      <div className="flex items-center gap-3 mb-2.5">
                        <div className={`shrink-0 flex flex-col items-center justify-center w-10 h-10 rounded-xl border font-black text-sm leading-none
                          ${isToday ? "bg-zinc-900 text-white border-amber-500" : "bg-white text-slate-800 border-slate-200 shadow-xs"}`}>
                          <span className="text-base">{dateObj.getDate()}</span>
                          <span className={`text-[8px] uppercase font-black tracking-wider ${isToday ? "text-amber-400" : "text-slate-400"}`}>
                            {dateObj.toLocaleString("default", { month: "short" })}
                          </span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black text-slate-800">{dayLabel}</span>
                            {isToday && <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[9px] font-black">Today</span>}
                            <span className="text-[10px] text-slate-400 font-semibold">{dateLabel}</span>
                          </div>
                          <div className="flex items-center gap-3 mt-0.5 text-[10px] font-bold">
                            <span className="text-emerald-600">{dayPresent} present</span>
                            <span className="text-rose-500">{dayAbsent} absent</span>
                            <span className={`font-black ${dayPct >= 75 ? "text-emerald-700" : "text-rose-600"}`}>{dayPct}% avg</span>
                          </div>
                        </div>
                        <span className="shrink-0 text-[10px] text-slate-400 font-bold">
                          {sessions.length} period{sessions.length !== 1 ? "s" : ""}
                        </span>
                      </div>

                      {/* Period cards for this date */}
                      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">{sessions.map((session, idx) => {
                        if (!session.slot) return null;
                        const pct = session.percent;
                        const isGood = pct >= 75;
                        const { name: deptName, sem } = getShortClassGroup(session.slot.classGroup);
                        const circumference = 2 * Math.PI * 16; // r=16
                        const dashOffset = circumference - (pct / 100) * circumference;

                        return (
                          <div
                            key={idx}
                            onClick={() => {
                              const weekday = new Date(dateStr + "T00:00:00").toLocaleDateString("en-US", { weekday: "long" });
                              const dateFormatted = new Date(dateStr + "T00:00:00").toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

                              // Set selected cell data
                              setSelectedCell({
                                day: weekday,
                                dateStr,
                                dateFormatted,
                                time: session.slot!.time,
                                slot: session.slot,
                                type: "own"
                              });

                              // Initialize local attendance from existing session records
                              const initialAtt: Record<string, "present" | "absent" | "od" | "not_marked"> = {};
                              (session.records || []).forEach((r: any) => {
                                initialAtt[r.studentId] = (r.status as any) || "present";
                              });
                              setLocalAttendance(initialAtt);
                              setOriginalAttendance(initialAtt);
                              setAttendanceFilterStatus("all");
                              setAttendanceSearchTerm("");

                              // Directly open attendance studio in read-only view mode
                              setIsAttendanceStudioOpen(true);
                              setModalTab("attendance");
                            }}
                            className={`group relative bg-white border rounded-2xl p-4 cursor-pointer transition-all hover:shadow-card-lg hover:-translate-y-0.5 shadow-card
                                ${isGood ? "border-emerald-200 hover:border-emerald-400" : "border-rose-200 hover:border-rose-400"}`}
                          >
                            {/* Top row: subject + status dot */}
                            <div className="flex items-start justify-between gap-2 mb-3">
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-black text-slate-900 truncate leading-tight" title={session.slot.course}>
                                  {session.slot.course}
                                </p>
                                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                  <span className="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 text-[9px] font-black border border-amber-200 truncate max-w-[80px]" title={deptName}>
                                    {deptName}
                                  </span>
                                  {sem && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[9px] font-black border border-emerald-100">
                                      {sem}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* SVG circular progress ring */}
                              <div className="shrink-0 relative w-11 h-11">
                                <svg className="w-11 h-11 -rotate-90" viewBox="0 0 40 40">
                                  <circle cx="20" cy="20" r="16" fill="none" stroke={isGood ? "#d1fae5" : chart.redSoft} strokeWidth="4" />
                                  <circle
                                    cx="20" cy="20" r="16" fill="none"
                                    stroke={isGood ? chart.emerald : chart.rose}
                                    strokeWidth="4"
                                    strokeDasharray={circumference}
                                    strokeDashoffset={dashOffset}
                                    strokeLinecap="round"
                                  />
                                </svg>
                                <span className={`absolute inset-0 flex items-center justify-center text-[10px] font-black ${isGood ? "text-emerald-700" : "text-rose-600"}`}>
                                  {pct}%
                                </span>
                              </div>
                            </div>

                            {/* Present/Absent split bar */}
                            <div className="mb-2.5">
                              <div className="flex h-1.5 rounded-full overflow-hidden bg-slate-100">
                                <div className="bg-emerald-400 transition-all" style={{ width: `${pct}%` }} />
                                <div className="bg-rose-400 transition-all" style={{ width: `${100 - pct}%` }} />
                              </div>
                              <div className="flex justify-between mt-1 text-[9.5px] font-bold">
                                <span className="text-emerald-600">{session.presentCount} present</span>
                                <span className="text-rose-500">{session.absentCount} absent</span>
                              </div>
                            </div>

                            {/* Bottom row: time + room + edit button */}
                            <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
                              <div className="flex items-center gap-2 text-[10px] text-slate-500 font-semibold">
                                <Clock className="h-3 w-3 shrink-0" />
                                <span className="truncate">{session.slot.time}</span>
                                {session.slot.location && (
                                  <>
                                    <span className="text-slate-300">·</span>
                                    <MapPin className="h-3 w-3 shrink-0" />
                                    <span className="truncate">{session.slot.location}</span>
                                  </>
                                )}
                              </div>
                              {/* View + Edit button: Click to view, Edit for CM request if expired */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const weekday = new Date(dateStr + "T00:00:00").toLocaleDateString("en-US", { weekday: "long" });
                                  const dateFormatted = new Date(dateStr + "T00:00:00").toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

                                  // Check if attendance window is expired
                                  const windowCheck = checkAttendanceWindow(dateStr, session.slot!.time);
                                  const isExpired = !windowCheck.open && windowCheck.reason === "expired";

                                  // Check if already has CM approval
                                  const camKey = `${session.slot!.id}|${dateStr}`;
                                  const hasApproval = lateAttendanceCamApprovedSet.has(camKey);

                                  if (isExpired && !hasApproval) {
                                    // Show CM request modal
                                    setSelectedCell({
                                      day: weekday,
                                      dateStr,
                                      dateFormatted,
                                      time: session.slot!.time,
                                      slot: session.slot,
                                      type: "own"
                                    });
                                    setIsCamEditRequestModalOpen(true);
                                    setCamRequestReason("");
                                    setFormError("");
                                  } else {
                                    // Open attendance studio for editing (window open or has CM approval)
                                    handleCellClick(weekday, dateStr, dateFormatted, session.slot!.time);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold text-[10px] transition-all opacity-0 group-hover:opacity-100 flex items-center gap-1"
                              >
                                <span>Edit</span>
                                <ChevronRight className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}



        {/* ══════════════════════════════════════════════════════════════════════ */}
        {/* POPUP 1: COMPACT PERIOD ACTIONS (MARK ATTENDANCE VS HANDOVER)          */}
        {/* ══════════════════════════════════════════════════════════════════════ */}
        {isModalOpen && !isAttendanceStudioOpen && selectedCell && selectedCell.slot && (() => {
          const { name: deptShort, sem } = getShortClassGroup(selectedCell.slot.classGroup);
          const yearStr = getYearForClass(selectedCell.slot.classGroup);
          const shiftLabel = selectedCell.slot.shift === "shift_1" ? "Shift 1" : selectedCell.slot.shift === "shift_2" ? "Shift 2" : "General";

          const classStudents = memoizedSelectedCellStudents;
          const existingAttendance = memoizedSelectedCellAttendance;
          const alreadyMarked = existingAttendance.length > 0;
          const prevPresent = existingAttendance.filter(a => a.status === "present").length;
          const prevAbsent = existingAttendance.filter(a => a.status === "absent").length;

          const windowCheck = checkAttendanceWindow(selectedCell.dateStr, selectedCell.time);
          const camKey = `${selectedCell.slot.id}|${selectedCell.dateStr}`;
          const hasCMApproval = lateAttendanceCamApprovedSet.has(camKey);
          const pendingLateCamReq = lateAttendanceCamPendingSet.has(camKey);
          const isFuture = !windowCheck.open && windowCheck.reason === "future";
          const isDeadlineExpired = !windowCheck.open && windowCheck.reason === "expired";
          const isLocked = attendanceLockEnabled && isDeadlineExpired && !hasCMApproval;
          const approvedReq = approvedHandovers.find(h => h.slotId === selectedCell.slot!.id && h.dateStr === selectedCell.dateStr);

          // Find cell-specific late attendance request (if any)
          const cellLateRequests = requests.filter(r =>
            r.slotId === selectedCell.slot!.id &&
            r.dateStr === selectedCell.dateStr &&
            isLateAttendanceRequest(r)
          ).sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

          const cellLateReq = cellLateRequests.find(r => r.status === "approved") ||
            cellLateRequests.find(r => isAnyPendingCmRequest(r.status)) ||
            cellLateRequests[0] || null;

          const isCellPendingCM = pendingLateCamReq || (cellLateReq && isAnyPendingCmRequest(cellLateReq.status));
          const isCellApprovedCM = hasCMApproval || cellLateReq?.status === "approved";
          const isCellRejectedCM = !isCellApprovedCM && !isCellPendingCM && cellLateReq?.status === "rejected";

          return (
            <Dialog
              open={true}
              onOpenChange={(next) => { if (!next) setIsModalOpen(false); }}
              ariaLabel="Period action"
              overlayClassName="bg-slate-950/60 backdrop-blur-sm p-4"
              panelClassName="max-w-md bg-white rounded-2xl border-slate-200 p-5 space-y-0 flex flex-col overflow-hidden max-h-[90vh]"
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3.5">
                <div>
                  <h3 className="text-base font-bold text-slate-900 leading-tight">Period Action</h3>
                  <p className="text-xs text-slate-500 font-medium">Select action for this period</p>
                </div>
                <button
                  onClick={() => setIsModalOpen(false)}
                  aria-label="Close period action"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Class Info Box - Minimal & Clean */}
              <div className="p-3.5 bg-slate-50 border border-slate-100 rounded-xl mb-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900 truncate">{selectedCell.slot.course}</span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-700 shrink-0">
                    {deptShort || "Class"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 font-medium">
                  {yearStr && <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[10px] font-semibold">{yearStr}</span>}
                  {sem && <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[10px] font-semibold">{sem}</span>}
                  <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[10px] font-semibold">{shiftLabel}</span>
                  <span>•</span>
                  <span>{selectedCell.dateFormatted}</span>
                  <span>•</span>
                  <span>{formatTimeLabel(selectedCell.time)}</span>
                  {selectedCell.slot.location && (
                    <>
                      <span>•</span>
                      <span className="truncate max-w-[120px]">{selectedCell.slot.location}</span>
                    </>
                  )}
                </div>
              </div>

              {/* Future Class / Locked Window / Handed Over Notifications */}
              {isCellApprovedCM && isDeadlineExpired && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-2 mb-3">
                  <div className="flex items-center justify-between gap-2 border-b border-emerald-200/80 pb-1.5">
                    <div className="flex items-center gap-1.5 font-bold text-slate-900 text-xs">
                      <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>Attendance Unlocked by CM</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                      Approved
                    </span>
                  </div>
                  <p className="text-slate-600 text-[11.5px]">
                    Campus Manager has approved your late attendance request. Direct marking is now enabled for this period.
                  </p>
                  {cellLateReq?.reason && (
                    <div className="p-2 bg-white/90 rounded-lg border border-emerald-200 text-left text-xs text-slate-700">
                      <span className="font-bold text-slate-500 text-[10px] block uppercase tracking-wider mb-0.5">Approved Reason</span>
                      "{cellLateReq.reason.replace(/^Late Attendance Edit Request:\s*/i, "")}"
                    </div>
                  )}
                </div>
              )}

              {isCellPendingCM ? (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-3 mb-2">
                  <div className="flex items-center justify-between gap-2 border-b border-amber-200/80 pb-2">
                    <div className="flex items-center gap-2">
                      <Clock className="h-5 w-5 text-amber-600 animate-pulse shrink-0" />
                      <span className="font-bold text-slate-900 text-sm">Period Ended — Attendance Locked</span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black tracking-wider uppercase bg-amber-100 text-amber-800 border border-amber-300">
                      Pending Campus Manager (CM)
                    </span>
                  </div>

                  <p className="text-slate-600 text-xs">
                    {windowCheck.message || "This period ended. Direct marking is closed."}
                  </p>

                  <div className="p-3 bg-white/90 rounded-xl border border-amber-200 space-y-2 text-left">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 border-b border-slate-100 pb-1.5">
                      <span className="font-bold text-slate-700">Live Request Status:</span>
                      <span className="inline-flex items-center gap-1 font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                        <Clock className="w-3 h-3 animate-pulse" /> Awaiting CM Approval
                      </span>
                    </div>

                    {cellLateReq?.timestamp && (
                      <div className="text-[11px] text-slate-500">
                        <span className="font-medium text-slate-700">Submitted at:</span>{" "}
                        {new Date(cellLateReq.timestamp).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} at {new Date(cellLateReq.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    )}

                    {cellLateReq?.reason && (
                      <div className="text-xs text-slate-700">
                        <span className="font-bold text-slate-500 text-[10px] block uppercase tracking-wider mb-0.5">Submitted Reason</span>
                        "{cellLateReq.reason.replace(/^Late Attendance Edit Request:\s*/i, "")}"
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[10.5px] text-amber-800 font-medium italic">
                      Marking unlocks immediately once approved. Duplicate requests are blocked.
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await refreshAttendance();
                      }}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold border border-amber-200 shadow-2xs cursor-pointer flex items-center gap-1.5 shrink-0"
                      title="Check latest CM approval status"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Refresh Status
                    </button>
                  </div>
                </div>
              ) : isCellRejectedCM ? (
                <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 space-y-3 mb-2">
                  <div className="flex items-center justify-between gap-2 border-b border-rose-200/80 pb-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0" />
                      <span className="font-bold text-slate-900 text-sm">Request Rejected by CM</span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black tracking-wider uppercase bg-rose-100 text-rose-800 border border-rose-300">
                      Declined
                    </span>
                  </div>

                  <p className="text-slate-600 text-xs">
                    The Campus Manager declined the previous late attendance request for this period.
                  </p>

                  {cellLateReq?.headerReason && (
                    <div className="p-2.5 bg-white/90 rounded-lg border border-rose-200 text-left text-xs text-slate-700">
                      <span className="font-bold text-slate-500 text-[10px] block uppercase tracking-wider mb-0.5">CM Feedback / Note</span>
                      "{cellLateReq.headerReason}"
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setIsModalOpen(false);
                      setIsCamEditRequestModalOpen(true);
                      setCamRequestReason("");
                      setFormError("");
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-all shadow-sm cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" /> Re-request CM Approval with Updated Reason
                  </button>
                </div>
              ) : isLocked ? (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-center text-xs text-amber-900 space-y-3 mb-2">
                  <Lock className="h-6 w-6 mx-auto text-amber-600" />
                  <div>
                    <p className="font-bold text-sm text-slate-900">Period Ended — Attendance Locked</p>
                    <p className="text-slate-500 mt-1">{windowCheck.message}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsModalOpen(false);
                      setIsCamEditRequestModalOpen(true);
                      setCamRequestReason("");
                      setFormError("");
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-all shadow-sm cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" /> Request CM (Campus Manager) Approval to Mark Attendance
                  </button>
                </div>
              ) : selectedCell.type === "own" && approvedReq ? (
                <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl text-center text-xs text-slate-800 space-y-2 mb-2">
                  <CheckCircle className="h-6 w-6 mx-auto text-slate-600" />
                  <p className="font-bold">Class Handed Over</p>
                  <p className="text-slate-500">This class has been handed over to <strong>{approvedReq.coverStaffName}</strong>.</p>
                </div>
              ) : modalTab === "attendance" ? (
                <>
                  {/* Future-period note: marking stays locked, but handover is still allowed */}
                  {isFuture && (
                    <div className="p-4 bg-sky-50 border border-sky-200 rounded-xl text-center text-xs text-sky-900 space-y-2 mb-2">
                      <Clock className="h-6 w-6 mx-auto text-sky-600" />
                      <div>
                        <p className="font-bold text-sm text-slate-900">Class Has Not Started Yet</p>
                        <p className="text-slate-500 mt-1">
                          Attendance cannot be marked in advance for future classes. Marking unlocks when this period begins ({formatTimeLabel(selectedCell.time)} on {selectedCell.dateFormatted}).
                        </p>
                      </div>
                    </div>
                  )}
                  {/* Two Distinct Action Choices */}
                  <div className="space-y-3">
                  {/* Choice 1: Mark Attendance */}
                  <button
                    type="button"
                    disabled={isFuture}
                    onClick={() => {
                      if (isFuture) return;
                      setIsModalOpen(false);
                      setAttendanceFilterStatus("all");
                      setAttendanceSearchTerm("");
                      setIsAttendanceStudioOpen(true);
                    }}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all shadow-2xs group flex items-start gap-3 ${isFuture
                        ? "bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed"
                        : "border-slate-200 bg-white hover:border-slate-400 hover:bg-slate-50 cursor-pointer"
                      }`}
                    title={isFuture ? "Cannot mark attendance for a future class" : undefined}
                  >
                    <div className="p-2 rounded-lg bg-slate-100 text-slate-700 group-hover:bg-slate-900 group-hover:text-white transition-colors shrink-0 mt-0.5">
                      <CheckCircle className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="font-bold text-sm text-slate-900">
                          Mark Attendance
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                          {classStudents.length} Students
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-normal leading-relaxed">
                        Open student roster to mark, edit, or verify attendance.
                      </p>
                      {alreadyMarked ? (
                        <div className="text-[11px] font-medium text-emerald-700 mt-2 flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> Marked: {prevPresent} Present, {prevAbsent} Absent
                        </div>
                      ) : (
                        <div className="text-[11px] font-medium text-slate-400 mt-2">
                          Not marked yet
                        </div>
                      )}
                    </div>
                  </button>

                  {/* Choice 2: Request Handover */}
                  <button
                    type="button"
                    onClick={() => setModalTab("handover")}
                    className="w-full text-left p-3.5 rounded-xl border border-slate-100 bg-white hover:border-slate-400 hover:bg-slate-50 transition-all shadow-2xs cursor-pointer group flex items-start gap-3"
                  >
                    <div className="p-2 rounded-lg bg-slate-100 text-slate-700 group-hover:bg-slate-900 group-hover:text-white transition-colors shrink-0 mt-0.5">
                      <Send className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="font-bold text-sm text-slate-900">
                          Request Handover
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                          Substitution
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-normal leading-relaxed">
                        Delegate this period to a peer faculty mentor in your department.
                      </p>
                    </div>
                  </button>
                </div>
              </>
              ) : (
                /* Handover Submission Form */
                <form onSubmit={submitAction} className="flex-1 flex flex-col min-h-0 space-y-3 overflow-y-auto overscroll-contain">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setModalTab("attendance")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" /> Back to Actions
                    </button>
                    <span className="text-xs font-bold text-slate-800">Handover Request</span>
                  </div>

                  {formError && (
                    <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600 flex items-start gap-1.5" role="alert">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{formError} <span className="font-semibold">Check the fields above, fix anything missing, then try again.</span></span>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700">Select Covering Staff</label>
                    <select
                      value={targetStaffId}
                      onChange={(e) => setTargetStaffId(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-medium focus:outline-none focus:border-slate-900"
                      aria-label="Select Covering Staff"
                    >
                      <option value="">-- Choose Covering Staff --</option>
                      {memoizedCoveringStaff.map(m => (
                        <option key={m.id} value={m.id} disabled={m.isOccupied}>
                          {m.isOccupied ? `[Occupied] ` : ""}{m.name}{m.badge}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700">Reason for Handover</label>
                    <textarea
                      rows={3}
                      placeholder="e.g. Attending conference / Medical leave..."
                      value={reasonText}
                      onChange={(e) => setReasonText(e.target.value)}
                      className="w-full bg-sunken border border-slate-200 inset-shadow-well focus:bg-white dark:focus:bg-[var(--surface-1)] rounded-xl p-2.5 text-xs text-slate-800 focus:outline-none focus:border-slate-900"
                      aria-label="Reason for Handover"
                    />
                  </div>

                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setModalTab("attendance")}
                      className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2 rounded-xl text-xs transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={swapSubmitting}
                      className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-bold py-2 rounded-xl text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      {swapSubmitting ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Submitting...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>Submit Request</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* Close Button Footer */}
              <div className="pt-3 border-t border-slate-100 mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </Dialog>
          );
        })()}

        {/* ══════════════════════════════════════════════════════════════════════ */}
        {/* POPUP 2: DEDICATED FULL-SCREEN ATTENDANCE STUDIO                      */}
        {/* ══════════════════════════════════════════════════════════════════════ */}
        {isAttendanceStudioOpen && selectedCell && selectedCell.slot && (() => {
          const { name: deptShort, sem } = getShortClassGroup(selectedCell.slot.classGroup);
          const yearStr = getYearForClass(selectedCell.slot.classGroup);

          const classStudents = memoizedSelectedCellStudents;

          const today = new Date();
          const y = today.getFullYear();
          const m = String(today.getMonth() + 1).padStart(2, '0');
          const d = String(today.getDate()).padStart(2, '0');
          const todayStr = `${y}-${m}-${d}`;

          const windowCheck = checkAttendanceWindow(selectedCell.dateStr, selectedCell.time);
          const isFuture = !windowCheck.open && windowCheck.reason === "future";
          const isLocked = attendanceLockEnabled && !windowCheck.open && windowCheck.reason === "expired";

          // Check if CM has approved late attendance edit for this session
          const camKey = `${selectedCell.slot.id}|${selectedCell.dateStr}`;
          const hasCMApproval = lateAttendanceCamApprovedSet.has(camKey);

          // Allow editing if: lock is disabled OR window is open OR has CM approval for late edit. Block future periods unconditionally.
          const isPastDay = isFuture || (attendanceLockEnabled && ((selectedCell.dateStr < todayStr || isLocked) && !hasCMApproval));
          const hasSessionAttendance = studentAttendance.some(
            a => a.slotId === selectedCell.slot!.id && a.dateStr === selectedCell.dateStr
          );
          const isRegularOwnSession = selectedCell.type !== "covering" && attendanceType === "Regular";
          const hasVerifiedWeeklyPlan = !isRegularOwnSession || !!matchedPlannedTask;
          const attendanceIsReadOnly = isPastDay || hasSessionAttendance;

          const presentCount = classStudents.filter(s => (localAttendance[s.id] || "present") === "present").length;
          const absentCount = classStudents.filter(s => localAttendance[s.id] === "absent").length;
          const odCount = classStudents.filter(s => localAttendance[s.id] === "od").length;

          const filteredStudents = memoizedFilteredStudents;

          const setStudentStatus = (studentId: string, status: "present" | "absent" | "od") => {
            if (attendanceIsReadOnly) return;
            setLocalAttendance(prev => ({
              ...prev,
              [studentId]: status
            }));
          };

          const handleToggleStudent = (studentId: string) => {
            if (attendanceIsReadOnly) return;
            setLocalAttendance(prev => {
              const cur = prev[studentId] || "present";
              let next: "present" | "absent" | "od" = "absent";
              if (cur === "present") next = "absent";
              else if (cur === "absent") next = "od";
              else next = "present";
              return { ...prev, [studentId]: next };
            });
          };

          const handleMarkAll = (status: "present" | "absent" | "od") => {
            if (attendanceIsReadOnly) return;
            const updated: Record<string, "present" | "absent" | "od" | "not_marked"> = {};
            classStudents.forEach(s => {
              updated[s.id] = status;
            });
            setLocalAttendance(updated);
          };

          const handleSaveAttendance = async () => {
            if (hasSessionAttendance) {
              setFormError("Attendance has already been submitted for this period and is locked. Contact the Campus Manager (CM) if a correction is required.");
              return;
            }
            if (isRegularOwnSession && !weeklyPlansLoaded) {
              setFormError("Checking the SME-verified weekly plan. Please wait and try again.");
              return;
            }
            if (!hasVerifiedWeeklyPlan) {
              setFormError("A matching SME-verified weekly plan is required before marking attendance for this regular class.");
              return;
            }
            // ── Day config pre-flight guard ──────────────────────────────
            if (!isDayConfigSet) {
              setFormError("Day order/type has not been configured for this date. The CM must set the day schedule before you can mark attendance.");
              return;
            }
            // ── End day config guard ──────────────────────────────────────

            const windowCheck = checkAttendanceWindow(selectedCell.dateStr, selectedCell.time);
            if (windowCheck.reason === "future" || selectedCell.dateStr > todayStr) {
              setFormError("Class has not started yet. You cannot mark attendance for a future period or date.");
              return;
            }
            if (attendanceLockEnabled && !windowCheck.open && windowCheck.reason === "expired" && !hasCMApproval) {
              setFormError(windowCheck.message || "Attendance window is closed.");
              return;
            }

            if (matchedPlannedTask && selectedCell.type !== "covering" && attendanceType === "Regular" && selectedCell.dateStr === todayStr) {
              if (!planVerificationChoice) {
                setFormError("Please verify the weekly plan status (Conducted as Planned, with Changes, or Not Conducted) before saving attendance.");
                return;
              }
            }

            const proceed = await showConfirm({
              title: "Submit attendance? This locks the record",
              message: `Submit attendance for ${selectedCell.slot!.course} on ${selectedCell.dateStr}? ${presentCount} present, ${absentCount} absent, ${odCount} on duty. Once submitted the record locks, and corrections need Campus Manager (CM) approval.`,
              confirmLabel: "Submit attendance",
            });
            if (!proceed) return;
            setIsSubmittingAttendance(true);
            setFormError("");
            try {
              const attendancePayload = classStudents.map(s => ({
                studentId: s.id,
                status: localAttendance[s.id] || "present"
              }));

              let finalSubject = selectedCell.slot!.course;
              if (selectedCell.type === "covering") {
                if (handoverSubject === "substitute_own" && selectedSubjName) {
                  finalSubject = selectedSubjName;
                } else if (handoverSubject === "custom" && customSubjName.trim()) {
                  finalSubject = customSubjName.trim();
                }
              }

              const res = await markAttendance(
                selectedCell.slot!.id,
                selectedCell.dateStr,
                attendancePayload,
                selectedCell.type === "covering" ? finalSubject : undefined,
                attendanceType,
                attendanceMode,
                attendanceType === "Non-Regular" ? attendanceTypeSub : undefined
              );
              if (res.success) {
                setIsAttendanceStudioOpen(false);
                toast("Attendance saved and verified successfully!", "success");

                // ── Weekly Plan verification → Academic Tracker provenance entry ──
                // Best-effort and strictly post-save: a tracker failure can never
                // affect the already-committed attendance. Only for the mentor's own
                // Regular sessions on today's date (tracker accepts today only).
                if (matchedPlannedTask && selectedCell.type !== "covering" && attendanceType === "Regular" && selectedCell.dateStr === todayStr) {
                  const effectiveTopic = planVerificationChoice === "with_changes"
                    ? (planActualTopic.trim() || String(matchedPlannedTask.task.topic))
                    : String(matchedPlannedTask.task.topic);
                  const conductedStatus = planVerificationChoice === "not_conducted" ? "Not Conducted" : "Conducted";
                  // Human-readable delivery remarks — plan linkage lives in the
                  // dedicated weekly_plan_id / weekly_plan_week columns, so the
                  // remarks stay clean prose without machine identifiers.
                  const plannedTopic = String(matchedPlannedTask.task.topic);
                  const planUnit = String(matchedPlannedTask.plan.unit || "").trim();
                  const planRemark = planVerificationChoice === "as_planned"
                    ? `Conducted exactly as planned in the Week ${matchedPlannedTask.plan.week_number} weekly plan${planUnit ? ` (${planUnit})` : ""}. Class delivered on the approved topic "${plannedTopic}".`
                    : planVerificationChoice === "with_changes"
                      ? `Delivered as per the Week ${matchedPlannedTask.plan.week_number} weekly plan, with a topic adjustment${planUnit ? ` in ${planUnit}` : ""} — planned: "${plannedTopic}", actually conducted: "${effectiveTopic}".`
                      : `Scheduled in the Week ${matchedPlannedTask.plan.week_number} weekly plan${planUnit ? ` (${planUnit})` : ""} for topic "${plannedTopic}", but the class was not conducted during this period.`;
                  try {
                    await saveAcademicTrackerEntry({
                      date: selectedCell.dateStr,
                      periodSlot: selectedCell.slot?.time || selectedCell.time || "",
                      classGroup: selectedCell.slot?.classGroup || "",
                      subject: selectedCell.slot?.course || matchedPlannedTask.plan.subject || "",
                      unit: matchedPlannedTask.plan.unit || "Unit 1",
                      topic: effectiveTopic,
                      comments: planRemark,
                      status: conductedStatus,
                      mentorId: currentMentor.id,
                      mentorName: currentMentor.name,
                      collegeId: currentMentor.college_id || "",
                      ...({
                        weeklyPlanId: matchedPlannedTask.plan.id,
                        weeklyPlanWeek: matchedPlannedTask.plan.week_number
                      } as any)
                    });
                    if (planVerificationChoice === "not_conducted") {
                      toast("Period flagged as Not Conducted in Academic Tracker.", "info");
                    }
                  } catch { /* never block the attendance flow on tracker errors */ }
                } else if (matchedPlannedTask && planVerificationChoice === "not_conducted" && (selectedCell.type === "covering" || attendanceType !== "Regular" || selectedCell.dateStr !== todayStr)) {
                  toast("Weekly plan verification is only recorded for your own Regular periods marked today.", "info");
                }
              } else {
                const msg = res.message || "Failed to mark attendance.";
                setFormError(msg);
                toast(msg, "error", { action: { label: "Retry", onClick: () => { void handleSaveAttendance(); } }, durationMs: 10000 });
              }
            } catch (err: any) {
              const msg = err.message || "Something went wrong.";
              setFormError(msg);
              toast(msg, "error", { action: { label: "Retry", onClick: () => { void handleSaveAttendance(); } }, durationMs: 10000 });
            } finally {
              setIsSubmittingAttendance(false);
            }
          };

          return (
            <Dialog
              open={true}
              onOpenChange={(next) => { if (!next) setIsAttendanceStudioOpen(false); }}
              ariaLabel={`Attendance — ${selectedCell.slot.course}`}
              overlayClassName="bg-slate-950/60 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto"
              panelClassName="max-w-5xl h-[90vh] max-h-[90vh] bg-white rounded-2xl border-slate-200 p-0 space-y-0 flex flex-col overflow-hidden"
            >

              {/* Full-modal saving overlay — blocks UI during re-render after attendance submit */}
              {isSubmittingAttendance && (
                <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-white/80 backdrop-blur-xs rounded-2xl gap-3">
                  <Loader2 className="w-8 h-8 animate-spin text-amber-600" />
                  <p className="text-sm font-bold text-slate-700">Saving attendance records…</p>
                  <p className="text-xs text-slate-400">Please wait, updating {classStudents.length} students</p>
                </div>
              )}
              <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-slate-900 leading-tight">
                        Attendance — {selectedCell.slot.course}
                      </h3>
                          {(isPastDay || hasSessionAttendance) && (
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-amber-100 text-amber-700 border border-amber-200 uppercase tracking-wider">
                            {hasSessionAttendance ? "Submitted · Locked" : "View Only"}
                        </span>
                      )}
                      {!isPastDay && hasCMApproval && (
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 border border-emerald-200 uppercase tracking-wider">
                          CM Approved
                        </span>
                      )}
                      {!attendanceLockEnabled && (
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300 uppercase tracking-wider flex items-center gap-1">
                          <Unlock className="w-3 h-3" /> Lock Disabled by Admin
                        </span>
                      )}
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                        {deptShort || "Class"}
                      </span>
                      {yearStr && <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-50 text-slate-600 border border-slate-200">{yearStr}</span>}
                      {sem && <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-50 text-slate-600 border border-slate-200">{sem}</span>}
                    </div>
                    <p className="text-xs text-slate-500 font-medium mt-0.5 flex items-center gap-2">
                      <span>{selectedCell.dateFormatted}</span>
                      <span>•</span>
                      <span>{formatTimeLabel(selectedCell.time)}</span>
                      {selectedCell.slot.location && (
                        <>
                          <span>•</span>
                          <span>{selectedCell.slot.location}</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsAttendanceStudioOpen(false)}
                  aria-label="Close attendance studio"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Lock Disabled by Admin Banner */}
              {!attendanceLockEnabled && (
                <div className="px-5 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center gap-2 shrink-0 text-emerald-800 text-xs font-semibold">
                  <Unlock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Attendance Marking Lock is currently disabled by Administrator. Retroactive and past period marking is open.</span>
                </div>
              )}

              {/* Day Config Status Banner */}
              {!isDayConfigSet && (
                <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 flex items-start gap-2.5 shrink-0">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0 flex items-start gap-3 flex-wrap">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-amber-800">Day Order Not Configured</p>
                      <p className="text-[11px] text-amber-700 font-medium mt-0.5">
                        The CM has not set a day order or day type for <span className="font-bold">{selectedCell.dateFormatted}</span>. Attendance cannot be saved until the CM configures this date in the Daily Schedule.
                      </p>
                    </div>
                    {(() => {
                      const isRemindCooldown = Boolean(selectedCell?.dateStr && lastRemindedCmAt[selectedCell.dateStr] && (Date.now() - (lastRemindedCmAt[selectedCell.dateStr] || 0) < 60000));
                      return (
                        <button
                          type="button"
                          onClick={() => handleRemindCm(selectedCell.dateStr, selectedCell.dateFormatted)}
                          disabled={isRemindingCm || isRemindCooldown}
                          className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-extrabold shadow-xs transition-all disabled:cursor-not-allowed ${
                            isRemindCooldown
                              ? "bg-emerald-600/90 text-white border border-emerald-700/40 cursor-default opacity-90"
                              : "bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white border border-amber-700/40 disabled:opacity-60"
                          }`}
                        >
                          {isRemindingCm ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Reminding…
                            </>
                          ) : isRemindCooldown ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-100" />
                              Reminded
                            </>
                          ) : (
                            <>
                              <BellRing className="w-3.5 h-3.5" />
                              Remind CM
                            </>
                          )}
                        </button>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* Weekly Plan Status Banner */}
              {isRegularOwnSession && !hasVerifiedWeeklyPlan && (
                <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 flex items-start gap-2.5 shrink-0">
                  <CalendarRange className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0 flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-amber-900">SME-Verified Weekly Teaching Plan Required</p>
                      <p className="text-[11px] text-amber-700 font-medium mt-0.5">
                        Attendance submission requires an approved Weekly Teaching Plan matching this subject and class. Author or check your plan to proceed.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAttendanceStudioOpen(false);
                        setIsModalOpen(false);
                        setActiveTab("weekly_plan");
                      }}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-extrabold bg-amber-600 hover:bg-amber-700 text-white shadow-xs transition-all cursor-pointer"
                    >
                      <CalendarRange className="w-3.5 h-3.5" />
                      <span>Open Weekly Teaching Plan</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}
              {isDayConfigSet && dayConfigDetails && dayConfigDetails.day_type === "holiday" && (
                <div className="px-5 py-2.5 bg-rose-50 border-b border-rose-200 flex items-start gap-2.5 shrink-0">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-rose-800">Holiday — Attendance Blocked</p>
                    <p className="text-[11px] text-rose-700 font-medium mt-0.5">
                      This date is marked as a <span className="font-bold">Holiday</span> by the CM. Attendance cannot be recorded.
                      {dayConfigDetails.notes ? <span> Note: {dayConfigDetails.notes}</span> : null}
                    </p>
                  </div>
                </div>
              )}
              {isDayConfigSet && dayConfigDetails && dayConfigDetails.day_type !== "holiday" && (
                <div className="px-5 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-2 shrink-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-200 uppercase tracking-wider">
                      {dayConfigDetails.day_order && dayConfigDetails.day_order !== "None" ? dayConfigDetails.day_order : "No Order"}
                    </span>
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider border ${dayConfigDetails.day_type === "event" ? "bg-amber-50 text-amber-700 border-amber-200" :
                        dayConfigDetails.day_type === "exam_day" ? "bg-amber-50 text-amber-800 border-amber-200" :
                          "bg-emerald-50 text-emerald-700 border-emerald-200"
                      }`}>
                      {dayConfigDetails.day_type === "exam_day" ? "Exam Day" : dayConfigDetails.day_type === "event" ? "Campus Event" : "Working Day"}
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 uppercase tracking-wider">
                      {dayConfigDetails.session_mode || "Offline"}
                    </span>
                    {dayConfigDetails.notes ? (
                      <span className="text-[11px] text-slate-500 font-medium truncate max-w-[220px]" title={dayConfigDetails.notes}>
                        {dayConfigDetails.notes}
                      </span>
                    ) : null}
                  </div>
                </div>
              )}

              {/* A matching verified plan is required before marking regular own classes. */}
              {isRegularOwnSession && !matchedPlannedTask && (
                <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 flex items-start gap-2.5 shrink-0">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-900">
                    <p className="font-bold">{weeklyPlansLoaded ? "Attendance is locked until the weekly plan is SME-verified." : "Checking for an SME-verified weekly plan…"}</p>
                    {weeklyPlansLoaded && <p className="text-[11px] mt-0.5">A verified plan must match this subject, class, date, and period.</p>}
                  </div>
                </div>
              )}
              {hasSessionAttendance && (
                <div className="px-5 py-2.5 bg-slate-100 border-b border-slate-200 flex items-start gap-2.5 shrink-0">
                  <Lock className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                  <p className="text-xs text-slate-700"><strong>Attendance submitted and locked.</strong> Contact the Campus Manager (CM) if a correction is required.</p>
                </div>
              )}
              {/* ── Weekly Plan Verification Panel ── */}
              {matchedPlannedTask && selectedCell.type !== "covering" && (
                <div className="px-5 py-2.5 bg-emerald-50/60 border-b border-emerald-100 flex items-start gap-2.5 shrink-0">
                  <CalendarRange className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-xs font-bold text-emerald-900">Weekly Plan Verification — Week {matchedPlannedTask.plan.week_number}</p>
                      <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 uppercase tracking-wider">
                        Verified Plan
                      </span>
                      {matchedPlannedTask.plan.unit ? (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 uppercase tracking-wider">
                          {matchedPlannedTask.plan.unit}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[11px] text-emerald-800 font-semibold mt-0.5 leading-relaxed">
                      Planned: {String(matchedPlannedTask.task.topic)}
                      {matchedPlannedTask.task.objectives ? <span className="text-emerald-700/80 font-medium"> — {String(matchedPlannedTask.task.objectives)}</span> : null}
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                      {([
                        ["as_planned", "Conducted as Planned"],
                        ["with_changes", "Conducted with Changes"],
                        ["not_conducted", "Not Conducted"]
                      ] as const).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          disabled={attendanceIsReadOnly}
                          onClick={() => setPlanVerificationChoice(val)}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold transition-all cursor-pointer border disabled:opacity-50 disabled:cursor-not-allowed ${planVerificationChoice === val
                              ? val === "not_conducted"
                                ? "bg-rose-600 border-rose-600 text-white shadow-xs"
                                : "bg-emerald-600 border-emerald-600 text-white shadow-xs"
                              : "bg-white border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                            }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {planVerificationChoice === "with_changes" && (
                      <input
                        type="text"
                        value={planActualTopic}
                        onChange={(e) => setPlanActualTopic(e.target.value)}
                        placeholder="Actual topic conducted…"
                        className="mt-1.5 w-full max-w-md px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-white text-[11px] font-semibold text-slate-800 focus:outline-none focus:border-emerald-500"
                      />
                    )}
                    {planVerificationChoice !== "not_conducted" && matchedPlannedTask.task.materialUrl ? (
                      <a
                        href={String(matchedPlannedTask.task.materialUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 mt-1 text-[10.5px] font-bold text-emerald-700 underline hover:text-emerald-900"
                      >
                        Planned Material <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : null}
                  </div>
                </div>
              )}
              {!matchedPlannedTask && weeklyPlansLoaded && selectedCell.type !== "covering" && !isPastDay && !hasSessionAttendance && (
                <div className="px-5 py-1.5 bg-slate-50/60 border-b border-slate-100 flex items-center gap-2 shrink-0">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">No approved Weekly Plan match for this period</span>
                </div>
              )}

              {/* Minimal Top Toolbar: Clean Segmented Filter & Search */}
              <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-col md:flex-row items-center justify-between gap-3 shrink-0">
                {/* Segmented Filter Pills */}
                <div className="flex items-center bg-slate-200/60 p-1 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setAttendanceFilterStatus("all")}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${attendanceFilterStatus === "all" ? "bg-white text-slate-900 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"
                      }`}
                  >
                    All ({classStudents.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttendanceFilterStatus("present")}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${attendanceFilterStatus === "present" ? "bg-white text-slate-900 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"
                      }`}
                  >
                    Present ({presentCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttendanceFilterStatus("absent")}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${attendanceFilterStatus === "absent" ? "bg-white text-slate-900 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"
                      }`}
                  >
                    Absent ({absentCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttendanceFilterStatus("od")}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${attendanceFilterStatus === "od" ? "bg-white text-slate-900 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"
                      }`}
                  >
                    OD ({odCount})
                  </button>
                </div>

                {/* Search & Actions */}
                <div className="flex items-center gap-2 w-full md:w-auto">
                  <div className="relative flex-1 md:w-56">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search student or roll..."
                      value={attendanceSearchTerm}
                      onChange={(e) => setAttendanceSearchTerm(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg pl-8 pr-7 py-1 text-xs text-slate-800 focus:outline-none focus:border-slate-400 font-semibold"
                    />
                    {attendanceSearchTerm && (
                      <button
                        type="button"
                        onClick={() => setAttendanceSearchTerm("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                        title="Clear search"
                        aria-label="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {!attendanceIsReadOnly && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMarkAll("present")}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
                      >
                        All Present
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMarkAll("absent")}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
                      >
                        All Absent
                      </button>
                      <button
                        type="button"
                        onClick={() => setLocalAttendance(originalAttendance)}
                        className="px-2 py-1 text-slate-500 hover:text-slate-800 font-semibold text-xs cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {formError && (
                <div className="p-3 mx-4 mt-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-xs text-red-600 shrink-0" role="alert">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError} <span className="font-semibold">Check the fields above, fix anything missing, then try again.</span></span>
                </div>
              )}

              {/* Roster Cards Grid - Clean Neutral Cards */}
              <div className="flex-1 overflow-y-auto p-4 bg-slate-50/40">
                {filteredStudents.length === 0 ? (
                  <div className="py-16 text-center text-slate-400 text-xs font-medium">
                    No students match your search or filter.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {filteredStudents.map((st, idx) => {
                      const status = localAttendance[st.id] || "present";
                      return (
                        <div
                          key={st.id}
                          role={attendanceIsReadOnly ? undefined : "button"}
                          tabIndex={attendanceIsReadOnly ? undefined : 0}
                          aria-disabled={attendanceIsReadOnly || undefined}
                          aria-label={attendanceIsReadOnly
                            ? `${st.name} (${st.id}) — marked ${status}, attendance is locked`
                            : `${st.name} (${st.id}) — marked ${status}. Press Enter or Space to change status.`}
                          onKeyDown={(e) => {
                            // Inner Present/Absent/OD buttons keep their own Space/Enter handling.
                            if (e.target !== e.currentTarget) return;
                            if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
                              e.preventDefault();
                              handleToggleStudent(st.id);
                            }
                          }}
                          onClick={() => handleToggleStudent(st.id)}
                          className={`px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-slate-300 bg-white transition-all flex items-center justify-between gap-3 select-none shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-1 ${attendanceIsReadOnly ? "cursor-not-allowed opacity-80" : "cursor-pointer"}`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-6 h-6 rounded-md bg-slate-100 text-slate-600 font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-xs text-slate-900 truncate">{st.name}</p>
                              <p className="font-mono tabular-nums text-xs font-bold text-slate-600 mt-0.5">{st.id}</p>
                            </div>
                          </div>

                          {/* 3 Status Switcher Pill */}
                          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200/70 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              disabled={attendanceIsReadOnly}
                              onClick={() => setStudentStatus(st.id, "present")}
                              className={`px-3.5 py-2 sm:px-2.5 sm:py-1 min-h-[44px] sm:min-h-[32px] rounded-md text-xs transition-all cursor-pointer ${status === "present"
                                ? "bg-emerald-600 text-white font-bold shadow-xs"
                                : "text-slate-500 hover:text-slate-900 font-medium"
                                }`}
                            >
                              Present
                            </button>
                            <button
                              type="button"
                              disabled={attendanceIsReadOnly}
                              onClick={() => setStudentStatus(st.id, "absent")}
                              className={`px-3.5 py-2 sm:px-2.5 sm:py-1 min-h-[44px] sm:min-h-[32px] rounded-md text-xs transition-all cursor-pointer ${status === "absent"
                                ? "bg-rose-600 text-white font-bold shadow-xs"
                                : "text-slate-500 hover:text-rose-700 font-medium"
                                }`}
                            >
                              Absent
                            </button>
                            <button
                              type="button"
                              disabled={attendanceIsReadOnly}
                              onClick={() => setStudentStatus(st.id, "od")}
                              className={`px-3.5 py-2 sm:px-2.5 sm:py-1 min-h-[44px] sm:min-h-[32px] rounded-md text-xs transition-all cursor-pointer ${status === "od"
                                ? "bg-amber-600 text-white font-bold shadow-xs"
                                : "text-slate-500 hover:text-amber-700 font-medium"
                                }`}
                            >
                              OD
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Studio Bottom Footer */}
              <div className="px-3.5 sm:px-5 py-3.5 bg-white border-t border-slate-200 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsAttendanceStudioOpen(false);
                    setIsModalOpen(true);
                  }}
                  className="px-3.5 py-2 min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors cursor-pointer flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" /> Back to Options
                </button>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    onClick={() => setIsAttendanceStudioOpen(false)}
                    className="px-4 py-2 min-h-[40px] rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAttendance}
                    disabled={isSubmittingAttendance || attendanceIsReadOnly || !hasVerifiedWeeklyPlan || (isRegularOwnSession && !weeklyPlansLoaded) || !isDayConfigSet || (isDayConfigSet && dayConfigDetails?.day_type === "holiday")}
                    className="px-5 py-2 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed flex-1 sm:flex-initial"
                    title={hasSessionAttendance ? "Attendance has already been submitted for this period" : !hasVerifiedWeeklyPlan ? "A matching SME-verified weekly plan is required" : !isDayConfigSet ? "CM must configure day order for this date first" : (dayConfigDetails?.day_type === "holiday" ? "Attendance cannot be marked on a holiday" : undefined)}
                  >
                    {isSubmittingAttendance ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                        <span>Saving Attendance...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Save &amp; Submit Attendance ({classStudents.length} Students)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </Dialog>
          );
        })()}

        {/* ══════════════════════════════════════════════════════════════════════ */}
        {/* POPUP 3: REQUEST CM EDIT PERMISSION FOR LATE ATTENDANCE              */}
        {/* ══════════════════════════════════════════════════════════════════════ */}
        {isCamEditRequestModalOpen && selectedCell && selectedCell.slot && (() => {
          const { name: deptShort, sem } = getShortClassGroup(selectedCell.slot.classGroup);

          const isCellAlreadyPending = requests.some(r =>
            r.slotId === selectedCell.slot!.id &&
            r.dateStr === selectedCell.dateStr &&
            isAnyPendingCmRequest(r.status) &&
            isLateAttendanceRequest(r)
          );

          const handleSubmitCamRequest = async (e: React.FormEvent) => {
            e.preventDefault();
            if (isCellAlreadyPending) {
              setFormError("A request for this session is already pending CM approval.");
              return;
            }
            if (swapSubmitting) return;
            if (!camRequestReason.trim()) {
              setFormError("Please provide a reason for requesting edit permission.");
              return;
            }

            setSwapSubmitting(true);
            setFormError("");

            try {
              // Submit as a handover request with special markers for CM late attendance approval
              await requestHandover(
                currentMentor.id,
                selectedCell.slot!.id,
                selectedCell.dateStr,
                selectedCell.dateFormatted,
                "cam_approval", // Normalized targetStaffId marker
                `Late Attendance Edit Request: ${camRequestReason.trim()}`,
                selectedCell.slot?.course,
                selectedCell.slot?.classGroup,
                "CM Approval (Late Attendance Edit)",
                "late_attendance"
              );

              setIsCamEditRequestModalOpen(false);
              setCamRequestReason("");
              toast("CM edit permission request submitted successfully!", "success");
            } catch (err: any) {
              setFormError(err.message || "Something went wrong.");
            } finally {
              setSwapSubmitting(false);
            }
          };

          return (
            <Dialog
              open={true}
              onOpenChange={(next) => {
                if (!next) {
                  setIsCamEditRequestModalOpen(false);
                  setCamRequestReason("");
                  setFormError("");
                }
              }}
              ariaLabel="Request edit permission for locked attendance"
              overlayClassName="bg-slate-950/60 backdrop-blur-sm p-4"
              panelClassName="max-w-lg bg-white rounded-2xl border-slate-200 p-6 space-y-0 flex flex-col overflow-hidden max-h-[90vh]"
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 leading-tight flex items-center gap-2">
                    <AlertCircle className="w-5 h-5 text-amber-600" />
                    Request Edit Permission
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-1">
                    This attendance record is locked. Request Campus Manager (CM) approval to edit.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setIsCamEditRequestModalOpen(false);
                    setCamRequestReason("");
                    setFormError("");
                  }}
                  aria-label="Close edit permission request"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Session Details Card */}
              <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl mb-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900 truncate">{selectedCell.slot.course}</span>
                  <span className="text-[11px] font-semibold px-2 py-1 rounded-md bg-amber-100 text-amber-700 shrink-0">
                    {deptShort || "Class"}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-600 font-medium flex-wrap">
                  <span className="flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" />
                    {selectedCell.dateFormatted}
                  </span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {formatTimeLabel(selectedCell.time)}
                  </span>
                  {selectedCell.slot.location && (
                    <>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {selectedCell.slot.location}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Info Banner */}
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl mb-4 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900">
                  <p className="font-bold mb-1">Attendance window has expired</p>
                  <p className="text-amber-700">
                    This session is past the standard edit window. Your request will be sent to the Campus Manager (CM) for approval.
                  </p>
                </div>
              </div>

              {isCellAlreadyPending && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-xs text-amber-900 mb-4">
                  <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5 animate-pulse" />
                  <div>
                    <p className="font-bold">Request Already Submitted</p>
                    <p className="text-amber-800 text-[11px] mt-0.5">
                      A request for this period is already awaiting Campus Manager review. Repeated or duplicate requests are not permitted.
                    </p>
                  </div>
                </div>
              )}

              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-xs text-red-600 mb-4" role="alert">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError} <span className="font-semibold">Check the fields above, fix anything missing, then try again.</span></span>
                </div>
              )}

              {/* Form */}
              <form onSubmit={handleSubmitCamRequest} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 block">
                    Reason for Edit Request <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={4}
                    placeholder="e.g., Student reported technical issues during online class, need to update attendance..."
                    value={camRequestReason}
                    onChange={(e) => setCamRequestReason(e.target.value)}
                    disabled={isCellAlreadyPending}
                    className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs text-slate-800 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 focus:ring-2 focus:ring-amber-200 disabled:opacity-60 disabled:bg-slate-50"
                    required
                    aria-label="Reason for Edit Request"
                  />
                  <p className="text-[11px] text-slate-400 font-medium">
                    Provide a clear justification for why this attendance record needs to be modified after the deadline.
                  </p>
                </div>

                {/* Action Buttons */}
                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCamEditRequestModalOpen(false);
                      setCamRequestReason("");
                      setFormError("");
                    }}
                    className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2.5 rounded-xl text-xs transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={swapSubmitting || isCellAlreadyPending || !camRequestReason.trim()}
                    className="flex-1 bg-zinc-900 hover:bg-zinc-800 text-white border border-white/10 font-bold py-2.5 rounded-xl text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {swapSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Submitting...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>Submit Request to CM</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </Dialog>
          );
        })()}
    </>
  );
};
