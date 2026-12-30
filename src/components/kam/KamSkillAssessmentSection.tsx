"use client";

import React, { useMemo, useState } from "react";
import { useApp } from "@/context/AppContext";
import { SkillAssessmentTab } from "@/components/mentor/tracker/SkillAssessmentTab";
import { isActiveStudentStatus } from "@/lib/studentStatus";
import {
  formatSemesterLabel,
  getAvailableSectionsForCourse,
  getDeptFromClassGroup,
  isSameSemester,
  isSkillSubject,
  matchCanonicalCourse,
  parseCohort,
  resolveRecordSection,
  resolveStudentYearNumber,
} from "@/lib/utils";
import { getSemestersForCourse } from "@/lib/semesters";

export interface KamSkillAssessmentSectionProps {
  colleges: { id: string; name: string }[];
  activeCollegeId: string;
  onChangeCollege: (collegeId: string) => void;
}

export const KamSkillAssessmentSection: React.FC<KamSkillAssessmentSectionProps> = ({
  colleges,
  activeCollegeId,
  onChangeCollege,
}) => {
  const { students, coursesList, subjectsList } = useApp();
  const effectiveCollegeId =
    activeCollegeId && activeCollegeId !== "all"
      ? activeCollegeId
      : colleges[0]?.id || "";

  const [dept, setDept] = useState("");
  const [sem, setSem] = useState("");
  const [section, setSection] = useState("");
  const [subject, setSubject] = useState("");
  const [week, setWeek] = useState(1);

  const campusCourses = useMemo(
    () =>
      coursesList.filter(
        (c) => !c.college_id || !effectiveCollegeId || c.college_id === effectiveCollegeId
      ),
    [coursesList, effectiveCollegeId]
  );

  const deptOptions = useMemo(
    () => Array.from(new Set(campusCourses.map((c) => c.name.trim()).filter(Boolean))).sort(),
    [campusCourses]
  );

  const activeDept = dept && deptOptions.includes(dept) ? dept : deptOptions[0] || "";
  const selectedCourseObj = campusCourses.find(
    (c) => c.name.trim().toLowerCase() === activeDept.trim().toLowerCase()
  );

  const semOptions = useMemo(() => {
    const base = getSemestersForCourse(selectedCourseObj?.years || 3);
    const fromSubj = subjectsList
      .filter(
        (s) =>
          (!s.college_id || !effectiveCollegeId || s.college_id === effectiveCollegeId) &&
          (s.department || "").toLowerCase().trim() === activeDept.toLowerCase().trim()
      )
      .map((s) => formatSemesterLabel(s.semester))
      .filter(Boolean);
    return Array.from(new Set([...base, ...fromSubj])).sort(
      (a, b) =>
        parseInt((a || "").replace(/\D/g, "") || "0", 10) -
        parseInt((b || "").replace(/\D/g, "") || "0", 10)
    );
  }, [selectedCourseObj, subjectsList, effectiveCollegeId, activeDept]);

  const campusStudents = useMemo(
    () =>
      students.filter(
        (s) =>
          isActiveStudentStatus(s.status) &&
          (!effectiveCollegeId || !s.college_id || s.college_id === effectiveCollegeId)
      ),
    [students, effectiveCollegeId]
  );

  const activeSem =
    (sem && semOptions.find((s) => isSameSemester(sem, s))) ||
    semOptions.find((semOpt) => {
      const n = parseInt(semOpt.replace(/\D/g, "") || "0", 10);
      return campusStudents.some((s) => {
        const inDept =
          (s.department || "").trim().toLowerCase() === activeDept.toLowerCase() ||
          (selectedCourseObj && matchCanonicalCourse(s.department || "", [selectedCourseObj]) !== null);
        if (!inDept) return false;
        const stSem =
          parseInt(String(s.semester || "").replace(/\D/g, "") || "0", 10) ||
          parseCohort(s.classGroup || "").semester;
        return n > 0 && stSem === n;
      });
    }) ||
    semOptions[0] ||
    "Semester 1";

  const sectionOptions = useMemo(
    () => getAvailableSectionsForCourse(selectedCourseObj || { name: activeDept }, campusStudents, activeSem),
    [selectedCourseObj, activeDept, campusStudents, activeSem]
  );
  const activeSection = sectionOptions.includes(section) ? section : "";

  const subjectOptions = useMemo(() => {
    const semNum = activeSem.replace(/\D/g, "");
    const objs = subjectsList.filter((s) => {
      if (s.college_id && effectiveCollegeId && s.college_id !== effectiveCollegeId) return false;
      const d = (s.department || "").toLowerCase().trim();
      const mg = (s.mentor_group || "").toLowerCase().trim();
      const act = activeDept.toLowerCase().trim();
      const matchDept = d === act || mg === act || (d.length > 2 && act.includes(d)) || (act.length > 2 && d.includes(act));
      const sSem = (s.semester || "").replace(/\D/g, "");
      const matchSem = !sSem || !semNum || sSem === semNum;
      return matchDept && matchSem && isSkillSubject(s);
    });
    return Array.from(new Set(objs.map((s) => s.name?.trim()).filter(Boolean)));
  }, [subjectsList, effectiveCollegeId, activeDept, activeSem]);

  const activeSubj = subject && subjectOptions.includes(subject) ? subject : subjectOptions[0] || "";
  const activeClassGroup = `${activeDept} - ${activeSem}${activeSection ? ` - ${activeSection}` : ""}`;

  const classStudents = useMemo(() => {
    const targetSemNum = parseInt(activeSem.replace(/\D/g, "") || "0", 10);
    return campusStudents.filter((s) => {
      const sDept = (s.department || "").trim();
      const sClass = (s.classGroup || "").trim();
      const cLower = activeDept.toLowerCase().trim();
      const inCourse =
        sDept.toLowerCase() === cLower ||
        sClass.toLowerCase().includes(cLower) ||
        (selectedCourseObj &&
          (matchCanonicalCourse(sDept, [selectedCourseObj]) !== null ||
            matchCanonicalCourse(getDeptFromClassGroup(sClass), [selectedCourseObj]) !== null));
      if (!inCourse) return false;
      const sSemNum = parseInt(String(s.semester || "").replace(/\D/g, "") || "0", 10);
      const parsed = parseCohort(sClass);
      const hasExplicitSem = /sem(?:ester)?[\s\-_]*(\d+|[ivx]+)/i.test(sClass);
      const effSem = sSemNum || (hasExplicitSem ? parsed.semester : 0);
      const yr = resolveStudentYearNumber(s);
      const semMatch =
        effSem > 0 && targetSemNum > 0
          ? effSem === targetSemNum
          : Boolean(targetSemNum && parsed.year > 0 && yr === Math.ceil(targetSemNum / 2));
      if (!semMatch) return false;
      if (activeSection && resolveRecordSection(s) !== activeSection.toUpperCase()) return false;
      return true;
    });
  }, [campusStudents, activeDept, activeSem, activeSection, selectedCourseObj]);

  if (!effectiveCollegeId) {
    return (
      <div className="bg-white border border-slate-100 rounded-2xl p-8 text-center text-xs font-semibold text-slate-500">
        No campuses available in scope.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {colleges.length > 1 && (
        <div className="flex items-center justify-end gap-2">
          <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            Campus
          </label>
          <select
            aria-label="Select Campus"
            value={effectiveCollegeId}
            onChange={(e) => {
              onChangeCollege(e.target.value);
              setDept("");
              setSem("");
              setSection("");
              setSubject("");
            }}
            className="px-3 py-1.5 text-xs font-bold border border-slate-200 rounded-xl bg-white text-slate-800 cursor-pointer"
          >
            {colleges.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <SkillAssessmentTab
        collegeId={effectiveCollegeId}
        mentorClasses={[]}
        deptOptions={deptOptions}
        activeDept={activeDept}
        onChangeDept={(d) => {
          setDept(d);
          setSem("");
          setSection("");
          setSubject("");
        }}
        semOptions={semOptions}
        activeSem={activeSem}
        onChangeSem={(s) => {
          setSem(s);
          setSection("");
          setSubject("");
        }}
        sectionOptions={sectionOptions}
        activeSection={activeSection}
        onChangeSection={setSection}
        subjectOptions={subjectOptions}
        activeSubj={activeSubj}
        onChangeSubj={setSubject}
        activeWeek={week}
        onChangeWeek={setWeek}
        classStudents={classStudents}
        allCampusStudents={campusStudents}
        activeClassGroup={activeClassGroup}
      />
    </div>
  );
};
