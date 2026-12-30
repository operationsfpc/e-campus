"use client";

// NOTE: Slice 6 extraction — shared attendance/timetable state still lives in
// MentorDashboard and is passed in as props. Tighten these types when the
// attendance state moves into its own hook (planned consolidation).
import React from "react";
import { Card } from "@/components/ui/card";
import { LoadingButton } from "@/components/ui/LoadingButton";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { formatTimeLabel, resolveSubjectKindBadge } from "@/lib/utils";
import { SubjectKindBadgePill } from "@/components/ui/subject-kind-badge";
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
  const { requests, approvedHandovers, currentMentor, weekDates, requestHandover, students, studentAttendance, markAttendance, refreshData, refreshAttendance, saveAcademicTrackerEntry, attendanceLockEnabled, subjectsList } = useApp();
  const { toast, confirm: showConfirm } = useToast();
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
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    {filtered.length} session{filtered.length !== 1 ? "s" : ""} · {monthAvg}% avg · {monthPresent}P / {monthAbsent}A
                    {attCalendarClassFilter !== "all" && <span className="ml-1 text-amber-700">· {attCalendarClassFilter}</span>}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Class filter */}
                  <select aria-label="Class filter"
                    value={attCalendarClassFilter}
                    onChange={e => setAttCalendarClassFilter(e.target.value)}
                    className="text-xs font-bold px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-amber-500 cursor-pointer shadow-xs"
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
                  <Card className="bg-white border border-slate-100 rounded-2xl p-4 shadow-card space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CalendarCheck2 className="h-4 w-4 text-amber-600" />
                        <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">Today&apos;s Classes</h3>
                      </div>
                      <span className="text-xs font-bold text-slate-500">{todayDateObj?.formatted || todayStr}</span>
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
                                <Badge variant="warning" className="text-xs font-black px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 uppercase truncate max-w-[90px]">{cgShort}</Badge>
                                <span className="text-xs font-semibold text-slate-500 truncate">{formatTimeLabel(slot.time)}</span>
                              </div>
                              <div className="flex items-center gap-1.5 min-w-0">
                                <p className="text-xs font-bold text-slate-800 truncate">{getCanonicalSubjectName(slot.course)}</p>
                                <SubjectKindBadgePill kind={resolveSubjectKindBadge(slot.course, slot, subjectsList)} />
                              </div>
                            </div>
                            <div className="shrink-0">
                              {hasAtt ? (
                                <button
                                  type="button"
                                  onClick={() => todayDateObj && handleCellClick(todayDateObj.day, todayStr, todayDateObj.formatted, slot.time)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1 cursor-pointer hover:bg-emerald-100 transition-colors"
                                >
                                  <CheckCircle className="h-3 w-3" />
                                  Marked
                                </button>
                              ) : isFuture ? (
                                <Badge variant="warning" className="px-2 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold inline-block">Upcoming</Badge>
                              ) : pendingLateCamReq ? (
                                <Badge variant="warning" className="px-2 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold inline-block">Waiting on CM</Badge>
                              ) : isDeadlineExpired ? (
                                <button
                                  type="button"
                                  onClick={() => todayDateObj && handleCellClick(todayDateObj.day, todayStr, todayDateObj.formatted, slot.time)}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer hover:bg-rose-100 transition-colors"
                                >
                                  Request approval
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => todayDateObj && handleCellClick(todayDateObj.day, todayStr, todayDateObj.formatted, slot.time)}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer hover:bg-slate-800 transition-colors shadow-xs"
                                >
                                  Mark Attendance
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                );
              })()}

              {/* Month filter chips — horizontal scroll */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setAttCalendarMonth("")}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer border ${!attCalendarMonth ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-500 border-slate-200 hover:border-slate-400"}`}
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
                      className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer border ${isActive ? "bg-slate-900 text-white border-amber-500" : "bg-white text-slate-500 border-slate-200 hover:border-amber-300 hover:text-amber-700"}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Empty state */}
              {sortedDates.length === 0 && (
                <Card className="bg-white border border-slate-100 rounded-2xl p-12 flex flex-col items-center gap-3 text-center shadow-card">
                  <div className="h-14 w-14 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center">
                    <ClipboardList className="h-6 w-6 text-slate-300" />
                  </div>
                  <p className="text-sm font-bold text-slate-500">No attendance sessions found</p>
                  <p className="text-xs text-slate-500">Mark attendance from the timetable to see data here.</p>
                </Card>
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
                          ${isToday ? "bg-slate-900 text-white border-amber-500" : "bg-white text-slate-800 border-slate-200 shadow-xs"}`}>
                          <span className="text-base">{dateObj.getDate()}</span>
                          <span className={`text-xs uppercase font-black tracking-wider ${isToday ? "text-amber-400" : "text-slate-500"}`}>
                            {dateObj.toLocaleString("default", { month: "short" })}
                          </span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black text-slate-800">{dayLabel}</span>
                            {isToday && <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs font-black">Today</span>}
                            <span className="text-xs text-slate-500 font-semibold">{dateLabel}</span>
                          </div>
                          <div className="flex items-center gap-3 mt-0.5 text-xs font-bold">
                            <span className="text-emerald-700">{dayPresent} present</span>
                            <span className="text-rose-600">{dayAbsent} absent</span>
                            <span className={`font-black ${dayPct >= 75 ? "text-emerald-700" : "text-rose-700"}`}>{dayPct}% avg</span>
                          </div>
                        </div>
                        <span className="shrink-0 text-xs text-slate-500 font-bold">
                          {sessions.length} period{sessions.length !== 1 ? "s" : ""}
                        </span>
                      </div>

                      {/* Period cards for this date */}
                      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">{sessions.map((session, idx) => {
                        if (!session.slot) return null;
                        const pct = session.percent;
                        const isGood = pct >= 75;
                        const { name: deptName, sem } = getShortClassGroup(session.slot.classGroup);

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
                            className={`group relative flex flex-col bg-white border rounded-2xl p-4 cursor-pointer transition hover:shadow-card-lg hover:-translate-y-0.5 shadow-card
                                ${isGood ? "border-emerald-200 hover:border-emerald-400" : "border-rose-200 hover:border-rose-400"}`}
                          >
                            {/* Top row: subject + attendance rate */}
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <p className="text-sm font-extrabold text-slate-900 truncate leading-tight" title={session.slot.course}>
                                    {session.slot.course}
                                  </p>
                                  <SubjectKindBadgePill kind={resolveSubjectKindBadge(session.slot.course, session.slot, subjectsList)} />
                                </div>
                                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                  <Badge variant="warning" className="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 text-xs font-bold border border-amber-200 truncate max-w-[90px]" title={deptName}>
                                    {deptName}
                                  </Badge>
                                  {sem && (
                                    <Badge variant="success" className="px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-xs font-bold border border-emerald-100">
                                      {sem}
                                    </Badge>
                                  )}
                                </div>
                              </div>

                              <span className={`shrink-0 inline-flex items-center rounded-lg px-2 py-1 text-sm font-black tabular-nums ${isGood ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                                {pct}%
                              </span>
                            </div>

                            {/* Present/Absent split with real counts */}
                            <div className="mt-4">
                              <div className="flex h-1.5 rounded-full overflow-hidden bg-slate-100">
                                <div className="bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                                <div className="bg-rose-400 transition-all" style={{ width: `${100 - pct}%` }} />
                              </div>
                              <div className="flex justify-between mt-1.5 text-xs font-bold tabular-nums">
                                <span className="text-emerald-700">{session.presentCount} present</span>
                                <span className="text-rose-600">{session.absentCount} absent</span>
                              </div>
                            </div>

                            {/* Bottom row: time + room + edit button */}
                            <div className="mt-3 flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                              <div className="flex min-w-0 items-center gap-2 text-xs text-slate-500 font-semibold">
                                <Clock className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">{session.slot.time}</span>
                                {session.slot.location && (
                                  <>
                                    <span className="text-slate-300">·</span>
                                    <MapPin className="h-3.5 w-3.5 shrink-0" />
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
                                className="shrink-0 inline-flex items-center gap-0.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold text-xs px-2.5 py-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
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
              panelClassName="max-w-md bg-white rounded-2xl border border-slate-200 shadow-card p-6 space-y-0 flex flex-col overflow-hidden max-h-[90vh]"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-extrabold tracking-tight text-slate-900 leading-tight">Period Action</h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">Select action for this period</p>
                </div>
                <button
                  onClick={() => setIsModalOpen(false)}
                  aria-label="Close period action"
                  className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Class Info Box - Minimal & Clean */}
              <div className="p-3.5 bg-slate-50 border border-slate-100 rounded-xl mb-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm font-extrabold text-slate-900 truncate">{selectedCell.slot.course}</span>
                    <SubjectKindBadgePill kind={resolveSubjectKindBadge(selectedCell.slot.course, selectedCell.slot, subjectsList)} />
                  </div>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-700 shrink-0">
                    {deptShort || "Class"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 font-medium">
                  {yearStr && <Badge variant="outline" className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-xs font-semibold">{yearStr}</Badge>}
                  {sem && <Badge variant="outline" className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-xs font-semibold">{sem}</Badge>}
                  <Badge variant="outline" className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-xs font-semibold">{shiftLabel}</Badge>
                  <span className="text-slate-300">·</span>
                  <span>{selectedCell.dateFormatted}</span>
                  <span className="text-slate-300">·</span>
                  <span>{formatTimeLabel(selectedCell.time)}</span>
                  {selectedCell.slot.location && (
                    <>
                      <span className="text-slate-300">·</span>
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
                      <CheckCircle className="h-4 w-4 text-emerald-700 shrink-0" />
                      <span>Attendance Unlocked by CM</span>
                    </div>
                    <Badge variant="success" className="px-2 py-0.5 rounded-full text-xs font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                      Approved
                    </Badge>
                  </div>
                  <p className="text-slate-600 text-xs">
                    Campus Manager has approved your late attendance request. Direct marking is now enabled for this period.
                  </p>
                  {cellLateReq?.reason && (
                    <div className="p-2 bg-white/90 rounded-lg border border-emerald-200 text-left text-xs text-slate-700">
                      <span className="font-bold text-slate-500 text-xs block uppercase tracking-wider mb-0.5">Approved Reason</span>
                      "{cellLateReq.reason.replace(/^Late Attendance Edit Request:\s*/i, "")}"
                    </div>
                  )}
                </div>
              )}

              {isCellPendingCM ? (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-3 mb-2">
                  <div className="flex items-center justify-between gap-2 border-b border-amber-200/80 pb-2">
                    <div className="flex items-center gap-2">
                      <Clock className="h-5 w-5 text-amber-700 animate-pulse shrink-0" />
                      <span className="font-bold text-slate-900 text-sm">Period Ended — Attendance Locked</span>
                    </div>
                    <Badge variant="warning" className="px-2.5 py-0.5 rounded-full text-xs font-black tracking-wider uppercase bg-amber-100 text-amber-800 border border-amber-300">
                      Pending CM
                    </Badge>
                  </div>

                  <p className="text-slate-600 text-xs">
                    {windowCheck.message || "This period ended. Direct marking is closed."}
                  </p>

                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2 text-left">
                    <div className="flex items-center justify-between text-xs text-slate-500 border-b border-amber-200/60 pb-1.5">
                      <span className="font-bold text-slate-700">Live Request Status:</span>
                      <Badge variant="warning" className="inline-flex items-center gap-1 font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                        <Clock className="w-3 h-3 animate-pulse" /> Awaiting CM Approval
                      </Badge>
                    </div>

                    {cellLateReq?.timestamp && (
                      <div className="text-xs text-slate-500">
                        <span className="font-medium text-slate-700">Submitted at:</span>{" "}
                        {new Date(cellLateReq.timestamp).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} at {new Date(cellLateReq.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    )}

                    {cellLateReq?.reason && (
                      <div className="text-xs text-slate-700">
                        <span className="font-bold text-slate-500 text-xs block uppercase tracking-wider mb-0.5">Submitted Reason</span>
                        "{cellLateReq.reason.replace(/^Late Attendance Edit Request:\s*/i, "")}"
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-amber-800 font-medium italic">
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
                      <AlertTriangle className="h-5 w-5 text-rose-700 shrink-0" />
                      <span className="font-bold text-slate-900 text-sm">Request Rejected by CM</span>
                    </div>
                    <Badge variant="destructive" className="px-2.5 py-0.5 rounded-full text-xs font-black tracking-wider uppercase bg-rose-100 text-rose-800 border border-rose-300">
                      Declined
                    </Badge>
                  </div>

                  <p className="text-slate-600 text-xs">
                    The Campus Manager declined the previous late attendance request for this period.
                  </p>

                  {cellLateReq?.headerReason && (
                    <div className="p-2.5 bg-white/90 rounded-lg border border-rose-200 text-left text-xs text-slate-700">
                      <span className="font-bold text-slate-500 text-xs block uppercase tracking-wider mb-0.5">CM Feedback / Note</span>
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
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition shadow-sm cursor-pointer flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-1"
                  >
                    <Send className="w-3.5 h-3.5" /> Re-request CM Approval with Updated Reason
                  </button>
                </div>
              ) : isLocked ? (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-center text-xs text-amber-900 space-y-3 mb-2">
                  <Lock className="h-6 w-6 mx-auto text-amber-700" />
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
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition shadow-sm cursor-pointer flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-1"
                  >
                    <Send className="w-3.5 h-3.5" /> Request CM approval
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
                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-center text-xs text-amber-900 space-y-2 mb-2">
                      <Clock className="h-6 w-6 mx-auto text-amber-700" />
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
                    className={`w-full text-left p-3.5 rounded-xl border transition shadow-2xs group flex items-start gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-1 ${isFuture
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
                        <Badge variant="secondary" className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                          {classStudents.length} Students
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-500 font-normal leading-relaxed">
                        Open student roster to mark, edit, or verify attendance.
                      </p>
                      {alreadyMarked ? (
                        <div className="text-xs font-medium text-emerald-700 mt-2 flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> Marked: {prevPresent} Present, {prevAbsent} Absent
                        </div>
                      ) : (
                        <div className="text-xs font-medium text-slate-500 mt-2">
                          Not marked yet
                        </div>
                      )}
                    </div>
                  </button>

                  {/* Choice 2: Request Handover */}
                  <button
                    type="button"
                    onClick={() => setModalTab("handover")}
                    className="w-full text-left p-3.5 rounded-xl border border-slate-100 bg-white hover:border-slate-400 hover:bg-slate-50 transition shadow-2xs cursor-pointer group flex items-start gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-1"
                  >
                    <div className="p-2 rounded-lg bg-slate-100 text-slate-700 group-hover:bg-slate-900 group-hover:text-white transition-colors shrink-0 mt-0.5">
                      <Send className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="font-bold text-sm text-slate-900">
                          Request Handover
                        </span>
                        <Badge variant="secondary" className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                          Substitution
                        </Badge>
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
                <form onSubmit={submitAction} className="flex-1 flex flex-col min-h-0 space-y-3 overflow-y-auto overscroll-auto">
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
                    <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 flex items-start gap-1.5" role="alert">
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
                      className="w-full bg-sunken border border-slate-200 inset-shadow-well focus:bg-white rounded-xl p-2.5 text-xs text-slate-800 focus:outline-none focus:border-slate-900"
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
                    <LoadingButton type="submit" isLoading={swapSubmitting} loadingText="Submitting..." variant="brand" className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-bold py-2 rounded-xl text-xs shadow-sm transition flex items-center justify-center gap-1.5 h-auto border-0">
                      <Send className="w-3.5 h-3.5" />
                      <span>Submit Request</span>
                    </LoadingButton>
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
              setFormError("Attendance has already been submitted for this period and is locked. Contact CM if a correction is required.");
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
              message: `Submit attendance for ${selectedCell.slot!.course} on ${selectedCell.dateStr}? ${presentCount} present, ${absentCount} absent, ${odCount} on duty. Once submitted the record locks, and corrections need CM approval.`,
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

          const saveDisabled =
            isSubmittingAttendance ||
            attendanceIsReadOnly ||
            !hasVerifiedWeeklyPlan ||
            (isRegularOwnSession && !weeklyPlansLoaded) ||
            !isDayConfigSet ||
            (isDayConfigSet && dayConfigDetails?.day_type === "holiday");
          const saveDisabledTitle = hasSessionAttendance
            ? "Attendance has already been submitted for this period"
            : !hasVerifiedWeeklyPlan
              ? "A matching SME-verified weekly plan is required"
              : !isDayConfigSet
                ? "CM must configure day order for this date first"
                : dayConfigDetails?.day_type === "holiday"
                  ? "Attendance cannot be marked on a holiday"
                  : undefined;

          const showPlanVerification = Boolean(matchedPlannedTask && selectedCell.type !== "covering");
          const isHoliday = Boolean(isDayConfigSet && dayConfigDetails && dayConfigDetails.day_type === "holiday");
          const dayOrderLabel =
            isDayConfigSet && dayConfigDetails && dayConfigDetails.day_type !== "holiday"
              ? dayConfigDetails.day_order && dayConfigDetails.day_order !== "None"
                ? dayConfigDetails.day_order
                : "No Order"
              : null;
          const dayTypeLabel =
            isDayConfigSet && dayConfigDetails && dayConfigDetails.day_type !== "holiday"
              ? dayConfigDetails.day_type === "exam_day"
                ? "Exam Day"
                : dayConfigDetails.day_type === "event"
                  ? "Campus Event"
                  : "Working Day"
              : null;
          const sessionModeLabel =
            isDayConfigSet && dayConfigDetails && dayConfigDetails.day_type !== "holiday"
              ? dayConfigDetails.session_mode || "Offline"
              : null;

          const normalizedQuery = (attendanceSearchTerm || "").toLowerCase().trim();
          const displayedStudents = normalizedQuery
            ? classStudents.filter((s) => {
                const reg = String((s as any).register_number || "").toLowerCase();
                const roll = String((s as any).roll_number || "").toLowerCase();
                const matchesSearch =
                  s.name.toLowerCase().includes(normalizedQuery) ||
                  String(s.id || "").toLowerCase().includes(normalizedQuery) ||
                  reg.includes(normalizedQuery) ||
                  roll.includes(normalizedQuery);
                if (!matchesSearch) return false;
                const stStatus = localAttendance[s.id] || "present";
                return attendanceFilterStatus === "all" || stStatus === attendanceFilterStatus;
              })
            : filteredStudents;

          const planSelectTone =
            planVerificationChoice === "not_conducted"
              ? "bg-rose-50 border-rose-300 text-rose-800 focus:border-rose-500"
              : planVerificationChoice === "with_changes"
                ? "bg-amber-50 border-amber-300 text-amber-900 focus:border-amber-500"
                : planVerificationChoice === "as_planned"
                  ? "bg-emerald-50 border-emerald-300 text-emerald-800 focus:border-emerald-500"
                  : "bg-white border-amber-300 text-slate-800 focus:border-amber-500";

          return (
            <Dialog
              open={true}
              onOpenChange={(next) => { if (!next) setIsAttendanceStudioOpen(false); }}
              ariaLabel={`Attendance — ${selectedCell.slot.course}`}
              overlayClassName="bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4"
              panelClassName="max-w-5xl h-[90vh] max-h-[90vh] bg-white rounded-2xl border border-slate-200 shadow-card p-0 space-y-0 flex flex-col overflow-hidden"
            >

              {/* Full-modal saving overlay — blocks UI during re-render after attendance submit */}
              {isSubmittingAttendance && (
                <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-white/80 backdrop-blur-xs rounded-2xl gap-3">
                  <Loader2 className="w-8 h-8 animate-spin text-amber-700" />
                  <p className="text-sm font-bold text-slate-700">Saving attendance records…</p>
                  <p className="text-xs text-slate-500">Please wait, updating {classStudents.length} students</p>
                </div>
              )}

              {/* ── Header: Title & Compact Metadata (Left) · Weekly Plan Dropdown + Save + Close (Right) ── */}
              <div className="px-4 sm:px-5 py-3.5 bg-white border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 shrink-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-extrabold tracking-tight text-slate-900 leading-tight truncate">
                      Attendance — {selectedCell.slot.course}
                    </h3>
                    <SubjectKindBadgePill kind={resolveSubjectKindBadge(selectedCell.slot.course, selectedCell.slot, subjectsList)} className="text-xs font-black" />
                    {(isPastDay || hasSessionAttendance) && (
                      <Badge variant="warning" className="text-xs font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-200 uppercase tracking-wider">
                        {hasSessionAttendance ? "Submitted · Locked" : "View Only"}
                      </Badge>
                    )}
                    {!isPastDay && hasCMApproval && (
                      <Badge variant="success" className="text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 uppercase tracking-wider">
                        CM Approved
                      </Badge>
                    )}
                    {!attendanceLockEnabled && (
                      <Badge variant="success" className="text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1" title="Attendance Marking Lock is currently disabled by Administrator. Retroactive and past period marking is open.">
                        <Unlock className="w-3 h-3" /> Lock Off
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 font-medium mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold text-slate-700">{deptShort || "Class"}</span>
                    {yearStr && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span>{yearStr}</span>
                      </>
                    )}
                    {sem && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span>{sem}</span>
                      </>
                    )}
                    <span className="text-slate-300">·</span>
                    <span>{selectedCell.dateFormatted}</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono tabular-nums">{formatTimeLabel(selectedCell.time)}</span>
                    {selectedCell.slot.location && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span>{selectedCell.slot.location}</span>
                      </>
                    )}
                    {dayOrderLabel && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="font-semibold text-amber-800">{dayOrderLabel}</span>
                      </>
                    )}
                    {dayTypeLabel && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-emerald-700 font-medium">{dayTypeLabel}</span>
                      </>
                    )}
                    {sessionModeLabel && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span>{sessionModeLabel}</span>
                      </>
                    )}
                    {dayConfigDetails?.notes && !isHoliday && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="truncate max-w-[180px]" title={dayConfigDetails.notes}>{dayConfigDetails.notes}</span>
                      </>
                    )}
                  </p>
                </div>

                {/* Top-Right Actions: Weekly Plan Verification Dropdown + Close */}
                <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap justify-end">
                  {showPlanVerification && (
                    <div className="flex items-center gap-1.5 flex-1 sm:flex-initial min-w-0">
                      <label htmlFor="weekly-plan-verification-select" className="sr-only">
                        Weekly Plan Verification
                      </label>
                      <select
                        id="weekly-plan-verification-select"
                        aria-label="Weekly Plan Verification"
                        value={planVerificationChoice || ""}
                        disabled={attendanceIsReadOnly}
                        onChange={(e) => setPlanVerificationChoice(e.target.value as "" | "as_planned" | "with_changes" | "not_conducted")}
                        title={`Weekly Plan Verification — Week ${matchedPlannedTask.plan.week_number}`}
                        className={`h-9 min-w-[172px] sm:min-w-[184px] flex-1 sm:flex-initial rounded-lg border px-2.5 pr-7 text-xs font-bold transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 disabled:cursor-not-allowed ${planSelectTone}`}
                      >
                        <option value="">Plan status…</option>
                        <option value="as_planned">As Planned</option>
                        <option value="with_changes">With Changes</option>
                        <option value="not_conducted">Not Conducted</option>
                      </select>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsAttendanceStudioOpen(false)}
                    aria-label="Close attendance studio"
                    className="h-9 w-9 inline-flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* ── Slim Weekly Plan Context Strip (replaces tall emerald banner) ── */}
              {showPlanVerification && (
                <div className="px-4 sm:px-5 py-2 bg-emerald-50/60 border-b border-emerald-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <CalendarRange className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span className="font-mono tabular-nums text-xs font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 rounded shrink-0">
                      W{matchedPlannedTask.plan.week_number}
                    </span>
                    {matchedPlannedTask.plan.unit ? (
                      <span className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded shrink-0 uppercase tracking-wide">
                        {matchedPlannedTask.plan.unit}
                      </span>
                    ) : null}
                    <p
                      className="text-xs font-semibold text-emerald-900 truncate min-w-0"
                      title={`${String(matchedPlannedTask.task.topic)}${matchedPlannedTask.task.objectives ? ` — ${String(matchedPlannedTask.task.objectives)}` : ""}`}
                    >
                      {String(matchedPlannedTask.task.topic)}
                      {matchedPlannedTask.task.objectives ? (
                        <span className="text-emerald-700/80 font-medium"> — {String(matchedPlannedTask.task.objectives)}</span>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                    {planVerificationChoice === "with_changes" && (
                      <input
                        type="text"
                        aria-label="Actual topic conducted"
                        value={planActualTopic}
                        disabled={attendanceIsReadOnly}
                        onChange={(e) => setPlanActualTopic(e.target.value)}
                        placeholder="Actual topic conducted…"
                        className="flex-1 sm:flex-initial sm:w-64 h-8 px-2.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-amber-500 disabled:opacity-60"
                      />
                    )}
                    {planVerificationChoice !== "not_conducted" && matchedPlannedTask.task.materialUrl ? (
                      <a
                        href={String(matchedPlannedTask.task.materialUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:text-emerald-900 underline shrink-0 whitespace-nowrap"
                      >
                        Material <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : null}
                  </div>
                </div>
              )}

              {/* ── Actionable Alert Strip (only when an action button is needed) ── */}
              {!isHoliday && !isDayConfigSet ? (
                <div className="px-4 sm:px-5 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3 flex-wrap shrink-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                    <p className="text-xs text-amber-800 font-medium">
                      <span className="font-bold">Day Order Not Configured</span> for {selectedCell.dateFormatted}. Attendance cannot be saved until the CM sets the day schedule.
                    </p>
                  </div>
                  {(() => {
                    const isRemindCooldown = Boolean(selectedCell?.dateStr && lastRemindedCmAt[selectedCell.dateStr] && (Date.now() - (lastRemindedCmAt[selectedCell.dateStr] || 0) < 60000));
                    return (
                      <button
                        type="button"
                        onClick={() => handleRemindCm(selectedCell.dateStr, selectedCell.dateFormatted)}
                        disabled={isRemindingCm || isRemindCooldown}
                        className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition disabled:cursor-not-allowed cursor-pointer ${
                          isRemindCooldown
                            ? "bg-emerald-600 text-white opacity-90"
                            : "bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-60"
                        }`}
                      >
                        {isRemindingCm ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Reminding…
                          </>
                        ) : isRemindCooldown ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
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
              ) : !isHoliday && isRegularOwnSession && !hasVerifiedWeeklyPlan ? (
                <div className="px-4 sm:px-5 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3 flex-wrap shrink-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <CalendarRange className="w-4 h-4 text-amber-700 shrink-0" />
                    <p className="text-xs text-amber-900 font-medium">
                      <span className="font-bold">
                        {weeklyPlansLoaded ? "SME-Verified Weekly Plan Required." : "Checking for an SME-verified weekly plan…"}
                      </span>
                      {weeklyPlansLoaded ? " A verified plan must match this subject, class, date, and period." : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAttendanceStudioOpen(false);
                      setIsModalOpen(false);
                      setActiveTab("weekly_plan");
                    }}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white transition cursor-pointer"
                  >
                    <CalendarRange className="w-3.5 h-3.5" />
                    <span>Open Weekly Plan</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              ) : null}

              {/* ── Combined Status & Roster Toolbar (no empty banner strip) ── */}
              <div className={`px-4 sm:px-5 py-2.5 border-b flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 shrink-0 ${
                isHoliday
                  ? "bg-rose-50/70 border-rose-200"
                  : hasSessionAttendance
                    ? "bg-slate-100/80 border-slate-200"
                    : "bg-slate-50/70 border-slate-200"
              }`}>
                <div className="flex items-center gap-2.5 flex-wrap min-w-0 flex-1">
                  {isHoliday ? (
                    <div className="flex items-center gap-2 min-w-0 text-xs text-rose-800 font-medium">
                      <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
                      <span>
                        <strong className="font-bold">Holiday — Attendance Blocked.</strong> Marked as Holiday by CM.
                        {dayConfigDetails?.notes ? <span> Note: {dayConfigDetails.notes}</span> : null}
                      </span>
                    </div>
                  ) : hasSessionAttendance ? (
                    <div className="flex items-center gap-2 min-w-0 text-xs text-slate-700">
                      <Lock className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      <span>
                        <strong className="font-bold text-slate-800">Attendance submitted and locked.</strong> Contact CM if a correction is required.
                      </span>
                    </div>
                  ) : !matchedPlannedTask && weeklyPlansLoaded && selectedCell.type !== "covering" && !isPastDay ? (
                    <span className="text-xs font-medium text-slate-500">
                      No approved Weekly Plan match for this period
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-2 w-full lg:w-auto flex-wrap sm:flex-nowrap shrink-0">
                  <div className="shrink-0">
                    <label htmlFor="attendance-status-filter" className="sr-only">
                      Filter students by attendance status
                    </label>
                    <select
                      id="attendance-status-filter"
                      aria-label="Filter students by attendance status"
                      value={attendanceFilterStatus}
                      onChange={(e) => setAttendanceFilterStatus(e.target.value as "all" | "present" | "absent" | "od")}
                      className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 pr-7 text-xs font-semibold tabular-nums text-slate-800 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 hover:border-slate-300 transition"
                    >
                      <option value="all">All ({classStudents.length})</option>
                      <option value="present">Present ({presentCount})</option>
                      <option value="absent">Absent ({absentCount})</option>
                      <option value="od">OD ({odCount})</option>
                    </select>
                  </div>

                  <div className="relative flex-1 sm:w-56 md:w-60 min-w-[160px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Search student or roll..."
                      value={attendanceSearchTerm}
                      onChange={(e) => setAttendanceSearchTerm(e.target.value)}
                      className="w-full h-8 bg-white border border-slate-200 rounded-lg pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 font-medium"
                    />
                    {attendanceSearchTerm && (
                      <button
                        type="button"
                        onClick={() => setAttendanceSearchTerm("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 rounded cursor-pointer"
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
                        className="h-8 px-2.5 rounded-lg bg-white hover:bg-emerald-50 text-emerald-700 border border-slate-200 hover:border-emerald-200 font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
                      >
                        All Present
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMarkAll("absent")}
                        className="h-8 px-2.5 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-slate-200 hover:border-rose-200 font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
                      >
                        All Absent
                      </button>
                      <button
                        type="button"
                        onClick={() => setLocalAttendance(originalAttendance)}
                        className="h-8 px-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Reset
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {formError && (
                <div className="p-3 mx-4 mt-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-700 shrink-0" role="alert">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError} <span className="font-semibold">Check the fields above, fix anything missing, then try again.</span></span>
                </div>
              )}

              {/* ── Roster Cards Grid ── */}
              <div className="flex-1 min-h-0 overflow-y-auto p-4 bg-slate-50/40">
                {classStudents.length === 0 ? (
                  <div className="py-16 text-center space-y-1">
                    <p className="text-sm font-semibold text-slate-700">No students enrolled in this class yet</p>
                    <p className="text-xs text-slate-500">Once students are assigned to {deptShort || "this class"}, they will appear here for attendance marking.</p>
                  </div>
                ) : displayedStudents.length === 0 ? (
                  <div className="py-16 text-center space-y-2.5">
                    <p className="text-xs font-semibold text-slate-600">No students match your search or filter.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setAttendanceSearchTerm("");
                        setAttendanceFilterStatus("all");
                      }}
                      className="inline-flex items-center px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
                    >
                      Clear filters
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {displayedStudents.map((st, idx) => {
                      const status = localAttendance[st.id] || "present";
                      const studentCode = (st as any).register_number || (st as any).roll_number || st.id;
                      const rowTint =
                        status === "absent"
                          ? "bg-rose-50/70 border-rose-200 hover:border-rose-300"
                          : status === "od"
                            ? "bg-amber-50/70 border-amber-200 hover:border-amber-300"
                            : "bg-white border-slate-200 hover:border-slate-300";
                      return (
                        <div
                          key={st.id}
                          role={attendanceIsReadOnly ? undefined : "button"}
                          tabIndex={attendanceIsReadOnly ? undefined : 0}
                          aria-disabled={attendanceIsReadOnly || undefined}
                          aria-label={attendanceIsReadOnly
                            ? `${st.name} (${studentCode}) — marked ${status}, attendance is locked`
                            : `${st.name} (${studentCode}) — marked ${status}. Press Enter or Space to change status.`}
                          onKeyDown={(e) => {
                            // Inner Present/Absent/OD buttons keep their own Space/Enter handling.
                            if (e.target !== e.currentTarget) return;
                            if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
                              e.preventDefault();
                              handleToggleStudent(st.id);
                            }
                          }}
                          onClick={() => handleToggleStudent(st.id)}
                          className={`px-3.5 py-2.5 rounded-xl border transition flex items-center justify-between gap-3 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-1 ${rowTint} ${attendanceIsReadOnly ? "cursor-not-allowed opacity-80" : "cursor-pointer"}`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-6 h-6 rounded-md bg-slate-100 text-slate-600 font-mono tabular-nums text-xs font-bold flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 leading-tight truncate">{st.name}</p>
                              <p className="font-mono tabular-nums text-xs font-medium text-slate-500 mt-0.5 truncate">{studentCode}</p>
                            </div>
                          </div>

                          {/* 3-State Status Switcher Pill */}
                          <div className="flex items-center bg-slate-100/90 p-0.5 rounded-lg border border-slate-200/70 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              disabled={attendanceIsReadOnly}
                              onClick={() => setStudentStatus(st.id, "present")}
                              className={`px-3 py-2 sm:px-2.5 sm:py-1 min-h-[44px] sm:min-h-[30px] rounded-md text-xs transition cursor-pointer ${status === "present"
                                ? "bg-emerald-600 text-white font-bold"
                                : "text-slate-600 hover:text-slate-900 font-medium"
                                }`}
                            >
                              Present
                            </button>
                            <button
                              type="button"
                              disabled={attendanceIsReadOnly}
                              onClick={() => setStudentStatus(st.id, "absent")}
                              className={`px-3 py-2 sm:px-2.5 sm:py-1 min-h-[44px] sm:min-h-[30px] rounded-md text-xs transition cursor-pointer ${status === "absent"
                                ? "bg-rose-600 text-white font-bold"
                                : "text-slate-600 hover:text-rose-700 font-medium"
                                }`}
                            >
                              Absent
                            </button>
                            <button
                              type="button"
                              disabled={attendanceIsReadOnly}
                              onClick={() => setStudentStatus(st.id, "od")}
                              className={`px-3 py-2 sm:px-2.5 sm:py-1 min-h-[44px] sm:min-h-[30px] rounded-md text-xs transition cursor-pointer ${status === "od"
                                ? "bg-amber-600 text-white font-bold"
                                : "text-slate-600 hover:text-amber-700 font-medium"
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

              {/* ── Studio Bottom Footer ── */}
              <div className="px-4 sm:px-5 py-3 bg-white border-t border-slate-200 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsAttendanceStudioOpen(false);
                    setIsModalOpen(true);
                  }}
                  className="px-3 py-2 min-h-[40px] rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition-colors cursor-pointer inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" /> Back to Options
                </button>

                <p className="hidden md:flex items-center gap-2 text-xs font-semibold tabular-nums text-slate-600">
                  <span className="text-emerald-700">{presentCount} Present</span>
                  <span className="text-slate-300">·</span>
                  <span className="text-rose-700">{absentCount} Absent</span>
                  <span className="text-slate-300">·</span>
                  <span className="text-amber-700">{odCount} OD</span>
                </p>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  <button
                    type="button"
                    onClick={() => setIsAttendanceStudioOpen(false)}
                    className="px-3.5 py-2 min-h-[40px] rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <Button
                    type="button"
                    variant="brand"
                    className="px-4 py-2 min-h-[40px] rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition inline-flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed flex-1 sm:flex-initial border-0 tabular-nums"
                    onClick={handleSaveAttendance}
                    disabled={saveDisabled}
                    title={saveDisabledTitle}
                  >
                    {isSubmittingAttendance ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                        <span>Saving Attendance…</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Save &amp; Submit Attendance ({classStudents.length})</span>
                      </>
                    )}
                  </Button>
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
              panelClassName="max-w-lg bg-white rounded-2xl border border-slate-200 shadow-card p-6 space-y-0 flex flex-col overflow-hidden max-h-[90vh]"
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-4">
                <div>
                  <h3 className="text-base font-extrabold tracking-tight text-slate-900 leading-tight flex items-center gap-2">
                    <AlertCircle className="w-5 h-5 text-amber-700 shrink-0" />
                    Request Edit Permission
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-1">
                    This attendance record is locked. Request CM approval to edit.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setIsCamEditRequestModalOpen(false);
                    setCamRequestReason("");
                    setFormError("");
                  }}
                  aria-label="Close edit permission request"
                  className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Session Details Card */}
              <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl mb-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm font-bold text-slate-900 truncate">{selectedCell.slot.course}</span>
                    <SubjectKindBadgePill kind={resolveSubjectKindBadge(selectedCell.slot.course, selectedCell.slot, subjectsList)} />
                  </div>
                  <span className="text-xs font-semibold px-2 py-1 rounded-md bg-amber-100 text-amber-700 shrink-0">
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
                <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900">
                  <p className="font-bold mb-1">Attendance window has expired</p>
                  <p className="text-amber-700">
                    This session is past the standard edit window. Your request will be sent to CM for approval.
                  </p>
                </div>
              </div>

              {isCellAlreadyPending && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-xs text-amber-900 mb-4">
                  <Clock className="h-4 w-4 text-amber-700 shrink-0 mt-0.5 animate-pulse" />
                  <div>
                    <p className="font-bold">Request Already Submitted</p>
                    <p className="text-amber-800 text-xs mt-0.5">
                      A request for this period is already awaiting Campus Manager review. Repeated or duplicate requests are not permitted.
                    </p>
                  </div>
                </div>
              )}

              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-700 mb-4" role="alert">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError} <span className="font-semibold">Check the fields above, fix anything missing, then try again.</span></span>
                </div>
              )}

              {/* Form */}
              <form onSubmit={handleSubmitCamRequest} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-auto">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 block">
                    Reason for Edit Request <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    rows={4}
                    placeholder="e.g., Student reported technical issues during online class, need to update attendance..."
                    value={camRequestReason}
                    onChange={(e) => setCamRequestReason(e.target.value)}
                    disabled={isCellAlreadyPending}
                    className="w-full bg-white border border-slate-200 rounded-xl p-3 text-xs text-slate-800 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15 disabled:opacity-60 disabled:bg-slate-50 disabled:cursor-not-allowed"
                    required
                    aria-label="Reason for Edit Request"
                  />
                  <p className="text-xs text-slate-500 font-medium">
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
                  <LoadingButton type="submit" isLoading={swapSubmitting} loadingText="Submitting..." variant="brand" className="flex-1 bg-slate-900 hover:bg-slate-800 text-white border border-white/10 font-bold py-2.5 rounded-xl text-xs shadow-sm transition flex items-center justify-center gap-2 h-auto" disabled={isCellAlreadyPending || !camRequestReason.trim()}>
                    <Send className="w-4 h-4" />
                    <span>Submit Request to CM</span>
                  </LoadingButton>
                </div>
              </form>
            </Dialog>
          );
        })()}
    </>
  );
};
