"use client";

import React, { useState, useMemo, useCallback, useDeferredValue, useEffect } from "react";
import { useApp, Mentor, Slot, Holiday } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { getLocalDateStr, getInstitutionDateStr, getInstitutionDateStrOffset } from "@/lib/localDate";
import { ALL_SEMESTERS, getSemestersForCourse, getCurrentSemesterForCourse, getCurrentTermSemesterForYear } from "@/lib/semesters";
import { formatSemesterLabel, formatTimeLabel, getAvailableSectionsForCourse, getDeptFromClassGroup, isAcademicSubject, isCohortMatching, isSameSemester, isSkillSubject, isSubjectNameMatch, matchCanonicalCourse, parseCohort, resolveRecordSection, resolveStudentYearNumber, toSemesterNumber } from "@/lib/utils";
import { Pagination } from "@/components/ui/Pagination";
import { Dialog } from "@/components/ui/dialog";
import { CourseInfoButton } from "../../CourseInfoModal";
import { AlertCircle, ArrowUpRight, BookOpen, Calendar, Check, CheckCircle, ClipboardList, Clock, Download, Edit2, FileSpreadsheet, FileText, Filter, GraduationCap, Layers, Loader2, Plus, Save, Search, ShieldAlert, Sparkles, Target, Trash2, Upload, Video, X } from "lucide-react";

export interface AcademicTrackerStudioProps {
  currentMentor: Mentor;
  mentorClasses: string[];
  mentorSubjects: string[];
  activeTab: string;
  mySlots: Slot[];
  dailyConfigsMap: Map<string, any>;
  getMappedDayForDate: (dateStr: string, defaultDay: string) => string;
  parseSlotStartTime: (timeStr: string) => Date | null;
}

