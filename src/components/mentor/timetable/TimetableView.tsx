"use client";

// NOTE: Slice 7 extraction — timetable/attendance shared state still lives in
// MentorDashboard and is passed in as props. Tighten when state consolidates.
import React from "react";
import { useApp, Slot } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { formatTimeLabel, getSubjectKindBadge, isSubjectNameMatch, type SubjectKindTone } from "@/lib/utils";
import { Calendar, Check, CheckCircle, ChevronLeft, ChevronRight, HelpCircle, MapPin, Target, Video } from "lucide-react";

export interface TimetableViewProps {
  dailyConfigsMap: Map<string, any>;
  effectiveWeekDates: any[];
  isFilterActive: boolean;
  mentorInterviews: any[];
  mobilePeriodsHaveSlots: boolean;
  mobileTimetableDays: { [key: string]: any; periods: { time: string; periodNumber: number; cell: any }[] }[];
  mySlots: Slot[];
  selectedClassFilter: any;
  selectedLocationFilter: string | null;
  selectedStatusFilter: any;
  showTimetableHelp: boolean;
  timetableCellMap: any;
  todayStr: string;
  uniqueClassLabels: any[];
  uniqueLocations: any[];
  lateAttendanceCamApprovedSet: Set<string>;
  lateAttendanceCamPendingSet: Set<string>;
  checkAttendanceWindow: (...args: any[]) => any;
  describeTimetableCell: (...args: any[]) => any;
  getCanonicalSubjectName: (...args: any[]) => any;
  getSemForClass: (...args: any[]) => any;
  getSemesterFromSlot: (...args: any[]) => any;
  getShortClassGroup: (...args: any[]) => any;
  getShortSemLabel: (...args: any[]) => any;
  getYearForClass: (...args: any[]) => any;
  handleCellClick: (...args: any[]) => any;
  handleClassFilterClick: (...args: any[]) => any;
  parseSlotStartTime: (...args: any[]) => any;
  setActiveTab: React.Dispatch<React.SetStateAction<any>>;
  setSelectedLocationFilter: React.Dispatch<React.SetStateAction<any>>;
  setSelectedStatusFilter: React.Dispatch<React.SetStateAction<any>>;
  setShowTimetableHelp: React.Dispatch<React.SetStateAction<boolean>>;
  rows: Array<{ type: "slot"; time: string } | { type: "break" | "lunch"; label: string; timeRange: string }>;
}

