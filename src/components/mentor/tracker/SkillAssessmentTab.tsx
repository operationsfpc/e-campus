"use client";

import React, { useMemo, useRef, useState, useDeferredValue } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/apiFetch";
import { qk } from "@/lib/queryKeys";
import { Pagination } from "@/components/ui/Pagination";
import { Dialog } from "@/components/ui/dialog";
import {
  SKILL_ASSESSMENT_TEMPLATE_HEADERS,
  buildSkillAssessmentTemplateFilename,
  NormalizedAssessmentRow,
  validateSkillAssessmentRows,
} from "@/lib/skillAssessmentImport";

export interface SkillAssessmentStudent {
  id: string;
  name: string;
  email: string;
  register_number?: string | null;
  roll_number?: string | null;
  department?: string | null;
  semester?: string | null;
  classGroup?: string | null;
  status?: string | null;
}

export interface SkillAssessmentTabProps {
  collegeId: string;
  mentorClasses: string[];
  deptOptions: string[];
  activeDept: string;
  onChangeDept: (dept: string) => void;
  semOptions: string[];
  activeSem: string;
  onChangeSem: (sem: string) => void;
  sectionOptions: string[];
  activeSection: string;
  onChangeSection: (sec: string) => void;
  subjectOptions: string[];
  activeSubj: string;
  onChangeSubj: (subj: string) => void;
  activeWeek: number;
  onChangeWeek: (wk: number) => void;
  classStudents: SkillAssessmentStudent[];
  allCampusStudents: SkillAssessmentStudent[];
  activeClassGroup: string;
}

interface SkillAssessmentRecord {
  id: string;
  college_id: string;
  student_id: string;
  student_name: string | null;
  student_email: string | null;
  roll_number: string | null;
  class_group: string;
  department: string;
  semester: string | null;
  section: string | null;
  subject: string;
  week_number: number | null;
  test_name: string;
  test_start_date: string | null;
  test_link: string | null;
  candidate_score: number | null;
  graded_by: string | null;
  updated_at: string | null;
}

const ALL_SUBJECTS_VALUE = "__ALL__";

