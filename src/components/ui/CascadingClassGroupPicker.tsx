"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  buildCanonicalCohortGroup,
  getExplicitSemesterNumber,
  matchCanonicalCourse,
  parseCohort,
  parseSections,
} from "@/lib/utils";
import { getCurrentSemesterForCourse, getCurrentTermSemesterForYear } from "@/lib/semesters";

export interface CascadingClassGroupCourse {
  id: string;
  name: string;
  code?: string | null;
  college_id?: string | null;
  years?: number | string | null;
  sections?: string | null;
  default_shift?: string | null;
  start_date?: string | null;
}

export interface CascadingClassGroupPickerProps {
  colleges: Array<{ id: string; name: string }>;
  courses: CascadingClassGroupCourse[];
  collegeId: string;
  onCollegeChange: (collegeId: string) => void;
  department: string;
  onDepartmentChange: (dept: string) => void;
  classGroup: string;
  onClassGroupChange: (classGroup: string) => void;
  disabled?: boolean;
  /** Hide the built-in Campus select when the host dialog already renders one. */
  showCollegeSelect?: boolean;
}

const labelClass = "text-[11px] text-gray-500 uppercase tracking-wider block font-bold";
const selectClass =
  "w-full bg-white border border-gray-200 rounded-xl px-3 py-2 font-bold focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 cursor-pointer text-xs text-slate-800 dark:bg-[var(--surface-1)] dark:border-slate-700 dark:text-slate-200";

/**
 * Builds a canonical classGroup from controlled selects (Campus → Course →
 * Semester → Section) instead of free text — free-typed class strings are how
 * legacy, non-matching classGroups get created. Emits
 * buildCanonicalCohortGroup(...) on every change and syncs department to the
 * course name. Falls back to a plain text field when the campus has no courses.
 */