export const AcademicTrackerStudio: React.FC<AcademicTrackerStudioProps> = ({
  currentMentor,
  mentorClasses,
  mentorSubjects,
  activeTab,
  mySlots,
  dailyConfigsMap,
  getMappedDayForDate,
  parseSlotStartTime,
}) => {
  const { slots, students, subjectsList, coursesList, weeklyAcademicTasks, studentAcademicTracker, academicTracker, saveAcademicTrackerEntry, deleteAcademicTrackerEntry, assignWeeklyAcademicTask, gradeStudentAcademicTask, bulkUploadAcademicMarks, deleteWeeklyAcademicTask, approvedHandovers, studentAttendance, reloadStudentAcademicTracker, reloadAcademicTracker } = useApp();
  const { toast, confirm: showConfirm } = useToast();

  // This tab is the only surface that renders the academic-tracker slices, and the
  // login bundle now leaves them off (they are multi-megabyte and never first paint).
  // Fetch them here, scoped to just those slices, the first time the tab opens.
  useEffect(() => {
    if (studentAcademicTracker.length === 0 || academicTracker.length === 0) {
      void reloadStudentAcademicTracker();
      void reloadAcademicTracker();
    }
    // Runs once per mount: the guard above stops a refetch once the slices are populated.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [deletingAcadWeeklyTask, setDeletingAcadWeeklyTask] = useState(false);

  // ── Academic Tracker state hooks (Date-wise period topic/unit logging) ──────
  const [acadTrackerSubject, setAcadTrackerSubject] = useState<string>("");
  const [acadTrackerUnitFilter, setAcadTrackerUnitFilter] = useState<string>("all");
  const [acadTrackerSearch, setAcadTrackerSearch] = useState<string>("");
  const [acadTrackerStartDate, setAcadTrackerStartDate] = useState<string>(() => getInstitutionDateStrOffset(-7));
  const [acadTrackerEndDate, setAcadTrackerEndDate] = useState<string>(() => getLocalDateStr());
  const [showAcadLogModal, setShowAcadLogModal] = useState<boolean>(false);
  const [editingAcadEntry, setEditingAcadEntry] = useState<any | null>(null);
  const [acadFormDate, setAcadFormDate] = useState<string>(() => new Date().toISOString().split("T")[0]);
  const [acadFormPeriodSlot, setAcadFormPeriodSlot] = useState<string>("Period 1 (09:00 - 10:00 AM)");
  const [acadFormClassGroup, setAcadFormClassGroup] = useState<string>("");
  const [acadFormSubject, setAcadFormSubject] = useState<string>("");
  const [acadFormUnit, setAcadFormUnit] = useState<string>("Unit 1");
  const [acadFormTopic, setAcadFormTopic] = useState<string>("");
  const [acadFormComments, setAcadFormComments] = useState<string>("");
  const [acadFormStatus, setAcadFormStatus] = useState<string>("Conducted");
  const [isSavingAcadEntry, setIsSavingAcadEntry] = useState<boolean>(false);
  const [showAcadEditRequestModal, setShowAcadEditRequestModal] = useState<boolean>(false);
  const [targetAcadEditLog, setTargetAcadEditLog] = useState<any | null>(null);
  const [acadEditReason, setAcadEditReason] = useState<string>("");
  const [acadEditProposedTopic, setAcadEditProposedTopic] = useState<string>("");
  const [acadEditProposedComments, setAcadEditProposedComments] = useState<string>("");
  const [isSubmittingAcadEditReq, setIsSubmittingAcadEditReq] = useState<boolean>(false);

  // ── Weekly Academic Tracker Sub-view states ──────────────────────────────
  const [acadActiveSubTab, setAcadActiveSubTab] = useState<"ledger" | "weekly">("ledger");
  const [acadWeeklyDept, setAcadWeeklyDept] = useState<string>("");
  const [acadWeeklySem, setAcadWeeklySem] = useState<string>("");
  const [acadWeeklySection, setAcadWeeklySection] = useState<string>("");
  const [acadWeeklySubject, setAcadWeeklySubject] = useState<string>("");
  const [acadWeeklyWeek, setAcadWeeklyWeek] = useState<number>(1);
  const [acadWeeklySearch, setAcadWeeklySearch] = useState<string>("");
  const deferredAcadWeeklySearch = useDeferredValue(acadWeeklySearch);
  const [acadWeeklyStatusFilter, setAcadWeeklyStatusFilter] = useState<string>("all");
  const [acadWeeklyPage, setAcadWeeklyPage] = useState<number>(1);
  const [acadWeeklyPageSize, setAcadWeeklyPageSize] = useState<number>(25);
  const [acadTaskName, setAcadTaskName] = useState<string>("");
  const [acadTaskDate, setAcadTaskDate] = useState<string>(() => getLocalDateStr());
  const [acadTaskPdf, setAcadTaskPdf] = useState<string>("");
  const [acadIncludeQuiz, setAcadIncludeQuiz] = useState<boolean>(true);
  const [acadQuizUrl, setAcadQuizUrl] = useState<string>("");
  const [acadIncludeAssessment, setAcadIncludeAssessment] = useState<boolean>(true);
  const [acadAssessmentUrl, setAcadAssessmentUrl] = useState<string>("");
  const [acadIncludeAssignment, setAcadIncludeAssignment] = useState<boolean>(true);
  const [acadAssignmentUrl, setAcadAssignmentUrl] = useState<string>("");
  const [isEditingAcadTask, setIsEditingAcadTask] = useState<boolean>(false);
  const [isUploadingAcadExcel, setIsUploadingAcadExcel] = useState<boolean>(false);
  const [acadSaveStatusMap, setAcadSaveStatusMap] = useState<{ [key: string]: "idle" | "saving" | "saved" | "error" }>({});

  const [acadMarksDraft, setAcadMarksDraft] = useState<Record<string, { quiz?: string; assessment?: string; assignment?: string; feedback?: string }>>({});


  const saveAcadMarkRow = useCallback(async (
    email: string,
    studentId: string,
    classGroup: string,
    subj: string,
    week: number,
    currentAttendance: string,
    fallbackMarks: { quiz: string; assessment: string; assignment: string; feedback: string }
  ) => {
    const draft = acadMarksDraft[email] || {};
    const qmVal = draft.quiz !== undefined ? draft.quiz : fallbackMarks.quiz;
    const asmVal = draft.assessment !== undefined ? draft.assessment : fallbackMarks.assessment;
    const agmVal = draft.assignment !== undefined ? draft.assignment : fallbackMarks.assignment;
    const fbVal = draft.feedback !== undefined ? draft.feedback : fallbackMarks.feedback;

    const isInvalid = [qmVal, asmVal, agmVal].some(v => v !== "" && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 10));
    if (isInvalid) {
      toast("Quiz, Assessment, and Assignment marks must be between 0 and 10", "error");
      setAcadSaveStatusMap(prev => ({ ...prev, [email]: "error" }));
      return;
    }

    setAcadSaveStatusMap(prev => ({ ...prev, [email]: "saving" }));
    try {
      const res = await gradeStudentAcademicTask({
        studentEmail: email,
        studentId,
        classGroup,
        subject: subj,
        weekNumber: week,
        quizMarks: qmVal !== "" ? parseFloat(qmVal) : null,
        assessmentMarks: asmVal !== "" ? parseFloat(asmVal) : null,
        assignmentMarks: agmVal !== "" ? parseFloat(agmVal) : null,
        attendanceStatus: currentAttendance || "Present",
        feedback: fbVal || "",
        gradedBy: currentMentor?.id || ""
      });
      if (res?.success) {
        setAcadSaveStatusMap(prev => ({ ...prev, [email]: "saved" }));
        setAcadMarksDraft(prev => {
          const next = { ...prev };
          delete next[email];
          return next;
        });
        toast("Academic marks saved successfully", "success");
        setTimeout(() => {
          setAcadSaveStatusMap(prev => {
            if (prev[email] === "saved") {
              const next = { ...prev };
              delete next[email];
              return next;
            }
            return prev;
          });
        }, 3000);
      } else {
        setAcadSaveStatusMap(prev => ({ ...prev, [email]: "error" }));
        toast(res?.message || "Failed to save marks", "error");
      }
    } catch (e: any) {
      setAcadSaveStatusMap(prev => ({ ...prev, [email]: "error" }));
      toast(e?.message || "Error saving marks", "error");
    }
  }, [currentMentor?.id, gradeStudentAcademicTask, acadMarksDraft, toast]);

  return (
    <>
        {(() => {
          // Mentor's assigned academic subjects from Batch Creation (type "ACADEMIC" / non-skill)
          const mentorAcademicSubjects = mentorSubjects.filter(s => {
            const subObj = subjectsList.find(sub => sub.name.toLowerCase().trim() === s.toLowerCase().trim());
            return isAcademicSubject(subObj || s);
          });
          const availableAcadSubjects = mentorAcademicSubjects.length > 0 ? mentorAcademicSubjects : mentorSubjects.filter(s => {
            const subObj = subjectsList.find(sub => sub.name.toLowerCase().trim() === s.toLowerCase().trim());
            return isAcademicSubject(subObj || s);
          });
          const currentSelectedSubject = acadTrackerSubject && acadTrackerSubject !== "all"
            ? acadTrackerSubject
            : "";

          // Mentor's class groups
          const mentorClassesList = Array.from(new Set([
            ...mentorClasses,
            ...mySlots.map(s => s.classGroup).filter(Boolean)
          ]));

          // Mentor's academic tracker records
          const myLogs = (academicTracker || []).filter(log =>
            log.mentor_id === currentMentor.id ||
            (currentMentor.email && log.mentor_id?.toLowerCase().trim() === currentMentor.email.toLowerCase().trim()) ||
            (log.mentor_name && log.mentor_name?.toLowerCase().trim() === currentMentor.name?.toLowerCase().trim())
          );

          // Filtered logs
          const filteredLogs = myLogs.filter(log => {
            if (currentSelectedSubject && currentSelectedSubject !== "all") {
              if (!isSubjectNameMatch(log.subject, currentSelectedSubject) && log.subject.toLowerCase().trim() !== currentSelectedSubject.toLowerCase().trim()) return false;
            }
            if (acadTrackerUnitFilter && acadTrackerUnitFilter !== "all") {
              if (!log.unit.toLowerCase().includes(acadTrackerUnitFilter.toLowerCase().trim())) return false;
            }
            if (acadTrackerStartDate && log.date < acadTrackerStartDate) return false;
            if (acadTrackerEndDate && log.date > acadTrackerEndDate) return false;
            if (acadTrackerSearch.trim()) {
              const q = acadTrackerSearch.toLowerCase().trim();
              const matchTopic = (log.topic || "").toLowerCase().includes(q);
              const matchComments = (log.comments || "").toLowerCase().includes(q);
              const matchUnit = (log.unit || "").toLowerCase().includes(q);
              const matchClass = (log.class_group || "").toLowerCase().includes(q);
              if (!matchTopic && !matchComments && !matchUnit && !matchClass) return false;
            }
            return true;
          }).sort((a, b) => b.date.localeCompare(a.date));

          // Metrics
            const totalPeriodsCount = myLogs.length;
            const subjectPeriodsCount = filteredLogs.length;
            const uniqueUnitsCovered = Array.from(new Set(myLogs.map(l => l.unit).filter(Boolean))).length;
            const uniqueSubjectsCovered = Array.from(new Set(myLogs.map(l => l.subject).filter(Boolean))).length;
            const latestLogDate = myLogs.length > 0 ? myLogs.map(l => l.date).sort().reverse()[0] : "—";

            // Period Slot Options (derived from mentor schedule or standard defaults)
            const standardPeriods = [
              "Period 1 (09:00 - 10:00 AM)",
              "Period 2 (10:00 - 11:00 AM)",
              "Period 3 (11:15 - 12:15 PM)",
              "Period 4 (01:00 - 02:00 PM)",
              "Period 5 (02:00 - 03:00 PM)",
              "Period 6 (03:00 - 04:00 PM)",
              "Period 7 (04:00 - 05:00 PM)"
            ];

            // Helper: Resolve mentor's actual timetable slots for a selected date
            const getMentorSlotsForDate = (dateStr: string) => {
              if (!dateStr) return { dateSlots: [], dayOrder: null, dayType: "working", mappedDay: "", dayName: "", isConfigured: false, isHoliday: false };
              const defaultDay = new Date(dateStr + "T00:00:00").toLocaleDateString("en-US", { weekday: "long" });
              const dailyConfig = dailyConfigsMap.get(dateStr);
              const mappedDay = getMappedDayForDate(dateStr, defaultDay);
              const dayType = dailyConfig?.day_type || (mappedDay === "holiday" ? "holiday" : "working");
              const dayOrder = dailyConfig?.day_order || null;
              const dayName = defaultDay;

              const isHoliday = dayType === "holiday" || mappedDay === "holiday";
              // Day is considered ready if either CM explicitly configured it (and not a holiday),
              // or no config is set so default weekday timetable applies.
              const isConfigured = Boolean(!dailyConfig || (dailyConfig.day_type && dailyConfig.day_type !== "holiday"));

              if (isHoliday) {
                return { dateSlots: [], dayOrder, dayType: "holiday", mappedDay: "holiday", dayName, isConfigured, isHoliday: true };
              }

              // 1. Regular assigned slots for this CM day order / weekday
              const ownSlots = mySlots.filter(s => s.day === mappedDay && (!s.college_id || !currentMentor.college_id || s.college_id === currentMentor.college_id));
              const activeOwnSlots = ownSlots.filter(s => !approvedHandovers.some(h => h.slotId === s.id && h.dateStr === dateStr));

              // 2. Covered slots assigned to this mentor on this date
              const coveredHandovers = approvedHandovers.filter(h => h.coverStaffId === currentMentor.id && h.dateStr === dateStr);
              const activeCoveredSlots = coveredHandovers.map(h => slots.find(s => s.id === h.slotId)).filter(Boolean) as Slot[];

              const dateSlots = [...activeOwnSlots, ...activeCoveredSlots];
              return { dateSlots, dayOrder, dayType, mappedDay, dayName, isConfigured: true, isHoliday: false };
            };

            const openNewLogModal = () => {
              const todayStr = new Date().toISOString().split("T")[0];
              setEditingAcadEntry(null);
              setAcadFormDate(todayStr);

              const { dateSlots, dayOrder, dayType, mappedDay, isConfigured, isHoliday } = getMentorSlotsForDate(todayStr);

              if (isHoliday) {
                toast("Today is declared a Holiday by Campus Manager. Period logging is disabled.", "warning");
              }

              // Prefer slots that have already started
              const activeStartedSlots = dateSlots.filter(slot => {
                const periodStart = parseSlotStartTime(slot.time);
                return !periodStart || new Date() >= periodStart;
              });
              const defaultSlot = activeStartedSlots[0] || dateSlots[0];

              if (defaultSlot) {
                setAcadFormPeriodSlot(defaultSlot.time);
                setAcadFormClassGroup(defaultSlot.classGroup || "");
                setAcadFormSubject(defaultSlot.course || availableAcadSubjects[0] || "");
              } else {
                setAcadFormPeriodSlot("");
                setAcadFormClassGroup("");
                setAcadFormSubject("");
              }

              setAcadFormUnit("Unit 1");
              setAcadFormTopic("");
              setAcadFormComments("");
              setAcadFormStatus("Delivered");
              setShowAcadLogModal(true);
            };

            const openEditLogModal = (entry: any) => {
              // Direct editing of created logs is locked for audit integrity — request edit from CM
              setTargetAcadEditLog(entry);
              setAcadEditProposedTopic(entry.topic || "");
              setAcadEditProposedComments(entry.comments || "");
              setAcadEditReason("");
              setShowAcadEditRequestModal(true);
            };

            const handleSubmitAcadEditRequest = async (e: React.FormEvent) => {
              e.preventDefault();
              if (!targetAcadEditLog) return;
              if (!acadEditReason.trim()) {
                toast("Please provide a reason / justification for requesting this change.", "warning");
                return;
              }

              setIsSubmittingAcadEditReq(true);
              try {
                const res = await fetch("/api/requests", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    mentorId: currentMentor.id,
                    slotId: `acad_log_edit_${targetAcadEditLog.id}`,
                    dateStr: targetAcadEditLog.date,
                    dateFormatted: targetAcadEditLog.date,
                    targetStaffId: "cam_approval",
                    targetStaffName: "CM Approval (Academic Period Log Edit Request)",
                    requestType: "acad_log_edit",
                    reason: `[Academic Log Edit Request] Log ID: ${targetAcadEditLog.id} | Date: ${targetAcadEditLog.date} (${targetAcadEditLog.period_slot}) | Subject: ${targetAcadEditLog.subject} | Class: ${targetAcadEditLog.class_group} | Proposed Topic: ${acadEditProposedTopic.trim()} | Proposed Remarks: ${acadEditProposedComments.trim()} | Reason: ${acadEditReason.trim()}`,
                    course: targetAcadEditLog.subject,
                    classGroup: targetAcadEditLog.class_group
                  })
                });
                const json = await res.json();
                if (json.success) {
                  toast("Academic log correction request submitted to Campus Manager for review!", "success");
                  setShowAcadEditRequestModal(false);
                  setTargetAcadEditLog(null);
                } else {
                  toast(json.message || "Failed to submit request to CM.", "error");
                }
              } catch (err: any) {
                toast("Error: " + err.message, "error");
              } finally {
                setIsSubmittingAcadEditReq(false);
              }
            };

            const handleDateChangeInModal = (newDate: string) => {
              const todayStr = new Date().toISOString().split("T")[0];
              if (newDate !== todayStr) {
                toast("Period logging is strictly restricted to today's active schedule. Previous and future dates cannot be marked.", "warning");
                setAcadFormDate(todayStr);
                return;
              }
              setAcadFormDate(todayStr);
            };

            const handlePeriodSelectInModal = (val: string, dateSlots: Slot[]) => {
              const matchedSlot = dateSlots.find(s => s.id === val || s.time === val);
              if (matchedSlot) {
                setAcadFormPeriodSlot(matchedSlot.time);
                setAcadFormClassGroup(matchedSlot.classGroup || "");
                setAcadFormSubject(matchedSlot.course || availableAcadSubjects[0] || "");
              } else {
                setAcadFormPeriodSlot(val);
              }
            };

            const handleSaveLog = async (e: React.FormEvent) => {
              e.preventDefault();
              const todayStr = new Date().toISOString().split("T")[0];
              if (acadFormDate !== todayStr) {
                toast("Period logging is only permitted for today's active schedule. Past and future dates cannot be logged.", "warning");
                return;
              }

              const { dateSlots, dayOrder, isConfigured, isHoliday, mappedDay } = getMentorSlotsForDate(todayStr);
              if (isHoliday) {
                toast("Today is declared a Holiday by Campus Manager. Period logging is disabled.", "warning");
                return;
              }
              if (!isConfigured || !dayOrder || dayOrder === "None") {
                toast("Campus Manager has not configured the Day Order for today. Period logging requires CM Day Order setting.", "warning");
                return;
              }
              if (!acadFormPeriodSlot) {
                toast("Please select a valid scheduled period slot for today's CM " + dayOrder + " schedule.", "warning");
                return;
              }

              const periodStart = parseSlotStartTime(acadFormPeriodSlot);
              if (periodStart && new Date() < periodStart) {
                toast("This period has not started yet. You cannot log a future period in advance.", "warning");
                return;
              }

              if (!acadFormDate || !acadFormPeriodSlot || !acadFormClassGroup || !acadFormSubject || !acadFormUnit || !acadFormTopic.trim()) {
                toast("Please fill in all required fields (Period, Class Group, Subject, Unit, and Topic).", "warning");
                return;
              }

              setIsSavingAcadEntry(true);
              try {
                const res = await saveAcademicTrackerEntry({
                  id: editingAcadEntry?.id,
                  date: todayStr,
                  periodSlot: acadFormPeriodSlot,
                  classGroup: acadFormClassGroup,
                  subject: acadFormSubject,
                  unit: acadFormUnit,
                  topic: acadFormTopic.trim(),
                  comments: acadFormComments.trim(),
                  status: acadFormStatus,
                  mentorId: currentMentor.id,
                  mentorName: currentMentor.name,
                  collegeId: currentMentor.college_id
                });

                if (res.success) {
                  toast(editingAcadEntry ? "Academic period log updated!" : "Academic period logged successfully!", "success");
                  setShowAcadLogModal(false);
                  setEditingAcadEntry(null);
                } else {
                  toast(res.message || "Failed to save academic log.", "error");
                }
              } catch (err: any) {
                toast("Error saving academic log: " + err.message, "error");
              } finally {
                setIsSavingAcadEntry(false);
              }
            };

            const handleDeleteLog = async (id: string) => {
              if (!(await showConfirm({
                title: "Delete Academic Log?",
                message: "Are you sure you want to delete this period log? This action cannot be undone.",
                danger: true,
                confirmLabel: "Delete Log"
              }))) return;

              const res = await deleteAcademicTrackerEntry(id);
              if (res.success) {
                toast("Academic period log deleted.", "success");
              } else {
                toast(res.message || "Failed to delete log.", "error");
              }
            };

            const exportMentorAcademicLogs = async () => {
              try {
                const XLSX = await import("xlsx");
                const headers = ["S.No", "Date", "Period / Time Slot", "Class Group", "Subject", "Unit", "Topic Covered", "Status", "Delivery Remarks / Comments", "Logged At"];
                const rows = filteredLogs.map((l, idx) => [
                  idx + 1,
                  l.date,
                  l.period_slot,
                  l.class_group,
                  l.subject,
                  l.unit,
                  l.topic,
                  l.status || "Delivered",
                  l.comments || "—",
                  l.updated_at ? new Date(l.updated_at).toLocaleString() : "—"
                ]);

                const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
                ws["!cols"] = [
                  { wch: 6 }, { wch: 14 }, { wch: 26 }, { wch: 22 }, { wch: 24 },
                  { wch: 14 }, { wch: 35 }, { wch: 16 }, { wch: 35 }, { wch: 22 }
                ];
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, "Academic_Lesson_Log");
                XLSX.writeFile(wb, `Mentor_Academic_Tracker_${currentMentor.name.replace(/[^a-zA-Z0-9]/g, "_")}_${new Date().toISOString().slice(0, 10)}.xlsx`);
                toast("Academic log exported to Excel!", "success");
              } catch (err: any) {
                toast("Export failed: " + err.message, "error");
              }
            };

            return (
              <div className="space-y-6 font-sans">
                {/* ── Sub-Tabs Switcher ── */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-100 rounded-2xl p-4 shadow-card">
                  <div className="flex items-center gap-2 p-1.5 bg-slate-100 rounded-xl border border-slate-200/80 w-fit">
                    <button
                      type="button"
                      onClick={() => setAcadActiveSubTab("ledger")}
                      className={`px-4 py-2 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${acadActiveSubTab === "ledger"
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-500 hover:text-slate-800"
                        }`}
                    >
                      <BookOpen className="h-4 w-4 text-amber-600" />
                      <span>Lesson Conduction Ledger</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAcadActiveSubTab("weekly")}
                      className={`px-4 py-2 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${acadActiveSubTab === "weekly"
                          ? "bg-white text-amber-600 shadow-xs"
                          : "text-slate-500 hover:text-slate-800"
                        }`}
                    >
                      <Layers className="h-4 w-4 text-amber-600" />
                      <span>Weekly Academic Tasks & Marks (Quiz / Assessment / Assignment)</span>
                    </button>
                  </div>

                  <div className="text-[11px] font-bold text-slate-400">
                    {acadActiveSubTab === "ledger" ? "Authoritative Syllabus Conduction Feed" : "Weekly Evaluations & Marks Ledger"}
                  </div>
                </div>

                {/* ────────────────────────────────────────────────────────────────────────── */}
                {/* SUB-VIEW 1: LESSON CONDUCTION LEDGER                                      */}
                {/* ────────────────────────────────────────────────────────────────────────── */}
                {acadActiveSubTab === "ledger" && (
                  <div className="space-y-6 animate-fadeIn">
                    {/* Header Banner */}
                    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-amber-600 mb-1">
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Academic Curriculum &amp; Syllabus Coverage</span>
                        </div>
                        <h2 className="text-base font-black text-slate-900">Academic Period &amp; Lesson Conduction Tracker</h2>
                        <p className="text-xs text-slate-500 font-medium mt-0.5">
                          Record date-wise teaching logs, syllabus unit progression, topics covered, and lecture delivery notes for your theory and practical subjects.
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5 flex-wrap shrink-0">
                        <button
                          type="button"
                          onClick={exportMentorAcademicLogs}
                          disabled={filteredLogs.length === 0}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-extrabold transition-all cursor-pointer shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Export (.xlsx)</span>
                        </button>

                        <button
                          type="button"
                          onClick={openNewLogModal}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-zinc-900 text-white text-xs font-extrabold transition-all cursor-pointer shadow-xs"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Log Teaching Period</span>
                        </button>
                      </div>
                    </div>

                    {/* 4 Summary KPI Boxes */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card space-y-1">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Total Periods Logged</span>
                        <div className="text-xl font-black text-slate-900">{totalPeriodsCount}</div>
                        <span className="text-[9px] text-slate-400 font-semibold block">{subjectPeriodsCount} in active view</span>
                      </div>

                      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card space-y-1">
                        <span className="text-[10px] text-amber-600 font-bold uppercase tracking-wider block">Units in Progress</span>
                        <div className="text-xl font-black text-zinc-900">{uniqueUnitsCovered} Units</div>
                        <span className="text-[9px] text-amber-500/80 font-semibold block">Syllabus progression</span>
                      </div>

                      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card space-y-1">
                        <span className="text-[10px] text-emerald-600 font-bold uppercase tracking-wider block">Academic Courses</span>
                        <div className="text-xl font-black text-emerald-900">{availableAcadSubjects.length} Subjects</div>
                        <span className="text-[9px] text-emerald-600/80 font-semibold block">{uniqueSubjectsCovered} with logged classes</span>
                      </div>

                      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card space-y-1">
                        <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">Latest Conduction Date</span>
                        <div className="text-sm font-black text-slate-900 truncate mt-1">{latestLogDate}</div>
                        <span className="text-[9px] text-slate-400 font-semibold block">Authoritative date log</span>
                      </div>
                    </div>

                    {/* Subject Selector Bar */}
                    <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-card space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="text-[10px] text-slate-400 font-black uppercase tracking-wider">Select Academic Subject to Filter</span>
                        <span className="text-xs font-bold text-slate-500 inline-flex items-center gap-1.5">
                          <span>{currentMentor.name} • {currentMentor.mentor_group || "Faculty"}</span>
                          {currentMentor.mentor_group && (
                            <CourseInfoButton course={currentMentor.mentor_group} collegeId={currentMentor.college_id} size="xs" />
                          )}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setAcadTrackerSubject("")}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${!acadTrackerSubject
                              ? "bg-slate-900 border-slate-900 text-white shadow-xs"
                              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                            }`}
                        >
                          All My Subjects ({availableAcadSubjects.length})
                        </button>
                        {availableAcadSubjects.map(subName => {
                          const isSelected = acadTrackerSubject.toLowerCase().trim() === subName.toLowerCase().trim();
                          const count = myLogs.filter(l => l.subject.toLowerCase().trim() === subName.toLowerCase().trim()).length;
                          return (
                            <button
                              key={subName}
                              type="button"
                              onClick={() => setAcadTrackerSubject(subName)}
                              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 border ${isSelected
                                  ? "bg-zinc-900 border-amber-500 text-amber-400 shadow-xs font-bold"
                                  : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                                }`}
                            >
                              <BookOpen className={`w-3.5 h-3.5 ${isSelected ? "text-white" : "text-slate-400"}`} />
                              <span>{subName}</span>
                              {count > 0 && (
                                <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${isSelected ? "bg-white/20 text-white" : "bg-slate-200 text-slate-700"
                                  }`}>
                                  {count}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Filter Controls Bar */}
                    <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-card flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 flex-wrap flex-1 min-w-[280px]">
                        {/* Search Input */}
                        <div className="relative flex-1 min-w-[200px]">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Search topics, unit or notes..."
                            value={acadTrackerSearch}
                            onChange={e => setAcadTrackerSearch(e.target.value)}
                            className="w-full pl-8 pr-8 py-1.5 border border-slate-200 rounded-2xl text-xs font-medium focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 outline-none"
                          />
                          {acadTrackerSearch && (
                            <button
                              type="button"
                              onClick={() => setAcadTrackerSearch("")}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full hover:bg-slate-100 cursor-pointer"
                              title="Clear search"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Unit Filter */}
                        <select aria-label="Unit filter"
                          value={acadTrackerUnitFilter}
                          onChange={e => setAcadTrackerUnitFilter(e.target.value)}
                          className="px-3 py-1.5 bg-sunken border border-slate-200 inset-shadow-well focus:bg-white dark:focus:bg-[var(--surface-1)] rounded-2xl text-xs font-bold text-slate-700 outline-none cursor-pointer"
                        >
                          <option value="all">All Units</option>
                          <option value="Unit 1">Unit 1</option>
                          <option value="Unit 2">Unit 2</option>
                          <option value="Unit 3">Unit 3</option>
                          <option value="Unit 4">Unit 4</option>
                          <option value="Unit 5">Unit 5</option>
                          <option value="Revision">Revision / Test</option>
                        </select>

                        {/* Date Filters */}
                        <div className="flex items-center gap-1.5 text-xs text-slate-600 font-bold">
                          <span>From:</span>
                          <input
                            type="date"
                            value={acadTrackerStartDate}
                            onChange={e => setAcadTrackerStartDate(e.target.value)}
                            className="px-2.5 py-1.5 border border-slate-200/90 rounded-2xl text-xs font-bold bg-white text-slate-800 outline-none shadow-2xs hover:border-slate-300 cursor-pointer"
                            aria-label="From Date"
                          />
                          <span>To:</span>
                          <input
                            type="date"
                            value={acadTrackerEndDate}
                            onChange={e => setAcadTrackerEndDate(e.target.value)}
                            className="px-2.5 py-1.5 border border-slate-200/90 rounded-2xl text-xs font-bold bg-white text-slate-800 outline-none shadow-2xs hover:border-slate-300 cursor-pointer"
                            aria-label="To Date"
                          />
                        </div>
                      </div>

                      {(acadTrackerSearch || acadTrackerUnitFilter !== "all" || acadTrackerStartDate || acadTrackerEndDate) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAcadTrackerSearch("");
                            setAcadTrackerUnitFilter("all");
                            setAcadTrackerStartDate("");
                            setAcadTrackerEndDate("");
                          }}
                          className="px-2.5 py-1 text-xs text-rose-600 font-bold hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        >
                          Clear Filters
                        </button>
                      )}
                    </div>

                    {/* Date-wise Period Conduction Feed */}
                    <div className="space-y-4">
                      {filteredLogs.length === 0 ? (
                        <div className="bg-white border border-slate-100 rounded-2xl p-12 text-center space-y-3 shadow-card">
                          <div className="h-12 w-12 rounded-2xl bg-zinc-100 border border-zinc-200 flex items-center justify-center text-amber-500 mx-auto">
                            <BookOpen className="w-6 h-6" />
                          </div>
                          <h3 className="text-sm font-bold text-slate-800">No academic periods logged yet</h3>
                          <p className="text-xs text-slate-400 max-w-md mx-auto">
                            {acadTrackerSearch || acadTrackerUnitFilter !== "all"
                              ? "No period records match your filter criteria."
                              : "Click 'Log Teaching Period' to record the date, period, unit, topic, and delivery notes for your classes."}
                          </p>
                          <button
                            type="button"
                            onClick={openNewLogModal}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white border border-white/10 text-xs font-bold transition-all shadow-xs cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Log Your First Period</span>
                          </button>
                        </div>
                      ) : (
                        filteredLogs.map(log => {
                          const dateObj = new Date(log.date + "T00:00:00");
                          const dayName = dateObj.toLocaleDateString("en-US", { weekday: "long" });
                          const formattedDate = dateObj.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
                          const isNotDelivered = (log.status || "").toLowerCase().includes("not") || (log.status || "").toLowerCase().includes("missed");

                          return (
                            <div
                              key={log.id}
                              className={`bg-white border rounded-xl p-5 shadow-2xs hover:shadow-card transition-all space-y-3 ${isNotDelivered ? "border-rose-200/80 bg-rose-50/10" : "border-slate-200"
                                }`}
                            >
                              {/* Card Header */}
                              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-50 text-amber-800 border border-amber-200">
                                      {log.unit || "Unit 1"}
                                    </span>
                                    <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase border ${isNotDelivered
                                        ? "bg-rose-100 text-rose-800 border-rose-200"
                                        : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                      }`}>
                                      {isNotDelivered ? "Not Delivered" : "Delivered"}
                                    </span>
                                  </div>
                                  <h3 className="text-sm font-black text-slate-900 tracking-tight flex items-center gap-2 mt-1">
                                    <span>{log.subject}</span>
                                    <span className="text-slate-300">•</span>
                                    <span className="text-xs font-bold text-slate-500">{log.class_group}</span>
                                  </h3>
                                </div>

                                <div className="flex items-center gap-2">
                                  <div className="text-right pr-2">
                                    <div className="text-xs font-black text-slate-800">{formattedDate}</div>
                                    <div className="text-[10px] text-slate-400 font-semibold">{dayName}</div>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => openEditLogModal(log)}
                                    className="px-2 py-1 rounded-lg text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition-colors cursor-pointer flex items-center gap-1 text-[10.5px] font-bold"
                                    title="Request Period Log Correction from Campus Manager"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                    <span>Request Edit</span>
                                  </button>
                                </div>
                              </div>

                              {/* Topic Covered Body */}
                              <div className="space-y-1.5">
                                <span className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wider block">Topic Covered</span>
                                <p className="text-xs font-bold text-slate-800 leading-relaxed bg-slate-50/80 border border-slate-100 p-3 rounded-xl">
                                  {log.topic}
                                </p>
                              </div>

                              {/* Delivery Comments / Remarks */}
                              {log.comments && (
                                <div className="space-y-1">
                                  <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider block">Delivery Remarks &amp; Practice Assigned</span>
                                  <p className="text-xs font-medium text-slate-600 italic bg-amber-50/30 border border-amber-100 p-2.5 rounded-lg">
                                    &ldquo;{log.comments}&rdquo;
                                  </p>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* ────────────────────────────────────────────────────────────────────────── */}
                {/* SUB-VIEW 2: WEEKLY ACADEMIC TASKS & 3-COMPONENT MARKS EVALUATION           */}
                {/* ────────────────────────────────────────────────────────────────────────── */}
                {acadActiveSubTab === "weekly" && (() => {
                  const campusCoursesList = coursesList.filter(
                    c => !c.college_id || c.college_id === currentMentor?.college_id
                  );
                  const mentorClassDepts = Array.from(
                    new Set(
                      mentorClasses
                        .map(c => matchCanonicalCourse(getDeptFromClassGroup(c) || c, campusCoursesList)?.name || getDeptFromClassGroup(c) || c)
                        .filter(Boolean)
                    )
                  );
                  const campusDepts = Array.from(new Set(
                    campusCoursesList
                      .map(c => c.name.trim())
                      .filter(Boolean)
                  )).sort();

                  const deptOptions = mentorClassDepts.length > 0
                    ? mentorClassDepts
                    : (campusDepts.length > 0 ? campusDepts : (currentMentor?.mentor_group ? [currentMentor.mentor_group] : ["General Department"]));

                  const activeWeeklyDept = (acadWeeklyDept && deptOptions.includes(acadWeeklyDept))
                    ? acadWeeklyDept
                    : deptOptions[0] || currentMentor?.mentor_group || "";

                  const weeklyCourse = campusCoursesList.find(c => c.name.trim().toLowerCase() === activeWeeklyDept.trim().toLowerCase()) ||
                    matchCanonicalCourse(activeWeeklyDept, campusCoursesList);
                  const standardSemesters = weeklyCourse ? getSemestersForCourse(weeklyCourse.years) : ALL_SEMESTERS;
                  const semesterOptions = Array.from(new Set([
                    ...standardSemesters,
                    ...subjectsList
                      .filter(s => {
                        if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
                        const d = (s.department || "").toLowerCase().trim();
                        const mg = (s.mentor_group || "").toLowerCase().trim();
                        const act = activeWeeklyDept.toLowerCase().trim();
                        return d === act || mg === act || (d.length > 2 && act.includes(d)) || (act.length > 2 && d.includes(act));
                      })
                      .map(s => formatSemesterLabel(s.semester))
                      .filter(Boolean)
                  ])).sort((a, b) => {
                    const na = parseInt((a || "").replace(/\D/g, "") || "0");
                    const nb = parseInt((b || "").replace(/\D/g, "") || "0");
                    return na - nb;
                  });

                  const finalSemOptions = semesterOptions.length > 0 ? semesterOptions : standardSemesters;
                  const preferredWeeklySem = finalSemOptions.find(semOpt => {
                    const semNumOpt = parseInt(semOpt.replace(/\D/g, "") || "0", 10);
                    return students.some(s => {
                      if (String(s.status || "Active").toLowerCase() === "graduated") return false;
                      if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
                      const sDept = (s.department || "").trim().toLowerCase();
                      const cLower = activeWeeklyDept.trim().toLowerCase();
                      const inDept = sDept === cLower || (weeklyCourse && matchCanonicalCourse(s.department || "", [weeklyCourse]) !== null);
                      if (!inDept) return false;
                      const stSemNum = parseInt(String(s.semester || "").replace(/\D/g, "") || "0", 10) || parseCohort(s.classGroup || "").semester;
                      return semNumOpt > 0 && stSemNum === semNumOpt;
                    });
                  });
                  const storedWeeklySem = acadWeeklySem ? finalSemOptions.find(s => isSameSemester(acadWeeklySem, s)) : undefined;
                  const activeWeeklySem = storedWeeklySem || preferredWeeklySem || finalSemOptions.find(s => toSemesterNumber(s) === (getCurrentSemesterForCourse(weeklyCourse) ?? getCurrentTermSemesterForYear(1))) || finalSemOptions[0] || `Semester ${getCurrentTermSemesterForYear(1)}`;

                  // Filter academic subjects (theory/practical)
                  const subjectObjs = subjectsList.filter(s => {
                    if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
                    const d = (s.department || "").toLowerCase().trim();
                    const mg = (s.mentor_group || "").toLowerCase().trim();
                    const act = activeWeeklyDept.toLowerCase().trim();
                    const matchDept = d === act || mg === act || (d.length > 2 && act.includes(d)) || (act.length > 2 && d.includes(act));
                    const semNum = (s.semester || "").replace(/\D/g, "");
                    const actSemNum = activeWeeklySem.replace(/\D/g, "");
                    const matchSem = s.semester?.toLowerCase().trim() === activeWeeklySem.toLowerCase().trim() || (semNum && actSemNum && semNum === actSemNum);
                    return matchDept && matchSem && !isSkillSubject(s);
                  });

                  // Mentor's own subjects (from mentor profile + scheduled timetable slots)
                  const explicitMentorSubjects = Array.from(new Set([
                    ...mentorSubjects,
                    ...(Array.isArray(currentMentor?.subjects) ? currentMentor.subjects : (currentMentor?.subjects ? currentMentor.subjects.split(/,|\n/).map((s: string) => s.trim()) : [])),
                    ...mySlots.map(s => s.course?.trim())
                  ])).filter(Boolean);

                  const mentorSubjectNames = new Set(explicitMentorSubjects.map(s => s.toLowerCase().trim()));

                  // Filter academic subjects (theory/practical) matching the dept/sem AND assigned to this mentor
                  const mentorFilteredSubjectObjs = subjectObjs.filter(s => mentorSubjectNames.has(s.name.toLowerCase().trim()));
                  const mentorAcadSubjects = explicitMentorSubjects.filter(s => !isSkillSubject(s));

                  // STRICT: ONLY show subjects matching activeWeeklyDept and activeWeeklySem
                  const subjectOptions = Array.from(new Set(
                    mentorFilteredSubjectObjs.length > 0
                      ? mentorFilteredSubjectObjs.map(s => s.name?.trim()).filter(Boolean)
                      : subjectObjs.length > 0
                        ? subjectObjs.map(s => s.name?.trim()).filter(Boolean)
                        : []
                  ));

                  const acadCampusStudents = students.filter(
                    s =>
                      String(s.status || "Active").toLowerCase() !== "graduated" &&
                      (!currentMentor?.college_id || !s.college_id || s.college_id === currentMentor.college_id)
                  );
                  const acadSectionOptions = getAvailableSectionsForCourse(
                    weeklyCourse || { name: activeWeeklyDept },
                    acadCampusStudents,
                    activeWeeklySem
                  );
                  const activeWeeklySec = acadSectionOptions.includes(acadWeeklySection) ? acadWeeklySection : "";

                  const activeWeeklySubj = acadWeeklySubject && subjectOptions.includes(acadWeeklySubject)
                    ? acadWeeklySubject
                    : subjectOptions[0] || "";
                  const activeWeeklyClassGroup = `${activeWeeklyDept} - ${activeWeeklySem}${activeWeeklySec ? ` - ${activeWeeklySec}` : ""}`;

                  // Current task
                  const currentWeeklyTask = (weeklyAcademicTasks || []).find(
                    t => (isSubjectNameMatch(t.subject, activeWeeklySubj) || t.subject.toLowerCase().trim() === activeWeeklySubj.toLowerCase().trim()) &&
                      t.week_number === acadWeeklyWeek &&
                      (isCohortMatching(t.class_group, activeWeeklyClassGroup, coursesList, subjectsList) ||
                        (!activeWeeklySec && t.class_group.toLowerCase().includes(activeWeeklyDept.toLowerCase().trim())))
                  );

                  // Students belonging to this cohort (with strict section & year/sem isolation)
                  const targetAcadSemNum = parseInt(activeWeeklySem.replace(/\D/g, "") || "0", 10);
                  const targetAcadYearNum = targetAcadSemNum > 0 ? Math.ceil(targetAcadSemNum / 2) : 0;
                  const cohortStudents = acadCampusStudents.filter(s => {
                    if (activeWeeklySec && resolveRecordSection(s) !== activeWeeklySec) return false;
                    if (isCohortMatching(s.classGroup, activeWeeklyClassGroup, coursesList, subjectsList)) return true;
                    const sDept = (s.department || "").trim();
                    const sMatchedCourse = matchCanonicalCourse(sDept || s.classGroup || "", campusCoursesList);
                    const deptMatch =
                      (weeklyCourse && sMatchedCourse && weeklyCourse.id === sMatchedCourse.id) ||
                      sDept.toLowerCase() === activeWeeklyDept.toLowerCase().trim();
                    if (!deptMatch) return false;
                    const sYr = resolveStudentYearNumber(s);
                    const sSemNum = parseInt(String(s.semester || "").replace(/\D/g, "") || "0", 10);
                    if (sSemNum > 0 && targetAcadSemNum > 0) return sSemNum === targetAcadSemNum;
                    if (sYr !== null && targetAcadYearNum > 0) return sYr === targetAcadYearNum;
                    return !s.semester;
                  });

                  // Filter students by search
                  const qSearch = (deferredAcadWeeklySearch || "").toLowerCase().trim();
                  const filteredWeeklyStudents = cohortStudents.filter(student => {
                    const matchesSearch = !qSearch || student.name.toLowerCase().includes(qSearch) ||
                      student.id.toLowerCase().includes(qSearch) ||
                      student.email.toLowerCase().includes(qSearch) ||
                      (student.register_number || "").toLowerCase().includes(qSearch);

                    const entry = (studentAcademicTracker || []).find(
                      e => ((e.student_id && (e.student_id === student.id || e.student_id === student.register_number)) || (student.email && e.student_email && e.student_email.toLowerCase().trim() === student.email.toLowerCase().trim())) &&
                        (isSubjectNameMatch(e.subject, activeWeeklySubj) || e.subject.toLowerCase().trim() === activeWeeklySubj.toLowerCase().trim()) &&
                        e.week_number === acadWeeklyWeek
                    );

                    const hasMarks = entry && (entry.quiz_marks !== null || entry.assessment_marks !== null || entry.assignment_marks !== null || entry.total_marks !== null);

                    if (acadWeeklyStatusFilter === "submitted") return matchesSearch && hasMarks;
                    if (acadWeeklyStatusFilter === "not_submitted") return matchesSearch && !hasMarks;
                    return matchesSearch;
                  });

                  // Pagination
                  const totalItems = filteredWeeklyStudents.length;
                  const totalPages = acadWeeklyPageSize === -1 ? 1 : Math.ceil(totalItems / acadWeeklyPageSize);
                  const validPage = Math.min(Math.max(1, acadWeeklyPage), totalPages || 1);
                  const paginatedWeeklyStudents = acadWeeklyPageSize === -1
                    ? filteredWeeklyStudents
                    : filteredWeeklyStudents.slice((validPage - 1) * acadWeeklyPageSize, validPage * acadWeeklyPageSize);

                  // Helper: Download Smart Attendance-Aware Excel Template
                  const handleDownloadAcademicTemplate = async () => {
                    try {
                      const XLSX = await import("xlsx");
                      const headers = [
                        "S.No",
                        "Student Email (Primary Key)",
                        "Student ID",
                        "Student Name",
                        "Register Number",
                        "Class Group",
                        "Subject",
                        "Week Number",
                        "Attendance Status (Present/Absent)",
                        "Quiz Marks (0-10)",
                        "Assessment Marks (0-10)",
                        "Assignment Marks (0-10)",
                        "Feedback / Remarks"
                      ];

                      const targetTaskDate = currentWeeklyTask?.task_date || currentWeeklyTask?.created_at?.slice(0, 10);
                      const rows = cohortStudents.map((s, idx) => {
                        // Retrieve direct attendance marking from mentor's session on the task date
                        const attLogs = studentAttendance.filter(a => {
                          if (a.studentId !== s.id) return false;
                          if (!activeWeeklySubj) return true;
                          const slot = slots.find(sl => sl.id === a.slotId);
                          const subj = a.coveredSubject || slot?.course || "";
                          return isSubjectNameMatch(subj, activeWeeklySubj);
                        });
                        const existingEntry = (studentAcademicTracker || []).find(
                          e => ((e.student_id && (e.student_id === s.id || e.student_id === s.register_number)) || (s.email && e.student_email && e.student_email.toLowerCase().trim() === s.email.toLowerCase().trim())) &&
                            (isSubjectNameMatch(e.subject, activeWeeklySubj) || e.subject.toLowerCase().trim() === activeWeeklySubj.toLowerCase().trim()) &&
                            e.week_number === acadWeeklyWeek
                        );

                        const exactDateLog = targetTaskDate ? attLogs.find(a => a.dateStr === targetTaskDate) : null;
                        const sortedLogs = [...attLogs].sort((a, b) => (b.dateStr || "").localeCompare(a.dateStr || ""));
                        const effectiveLog = exactDateLog || sortedLogs[0];
                        let attStatus = "Present";
                        if (effectiveLog) {
                          const st = (effectiveLog.status || "").toLowerCase();
                          attStatus = st === "absent" ? "Absent" : st === "od" ? "OD" : "Present";
                        } else if (existingEntry?.attendance_status) {
                          attStatus = existingEntry.attendance_status;
                        }

                        return [
                          idx + 1,
                          s.email,
                          s.id,
                          s.name,
                          s.register_number || "—",
                          activeWeeklyClassGroup,
                          activeWeeklySubj,
                          acadWeeklyWeek,
                          existingEntry?.attendance_status || attStatus,
                          existingEntry?.quiz_marks ?? "",
                          existingEntry?.assessment_marks ?? "",
                          existingEntry?.assignment_marks ?? "",
                          existingEntry?.feedback || ""
                        ];
                      });

                      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
                      ws["!cols"] = [
                        { wch: 5 }, { wch: 28 }, { wch: 14 }, { wch: 22 }, { wch: 16 },
                        { wch: 20 }, { wch: 24 }, { wch: 12 }, { wch: 32 },
                        { wch: 18 }, { wch: 22 }, { wch: 22 }, { wch: 30 }
                      ];

                      const wb = XLSX.utils.book_new();
                      XLSX.utils.book_append_sheet(wb, ws, "Academic_Marks_Template");
                      const filename = `Academic_Marks_Template_${activeWeeklyClassGroup.replace(/[^a-zA-Z0-9]/g, "_")}_${activeWeeklySubj.replace(/[^a-zA-Z0-9]/g, "_")}_W${acadWeeklyWeek}.xlsx`;
                      XLSX.writeFile(wb, filename);
                      toast("Excel template downloaded with attendance pre-filled!", "success");
                    } catch (err: any) {
                      toast("Failed to generate Excel template: " + err.message, "error");
                    }
                  };

                  // Helper: Bulk Excel Upload
                  const handleUploadAcademicExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
                    const files = e.target.files;
                    if (!files || files.length === 0) return;
                    const file = files[0];
                    setIsUploadingAcadExcel(true);

                    try {
                      const XLSX = await import("xlsx");
                      const data = await file.arrayBuffer();
                      const wb = XLSX.read(data);
                      const ws = wb.Sheets[wb.SheetNames[0]];
                      const jsonData: any[] = XLSX.utils.sheet_to_json(ws, { defval: "" });

                      if (!jsonData || jsonData.length === 0) {
                        toast("The uploaded Excel file contains no data rows.", "warning");
                        return;
                      }

                      const parsedRecords = jsonData.map(row => {
                        const studentEmail = String(
                          row["Student Email (Primary Key)"] ||
                          row["Student Email"] ||
                          row["Email"] ||
                          row["Mail ID"] ||
                          row["Email ID"] ||
                          row["student_email"] ||
                          ""
                        ).trim().toLowerCase();

                        const studentId = String(row["Student ID"] || row["student_id"] || row["ID"] || "").trim();
                        const quizMarks = row["Quiz Marks (0-10)"] ?? row["Quiz Marks"] ?? row["Quiz"] ?? "";
                        const assessmentMarks = row["Assessment Marks (0-10)"] ?? row["Assessment Marks"] ?? row["Assessment"] ?? "";
                        const assignmentMarks = row["Assignment Marks (0-10)"] ?? row["Assignment Marks"] ?? row["Assignment"] ?? "";
                        const attendanceStatus = String(row["Attendance Status (Present/Absent)"] || row["Attendance Status"] || row["Attendance"] || "Present").trim();
                        const feedback = String(row["Feedback / Remarks"] || row["Feedback"] || row["Remarks"] || "").trim();

                        const targetTaskDate = currentWeeklyTask?.task_date || currentWeeklyTask?.created_at?.slice(0, 10);
                        const st = cohortStudents.find(s => s.email.toLowerCase().trim() === studentEmail || s.id === studentId);
                        let realAttendance = attendanceStatus || "Present";
                        if (st) {
                          const attLogs = studentAttendance.filter(a => {
                            if (a.studentId !== st.id) return false;
                            if (!activeWeeklySubj) return true;
                            const slot = slots.find(sl => sl.id === a.slotId);
                            const subj = a.coveredSubject || slot?.course || "";
                            return isSubjectNameMatch(subj, activeWeeklySubj);
                          });
                          const exactDateLog = targetTaskDate ? attLogs.find(a => a.dateStr === targetTaskDate) : null;
                          const sortedLogs = [...attLogs].sort((a, b) => (b.dateStr || "").localeCompare(a.dateStr || ""));
                          const effectiveLog = exactDateLog || sortedLogs[0];
                          if (effectiveLog) {
                            const st = (effectiveLog.status || "").toLowerCase();
                            realAttendance = st === "absent" ? "Absent" : st === "od" ? "OD" : "Present";
                          }
                        }

                        return {
                          studentEmail,
                          studentId,
                          classGroup: activeWeeklyClassGroup,
                          subject: activeWeeklySubj,
                          weekNumber: acadWeeklyWeek,
                          quizMarks,
                          assessmentMarks,
                          assignmentMarks,
                          attendanceStatus: realAttendance,
                          feedback,
                          gradedBy: currentMentor.id
                        };
                      }).filter(r => Boolean(r.studentEmail));

                      if (parsedRecords.length === 0) {
                        toast("Could not match any rows with valid 'Student Email'. Please check column headers.", "error");
                        return;
                      }

                      const res = await bulkUploadAcademicMarks({
                        records: parsedRecords,
                        classGroup: activeWeeklyClassGroup,
                        subject: activeWeeklySubj,
                        weekNumber: acadWeeklyWeek,
                        gradedBy: currentMentor.id
                      });

                      if (res.success) {
                        toast(res.message || `Successfully mapped and updated marks for ${res.updatedCount} students!`, "success");
                      } else {
                        toast(res.message || "Failed to bulk upload academic marks.", "error");
                      }
                    } catch (err: any) {
                      toast("Error parsing Excel: " + err.message, "error");
                    } finally {
                      setIsUploadingAcadExcel(false);
                      e.target.value = "";
                    }
                  };

                  // Helper: Export Full Academic 15-Week Marks Ledger
                  const exportFullAcademicLedger = async () => {
                    try {
                      const XLSX = await import("xlsx");
                      const dataRows = cohortStudents.map((student, idx) => {
                        const rowObj: Record<string, any> = {
                          "S.No": idx + 1,
                          "Student Email": student.email,
                          "Student ID": student.id,
                          "Student Name": student.name,
                          "Register No": student.register_number || "—",
                          "Department": activeWeeklyDept,
                          "Semester": activeWeeklySem,
                          "Subject": activeWeeklySubj,
                          "Class Group": student.classGroup || activeWeeklyClassGroup
                        };

                        let totalScoreSum = 0;
                        let evaluatedWeeksCount = 0;

                        for (let wk = 1; wk <= 15; wk++) {
                          const entry = (studentAcademicTracker || []).find(
                            e => ((e.student_id && (e.student_id === student.id || e.student_id === student.register_number)) || (student.email && e.student_email && e.student_email.toLowerCase().trim() === student.email.toLowerCase().trim())) &&
                              (isSubjectNameMatch(e.subject, activeWeeklySubj) || e.subject.toLowerCase().trim() === activeWeeklySubj.toLowerCase().trim()) &&
                              e.week_number === wk
                          );

                          const qm = entry?.quiz_marks !== undefined && entry?.quiz_marks !== null ? entry.quiz_marks : "—";
                          const asm = entry?.assessment_marks !== undefined && entry?.assessment_marks !== null ? entry.assessment_marks : "—";
                          const agm = entry?.assignment_marks !== undefined && entry?.assignment_marks !== null ? entry.assignment_marks : "—";
                          const tot = entry?.total_marks !== undefined && entry?.total_marks !== null ? entry.total_marks : (typeof qm === "number" || typeof asm === "number" || typeof agm === "number" ? ((Number(qm) || 0) + (Number(asm) || 0) + (Number(agm) || 0)) : "—");

                          rowObj[`W${wk} Attendance`] = entry?.attendance_status || "Present";
                          rowObj[`W${wk} Quiz (10)`] = qm;
                          rowObj[`W${wk} Assess (10)`] = asm;
                          rowObj[`W${wk} Assign (10)`] = agm;
                          rowObj[`W${wk} Total (30)`] = tot;

                          if (typeof tot === "number") {
                            totalScoreSum += tot;
                            evaluatedWeeksCount++;
                          }
                        }

                        rowObj["Cumulative Academic Score"] = evaluatedWeeksCount > 0 ? `${totalScoreSum} / ${evaluatedWeeksCount * 30}` : "—";
                        rowObj["Cumulative %"] = evaluatedWeeksCount > 0 ? `${Math.round((totalScoreSum / (evaluatedWeeksCount * 30)) * 100)}%` : "—";

                        return rowObj;
                      });

                      const ws = XLSX.utils.json_to_sheet(dataRows);
                      const wb = XLSX.utils.book_new();
                      XLSX.utils.book_append_sheet(wb, ws, "Academic_Marks_Ledger");
                      const filename = `Academic_Marks_Ledger_${activeWeeklyClassGroup.replace(/[^a-zA-Z0-9]/g, "_")}_${activeWeeklySubj.replace(/[^a-zA-Z0-9]/g, "_")}.xlsx`;
                      XLSX.writeFile(wb, filename);
                      toast("Academic weekly marks ledger exported successfully!", "success");
                    } catch (err: any) {
                      toast("Export failed: " + err.message, "error");
                    }
                  };

                  return (
                    <div className="space-y-6 font-sans animate-fadeIn">
                      {/* Interactive 4-Dropdown Filter Bar */}
                      <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className={`grid grid-cols-1 sm:grid-cols-2 ${acadSectionOptions.length > 0 ? "lg:grid-cols-5" : "lg:grid-cols-4"} gap-3 flex-1`}>
                            {/* 1. Department */}
                            <div className="space-y-1">
                              <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Department</label>
                              <select
                                value={activeWeeklyDept}
                                onChange={(e) => {
                                  setAcadWeeklyDept(e.target.value);
                                  setAcadWeeklySem("");
                                  setAcadWeeklySection("");
                                  setAcadWeeklySubject("");
                                }}
                                className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
                                aria-label="Department"
                              >
                                {deptOptions.map(d => <option key={d} value={d}>{d}</option>)}
                              </select>
                            </div>

                            {/* 2. Semester */}
                            <div className="space-y-1">
                              <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Semester</label>
                              <select
                                value={activeWeeklySem}
                                onChange={(e) => {
                                  setAcadWeeklySem(e.target.value);
                                  setAcadWeeklySection("");
                                  setAcadWeeklySubject("");
                                }}
                                className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
                                aria-label="Semester"
                              >
                                {finalSemOptions.map(s => <option key={s} value={s}>{s}</option>)}
                              </select>
                            </div>

                            {/* 2b. Section (when course+semester has sections) */}
                            {acadSectionOptions.length > 0 && (
                              <div className="space-y-1">
                                <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Section</label>
                                <select
                                  value={activeWeeklySec}
                                  onChange={(e) => setAcadWeeklySection(e.target.value)}
                                  className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
                                  aria-label="Section"
                                >
                                  <option value="">All Sections</option>
                                  {acadSectionOptions.map(sec => <option key={sec} value={sec}>Section {sec}</option>)}
                                </select>
                              </div>
                            )}

                            {/* 3. Subject */}
                            <div className="space-y-1">
                              <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Academic Course</label>
                              <select
                                value={activeWeeklySubj}
                                onChange={(e) => setAcadWeeklySubject(e.target.value)}
                                className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
                                aria-label="Academic Course"
                              >
                                {subjectOptions.length === 0 ? (
                                  <option value="">No academic subjects found</option>
                                ) : (
                                  subjectOptions.map(s => <option key={s} value={s}>{s}</option>)
                                )}
                              </select>
                            </div>

                            {/* 4. Week */}
                            <div className="space-y-1">
                              <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Target Week</label>
                              <select
                                value={acadWeeklyWeek}
                                onChange={(e) => {
                                  setAcadWeeklyWeek(parseInt(e.target.value, 10));
                                }}
                                className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer font-bold text-amber-700"
                                aria-label="Target Week"
                              >
                                {Array.from({ length: 15 }, (_, i) => i + 1).map(wk => (
                                  <option key={wk} value={wk}>Week {wk}</option>
                                ))}
                              </select>
                            </div>
                          </div>

                          {/* Excel Export Action Button */}
                          <div className="flex items-center gap-2 shrink-0 pt-2 lg:pt-0">
                            <button
                              type="button"
                              onClick={exportFullAcademicLedger}
                              disabled={cohortStudents.length === 0}
                              className="px-4 py-2.5 rounded-xl text-xs font-bold border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed bg-white shadow-xs"
                            >
                              <Download className="h-4 w-4 text-slate-500" />
                              <span>Export Full Ledger (.xlsx)</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Task Assignment Box */}
                      <div className="bg-gradient-to-r from-amber-500/5 via-teal-500/5 to-transparent border border-amber-200 rounded-xl p-5 shadow-xs space-y-3 font-sans">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/50 pb-3">
                          <div className="flex items-center gap-2.5">
                            <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-600">
                              <Layers className="h-4 w-4" />
                            </div>
                            <div>
                              <h3 className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-2">
                                Week {acadWeeklyWeek} Academic Task &amp; Evaluation Setup
                                <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded-md text-[9px] font-extrabold tracking-wide border border-amber-200">
                                  3-COMPONENT EVALUATION (QUIZ + ASSESSMENT + ASSIGNMENT)
                                </span>
                              </h3>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {currentWeeklyTask ? (
                              <>
                                <button
                                  onClick={() => {
                                    setAcadTaskName(currentWeeklyTask.task_name || "");
                                    setAcadTaskDate(currentWeeklyTask.task_date || currentWeeklyTask.created_at?.slice(0, 10) || getLocalDateStr());
                                    setAcadTaskPdf(currentWeeklyTask.task_pdf_url || "");
                                    setAcadIncludeQuiz(Boolean(currentWeeklyTask.quiz_topic));
                                    setAcadQuizUrl(currentWeeklyTask.quiz_topic && currentWeeklyTask.quiz_topic !== "Enabled" ? currentWeeklyTask.quiz_topic : "");
                                    setAcadIncludeAssessment(Boolean(currentWeeklyTask.assessment_topic));
                                    setAcadAssessmentUrl(currentWeeklyTask.assessment_topic && currentWeeklyTask.assessment_topic !== "Enabled" ? currentWeeklyTask.assessment_topic : "");
                                    setAcadIncludeAssignment(Boolean(currentWeeklyTask.assignment_topic));
                                    setAcadAssignmentUrl(currentWeeklyTask.assignment_topic && currentWeeklyTask.assignment_topic !== "Enabled" ? currentWeeklyTask.assignment_topic : "");
                                    setIsEditingAcadTask(true);
                                  }}
                                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold border border-slate-200 hover:bg-slate-50 text-slate-700 bg-white shadow-xs flex items-center gap-1.5 cursor-pointer transition-all shrink-0"
                                >
                                  <Edit2 className="h-3.5 w-3.5 text-amber-600" />
                                  <span>Edit Guidelines</span>
                                </button>

                                <button
                                  disabled={deletingAcadWeeklyTask}
                                  onClick={async () => {
                                    if (deletingAcadWeeklyTask) return;
                                    if (!(await showConfirm({
                                      title: `Delete Week ${acadWeeklyWeek} Academic Task?`,
                                      message: `Are you sure you want to delete the academic task "${currentWeeklyTask.task_name}" for ${activeWeeklySubj} (Week ${acadWeeklyWeek})? This will reset all student marks for this week.`,
                                      danger: true,
                                      confirmLabel: "Delete Task"
                                    }))) return;

                                    setDeletingAcadWeeklyTask(true);
                                    try {
                                      const res = await deleteWeeklyAcademicTask(activeWeeklyClassGroup, activeWeeklySubj, acadWeeklyWeek);
                                      if (res.success) {
                                        toast(`Week ${acadWeeklyWeek} academic task deleted successfully.`, "success");
                                      } else {
                                        toast(res.message || "Failed to delete task.", "error");
                                      }
                                    } finally {
                                      setDeletingAcadWeeklyTask(false);
                                    }
                                  }}
                                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold border border-rose-200 hover:bg-rose-50 text-rose-600 bg-white shadow-xs flex items-center gap-1.5 cursor-pointer transition-all shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                  <span>Delete Task</span>
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => {
                                  setAcadTaskName("");
                                  setAcadTaskDate(getLocalDateStr());
                                  setAcadTaskPdf("");
                                  setAcadIncludeQuiz(true);
                                  setAcadQuizUrl("");
                                  setAcadIncludeAssessment(true);
                                  setAcadAssessmentUrl("");
                                  setAcadIncludeAssignment(true);
                                  setAcadAssignmentUrl("");
                                  setIsEditingAcadTask(true);
                                }}
                                className="px-4 py-2 rounded-xl text-xs font-bold bg-zinc-900 hover:bg-zinc-800 text-white border border-white/10 shadow-sm flex items-center gap-1.5 cursor-pointer transition-all shrink-0"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>Assign Week {acadWeeklyWeek} Task</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {currentWeeklyTask ? (
                          <div className="bg-white border border-slate-100 p-4 rounded-xl flex flex-col md:flex-row justify-between md:items-center gap-4 shadow-card">
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="px-2 py-0.5 bg-amber-50 text-amber-800 text-[10px] font-extrabold font-mono rounded border border-amber-200">
                                  Week {acadWeeklyWeek}
                                </span>
                                <span className="px-2 py-0.5 bg-slate-50 text-slate-700 text-[10px] font-bold rounded border border-slate-200 flex items-center gap-1">
                                  <Calendar className="h-3 w-3 text-amber-600" />
                                  <span>Task Date: {currentWeeklyTask.task_date || currentWeeklyTask.created_at?.slice(0, 10) || "Today"}</span>
                                </span>
                                <div className="text-sm font-extrabold text-slate-900 leading-snug">
                                  {currentWeeklyTask.task_name}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                                {currentWeeklyTask.quiz_topic && (
                                  <span className="bg-amber-50 text-amber-800 px-2.5 py-1 rounded-lg border border-amber-200 font-bold inline-flex items-center gap-1.5">
                                    <span>Quiz (0–10)</span>
                                    {currentWeeklyTask.quiz_topic.startsWith("http") && (
                                      <a
                                        href={currentWeeklyTask.quiz_topic}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-amber-900 hover:underline inline-flex items-center gap-0.5 text-[10px] bg-amber-100/80 px-1.5 py-0.2 rounded"
                                      >
                                        <span>Open Link</span>
                                        <ArrowUpRight className="w-2.5 h-2.5" />
                                      </a>
                                    )}
                                  </span>
                                )}
                                {currentWeeklyTask.assessment_topic && (
                                  <span className="bg-amber-50 text-amber-800 px-2.5 py-1 rounded-lg border border-amber-200 font-bold inline-flex items-center gap-1.5">
                                    <span>Assessment (0–10)</span>
                                    {currentWeeklyTask.assessment_topic.startsWith("http") && (
                                      <a
                                        href={currentWeeklyTask.assessment_topic}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-zinc-900 hover:underline inline-flex items-center gap-0.5 text-[10px] bg-amber-50/80 px-1.5 py-0.2 rounded"
                                      >
                                        <span>Open Link</span>
                                        <ArrowUpRight className="w-2.5 h-2.5" />
                                      </a>
                                    )}
                                  </span>
                                )}
                                {currentWeeklyTask.assignment_topic && (
                                  <span className="bg-emerald-50 text-emerald-800 px-2.5 py-1 rounded-lg border border-emerald-200 font-bold inline-flex items-center gap-1.5">
                                    <span>Assignment (0–10)</span>
                                    {currentWeeklyTask.assignment_topic.startsWith("http") && (
                                      <a
                                        href={currentWeeklyTask.assignment_topic}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-emerald-900 hover:underline inline-flex items-center gap-0.5 text-[10px] bg-emerald-100/80 px-1.5 py-0.2 rounded"
                                      >
                                        <span>Open Link</span>
                                        <ArrowUpRight className="w-2.5 h-2.5" />
                                      </a>
                                    )}
                                  </span>
                                )}
                              </div>

                              {currentWeeklyTask.task_pdf_url && (
                                <a
                                  href={currentWeeklyTask.task_pdf_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-amber-600 bg-amber-50 border border-amber-200 px-3 py-1 rounded-lg hover:bg-amber-100 transition-colors"
                                >
                                  <FileText className="h-3.5 w-3.5 text-amber-600" />
                                  <span>View Reference Material</span>
                                </a>
                              )}
                            </div>

                            <div className="text-right text-[10px] text-slate-400 font-semibold">
                              Updated: {new Date(currentWeeklyTask.updated_at || currentWeeklyTask.created_at || Date.now()).toLocaleDateString()}
                            </div>
                          </div>
                        ) : (
                          <div className="text-center py-6 bg-white/60 border border-dashed border-amber-200 rounded-xl flex flex-col items-center justify-center gap-2">
                            <p className="text-xs text-slate-500 font-medium">No guidelines assigned for Week {acadWeeklyWeek} in {activeWeeklySubj} yet.</p>
                            <button
                              onClick={() => {
                                setAcadTaskName("");
                                setAcadTaskPdf("");
                                setAcadIncludeQuiz(true);
                                setAcadQuizUrl("");
                                setAcadIncludeAssessment(true);
                                setAcadAssessmentUrl("");
                                setAcadIncludeAssignment(true);
                                setAcadAssignmentUrl("");
                                setIsEditingAcadTask(true);
                              }}
                              className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white border border-white/10 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm transition-all"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Assign Week {acadWeeklyWeek} Task Guidelines</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Student Submissions & 3-Component Evaluation Table */}
                      <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-card space-y-5">
                        {/* Top Action Bar */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                          <div className="flex items-center gap-2.5">
                            <div className="p-2 rounded-xl bg-zinc-900 text-white">
                              <ClipboardList className="h-4 w-4" />
                            </div>
                            <div>
                              <h3 className="text-xs font-black text-slate-800 uppercase tracking-widest">
                                Student Marks &amp; Evaluation Ledger (Week {acadWeeklyWeek})
                              </h3>
                              <span className="text-[10px] text-slate-400 font-semibold">
                                Primary Key: <strong className="text-amber-600">Student Email</strong> • Marks: Quiz (10) + Assessment (10) + Assignment (10)
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Filter Bar */}
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-slate-50 p-4 rounded-xl border border-slate-100">
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="relative">
                              <input
                                type="text"
                                value={acadWeeklySearch}
                                onChange={(e) => setAcadWeeklySearch(e.target.value)}
                                placeholder="Search student email, name or roll..."
                                className="pl-4 pr-4 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 w-64 bg-white font-medium text-slate-800"
                              />
                            </div>
                            <select aria-label="Academic marks status filter"
                              value={acadWeeklyStatusFilter}
                              onChange={(e) => setAcadWeeklyStatusFilter(e.target.value)}
                              className="px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 bg-white font-bold text-slate-700 cursor-pointer"
                            >
                              <option value="all">All Records ({cohortStudents.length})</option>
                              <option value="submitted">Marks Entered</option>
                              <option value="not_submitted">Marks Pending</option>
                            </select>
                          </div>

                          <div className="text-[10px] text-slate-400 font-extrabold uppercase tracking-wider">
                            Showing {paginatedWeeklyStudents.length} of {filteredWeeklyStudents.length} Filtered ({cohortStudents.length} Total Enrolled)
                          </div>
                        </div>

                        {/* Marks Matrix Table */}
                        <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-xs bg-white scroll-touch">
                          <table className="w-full border-collapse text-left text-xs font-semibold min-w-[1050px]">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-extrabold uppercase text-[9.5px] whitespace-nowrap">
                                <th className="p-3.5 w-12 text-center border-r border-slate-100">#</th>
                                <th className="p-3.5 border-r border-slate-100 min-w-[200px]">Student (Email ID &amp; Name)</th>
                                <th className="p-3.5 border-r border-slate-100 w-[120px] text-center">Attendance</th>
                                <th className="p-3.5 border-r border-slate-100 w-[110px] text-center bg-amber-50/40 text-amber-900">Quiz (0-10)</th>
                                <th className="p-3.5 border-r border-slate-100 w-[110px] text-center bg-amber-50/40 text-zinc-900">Assessment (0-10)</th>
                                <th className="p-3.5 border-r border-slate-100 w-[110px] text-center bg-emerald-50/40 text-emerald-900">Assignment (0-10)</th>
                                <th className="p-3.5 border-r border-slate-100 w-[120px] text-center bg-amber-50/40 text-zinc-900">Total (30)</th>
                                <th className="p-3.5 border-r border-slate-100 min-w-[200px]">Remarks / Feedback</th>
                                <th className="p-3.5 w-[90px] text-center">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 bg-white text-slate-700">
                              {paginatedWeeklyStudents.length === 0 ? (
                                <tr>
                                  <td colSpan={9} className="p-8 text-center text-xs text-slate-400 italic">
                                    No student records found matching the current search criteria.
                                  </td>
                                </tr>
                              ) : (
                                paginatedWeeklyStudents.map((student, idx) => {
                                  const rowNum = acadWeeklyPageSize === -1 ? idx + 1 : (validPage - 1) * acadWeeklyPageSize + idx + 1;
                                  const entry = (studentAcademicTracker || []).find(
                                    e => ((e.student_id && (e.student_id === student.id || e.student_id === student.register_number)) || (student.email && e.student_email && e.student_email.toLowerCase().trim() === student.email.toLowerCase().trim())) &&
                                      (isSubjectNameMatch(e.subject, activeWeeklySubj) || e.subject.toLowerCase().trim() === activeWeeklySubj.toLowerCase().trim()) &&
                                      e.week_number === acadWeeklyWeek
                                  );

                                  const qm = entry?.quiz_marks !== undefined && entry?.quiz_marks !== null ? entry.quiz_marks : "";
                                  const asm = entry?.assessment_marks !== undefined && entry?.assessment_marks !== null ? entry.assessment_marks : "";
                                  const agm = entry?.assignment_marks !== undefined && entry?.assignment_marks !== null ? entry.assignment_marks : "";

                                  const draft = acadMarksDraft[student.email] || {};
                                  const curQm = draft.quiz !== undefined ? draft.quiz : (qm !== "" ? String(qm) : "");
                                  const curAsm = draft.assessment !== undefined ? draft.assessment : (asm !== "" ? String(asm) : "");
                                  const curAgm = draft.assignment !== undefined ? draft.assignment : (agm !== "" ? String(agm) : "");
                                  const curFb = draft.feedback !== undefined ? draft.feedback : (entry?.feedback || "");

                                  const hasAnyScore = curQm !== "" || curAsm !== "" || curAgm !== "";
                                  const totalScore = hasAnyScore
                                    ? ((Number(curQm) || 0) + (Number(curAsm) || 0) + (Number(curAgm) || 0))
                                    : null;

                                  const targetTaskDate = currentWeeklyTask?.task_date || currentWeeklyTask?.created_at?.slice(0, 10);
                                  let currentAttStatus = "—";
                                  if (currentWeeklyTask) {
                                    const attLogs = studentAttendance.filter(a => {
                                      if (a.studentId !== student.id) return false;
                                      if (!activeWeeklySubj) return true;
                                      const slot = slots.find(sl => sl.id === a.slotId);
                                      const subj = a.coveredSubject || slot?.course || "";
                                      return isSubjectNameMatch(subj, activeWeeklySubj);
                                    });
                                    const exactDateLog = targetTaskDate ? attLogs.find(a => a.dateStr === targetTaskDate) : null;
                                    const sortedLogs = [...attLogs].sort((a, b) => (b.dateStr || "").localeCompare(a.dateStr || ""));
                                    const effectiveLog = exactDateLog || sortedLogs[0];
                                    if (effectiveLog) {
                                      const st = (effectiveLog.status || "").toLowerCase();
                                      currentAttStatus = st === "absent" ? "Absent" : st === "od" ? "OD" : "Present";
                                    } else if (entry?.attendance_status) {
                                      currentAttStatus = entry.attendance_status;
                                    } else {
                                      currentAttStatus = "Present";
                                    }
                                  }
                                  const status = acadSaveStatusMap[student.email] || "idle";
                                  const fallbackMarks = { quiz: qm !== "" ? String(qm) : "", assessment: asm !== "" ? String(asm) : "", assignment: agm !== "" ? String(agm) : "", feedback: entry?.feedback || "" };

                                  return (
                                    <tr key={`${student.email}_wk${acadWeeklyWeek}`} className="hover:bg-slate-50/60 transition-colors">
                                      <td className="p-3 text-center font-bold text-slate-400 border-r border-slate-100">
                                        {rowNum}
                                      </td>
                                      <td className="p-3 border-r border-slate-100">
                                        <div className="font-bold text-slate-900 leading-tight">{student.name}</div>
                                        <div className="text-[10px] text-amber-600 font-mono font-bold mt-0.5 select-all">
                                          {student.email}
                                        </div>
                                        <div className="text-[9.5px] text-slate-400 font-mono">
                                          ID: {student.id} {student.register_number ? `• Reg: ${student.register_number}` : ""}
                                        </div>
                                      </td>
                                      <td className="p-3 text-center border-r border-slate-100">
                                        {currentAttStatus === "—" ? (
                                          <span className="inline-flex items-center justify-center text-xs font-bold text-slate-300 select-none">
                                            —
                                          </span>
                                        ) : (
                                          <span
                                            className={`inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 rounded-lg border shadow-2xs ${currentAttStatus === "Absent"
                                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                                : currentAttStatus === "OD"
                                                  ? "bg-amber-50 text-amber-700 border-amber-200"
                                                  : currentAttStatus === "Present"
                                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                    : "bg-slate-100 text-slate-500 border-slate-200"
                                              }`}
                                            title={`Marked attendance from class session: ${currentAttStatus}`}
                                          >
                                            <span className={`h-1.5 w-1.5 rounded-full ${currentAttStatus === "Absent" ? "bg-rose-600" : currentAttStatus === "OD" ? "bg-amber-600" : currentAttStatus === "Present" ? "bg-emerald-600" : "bg-slate-400"
                                              }`} />
                                            <span>{currentAttStatus}</span>
                                          </span>
                                        )}
                                      </td>
                                      {/* Quiz Marks */}
                                      <td className="p-3 text-center border-r border-slate-100 bg-amber-50/15">
                                        <input
                                          type="number"
                                          min="0"
                                          max="10"
                                          step="0.5"
                                          value={curQm}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setAcadMarksDraft(prev => ({ ...prev, [student.email]: { ...(prev[student.email] || {}), quiz: val } }));
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                              e.preventDefault();
                                              saveAcadMarkRow(student.email, student.id, student.classGroup || activeWeeklyClassGroup, activeWeeklySubj, acadWeeklyWeek, currentAttStatus, fallbackMarks);
                                            }
                                          }}
                                          placeholder="—"
                                          className="w-16 text-center text-xs font-bold px-1.5 py-1.5 rounded-lg border border-amber-200 bg-white text-slate-900 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/30 shadow-2xs"
                                          aria-label="Quiz (0-10)"
                                        />
                                      </td>
                                      {/* Assessment Marks */}
                                      <td className="p-3 text-center border-r border-slate-100 bg-amber-50/15">
                                        <input
                                          type="number"
                                          min="0"
                                          max="10"
                                          step="0.5"
                                          value={curAsm}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setAcadMarksDraft(prev => ({ ...prev, [student.email]: { ...(prev[student.email] || {}), assessment: val } }));
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                              e.preventDefault();
                                              saveAcadMarkRow(student.email, student.id, student.classGroup || activeWeeklyClassGroup, activeWeeklySubj, acadWeeklyWeek, currentAttStatus, fallbackMarks);
                                            }
                                          }}
                                          placeholder="—"
                                          className="w-16 text-center text-xs font-bold px-1.5 py-1.5 rounded-lg border border-amber-200 bg-white text-slate-900 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400/30 shadow-2xs"
                                          aria-label="Assessment (0-10)"
                                        />
                                      </td>
                                      {/* Assignment Marks */}
                                      <td className="p-3 text-center border-r border-slate-100 bg-emerald-50/15">
                                        <input
                                          type="number"
                                          min="0"
                                          max="10"
                                          step="0.5"
                                          value={curAgm}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setAcadMarksDraft(prev => ({ ...prev, [student.email]: { ...(prev[student.email] || {}), assignment: val } }));
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                              e.preventDefault();
                                              saveAcadMarkRow(student.email, student.id, student.classGroup || activeWeeklyClassGroup, activeWeeklySubj, acadWeeklyWeek, currentAttStatus, fallbackMarks);
                                            }
                                          }}
                                          placeholder="—"
                                          className="w-16 text-center text-xs font-bold px-1.5 py-1.5 rounded-lg border border-emerald-200 bg-white text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30 shadow-2xs"
                                          aria-label="Assignment (0-10)"
                                        />
                                      </td>
                                      {/* Total Marks */}
                                      <td className="p-3 text-center border-r border-slate-100 bg-amber-50/20">
                                        {totalScore !== null ? (
                                          <div>
                                            <span className="text-xs font-black text-zinc-900 block">
                                              {totalScore} / 30
                                            </span>
                                          </div>
                                        ) : (
                                          <span className="text-slate-300 text-xs">—</span>
                                        )}
                                      </td>
                                      {/* Remarks */}
                                      <td className="p-3 border-r border-slate-100">
                                        <input
                                          type="text"
                                          value={curFb}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setAcadMarksDraft(prev => ({ ...prev, [student.email]: { ...(prev[student.email] || {}), feedback: val } }));
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                              e.preventDefault();
                                              saveAcadMarkRow(student.email, student.id, student.classGroup || activeWeeklyClassGroup, activeWeeklySubj, acadWeeklyWeek, currentAttStatus, fallbackMarks);
                                            }
                                          }}
                                          placeholder="Enter feedback or notes..."
                                          className="w-full text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 focus:bg-white focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 shadow-2xs"
                                          aria-label="Remarks / Feedback"
                                        />
                                      </td>
                                      {/* Action Column */}
                                      <td className="p-3 text-center">
                                        {status === "saved" || (entry && (entry.quiz_marks !== null || entry.assessment_marks !== null || entry.assignment_marks !== null) && !acadMarksDraft[student.email]) ? (
                                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-md border border-emerald-200">
                                            <CheckCircle className="w-3.5 h-3.5" />
                                            <span>Saved</span>
                                          </span>
                                        ) : (
                                          <button
                                            type="button"
                                            disabled={status === "saving" || !acadMarksDraft[student.email]}
                                            onClick={() => saveAcadMarkRow(student.email, student.id, student.classGroup || activeWeeklyClassGroup, activeWeeklySubj, acadWeeklyWeek, currentAttStatus, fallbackMarks)}
                                            className="inline-flex items-center justify-center gap-1 h-8 px-3 rounded-lg text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs transition-all active:scale-95 cursor-pointer"
                                          >
                                            {status === "saving" ? (
                                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                              <span>Save</span>
                                            )}
                                          </button>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>

                        {/* Pagination Controls */}
                        <div className="pt-3 border-t border-slate-100">
                          <Pagination
                            currentPage={validPage}
                            totalItems={totalItems}
                            pageSize={acadWeeklyPageSize <= 0 ? 25 : acadWeeklyPageSize}
                            pageSizeOptions={[10, 25, 50, 100]}
                            onPageChange={setAcadWeeklyPage}
                            onPageSizeChange={(newSize) => {
                              setAcadWeeklyPageSize(newSize);
                              setAcadWeeklyPage(1);
                            }}
                          />
                        </div>
                      </div>

                      {/* Task Assignment Modal */}
                      {isEditingAcadTask && (
                        <Dialog
                          open={isEditingAcadTask}
                          onOpenChange={(next) => { if (!next) setIsEditingAcadTask(false); }}
                          ariaLabel={`Assign week ${acadWeeklyWeek} academic tasks for ${activeWeeklySubj}`}
                          overlayClassName="bg-slate-950/60 backdrop-blur-sm p-4"
                          panelClassName="max-w-lg rounded-2xl p-6 border-slate-200 space-y-4 max-h-[90vh]"
                        >
                          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div className="flex items-center gap-2">
                              <Layers className="h-5 w-5 text-amber-600" />
                              <h3 className="text-sm font-black text-slate-900">
                                Assign Week {acadWeeklyWeek} Academic Tasks ({activeWeeklySubj})
                              </h3>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsEditingAcadTask(false)}
                              aria-label="Close academic task assignment"
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>

                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              if (!acadTaskName.trim()) {
                                toast("Please enter a task title or instructions.", "warning");
                                return;
                              }

                              const res = await assignWeeklyAcademicTask({
                                classGroup: activeWeeklyClassGroup,
                                subject: activeWeeklySubj,
                                weekNumber: acadWeeklyWeek,
                                taskName: acadTaskName.trim(),
                                taskDate: acadTaskDate,
                                taskPdfUrl: acadTaskPdf.trim() || undefined,
                                quizTopic: acadIncludeQuiz ? (acadQuizUrl.trim() || "Enabled") : undefined,
                                assessmentTopic: acadIncludeAssessment ? (acadAssessmentUrl.trim() || "Enabled") : undefined,
                                assignmentTopic: acadIncludeAssignment ? (acadAssignmentUrl.trim() || "Enabled") : undefined,
                                mentorId: currentMentor.id
                              });

                              if (res.success) {
                                toast(`Week ${acadWeeklyWeek} task guidelines saved!`, "success");
                                setIsEditingAcadTask(false);
                              } else {
                                toast(res.message || "Failed to save task.", "error");
                              }
                            }}
                            className="space-y-4"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="sm:col-span-2 space-y-1">
                                <label className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                                  Overall Task Title / Topic / Weekly Overview <span className="text-rose-500">*</span>
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={acadTaskName}
                                  onChange={(e) => setAcadTaskName(e.target.value)}
                                  placeholder="e.g. Unit 2: Sorting Algorithms & Hash Maps Evaluation"
                                  className="w-full px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white shadow-2xs"
                                  aria-label="Overall Task Title / Topic / Weekly Overview"
                                />
                              </div>

                              <div className="space-y-1">
                                <label className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                                  Task / Session Date <span className="text-rose-500">*</span>
                                </label>
                                <input
                                  type="date"
                                  required
                                  value={acadTaskDate}
                                  onChange={(e) => setAcadTaskDate(e.target.value)}
                                  className="w-full px-3 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white shadow-2xs"
                                  aria-label="Task / Session Date"
                                />
                              </div>
                            </div>

                            {/* Active Evaluation Components Checkboxes & URLs */}
                            <div className="space-y-3 p-4 bg-slate-50/90 rounded-2xl border border-slate-100 shadow-2xs">
                              <div className="flex items-center justify-between">
                                <label className="text-[10.5px] font-black text-slate-700 uppercase tracking-wider block">
                                  Select Evaluation Components for Week {acadWeeklyWeek}
                                </label>
                                <span className="text-[9.5px] font-bold text-slate-400">
                                  Tick to activate &amp; paste link
                                </span>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                {/* 1. Quiz */}
                                <div className={`p-3 rounded-xl border transition-all ${acadIncludeQuiz ? "bg-amber-50/80 border-amber-200 ring-2 ring-amber-400/25 shadow-xs" : "bg-white border-slate-200 opacity-60"}`}>
                                  <label className="flex items-center gap-2 cursor-pointer font-black text-xs text-zinc-950 select-none">
                                    <input
                                      type="checkbox"
                                      checked={acadIncludeQuiz}
                                      onChange={(e) => setAcadIncludeQuiz(e.target.checked)}
                                      className="h-4 w-4 rounded text-amber-600 focus:ring-amber-500/80 focus:border-amber-500 cursor-pointer accent-amber-500"
                                    />
                                    <span>Quiz (0–10)</span>
                                  </label>
                                  {acadIncludeQuiz && (
                                    <div className="mt-2.5">
                                      <input
                                        type="url"
                                        value={acadQuizUrl}
                                        onChange={(e) => setAcadQuizUrl(e.target.value)}
                                        placeholder="Paste Quiz Link"
                                        className="w-full px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-amber-200 focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500/30 bg-white text-slate-900 shadow-2xs"
                                      />
                                    </div>
                                  )}
                                </div>

                                {/* 2. Assessment */}
                                <div className={`p-3 rounded-xl border transition-all ${acadIncludeAssessment ? "bg-amber-50/80 border-amber-200 ring-2 ring-amber-400/25 shadow-xs" : "bg-white border-slate-200 opacity-60"}`}>
                                  <label className="flex items-center gap-2 cursor-pointer font-black text-xs text-zinc-900 select-none">
                                    <input
                                      type="checkbox"
                                      checked={acadIncludeAssessment}
                                      onChange={(e) => setAcadIncludeAssessment(e.target.checked)}
                                      className="h-4 w-4 rounded text-amber-700 focus:ring-amber-400 cursor-pointer accent-amber-500"
                                    />
                                    <span>Assessment (0–10)</span>
                                  </label>
                                  {acadIncludeAssessment && (
                                    <div className="mt-2.5">
                                      <input
                                        type="url"
                                        value={acadAssessmentUrl}
                                        onChange={(e) => setAcadAssessmentUrl(e.target.value)}
                                        placeholder="Paste Test Link"
                                        className="w-full px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-amber-200 focus:outline-none focus:ring-2 focus:ring-amber-400/30 bg-white text-slate-900 shadow-2xs"
                                      />
                                    </div>
                                  )}
                                </div>

                                {/* 3. Assignment */}
                                <div className={`p-3 rounded-xl border transition-all ${acadIncludeAssignment ? "bg-emerald-50/80 border-emerald-300 ring-2 ring-emerald-500/25 shadow-xs" : "bg-white border-slate-200 opacity-60"}`}>
                                  <label className="flex items-center gap-2 cursor-pointer font-black text-xs text-emerald-950 select-none">
                                    <input
                                      type="checkbox"
                                      checked={acadIncludeAssignment}
                                      onChange={(e) => setAcadIncludeAssignment(e.target.checked)}
                                      className="h-4 w-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer accent-emerald-600"
                                    />
                                    <span>Assignment (0–10)</span>
                                  </label>
                                  {acadIncludeAssignment && (
                                    <div className="mt-2.5">
                                      <input
                                        type="url"
                                        value={acadAssignmentUrl}
                                        onChange={(e) => setAcadAssignmentUrl(e.target.value)}
                                        placeholder="Paste Task Link"
                                        className="w-full px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-emerald-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 bg-white text-slate-900 shadow-2xs"
                                      />
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => setIsEditingAcadTask(false)}
                                className="px-4 py-2 rounded-xl text-xs font-bold border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="px-5 py-2 rounded-xl text-xs font-bold bg-zinc-900 hover:bg-zinc-800 text-white border border-white/10 shadow-sm cursor-pointer"
                              >
                                Save Guidelines
                              </button>
                            </div>
                          </form>
                        </Dialog>
                      )}
                    </div>
                  );
                })()}

                {/* ── LOG / EDIT ACADEMIC PERIOD MODAL ── */}
                {showAcadLogModal && (() => {
                  const todayStr = new Date().toISOString().split("T")[0];
                  const { dateSlots, dayOrder, dayType, mappedDay, dayName, isConfigured, isHoliday } = getMentorSlotsForDate(todayStr);

                  // Check if currently selected slot is in the future today
                  const selectedPeriodStart = parseSlotStartTime(acadFormPeriodSlot);
                  const isSelectedPeriodUpcoming = Boolean(selectedPeriodStart && new Date() < selectedPeriodStart);
                  const isFormBlocked = isHoliday || !isConfigured || dateSlots.length === 0 || isSelectedPeriodUpcoming;

                  return (
                    <Dialog
                      open={showAcadLogModal}
                      onOpenChange={(next) => { if (!next) setShowAcadLogModal(false); }}
                      ariaLabel={editingAcadEntry ? "Edit academic period log" : "Log teaching period"}
                      overlayClassName="bg-slate-950/60 backdrop-blur-sm p-4"
                      panelClassName="max-w-lg rounded-2xl border-slate-200 p-6 space-y-4 max-h-[90vh] overflow-y-auto"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-2.5">
                          <div className="p-2 rounded-xl bg-amber-50 text-amber-600 border border-amber-200">
                            <BookOpen className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="text-sm font-black text-slate-900">
                              {editingAcadEntry ? "Edit Academic Period Log" : "Log Teaching Period"}
                            </h3>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowAcadLogModal(false)}
                          aria-label="Close academic log form"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </div>

                      {/* Day Order & Timetable Status Info Badge */}
                      {isHoliday ? (
                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs">
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <div className="space-y-0.5">
                            <span className="font-extrabold text-rose-800">Holiday Declared</span>
                            <p className="text-[11px] text-rose-700 font-medium">
                              Campus Manager has marked today as a Holiday. Period logging is disabled for today.
                            </p>
                          </div>
                        </div>
                      ) : !isConfigured ? (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <div className="space-y-0.5">
                            <span className="font-extrabold text-amber-800">CM Day Order Not Set</span>
                            <p className="text-[11px] text-amber-700 font-medium">
                              The Campus Manager (CM) has not configured the Day Order for today. Period logging works strictly as per CM setting Day Order.
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2 text-xs">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-extrabold text-slate-800">{dayName}</span>
                              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-700 text-[10px] font-black uppercase">
                                {dayOrder} ({mappedDay} Timetable)
                              </span>
                            </div>
                            <span className="text-[10.5px] text-slate-500 font-medium block">
                              {dateSlots.length > 0
                                ? `${dateSlots.length} scheduled period${dateSlots.length !== 1 ? 's' : ''} assigned to you under CM ${dayOrder}`
                                : `No scheduled periods assigned to you for today's CM ${dayOrder} (${mappedDay}) schedule`}
                            </span>
                          </div>

                          {dateSlots.length > 0 && (
                            <span className="px-2 py-1 bg-emerald-50 text-emerald-700 font-black text-[9.5px] rounded-lg border border-emerald-200 uppercase shrink-0">
                              CM Day Order Active
                            </span>
                          )}
                        </div>
                      )}

                      <form onSubmit={handleSaveLog} className="space-y-4">
                        {/* Date & Period Slot */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Conduction Date *</label>
                              <span className="text-[9.5px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                                Today Only
                              </span>
                            </div>
                            <input
                              type="date"
                              min={todayStr}
                              max={todayStr}
                              value={todayStr}
                              readOnly
                              disabled
                              className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-semibold outline-none bg-slate-100 text-slate-600 cursor-not-allowed"
                              required
                              aria-label="Conduction Date"
                            />
                            <p className="text-[10px] text-slate-400 font-medium">
                              Period logging is restricted to today only. Previous and future dates are locked.
                            </p>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Scheduled Period Slot *</label>
                            <select
                              value={
                                dateSlots.some(s => s.time === acadFormPeriodSlot)
                                  ? dateSlots.find(s => s.time === acadFormPeriodSlot)?.id || acadFormPeriodSlot
                                  : acadFormPeriodSlot
                              }
                              onChange={e => handlePeriodSelectInModal(e.target.value, dateSlots)}
                              disabled={isHoliday || !isConfigured || dateSlots.length === 0}
                              className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 outline-none bg-white cursor-pointer disabled:bg-slate-100 disabled:cursor-not-allowed"
                              required
                              aria-label="Scheduled Period Slot"
                            >
                              {dateSlots.length > 0 ? (
                                dateSlots.map(slot => {
                                  const pStart = parseSlotStartTime(slot.time);
                                  const isUpcoming = Boolean(pStart && new Date() < pStart);
                                  return (
                                    <option key={slot.id} value={slot.id}>
                                      {slot.time} • {slot.classGroup} ({slot.course}){isUpcoming ? " — [Upcoming: Starts " + formatTimeLabel(slot.time) + "]" : ""}
                                    </option>
                                  );
                                })
                              ) : (
                                <option value="" disabled>
                                  {isHoliday
                                    ? "No periods available (Holiday)"
                                    : !isConfigured
                                      ? "CM Day Order not configured"
                                      : `No scheduled periods under CM ${dayOrder} (${mappedDay})`}
                                </option>
                              )}
                            </select>
                            {isSelectedPeriodUpcoming && (
                              <p className="text-[10.5px] text-amber-600 font-semibold flex items-center gap-1 mt-1">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                This period has not started yet. Future periods cannot be logged in advance.
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Class Group & Subject */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Class Group / Cohort *</label>
                            <select
                              value={acadFormClassGroup}
                              onChange={e => setAcadFormClassGroup(e.target.value)}
                              disabled={isHoliday || !isConfigured}
                              className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 outline-none bg-white cursor-pointer disabled:bg-slate-100 disabled:cursor-not-allowed"
                              required
                              aria-label="Class Group / Cohort"
                            >
                              {mentorClassesList.map(cg => (
                                <option key={cg} value={cg}>{cg}</option>
                              ))}
                              {mentorClassesList.length === 0 && <option value="General Batch">General Batch</option>}
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Academic Subject *</label>
                            <select
                              value={acadFormSubject}
                              onChange={e => setAcadFormSubject(e.target.value)}
                              disabled={isHoliday || !isConfigured}
                              className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 outline-none bg-white cursor-pointer disabled:bg-slate-100 disabled:cursor-not-allowed"
                              required
                              aria-label="Academic Subject"
                            >
                              {availableAcadSubjects.map(sub => (
                                <option key={sub} value={sub}>{sub}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Unit & Conduction Status */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Syllabus Unit *</label>
                            <select
                              value={acadFormUnit}
                              onChange={e => setAcadFormUnit(e.target.value)}
                              disabled={isHoliday || !isConfigured}
                              className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 outline-none bg-white cursor-pointer disabled:bg-slate-100 disabled:cursor-not-allowed"
                              required
                              aria-label="Syllabus Unit"
                            >
                              <option value="Unit 1">Unit 1</option>
                              <option value="Unit 2">Unit 2</option>
                              <option value="Unit 3">Unit 3</option>
                              <option value="Unit 4">Unit 4</option>
                              <option value="Unit 5">Unit 5</option>
                              <option value="Revision & Problem Solving">Revision & Problem Solving</option>
                              <option value="Unit Test / Assessment">Unit Test / Assessment</option>
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Conduction Status *</label>
                            <select
                              value={acadFormStatus}
                              onChange={e => setAcadFormStatus(e.target.value)}
                              disabled={isHoliday || !isConfigured}
                              className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 outline-none bg-white cursor-pointer disabled:bg-slate-100 disabled:cursor-not-allowed"
                              required
                              aria-label="Conduction Status"
                            >
                              <option value="Delivered">Delivered</option>
                              <option value="Not Delivered">Not Delivered</option>
                            </select>
                          </div>
                        </div>

                        {/* Topic Covered */}
                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Topic Covered During Class *</label>
                          <input
                            type="text"
                            placeholder="e.g. Introduction to Binary Search Trees & Node Insertion"
                            value={acadFormTopic}
                            onChange={e => setAcadFormTopic(e.target.value)}
                            disabled={isHoliday || !isConfigured}
                            className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 outline-none disabled:bg-slate-100 disabled:cursor-not-allowed"
                            required
                            aria-label="Topic Covered During Class"
                          />
                        </div>

                        {/* Comments / Practice Assigned */}
                        <div className="space-y-1">
                          <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Delivery Comments & Homework Remarks</label>
                          <textarea
                            rows={3}
                            placeholder="e.g. Completed textbook derivation, assigned 3 practice problems from chapter 4 for next class."
                            value={acadFormComments}
                            onChange={e => setAcadFormComments(e.target.value)}
                            disabled={isHoliday || !isConfigured}
                            className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-medium focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 outline-none resize-none disabled:bg-slate-100 disabled:cursor-not-allowed"
                            aria-label="Delivery Comments &amp; Homework Remarks"
                          />
                        </div>

                        <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setShowAcadLogModal(false)}
                            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                          >
                            Cancel
                          </button>

                          <button
                            type="submit"
                            disabled={isSavingAcadEntry || isFormBlocked}
                            className="px-5 py-2 rounded-xl text-xs font-extrabold text-white bg-slate-900 hover:btn-gradient transition-all cursor-pointer flex items-center gap-2 shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                            title={
                              isHoliday
                                ? "Disabled: Today is declared a holiday"
                                : !isConfigured
                                  ? "Disabled: CM Day Order must be configured first"
                                  : dateSlots.length === 0
                                    ? "Disabled: No scheduled periods assigned to you today"
                                    : isSelectedPeriodUpcoming
                                      ? "Disabled: Future periods cannot be logged in advance"
                                      : undefined
                            }
                          >
                            {isSavingAcadEntry && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>{editingAcadEntry ? "Update Log" : "Save Teaching Period"}</span>
                          </button>
                        </div>
                      </form>
                    </Dialog>
                  );
                })()}

                {/* Modal: Request Log Correction from Campus Manager (CM) */}
                {showAcadEditRequestModal && targetAcadEditLog && (
                  <Dialog
                    open={showAcadEditRequestModal && !!targetAcadEditLog}
                    onOpenChange={(next) => { if (!next) setShowAcadEditRequestModal(false); }}
                    ariaLabel="Request log correction from Campus Manager"
                    overlayClassName="bg-slate-950/60 backdrop-blur-sm p-4"
                    panelClassName="max-w-lg rounded-2xl border-slate-200 p-0 space-y-0 overflow-hidden flex flex-col max-h-[90vh]"
                  >
                    <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                          <ShieldAlert className="w-5 h-5" />
                        </div>
                        <div>
                          <h2 className="text-sm font-extrabold text-slate-900">Request Log Correction</h2>
                          <p className="text-xs text-slate-500">Submit an attendance or log edit request to Campus Manager.</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAcadEditRequestModal(false)}
                        aria-label="Close log correction request"
                        className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <form onSubmit={handleSubmitAcadEditRequest} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
                      <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] uppercase font-black tracking-wider text-slate-400">Current Log Record</span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[10px] font-bold">
                            {targetAcadEditLog.date} • {targetAcadEditLog.period_slot}
                          </span>
                        </div>
                        <div className="font-bold text-slate-800">{targetAcadEditLog.subject} <span className="text-slate-400 font-normal">({targetAcadEditLog.class_group})</span></div>
                        <div className="text-slate-600 text-[11px]"><strong className="text-slate-700">Topic:</strong> {targetAcadEditLog.topic}</div>
                        {targetAcadEditLog.comments && (
                          <div className="text-slate-500 text-[11px] italic"><strong className="text-slate-700 not-italic">Remarks:</strong> {targetAcadEditLog.comments}</div>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Proposed Corrected Topic</label>
                        <input
                          type="text"
                          value={acadEditProposedTopic}
                          onChange={e => setAcadEditProposedTopic(e.target.value)}
                          placeholder="e.g. Corrected topic or detailed syllabus section covered"
                          className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-1 focus:ring-amber-500 outline-none"
                          aria-label="Proposed Corrected Topic"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] text-slate-500 font-extrabold uppercase tracking-wider block">Proposed Corrected Remarks / Notes</label>
                        <textarea
                          rows={2}
                          value={acadEditProposedComments}
                          onChange={e => setAcadEditProposedComments(e.target.value)}
                          placeholder="e.g. Revised delivery remarks or homework clarification"
                          className="w-full p-2.5 border border-slate-200 rounded-xl text-xs font-medium focus:ring-1 focus:ring-amber-500 outline-none resize-none"
                          aria-label="Proposed Corrected Remarks / Notes"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] text-slate-700 font-extrabold uppercase tracking-wider block">Reason for Correction / Justification for CM *</label>
                        <textarea
                          rows={3}
                          required
                          value={acadEditReason}
                          onChange={e => setAcadEditReason(e.target.value)}
                          placeholder="Explain why this past period log needs correction (e.g. Typo in topic name, swapped unit coverage, etc.)"
                          className="w-full p-2.5 border border-amber-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-amber-500 outline-none resize-none bg-amber-50/30"
                          aria-label="Reason for Correction / Justification for CM"
                        />
                      </div>

                      <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setShowAcadEditRequestModal(false)}
                          className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={isSubmittingAcadEditReq || !acadEditReason.trim()}
                          className="px-5 py-2 rounded-xl text-xs font-extrabold text-white bg-amber-600 hover:bg-amber-700 transition-all cursor-pointer flex items-center gap-2 shadow-xs disabled:opacity-50"
                        >
                          {isSubmittingAcadEditReq && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Submit Request to CM</span>
                        </button>
                      </div>
                    </form>
                  </Dialog>
                )}
              </div>
            );
          })()}

    </>
  );
};