export const SkillAssessmentTab: React.FC<SkillAssessmentTabProps> = ({
  collegeId,
  mentorClasses,
  deptOptions,
  activeDept,
  onChangeDept,
  semOptions,
  activeSem,
  onChangeSem,
  sectionOptions,
  activeSection,
  onChangeSection,
  subjectOptions,
  activeSubj,
  onChangeSubj,
  activeWeek,
  onChangeWeek,
  classStudents,
  allCampusStudents,
  activeClassGroup,
}) => {
  const { toast, confirm: showConfirm } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [subjectScope, setSubjectScope] = useState<string>(activeSubj || ALL_SUBJECTS_VALUE);
  const [weekScope, setWeekScope] = useState<string>("all");
  const [testNameFilter, setTestNameFilter] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const deferredSearch = useDeferredValue(searchTerm);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Import modal states
  const [showImportModal, setShowImportModal] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState("");
  const [rawImportRows, setRawImportRows] = useState<Record<string, unknown>[]>([]);
  const [defaultTestName, setDefaultTestName] = useState("");
  const [defaultTestStartDate, setDefaultTestStartDate] = useState("");
  const [defaultTestLink, setDefaultTestLink] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Keep local subjectScope synced when parent changes dept/sem/subject
  const effectiveSubject = useMemo(() => {
    if (subjectScope === ALL_SUBJECTS_VALUE) return ALL_SUBJECTS_VALUE;
    if (subjectOptions.includes(subjectScope)) return subjectScope;
    if (activeSubj && subjectOptions.includes(activeSubj)) return activeSubj;
    return ALL_SUBJECTS_VALUE;
  }, [subjectScope, subjectOptions, activeSubj]);

  const querySubjectParam = effectiveSubject === ALL_SUBJECTS_VALUE ? "all" : effectiveSubject;

  const assessmentsQuery = useQuery({
    queryKey: qk.skillAssessments(collegeId || "none", activeDept, activeSem, activeSection, querySubjectParam),
    enabled: Boolean(collegeId && activeDept),
    queryFn: async () => {
      const qs = new URLSearchParams({
        collegeId,
        department: activeDept,
        semester: activeSem || "all",
        section: activeSection || "all",
        subject: querySubjectParam,
      });
      const res = await apiFetch(`/api/skill-assessments?${qs.toString()}`);
      if (!res?.success) {
        throw new Error(res?.message || "Failed to load skill assessments.");
      }
      return {
        assessments: (res.assessments || []) as SkillAssessmentRecord[],
        testNames: (res.testNames || []) as string[],
      };
    },
  });

  const allAssessments = assessmentsQuery.data?.assessments ?? [];
  const availableTestNames = assessmentsQuery.data?.testNames ?? [];

  const sortedClassStudents = useMemo(() => {
    return [...classStudents].sort((a, b) => {
      const ra = String(a.register_number || a.roll_number || a.id || "").toLowerCase();
      const rb = String(b.register_number || b.roll_number || b.id || "").toLowerCase();
      if (ra !== rb) return ra.localeCompare(rb, undefined, { numeric: true });
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
  }, [classStudents]);

  const filteredAssessments = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return allAssessments.filter((row) => {
      if (weekScope !== "all" && Number(row.week_number) !== Number(weekScope)) return false;
      if (testNameFilter !== "all" && (row.test_name || "").toLowerCase().trim() !== testNameFilter.toLowerCase().trim()) {
        return false;
      }
      if (!q) return true;
      return (
        String(row.student_name || "").toLowerCase().includes(q) ||
        String(row.student_email || "").toLowerCase().includes(q) ||
        String(row.roll_number || "").toLowerCase().includes(q) ||
        String(row.test_name || "").toLowerCase().includes(q) ||
        String(row.subject || "").toLowerCase().includes(q)
      );
    });
  }, [allAssessments, deferredSearch, testNameFilter, weekScope]);

  const totalItems = filteredAssessments.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const validPage = Math.min(Math.max(1, page), totalPages);
  const paginatedAssessments = useMemo(
    () => filteredAssessments.slice((validPage - 1) * pageSize, validPage * pageSize),
    [filteredAssessments, validPage, pageSize]
  );

  // KPI calculations
  const kpis = useMemo(() => {
    const uniqueTests = new Set(filteredAssessments.map((r) => (r.test_name || "").trim().toLowerCase()).filter(Boolean));
    const scoredRows = filteredAssessments.filter(
      (r) => r.candidate_score !== null && r.candidate_score !== undefined && !Number.isNaN(Number(r.candidate_score))
    );
    const avgScore =
      scoredRows.length > 0
        ? (scoredRows.reduce((sum, r) => sum + Number(r.candidate_score), 0) / scoredRows.length).toFixed(2)
        : "—";
    const uniqueStudentsScored = new Set(scoredRows.map((r) => r.student_id));
    const pct =
      sortedClassStudents.length > 0
        ? Math.round((uniqueStudentsScored.size / sortedClassStudents.length) * 100)
        : 0;
    return {
      totalStudents: sortedClassStudents.length,
      testCount: uniqueTests.size,
      scoredCount: scoredRows.length,
      coveragePct: pct,
      avgScore,
    };
  }, [filteredAssessments, sortedClassStudents.length]);

  // Download exact department/class-based template
  const handleDownloadTemplate = async () => {
    if (sortedClassStudents.length === 0) {
      toast(`No active students in {activeClassGroup}.`, "warning");
      return;
    }
    try {
      const XLSX = await import("xlsx");
      const headers = [...SKILL_ASSESSMENT_TEMPLATE_HEADERS];
      const rows = sortedClassStudents.map((st) => [
        st.name || "",
        st.email || "",
        st.register_number || st.roll_number || st.id || "",
        defaultTestStartDate || "",
        defaultTestLink || "",
        defaultTestName || "",
        "",
      ]);

      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      ws["!cols"] = [
        { wch: 26 }, // Student Name
        { wch: 30 }, // Email
        { wch: 18 }, // Roll
        { wch: 16 }, // Test Start Date
        { wch: 36 }, // Test Link
        { wch: 28 }, // Test Name
        { wch: 16 }, // Candidate Score
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Skill_Assessment");

      const filename = buildSkillAssessmentTemplateFilename({
        department: activeDept,
        semester: activeSem,
        section: activeSection,
        subject: effectiveSubject === ALL_SUBJECTS_VALUE ? "" : effectiveSubject,
      });
      XLSX.writeFile(wb, filename);
      toast(`Template downloaded with ${sortedClassStudents.length} students (${activeDept}).`, "success");
    } catch (err: any) {
      toast(`Failed to generate template: ${err?.message || "Unknown error"}`, "error");
    }
  };

  // Export saved assessment data
  const handleExportSaved = async () => {
    if (filteredAssessments.length === 0) {
      toast("No saved assessment records to export.", "warning");
      return;
    }
    try {
      const XLSX = await import("xlsx");
      const rows = filteredAssessments.map((r) => ({
        "Student Name": r.student_name || "",
        Email: r.student_email || "",
        Roll: r.roll_number || r.student_id || "",
        "Test Start Date": r.test_start_date || "",
        "Test Link": r.test_link || "",
        "Test Name": r.test_name || "",
        "Candidate Score": r.candidate_score ?? "",
        Department: r.department || activeDept,
        Semester: r.semester || activeSem,
        Section: r.section || activeSection || "All",
        Subject: r.subject || "",
        Week: r.week_number ?? "",
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Skill_Assessments");
      const base = buildSkillAssessmentTemplateFilename({
        department: activeDept,
        semester: activeSem,
        section: activeSection,
        subject: effectiveSubject === ALL_SUBJECTS_VALUE ? "" : effectiveSubject,
      }).replace("Skill_Assessment_Template_", "Skill_Assessments_Export_");
      XLSX.writeFile(wb, base);
      toast(`Exported ${filteredAssessments.length} assessment rows.`, "success");
    } catch (err: any) {
      toast(`Export failed: ${err?.message || "Unknown error"}`, "error");
    }
  };

  // Parse uploaded Excel/CSV into preview state
  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const XLSX = await import("xlsx");
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: "array", cellDates: false });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) {
        toast("Uploaded file has no worksheets.", "error");
        return;
      }
      const ws = wb.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "" });
      if (rows.length === 0) {
        toast("Uploaded file contains no data rows.", "warning");
        return;
      }
      setSelectedFileName(file.name);
      setRawImportRows(rows);
      setShowImportModal(true);
    } catch (err: any) {
      toast(`Could not read file: ${err?.message || "Unsupported format"}`, "error");
    }
  };

  const validatedPreview: NormalizedAssessmentRow[] = useMemo(() => {
    if (rawImportRows.length === 0) return [];
    const candidatePool = allCampusStudents.length > 0 ? allCampusStudents : sortedClassStudents;
    return validateSkillAssessmentRows(rawImportRows, candidatePool, {
      defaultTestName,
      defaultTestStartDate,
      defaultTestLink,
      defaultSubject: effectiveSubject === ALL_SUBJECTS_VALUE ? "Skill Assessment" : effectiveSubject,
      defaultWeekNumber: weekScope === "all" ? null : Number(weekScope),
    });
  }, [
    rawImportRows,
    allCampusStudents,
    sortedClassStudents,
    defaultTestName,
    defaultTestStartDate,
    defaultTestLink,
    effectiveSubject,
    weekScope,
  ]);

  const validPreviewRows = useMemo(
    () => validatedPreview.filter((r) => r.errors.length === 0),
    [validatedPreview]
  );
  const errorPreviewRows = useMemo(
    () => validatedPreview.filter((r) => r.errors.length > 0),
    [validatedPreview]
  );

  const handleDownloadErrors = async () => {
    if (errorPreviewRows.length === 0) return;
    try {
      const XLSX = await import("xlsx");
      const rows = errorPreviewRows.map((r) => ({
        "Excel Row": r.rowIndex,
        "Student Name": r.studentName,
        Email: r.email,
        Roll: r.roll,
        "Test Start Date": r.testStartDate || "",
        "Test Link": r.testLink || "",
        "Test Name": r.testName,
        "Candidate Score": r.candidateScore ?? "",
        Errors: r.errors.join("; "),
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Import_Errors");
      XLSX.writeFile(wb, "Skill_Assessment_Import_Errors.xlsx");
    } catch (err: any) {
      toast(`Failed to export errors: ${err?.message || "Unknown error"}`, "error");
    }
  };

  const handleCommitImport = async () => {
    if (validPreviewRows.length === 0) {
      toast("No valid rows ready to import.", "warning");
      return;
    }
    setIsImporting(true);
    try {
      const res = await apiFetch("/api/skill-assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bulk_import",
          collegeId,
          department: activeDept,
          semester: activeSem,
          section: activeSection,
          classGroup: activeClassGroup,
          subject: effectiveSubject === ALL_SUBJECTS_VALUE ? "Skill Assessment" : effectiveSubject,
          weekNumber: weekScope === "all" ? null : Number(weekScope),
          defaultTestName: defaultTestName.trim() || undefined,
          defaultTestStartDate: defaultTestStartDate.trim() || undefined,
          defaultTestLink: defaultTestLink.trim() || undefined,
          rows: rawImportRows,
        }),
      });
      if (!res?.success) {
        toast(res?.message || "Failed to import skill assessments.", "error");
        return;
      }
      toast(res.message || `Imported ${res.importedCount} assessment records.`, "success");
      setShowImportModal(false);
      setRawImportRows([]);
      setSelectedFileName("");
      await queryClient.invalidateQueries({ queryKey: ["skill-assessments", collegeId || "none"] });
    } catch (err: any) {
      toast(err?.message || "Import failed.", "error");
    } finally {
      setIsImporting(false);
    }
  };

  const handleDeleteRow = async (row: SkillAssessmentRecord) => {
    const confirmed = await showConfirm({
      title: "Delete Assessment Record?",
      message: `Remove "${row.test_name}" for ${row.student_name || row.roll_number || "this student"}?`,
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      danger: true,
    });
    if (!confirmed) return;
    setDeletingId(row.id);
    try {
      const res = await apiFetch(`/api/skill-assessments?id=${encodeURIComponent(row.id)}&collegeId=${encodeURIComponent(collegeId)}`, {
        method: "DELETE",
      });
      if (!res?.success) {
        toast(res?.message || "Failed to delete record.", "error");
        return;
      }
      toast("Assessment record deleted.", "success");
      await queryClient.invalidateQueries({ queryKey: ["skill-assessments", collegeId || "none"] });
    } catch (err: any) {
      toast(err?.message || "Delete failed.", "error");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      {/* Same 5-Dropdown Selector Bar as Skill Dev + Template / Import Actions */}
      <Card className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* 1. Department */}
          <div className="space-y-1">
            <label className="text-[11px] text-slate-500 font-extrabold uppercase tracking-wider block">
              Department
            </label>
            <select
              value={activeDept}
              onChange={(e) => {
                onChangeDept(e.target.value);
                setSubjectScope(ALL_SUBJECTS_VALUE);
                setTestNameFilter("all");
                setPage(1);
                // keep mentorClasses hint synced in parent callback
                void mentorClasses;
              }}
              className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
              aria-label="Department"
            >
              {deptOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Semester */}
          <div className="space-y-1">
            <label className="text-[11px] text-slate-500 font-extrabold uppercase tracking-wider block">
              Semester
            </label>
            <select
              value={activeSem}
              onChange={(e) => {
                onChangeSem(e.target.value);
                setSubjectScope(ALL_SUBJECTS_VALUE);
                setTestNameFilter("all");
                setPage(1);
              }}
              className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
              aria-label="Semester"
            >
              {semOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Section */}
          <div className="space-y-1">
            <label className="text-[11px] text-slate-500 font-extrabold uppercase tracking-wider block">
              Section
            </label>
            <select
              value={activeSection}
              onChange={(e) => {
                onChangeSection(e.target.value);
                setPage(1);
              }}
              className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
              aria-label="Section"
            >
              <option value="">All Sections</option>
              {sectionOptions.map((sec) => (
                <option key={sec} value={sec}>
                  Section {sec}
                </option>
              ))}
            </select>
          </div>

          {/* 4. Subject */}
          <div className="space-y-1">
            <label className="text-[11px] text-slate-500 font-extrabold uppercase tracking-wider block">
              Subject
            </label>
            <select
              value={effectiveSubject}
              onChange={(e) => {
                const val = e.target.value;
                setSubjectScope(val);
                if (val !== ALL_SUBJECTS_VALUE) onChangeSubj(val);
                setTestNameFilter("all");
                setPage(1);
              }}
              className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
              aria-label="Subject"
            >
              <option value={ALL_SUBJECTS_VALUE}>All Skill Subjects</option>
              {subjectOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {/* 5. Week */}
          <div className="space-y-1">
            <label className="text-[11px] text-slate-500 font-extrabold uppercase tracking-wider block">
              Week
            </label>
            <select
              value={weekScope}
              onChange={(e) => {
                const val = e.target.value;
                setWeekScope(val);
                if (val !== "all") onChangeWeek(parseInt(val, 10));
                setPage(1);
              }}
              className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 bg-white text-slate-800 cursor-pointer"
              aria-label="Week"
            >
              <option value="all">All Weeks (Optional)</option>
              {Array.from({ length: 15 }, (_, i) => i + 1).map((wk) => (
                <option key={wk} value={String(wk)}>
                  Week {wk}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Action Strip for Template Download & Import */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="text-xs text-slate-600 font-medium flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[11px]">
              <Users className="w-3.5 h-3.5" />
              {sortedClassStudents.length} Students in {activeClassGroup}
            </span>
            <span className="text-[11px] text-slate-500">
              Template columns: Student Name, Email, Roll, Test Start Date, Test Link, Test Name, Candidate Score
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button type="button" variant="ghost" className="px-3.5 py-2 rounded-xl text-xs font-bold border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 flex items-center gap-1.5 transition disabled:opacity-50 disabled:cursor-not-allowed h-auto" onClick={handleDownloadTemplate}
              disabled={sortedClassStudents.length === 0}>
              <Download className="h-3.5 w-3.5" />
              <span>Download Template (.xlsx)</span>
            </Button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={handleFileSelected}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-gradient px-3.5 py-2 rounded-xl text-xs font-bold text-white shadow-sm flex items-center gap-1.5 cursor-pointer transition"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import Template</span>
            </button>

            {filteredAssessments.length > 0 && (
              <Button type="button" variant="outline" className="px-3.5 py-2 rounded-xl text-xs font-bold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center gap-1.5 transition h-auto" onClick={handleExportSaved}>
                <FileSpreadsheet className="h-3.5 w-3.5 text-slate-500" />
                <span>Export Data</span>
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card space-y-1">
          <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider block">
            Class Students
          </span>
          <div className="text-xl font-black text-slate-900">{kpis.totalStudents}</div>
          <span className="text-[11px] text-slate-500 font-semibold block truncate">
            {activeClassGroup}
          </span>
        </Card>

        <Card className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card space-y-1">
          <span className="text-[11px] text-amber-700 font-bold uppercase tracking-wider block">
            Tests Recorded
          </span>
          <div className="text-xl font-black text-slate-900">{kpis.testCount}</div>
          <span className="text-[11px] text-amber-700 font-semibold block">
            {filteredAssessments.length} total rows
          </span>
        </Card>

        <Card className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card space-y-1">
          <span className="text-[11px] text-emerald-700 font-bold uppercase tracking-wider block">
            Scored Entries
          </span>
          <div className="text-xl font-black text-emerald-900">{kpis.scoredCount}</div>
          <span className="text-[11px] text-emerald-700/80 font-semibold block">
            {kpis.coveragePct}% students scored
          </span>
        </Card>

        <Card className="bg-white p-4 rounded-2xl border border-slate-100 shadow-card space-y-1">
          <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider block">
            Avg Candidate Score
          </span>
          <div className="text-xl font-black text-slate-900">{kpis.avgScore}</div>
          <span className="text-[11px] text-slate-500 font-semibold block">
            Across scored tests
          </span>
        </Card>
      </div>

      {/* Saved Assessments Table */}
      <Card className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(1);
                }}
                placeholder="Search student, email, roll, or test..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-white font-medium text-slate-800 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20"
              />
            </div>

            <select
              aria-label="Filter by test name"
              value={testNameFilter}
              onChange={(e) => {
                setTestNameFilter(e.target.value);
                setPage(1);
              }}
              className="w-full sm:w-auto px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white font-bold text-slate-700 cursor-pointer focus:outline-none focus:border-amber-500"
            >
              <option value="all">All Tests ({availableTestNames.length})</option>
              {availableTestNames.map((tn) => (
                <option key={tn} value={tn}>
                  {tn}
                </option>
              ))}
            </select>
          </div>

          <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            Showing {paginatedAssessments.length} of {filteredAssessments.length}
          </div>
        </div>

        {assessmentsQuery.isLoading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
            <span className="text-xs font-medium">Loading skill assessments...</span>
          </div>
        ) : assessmentsQuery.isError ? (
          <div className="py-8 px-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{(assessmentsQuery.error as Error)?.message || "Failed to load skill assessments."}</span>
          </div>
        ) : filteredAssessments.length === 0 ? (
          <div className="py-12 text-center bg-slate-50/70 border border-dashed border-slate-200 rounded-xl space-y-3">
            <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="space-y-1">
              <p className="text-xs font-bold text-slate-700">
                No assessment records for {activeClassGroup}
              </p>
              <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                Click <strong>Download Template (.xlsx)</strong> to get the student list for this department, fill in Test Start Date, Test Link, Test Name, and Candidate Score, then click <strong>Import Template</strong>.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <Button type="button" variant="outline" className="px-3.5 py-2 rounded-xl text-xs font-bold border border-emerald-200 bg-white hover:bg-emerald-50 text-emerald-800 inline-flex items-center gap-1.5 disabled:opacity-50 h-auto" onClick={handleDownloadTemplate}
                disabled={sortedClassStudents.length === 0}>
                <Download className="h-3.5 w-3.5" />
                <span>Download Template (.xlsx)</span>
              </Button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import Filled Template</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <Table className="text-xs min-w-[980px]">
                <TableHeader className="static bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] whitespace-nowrap [&_tr]:hover:bg-transparent">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="p-3 w-[52px] text-center h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">S.No</TableHead>
                    <TableHead className="p-3 min-w-[160px] h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Student Name</TableHead>
                    <TableHead className="p-3 min-w-[190px] h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Email</TableHead>
                    <TableHead className="p-3 min-w-[120px] h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Roll</TableHead>
                    <TableHead className="p-3 min-w-[160px] h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Test Name</TableHead>
                    <TableHead className="p-3 w-[125px] h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Test Start Date</TableHead>
                    <TableHead className="p-3 w-[110px] text-center h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Test Link</TableHead>
                    <TableHead className="p-3 w-[120px] text-center h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Candidate Score</TableHead>
                    <TableHead className="p-3 min-w-[130px] h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Subject</TableHead>
                    <TableHead className="p-3 w-[70px] text-center h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-slate-100 bg-white text-slate-700">
                  {paginatedAssessments.map((row, idx) => (
                    <TableRow key={row.id} className="hover:bg-slate-50/60 transition-colors">
                      <TableCell className="p-3 text-center font-bold text-slate-500">
                        {(validPage - 1) * pageSize + idx + 1}
                      </TableCell>
                      <TableCell className="p-3 font-bold text-slate-900">{row.student_name || "—"}</TableCell>
                      <TableCell className="p-3 text-slate-600 font-medium">{row.student_email || "—"}</TableCell>
                      <TableCell className="p-3 font-mono font-bold text-slate-700">{row.roll_number || "—"}</TableCell>
                      <TableCell className="p-3 font-bold text-slate-800">{row.test_name}</TableCell>
                      <TableCell className="p-3 font-mono text-slate-600">{row.test_start_date || "—"}</TableCell>
                      <TableCell className="p-3 text-center">
                        {row.test_link ? (
                          <a
                            href={row.test_link}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 hover:underline"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Open</span>
                          </a>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </TableCell>
                      <TableCell className="p-3 text-center">
                        {row.candidate_score !== null && row.candidate_score !== undefined ? (
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-black">
                            {row.candidate_score}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">Pending</span>
                        )}
                      </TableCell>
                      <TableCell className="p-3 text-slate-600 font-semibold">
                        {row.subject}
                        {row.week_number ? (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                            W{row.week_number}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="p-3 text-center">
                        <button
                          type="button"
                          disabled={deletingId === row.id}
                          onClick={() => handleDeleteRow(row)}
                          aria-label="Delete assessment row"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer disabled:opacity-40"
                        >
                          {deletingId === row.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <Pagination
                currentPage={validPage}
                totalItems={totalItems}
                pageSize={pageSize}
                pageSizeOptions={[10, 25, 50, 100]}
                onPageChange={setPage}
                onPageSizeChange={(n) => {
                  setPageSize(n);
                  setPage(1);
                }}
              />
            </div>
          </>
        )}
      </Card>

      {/* Import Preview Modal */}
      {showImportModal && (
        <Dialog
          open={showImportModal}
          onOpenChange={(next) => {
            if (!next && !isImporting) setShowImportModal(false);
          }}
          ariaLabel="Preview Skill Assessment Import"
          overlayClassName="bg-slate-950/60 backdrop-blur-sm p-4"
          panelClassName="bg-white rounded-2xl border border-slate-200 shadow-card max-w-5xl w-full overflow-hidden flex flex-col max-h-[90vh] p-0 space-y-0"
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50">
            <div>
              <h3 className="text-sm font-black text-slate-900">Import Skill Assessment Preview</h3>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                File: <span className="font-bold text-slate-700">{selectedFileName}</span> • Target: {activeClassGroup}
                {effectiveSubject !== ALL_SUBJECTS_VALUE ? ` • ${effectiveSubject}` : ""}
              </p>
            </div>
            <button
              type="button"
              disabled={isImporting}
              onClick={() => setShowImportModal(false)}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer disabled:opacity-50"
              aria-label="Close import modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto min-h-0 flex-1">
            {/* Optional defaults applied only to blank cells */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/70">
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-amber-900 block">
                  Default Test Name (if blank)
                </label>
                <input
                  type="text"
                  value={defaultTestName}
                  onChange={(e) => setDefaultTestName(e.target.value)}
                  placeholder="e.g. Aptitude Assessment 1"
                  className="w-full text-xs px-3 py-1.5 rounded-lg border border-amber-200 bg-white font-semibold text-slate-800 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-amber-900 block">
                  Default Start Date (if blank)
                </label>
                <input
                  type="date"
                  value={defaultTestStartDate}
                  onChange={(e) => setDefaultTestStartDate(e.target.value)}
                  className="w-full text-xs px-3 py-1.5 rounded-lg border border-amber-200 bg-white font-semibold text-slate-800 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-amber-900 block">
                  Default Test Link (if blank)
                </label>
                <input
                  type="url"
                  value={defaultTestLink}
                  onChange={(e) => setDefaultTestLink(e.target.value)}
                  placeholder="https://..."
                  className="w-full text-xs px-3 py-1.5 rounded-lg border border-amber-200 bg-white font-semibold text-slate-800 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            {/* Validation summary pills */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                  Total: {validatedPreview.length}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                  <CheckCircle className="w-3 h-3" />
                  Valid: {validPreviewRows.length}
                </span>
                {errorPreviewRows.length > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />
                    Errors: {errorPreviewRows.length}
                  </span>
                )}
              </div>

              {errorPreviewRows.length > 0 && (
                <Button type="button" variant="ghost" className="px-3 py-1.5 rounded-lg text-[11px] font-bold border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center gap-1.5 h-auto" onClick={handleDownloadErrors}>
                  <Download className="w-3.5 h-3.5" />
                  Download Error Rows
                </Button>
              )}
            </div>

            {/* Preview Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <Table className="text-[11px] min-w-[820px]">
                <TableHeader className="static bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase [&_tr]:hover:bg-transparent">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="p-2.5 w-[44px] text-center h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Row</TableHead>
                    <TableHead className="p-2.5 w-[90px] h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Status</TableHead>
                    <TableHead className="p-2.5 h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Student</TableHead>
                    <TableHead className="p-2.5 h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Roll</TableHead>
                    <TableHead className="p-2.5 h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Email</TableHead>
                    <TableHead className="p-2.5 h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Test Name</TableHead>
                    <TableHead className="p-2.5 h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Start Date</TableHead>
                    <TableHead className="p-2.5 h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Score</TableHead>
                    <TableHead className="p-2.5 h-auto text-[length:inherit] font-[weight:inherit] tracking-[inherit] text-[color:inherit]">Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-slate-100">
                  {validatedPreview.slice(0, 150).map((row) => {
                    const hasError = row.errors.length > 0;
                    return (
                      <TableRow key={row.rowIndex} className={hasError ? "bg-rose-50/40" : ""}>
                        <TableCell className="p-2.5 text-center font-mono text-slate-500">{row.rowIndex}</TableCell>
                        <TableCell className="p-2.5">
                          {hasError ? (
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-black">Error</span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-black">
                              Ready ({row.matchedBy === "register_number" ? "reg" : row.matchedBy === "roll_number" ? "roll" : row.matchedBy === "email" ? "mail" : "id"})
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="p-2.5 font-bold text-slate-800">{row.studentName || "—"}</TableCell>
                        <TableCell className="p-2.5 font-mono text-slate-700">{row.roll || "—"}</TableCell>
                        <TableCell className="p-2.5 text-slate-600">{row.email || "—"}</TableCell>
                        <TableCell className="p-2.5 font-semibold text-slate-800">{row.testName || "—"}</TableCell>
                        <TableCell className="p-2.5 font-mono text-slate-600">{row.testStartDate || "—"}</TableCell>
                        <TableCell className="p-2.5 font-bold text-slate-800">{row.candidateScore ?? "—"}</TableCell>
                        <TableCell className="p-2.5 text-[10px]">
                          {hasError ? (
                            <span className="text-rose-700 font-bold">{row.errors.join("; ")}</span>
                          ) : row.warnings.length > 0 ? (
                            <span className="text-amber-700 font-semibold">{row.warnings.join("; ")}</span>
                          ) : (
                            <span className="text-emerald-700">OK</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              {validatedPreview.length > 150 && (
                <div className="px-3 py-2 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-100">
                  Previewing first 150 of {validatedPreview.length} rows. All valid rows will be imported.
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-100 bg-slate-50">
            <button
              type="button"
              disabled={isImporting}
              onClick={() => setShowImportModal(false)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-200 transition cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <Button type="button" variant="brand" className="btn-gradient px-5 py-2 rounded-xl text-xs font-bold text-white shadow-sm flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed h-auto border-0" disabled={isImporting || validPreviewRows.length === 0}
              onClick={handleCommitImport}>
              {isImporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>
                {isImporting
                  ? "Importing..."
                  : `Import ${validPreviewRows.length} Valid Row${validPreviewRows.length === 1 ? "" : "s"}`}
              </span>
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
};