export const CascadingClassGroupPicker: React.FC<CascadingClassGroupPickerProps> = ({
  colleges,
  courses,
  collegeId,
  onCollegeChange,
  department,
  onDepartmentChange,
  classGroup,
  onClassGroupChange,
  disabled = false,
  showCollegeSelect = true,
}) => {
  // Once a campus is chosen its courses are strictly that campus's — courses
  // with null college_id used to leak into every campus's list. A campus with
  // only null-college courses falls through to the free-text fallback below.
  const collegeCourses = useMemo(() => {
    const scoped = courses.filter((c) => !collegeId || c.college_id === collegeId);
    const seen = new Set<string>();
    return scoped.filter((c) => {
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
  }, [courses, collegeId]);

  // Semester default: the classGroup's explicit semester when it carries one;
  // otherwise the semester the selected course's start date says is running
  // now; otherwise the current term's semester for the parsed year. Never a
  // blind Semester 1 — that resurrected odd semesters for promoted cohorts.
  const defaultSemesterFor = (cg: string, course?: CascadingClassGroupCourse | null) => {
    const max = course ? (Number(course.years) || 3) * 2 : 12;
    const explicit = getExplicitSemesterNumber(cg);
    const fromCourse = course ? getCurrentSemesterForCourse(course) : null;
    const sem = explicit || fromCourse || getCurrentTermSemesterForYear(parseCohort(cg).year || 1);
    return Math.max(1, Math.min(max, sem));
  };

  const [courseId, setCourseId] = useState<string>(() => {
    const parsed = parseCohort(classGroup);
    const matched = matchCanonicalCourse(department || parsed.courseName, collegeCourses);
    return matched?.id || "";
  });
  const [semester, setSemester] = useState<number>(() => {
    const parsed = parseCohort(classGroup);
    const matched = matchCanonicalCourse(department || parsed.courseName, collegeCourses);
    return defaultSemesterFor(classGroup, matched);
  });
  const [section, setSection] = useState<string>(() => parseCohort(classGroup).section || "");

  const emitRef = useRef({ onClassGroupChange, onDepartmentChange });
  emitRef.current = { onClassGroupChange, onDepartmentChange };

  const selectedCourse = collegeCourses.find((c) => c.id === courseId) || null;
  const maxSemester = (Number(selectedCourse?.years) || 3) * 2;
  const sectionOptions = selectedCourse ? parseSections(selectedCourse.sections) : [];

  const emit = (course: CascadingClassGroupCourse | null, sem: number, sec: string) => {
    if (!course) {
      emitRef.current.onClassGroupChange("");
      emitRef.current.onDepartmentChange("");
      return;
    }
    const clamped = Math.max(1, Math.min(maxSemesterFor(course), Math.round(sem) || 1));
    emitRef.current.onClassGroupChange(
      buildCanonicalCohortGroup({
        courseName: course.name,
        semesterNumber: clamped,
        shift: course.default_shift,
        section: sec || null,
      })
    );
    emitRef.current.onDepartmentChange(course.name);
  };

  const maxSemesterFor = (course: CascadingClassGroupCourse) => (Number(course.years) || 3) * 2;

  // Campus switched (by this picker or the host's own select): reset the cascade
  // so a stale classGroup from the previous campus can never be submitted.
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    setCourseId("");
    setSemester(getCurrentTermSemesterForYear(1));
    setSection("");
    emitRef.current.onClassGroupChange("");
    // The previous campus's department must not survive the switch either.
    emitRef.current.onDepartmentChange("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collegeId]);

  // Courses often load async: once they arrive, derive the cascade from the
  // host's classGroup/department once (previously the selects stayed blank).
  const syncedClassGroupRef = useRef<string | null>(null);
  useEffect(() => {
    if (courseId || !classGroup || collegeCourses.length === 0) return;
    if (syncedClassGroupRef.current === classGroup) return;
    syncedClassGroupRef.current = classGroup;
    const parsed = parseCohort(classGroup);
    const matched = matchCanonicalCourse(department || parsed.courseName, collegeCourses);
    if (matched) {
      setCourseId(matched.id);
      setSemester(defaultSemesterFor(classGroup, matched));
      setSection(parsed.section || "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collegeCourses, classGroup, courseId]);

  const handleCourseChange = (id: string) => {
    const course = collegeCourses.find((c) => c.id === id) || null;
    setCourseId(id);
    // Editing an existing cohort keeps its explicit semester (clamped);
    // a fresh pick defaults to the semester running now for that course.
    const explicit = getExplicitSemesterNumber(classGroup);
    const nextSem = course
      ? Math.max(1, Math.min(maxSemesterFor(course), explicit || getCurrentSemesterForCourse(course) || getCurrentTermSemesterForYear(1)))
      : semester;
    const nextSec = course && parseSections(course.sections).includes(section) ? section : "";
    setSemester(nextSem);
    setSection(nextSec);
    emit(course, nextSem, nextSec);
  };

  if (collegeId && collegeCourses.length === 0) {
    const fallbackInputClass =
      "w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/80 dark:bg-[var(--surface-1)] dark:text-slate-200";
    return (
      <div className="space-y-2">
        <div className="space-y-1">
          <label className={labelClass}>Department / Group</label>
          <input
            type="text"
            aria-label="Department or Group"
            required
            disabled={disabled}
            value={department}
            onChange={(e) => onDepartmentChange(e.target.value)}
            placeholder="e.g. Computer Science"
            className={fallbackInputClass}
          />
        </div>
        <div className="space-y-1">
          <label className={labelClass}>Class Group</label>
          <input
            type="text"
            aria-label="Class Group"
            required
            disabled={disabled}
            value={classGroup}
            onChange={(e) => onClassGroupChange(e.target.value)}
            placeholder="e.g. BCA - Semester 2 - A"
            className={fallbackInputClass}
          />
        </div>
        <p className="text-[11px] font-semibold text-slate-400">
          No courses configured for this campus yet — type the class group manually.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {showCollegeSelect && (
        <div className="space-y-1">
          <label className={labelClass} htmlFor={undefined}>
            Campus
          </label>
          <select
            aria-label="Campus"
            required
            disabled={disabled}
            value={collegeId}
            onChange={(e) => onCollegeChange(e.target.value)}
            className={selectClass}
          >
            <option value="">— Select Campus —</option>
            {colleges.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label className={labelClass}>Course / Department</label>
          <select
            aria-label="Course or Department"
            required
            disabled={disabled || !collegeId}
            value={courseId}
            onChange={(e) => handleCourseChange(e.target.value)}
            className={selectClass}
          >
            <option value="">— Select Course —</option>
            {collegeCourses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className={labelClass}>Semester</label>
          <select
            aria-label="Semester"
            disabled={disabled || !selectedCourse}
            value={semester}
            onChange={(e) => {
              const sem = Number(e.target.value);
              setSemester(sem);
              emit(selectedCourse, sem, section);
            }}
            className={selectClass}
          >
            {Array.from({ length: maxSemester }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                Semester {n}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className={labelClass}>Section</label>
          <select
            aria-label="Section"
            disabled={disabled || !selectedCourse}
            value={section}
            onChange={(e) => {
              setSection(e.target.value);
              emit(selectedCourse, semester, e.target.value);
            }}
            className={selectClass}
          >
            <option value="">No section</option>
            {section && !sectionOptions.includes(section) && (
              <option value={section}>Section {section}</option>
            )}
            {sectionOptions.map((s) => (
              <option key={s} value={s}>
                Section {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {classGroup && (
        <p className="text-[11px] font-semibold text-slate-400">
          Class group: <span className="font-bold text-slate-600 dark:text-slate-300">{classGroup}</span>
        </p>
      )}
    </div>
  );
};

export default CascadingClassGroupPicker;
