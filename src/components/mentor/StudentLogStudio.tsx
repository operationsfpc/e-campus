"use client";

import React, { useState, useMemo, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import {
  Award,
  BookOpen,
  Briefcase,
  AlertTriangle,
  Plus,
  Search,
  CheckCircle2,
  Trash2,
  ExternalLink,
  GraduationCap,
  Clock,
  Sparkles,
  Layers,
  FileText,
  UserCheck,
  Users,
  ArrowLeft,
  Eye,
  Phone,
  Mail,
  TrendingUp,
  X
} from "lucide-react";
import { apiFetch } from "@/lib/apiFetch";
import { useToast } from "@/context/ToastContext";
import { StudentDirectoryModal } from "./StudentDirectoryModal";
import { matchesStudentToClassGroup, parseCohort } from "@/lib/utils";
import { isActiveStudentStatus } from "@/lib/studentStatus";

interface StudentLogStudioProps {
  mentorId: string;
  mentorName: string;
  collegeId: string;
  slots: any[];
  students: any[];
  coursesList?: any[];
  subjectsList?: any[];
}

type LogCategory = "achievement" | "marks" | "placement" | "complaint";

export const StudentLogStudio: React.FC<StudentLogStudioProps> = ({
  mentorId,
  mentorName,
  collegeId,
  slots = [],
  students = [],
  coursesList = [],
  subjectsList = []
}) => {
  const { toast, confirm: showConfirm } = useToast();

  // Class Groups handled by this mentor (preserve slot section when stored separately)
  const mentorClassGroups = useMemo(() => {
    const groups = new Set<string>();
    slots
      .filter((s) => (s.mentorId === mentorId || s.mentorid === mentorId) && (!collegeId || !s.college_id || s.college_id === collegeId))
      .forEach((s) => {
        const cg = (s.classGroup || s.classgroup || "").trim();
        if (!cg) return;
        const sec = String(s.section || "").replace(/^sec(?:tion)?\s*[-:]?\s*/i, "").trim().toUpperCase();
        const label = sec && !parseCohort(cg).section ? `${cg} - ${sec}` : cg;
        groups.add(label);
      });
    return Array.from(groups).sort();
  }, [slots, mentorId, collegeId]);

  const [viewMode, setViewMode] = useState<"directory" | "studio">("directory");
  const [selectedClassGroup, setSelectedClassGroup] = useState<string>("");
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [studentSearch, setStudentSearch] = useState<string>("");
  const [activeCategory, setActiveCategory] = useState<LogCategory>("achievement");
  const [isStudentDirectoryOpen, setIsStudentDirectoryOpen] = useState<boolean>(false);

  // "" means "All Batches" (the first option) and is a valid selection —
  // the old auto-select treated it as unset and immediately overwrote the
  // user's "All" choice with the first batch. Only clear stale values.
  useEffect(() => {
    if (selectedClassGroup && !mentorClassGroups.includes(selectedClassGroup)) {
      setSelectedClassGroup("");
    }
  }, [mentorClassGroups, selectedClassGroup]);

  // Scope roster to mentor's college and assigned class groups (all or selected)
  const mentorScopedStudents = useMemo(() => {
    const campusStudents = students.filter(
      (s) =>
        isActiveStudentStatus(s.status) &&
        (!collegeId || !s.college_id || s.college_id === collegeId)
    );
    if (mentorClassGroups.length === 0) return campusStudents;
    return campusStudents.filter((s) =>
      mentorClassGroups.some((cg) => matchesStudentToClassGroup(s, cg, coursesList, subjectsList))
    );
  }, [students, collegeId, mentorClassGroups, coursesList, subjectsList]);

  // Filter students based on selected class group and search
  const filteredStudents = useMemo(() => {
    return mentorScopedStudents.filter((s) => {
      const matchesClass = !selectedClassGroup ||
        matchesStudentToClassGroup(s, selectedClassGroup, coursesList, subjectsList);
      const q = studentSearch.toLowerCase().trim();
      const matchesSearch =
        !q ||
        (s.name || "").toLowerCase().includes(q) ||
        (s.register_number || s.registerNumber || "").toLowerCase().includes(q) ||
        (s.roll_number || s.rollNumber || "").toLowerCase().includes(q) ||
        (s.email || "").toLowerCase().includes(q) ||
        (s.department || "").toLowerCase().includes(q);
      return matchesClass && matchesSearch;
    });
  }, [mentorScopedStudents, selectedClassGroup, studentSearch, coursesList, subjectsList]);

  const selectedStudent = useMemo(() => {
    return students.find((s) => s.id === selectedStudentId) || null;
  }, [students, selectedStudentId]);

  // Form States
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [logTitle, setLogTitle] = useState("");
  const [logDetails, setLogDetails] = useState("");
  // Inline field errors (F15) — shown under the field itself, not only as a toast.
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const clearFieldError = (key: string) =>
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: "" } : prev));

  // Category-specific fields
  // 1. Achievements
  const [achType, setAchType] = useState("Certification");
  const [achProofUrl, setAchProofUrl] = useState("");
  const [achDate, setAchDate] = useState(new Date().toISOString().slice(0, 10));

  // 2. Marks & Viva
  const [marksObtained, setMarksObtained] = useState<number | "">(85);
  const [maxMarks, setMaxMarks] = useState<number | "">(100);
  const [vivaRating, setVivaRating] = useState<number>(4);
  const [weakTopics, setWeakTopics] = useState("");

  // 3. Placement Readiness
  const [placementReadiness, setPlacementReadiness] = useState("Ready");
  const [leetcodeCount, setLeetcodeCount] = useState<number | "">(120);
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [interviewNotes, setInterviewNotes] = useState("");

  // 4. Complaints & Warnings
  const [complaintSeverity, setComplaintSeverity] = useState<"low" | "medium" | "high">("medium");
  const [complaintType, setComplaintType] = useState("Frequent Absenteeism");

  // Recent Logs State
  const [recentLogs, setRecentLogs] = useState<any[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  const fetchLogs = async () => {
    setIsLoadingLogs(true);
    try {
      const q = new URLSearchParams({ mentorId, collegeId });
      const res = await apiFetch<any>(`/api/mentor/student-logs?${q.toString()}`);
      if (res?.success && Array.isArray(res.logs)) {
        setRecentLogs(res.logs);
      }
    } catch (err: any) {
      console.warn("Failed to load logs:", err.message);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (mentorId) fetchLogs();
  }, [mentorId, collegeId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!selectedStudent) {
      errors.student = "Select a student from the list on the left first — pick a name, or open All students to choose one.";
    }
    if (!logTitle.trim()) {
      errors.title = "Give this log a short title (for example: Unit 3 assessment, hackathon win, or repeated absence).";
    }
    if (activeCategory === "marks") {
      const obtained = typeof marksObtained === "number" ? marksObtained : NaN;
      const maximum = typeof maxMarks === "number" ? maxMarks : NaN;
      if (Number.isNaN(maximum) || maximum <= 0) {
        errors.maxMarks = "Maximum marks must be above 0.";
      } else if (Number.isNaN(obtained) || obtained < 0 || obtained > maximum) {
        errors.marksObtained = `Marks obtained must be between 0 and ${maximum}.`;
      }
      if (!vivaRating || vivaRating < 1 || vivaRating > 5) {
        errors.vivaRating = "Pick a viva rating from 1 to 5.";
      }
    }
    if (activeCategory === "placement" && typeof leetcodeCount === "number" && leetcodeCount < 0) {
      errors.leetcodeCount = "LeetCode count cannot be negative — enter 0 if none solved yet.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      toast(Object.values(errors)[0], "error");
      return;
    }
    if (!selectedStudent) return;

    setIsSubmitting(true);
    try {
      let metrics: any = {};
      if (activeCategory === "achievement") {
        metrics = { achievementType: achType, proofUrl: achProofUrl, achievementDate: achDate };
      } else if (activeCategory === "marks") {
        metrics = { marksObtained, maxMarks, vivaRating, weakTopics };
      } else if (activeCategory === "placement") {
        metrics = { placementReadiness, leetcodeCount, portfolioUrl, interviewNotes };
      } else if (activeCategory === "complaint") {
        metrics = { severity: complaintSeverity, complaintType };
      }

      const res = await apiFetch<any>("/api/mentor/student-logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          college_id: selectedStudent.college_id || selectedStudent.collegeId || collegeId,
          mentor_id: mentorId,
          mentor_name: mentorName,
          student_id: selectedStudent.id,
          student_name: selectedStudent.name,
          student_reg_no: selectedStudent.register_number || selectedStudent.registerNumber || "",
          department: selectedStudent.department || "General",
          class_group: selectedClassGroup || selectedStudent.classGroup || "",
          subject: slots.find((s) => s.mentorId === mentorId)?.course || "Skill Development",
          category: activeCategory,
          title: logTitle.trim(),
          details: logDetails.trim(),
          metrics
        })
      });

      if (res?.success) {
        toast(`Recorded ${activeCategory} log for ${selectedStudent.name}!`, "success");
        setLogTitle("");
        setLogDetails("");
        setAchProofUrl("");
        setWeakTopics("");
        fetchLogs();
      } else {
        toast(res?.message || "Failed to record log", "error");
      }
    } catch (err: any) {
      toast(err.message || "Network error", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteLog = async (logId: string) => {
    if (!(await showConfirm({ message: "Are you sure you want to remove this log?", danger: true, confirmLabel: "Delete" }))) return;
    try {
      const res = await apiFetch<any>(`/api/mentor/student-logs?id=${encodeURIComponent(logId)}`, {
        method: "DELETE"
      });
      if (res?.success) {
        toast("Log removed", "success");
        setRecentLogs((prev) => prev.filter((l) => l.id !== logId));
      }
    } catch (e: any) {
      toast(e.message || "Failed to delete", "error");
    }
  };

  return (
    <div className="space-y-6">
      {viewMode === "directory" ? (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Top Header Card */}
          <Card className="bg-white border border-slate-100 p-6 rounded-2xl shadow-card flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                <Users className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-xl font-semibold tracking-tight text-slate-900">Students</h2>
                  <Badge variant="warning" className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 font-mono">
                    {filteredStudents.length} Students
                  </Badge>
                </div>
                <p className="text-xs text-slate-500 font-medium mt-1">
                  Full student roster, academic tracking, exam marks, achievements, and multi-role observation logs.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => setViewMode("studio")}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-2 shadow-card transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add observation</span>
              </button>
              <div className="bg-slate-50 px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700">
                <span className="text-amber-700 font-black">{recentLogs.length}</span> Total Logs Recorded
              </div>
            </div>
          </Card>

          {/* Filter & Search Bar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
            {/* Batch Filter */}
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <label htmlFor="student-log-directory-batch" className="text-xs font-black text-slate-700 uppercase tracking-wider shrink-0">
                Filter Batch:
              </label>
              <select
                id="student-log-directory-batch"
                value={selectedClassGroup}
                onChange={(e) => setSelectedClassGroup(e.target.value)}
                className="h-10 px-3 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 bg-slate-50 focus:bg-white outline-none focus:ring-2 focus:ring-amber-500/20 max-w-xs w-full"
              >
                <option value="">All Batches / Class Groups ({mentorClassGroups.length})</option>
                {mentorClassGroups.map((cg) => (
                  <option key={cg} value={cg}>
                    {cg}
                  </option>
                ))}
              </select>
            </div>

            {/* Live Search */}
            <div className="relative flex-1 max-w-md w-full">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
              <input
                type="text"
                id="student-log-directory-search"
                aria-label="Search students"
                placeholder="Search students"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                className="w-full pl-10 pr-9 h-10 border border-slate-200 rounded-xl text-xs font-medium bg-slate-50 focus:bg-white outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
              />
              {studentSearch && (
                <button
                  type="button"
                  onClick={() => setStudentSearch("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Student Grid Roster */}
          {filteredStudents.length === 0 ? (
            <div className="bg-white rounded-3xl p-12 border border-slate-200 text-center text-slate-500 space-y-3 shadow-2xs">
              <Users className="w-12 h-12 mx-auto text-slate-300" />
              <p className="text-sm font-bold text-slate-700">No students found matching your search</p>
              <p className="text-xs text-slate-500">Try adjusting your batch filter or search query.</p>
              {studentSearch && (
                <button
                  type="button"
                  onClick={() => setStudentSearch("")}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                >
                  Clear Search
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredStudents.map((st) => {
                const regNo = st.register_number || st.registerNumber || st.roll_number || st.rollNumber || "ID N/A";
                const classGrp = st.classGroup || st.classgroup || "General Batch";
                const dept = st.department || "General";
                const sem = st.semester || "Semester 1";

                return (
                  <div
                    key={st.id}
                    className="bg-white rounded-2xl border border-slate-200/90 hover:border-amber-400/80 p-5 shadow-2xs hover:shadow-md transition flex flex-col justify-between gap-4 group"
                  >
                    <div>
                      {/* Top Row: Avatar & Basic Details */}
                      <div className="flex items-start gap-3.5">
                        {st.avatar ? (
                          <img
                            src={st.avatar}
                            alt={st.name}
                            className="w-12 h-12 rounded-2xl object-cover border border-amber-500/20 shadow-xs shrink-0"
                          />
                        ) : (
                          <Avatar className="w-12 h-12 rounded-2xl shadow-xs shrink-0 [&_span]:rounded-2xl [&_span]:bg-gradient-to-br [&_span]:from-amber-500 [&_span]:to-amber-700 [&_span]:text-lg [&_span]:font-black">
                            <AvatarFallback>{(st.name || "S").charAt(0).toUpperCase()}</AvatarFallback>
                          </Avatar>
                        )}
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-black text-slate-900 truncate group-hover:text-amber-700 transition-colors" title={st.name}>
                            {st.name}
                          </h3>
                          <Badge variant="secondary" className="inline-block px-2 py-0.5 rounded-md text-xs font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200 mt-1">
                            {regNo}
                          </Badge>
                          <p className="text-xs text-slate-500 font-medium mt-1 truncate" title={`${dept} · ${classGrp} · ${sem}`}>
                            {dept} · {classGrp} · {sem}
                          </p>
                        </div>
                      </div>

                      {/* Contacts & Tags */}
                      <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap gap-2 text-xs text-slate-500">
                        {st.email && (
                          <span className="flex items-center gap-1 truncate max-w-full text-xs text-slate-600">
                            <Mail className="w-3 h-3 text-slate-500 shrink-0" />
                            <span className="truncate">{st.email}</span>
                          </span>
                        )}
                        {st.phone && (
                          <span className="flex items-center gap-1 text-xs text-slate-600">
                            <Phone className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>{st.phone}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStudentId(st.id);
                          setIsStudentDirectoryOpen(true);
                        }}
                        className="w-full py-2 px-3 rounded-xl text-xs font-bold bg-slate-100 hover:bg-amber-100 text-slate-800 hover:text-amber-900 border border-slate-200 flex items-center justify-center gap-1.5 transition cursor-pointer"
                        title="View profile"
                      >
                        <Eye className="w-3.5 h-3.5 text-amber-700" />
                        <span>Profile</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStudentId(st.id);
                          if (st.classGroup || st.classgroup) {
                            setSelectedClassGroup(st.classGroup || st.classgroup);
                          }
                          setViewMode("studio");
                        }}
                        className="w-full py-2 px-3 rounded-xl text-xs font-bold bg-slate-900 hover:bg-black text-white flex items-center justify-center gap-1.5 shadow-xs transition hover:scale-101 cursor-pointer"
                        title="Add observation for this student"
                      >
                        <Plus className="w-3.5 h-3.5 text-amber-400" />
                        <span>Add observation</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Top Header Card */}
          <Card className="bg-white border border-slate-100 p-6 rounded-2xl shadow-card flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setViewMode("directory")}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-900 flex items-center gap-1.5 border border-slate-200 transition cursor-pointer mr-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-slate-900" />
                  <span>Back to Directory</span>
                </button>
                <div className="flex items-center gap-2">
                  <GraduationCap className="h-6 w-6 text-amber-700" />
                  <h2 className="text-xl font-semibold tracking-tight text-slate-900">Student log</h2>
                </div>
              </div>
              <p className="text-xs text-slate-500 font-medium mt-1">
                Log student achievements, assessment marks, placement readiness, or complaints for your course batches.
              </p>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => setIsStudentDirectoryOpen(true)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-2 shadow-card transition cursor-pointer"
              >
                <Users className="w-4 h-4" />
                <span>All students</span>
                <span className="px-1.5 py-0.2 rounded-full text-xs bg-white/15 text-white font-mono">
                  {students.length}
                </span>
              </button>
              <div className="bg-slate-50 px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700">
                <span className="text-amber-700 font-black">{recentLogs.length}</span> Total Logs Recorded
              </div>
            </div>
          </Card>

          {/* Main Grid: Left Selector, Right Multi-Tab Studio */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Course & Student Selection (4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-3">
            <label htmlFor="student-log-batch" className="text-xs font-black text-slate-900 uppercase tracking-wider block">
              1. Select Batch / Class Group
            </label>
            <select
              id="student-log-batch"
              value={selectedClassGroup}
              onChange={(e) => {
                setSelectedClassGroup(e.target.value);
                setSelectedStudentId("");
              }}
              className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 bg-slate-50 focus:bg-white outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
            >
              <option value="">All My Class Groups ({mentorClassGroups.length})</option>
              {mentorClassGroups.map((cg) => (
                <option key={cg} value={cg}>
                  {cg}
                </option>
              ))}
            </select>

            <div className="pt-2">
              <label htmlFor="student-log-student-search" className="text-xs font-black text-slate-900 uppercase tracking-wider block mb-2">
                2. Select Course Student
              </label>
              <div className="relative mb-2">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  id="student-log-student-search"
                  placeholder="Search student name or roll..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  className="w-full pl-8 pr-3 h-9 border border-slate-200 rounded-xl text-xs font-medium bg-slate-50 focus:bg-white outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl">
                {filteredStudents.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">No students found</div>
                ) : (
                  filteredStudents.map((st) => {
                    const isSelected = st.id === selectedStudentId;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => { setSelectedStudentId(st.id); clearFieldError("student"); }}
                        className={`w-full text-left p-3 flex items-center justify-between transition-colors cursor-pointer ${
                          isSelected ? "bg-amber-50 border-l-4 border-amber-500" : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <p className="text-xs font-extrabold text-slate-900 truncate">{st.name}</p>
                          <span className="text-xs text-slate-500 font-bold block truncate">
                            {st.register_number || st.registerNumber || st.roll_number || "No Reg No"} •{" "}
                            {st.classGroup || st.classgroup || "Batch"}
                          </span>
                        </div>
                        {isSelected && <CheckCircle2 className="h-4 w-4 text-amber-700 shrink-0" />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {selectedStudent && (
              <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-xl space-y-1 mt-2">
                <p className="text-xs uppercase font-semibold text-amber-800 tracking-wider">Selected student</p>
                <p className="text-xs font-black text-slate-900">{selectedStudent.name}</p>
                <p className="text-xs font-bold text-slate-600">
                  {selectedStudent.department || "Dept"} • {selectedStudent.email || "No Email"}
                </p>
              </div>
            )}
            {fieldErrors.student && (
              <p role="alert" className="text-xs font-semibold text-rose-700">{fieldErrors.student}</p>
            )}
          </div>
        </div>

        {/* Right Column: Logging Studio (8 cols) */}
        <div className="lg:col-span-8">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-sm space-y-5">
            {/* Category Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-4">
              {[
                { id: "achievement", label: "Achievements", icon: Award },
                { id: "marks", label: "Marks & Viva", icon: BookOpen },
                { id: "placement", label: "Placement Readiness", icon: Briefcase },
                { id: "complaint", label: "Complaints & Warnings", icon: AlertTriangle }
              ].map((tab) => {
                const isActive = activeCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveCategory(tab.id as LogCategory)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                      isActive
                        ? "bg-slate-900 text-white shadow-sm ring-1 ring-slate-800 font-black"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/80"
                    }`}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="student-log-title" className="text-xs font-bold text-slate-700 block mb-1">
                  Title / Subject of Record <span className="text-rose-600">*</span>
                </label>
                <input
                  id="student-log-title"
                  aria-invalid={Boolean(fieldErrors.title)}
                  aria-describedby={fieldErrors.title ? "student-log-title-error" : undefined}
                  type="text"
                  required
                  placeholder={
                    activeCategory === "achievement"
                      ? "e.g. 1st Place at Smart India Hackathon / AWS Cloud Certified"
                      : activeCategory === "marks"
                      ? "e.g. Unit 3 Full Stack Assessment & Viva"
                      : activeCategory === "placement"
                      ? "e.g. Solved 150+ LeetCode problems & Full Stack Project Demo"
                      : "e.g. Repeated Absenteeism & Missed Project Deadline"
                  }
                  value={logTitle}
                  onChange={(e) => { setLogTitle(e.target.value); clearFieldError("title"); }}
                  className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
                {fieldErrors.title && (
                  <p id="student-log-title-error" role="alert" className="mt-1 text-xs font-semibold text-rose-700">{fieldErrors.title}</p>
                )}
              </div>

              {/* Category-Specific Form Inputs */}
              {activeCategory === "achievement" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="student-log-ach-type" className="text-xs font-bold text-slate-700 block mb-1">Achievement Type</label>
                    <select
                      id="student-log-ach-type"
                      value={achType}
                      onChange={(e) => setAchType(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-bold bg-white"
                    >
                      <option value="Certification">Industry Certification</option>
                      <option value="Hackathon">Hackathon / Competition</option>
                      <option value="Coding Badge">Coding Platform Milestone</option>
                      <option value="Academic Project">Project Publication</option>
                      <option value="Extracurricular">Extracurricular / Club</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="student-log-ach-date" className="text-xs font-bold text-slate-700 block mb-1">Date Achieved</label>
                    <input
                      id="student-log-ach-date"
                      type="date"
                      value={achDate}
                      onChange={(e) => setAchDate(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-medium"
                    />
                  </div>
                  <div>
                    <label htmlFor="student-log-proof" className="text-xs font-bold text-slate-700 block mb-1">Certificate / Proof Link</label>
                    <input
                      id="student-log-proof"
                      type="url"
                      placeholder="https://drive.google.com/..."
                      value={achProofUrl}
                      onChange={(e) => setAchProofUrl(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-medium"
                    />
                  </div>
                </div>
              )}

              {activeCategory === "marks" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="student-log-marks-obtained" className="text-xs font-bold text-slate-700 block mb-1">Marks Obtained</label>
                    <input
                      id="student-log-marks-obtained"
                      aria-invalid={Boolean(fieldErrors.marksObtained)}
                      type="number"
                      value={marksObtained}
                      onChange={(e) => { setMarksObtained(e.target.value === "" ? "" : Number(e.target.value)); clearFieldError("marksObtained"); }}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-bold"
                    />
                    {fieldErrors.marksObtained && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">{fieldErrors.marksObtained}</p>}
                  </div>
                  <div>
                    <label htmlFor="student-log-max-marks" className="text-xs font-bold text-slate-700 block mb-1">Maximum Marks</label>
                    <input
                      id="student-log-max-marks"
                      aria-invalid={Boolean(fieldErrors.maxMarks)}
                      type="number"
                      value={maxMarks}
                      onChange={(e) => { setMaxMarks(e.target.value === "" ? "" : Number(e.target.value)); clearFieldError("maxMarks"); }}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-bold"
                    />
                    {fieldErrors.maxMarks && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">{fieldErrors.maxMarks}</p>}
                  </div>
                  <div>
                    <label htmlFor="student-log-viva" className="text-xs font-bold text-slate-700 block mb-1">Viva Performance (1-5)</label>
                    <select
                      id="student-log-viva"
                      value={vivaRating}
                      onChange={(e) => setVivaRating(Number(e.target.value))}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-bold bg-white"
                    >
                      <option value={5}>5 - Outstanding</option>
                      <option value={4}>4 - Good</option>
                      <option value={3}>3 - Average</option>
                      <option value={2}>2 - Needs Improvement</option>
                      <option value={1}>1 - Unsatisfactory</option>
                    </select>
                  </div>
                </div>
              )}

              {activeCategory === "placement" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="student-log-readiness" className="text-xs font-bold text-slate-700 block mb-1">Readiness Level</label>
                    <select
                      id="student-log-readiness"
                      value={placementReadiness}
                      onChange={(e) => setPlacementReadiness(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-bold bg-white"
                    >
                      <option value="Ready">Placement Ready </option>
                      <option value="Needs Polish">Needs Polish </option>
                      <option value="Struggling">Struggling / Needs Training </option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="student-log-leetcode" className="text-xs font-bold text-slate-700 block mb-1">LeetCode Solved</label>
                    <input
                      id="student-log-leetcode"
                      aria-invalid={Boolean(fieldErrors.leetcodeCount)}
                      type="number"
                      value={leetcodeCount}
                      onChange={(e) => { setLeetcodeCount(e.target.value === "" ? "" : Number(e.target.value)); clearFieldError("leetcodeCount"); }}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-bold"
                    />
                    {fieldErrors.leetcodeCount && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">{fieldErrors.leetcodeCount}</p>}
                  </div>
                  <div>
                    <label htmlFor="student-log-portfolio" className="text-xs font-bold text-slate-700 block mb-1">Portfolio / GitHub Link</label>
                    <input
                      id="student-log-portfolio"
                      type="url"
                      placeholder="https://github.com/..."
                      value={portfolioUrl}
                      onChange={(e) => setPortfolioUrl(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-medium"
                    />
                  </div>
                </div>
              )}

              {activeCategory === "complaint" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="student-log-concern" className="text-xs font-bold text-slate-700 block mb-1">Concern Nature</label>
                    <select
                      id="student-log-concern"
                      value={complaintType}
                      onChange={(e) => setComplaintType(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-bold bg-white"
                    >
                      <option value="Frequent Absenteeism">Frequent Absenteeism / Late Punch</option>
                      <option value="Behavioral Issue">Behavioral Issue</option>
                      <option value="Incomplete Assignments">Incomplete Assignments</option>
                      <option value="Academic Warning">Academic Slow Pace / Fails Assessments</option>
                      <option value="Proxy Attendance Attempt">Proxy Attendance Observed</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="student-log-severity" className="text-xs font-bold text-slate-700 block mb-1">Severity Flag</label>
                    <select
                      id="student-log-severity"
                      value={complaintSeverity}
                      onChange={(e) => setComplaintSeverity(e.target.value as any)}
                      className="w-full h-10 px-3 border border-slate-200 rounded-xl text-xs font-bold bg-white"
                    >
                      <option value="low">Low - Warning Notice</option>
                      <option value="medium">Medium - Needs CM Attention</option>
                      <option value="high">High - Critical Escalation</option>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="student-log-details" className="text-xs font-bold text-slate-700 block mb-1">Detailed Remarks / Feedback</label>
                <textarea
                  id="student-log-details"
                  rows={3}
                  placeholder="Provide detailed observation, marks feedback, or context for CM..."
                  value={logDetails}
                  onChange={(e) => setLogDetails(e.target.value)}
                  className="w-full p-3 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button type="submit" variant="warning" className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-extrabold rounded-xl text-xs shadow-md transition flex items-center gap-2 h-auto"
                  disabled={isSubmitting || !selectedStudent}>
                  <Plus className="h-4 w-4" />
                  {isSubmitting
                    ? "Recording..."
                    : activeCategory === "achievement"
                    ? "Record achievement"
                    : activeCategory === "marks"
                    ? "Record marks"
                    : activeCategory === "placement"
                    ? "Record placement readiness"
                    : "Record concern"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* Bottom Ledger: Recent Logs by This Mentor */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-slate-500" />
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">
              Recent Logs Recorded for Course Students
            </h3>
          </div>
          <span className="text-xs font-bold text-slate-500">{recentLogs.length} Records</span>
        </div>

        {recentLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No logs recorded yet. Use the form above to log achievements, viva marks, or complaints.
          </div>
        ) : (
          <Table containerClassName="min-w-0" className="min-w-[640px] text-left text-xs">
              <TableHeader>
                <TableRow className="bg-slate-50 border-b border-slate-100 text-xs font-black uppercase text-slate-500 hover:bg-slate-50">
                  <TableHead className="p-3 text-slate-500 font-black">Category</TableHead>
                  <TableHead className="p-3 text-slate-500 font-black">Student</TableHead>
                  <TableHead className="p-3 text-slate-500 font-black">Title & Summary</TableHead>
                  <TableHead className="p-3 text-slate-500 font-black">Date</TableHead>
                  <TableHead className="p-3 text-right text-slate-500 font-black">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentLogs.map((log) => {
                  const isComplaint = log.category === "complaint";
                  const isAch = log.category === "achievement";
                  return (
                    <TableRow key={log.id} className="hover:bg-slate-50/80">
                      <TableCell className="p-3">
                        <Badge variant="destructive" className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-black uppercase border ${
                            isComplaint
                              ? "bg-rose-50 text-rose-800 border-rose-200"
                              : isAch
                              ? "bg-amber-50 text-amber-800 border-amber-200"
                              : "bg-slate-50 text-slate-800 border-slate-200"
                          }`}>
                          {log.category}
                        </Badge>
                      </TableCell>
                      <TableCell className="p-3 font-extrabold text-slate-900">
                        {log.student_name}
                        <span className="text-xs text-slate-500 font-medium block">
                          {log.student_reg_no || "No Reg"} • {log.class_group}
                        </span>
                      </TableCell>
                      <TableCell className="p-3 max-w-xs">
                        <p className="font-extrabold text-slate-800">{log.title}</p>
                        {log.details && (
                          <p className="text-xs text-slate-500 truncate mt-0.5">{log.details}</p>
                        )}
                      </TableCell>
                      <TableCell className="p-3 font-mono text-xs text-slate-500">
                        {log.created_at ? log.created_at.slice(0, 10) : "Today"}
                      </TableCell>
                      <TableCell className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteLog(log.id)}
                          className="p-1 hover:bg-rose-50 text-slate-500 hover:text-rose-700 rounded-lg transition-colors cursor-pointer"
                          title="Remove Log"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
        )}
      </div>
    </div>
  )}

      {/* Student 360 Directory & Profile Modal */}
      <StudentDirectoryModal
        isOpen={isStudentDirectoryOpen}
        onClose={() => setIsStudentDirectoryOpen(false)}
        students={mentorScopedStudents}
        mentorClassGroups={mentorClassGroups}
        collegeId={collegeId}
        mentorId={mentorId}
        mentorName={mentorName}
        coursesList={coursesList}
        subjectsList={subjectsList}
        initialSelectedStudentId={selectedStudentId}
        onSelectStudentForLog={(s) => {
          setSelectedStudentId(s.id);
          if (s.classGroup || s.classgroup) {
            setSelectedClassGroup(s.classGroup || s.classgroup);
          }
          setViewMode("studio");
          setIsStudentDirectoryOpen(false);
        }}
      />
    </div>
  );
};
