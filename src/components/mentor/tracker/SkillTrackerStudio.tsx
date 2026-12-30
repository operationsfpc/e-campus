"use client";

import React, { useState, useEffect, useMemo, useCallback, useDeferredValue } from "react";
import { Card } from "@/components/ui/card";
import { LoadingButton } from "@/components/ui/LoadingButton";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { useApp, Mentor, Slot } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/apiFetch";
import { qk } from "@/lib/queryKeys";
import { getLocalDateStr, getInstitutionDateStrOffset } from "@/lib/localDate";
import { getServerTimestamp, isPastServerDeadline } from "@/lib/serverTime";
import { countInclusiveTaskDays, getDefaultSkillTaskDateRange, resolveSkillTaskWindow } from "@/lib/skillTaskDates";
import { ALL_SEMESTERS, DEFAULT_SEMESTERS, getSemestersForCourse, getCurrentSemesterForCourse, getCurrentTermSemesterForYear } from "@/lib/semesters";
import { formatSemesterLabel, getAvailableSectionsForCourse, getDeptFromClassGroup, getExplicitSemesterNumber, isCohortMatching, isSameSemester, isSkillSubject, isSubjectNameMatch, matchCanonicalCourse, parseCohort, resolveRecordSection, resolveStudentYearNumber, toSemesterNumber } from "@/lib/utils";
import { Pagination } from "@/components/ui/Pagination";
import { Dialog } from "@/components/ui/dialog";
import { isActiveStudentStatus } from "@/lib/studentStatus";
import { AlertCircle, BookOpen, CheckCircle, ClipboardList, Download, FileSpreadsheet, FileText, Filter, Loader2, Plus, Save, Search, Sparkles, Trash2, Upload, Users, X } from "lucide-react";
import { SkillAssessmentTab } from "./SkillAssessmentTab";

export interface SkillTrackerStudioProps {
  currentMentor: Mentor;
  mentorClasses: string[];
  mentorSubjects: string[];
  mySlots: Slot[];
}