export const TimetableView: React.FC<TimetableViewProps> = ({
  dailyConfigsMap,
  effectiveWeekDates,
  isFilterActive,
  mentorInterviews,
  mobilePeriodsHaveSlots,
  mobileTimetableDays,
  mySlots,
  selectedClassFilter,
  selectedLocationFilter,
  selectedStatusFilter,
  showTimetableHelp,
  timetableCellMap,
  todayStr,
  uniqueClassLabels,
  uniqueLocations,
  lateAttendanceCamApprovedSet,
  lateAttendanceCamPendingSet,
  checkAttendanceWindow,
  describeTimetableCell,
  getCanonicalSubjectName,
  getSemForClass,
  getSemesterFromSlot,
  getShortClassGroup,
  getShortSemLabel,
  getYearForClass,
  handleCellClick,
  handleClassFilterClick,
  parseSlotStartTime,
  setActiveTab,
  setSelectedLocationFilter,
  setSelectedStatusFilter,
  setShowTimetableHelp,
  rows,
}) => {
  const { slots, mentors, currentMentor, weekOffset, setWeekOffset, currentShift, setCurrentShift, demoSessions, subjectsList } = useApp();
  const { toast } = useToast();
  void toast;

  const subjectKindToneClass: Record<SubjectKindTone, string> = {
    sky: "bg-sky-50 border-sky-200 text-sky-700",
    violet: "bg-violet-50 border-violet-200 text-violet-700",
    teal: "bg-teal-50 border-teal-200 text-teal-700",
    slate: "bg-slate-100 border-slate-200 text-slate-600",
  };

  const resolveSubjectKindBadge = (course?: string | null, slot?: Slot | null) => {
    const name = (course || "").trim();
    if (!name) return null;
    const norm = (v?: string | null) => String(v || "").toLowerCase().trim();
    const dept = norm(slot?.department);
    const sem = norm(slot?.semester);
    const candidates = subjectsList.filter((sub) => isSubjectNameMatch(sub.name, name));
    // Same subject name can exist in multiple departments/semesters with different
    // types (e.g. "Machine Learning" is SKILL in BCA Sem 5, ACADEMIC in BCA Sem 4),
    // so prefer the subject row matching this slot's department + semester.
    const subject =
      (dept && sem && candidates.find((s) => norm(s.department) === dept && norm(s.semester) === sem)) ||
      (dept && candidates.find((s) => norm(s.department) === dept)) ||
      candidates[0];
    return getSubjectKindBadge(subject?.type, name);
  };

  if (!currentMentor) return null;
  return (
          <div id="timetable-grid" className="bg-white border border-slate-100 rounded-2xl p-6 space-y-6 backdrop-blur-md shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-amber-600" />
                  <h2 className="text-lg font-bold text-gray-900">My Schedule</h2>
                  <button type="button" onClick={() => setShowTimetableHelp((v) => !v)} aria-expanded={showTimetableHelp} aria-label="Help: how to use My Schedule" title="How to use My Schedule" className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 text-slate-500 hover:text-slate-900 hover:border-slate-400 cursor-pointer"><HelpCircle className="h-3.5 w-3.5" /></button>
                </div>
                {showTimetableHelp && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 font-medium space-y-1">
                    <p>Tap any period to mark attendance or request a handover for that class.</p>
                    <p>Amber = attendance pending, green = marked, blue = covering or handed over.</p>
                    <p>On phones each day is a card list — tap any period card to open it.</p>
                  </div>
                )}
                <p className="text-[11px] text-slate-400 font-semibold md:hidden">Each day below lists your periods — tap a period card to open it.</p>
                {/* Week Navigation */}
                <div className="flex items-center gap-1 bg-gray-100/80 p-1 rounded-xl border border-gray-200/60 shadow-inner">
                  <button
                    type="button"
                    onClick={() => setWeekOffset(weekOffset - 1)}
                    className="p-1.5 hover:bg-white rounded-lg text-gray-600 hover:text-amber-600 transition-all cursor-pointer"
                    title="Previous Week"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-[10px] font-bold text-gray-800 px-2 min-w-[130px] text-center select-none">
                    {effectiveWeekDates.some(d => d.dateStr === todayStr) ? "Current Week" : `${effectiveWeekDates[0]?.formatted} – ${effectiveWeekDates[effectiveWeekDates.length - 1]?.formatted}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setWeekOffset(weekOffset + 1)}
                    className="p-1.5 hover:bg-white rounded-lg text-gray-600 hover:text-amber-600 transition-all cursor-pointer"
                    title="Next Week"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Shift Selector - always shown, shift derived from slots */}
                <div className="flex bg-gray-50 p-1 rounded-xl border border-gray-200 shadow-inner">
                  <button
                    type="button"
                    onClick={() => setCurrentShift("shift_1")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${currentShift === "shift_1"
                      ? "btn-gradient shadow-sm text-white"
                      : "text-gray-500 hover:text-gray-900"
                      }`}
                  >
                    Shift 1
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentShift("shift_2")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${currentShift === "shift_2"
                      ? "btn-gradient shadow-sm text-white"
                      : "text-gray-500 hover:text-gray-900"
                      }`}
                  >
                    Shift 2
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentShift("general")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${currentShift === "general"
                      ? "btn-gradient shadow-sm text-white"
                      : "text-gray-500 hover:text-gray-900"
                      }`}
                  >
                    General
                  </button>
                </div>
              </div>
            </div>

            {/* Timetable Control Center (Filters & Legends) - Always visible in Timetable Tab */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 bg-gray-50/50 p-5 rounded-xl border border-gray-100 shadow-inner text-xs">
              {/* 1. Status Filters */}
              <div className="space-y-2">
                <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Status Filters</span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter(selectedStatusFilter === "active" ? null : "active")}
                    className={`px-3 py-1.5 rounded-xl text-[10px] font-bold shadow-sm transition-all cursor-pointer flex items-center gap-2 border ${selectedStatusFilter === "active"
                      ? "btn-gradient border-amber-500 text-white hover:bg-zinc-800"
                      : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                      }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${selectedStatusFilter === "active" ? "bg-white" : "btn-gradient"}`}></span>
                    My Active Class
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter(selectedStatusFilter === "pending" ? null : "pending")}
                    className={`px-3 py-1.5 rounded-xl text-[10px] font-bold shadow-sm transition-all cursor-pointer flex items-center gap-2 border ${selectedStatusFilter === "pending"
                      ? "bg-amber-600 border-amber-600 text-white hover:bg-amber-700"
                      : "bg-amber-50/60 border-amber-300 text-amber-900 hover:bg-amber-100/40"
                      }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${selectedStatusFilter === "pending" ? "bg-white" : "bg-amber-500"}`}></span>
                    Cover Pending
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter(selectedStatusFilter === "handover" ? null : "handover")}
                    className={`px-3 py-1.5 rounded-xl text-[10px] font-bold shadow-sm transition-all cursor-pointer flex items-center gap-2 border ${selectedStatusFilter === "handover"
                      ? "bg-amber-600 border-amber-600 text-white hover:bg-amber-700"
                      : "bg-amber-50/50 border-amber-200 text-amber-900 hover:bg-amber-100/40"
                      }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${selectedStatusFilter === "handover" ? "bg-white" : "bg-amber-500"}`}></span>
                    Handed Over / Covering
                  </button>
                </div>
              </div>

              {/* 2. Location Legends */}
              {uniqueLocations.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Location Legends</span>
                  <div className="flex flex-wrap gap-2">
                    {uniqueLocations.map((loc, idx) => {
                      const isSelected = selectedLocationFilter === loc;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedLocationFilter(selectedLocationFilter === loc ? null : loc)}
                          className={`px-3 py-1.5 rounded-xl text-[10px] font-bold shadow-sm transition-all cursor-pointer flex items-center gap-2 border ${isSelected
                            ? "bg-zinc-900 border-amber-400 text-white hover:bg-zinc-900"
                            : "bg-amber-50/50 border-amber-200 text-zinc-900 hover:bg-amber-50/40"
                            }`}
                        >
                          <span className={`h-2 w-2 rounded-full ${isSelected ? "bg-white" : "bg-amber-500"}`}></span>
                          {loc}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. Target Classes Buttons */}
              {uniqueClassLabels.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Target Classes (Semesters)</span>
                  <div className="flex flex-wrap gap-2">
                    {uniqueClassLabels.map((displayLabel, idx) => {
                      const isSelected = selectedClassFilter === displayLabel;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleClassFilterClick(displayLabel)}
                          className={`px-3 py-1.5 rounded-xl text-[10px] font-bold shadow-sm transition-all cursor-pointer border ${isSelected
                            ? "bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700 shadow-inner"
                            : "bg-emerald-50 border-emerald-100 text-emerald-700 hover:bg-emerald-100/60"
                            }`}
                        >
                          {displayLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="hidden md:block overflow-auto max-h-[70vh] rounded-xl border border-gray-200 shadow-sm relative no-scrollbar">
              {/* Weekly Grid Table View */}
              <table className="w-full table-fixed border-collapse text-left min-w-[950px]">
                <thead>
                  <tr className="text-xs font-bold uppercase border-b border-gray-200">
                    <th className="sticky top-0 left-0 z-30 p-4 text-gray-500 bg-gray-100/95 backdrop-blur-xs border-r border-b border-gray-200 w-[12%]">Day / Date</th>
                    {(() => {
                      let slotCounter = 0;
                      return rows.map((col, idx) => {
                        if (col.type === "break" || col.type === "lunch") {
                          return (
                            <th key={idx} className="sticky top-0 z-20 p-4 text-xs font-bold text-gray-400 uppercase tracking-wider text-center select-none bg-gray-50/95 backdrop-blur-xs border-b border-gray-200 w-[8%]">
                              <div>{col.label}</div>
                              <div className="text-[9px] text-gray-400 font-normal mt-0.5">{formatTimeLabel(col.timeRange)}</div>
                            </th>
                          );
                        }
                        if (col.type === "slot") {
                          slotCounter++;
                          return (
                            <th key={col.time} className="sticky top-0 z-20 p-4 text-xs font-bold text-gray-700 bg-gray-50/95 backdrop-blur-xs border-b border-gray-200 w-[12%]">
                              <div>Period {slotCounter}</div>
                              <div className="text-[10px] text-gray-400 font-normal mt-0.5">{formatTimeLabel(col.time)}</div>
                            </th>
                          );
                        }
                        return null;
                      });
                    })()}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {effectiveWeekDates.map((date) => {
                    return (
                      <tr key={date.day} className="h-24 hover:bg-gray-50/10 transition-colors">
                        {/* First Cell: Day / Date */}
                        <td className="sticky left-0 z-10 p-3 text-xs font-bold text-gray-700 border-r border-gray-200 bg-gray-50/95 backdrop-blur-xs align-middle">
                          <div className="flex flex-col justify-center items-center">
                            <span className="text-sm font-black text-gray-900 leading-none">{date.day}</span>
                            <span className="text-[9px] text-gray-400 font-extrabold uppercase mt-1 leading-none">{date.formatted}</span>
                            {mentorInterviews.some((inv: any) => inv.target_date === date.dateStr) && (
                              <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                                Interview
                              </span>
                            )}
                            {(() => {
                              const cfg = dailyConfigsMap.get(date.dateStr);
                              if (!cfg || !cfg.day_type) {
                                return (
                                  <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase bg-amber-100 text-amber-700 border border-amber-200 shrink-0 text-center leading-tight" title="Day order not configured by CM">
                                    No Order
                                  </span>
                                );
                              }
                              if (cfg.day_type === "holiday") {
                                return (
                                  <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase bg-rose-100 text-rose-700 border border-rose-200 shrink-0" title={cfg.notes || "Holiday"}>
                                    Holiday
                                  </span>
                                );
                              }
                              if (cfg.day_type === "event") {
                                return (
                                  <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase bg-amber-50 text-amber-700 border border-amber-200 shrink-0" title={cfg.notes || "Campus Event"}>
                                    Event
                                  </span>
                                );
                              }
                              if (cfg.day_type === "exam_day") {
                                return (
                                  <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200 shrink-0" title={cfg.notes || "Exam Day"}>
                                    Exam
                                  </span>
                                );
                              }
                              if (cfg.day_order && cfg.day_order !== "None") {
                                return (
                                  <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                                    {cfg.day_order}
                                  </span>
                                );
                              }
                              return (
                                <span className="mt-1.5 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase bg-amber-100 text-amber-700 border border-amber-200 shrink-0 text-center leading-tight" title="Day order not configured by CM">
                                  No Order
                                </span>
                              );
                            })()}
                          </div>
                        </td>

                        {/* Columns */}
                        {rows.map((col, cIdx) => {
                          if (col.type === "break" || col.type === "lunch") {
                            return (
                              <td
                                key={`break-${cIdx}`}
                                className="p-2 text-center text-xs font-extrabold text-gray-500 bg-gray-50/5 uppercase tracking-widest italic select-none border-r border-gray-100 last:border-r-0 align-middle"
                              >
                                {col.label}
                              </td>
                            );
                          }

                          if (col.type !== "slot") return null;
                          const time = col.time;
                          const cellData = timetableCellMap.get(`${date.dateStr}|${time}`);
                          const slotResult = cellData?.slot ? { slot: cellData.slot, type: cellData.type, demoSession: cellData.demoSession, originalMentorId: cellData.originalMentorId, handover: cellData.approvedReq } : null;
                          const slot = cellData?.slot;
                          const isOwn = cellData?.type === "own";
                          const isCovering = cellData?.type === "covering";
                          const isDemo = cellData?.type === "demo";
                          const demoSession = cellData?.demoSession;

                          if (isDemo && demoSession) {
                            return (
                              <td key={time} className="p-1.5 h-24 border-r border-gray-100 last:border-r-0 transition-all bg-rose-50/20">
                                <div className="h-full flex flex-col justify-between p-2 rounded-xl border border-rose-200 bg-rose-50/70 text-xs shadow-2xs">
                                  <div>
                                    <div className="flex items-center justify-between gap-1 mb-1">
                                      <span className="px-1.5 py-0.5 rounded btn-gradient text-[11px] font-black text-white uppercase tracking-wide">
                                        DEMO PRESENTATION
                                      </span>
                                      <span className={`text-[11px] font-black uppercase px-1 py-0.5 rounded ${demoSession.status === "completed" ? "bg-emerald-100 text-emerald-800" :
                                        demoSession.status === "reallocation_required" ? "bg-amber-100 text-amber-800" :
                                          "bg-rose-100 text-rose-700"
                                        }`}>
                                        {demoSession.status}
                                      </span>
                                    </div>
                                    <div className="font-extrabold text-[10.5px] text-rose-950 line-clamp-1 leading-tight mb-0.5">
                                      {demoSession.subject}
                                    </div>
                                    <div className="text-[9px] text-rose-700 font-bold truncate">
                                      SME (Subject Matter Expert): {demoSession.smeName}
                                    </div>
                                  </div>
                                  <div className="text-[8.5px] text-rose-600 font-semibold truncate pt-1 border-t border-rose-100">
                                    Cohort: {demoSession.stream || "Group"}
                                  </div>
                                </div>
                              </td>
                            );
                          }

                          if (cellData?.type === "exam") {
                            const examInfo = cellData.exam;
                            const hasAtt = cellData.hasAttendance;
                            return (
                              <td key={time} className="p-1.5 h-24 border-r border-gray-100 last:border-r-0 transition-all bg-amber-50/20">
                                <div
                                  role="button"
                                  tabIndex={0}
                                  aria-label={`Open exam session on ${date.day} at ${formatTimeLabel(time)}`}
                                  onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && slot) { e.preventDefault(); handleCellClick(date.day, date.dateStr, date.formatted, time); } }}
                                  onClick={() => {
                                    if (slot) {
                                      handleCellClick(date.day, date.dateStr, date.formatted, time);
                                    }
                                  }}
                                  className="h-full flex flex-col justify-between p-2 rounded-xl border border-amber-200 bg-amber-50/70 text-xs shadow-2xs cursor-pointer hover:border-amber-400 transition-all"
                                >
                                  <div>
                                    <div className="flex items-center justify-between gap-1 mb-1">
                                      <span className="px-1.5 py-0.5 rounded bg-zinc-900 text-[11px] font-black text-white uppercase tracking-wide">
                                        {examInfo?.exam_type || "EXAMINATION"}
                                      </span>
                                      {examInfo?.hall_room && (
                                        <span className="text-[7.5px] font-bold text-amber-800 truncate max-w-[80px]">
                                          {examInfo.hall_room}
                                        </span>
                                      )}
                                    </div>
                                    <div className="font-extrabold text-[10px] text-zinc-900 line-clamp-1 leading-tight mb-0.5">
                                      {examInfo?.subject_name || slot?.course || "Assessment Session"}
                                    </div>
                                  </div>
                                  <div className="flex items-center justify-between text-[8px] mt-1 pt-1 border-t border-amber-200/60 font-black uppercase">
                                    <span className="text-amber-800 font-mono">
                                      {examInfo?.session_time || formatTimeLabel(time)}
                                    </span>
                                    {hasAtt ? (
                                      <span className="px-1.5 py-0.5 rounded text-[7.5px] bg-emerald-100 text-emerald-800 border border-emerald-300">
                                        Marked
                                      </span>
                                    ) : (
                                      <span className="px-1.5 py-0.5 rounded text-[7.5px] bg-amber-50 text-amber-800 border border-amber-200">
                                        Mark Exam Att
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>
                            );
                          }

                          // Check Handover state for this slot on this date — use pre-computed values
                          const pendingReq = cellData?.pendingReq ?? null;
                          const approvedReq = cellData?.approvedReq ?? null;
                          const hasAttendance = cellData?.hasAttendance ?? false;

                          let cellStatus: "active" | "pending" | "handover" | null = cellData?.cellStatus ?? null;

                          // Filters already applied in timetableCellMap — no need to re-check
                          const isFilteredOut = !slot;

                          const isFuture = date.dateStr > todayStr || (date.dateStr === todayStr && (() => {
                            const periodStart = parseSlotStartTime(time);
                            return periodStart ? new Date() < periodStart : false;
                          })());

                          let cardClass = "";
                          if (hasAttendance) {
                            cardClass = "bg-emerald-50/30 border-emerald-200 text-emerald-950 hover:border-emerald-400";
                          } else if (!isFuture) {
                            cardClass = "bg-amber-50/20 border-amber-300 text-amber-950 hover:border-amber-400";
                          } else if (isCovering || approvedReq) {
                            cardClass = "bg-amber-50/40 border-amber-200 text-amber-900 hover:border-amber-300";
                          } else if (pendingReq) {
                            cardClass = "bg-amber-50/50 border-amber-300 text-amber-900 hover:border-amber-400";
                          } else {
                            cardClass = "bg-white border-slate-200 text-slate-700 hover:border-amber-400";
                          }

                          return (
                            <td
                              key={time}
                              role={slot && !isFilteredOut ? "button" : undefined}
                              tabIndex={slot && !isFilteredOut ? 0 : undefined}
                              aria-label={slot && !isFilteredOut ? `Open ${getCanonicalSubjectName(slot.course)} on ${date.day} at ${formatTimeLabel(time)}` : undefined}
                              onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && slot && !isFilteredOut) { e.preventDefault(); handleCellClick(date.day, date.dateStr, date.formatted, time); } }}
                              onClick={slot && !isFilteredOut ? () => handleCellClick(date.day, date.dateStr, date.formatted, time) : undefined}
                              className={`p-1.5 h-24 border-r border-gray-100 last:border-r-0 transition-all ${slot && !isFilteredOut ? "cursor-pointer hover:bg-gray-50/50" : isFilterActive ? "bg-white" : "bg-gray-50/10"
                                }`}
                            >
                              {slot && !isFilteredOut ? (
                                <div className={`h-full flex flex-col justify-between p-2 rounded-xl border text-xs transition-all shadow-sm ${cardClass}`}>
                                  <div>
                                    {(() => {
                                      const { name, sem } = getShortClassGroup(slot.classGroup);
                                      const yearStr = getYearForClass(slot.classGroup);
                                      const calculatedSem = sem || getSemForClass(slot.classGroup) || (slot.course ? getShortSemLabel(getSemesterFromSlot(slot)) : "");
                                      return (
                                        <div className="flex flex-wrap items-center gap-1 mb-1.5 max-w-full">
                                          {/* Department Badge */}
                                          <span className="px-1.2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[11px] font-black text-amber-700 uppercase tracking-wide truncate max-w-[50px]" title={name}>
                                            {name}
                                          </span>
                                          {/* Year Badge */}
                                          {yearStr && (
                                            <span className="px-1 py-0.5 rounded bg-amber-50 border border-amber-300 text-[11px] font-black text-amber-700 uppercase shrink-0">
                                              {yearStr.replace(" Year", " Yr")}
                                            </span>
                                          )}
                                          {/* Semester Badge */}
                                          {calculatedSem && (
                                            <span className="px-1 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[7.5px] font-black text-emerald-700 uppercase shrink-0">
                                              {calculatedSem}
                                            </span>
                                          )}
                                          {/* Subject Kind Badge */}
                                          {(() => {
                                            const kind = resolveSubjectKindBadge(approvedReq?.course || slot.course, slot);
                                            return kind ? (
                                              <span
                                                className={`px-1 py-0.5 rounded border text-[7.5px] font-black uppercase shrink-0 ${subjectKindToneClass[kind.tone]}`}
                                                title={`Subject type: ${kind.label}`}
                                              >
                                                {kind.label}
                                              </span>
                                            ) : null;
                                          })()}
                                        </div>
                                      );
                                    })()}

                                    <div className="font-extrabold text-[10.5px] text-gray-800 line-clamp-2 leading-tight mb-1" title={approvedReq?.course || slot.course}>
                                      {approvedReq?.course || slot.course}
                                    </div>
                                    <div className="flex items-center gap-1 text-[10px] text-gray-600">
                                      <MapPin className="h-2.5 w-2.5 shrink-0 text-gray-400" />
                                      <span className="truncate font-semibold">{slot.location}</span>
                                    </div>
                                    {cellData?.demoSession && (
                                      <div className="mt-1 flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-[11px] font-black text-rose-700 dark:text-rose-300">
                                        <span>L&D (Learning & Development) Demo: {cellData.demoSession.subject} ({cellData.demoSession.smeName || "SME"})</span>
                                      </div>
                                    )}
                                  </div>

                                  <div className="flex items-center justify-between text-[9px] mt-1 pt-1.5 border-t border-slate-100 font-semibold">
                                    {hasAttendance ? (
                                      <span className="text-[8.5px] font-bold text-emerald-600 flex items-center gap-0.5">
                                        <CheckCircle className="h-3.5 w-3.5 shrink-0" /> Marked
                                      </span>
                                    ) : (() => {
                                      const windowCheck = checkAttendanceWindow(date.dateStr, time);
                                      const camKey = `${slot.id}|${date.dateStr}`;
                                      const approvedLateCamReq = lateAttendanceCamApprovedSet.has(camKey);
                                      const pendingLateCamReq = lateAttendanceCamPendingSet.has(camKey);
                                      const isDeadlineExpired = !windowCheck.open && windowCheck.reason === "expired" && !approvedLateCamReq;

                                      if (pendingLateCamReq) {
                                        return (
                                          <span className="text-[8.5px] font-black text-amber-700 flex items-center gap-0.5 uppercase tracking-wider">
                                            Campus Manager (CM) Pending
                                          </span>
                                        );
                                      }
                                      if (approvedLateCamReq) {
                                        return (
                                          <span className="text-[8.5px] font-black text-emerald-700 flex items-center gap-0.5 uppercase tracking-wider">
                                            Unlocked
                                          </span>
                                        );
                                      }
                                      if (isDeadlineExpired) {
                                        return (
                                          <span className="text-[8.5px] font-black text-rose-700 flex items-center gap-0.5 uppercase tracking-wider">
                                            Request CM (Campus Manager)
                                          </span>
                                        );
                                      }
                                      if (!isFuture) {
                                        return (
                                          <span className="text-[8.5px] font-black text-amber-700 flex items-center gap-0.5 uppercase tracking-wider">
                                            Pending
                                          </span>
                                        );
                                      }
                                      if (isCovering) {
                                        return (
                                          <span className="text-amber-600 flex items-center gap-0.5 truncate">
                                            Cover: {mentors.find(m => m.id === cellData?.originalMentorId)?.name?.split(" ")[0] || "Staff"}
                                          </span>
                                        );
                                      }
                                      if (approvedReq) {
                                        return (
                                          <span className="text-amber-600 flex items-center gap-0.5 truncate">
                                            Covered: {approvedReq.coverStaffName?.split(" ")[0] || "Staff"}
                                          </span>
                                        );
                                      }
                                      if (pendingReq) {
                                        return (
                                          <span className="text-amber-600 truncate">
                                            Cover Pending
                                          </span>
                                        );
                                      }
                                      return <span className="text-gray-500">My Class</span>;
                                    })()}

                                    <span className={`px-1.5 py-0.5 rounded-sm text-[11px] font-extrabold uppercase ${isCovering || approvedReq
                                      ? 'bg-amber-100 text-amber-700 border border-amber-200/50'
                                      : pendingReq
                                        ? 'bg-amber-100 text-amber-700 border border-amber-200/50'
                                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                                      }`}>
                                      {isCovering ? 'Covering' : approvedReq ? 'Handed Over' : pendingReq ? 'Pending' : 'Active'}
                                    </span>
                                  </div>
                                </div>
                              ) : (() => {
                                // Check for scheduled interview session on this date & period
                                const interviewSession = mentorInterviews?.find((inv: any) => {
                                  if (inv.target_date !== date.dateStr) return false;
                                  const prefTime = inv.preferred_start_time || "08:20 AM - 09:10 AM";
                                  const slotTimeNorm = time.replace(/\s+/g, "").toLowerCase();
                                  const prefTimeNorm = prefTime.replace(/\s+/g, "").toLowerCase();
                                  if (slotTimeNorm.includes(prefTimeNorm) || prefTimeNorm.includes(slotTimeNorm)) return true;

                                  // Check student slots for this mentor on this time
                                  if (inv.student_slots && inv.student_slots.some((s: any) => s.mentor_id === currentMentor.id && (s.slot_start_time?.includes(time) || time.includes(s.slot_start_time)))) return true;

                                  // Match by start hour (e.g. 8.20 / 08:20 or 9.00 / 09:00)
                                  const startHourMin = prefTime.split("-")[0].trim().toLowerCase().replace(".", ":");
                                  const cellStartHourMin = time.split("-")[0].trim().toLowerCase().replace(".", ":");
                                  if (startHourMin && cellStartHourMin && (startHourMin.includes(cellStartHourMin) || cellStartHourMin.includes(startHourMin))) return true;

                                  // If session is assigned to mentor and this is Period 1 (8.20 AM / 9.00 AM):
                                  if ((time.startsWith("8.20") || time.startsWith("08:20") || time.startsWith("9.00") || time.startsWith("09:00")) && (inv.status === "assigned" || inv.status === "completed" || inv.status === "pending_verification")) return true;

                                  return false;
                                });

                                if (interviewSession) {
                                  const isCompleted = interviewSession.status === "completed";
                                  const isEvaluator = interviewSession.student_slots?.some((s: any) => s.mentor_id === currentMentor.id) ||
                                    interviewSession.assigned_mentor_ids?.includes(currentMentor.id);
                                  const mySlots = (interviewSession.student_slots || []).filter((s: any) => s.mentor_id === currentMentor.id);
                                  const myCandidateCount = mySlots.length > 0 ? mySlots.length : (interviewSession.allocated_students || interviewSession.student_count || 3);
                                  const isInternal = interviewSession.type === "internal" || mySlots[0]?.mode === "in_person";
                                  const meetLink = !isInternal ? (mySlots[0]?.gmeet_link || interviewSession.gmeet_link) : null;

                                  return (
                                    <div
                                      role="button"
                                      tabIndex={0}
                                      aria-label="Open interview module"
                                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setActiveTab("interviews"); } }}
                                      onClick={() => setActiveTab("interviews")}
                                      className={`h-full flex flex-col justify-between p-2 rounded-xl border text-xs shadow-xs transition-all cursor-pointer ${isCompleted
                                        ? "bg-emerald-50/80 border-emerald-300 text-emerald-950 hover:border-emerald-400"
                                        : "bg-amber-50/80 border-amber-200 text-zinc-900 hover:border-amber-400 hover:shadow-sm"
                                        }`}
                                    >
                                      <div>
                                        <div className="flex flex-wrap items-center gap-1 mb-1 max-w-full">
                                          <span className="px-1.5 py-0.5 rounded bg-amber-100/80 border border-amber-200 text-[7.5px] font-black text-amber-800 uppercase tracking-wide">
                                            INTERVIEW ({interviewSession.type?.toUpperCase() || "EXTERNAL"})
                                          </span>
                                          <span className="text-[7.5px] font-bold text-amber-700">
                                            {isEvaluator ? `Evaluator` : `Host Raiser`}
                                          </span>
                                        </div>
                                        <div className="font-extrabold text-[10.5px] leading-tight mb-1 text-zinc-900 line-clamp-2" title={interviewSession.subject}>
                                          {interviewSession.subject}
                                        </div>
                                        <div className="text-[8.5px] text-amber-800 font-semibold truncate leading-none">
                                          {interviewSession.class_group || "Cohort"} • {myCandidateCount} Candidates
                                        </div>
                                      </div>

                                      <div className="flex items-center justify-between text-[8px] mt-1 pt-1.5 border-t border-amber-200/60 font-black uppercase">
                                        {!isInternal && meetLink ? (
                                          <a
                                            href={meetLink}
                                            target="_blank"
                                            rel="noreferrer"
                                            onClick={(e) => e.stopPropagation()}
                                            className="text-amber-600 hover:underline inline-flex items-center gap-0.5 font-bold"
                                          >
                                            <Video className="w-2.5 h-2.5" /> GMeet
                                          </a>
                                        ) : (
                                          <span className="text-amber-700 font-mono">{isInternal ? "In-Person" : "15m Slots"}</span>
                                        )}
                                        <span className={`px-1.5 py-0.5 rounded text-[7.5px] ${isCompleted
                                          ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                          : "bg-amber-50 text-amber-800 border border-amber-200"
                                          }`}>
                                          {isCompleted ? "Completed" : "Scheduled"}
                                        </span>
                                      </div>
                                    </div>
                                  );
                                }

                                const demoSession = demoSessions?.find(
                                  (ds) =>
                                    ds.mentorId === currentMentor.id &&
                                    ds.dateStr === date.dateStr &&
                                    ds.timeSlot === time
                                );
                                if (demoSession) {
                                  const isCompleted = demoSession.status === "completed";
                                  return (
                                    <div className={`h-full flex flex-col justify-between p-2 rounded-xl border text-xs shadow-sm ${isCompleted
                                      ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
                                      : "bg-rose-50/50 border-rose-200 text-rose-900"
                                      }`}>
                                      <div>
                                        <div className="flex flex-wrap items-center gap-1 mb-1 max-w-full">
                                          <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 border border-rose-200 text-[7px] font-black text-rose-700 dark:text-rose-400 uppercase tracking-wide">
                                            Demo Review
                                          </span>
                                          <span className="text-[7.5px] font-black text-rose-400">Week {demoSession.week}</span>
                                        </div>
                                        <div className="font-extrabold text-[10px] leading-tight mb-1 text-gray-800 dark:text-white line-clamp-1">
                                          {demoSession.subject}
                                        </div>
                                        <div className="text-[8px] text-gray-500 font-semibold truncate leading-none">
                                          SME (Subject Matter Expert): {demoSession.smeName}
                                        </div>
                                      </div>
                                      <div className="flex items-center justify-between text-[7.5px] mt-1 pt-1.5 border-t border-slate-100 dark:border-slate-800 font-black uppercase">
                                        {isCompleted ? (
                                          <span className="text-emerald-600">Score: {demoSession.marks}</span>
                                        ) : (
                                          <span className="text-rose-600">Scheduled</span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                }
                                return isFilterActive ? null : (
                                  <div className="h-full flex items-center justify-center border border-dashed border-gray-200 rounded-xl bg-gray-50/10">
                                    <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">No class</span>
                                  </div>
                                );
                              })()}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* F8: phone timetable — same period data as the 950px grid, one card
                per period instead of a sideways-scrolling table. */}
            <div className="md:hidden space-y-5">
              {(() => {
                if (!mobilePeriodsHaveSlots) {
                  return (
                    <div className="rounded-xl border border-dashed border-gray-200 p-6 text-center">
                      <p className="text-xs font-bold text-slate-500">No classes match these filters this week.</p>
                      <p className="text-[11px] text-slate-400 font-medium mt-1">Clear the status, location or class filter to see your periods.</p>
                    </div>
                  );
                }
                return mobileTimetableDays.map((date) => {
                  const cfg = dailyConfigsMap.get(date.dateStr);
                  const dayBadge = !cfg || !cfg.day_type
                    ? { label: "No Order", tone: "amber" as const }
                    : cfg.day_type === "holiday"
                      ? { label: "Holiday", tone: "rose" as const }
                      : cfg.day_type === "event"
                        ? { label: "Event", tone: "amber" as const }
                        : cfg.day_type === "exam_day"
                          ? { label: "Exam", tone: "amber" as const }
                          : cfg.day_order && cfg.day_order !== "None"
                            ? { label: cfg.day_order, tone: "slate" as const }
                            : { label: "No Order", tone: "amber" as const };

                  return (
                    <section key={date.dateStr} aria-label={`${date.day}, ${date.formatted}`} className="rounded-2xl border border-gray-200 bg-white shadow-card overflow-hidden">
                      <header className="flex items-center justify-between gap-2 border-b border-gray-100 bg-gray-50/70 px-3.5 py-2.5">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <h3 className="text-xs font-black text-gray-900">{date.day}</h3>
                          <span className="text-[10px] font-bold text-gray-400 uppercase truncate">{date.formatted}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {mentorInterviews.some((inv: any) => inv.target_date === date.dateStr) && (
                            <span className="px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200">Interview</span>
                          )}
                          <span className={`px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase border ${dayBadge.tone === "rose"
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : dayBadge.tone === "amber"
                              ? "bg-amber-50 text-amber-800 border-amber-200"
                              : "bg-slate-100 text-slate-600 border-slate-200"
                            }`}>
                            {dayBadge.label}
                          </span>
                        </div>
                      </header>

                      {date.periods.length === 0 ? (
                        <p className="px-3.5 py-3 text-[11px] font-semibold text-slate-400">No periods scheduled.</p>
                      ) : (
                        <ul className="divide-y divide-gray-100">
                          {date.periods.map(({ time, periodNumber, cell }) => {
                            const status = describeTimetableCell(date.dateStr, time, cell);
                            const slot = cell.slot;
                            const { name: deptName, sem } = getShortClassGroup(slot?.classGroup || "");
                            const label = `Open ${getCanonicalSubjectName(cell.approvedReq?.course || slot?.course || "period")} on ${date.day} at ${formatTimeLabel(time)}`;
                            return (
                              <li key={time}>
                                <div className="flex items-start gap-3 px-3.5 py-3">
                                  <div className="w-14 shrink-0">
                                    <span className="block text-[10px] font-black uppercase tracking-wider text-amber-700">P{periodNumber}</span>
                                    <span className="block text-[10px] font-bold text-gray-500 font-mono">{formatTimeLabel(time)}</span>
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <p className="text-xs font-bold text-slate-900 truncate" title={cell.approvedReq?.course || slot?.course}>
                                        {getCanonicalSubjectName(cell.approvedReq?.course || slot?.course || "")}
                                      </p>
                                      {(() => {
                                        const kind = resolveSubjectKindBadge(cell.approvedReq?.course || slot?.course, slot);
                                        return kind ? (
                                          <span
                                            className={`shrink-0 px-1.5 py-0.5 rounded border text-[8px] font-black uppercase tracking-wide ${subjectKindToneClass[kind.tone]}`}
                                            title={`Subject type: ${kind.label}`}
                                          >
                                            {kind.label}
                                          </span>
                                        ) : null;
                                      })()}
                                    </div>
                                    <p className="text-[10.5px] font-semibold text-slate-500 truncate mt-0.5">
                                      {[deptName, sem].filter(Boolean).join(" · ")}
                                      {slot?.location ? ` · ${slot.location}` : ""}
                                    </p>
                                    <span className={`inline-block mt-1.5 px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${status.tone === "emerald"
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                      : status.tone === "blue"
                                        ? "bg-amber-50 text-amber-700 border-amber-200"
                                        : status.tone === "pink"
                                          ? "bg-rose-50 text-rose-700 border-rose-200"
                                          : status.tone === "rose"
                                            ? "bg-rose-50 text-rose-700 border-rose-200"
                                            : status.tone === "amber"
                                              ? "bg-amber-50 text-amber-800 border-amber-200"
                                              : "bg-slate-100 text-slate-600 border-slate-200"
                                      }`}>
                                      {status.label}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleCellClick(date.day, date.dateStr, date.formatted, time)}
                                    aria-label={label}
                                    className="shrink-0 self-center px-2.5 py-2 min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-1 text-[10px] font-black uppercase tracking-wide cursor-pointer"
                                  >
                                    Open
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </section>
                  );
                });
              })()}
            </div>
          </div>
  );
};
