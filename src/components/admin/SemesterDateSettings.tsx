"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, Edit2, Loader2, Save } from "lucide-react";
import { apiFetch } from "@/lib/apiFetch";

type CourseRow = { id: string; name: string; years: number };
type SemesterConfig = {
  id: string;
  college_id: string;
  course_id: string;
  semester: number;
  academic_year: string;
  start_date: string;
  end_date: string;
  updated_at?: string;
};

type Props = { collegeId: string; collegeName: string; defaultAcademicYear: string; readOnly?: boolean };

function normalizeYear(value: string) {
  return /^\d{4}-\d{4}$/.test(value) ? value : "2026-2027";
}

export default function SemesterDateSettings({ collegeId, collegeName, defaultAcademicYear, readOnly = false }: Props) {
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [configs, setConfigs] = useState<SemesterConfig[]>([]);
  const [courseId, setCourseId] = useState("");
  const [semester, setSemester] = useState(1);
  const [academicYear, setAcademicYear] = useState(normalizeYear(defaultAcademicYear));
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!collegeId) return;
    setLoading(true);
    setError("");
    try {
      const result = await apiFetch(`/api/semester-dates?college_id=${encodeURIComponent(collegeId)}`);
      if (!result?.success) throw new Error(result?.message || "Could not load semester dates.");
      const nextCourses = Array.isArray(result.courses) ? result.courses : [];
      setCourses(nextCourses);
      setConfigs(Array.isArray(result.configurations) ? result.configurations : []);
      setCourseId(current => nextCourses.some((course: CourseRow) => course.id === current) ? current : (nextCourses[0]?.id || ""));
    } catch (err: any) {
      setError(err?.message || "Could not load semester dates.");
    } finally {
      setLoading(false);
    }
  }, [collegeId]);

  useEffect(() => { void load(); }, [load]);

  const selectedCourse = courses.find(course => course.id === courseId);
  const semesterCount = useMemo(() => Math.min(Math.max(Number(selectedCourse?.years || 3), 1), 4) * 2, [selectedCourse?.years]);

  useEffect(() => {
    if (semester > semesterCount) setSemester(semesterCount || 1);
  }, [semester, semesterCount]);

  useEffect(() => {
    const existing = configs.find(row => row.course_id === courseId && Number(row.semester) === semester && row.academic_year === academicYear);
    setStartDate(existing?.start_date?.slice(0, 10) || "");
    setEndDate(existing?.end_date?.slice(0, 10) || "");
    setMessage("");
  }, [configs, courseId, semester, academicYear]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!collegeId || !courseId || !startDate || !endDate) return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const result = await apiFetch("/api/semester-dates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ college_id: collegeId, course_id: courseId, semester, academic_year: academicYear, start_date: startDate, end_date: endDate }),
      });
      if (!result?.success) throw new Error(result?.message || "Could not save semester dates.");
      setMessage("Semester dates saved.");
      await load();
    } catch (err: any) {
      setError(err?.message || "Could not save semester dates.");
    } finally {
      setSaving(false);
    }
  };

  const edit = (row: SemesterConfig) => {
    setCourseId(row.course_id);
    setSemester(Number(row.semester));
    setAcademicYear(row.academic_year);
    setStartDate(row.start_date.slice(0, 10));
    setEndDate(row.end_date.slice(0, 10));
    setMessage("");
  };

  const courseName = (id: string) => courses.find(course => course.id === id)?.name || "Course";
  const canSave = Boolean(courseId && startDate && endDate && endDate >= startDate && !readOnly);

  return (
    <section className="col-span-1 lg:col-span-2 rounded-2xl border border-amber-200 bg-white p-5 shadow-card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-amber-50 p-2 text-amber-700"><CalendarDays className="h-4 w-4" /></span>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">Semester Dates</h3>
            <p className="mt-1 text-[11px] font-medium text-slate-500">Set dates for each course, semester, and academic year at {collegeName || "this campus"}.</p>
          </div>
        </div>
        {loading && <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400"><Loader2 className="h-3 w-3 animate-spin" />Loading</span>}
      </div>

      <form onSubmit={save} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="space-y-1 lg:col-span-2">
          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Course</span>
          <select aria-label="Course" value={courseId} onChange={e => setCourseId(e.target.value)} disabled={loading || courses.length === 0} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800">
            {courses.length === 0 && <option value="">No courses found</option>}
            {courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Semester</span>
          <select aria-label="Semester" value={semester} onChange={e => setSemester(Number(e.target.value))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800">
            {Array.from({ length: semesterCount }, (_, index) => index + 1).map(value => <option key={value} value={value}>Semester {value}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Academic Year</span>
          <input aria-label="Academic year" inputMode="numeric" pattern="\d{4}-\d{4}" placeholder="2026-2027" value={academicYear} onChange={e => setAcademicYear(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800" />
        </label>
        <label className="space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Start Date</span>
          <input aria-label="Semester start date" type="date" required value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800" />
        </label>
        <label className="space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">End Date</span>
          <input aria-label="Semester end date" type="date" min={startDate || undefined} required value={endDate} onChange={e => setEndDate(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800" />
        </label>
        <div className="flex items-end lg:col-span-6">
          <button type="submit" disabled={!canSave || saving} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? "Saving…" : "Save Semester Dates"}
          </button>
          {message && <span className="ml-3 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><Check className="h-3.5 w-3.5" />{message}</span>}
          {error && <span role="alert" className="ml-3 text-xs font-semibold text-rose-700">{error}</span>}
        </div>
      </form>

      {configs.length > 0 && (
        <div className="max-h-[min(55dvh,520px)] overflow-auto overscroll-contain scroll-touch rounded-xl border border-slate-100">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Course</th><th className="px-3 py-2">Semester</th><th className="px-3 py-2">Academic Year</th><th className="px-3 py-2">Start</th><th className="px-3 py-2">End</th><th className="px-3 py-2">Edit</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {configs.map(row => <tr key={row.id} className="text-slate-700"><td className="px-3 py-2 font-semibold">{courseName(row.course_id)}</td><td className="px-3 py-2">Semester {row.semester}</td><td className="px-3 py-2">{row.academic_year}</td><td className="px-3 py-2">{row.start_date.slice(0, 10)}</td><td className="px-3 py-2">{row.end_date.slice(0, 10)}</td><td className="px-3 py-2"><button type="button" onClick={() => edit(row)} disabled={readOnly} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"><Edit2 className="h-3 w-3" />Edit</button></td></tr>)}
            </tbody>
          </table>
        </div>
      )}
      {configs.length === 0 && !loading && !error && <p className="text-[11px] font-medium text-slate-400">No semester dates configured yet for this campus.</p>}
    </section>
  );
}