export const SkillTrackerStudio: React.FC<SkillTrackerStudioProps> = ({
  currentMentor,
  mentorClasses,
  mentorSubjects,
  mySlots,
}) => {
  const { slots, students, subjectsList, coursesList, weeklyTasks, studentTracker, assignWeeklyTask, deleteWeeklyTask, gradeStudentTask, isDataLoading } = useApp();
  const { toast, confirm: showConfirm } = useToast();
  const mentorCollegeId = currentMentor?.college_id || "";

  // Live Batch Coding Statistics (LeetCode & HackerRank) for Mentor's Students
  const mentorCodingStatsQuery = useQuery({
    queryKey: qk.codingStats(mentorCollegeId || "all"),
    enabled: !!mentorCollegeId,
    queryFn: async () => {
      const data = await apiFetch(`/api/coding-stats?collegeId=${encodeURIComponent(mentorCollegeId)}&batch=true`);
      return data?.success ? (data as any) : null;
    },
  });
  const mentorBatchCodingStats = mentorCodingStatsQuery.data ?? null;

  const getStudentCodingStats = useCallback((st: any) => {
    if (!mentorBatchCodingStats || !st) return { lc: null, hr: null };
    const reg = (st.register_number || st.roll_number || st.id || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    const em = (st.email || "").trim().toLowerCase();
    const lc = (reg && mentorBatchCodingStats.leetcodeByReg?.[reg]) || (em && mentorBatchCodingStats.leetcodeByEmail?.[em]) || null;
    const hr = (reg && mentorBatchCodingStats.hackerrankByReg?.[reg]) || (em && mentorBatchCodingStats.hackerrankByEmail?.[em]) || null;
    return { lc, hr };
  }, [mentorBatchCodingStats]);

  const [deletingWeeklyTask, setDeletingWeeklyTask] = useState(false);
  const [isSavingTask, setIsSavingTask] = useState(false);
  const [skillSubTab, setSkillSubTab] = useState<"tasks" | "assessment">("tasks");

  const [trackerDept, setTrackerDept] = useState<string>("");
  const [trackerSem, setTrackerSem] = useState<string>("");
  const [trackerSection, setTrackerSection] = useState<string>("");
  const [trackerClassGroup, setTrackerClassGroup] = useState<string>("");
  const [trackerSubject, setTrackerSubject] = useState<string>("");
  const [trackerWeek, setTrackerWeek] = useState<number>(1);
  const [trackerTaskName, setTrackerTaskName] = useState("");
  const [trackerUploadType, setTrackerUploadType] = useState<"url" | "file">("url");
  const [trackerTaskPdf, setTrackerTaskPdf] = useState("");
  const [trackerTaskDateFrom, setTrackerTaskDateFrom] = useState<string>(() => getLocalDateStr());
  const [trackerTaskDateTo, setTrackerTaskDateTo] = useState<string>(() => getInstitutionDateStrOffset(7));
  const [editingTask, setEditingTask] = useState(false);
  const [trackerSearchTerm, setTrackerSearchTerm] = useState("");
  const deferredTrackerSearch = useDeferredValue(trackerSearchTerm);
  const [trackerStatusFilter, setTrackerStatusFilter] = useState("all");
  const [trackerPage, setTrackerPage] = useState<number>(1);
  const [trackerPageSize, setTrackerPageSize] = useState<number>(10);
  const [saveStatusMap, setSaveStatusMap] = useState<Record<string, "idle" | "saving" | "saved" | "error">>({});
  const [skillMarksDraft, setSkillMarksDraft] = useState<Record<string, string>>({});
  const [skillRemarksDraft, setSkillRemarksDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    setTrackerPage(1);
  }, [trackerSearchTerm, trackerStatusFilter, trackerClassGroup, trackerSubject, trackerWeek]);

  useEffect(() => {
    setSkillMarksDraft({});
    setSkillRemarksDraft({});
  }, [trackerClassGroup, trackerSubject, trackerWeek]);

  const filteredMentorSubjects = useMemo(() => {
    if (!trackerClassGroup) return mentorSubjects;

    // 1. Check slots for this mentor in this exact classGroup
    if (currentMentor?.id) {
      const slotSubjs = slots
        .filter(s => s.mentorId === currentMentor.id && s.classGroup === trackerClassGroup)
        .map(s => s.course)
        .filter(Boolean);
      const uniqueSlotSubjs = Array.from(new Set(slotSubjs));
      if (uniqueSlotSubjs.length > 0) return uniqueSlotSubjs;
    }

    // 2. Filter mentorSubjects by semester of trackerClassGroup
    const semMatch = trackerClassGroup.toLowerCase().match(/sem(?:ester)?\s*([0-9ivx]+)/i);
    const semNum = semMatch ? semMatch[1] : "";

    if (semNum) {
      const matchedBySem = mentorSubjects.filter(subName => {
        const subObj = subjectsList.find(s => s.name.toLowerCase() === subName.toLowerCase());
        if (!subObj || !subObj.semester) return true;
        const subSemMatch = subObj.semester.toLowerCase().match(/sem(?:ester)?\s*([0-9ivx]+)/i);
        const subSemNum = subSemMatch ? subSemMatch[1] : "";
        return !subSemNum || subSemNum === semNum;
      });
      if (matchedBySem.length > 0) return matchedBySem;
    }

    return mentorSubjects;
  }, [trackerClassGroup, currentMentor, slots, mentorSubjects, subjectsList]);

  // Keep trackerSubject in sync whenever trackerClassGroup changes
  useEffect(() => {
    if (filteredMentorSubjects.length > 0 && !filteredMentorSubjects.includes(trackerSubject)) {
      setTrackerSubject(filteredMentorSubjects[0]);
    }
  }, [trackerClassGroup, filteredMentorSubjects, trackerSubject]);

  useEffect(() => {
    if (mentorClasses.length > 0 && !trackerClassGroup) {
      setTrackerClassGroup(mentorClasses[0]);
    }
    if (filteredMentorSubjects.length > 0 && !trackerSubject) {
      setTrackerSubject(filteredMentorSubjects[0]);
    }
  }, [currentMentor, mentorClasses, filteredMentorSubjects, trackerClassGroup, trackerSubject]);

  // ── Explicit Save Handlers (no typing auto-save) ──
  const saveSkillMarkRow = useCallback(async (
    sId: string,
    classGroup: string,
    subj: string,
    week: number,
    existingMarks: number | string = ""
  ) => {
    const marksDraft = skillMarksDraft[sId];
    const remarksDraft = skillRemarksDraft[sId];
    const shouldSaveMarks = existingMarks === "" && marksDraft !== undefined && marksDraft !== "";
    const shouldSaveRemarks = remarksDraft !== undefined;

    if (!shouldSaveMarks && !shouldSaveRemarks) return;

    let parsedMarks: number | undefined;
    if (shouldSaveMarks) {
      parsedMarks = Number(marksDraft);
      if (!Number.isFinite(parsedMarks) || parsedMarks < 0 || parsedMarks > 10) {
        toast("Marks must be between 0 and 10", "error");
        setSaveStatusMap(prev => ({ ...prev, [sId]: "error" }));
        return;
      }
    }

    setSaveStatusMap(prev => ({ ...prev, [sId]: "saving" }));
    try {
      const res = await gradeStudentTask({
        studentId: sId,
        classGroup,
        subject: subj,
        weekNumber: week,
        ...(shouldSaveMarks ? { marks: parsedMarks as any } : {}),
        ...(shouldSaveRemarks ? { vivaAssessment: remarksDraft } : {}),
        gradedBy: currentMentor?.id || ""
      });
      if (res?.success) {
        setSaveStatusMap(prev => ({ ...prev, [sId]: "saved" }));
        setSkillMarksDraft(prev => {
          const next = { ...prev };
          delete next[sId];
          return next;
        });
        setSkillRemarksDraft(prev => {
          const next = { ...prev };
          delete next[sId];
          return next;
        });
        toast(
          shouldSaveMarks && shouldSaveRemarks
            ? "Marks and remarks saved successfully"
            : shouldSaveRemarks
              ? "Remarks saved successfully"
              : "Marks saved successfully",
          "success"
        );
        setTimeout(() => {
          setSaveStatusMap(prev => {
            if (prev[sId] === "saved") {
              const next = { ...prev };
              delete next[sId];
              return next;
            }
            return prev;
          });
        }, 3000);
      } else {
        setSaveStatusMap(prev => ({ ...prev, [sId]: "error" }));
        toast(res?.message || "Failed to save evaluation", "error");
      }
    } catch (e: any) {
      setSaveStatusMap(prev => ({ ...prev, [sId]: "error" }));
      toast(e?.message || "Error saving evaluation", "error");
    }
  }, [currentMentor?.id, gradeStudentTask, skillMarksDraft, skillRemarksDraft, toast]);

  const memoizedTrackerClassStudents = useMemo(() => {
    // Derive active class group using exact course names from Batch Creation
    const campusCourseObjs = (coursesList || []).filter(
      c => !c.college_id || c.college_id === currentMentor?.college_id
    );
    const campusCourses = Array.from(
      new Set(campusCourseObjs.map(c => c.name.trim()).filter(Boolean))
    ).sort();

    const mentorAssignedCourses = campusCourses.filter(courseName => {
      const cLower = courseName.toLowerCase();
      const cObj = campusCourseObjs.find(c => c.name.trim() === courseName);
      return (
        mentorClasses.some(cl => cl.toLowerCase().includes(cLower) || (cObj && matchCanonicalCourse(getDeptFromClassGroup(cl), [cObj]) !== null)) ||
        mySlots.some(s =>
          (s.department && (s.department.toLowerCase().includes(cLower) || (cObj && matchCanonicalCourse(s.department, [cObj]) !== null))) ||
          (s.classGroup || "").toLowerCase().includes(cLower) ||
          (cObj && s.classGroup && matchCanonicalCourse(getDeptFromClassGroup(s.classGroup), [cObj]) !== null)
        ) ||
        (currentMentor?.mentor_group || "").toLowerCase().includes(cLower) ||
        (currentMentor?.department || "").toLowerCase().includes(cLower)
      );
    });

    const deptOptions = mentorAssignedCourses.length > 0 ? mentorAssignedCourses : (campusCourses.length > 0 ? campusCourses : [currentMentor?.department || "General"]);
    const activeDept = trackerDept && deptOptions.includes(trackerDept) ? trackerDept : deptOptions[0] || "";

    const selectedCourseObj = coursesList.find(c => c.name.trim().toLowerCase() === activeDept.trim().toLowerCase());
    const courseYears = selectedCourseObj?.years || 3;
    const standardSemesters = getSemestersForCourse(courseYears);

    const semesterOptions = Array.from(new Set([
      ...standardSemesters,
      ...subjectsList
        .filter(s => {
          if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
          const sDept = (s.department || "").toLowerCase().trim();
          const sMg = (s.mentor_group || "").toLowerCase().trim();
          const act = activeDept.toLowerCase().trim();
          const code = (selectedCourseObj?.code || "").toLowerCase().trim();
          return sDept === act || sMg === act || (code && sDept === code) || sDept.startsWith(act) || act.startsWith(sDept);
        })
        .map(s => formatSemesterLabel(s.semester))
        .filter(Boolean)
    ])).sort((a, b) => parseInt((a || "").replace(/\D/g, "") || "0") - parseInt((b || "").replace(/\D/g, "") || "0"));

    const defaultSems = ALL_SEMESTERS;
    const finalSemOptions = semesterOptions.length > 0 ? semesterOptions : defaultSems;
    const preferredActiveSem = finalSemOptions.find(semOpt => {
      const semNumOpt = parseInt(semOpt.replace(/\D/g, "") || "0", 10);
      return students.some(s => {
        if (!isActiveStudentStatus(s.status)) return false;
        if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
        const sDept = (s.department || "").trim().toLowerCase();
        const cLower = activeDept.trim().toLowerCase();
        const inDept = sDept === cLower || (selectedCourseObj && matchCanonicalCourse(s.department || "", [selectedCourseObj]) !== null);
        if (!inDept) return false;
        const stSemNum = parseInt(String(s.semester || "").replace(/\D/g, "") || "0", 10) || parseCohort(s.classGroup || "").semester;
        return semNumOpt > 0 && stSemNum === semNumOpt;
      });
    });
    const storedTrackerSem = trackerSem ? finalSemOptions.find(s => isSameSemester(trackerSem, s)) : undefined;
    const activeSem = storedTrackerSem || preferredActiveSem || finalSemOptions.find(s => toSemesterNumber(s) === (getCurrentSemesterForCourse(selectedCourseObj) ?? getCurrentTermSemesterForYear(1))) || finalSemOptions[0] || `Semester ${getCurrentTermSemesterForYear(1)}`;

    return students.filter(s => {
      if (!isActiveStudentStatus(s.status)) return false;
      if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
      const sDept = (s.department || "").trim();
      const sClass = (s.classGroup || "").trim();
      const cLower = activeDept.trim().toLowerCase();
      const cCodeLower = (selectedCourseObj?.code || "").trim().toLowerCase();

      const inCourse = sDept.toLowerCase() === cLower ||
        sDept.replace(/^[ivx]+\s+/i, "").toLowerCase() === cLower ||
        sClass.toLowerCase().startsWith(cLower) ||
        sClass.toLowerCase().includes(cLower) ||
        (cCodeLower && (sDept.toLowerCase() === cCodeLower || sClass.toLowerCase().includes(cCodeLower))) ||
        (selectedCourseObj && (matchCanonicalCourse(sDept, [selectedCourseObj]) !== null || matchCanonicalCourse(getDeptFromClassGroup(sClass), [selectedCourseObj]) !== null));
      if (!inCourse) return false;

      if (!activeSem || activeSem === "ALL") {
        if (trackerSection) {
          const sSec = resolveRecordSection(s);
          if (sSec !== trackerSection.trim().toUpperCase()) return false;
        }
        return true;
      }

      const semLower = activeSem.trim().toLowerCase();
      const semNum = semLower.match(/\d+/)?.[0];
      const targetSemNum = semNum ? parseInt(semNum, 10) : 0;
      const stYearNum = resolveStudentYearNumber(s);
      const sSemNum = parseInt(String(s.semester || "").replace(/\D/g, "") || "0", 10);
      const parsedCohort = parseCohort(sClass);
      const hasExplicitClassSem = /sem(?:ester)?[\s\-_]*(\d+|[ivx]+)/i.test(sClass);
      const effectiveStudentSemNum = sSemNum || (hasExplicitClassSem ? parsedCohort.semester : 0);

      const semMatches =
        effectiveStudentSemNum > 0 && targetSemNum > 0
          ? effectiveStudentSemNum === targetSemNum
          : (s.semester || "").trim().toLowerCase() === semLower ||
            Boolean(targetSemNum && parsedCohort.year > 0 && stYearNum === Math.ceil(targetSemNum / 2));
      if (!semMatches) return false;

      const availableSecs = getAvailableSectionsForCourse(selectedCourseObj || { name: activeDept }, students.filter(st => !currentMentor?.college_id || !st.college_id || st.college_id === currentMentor.college_id), activeSem);
      if (trackerSection && availableSecs.includes(trackerSection.trim().toUpperCase())) {
        const sSec = resolveRecordSection(s);
        if (sSec !== trackerSection.trim().toUpperCase()) return false;
      }
      return true;
    });
  }, [students, currentMentor, trackerDept, trackerSem, trackerSection, coursesList, mentorClasses, subjectsList, mySlots]);

  // Tracker tab — class stats (submissions, marks, current week) — expensive nested loop
  const memoizedTrackerStats = useMemo(() => {
    const classStudents = memoizedTrackerClassStudents;
    if (classStudents.length === 0) return null;

    // We need activeSubj from tracker state — derive it the same way the tracker tab does
    const campusDepts = Array.from(new Set(coursesList.filter(c => !c.college_id || c.college_id === currentMentor?.college_id).map(c => c.name.trim()).filter(Boolean))).sort();
    const deptOptions = campusDepts.length > 0 ? campusDepts : Array.from(new Set(mentorClasses.map(c => getDeptFromClassGroup(c) || c))).filter(Boolean);
    const activeDept = trackerDept || deptOptions[0] || currentMentor?.mentor_group || "";
    const semOpts = Array.from(new Set(subjectsList.filter(s => {
      if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
      const d = (s.department || "").toLowerCase().trim();
      const mg = (s.mentor_group || "").toLowerCase().trim();
      const act = activeDept.toLowerCase().trim();
      return d === act || mg === act || (d.length > 2 && act.includes(d)) || (act.length > 2 && d.includes(act));
    }).map(s => formatSemesterLabel(s.semester)).filter(Boolean))).sort((a, b) => parseInt((a || "").replace(/\D/g, "") || "0") - parseInt((b || "").replace(/\D/g, "") || "0"));
    // Mirror the main tracker's resolution: validated stored semester, else
    // the semester the classStudents actually belong to, else current term —
    // never a bare Semester 1 (this memo previously duplicated the bug).
    const statsClassSemNum = classStudents.map(st => toSemesterNumber(st.semester) || getExplicitSemesterNumber(st.classGroup || "")).find(n => n > 0);
    const storedStatsSem = trackerSem ? semOpts.find(s => isSameSemester(trackerSem, s)) : undefined;
    const activeSem = storedStatsSem || (statsClassSemNum ? `Semester ${statsClassSemNum}` : undefined) || semOpts.find(s => toSemesterNumber(s) === getCurrentTermSemesterForYear(1)) || semOpts[0] || `Semester ${getCurrentTermSemesterForYear(1)}`;
    const activeClassGroup = `${activeDept} - ${activeSem}`;

    const subjectObjs = subjectsList.filter(s => {
      if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
      const d = (s.department || "").toLowerCase().trim();
      const mg = (s.mentor_group || "").toLowerCase().trim();
      const act = activeDept.toLowerCase().trim();
      const matchDept = d === act || mg === act || (d.length > 2 && act.includes(d)) || (act.length > 2 && d.includes(act));
      const semNum = (s.semester || "").replace(/\D/g, "");
      const actSemNum = activeSem.replace(/\D/g, "");
      const matchSem = s.semester?.toLowerCase().trim() === activeSem.toLowerCase().trim() || (semNum && actSemNum && semNum === actSemNum);
      return matchDept && matchSem;
    });
    const mentorSubjectNames = new Set(mentorSubjects.map(s => s.toLowerCase().trim()));
    const mentorFilteredSubjectObjs = subjectObjs.filter(s => mentorSubjectNames.has(s.name.toLowerCase().trim()));
    const subjectOptions = Array.from(new Set(
      mentorFilteredSubjectObjs.length > 0
        ? mentorFilteredSubjectObjs.map(s => s.name?.trim()).filter(Boolean)
        : subjectObjs.length > 0
          ? subjectObjs.map(s => s.name?.trim()).filter(Boolean)
          : mentorSubjects.length > 0
            ? mentorSubjects.map(s => s?.trim()).filter(Boolean)
            : ["General Subject"]
    ));
    const activeSubj = trackerSubject || subjectOptions[0] || "";

    const assignedWeeksCount = Array.from({ length: 15 }, (_, i) => i + 1).filter(wk =>
      weeklyTasks.some(t => isCohortMatching(t.class_group, activeClassGroup, coursesList, subjectsList) && t.subject.toLowerCase().trim() === activeSubj.toLowerCase().trim() && t.week_number === wk)
    ).length;

    let totalSubmissionsCount = 0;
    let totalMarksSum = 0;
    let totalGradedEntriesCount = 0;

    // Build a fast lookup map for studentTracker
    const trackerByStudentSubject = new Map<string, any[]>();
    studentTracker.forEach(e => {
      const key = `${e.student_id}|${e.subject.toLowerCase().trim()}`;
      if (!trackerByStudentSubject.has(key)) trackerByStudentSubject.set(key, []);
      trackerByStudentSubject.get(key)!.push(e);
    });

    classStudents.forEach(st => {
      const entries = trackerByStudentSubject.get(`${st.id}|${activeSubj.toLowerCase().trim()}`) || [];
      entries.forEach(entry => {
        if (entry.submission_url) totalSubmissionsCount++;
        if (entry.marks !== undefined && entry.marks !== null && !isNaN(entry.marks)) {
          totalMarksSum += entry.marks;
          totalGradedEntriesCount++;
        }
      });
    });

    const currentWeekSubmittedCount = classStudents.filter(s => {
      const entries = trackerByStudentSubject.get(`${s.id}|${activeSubj.toLowerCase().trim()}`) || [];
      return entries.some(e => e.week_number === trackerWeek && !!e.submission_url);
    }).length;

    const totalPossible = classStudents.length * (assignedWeeksCount || 1);
    const overallPct = totalPossible > 0 ? Math.round((totalSubmissionsCount / totalPossible) * 100) : 0;
    const avgScore = totalGradedEntriesCount > 0 ? (totalMarksSum / totalGradedEntriesCount).toFixed(1) : "—";

    return { overallPct, avgScore, assignedWeeksCount, currentWeekSubmittedCount, totalStudents: classStudents.length };
  }, [memoizedTrackerClassStudents, studentTracker, weeklyTasks, trackerWeek, trackerSubject, trackerDept, trackerSem, coursesList, subjectsList, mentorSubjects, mentorClasses, currentMentor]);

  return (
    <>
        {(() => {
          // Direct Batch Creation courses for this mentor's campus
          const campusCourseObjs = (coursesList || []).filter(
            c => !c.college_id || c.college_id === currentMentor?.college_id
          );
          const campusCourses = Array.from(
            new Set(campusCourseObjs.map(c => c.name.trim()).filter(Boolean))
          ).sort();

          const mentorAssignedCourses = campusCourses.filter(courseName => {
            const cLower = courseName.toLowerCase();
            const cObj = campusCourseObjs.find(c => c.name.trim() === courseName);
            return (
              mentorClasses.some(cl => cl.toLowerCase().includes(cLower) || (cObj && matchCanonicalCourse(getDeptFromClassGroup(cl), [cObj]) !== null)) ||
              mySlots.some(s =>
                (s.department && (s.department.toLowerCase().includes(cLower) || (cObj && matchCanonicalCourse(s.department, [cObj]) !== null))) ||
                (s.classGroup || "").toLowerCase().includes(cLower) ||
                (cObj && s.classGroup && matchCanonicalCourse(getDeptFromClassGroup(s.classGroup), [cObj]) !== null)
              ) ||
              (currentMentor?.mentor_group || "").toLowerCase().includes(cLower) ||
              (currentMentor?.department || "").toLowerCase().includes(cLower)
            );
          });

          const deptOptions = mentorAssignedCourses.length > 0 ? mentorAssignedCourses : (campusCourses.length > 0 ? campusCourses : [currentMentor?.department || "General"]);
          const activeDept = trackerDept && deptOptions.includes(trackerDept)
            ? trackerDept
            : deptOptions[0] || currentMentor?.mentor_group || "";

          const selectedCourseObj = coursesList.find(c => c.name.trim().toLowerCase() === activeDept.trim().toLowerCase());
          const courseYears = selectedCourseObj?.years || 3;
          const standardSemesters = getSemestersForCourse(courseYears);

          const semesterOptions = Array.from(new Set([
            ...standardSemesters,
            ...subjectsList
              .filter(s => {
                if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
                const d = (s.department || "").toLowerCase().trim();
                const mg = (s.mentor_group || "").toLowerCase().trim();
                const act = activeDept.toLowerCase().trim();
                const code = (selectedCourseObj?.code || "").toLowerCase().trim();
                return d === act || mg === act || (code && d === code) || d.startsWith(act) || act.startsWith(d);
              })
              .map(s => formatSemesterLabel(s.semester))
              .filter(Boolean)
          ])).sort((a, b) => {
            const na = parseInt((a || "").replace(/\D/g, "") || "0");
            const nb = parseInt((b || "").replace(/\D/g, "") || "0");
            return na - nb;
          });

          const defaultSems = ALL_SEMESTERS;
          const finalSemOptions = semesterOptions.length > 0 ? semesterOptions : defaultSems;
          const preferredActiveSem = finalSemOptions.find(semOpt => {
            const semNumOpt = parseInt(semOpt.replace(/\D/g, "") || "0", 10);
            return students.some(s => {
              if (!isActiveStudentStatus(s.status)) return false;
              if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
              const sDept = (s.department || "").trim().toLowerCase();
              const cLower = activeDept.trim().toLowerCase();
              const inDept = sDept === cLower || (selectedCourseObj && matchCanonicalCourse(s.department || "", [selectedCourseObj]) !== null);
              if (!inDept) return false;
              const stSemNum = parseInt(String(s.semester || "").replace(/\D/g, "") || "0", 10) || parseCohort(s.classGroup || "").semester;
              return semNumOpt > 0 && stSemNum === semNumOpt;
            });
          });
          const storedTrackerSem = trackerSem ? finalSemOptions.find(s => isSameSemester(trackerSem, s)) : undefined;
          const activeSem = storedTrackerSem || preferredActiveSem || finalSemOptions.find(s => toSemesterNumber(s) === (getCurrentSemesterForCourse(selectedCourseObj) ?? getCurrentTermSemesterForYear(1))) || finalSemOptions[0] || `Semester ${getCurrentTermSemesterForYear(1)}`;

          const subjectObjs = subjectsList.filter(s => {
            if (s.college_id && currentMentor?.college_id && s.college_id !== currentMentor.college_id) return false;
            const d = (s.department || "").toLowerCase().trim();
            const mg = (s.mentor_group || "").toLowerCase().trim();
            const act = activeDept.toLowerCase().trim();
            const matchDept = d === act || mg === act || (d.length > 2 && act.includes(d)) || (act.length > 2 && d.includes(act));
            const semNum = (s.semester || "").replace(/\D/g, "");
            const actSemNum = activeSem.replace(/\D/g, "");
            const matchSem = s.semester?.toLowerCase().trim() === activeSem.toLowerCase().trim() || (semNum && actSemNum && semNum === actSemNum);
            return matchDept && matchSem && isSkillSubject(s);
          });

          // Mentor's own subjects (from profile + timetable slots + mentor group)
          const explicitMentorSubjects: string[] = Array.from(new Set([
            ...mentorSubjects,
            ...(Array.isArray(currentMentor?.subjects) ? currentMentor.subjects : (currentMentor?.subjects ? (currentMentor.subjects as string).split(/,|\n/).map((s: string) => s.trim()) : [])),
            ...mySlots.map(s => s.course?.trim())
          ])).filter((s): s is string => Boolean(s));

          const mentorSubjectNames = new Set(explicitMentorSubjects.map(s => s.toLowerCase().trim()));

          // STRICT: ONLY show the mentor's own assigned SKILL subjects from Batch Creation
          const mentorSkillSubjects: string[] = explicitMentorSubjects.filter((s: string) => {
            const subObj = subjectsList.find(sub => sub.name.toLowerCase().trim() === s.toLowerCase().trim());
            return isSkillSubject(subObj || s);
          });
          const mentorFilteredSubjectObjs = subjectObjs.filter(s => mentorSubjectNames.has(s.name.toLowerCase().trim()) && isSkillSubject(s));

          const subjectOptions: string[] = Array.from(new Set(
            mentorFilteredSubjectObjs.length > 0
              ? mentorFilteredSubjectObjs.map(s => s.name?.trim()).filter(Boolean)
              : subjectObjs.length > 0
                ? subjectObjs.map(s => s.name?.trim()).filter(Boolean)
                : []
          ));

          const activeSubj = trackerSubject && subjectOptions.includes(trackerSubject)
            ? trackerSubject
            : subjectOptions[0] || "";
          const trackerCampusStudents = students.filter(
            s => !currentMentor?.college_id || !s.college_id || s.college_id === currentMentor.college_id
          );
          const trackerSectionOptions = getAvailableSectionsForCourse(
            selectedCourseObj || { name: activeDept },
            trackerCampusStudents,
            activeSem
          );
          const effectiveTrackerSection = trackerSectionOptions.includes(trackerSection) ? trackerSection : "";
          const activeClassGroup = `${activeDept} - ${activeSem}${effectiveTrackerSection ? ` - ${effectiveTrackerSection}` : ""}`;

          const currentTask = weeklyTasks.find(
            t => (isSubjectNameMatch(t.subject, activeSubj) || t.subject.toLowerCase().trim() === activeSubj.toLowerCase().trim()) &&
              t.week_number === trackerWeek &&
              (isCohortMatching(t.class_group, activeClassGroup, coursesList, subjectsList) ||
                t.class_group.toLowerCase().includes(activeDept.toLowerCase().trim()) ||
                activeClassGroup.toLowerCase().includes(t.class_group.toLowerCase().trim()))
          );

          const classStudents = memoizedTrackerClassStudents;

          const exportTrackerData = async () => {
            try {
              const XLSX = await import("xlsx");
              const dataRows = classStudents.map((student, idx) => {
                const rowObj: Record<string, any> = {
                  "S.No": idx + 1,
                  "Student ID": student.id,
                  "Student Name": student.name,
                  "Register No": student.register_number || "—",
                  "Email": student.email,
                  "Department": activeDept,
                  "Semester": activeSem,
                  "Subject": activeSubj,
                  "Class Group": student.classGroup || activeClassGroup
                };

                for (let wk = 1; wk <= 15; wk++) {
                  const entry = studentTracker.find(
                    e => e.student_id === student.id &&
                      e.subject.toLowerCase().trim() === activeSubj.toLowerCase().trim() &&
                      e.week_number === wk
                  );
                  rowObj[`W${wk} Status`] = entry?.submission_url ? "Submitted" : "Not Submitted";
                  rowObj[`W${wk} Link`] = entry?.submission_url || "—";
                  rowObj[`W${wk} Marks`] = entry?.marks !== undefined && entry?.marks !== null ? entry.marks : "—";
                }

                return rowObj;
              });

              const worksheet = XLSX.utils.json_to_sheet(dataRows);
              const workbook = XLSX.utils.book_new();
              XLSX.utils.book_append_sheet(workbook, worksheet, "Weekly Marks");

              const filename = `${activeClassGroup.replace(/[^a-zA-Z0-9]/g, "_")}_${activeSubj.replace(/[^a-zA-Z0-9]/g, "_")}_Tracker.xlsx`;
              XLSX.writeFile(workbook, filename);
              toast("Tracker data exported successfully!", "success");
            } catch (err: any) {
              console.error("Export error:", err);
              toast("Failed to export tracker data.", "error");
            }
          };

          return (
            <div className="space-y-6 font-sans">
              {/* Sub-Tab Switcher: Skill Tasks & Submissions | Skill - Assessment */}
              <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-100 rounded-2xl p-4 shadow-card">
                <div className="flex items-center gap-2 p-1.5 bg-slate-100 rounded-xl border border-slate-200/80 w-fit">
                  <button
                    type="button"
                    onClick={() => setSkillSubTab("tasks")}
                    className={`px-4 py-2 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-2 ${skillSubTab === "tasks"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <ClipboardList className="h-4 w-4 text-amber-700" />
                    <span>Skill Tasks &amp; Submissions</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSkillSubTab("assessment")}
                    className={`px-4 py-2 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-2 ${skillSubTab === "assessment"
                      ? "bg-white text-amber-700 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <FileSpreadsheet className="h-4 w-4 text-amber-700" />
                    <span>Skill - Assessment</span>
                  </button>
                </div>

                <div className="text-[11px] font-bold text-slate-500">
                  {skillSubTab === "tasks"
                    ? "Weekly Skill Tasks, Submissions & Evaluation"
                    : "Department-Wise Assessment Template & Score Import"}
                </div>
              </Card>

              {skillSubTab === "assessment" && (
                <SkillAssessmentTab
                  collegeId={mentorCollegeId}
                  mentorClasses={mentorClasses}
                  deptOptions={deptOptions}
                  activeDept={activeDept}
                  onChangeDept={(newDept) => {
                    setTrackerDept(newDept);
                    setTrackerSem("");
                    setTrackerSection("");
                    setTrackerSubject("");
                    const bestMatch = mentorClasses.find(c => c.toLowerCase().includes(newDept.toLowerCase()));
                    if (bestMatch) setTrackerClassGroup(bestMatch);
                  }}
                  semOptions={finalSemOptions}
                  activeSem={activeSem}
                  onChangeSem={(newSem) => {
                    setTrackerSem(newSem);
                    setTrackerSection("");
                    setTrackerSubject("");
                    const semNum = newSem.replace(/\D/g, "");
                    const bestMatch = mentorClasses.find(c =>
                      c.toLowerCase().includes(activeDept.toLowerCase()) &&
                      (c.toLowerCase().includes(`semester ${semNum}`) || c.toLowerCase().includes(`sem ${semNum}`))
                    ) || mentorClasses.find(c => c.toLowerCase().includes(activeDept.toLowerCase()));
                    if (bestMatch) setTrackerClassGroup(bestMatch);
                  }}
                  sectionOptions={trackerSectionOptions}
                  activeSection={effectiveTrackerSection}
                  onChangeSection={(sec) => setTrackerSection(sec)}
                  subjectOptions={subjectOptions}
                  activeSubj={activeSubj}
                  onChangeSubj={(subj) => setTrackerSubject(subj)}
                  activeWeek={trackerWeek}
                  onChangeWeek={(wk) => setTrackerWeek(wk)}
                  classStudents={classStudents}
                  allCampusStudents={trackerCampusStudents}
                  activeClassGroup={activeClassGroup}
                />
              )}

              {skillSubTab === "tasks" && (
                <>
              {/* Interactive 5-Dropdown Selector Bar: Department -> Semester -> Section -> Subject -> Week */}
              <Card className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card font-sans">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 flex-1">
                    {/* 1. Department */}
                    <div className="space-y-1">
                      <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wider block">Department</label>
                      <select
                        value={activeDept}
                        onChange={(e) => {
                          const newDept = e.target.value;
                          setTrackerDept(newDept);
                          setTrackerSem("");
                          setTrackerSection("");
                          setTrackerSubject("");
                          // Sync trackerClassGroup to best matching mentor class group
                          const bestMatch = mentorClasses.find(c => c.toLowerCase().includes(newDept.toLowerCase()));
                          if (bestMatch) setTrackerClassGroup(bestMatch);
                        }}
                        className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
                        aria-label="Department"
                      >
                        {deptOptions.map(d => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </div>

                    {/* 2. Semester */}
                    <div className="space-y-1">
                      <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wider block">Semester</label>
                      <select
                        value={activeSem}
                        onChange={(e) => {
                          const newSem = e.target.value;
                          setTrackerSem(newSem);
                          setTrackerSection("");
                          setTrackerSubject("");
                          // Sync trackerClassGroup to best matching mentor class group
                          const semNum = newSem.replace(/\D/g, "");
                          const bestMatch = mentorClasses.find(c =>
                            c.toLowerCase().includes(activeDept.toLowerCase()) &&
                            (c.toLowerCase().includes(`semester ${semNum}`) || c.toLowerCase().includes(`sem ${semNum}`))
                          ) || mentorClasses.find(c => c.toLowerCase().includes(activeDept.toLowerCase()));
                          if (bestMatch) setTrackerClassGroup(bestMatch);
                        }}
                        className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
                        aria-label="Semester"
                      >
                        {finalSemOptions.map(s => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </div>

                    {/* 3. Section (course + semester aware) */}
                    <div className="space-y-1">
                      <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wider block">Section</label>
                      <select
                        value={effectiveTrackerSection}
                        onChange={(e) => setTrackerSection(e.target.value)}
                        className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
                        aria-label="Section"
                      >
                        <option value="">All Sections</option>
                        {trackerSectionOptions.map(sec => <option key={sec} value={sec}>Section {sec}</option>)}
                      </select>
                    </div>

                    {/* 4. Subject */}
                    <div className="space-y-1">
                      <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wider block">Subject</label>
                      <select
                        value={activeSubj}
                        onChange={(e) => setTrackerSubject(e.target.value)}
                        className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
                        aria-label="Subject"
                      >
                        {subjectOptions.length === 0 ? (
                            <option value="">No skill subjects. Try another dept or semester.</option>
                        ) : (
                          subjectOptions.map((s: string) => <option key={s} value={s}>{s}</option>)
                        )}
                      </select>
                    </div>

                    {/* 4. Week */}
                    <div className="space-y-1">
                      <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wider block">Week</label>
                      <select
                        value={trackerWeek}
                        onChange={(e) => {
                          setTrackerWeek(parseInt(e.target.value, 10));
                        }}
                        className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
                        aria-label="Week"
                      >
                        {Array.from({ length: 15 }, (_, i) => i + 1).map(wk => (
                          <option key={wk} value={wk}>Week {wk}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Export Button */}
                  <div className="flex items-center gap-2 shrink-0 pt-2 lg:pt-0">
                    <Button type="button" variant="outline" className="px-4 py-2.5 rounded-xl text-xs font-bold border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed bg-white shadow-xs h-auto" onClick={exportTrackerData}
                      disabled={classStudents.length === 0}>
                      <Download className="h-4 w-4 text-slate-500" />
                      <span>Export Report</span>
                    </Button>
                  </div>
                </div>
              </Card>

              {/* Task Assignment Feature Card */}
              {(() => {
                const currentTask = weeklyTasks.find(
                  t => t.subject.toLowerCase().trim() === activeSubj.toLowerCase().trim() &&
                    t.week_number === trackerWeek &&
                    (isCohortMatching(t.class_group, activeClassGroup, coursesList, subjectsList) ||
                      t.class_group === trackerClassGroup)
                );

                return (
                  <div className="bg-gradient-to-r from-amber-500/5 via-emerald-500/5 to-transparent border border-amber-200 rounded-xl p-5 shadow-xs space-y-3 font-sans">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/50 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-700">
                          <BookOpen className="h-4 w-4" />
                        </div>
                        <div>
                          <h2 className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-2">
                            Week {trackerWeek} Task Assignment
                            {trackerWeek % 2 === 0 ? (
                              <span className="px-2 py-0.5 bg-rose-100 text-rose-700 rounded-md text-xs font-extrabold tracking-wide border border-rose-200">
                                BI-WEEKLY VIVA &amp; ASSESSMENT
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded-md text-xs font-extrabold tracking-wide border border-emerald-200">
                                REGULAR TASK
                              </span>
                            )}
                          </h2>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {currentTask ? (
                          <>
                            <button
                              onClick={() => {
                                const { dateFrom, dateTo } = getDefaultSkillTaskDateRange(currentTask);
                                setTrackerTaskName(currentTask.task_name || "");
                                setTrackerTaskPdf(currentTask.task_pdf_url || "");
                                setTrackerTaskDateFrom(dateFrom);
                                setTrackerTaskDateTo(dateTo);
                                setEditingTask(true);
                              }}
                              className="px-3.5 py-1.5 rounded-xl text-xs font-bold border border-slate-200 hover:bg-slate-50 text-slate-700 bg-white shadow-xs flex items-center gap-1.5 cursor-pointer transition shrink-0"
                            >
                              <BookOpen className="h-3.5 w-3.5 text-amber-700" />
                              <span>Edit Task</span>
                            </button>

                            <button
                              disabled={deletingWeeklyTask}
                              onClick={async () => {
                                if (deletingWeeklyTask) return;
                                const confirmed = await showConfirm({
                                  title: `Delete Week ${trackerWeek} Task?`,
                                  message: `Are you sure you want to delete the task "${currentTask.task_name}" for ${activeSubj} (Week ${trackerWeek})? This will remove the task assignment and student tracker data for this week.`,
                                  confirmLabel: "Delete Task",
                                  cancelLabel: "Cancel",
                                  danger: true
                                });
                                if (!confirmed) return;

                                setDeletingWeeklyTask(true);
                                try {
                                  const res = await deleteWeeklyTask(currentTask.class_group, activeSubj, trackerWeek);
                                  if (res.success) {
                                    toast(`Week ${trackerWeek} task deleted successfully.`, "success");
                                  } else {
                                    toast(res.message || "Failed to delete task.", "error");
                                  }
                                } finally {
                                  setDeletingWeeklyTask(false);
                                }
                              }}
                              className="px-3.5 py-1.5 rounded-xl text-xs font-bold border border-rose-200 hover:bg-rose-50 text-rose-700 bg-white shadow-xs flex items-center gap-1.5 cursor-pointer transition shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="h-3.5 w-3.5 text-rose-700" />
                              <span>Delete Task</span>
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => {
                              const { dateFrom, dateTo } = getDefaultSkillTaskDateRange(null);
                              setTrackerTaskName("");
                              setTrackerTaskPdf("");
                              setTrackerTaskDateFrom(dateFrom);
                              setTrackerTaskDateTo(dateTo);
                              setEditingTask(true);
                            }}
                            className="btn-gradient px-4 py-2 rounded-xl text-xs font-bold text-white shadow-sm flex items-center gap-1.5 cursor-pointer transition shrink-0"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Assign Task</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {currentTask ? (
                      <div className="bg-white border border-slate-100 p-4 rounded-xl flex flex-col md:flex-row justify-between md:items-center gap-4 shadow-card">
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 bg-amber-50 text-amber-800 text-xs font-extrabold font-mono rounded border border-amber-200">
                              Week {trackerWeek}
                            </span>
                            <div className="text-sm font-extrabold text-slate-900 leading-snug">
                              {currentTask.task_name}
                            </div>
                          </div>
                          {currentTask.task_pdf_url ? (
                            <a
                              href={currentTask.task_pdf_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1 rounded-lg hover:bg-amber-100 transition-colors"
                            >
                              <FileText className="h-3.5 w-3.5 text-amber-700" />
                              <span>View Reference Document</span>
                            </a>
                          ) : (
                            <span className="text-xs text-slate-500 italic block">No reference document attached</span>
                          )}
                        </div>

                        <div className="flex flex-col md:items-end text-xs text-slate-500 font-medium gap-1 shrink-0 border-t md:border-t-0 pt-2 md:pt-0 border-slate-100">
                          {(() => {
                            const taskWindow = resolveSkillTaskWindow(currentTask);
                            const nowMs = getServerTimestamp();
                            const isUpcoming = taskWindow.hasExplicitFrom && nowMs < taskWindow.startEpoch;
                            const isExpired = isPastServerDeadline(taskWindow.deadlineEpoch);
                            return (
                              <>
                                <div className="flex items-center gap-1">
                                  <span className="text-slate-500 font-semibold">Date From:</span>
                                  <span className="font-bold text-slate-700">{taskWindow.assignedDateObj.toLocaleDateString()}</span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <span className="text-slate-500 font-semibold">Date To (Deadline):</span>
                                  <span className={`font-extrabold ${isExpired ? "text-rose-700" : isUpcoming ? "text-amber-700" : "text-emerald-700"}`}>
                                    {taskWindow.deadlineDateObj.toLocaleDateString()}
                                    {isExpired ? " (Expired)" : isUpcoming ? " (Upcoming)" : ""}
                                  </span>
                                </div>
                              </>
                            );
                          })()}
                        </div>
                      </div>
                    ) : (
                      <div className="text-center py-6 bg-white/60 border border-dashed border-amber-200 rounded-xl flex flex-col items-center justify-center gap-2">
                        <p className="text-xs text-slate-500 font-medium">No tasks for Week {trackerWeek} in {activeSubj}.</p>
                        <button
                          onClick={() => {
                            const { dateFrom, dateTo } = getDefaultSkillTaskDateRange(null);
                            setTrackerTaskName("");
                            setTrackerTaskPdf("");
                            setTrackerTaskDateFrom(dateFrom);
                            setTrackerTaskDateTo(dateTo);
                            setEditingTask(true);
                          }}
                          className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white border border-white/10 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm transition"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Assign Week {trackerWeek} Task</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Student Submissions & Evaluation */}
              <Card className="bg-white border border-slate-100 rounded-2xl p-6 shadow-card space-y-5">
                {/* Student Submissions Header */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-slate-700">
                      <ClipboardList className="h-4 w-4 text-white" />
                    </div>
                    <h2 className="text-xs font-black text-slate-800 uppercase tracking-widest">
                      Student Submissions &amp; Evaluation
                    </h2>
                  </div>
                  {(() => {
                    // Use pre-computed memoized tracker stats — no inline nested loops
                    const stats = memoizedTrackerStats;
                    if (!stats || stats.totalStudents === 0) return null;
                    const { overallPct, avgScore, assignedWeeksCount, currentWeekSubmittedCount, totalStudents } = stats;

                    return (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-bold">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="bg-amber-50 text-amber-800 px-3 py-1.5 rounded-full border border-amber-200 flex items-center gap-1.5">
                            <Sparkles className="h-3 w-3 text-amber-600" />
                            <span>15-Wk Completion: <strong className="text-slate-900">{overallPct}%</strong></span>
                          </span>
                          <span className="bg-emerald-50 text-emerald-700 px-3 py-1.5 rounded-full border border-emerald-200">
                            Avg Marks: <strong className="text-emerald-900">{avgScore} / 10</strong>
                          </span>
                          <span className="bg-amber-50 text-amber-700 px-3 py-1.5 rounded-full border border-amber-200">
                            Tasks Assigned: <strong className="text-amber-900">{assignedWeeksCount} / 15 Weeks</strong>
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="bg-emerald-100 text-emerald-700 px-3 py-1.5 rounded-full border border-emerald-200">
                            W{trackerWeek} Submitted: {currentWeekSubmittedCount} / {totalStudents}
                          </span>
                          <span className="bg-rose-100 text-rose-700 px-3 py-1.5 rounded-full border border-rose-200">
                            Not Submitted: {totalStudents - currentWeekSubmittedCount}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                {(() => {
                  const classStudents = memoizedTrackerClassStudents;
                  const assignedWeeksCount = Array.from({ length: 15 }, (_, i) => i + 1).filter(wk =>
                    weeklyTasks.some(t => isCohortMatching(t.class_group, activeClassGroup, coursesList, subjectsList) && t.subject.toLowerCase().trim() === activeSubj.toLowerCase().trim() && t.week_number === wk)
                  ).length;

                  if (classStudents.length === 0) {
                    if (isDataLoading) {
                      return (
                        <div className="text-center py-8 flex flex-col items-center justify-center gap-2">
                          <Loader2 className="h-5 w-5 text-amber-600 animate-spin" />
                          <p className="text-xs text-slate-500 font-medium">Loading students for &ldquo;{activeClassGroup}&rdquo;&hellip;</p>
                        </div>
                      );
                    }
                    return (
                      <div className="text-center py-8">
                        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-slate-50 mb-2">
                          <Users className="h-6 w-6 text-slate-300" />
                        </div>
                        <p className="text-xs text-slate-500 italic">No students registered in class &ldquo;{activeClassGroup}&rdquo;.</p>
                      </div>
                    );
                  }

                  // 1. Filter the classStudents based on deferredTrackerSearch and trackerStatusFilter
                  const qTracker = (deferredTrackerSearch || "").toLowerCase().trim();
                  const filteredClassStudents = classStudents.filter(student => {
                    const matchesSearch = !qTracker || student.name.toLowerCase().includes(qTracker) ||
                      student.id.toLowerCase().includes(qTracker);

                    const entry = studentTracker.find(
                      e => e.student_id === student.id &&
                        e.subject.toLowerCase().trim() === activeSubj.toLowerCase().trim() &&
                        e.week_number === trackerWeek
                    );

                    const isSubmitted = !!entry?.submission_url;

                    if (trackerStatusFilter === "submitted") return matchesSearch && isSubmitted;
                    if (trackerStatusFilter === "not_submitted") return matchesSearch && !isSubmitted;
                    return matchesSearch;
                  });

                  // Paginate filtered students
                  const totalItems = filteredClassStudents.length;
                  const totalPages = trackerPageSize === -1 ? 1 : Math.ceil(totalItems / trackerPageSize);
                  const validPage = Math.min(Math.max(1, trackerPage), totalPages || 1);

                  const paginatedStudents = trackerPageSize === -1
                    ? filteredClassStudents
                    : filteredClassStudents.slice((validPage - 1) * trackerPageSize, validPage * trackerPageSize);



                  return (
                    <div className="space-y-4">
                      {/* Filters Header Bar */}
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50 p-3 sm:p-4 rounded-xl border border-slate-100">
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="relative w-full sm:w-auto">
                            <input
                              type="text"
                              value={trackerSearchTerm}
                              onChange={(e) => setTrackerSearchTerm(e.target.value)}
                              placeholder="Search by student name or roll..."
                              className="pl-4 pr-4 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 w-full sm:w-64 bg-white font-medium text-slate-800"
                            />
                          </div>
                          <select aria-label="Submission status filter"
                            value={trackerStatusFilter}
                            onChange={(e) => setTrackerStatusFilter(e.target.value)}
                            className="w-full sm:w-auto px-3.5 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 bg-white font-bold text-slate-700 cursor-pointer"
                          >
                            <option value="all">All Statuses</option>
                            <option value="submitted">Submitted</option>
                            <option value="not_submitted">Not Submitted</option>
                          </select>
                        </div>

                        <div className="text-xs text-slate-500 font-extrabold uppercase tracking-wider sm:text-right">
                          Showing {paginatedStudents.length} of {filteredClassStudents.length} Filtered ({classStudents.length} Total)
                        </div>
                      </div>

                      <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-xs bg-white">
                        <table className="w-full border-collapse text-left text-xs font-semibold min-w-[1180px]">
                          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-xs whitespace-nowrap">
                              <th className="sticky top-0 z-20 bg-slate-50 p-4 w-[50px] text-center border-r border-slate-100/60">S.No</th>
                              <th className="sticky top-0 z-20 bg-slate-50 p-4 border-r border-slate-100/60 min-w-[180px]">Student Name / Roll</th>
                              <th className="sticky top-0 z-20 bg-slate-50 p-4 border-r border-slate-100/60 min-w-[260px]">15-Week Progress Matrix</th>
                              <th className="sticky top-0 z-20 bg-slate-50 p-4 border-r border-slate-100/60 w-[130px]">W{trackerWeek} Status</th>
                              <th className="sticky top-0 z-20 bg-slate-50 p-4 text-center border-r border-slate-100/60 w-[130px]">Submission Link</th>
                              <th className="sticky top-0 z-20 bg-slate-50 p-4 text-center border-r border-slate-100/60 w-[110px]">Marks (0-10)</th>
                              <th className="sticky top-0 z-20 bg-slate-50 p-4 border-r border-slate-100/60 min-w-[210px]">Remarks / Feedback</th>
                              <th className="sticky top-0 z-20 bg-slate-50 p-4 text-center w-[90px]">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white text-slate-700">
                            {paginatedStudents.map((student, idx) => {
                              const absoluteIdx = trackerPageSize === -1 ? idx : (validPage - 1) * trackerPageSize + idx;
                              const entry = studentTracker.find(
                                e => e.student_id === student.id &&
                                  e.subject.toLowerCase().trim() === activeSubj.toLowerCase().trim() &&
                                  e.week_number === trackerWeek
                              );

                              const currentMarks = entry?.marks !== undefined && entry?.marks !== null ? entry.marks : "";
                              const currentFeedback = entry?.viva_assessment || "";
                              const currentUrl = entry?.submission_url || "";
                              const status = saveStatusMap[student.id] || "idle";

                              return (
                                <tr key={`${student.id}_wk${trackerWeek}`} className="hover:bg-slate-50/50 transition-colors">
                                  <td className="p-4 text-center font-bold text-slate-500 border-r border-slate-100/60">
                                    {absoluteIdx + 1}
                                  </td>
                                  <td className="p-4 border-r border-slate-100/60">
                                    <div className="font-bold text-slate-800">{student.name}</div>
                                    <div className="text-xs text-slate-500 font-mono mt-0.5">{student.id}</div>
                                    {(() => {
                                      const { lc, hr } = getStudentCodingStats(student);
                                      return (
                                        <div className="flex items-center gap-1 mt-1 flex-wrap">
                                          {lc && (
                                            <span
                                              className="px-1.5 py-0.2 rounded bg-amber-50 text-amber-900 border border-amber-200 text-xs font-black"
                                              title={`LeetCode solved (${lc.solvedTotal}: E${lc.solvedEasy}/M${lc.solvedMedium}/H${lc.solvedHard})`}
                                            >
                                              LC: {lc.solvedTotal}
                                            </span>
                                          )}
                                          {hr && (
                                            <span
                                              className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-black"
                                              title={`HackerRank (${hr.rank ? `Rank #${hr.rank}` : `${hr.solved} Solved`})`}
                                            >
                                              HR: {hr.rank ? `#${hr.rank}` : `${hr.solved}`}
                                            </span>
                                          )}
                                          {!lc && !hr && (
                                            <span
                                              className="px-1.5 py-0.2 rounded bg-slate-50 text-slate-500 border border-slate-200 text-xs font-bold"
                                              title="No LeetCode or HackerRank data"
                                            >
                                              Coding
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })()}
                                  </td>
                                  <td className="p-3 border-r border-slate-100/60">
                                    {(() => {
                                      let studentSubmittedWeeks = 0;
                                      let studentGradedWeeks = 0;

                                      const dots = Array.from({ length: 15 }, (_, i) => i + 1).map(wk => {
                                        const isAssigned = weeklyTasks.some(
                                          t => isCohortMatching(t.class_group, activeClassGroup, coursesList, subjectsList) && t.subject.toLowerCase().trim() === activeSubj.toLowerCase().trim() && t.week_number === wk
                                        );
                                        const stEntry = studentTracker.find(
                                          e => e.student_id === student.id &&
                                            e.subject.toLowerCase().trim() === activeSubj.toLowerCase().trim() &&
                                            e.week_number === wk
                                        );
                                        const isSubmitted = !!stEntry?.submission_url;
                                        const isGraded = stEntry?.marks !== undefined && stEntry?.marks !== null;

                                        if (isSubmitted) studentSubmittedWeeks++;
                                        if (isGraded) studentGradedWeeks++;

                                        let colorClass = "bg-slate-100 text-slate-500 hover:bg-slate-200";
                                        if (isGraded) colorClass = "bg-slate-900 text-white font-bold shadow-xs";
                                        else if (isSubmitted) colorClass = "bg-emerald-500 text-white font-bold shadow-xs";
                                        else if (isAssigned) colorClass = "bg-rose-100 text-rose-700 font-bold border border-rose-200";

                                        const isCurrent = trackerWeek === wk;

                                        return (
                                          <button
                                            key={wk}
                                            type="button"
                                            onClick={() => {
                                              setTrackerWeek(wk);
                                            }}
                                            title={`Week ${wk}: ${isSubmitted ? (isGraded ? `Graded (${stEntry?.marks}/10)` : "Submitted") : isAssigned ? "Pending Submission" : "Unassigned"} - Tap to view`}
                                            className={`h-6 w-6 rounded-md text-xs font-black transition flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${colorClass} ${isCurrent ? "ring-2 ring-amber-500 scale-110 z-10 shadow-sm" : ""
                                              }`}
                                          >
                                            {wk}
                                          </button>
                                        );
                                      });

                                      const completionPct = assignedWeeksCount > 0 ? Math.round((studentSubmittedWeeks / assignedWeeksCount) * 100) : 0;

                                      return (
                                        <div className="space-y-1.5 min-w-[220px]">
                                          <div className="flex items-center justify-between text-xs">
                                            <span className="font-extrabold text-slate-700">{studentSubmittedWeeks} / {assignedWeeksCount || 15} Wks ({completionPct}%)</span>
                                            {studentGradedWeeks > 0 && (
                                              <span className="text-xs font-black text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                                {studentGradedWeeks} Graded
                                              </span>
                                            )}
                                          </div>
                                          <Progress value={Math.min(100, completionPct)} variant="gradient" size="sm" />
                                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                            {dots}
                                          </div>
                                        </div>
                                      );
                                    })()}
                                  </td>
                                  <td className="p-4 border-r border-slate-100/60">
                                    <div className="flex items-center gap-2">
                                      {currentUrl ? (
                                        <span className="text-xs font-black uppercase text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-1 rounded-md">
                                          Submitted
                                        </span>
                                      ) : (
                                        <span className="text-xs font-black uppercase text-rose-700 bg-rose-50 border border-rose-200/80 px-2 py-1 rounded-md">
                                          Not Submitted
                                        </span>
                                      )}

                                      {/* Sync Status Icon */}
                                      {status === "saving" && (
                                        <span className="w-3.5 h-3.5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin"></span>
                                      )}
                                      {status === "saved" && (
                                        <CheckCircle className="h-4 w-4 text-emerald-700" />
                                      )}
                                      {status === "error" && (
                                        <AlertCircle className="h-4 w-4 text-rose-600" />
                                      )}
                                    </div>
                                  </td>
                                  <td className="p-4 text-center border-r border-slate-100/60 font-semibold">
                                    {currentUrl ? (
                                      <a
                                        href={currentUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center justify-center gap-1 text-xs font-bold text-amber-700 hover:text-amber-800 hover:underline"
                                      >
                                        <BookOpen className="h-3.5 w-3.5" />
                                        <span>View Work</span>
                                      </a>
                                    ) : (
                                      <span className="text-slate-300 text-xs">—</span>
                                    )}
                                  </td>
                                  <td className="p-3 text-center border-r border-slate-100/60">
                                    <div className="flex items-center justify-center">
                                      <input
                                        type="number"
                                        min="0"
                                        max="10"
                                        step="0.5"
                                        value={skillMarksDraft[student.id] !== undefined ? skillMarksDraft[student.id] : (currentMarks !== "" ? String(currentMarks) : "")}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          setSkillMarksDraft(prev => ({ ...prev, [student.id]: val }));
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") {
                                            e.preventDefault();
                                            saveSkillMarkRow(student.id, student.classGroup || activeClassGroup, activeSubj, trackerWeek, currentMarks);
                                          }
                                        }}
                                        placeholder="—"
                                        disabled={!currentUrl || (currentMarks !== "" && skillMarksDraft[student.id] === undefined)}
                                        className="w-16 text-center text-xs font-bold px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 shadow-2xs disabled:bg-slate-50 disabled:text-slate-500"
                                        aria-label="Marks (0-10)"
                                      />
                                    </div>
                                    {!currentUrl && (
                                      <span className="block text-xs text-slate-500 mt-0.5">Pending work</span>
                                    )}
                                  </td>
                                  <td className="p-3 border-r border-slate-100/60">
                                    <input
                                      type="text"
                                      value={skillRemarksDraft[student.id] !== undefined ? skillRemarksDraft[student.id] : currentFeedback}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setSkillRemarksDraft(prev => ({ ...prev, [student.id]: val }));
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          saveSkillMarkRow(student.id, student.classGroup || activeClassGroup, activeSubj, trackerWeek, currentMarks);
                                        }
                                      }}
                                      placeholder="Add remark for student..."
                                      className="w-full text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 shadow-2xs"
                                      aria-label="Remarks / Feedback"
                                    />
                                  </td>
                                  <td className="p-3 text-center">
                                    {(() => {
                                      const hasMarksDraft = currentMarks === "" && skillMarksDraft[student.id] !== undefined && skillMarksDraft[student.id] !== "";
                                      const hasRemarksDraft = skillRemarksDraft[student.id] !== undefined;
                                      const hasDraft = hasMarksDraft || hasRemarksDraft;
                                      const hasSaved = currentMarks !== "" || currentFeedback.trim() !== "";
                                      if (hasSaved && !hasDraft) {
                                        return (
                                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-md border border-emerald-200">
                                            <CheckCircle className="w-3.5 h-3.5" />
                                            <span>Saved</span>
                                          </span>
                                        );
                                      }
                                      return (
                                        <button
                                          type="button"
                                          disabled={!hasDraft || status === "saving"}
                                          onClick={() => saveSkillMarkRow(student.id, student.classGroup || activeClassGroup, activeSubj, trackerWeek, currentMarks)}
                                          className="inline-flex items-center justify-center gap-1 h-8 px-3 rounded-lg text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs transition active:scale-95 cursor-pointer"
                                        >
                                          {status === "saving" ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                          ) : (
                                            <span>Save</span>
                                          )}
                                        </button>
                                      );
                                    })()}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Pagination Bar */}
                      <div className="pt-3 border-t border-slate-100">
                        <Pagination
                          currentPage={validPage}
                          totalItems={totalItems}
                          pageSize={trackerPageSize <= 0 ? 50 : trackerPageSize}
                          pageSizeOptions={[10, 25, 50, 100]}
                          onPageChange={setTrackerPage}
                          onPageSizeChange={(newSize) => {
                            setTrackerPageSize(newSize);
                            setTrackerPage(1);
                          }}
                        />
                      </div>
                    </div>
                  );
                })()}
              </Card>

              {/* Assign / Edit Task Modal — rendered outside the students empty-state return so it always opens */}
              {editingTask && (
                        <Dialog
                          open={editingTask}
                          onOpenChange={(next) => { if (!next && !isSavingTask) setEditingTask(false); }}
                          ariaLabel={currentTask ? "Edit assignment details" : "Assign new task"}
                          overlayClassName="bg-slate-950/60 backdrop-blur-sm p-4"
                          panelClassName="bg-white rounded-2xl border border-slate-200 shadow-card max-w-2xl overflow-hidden flex flex-col max-h-[90vh] p-6 space-y-0"
                        >
                          <div className="flex justify-between items-center px-6 py-4 border-b border-slate-100 bg-slate-50">
                            <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                              <BookOpen className="h-5 w-5 text-amber-700" />
                              <span>{currentTask ? "Edit Assignment Details" : "Assign New Task"}</span>
                            </h3>
                            <button
                              type="button"
                              disabled={isSavingTask}
                              onClick={() => setEditingTask(false)}
                              aria-label="Close task form"
                              className="p-1 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer text-slate-500 hover:text-slate-800 disabled:opacity-50"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>

                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              if (isSavingTask) return;
                              if (!trackerTaskName.trim()) {
                                toast("Task name is required.", "warning");
                                return;
                              }
                              if (!trackerTaskDateFrom || !trackerTaskDateTo) {
                                toast("Select both Date From and Date To.", "warning");
                                return;
                              }
                              if (trackerTaskDateTo < trackerTaskDateFrom) {
                                toast("Date To must be on or after Date From.", "warning");
                                return;
                              }
                              setIsSavingTask(true);
                              try {
                                const res = await assignWeeklyTask({
                                  classGroup: activeClassGroup,
                                  subject: activeSubj,
                                  weekNumber: trackerWeek,
                                  taskName: trackerTaskName,
                                  taskPdfUrl: trackerTaskPdf || undefined,
                                  dateFrom: trackerTaskDateFrom,
                                  dateTo: trackerTaskDateTo,
                                  mentorId: currentMentor?.id || ""
                                });
                                if (res.success) {
                                  setEditingTask(false);
                                  toast(currentTask ? "Task updated successfully!" : "Task assigned successfully!", "success");
                                } else {
                                  toast(res.message || "Failed to save task.", "error");
                                }
                              } catch (err: any) {
                                toast(err?.message || "Failed to save task.", "error");
                              } finally {
                                setIsSavingTask(false);
                              }
                            }}
                            className="min-h-0 flex-1 overflow-y-auto overscroll-auto p-6 space-y-5"
                          >
                            <div className="space-y-4">
                              {/* Interactive Selectors in Modal - Synced directly with main filters */}
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                <div className="space-y-1">
                                  <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wide block">Department &amp; Semester</label>
                                  <select
                                    value={activeDept}
                                    onChange={(e) => {
                                      setTrackerDept(e.target.value);
                                      setTrackerSem("");
                                      setTrackerSubject("");
                                    }}
                                    className="w-full text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 bg-white text-slate-800 cursor-pointer truncate"
                                    aria-label="Department &amp; Semester"
                                  >
                                    {deptOptions.map(d => <option key={d} value={d}>{d} — {activeSem}</option>)}
                                  </select>
                                </div>
                                <div className="space-y-1">
                                  <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wide block">Subject *</label>
                                  <select
                                    value={activeSubj}
                                    onChange={(e) => setTrackerSubject(e.target.value)}
                                    className="w-full text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 bg-white text-slate-800 cursor-pointer truncate"
                                    aria-label="Subject"
                                  >
                                    {subjectOptions.length === 0 ? (
                            <option value="">No skill subjects. Try another dept or semester.</option>
                        ) : (
                          subjectOptions.map((s: string) => <option key={s} value={s}>{s}</option>)
                        )}
                                  </select>
                                </div>
                                <div className="space-y-1">
                                  <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wide block">Week *</label>
                                  <select
                                    value={trackerWeek}
                                    onChange={(e) => setTrackerWeek(parseInt(e.target.value, 10))}
                                    className="w-full text-xs font-bold px-3 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 bg-white text-slate-800 cursor-pointer"
                                    aria-label="Week"
                                  >
                                    {Array.from({ length: 15 }, (_, i) => i + 1).map(wk => (
                                      <option key={wk} value={wk}>Week {wk}</option>
                                    ))}
                                  </select>
                                </div>
                              </div>

                              <div className="space-y-1.5">
                                <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wide block">
                                  Task Name / Description *
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={trackerTaskName}
                                  onChange={(e) => setTrackerTaskName(e.target.value)}
                                  placeholder="e.g. Experiment 1: SQL Join Operations"
                                  className="w-full text-xs font-semibold px-4 py-3 rounded-xl border border-slate-200 inset-shadow-well focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 bg-sunken text-slate-800"
                                  aria-label="Task Name / Description"
                                />
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                  <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wide block">
                                    Date From *
                                  </label>
                                  <input
                                    type="date"
                                    required
                                    value={trackerTaskDateFrom}
                                    onChange={(e) => {
                                      const nextFrom = e.target.value;
                                      setTrackerTaskDateFrom(nextFrom);
                                      if (nextFrom && trackerTaskDateTo && nextFrom > trackerTaskDateTo) {
                                        setTrackerTaskDateTo(nextFrom);
                                      }
                                    }}
                                    className="w-full text-xs font-bold px-3.5 py-2.5 rounded-xl border border-slate-200 inset-shadow-well focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 bg-sunken text-slate-800 cursor-pointer"
                                    aria-label="Date From"
                                  />
                                </div>
                                <div className="space-y-1.5">
                                  <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wide block">
                                    Date To *
                                  </label>
                                  <input
                                    type="date"
                                    required
                                    min={trackerTaskDateFrom || undefined}
                                    value={trackerTaskDateTo}
                                    onChange={(e) => setTrackerTaskDateTo(e.target.value)}
                                    className="w-full text-xs font-bold px-3.5 py-2.5 rounded-xl border border-slate-200 inset-shadow-well focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 bg-sunken text-slate-800 cursor-pointer"
                                    aria-label="Date To"
                                  />
                                </div>
                              </div>

                              <div className="space-y-2">
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setTrackerUploadType("url")}
                                    className={`flex-1 py-2.5 text-xs font-bold rounded-xl border transition cursor-pointer ${trackerUploadType === "url" ? "bg-slate-900 text-white border-slate-900 shadow-xs" : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                                  >
                                    URL Link
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setTrackerUploadType("file")}
                                    className={`flex-1 py-2.5 text-xs font-bold rounded-xl border transition cursor-pointer ${trackerUploadType === "file" ? "bg-slate-900 text-white border-slate-900 shadow-xs" : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                                  >
                                    Upload File
                                  </button>
                                </div>

                                {trackerUploadType === "url" ? (
                                  <div className="space-y-1.5 mt-2">
                                    <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wide block">
                                      Reference PDF URL / Drive Link
                                    </label>
                                    <input
                                      type="url"
                                      value={trackerTaskPdf}
                                      onChange={(e) => setTrackerTaskPdf(e.target.value)}
                                      placeholder="e.g. https://drive.google.com/..."
                                      className="w-full text-xs font-semibold px-4 py-3 rounded-xl border border-slate-200 inset-shadow-well focus:bg-white focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 bg-sunken text-slate-800"
                                      aria-label="Reference PDF URL / Drive Link"
                                    />
                                  </div>
                                ) : (
                                  <div className="space-y-1.5 mt-2">
                                    <label className="text-xs text-slate-500 font-extrabold uppercase tracking-wide block">
                                      Choose Reference File
                                    </label>
                                    <label className="flex flex-col items-center justify-center w-full h-24 border-2 border-slate-300 border-dashed rounded-xl cursor-pointer bg-slate-50 hover:bg-slate-100 hover:border-amber-500/40 transition">
                                      <div className="flex flex-col items-center justify-center pt-5 pb-6">
                                        <Upload className="w-5 h-5 mb-1 text-slate-500" />
                                        <p className="text-xs text-slate-500 font-medium">Tap to upload or drop</p>
                                        <p className="text-xs text-slate-500 font-semibold mt-0.5">PDF, DOCX (MAX. 10MB)</p>
                                      </div>
                                      <input type="file" className="hidden" accept=".pdf,.docx,.doc,.pptx" onChange={(e) => {
                                        if (e.target.files && e.target.files[0]) {
                                          toast("File selected: " + e.target.files[0].name, "success");
                                          setTrackerTaskPdf(e.target.files[0].name);
                                        }
                                      }} />
                                    </label>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="p-3 bg-slate-50 border border-slate-100 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 font-medium">
                              <span>
                                Window:{" "}
                                <strong className="font-extrabold text-slate-900">
                                  {trackerTaskDateFrom || "—"} to {trackerTaskDateTo || "—"}
                                </strong>
                                {countInclusiveTaskDays(trackerTaskDateFrom, trackerTaskDateTo) > 0 && (
                                  <span className="ml-1.5 text-slate-500">
                                    ({countInclusiveTaskDays(trackerTaskDateFrom, trackerTaskDateTo)}{" "}
                                    {countInclusiveTaskDays(trackerTaskDateFrom, trackerTaskDateTo) === 1 ? "day" : "days"})
                                  </span>
                                )}
                              </span>
                              <span className="px-2 py-0.5 bg-slate-200/80 text-slate-700 font-bold rounded-lg uppercase tracking-wider text-xs">
                                {trackerWeek % 2 === 0 ? "ASSESSMENT WEEK" : "REGULAR WEEK"}
                              </span>
                            </div>

                            <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
                              <button
                                type="button"
                                disabled={isSavingTask}
                                onClick={() => setEditingTask(false)}
                                className="px-4 py-2 hover:bg-slate-100 text-slate-700 rounded-xl transition font-bold cursor-pointer text-xs disabled:opacity-50"
                              >
                                Cancel
                              </button>
                              <LoadingButton type="submit" isLoading={isSavingTask} loadingText="Saving..." variant="brand" className="btn-gradient px-5 py-2 text-white rounded-xl shadow-sm transition font-bold text-xs flex items-center gap-1.5 h-auto border-0" disabled={isSavingTask}>
                                <BookOpen className="h-3.5 w-3.5" />
                                <span>Save Task</span>
                              </LoadingButton>
                            </div>
                          </form>
                        </Dialog>
              )}
                </>
              )}
            </div>
          );
        })()}
    </>
  );
};
