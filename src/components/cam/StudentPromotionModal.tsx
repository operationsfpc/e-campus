"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarDays, GraduationCap, Loader2, ShieldAlert, Users, X } from "lucide-react";
import { isActiveStudentStatus } from "@/lib/studentStatus";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/context/ToastContext";
import type { Course, SemesterDateConfig, Student } from "@/context/AppContext";
import {
  buildCanonicalCohortGroup,
  getAvailableSectionsForCourse,
  getExplicitSemesterNumber,
  matchCanonicalCourse,
  resolveRecordSection,
  toSemesterNumber,
} from "@/lib/utils";

interface StudentPromotionModalProps {
  isOpen: boolean;
  onClose: () => void;
  collegeId: string;
  collegeName: string;
  courses: Course[];
  students: Student[];
  semesterDates: SemesterDateConfig[];
  initialCourseId?: string;
  initialFromSemester?: number;
  onPromoted: () => Promise<void> | void;
}

function getStudentSemesterNum(student: Student): number {
  // Only an explicitly known semester qualifies a student for a promotion
  // batch; unknown (0) is excluded everywhere rather than filed as Sem 1.
  const explicit = toSemesterNumber(student.semester) || getExplicitSemesterNumber(student.classGroup);
  return explicit >= 1 && explicit <= 10 ? explicit : 0;
}

export const StudentPromotionModal: React.FC<StudentPromotionModalProps> = ({
  isOpen,
  onClose,
  collegeId,
  collegeName,
  courses,
  students,
  semesterDates,
  initialCourseId,
  initialFromSemester,
  onPromoted,
}) => {
  const { toast } = useToast();

  const [selectedCourseId, setSelectedCourseId] = useState<string>("");
  const [fromSemester, setFromSemester] = useState<number>(1);
  const [targetSemester, setTargetSemester] = useState<number | "GRADUATED">(2);
  const [sectionFilter, setSectionFilter] = useState<string>("all");
  const [academicYear, setAcademicYear] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeStudents = useMemo(
    () =>
      (students || []).filter(
        (s) =>
          (!collegeId || collegeId === "all" || s.college_id === collegeId) &&
          isActiveStudentStatus(s.status)
      ),
    [students, collegeId]
  );

  // Initialize when opened
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const defaultCourse =
      (initialCourseId ? courses.find((c) => c.id === initialCourseId) : null) ||
      courses[0] ||
      null;
    const cId = defaultCourse?.id || "";
    setSelectedCourseId(cId);

    const maxSem = Math.min(Math.max(Number(defaultCourse?.years || 3), 1), 5) * 2;
    const startSem = initialFromSemester && initialFromSemester >= 1 && initialFromSemester <= maxSem
      ? initialFromSemester
      : 1;
    setFromSemester(startSem);
    setTargetSemester(startSem >= maxSem ? "GRADUATED" : startSem + 1);
    setSectionFilter("all");
  }, [isOpen, initialCourseId, initialFromSemester, courses]);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) || courses[0] || null,
    [courses, selectedCourseId]
  );
  const maxSemesters = Math.min(Math.max(Number(selectedCourse?.years || 3), 1), 5) * 2;

  // Keep targetSemester aligned when source semester / course changes
  useEffect(() => {
    setTargetSemester(fromSemester >= maxSemesters ? "GRADUATED" : fromSemester + 1);
    setSectionFilter("all");
  }, [fromSemester, maxSemesters, selectedCourseId]);

  // All active students belonging to selected course
  const courseStudents = useMemo(() => {
    if (!selectedCourse) return [];
    const cNameLower = selectedCourse.name.trim().toLowerCase();
    return activeStudents.filter((s) => {
      const matched = matchCanonicalCourse(s.department || s.classGroup || "", [selectedCourse]);
      return (
        matched !== null ||
        (s.department || "").trim().toLowerCase() === cNameLower
      );
    });
  }, [activeStudents, selectedCourse]);

  // Semester counts for the source dropdown
  const semesterCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (let sem = 1; sem <= maxSemesters; sem++) counts.set(sem, 0);
    for (const s of courseStudents) {
      const semNum = getStudentSemesterNum(s);
      counts.set(semNum, (counts.get(semNum) || 0) + 1);
    }
    return counts;
  }, [courseStudents, maxSemesters]);

  const availableSections = useMemo(() => {
    if (!selectedCourse) return [];
    return getAvailableSectionsForCourse(
      selectedCourse,
      courseStudents,
      `Semester ${fromSemester}`
    );
  }, [selectedCourse, courseStudents, fromSemester]);

  const eligibleStudents = useMemo(() => {
    return courseStudents.filter((s) => {
      if (getStudentSemesterNum(s) !== fromSemester) return false;
      if (sectionFilter !== "all" && resolveRecordSection(s) !== sectionFilter) return false;
      return true;
    });
  }, [courseStudents, fromSemester, sectionFilter]);

  // Auto-select all eligible students when source cohort/section changes
  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds(new Set(eligibleStudents.map((s) => s.id)));
  }, [isOpen, eligibleStudents]);

  // Configured term dates from semester_date_configs
  const fromDateConfig = useMemo(() => {
    if (!selectedCourse) return null;
    const matches = (semesterDates || [])
      .filter((sd) => sd.course_id === selectedCourse.id && Number(sd.semester) === fromSemester)
      .sort((a, b) => String(b.academic_year).localeCompare(String(a.academic_year)));
    return matches[0] || null;
  }, [semesterDates, selectedCourse, fromSemester]);

  const targetDateConfig = useMemo(() => {
    if (!selectedCourse || targetSemester === "GRADUATED") return null;
    const matches = (semesterDates || [])
      .filter((sd) => sd.course_id === selectedCourse.id && Number(sd.semester) === Number(targetSemester))
      .sort((a, b) => String(b.academic_year).localeCompare(String(a.academic_year)));
    return matches[0] || null;
  }, [semesterDates, selectedCourse, targetSemester]);

  useEffect(() => {
    const ay = targetDateConfig?.academic_year || fromDateConfig?.academic_year || "";
    setAcademicYear(ay);
  }, [targetDateConfig, fromDateConfig]);

  const effectiveCollegeId = selectedCourse?.college_id || (collegeId !== "all" ? collegeId : "");

  const toggleStudent = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = eligibleStudents.length > 0 && eligibleStudents.every((s) => selectedIds.has(s.id));
  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(eligibleStudents.map((s) => s.id)));
  };

  const handleConfirmPromote = async () => {
    if (!selectedCourse || selectedIds.size === 0 || !effectiveCollegeId) return;
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/students/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          college_id: effectiveCollegeId,
          course_id: selectedCourse.id,
          course_name: selectedCourse.name,
          from_semester: fromSemester,
          to_semester: targetSemester,
          graduate: targetSemester === "GRADUATED",
          academic_year: academicYear,
          student_ids: Array.from(selectedIds),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.message || "Failed to promote students.");
        return;
      }
      toast(data.message || "Students promoted successfully.", "success");
      await onPromoted();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Network error while promoting students.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => { if (!next && !isSubmitting) onClose(); }}
      ariaLabel="Promote or Move Students Between Semesters"
      overlayClassName="bg-slate-950/60 backdrop-blur-sm p-4"
      panelClassName="max-w-4xl max-h-[90vh] p-0 overflow-hidden flex flex-col rounded-2xl"
    >
      {/* Header */}
      <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-black tracking-tight">Promote / Move Students to Next Semester</h3>
            <p className="text-[11px] text-slate-400 font-medium">
              {collegeName} • Preserves Section &amp; Shift while updating cohort assignments
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          aria-label="Close promotion modal"
          className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
        {errorMsg && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 font-bold flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Controls Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-4">
          <div className="space-y-1">
            <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
              Course / Batch
            </label>
            <select
              aria-label="Course / Batch"
              value={selectedCourseId}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                setFromSemester(1);
              }}
              className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-bold text-slate-800 outline-none focus:border-amber-500 cursor-pointer"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
              Current Semester
            </label>
            <select
              aria-label="Current Semester"
              value={fromSemester}
              onChange={(e) => setFromSemester(Number(e.target.value))}
              className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-bold text-slate-800 outline-none focus:border-amber-500 cursor-pointer"
            >
              {Array.from({ length: maxSemesters }, (_, i) => i + 1).map((sem) => (
                <option key={sem} value={sem}>
                  Semester {sem} ({semesterCounts.get(sem) || 0} active)
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
              Move To Target
            </label>
            <select
              aria-label="Move To Target"
              value={String(targetSemester)}
              onChange={(e) => setTargetSemester(e.target.value === "GRADUATED" ? "GRADUATED" : Number(e.target.value))}
              className="w-full bg-amber-50 border border-amber-300 rounded-xl px-3 py-2 font-extrabold text-amber-900 outline-none focus:border-amber-500 cursor-pointer"
            >
              {Array.from({ length: maxSemesters }, (_, i) => i + 1)
                .filter((sem) => sem !== fromSemester)
                .map((sem) => (
                  <option key={sem} value={sem}>Semester {sem}</option>
                ))}
              {fromSemester >= maxSemesters && (
                <option value="GRADUATED">Graduated (Alumni)</option>
              )}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
              Section Scope
            </label>
            <select
              aria-label="Section Scope"
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              disabled={availableSections.length === 0}
              className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-bold text-slate-800 outline-none focus:border-amber-500 cursor-pointer disabled:bg-slate-100 disabled:text-slate-400"
            >
              <option value="all">
                {availableSections.length > 0 ? "All Sections" : "No Sections"}
              </option>
              {availableSections.map((sec) => (
                <option key={sec} value={sec}>Section {sec}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Semester Schedule Window Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5">
            <CalendarDays className="h-4 w-4 text-slate-500 shrink-0" />
            <div>
              <div className="text-[10px] font-extrabold uppercase text-slate-400">
                Current: Semester {fromSemester}
              </div>
              <div className="text-xs font-bold text-slate-700">
                {fromDateConfig
                  ? `${fromDateConfig.start_date} to ${fromDateConfig.end_date} (${fromDateConfig.academic_year})`
                  : "No date window configured yet"}
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center gap-2.5">
            <CalendarDays className="h-4 w-4 text-amber-600 shrink-0" />
            <div>
              <div className="text-[10px] font-extrabold uppercase text-amber-700">
                Target: {targetSemester === "GRADUATED" ? "Graduated (Course Complete)" : `Semester ${targetSemester}`}
              </div>
              <div className="text-xs font-bold text-amber-900">
                {targetSemester === "GRADUATED"
                  ? "Student status becomes Graduated; history archived cleanly."
                  : targetDateConfig
                    ? `${targetDateConfig.start_date} to ${targetDateConfig.end_date} (${targetDateConfig.academic_year})`
                    : "No target semester date window configured yet"}
              </div>
            </div>
          </div>
        </div>

        {/* Preview List */}
        <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-amber-600" />
              <span className="font-extrabold text-slate-800">
                Eligible Students ({eligibleStudents.length})
              </span>
              <span className="text-[10px] font-bold text-slate-500">
                • Uncheck detained or hold-back students before confirming
              </span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-extrabold text-[10px]">
              {selectedIds.size} Selected
            </span>
          </div>

          {eligibleStudents.length === 0 ? (
            <div className="py-10 text-center text-slate-400 font-semibold">
              No active students found in {selectedCourse?.name || "this course"} — Semester {fromSemester}.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-600">
                  <tr>
                    <th className="p-2.5 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all eligible students"
                        className="h-4 w-4 rounded text-amber-500 cursor-pointer"
                      />
                    </th>
                    <th className="p-2.5">Roll No / ID</th>
                    <th className="p-2.5">Name</th>
                    <th className="p-2.5">Current Cohort</th>
                    <th className="p-2.5 w-8"></th>
                    <th className="p-2.5">Target Cohort</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {eligibleStudents.map((st) => {
                    const checked = selectedIds.has(st.id);
                    const sec = resolveRecordSection(st);
                    const targetCG =
                      targetSemester === "GRADUATED"
                        ? `${st.classGroup || selectedCourse?.name} (Graduated)`
                        : buildCanonicalCohortGroup({
                            courseName: selectedCourse?.name || st.department || "",
                            semesterNumber: Number(targetSemester),
                            shift: st.shift,
                            section: sec,
                          });
                    return (
                      <tr key={st.id} className={checked ? "bg-amber-50/20" : "opacity-60 bg-slate-50/40"}>
                        <td className="p-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleStudent(st.id)}
                            aria-label={`Select ${st.name}`}
                            className="h-4 w-4 rounded text-amber-500 cursor-pointer"
                          />
                        </td>
                        <td className="p-2.5 font-mono font-bold text-slate-600">{st.roll_number || st.id}</td>
                        <td className="p-2.5 font-bold text-slate-900">{st.name}</td>
                        <td className="p-2.5 text-slate-600 font-semibold">
                          {st.classGroup || "—"} ({st.semester || `Sem ${fromSemester}`})
                        </td>
                        <td className="p-2.5 text-amber-600">
                          <ArrowRight className="h-3.5 w-3.5" />
                        </td>
                        <td className="p-2.5 font-bold text-amber-800">
                          {targetCG}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 transition-colors cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={isSubmitting || selectedIds.size === 0}
          onClick={handleConfirmPromote}
          className="px-5 py-2 rounded-xl text-xs font-extrabold btn-gradient text-white shadow-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Updating {selectedIds.size} Students...</span>
            </>
          ) : (
            <>
              <GraduationCap className="h-3.5 w-3.5" />
              <span>
                {targetSemester === "GRADUATED"
                  ? `Mark ${selectedIds.size} as Graduated`
                  : `Confirm Promote (${selectedIds.size}) to Sem ${targetSemester}`}
              </span>
            </>
          )}
        </button>
      </div>
    </Dialog>
  );
};
