"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  Search,
  Users,
  GraduationCap,
  Mail,
  Phone,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  FileText,
  UserCheck,
  ShieldAlert,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  Star,
  Plus,
  Layers
} from "lucide-react";
import { apiFetch } from "@/lib/apiFetch";
import { useToast } from "@/context/ToastContext";
import { matchesStudentToClassGroup } from "@/lib/utils";

interface StudentDirectoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: any[];
  mentorClassGroups: string[];
  collegeId: string;
  mentorId: string;
  mentorName: string;
  coursesList?: any[];
  subjectsList?: any[];
  onSelectStudentForLog?: (student: any) => void;
  initialSelectedStudentId?: string;
}

type ProfileSubTab = "tracker" | "marks" | "achievements" | "attendance" | "logs";

export const StudentDirectoryModal: React.FC<StudentDirectoryModalProps> = ({
  isOpen,
  onClose,
  students = [],
  mentorClassGroups = [],
  collegeId,
  mentorId,
  mentorName,
  coursesList = [],
  subjectsList = [],
  onSelectStudentForLog,
  initialSelectedStudentId
}) => {
  const { toast } = useToast();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedClassGroup, setSelectedClassGroup] = useState<string>("");
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<ProfileSubTab>("tracker");

  // Attendance date grouping & accordion state
  const [selectedAttendanceDate, setSelectedAttendanceDate] = useState<string>("all");
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});

  // Live 360 profile state
  const [profileData, setProfileData] = useState<any>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Filter students by mentor's college + assigned class groups + search
  const filteredStudents = useMemo(() => {
    const campusStudents = students.filter(
      (s) => !collegeId || !s.college_id || s.college_id === collegeId
    );
    return campusStudents.filter((s) => {
      const matchesClass = selectedClassGroup
        ? matchesStudentToClassGroup(s, selectedClassGroup, coursesList, subjectsList)
        : (mentorClassGroups.length === 0 || mentorClassGroups.some((cg) => matchesStudentToClassGroup(s, cg, coursesList, subjectsList)));
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        (s.name || "").toLowerCase().includes(q) ||
        (s.register_number || s.registerNumber || "").toLowerCase().includes(q) ||
        (s.roll_number || s.rollNumber || "").toLowerCase().includes(q) ||
        (s.email || "").toLowerCase().includes(q) ||
        (s.department || "").toLowerCase().includes(q);
      return matchesClass && matchesSearch;
    });
  }, [students, collegeId, mentorClassGroups, selectedClassGroup, searchQuery, coursesList, subjectsList]);

  // Set initial selected student if passed
  useEffect(() => {
    if (isOpen && initialSelectedStudentId) {
      setSelectedStudentId(initialSelectedStudentId);
    }
  }, [isOpen, initialSelectedStudentId]);

  // Default selection to first student when list changes
  useEffect(() => {
    if (initialSelectedStudentId && filteredStudents.some((s) => s.id === initialSelectedStudentId)) {
      return;
    }
    if (filteredStudents.length > 0) {
      if (!selectedStudentId || !filteredStudents.some((s) => s.id === selectedStudentId)) {
        setSelectedStudentId(filteredStudents[0].id);
      }
    } else {
      setSelectedStudentId("");
      setProfileData(null);
    }
  }, [filteredStudents, selectedStudentId, initialSelectedStudentId]);

  // The attendance-date filter belongs to the previous student — reset it
  // whenever the selected student changes, or the new student shows empty.
  useEffect(() => {
    setSelectedAttendanceDate("all");
  }, [selectedStudentId]);

  // Fetch live 360 profile whenever selectedStudentId changes
  const fetchStudentProfile = async (sId: string) => {
    if (!sId) return;
    setIsLoadingProfile(true);
    setProfileError(null);
    try {
      const res = await apiFetch<any>(`/api/mentor/students/${encodeURIComponent(sId)}/profile`);
      if (res?.success) {
        setProfileData(res);
      } else {
        setProfileError(res?.message || "Failed to load live student profile");
      }
    } catch (err: any) {
      setProfileError(err?.message || "Network error loading student details");
    } finally {
      setIsLoadingProfile(false);
    }
  };

  useEffect(() => {
    if (isOpen && selectedStudentId) {
      fetchStudentProfile(selectedStudentId);
    }
  }, [isOpen, selectedStudentId]);

  // Group attendance records by dateStr
  const groupedAttendance = useMemo(() => {
    const records: any[] = profileData?.attendance?.records || [];
    const map: Record<string, any[]> = {};
    for (const r of records) {
      const d = r.dateStr || "Unknown Date";
      if (!map[d]) map[d] = [];
      map[d].push(r);
    }
    return map;
  }, [profileData?.attendance?.records]);

  const uniqueAttendanceDates = useMemo(() => {
    return Object.keys(groupedAttendance).sort((a, b) => b.localeCompare(a));
  }, [groupedAttendance]);

  const visibleAttendanceDates = useMemo(() => {
    if (selectedAttendanceDate === "all") return uniqueAttendanceDates;
    return uniqueAttendanceDates.filter((d) => d === selectedAttendanceDate);
  }, [uniqueAttendanceDates, selectedAttendanceDate]);

  const toggleDateAccordion = (dateStr: string) => {
    setExpandedDates((prev) => {
      const currentState = prev[dateStr];
      const isDefaultOpen = selectedAttendanceDate !== "all" || uniqueAttendanceDates.indexOf(dateStr) < 3;
      const effectiveState = currentState !== undefined ? currentState : isDefaultOpen;
      return {
        ...prev,
        [dateStr]: !effectiveState
      };
    });
  };

  const isDateOpen = (dateStr: string, index: number) => {
    if (expandedDates[dateStr] !== undefined) {
      return expandedDates[dateStr];
    }
    return selectedAttendanceDate !== "all" || index < 3;
  };

  if (!isOpen) return null;

  const currentSelectedStudent = students.find((s) => s.id === selectedStudentId);
  const student = profileData?.student || currentSelectedStudent;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-7xl h-[92vh] max-h-[960px] bg-slate-50 border border-slate-200 rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        
        {/* Top Header Bar */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black tracking-tight text-white">Student 360° Directory & Profile Hub</h2>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  {filteredStudents.length} Students Assigned
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Up-to-date academic performance, exam marks, assignments, achievements, and multi-role observation logs
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => fetchStudentProfile(selectedStudentId)}
              disabled={isLoadingProfile || !selectedStudentId}
              title="Refresh live data"
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingProfile ? "animate-spin text-amber-400" : ""}`} />
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body: Left Master Roster (35%) + Right 360 Detail View (65%) */}
        <div className="flex-1 flex overflow-hidden">
          
          {/* Left Column: Student Roster */}
          <div className="w-full sm:w-80 md:w-96 border-r border-slate-200 bg-white flex flex-col shrink-0">
            {/* Filters */}
            <div className="p-3.5 border-b border-slate-100 bg-slate-50/70 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search name, roll no, reg no..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs font-medium rounded-xl border border-slate-200 bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>

              {mentorClassGroups.length > 0 && (
                <select
                  value={selectedClassGroup}
                  onChange={(e) => setSelectedClassGroup(e.target.value)}
                  aria-label="Filter by batch / class group"
                  className="w-full px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-amber-500"
                >
                  <option value="">All My Class Groups ({mentorClassGroups.length})</option>
                  {mentorClassGroups.map((cg) => (
                    <option key={cg} value={cg}>
                      {cg}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Student List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {filteredStudents.length === 0 ? (
                <div className="p-8 text-center text-slate-400">
                  <GraduationCap className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  <p className="text-xs font-medium">No students match your filter.</p>
                </div>
              ) : (
                filteredStudents.map((s) => {
                  const isSelected = s.id === selectedStudentId;
                  const regOrRoll = s.register_number || s.roll_number || s.registerNumber || "No ID";
                  const initial = (s.name || "S").charAt(0).toUpperCase();

                  return (
                    <button
                      key={s.id}
                      onClick={() => setSelectedStudentId(s.id)}
                      className={`w-full text-left p-3.5 flex items-center gap-3 transition-colors ${
                        isSelected
                          ? "bg-amber-50/80 border-r-4 border-amber-600"
                          : "hover:bg-slate-50 text-slate-700"
                      }`}
                    >
                      {/* Avatar */}
                      <div className="relative shrink-0">
                        {s.avatar ? (
                          <img
                            src={s.avatar}
                            alt={s.name}
                            className="w-10 h-10 rounded-2xl object-cover border border-slate-200 shadow-xs"
                          />
                        ) : (
                          <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-black text-sm shadow-xs ${
                            isSelected ? "bg-amber-600 text-white" : "bg-slate-100 text-slate-700 border border-slate-200"
                          }`}>
                            {initial}
                          </div>
                        )}
                      </div>

                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <p className={`text-xs font-bold truncate ${isSelected ? "text-amber-950" : "text-slate-900"}`}>
                            {s.name}
                          </p>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {regOrRoll}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {s.department || "General"} · {s.classGroup || s.classgroup || "Batch"}
                        </p>
                        {s.phone && (
                          <p className="text-[10px] text-slate-400 mt-0.5 truncate flex items-center gap-1">
                            <Phone className="w-2.5 h-2.5" /> {s.phone}
                          </p>
                        )}
                      </div>

                      <ChevronRight className={`w-4 h-4 shrink-0 transition-transform ${isSelected ? "text-amber-600 translate-x-0.5" : "text-slate-300"}`} />
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: 360° Comprehensive Profile */}
          <div className="flex-1 flex flex-col overflow-y-auto bg-slate-50">
            {!student ? (
              <div className="flex-1 flex items-center justify-center p-8 text-center text-slate-400">
                <div>
                  <Users className="w-12 h-12 mx-auto mb-3 opacity-20" />
                  <p className="text-sm font-bold text-slate-600">Select a student from the list</p>
                  <p className="text-xs text-slate-400 mt-1">Review live profile details, marks, assignments, and multi-role logs</p>
                </div>
              </div>
            ) : (
              <div className="p-6 space-y-6">

                {/* Student Hero Profile Card */}
                <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                  <div className="flex items-center gap-4">
                    {student.avatar ? (
                      <img
                        src={student.avatar}
                        alt={student.name}
                        className="w-16 h-16 rounded-3xl object-cover border-2 border-amber-500/30 shadow-md"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-amber-500 to-amber-700 text-white flex items-center justify-center font-black text-2xl shadow-md">
                        {(student.name || "S").charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-lg font-black text-slate-900">{student.name}</h3>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                          {student.register_number || student.roll_number || "ID N/A"}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-medium mt-1">
                        {student.department || "General"} · {student.classGroup || student.classgroup || "Batch"} · {student.semester || "Semester 1"}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5 font-medium">
                        {student.college_name || "Assigned Campus"}
                      </p>
                    </div>
                  </div>

                  {/* Right Contact Chips & Shortcut Action */}
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                    <div className="space-y-1">
                      {student.email && (
                        <a
                          href={`mailto:${student.email}`}
                          className="flex items-center gap-1.5 text-xs text-slate-600 hover:text-amber-600 font-medium transition-colors"
                        >
                          <Mail className="w-3.5 h-3.5 text-slate-400" />
                          <span>{student.email}</span>
                        </a>
                      )}
                      {student.phone && (
                        <a
                          href={`tel:${student.phone}`}
                          className="flex items-center gap-1.5 text-xs text-slate-600 hover:text-emerald-600 font-medium transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          <span>{student.phone}</span>
                        </a>
                      )}
                    </div>

                    {onSelectStudentForLog && (
                      <button
                        onClick={() => {
                          onSelectStudentForLog(student);
                          onClose();
                        }}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-black text-white flex items-center gap-1.5 shadow-sm transition-all hover:scale-102"
                      >
                        <Plus className="w-3.5 h-3.5 text-amber-400" />
                        Log Observation
                      </button>
                    )}
                  </div>
                </div>

                {/* Metric Summary Ribbon */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                    <div className="flex items-center justify-between text-slate-400 text-xs font-semibold mb-1">
                      <span>Attendance</span>
                      <TrendingUp className="w-4 h-4 text-emerald-500" />
                    </div>
                    <p className="text-xl font-black text-slate-900">
                      {profileData?.attendance?.summary?.percentage ?? 100}%
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {profileData?.attendance?.summary?.presentCount ?? 0} Present / {profileData?.attendance?.summary?.totalSessions ?? 0} Sessions
                    </p>
                  </div>

                  <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                    <div className="flex items-center justify-between text-slate-400 text-xs font-semibold mb-1">
                      <span>Exams Taken</span>
                      <BookOpen className="w-4 h-4 text-amber-700" />
                    </div>
                    <p className="text-xl font-black text-slate-900">
                      {profileData?.examMarks?.length ?? 0}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Graded evaluations</p>
                  </div>

                  <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                    <div className="flex items-center justify-between text-slate-400 text-xs font-semibold mb-1">
                      <span>Achievements</span>
                      <Award className="w-4 h-4 text-amber-500" />
                    </div>
                    <p className="text-xl font-black text-slate-900">
                      {profileData?.achievements?.length ?? 0}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Certificates & Awards</p>
                  </div>

                  <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                    <div className="flex items-center justify-between text-slate-400 text-xs font-semibold mb-1">
                      <span>All Authority Logs</span>
                      <Star className="w-4 h-4 text-amber-700" />
                    </div>
                    <p className="text-xl font-black text-slate-900">
                      {profileData?.multiRoleLogs?.length ?? 0}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Mentor, CM & KAM notes</p>
                  </div>
                </div>

                {/* Sub-Tabs Navigation */}
                <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto pb-px">
                  <button
                    onClick={() => setActiveTab("tracker")}
                    className={`pb-3 px-3.5 text-xs font-bold flex items-center gap-2 border-b-2 transition-all ${
                      activeTab === "tracker"
                        ? "border-amber-600 text-amber-700"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Academic Tracker & Skill Tracker</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-bold">
                      {(profileData?.academicTracker?.length || 0) + (profileData?.skillTracker?.length || 0)}
                    </span>
                  </button>

                  <button
                    onClick={() => setActiveTab("marks")}
                    className={`pb-3 px-3.5 text-xs font-bold flex items-center gap-2 border-b-2 transition-all ${
                      activeTab === "marks"
                        ? "border-amber-600 text-amber-700"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Exams & Marks</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-bold">
                      {profileData?.examMarks?.length || 0}
                    </span>
                  </button>

                  <button
                    onClick={() => setActiveTab("achievements")}
                    className={`pb-3 px-3.5 text-xs font-bold flex items-center gap-2 border-b-2 transition-all ${
                      activeTab === "achievements"
                        ? "border-amber-600 text-amber-700"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>Achievements</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-bold">
                      {profileData?.achievements?.length || 0}
                    </span>
                  </button>

                  <button
                    onClick={() => setActiveTab("attendance")}
                    className={`pb-3 px-3.5 text-xs font-bold flex items-center gap-2 border-b-2 transition-all ${
                      activeTab === "attendance"
                        ? "border-amber-600 text-amber-700"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Attendance History</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-bold">
                      {uniqueAttendanceDates.length} Days
                    </span>
                  </button>

                  <button
                    onClick={() => setActiveTab("logs")}
                    className={`pb-3 px-3.5 text-xs font-bold flex items-center gap-2 border-b-2 transition-all ${
                      activeTab === "logs"
                        ? "border-amber-600 text-amber-700"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Mentor, CM & KAM Logs</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-bold">
                      {profileData?.multiRoleLogs?.length || 0}
                    </span>
                  </button>
                </div>

                {/* Sub-Tab Content Views */}

                {/* 1. Academic Tracker & Skill Tracker Tab */}
                {activeTab === "tracker" && (
                  <div className="space-y-5">
                    {/* Weekly Academic Tasks */}
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                      <div className="p-3 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-800">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-amber-600" />
                          <span>Weekly Academic Tasks & Submissions</span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-50 text-amber-700 border border-amber-200">
                          {profileData?.academicTracker?.length || 0} Records
                        </span>
                      </div>
                      {(profileData?.academicTracker?.length || 0) === 0 ? (
                        <div className="p-6 text-center text-slate-400 text-xs">
                          No weekly academic submissions recorded.
                        </div>
                      ) : (
                        <div className="max-h-[min(50dvh,480px)] overflow-auto overscroll-contain scroll-touch">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50/50 border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px]">
                              <tr>
                                <th className="px-4 py-2.5">Week</th>
                                <th className="px-4 py-2.5">Task / Subject</th>
                                <th className="px-4 py-2.5">Assignment Marks</th>
                                <th className="px-4 py-2.5">Quiz Marks</th>
                                <th className="px-4 py-2.5">Total Marks</th>
                                <th className="px-4 py-2.5">Submission Link</th>
                                <th className="px-4 py-2.5">Feedback</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                              {profileData.academicTracker.map((at: any) => (
                                <tr key={at.id} className="hover:bg-slate-50/60">
                                  <td className="px-4 py-2.5 font-bold text-slate-900">Week {at.week_number}</td>
                                  <td className="px-4 py-2.5">{at.task_name || at.subject}</td>
                                  <td className="px-4 py-2.5">{at.assignment_marks ?? "-"}</td>
                                  <td className="px-4 py-2.5">{at.quiz_marks ?? "-"}</td>
                                  <td className="px-4 py-2.5 font-bold text-amber-700">{at.total_marks ?? "-"}</td>
                                  <td className="px-4 py-2.5">
                                    {at.submission_url ? (
                                      <a
                                        href={at.submission_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-amber-600 hover:underline flex items-center gap-1 font-semibold"
                                      >
                                        View Code/File <ExternalLink className="w-3 h-3" />
                                      </a>
                                    ) : (
                                      <span className="text-slate-400">Pending</span>
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5 text-slate-500 text-[11px]">{at.feedback || "-"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Skill Tracker & Viva Assessments */}
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                      <div className="p-3 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-800">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          <span>Skill Tracker & Viva Practical Assessments</span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {profileData?.skillTracker?.length || 0} Records
                        </span>
                      </div>
                      {(profileData?.skillTracker?.length || 0) === 0 ? (
                        <div className="p-6 text-center text-slate-400 text-xs">
                          No skill tracker evaluations recorded yet.
                        </div>
                      ) : (
                        <div className="max-h-[min(50dvh,480px)] overflow-auto overscroll-contain scroll-touch">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50/50 border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px]">
                              <tr>
                                <th className="px-4 py-2.5">Week</th>
                                <th className="px-4 py-2.5">Subject</th>
                                <th className="px-4 py-2.5">Viva Assessment</th>
                                <th className="px-4 py-2.5">Score / Marks</th>
                                <th className="px-4 py-2.5">Evaluated By</th>
                                <th className="px-4 py-2.5">Submission</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                              {profileData.skillTracker.map((st: any) => (
                                <tr key={st.id} className="hover:bg-slate-50/60">
                                  <td className="px-4 py-2.5 font-bold text-slate-900">Week {st.week_number}</td>
                                  <td className="px-4 py-2.5 font-medium text-slate-700">{st.subject || "Skill Module"}</td>
                                  <td className="px-4 py-2.5">
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                      {st.viva_assessment || "Evaluated"}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2.5 font-bold text-slate-900">{st.marks ?? "-"}</td>
                                  <td className="px-4 py-2.5 text-slate-500 text-[11px]">{st.graded_by || "SME / Mentor"}</td>
                                  <td className="px-4 py-2.5">
                                    {st.submission_url ? (
                                      <a
                                        href={st.submission_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-amber-600 hover:underline flex items-center gap-1 font-semibold"
                                      >
                                        Link <ExternalLink className="w-3 h-3" />
                                      </a>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 2. Exams & Marks Tab */}
                {activeTab === "marks" && (
                  <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    {(profileData?.examMarks?.length || 0) === 0 ? (
                      <div className="p-8 text-center text-slate-400">
                        <BookOpen className="w-8 h-8 mx-auto mb-2 opacity-30" />
                        <p className="text-xs font-bold text-slate-600">No exam marks entered for this student.</p>
                      </div>
                    ) : (
                      <div className="max-h-[min(50dvh,480px)] overflow-auto overscroll-contain scroll-touch">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                            <tr>
                              <th className="px-4 py-3">Exam Name</th>
                              <th className="px-4 py-3">Subject</th>
                              <th className="px-4 py-3">Marks</th>
                              <th className="px-4 py-3">Grade</th>
                              <th className="px-4 py-3">Remarks</th>
                              <th className="px-4 py-3">Evaluator</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                            {profileData.examMarks.map((em: any) => (
                              <tr key={em.id} className="hover:bg-slate-50/60">
                                <td className="px-4 py-3 font-bold text-slate-900">{em.exam_name || "Assessment"}</td>
                                <td className="px-4 py-3 text-slate-600">{em.subject || "Skill"}</td>
                                <td className="px-4 py-3">
                                  <span className="font-bold text-slate-900">{em.marks_obtained}</span> / {em.max_marks || 50}
                                </td>
                                <td className="px-4 py-3">
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                    {em.grade || "Satisfactory"}
                                  </span>
                                </td>
                                <td className="px-4 py-3 text-slate-500">{em.remarks || "-"}</td>
                                <td className="px-4 py-3 text-slate-400 text-[11px]">{em.evaluated_by || "Mentor"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* 3. Achievements Tab */}
                {activeTab === "achievements" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(profileData?.achievements?.length || 0) === 0 ? (
                      <div className="col-span-2 bg-white rounded-2xl p-8 border border-slate-200 text-center text-slate-400">
                        <Award className="w-8 h-8 mx-auto mb-2 opacity-30 text-amber-500" />
                        <p className="text-xs font-bold text-slate-600">No achievements or certificates logged yet.</p>
                      </div>
                    ) : (
                      profileData.achievements.map((ach: any) => (
                        <div
                          key={ach.id}
                          className="bg-white rounded-2xl p-4 border border-slate-200 shadow-2xs space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              {ach.badge || "Achievement"}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400">{ach.date_str}</span>
                          </div>
                          <h4 className="text-xs font-bold text-slate-900">{ach.title}</h4>
                          {ach.description && <p className="text-[11px] text-slate-600">{ach.description}</p>}
                          {ach.proof_link && (
                            <a
                              href={ach.proof_link}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[11px] text-amber-600 hover:underline flex items-center gap-1 font-semibold pt-1"
                            >
                              Certificate / Proof <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* 4. Attendance History Tab with Per-Date Dropdowns */}
                {activeTab === "attendance" && (
                  <div className="space-y-4">
                    {/* Date Selector Filter Bar */}
                    <div className="bg-white p-3.5 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-amber-600" />
                        <span className="text-xs font-bold text-slate-800">Filter Attendance by Date:</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={selectedAttendanceDate}
                          onChange={(e) => setSelectedAttendanceDate(e.target.value)}
                          className="h-8 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-800 bg-slate-50 focus:bg-white outline-none focus:ring-2 focus:ring-amber-500/20"
                        >
                          <option value="all">All Recorded Dates ({uniqueAttendanceDates.length} Days)</option>
                          {uniqueAttendanceDates.map((d) => (
                            <option key={d} value={d}>
                              {d} ({groupedAttendance[d]?.length || 0} Sessions)
                            </option>
                          ))}
                        </select>
                        {selectedAttendanceDate !== "all" && (
                          <button
                            type="button"
                            onClick={() => setSelectedAttendanceDate("all")}
                            className="text-xs text-amber-600 hover:underline font-bold px-1"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Date Accordions List */}
                    {visibleAttendanceDates.length === 0 ? (
                      <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center text-slate-400 text-xs">
                        No session attendance records found for this student.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {visibleAttendanceDates.map((dateStr, idx) => {
                          const sessions = groupedAttendance[dateStr] || [];
                          const isOpen = isDateOpen(dateStr, idx);
                          const presentCount = sessions.filter((s: any) => String(s.status || "").toLowerCase() === "present").length;
                          const absentCount = sessions.filter((s: any) => String(s.status || "").toLowerCase() === "absent").length;
                          const lateCount = sessions.filter((s: any) => String(s.status || "").toLowerCase() === "late").length;

                          return (
                            <div
                              key={dateStr}
                              className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs transition-all"
                            >
                              {/* Date Accordion Header */}
                              <button
                                type="button"
                                onClick={() => toggleDateAccordion(dateStr)}
                                className="w-full px-4 py-3 bg-slate-50/80 hover:bg-slate-100/80 flex items-center justify-between text-left transition-colors cursor-pointer"
                              >
                                <div className="flex items-center gap-3">
                                  <div className="w-6 h-6 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-600 shadow-2xs">
                                    {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                                  </div>
                                  <div>
                                    <span className="text-xs font-black font-mono text-slate-900">{dateStr}</span>
                                    <span className="ml-2 text-[11px] text-slate-500 font-medium">
                                      ({sessions.length} {sessions.length === 1 ? "Session" : "Sessions"})
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2">
                                  {presentCount > 0 && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      {presentCount} Present
                                    </span>
                                  )}
                                  {lateCount > 0 && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                      {lateCount} Late
                                    </span>
                                  )}
                                  {absentCount > 0 && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                      {absentCount} Absent
                                    </span>
                                  )}
                                </div>
                              </button>

                              {/* Collapsible Session Table Matching Screenshot */}
                              {isOpen && (
                                <div className="max-h-[min(50dvh,480px)] overflow-auto overscroll-contain scroll-touch border-t border-slate-100 animate-in fade-in duration-150">
                                  <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50/50 border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px]">
                                      <tr>
                                        <th className="px-4 py-2.5">Date</th>
                                        <th className="px-4 py-2.5">Subject</th>
                                        <th className="px-4 py-2.5">Time / Slot</th>
                                        <th className="px-4 py-2.5">Status</th>
                                        <th className="px-4 py-2.5">Marked By</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                                      {sessions.map((ar: any) => {
                                        const isPresent = String(ar.status || "").toLowerCase() === "present";
                                        const isLate = String(ar.status || "").toLowerCase() === "late";

                                        return (
                                          <tr key={ar.id} className="hover:bg-slate-50/60">
                                            <td className="px-4 py-2.5 font-mono text-slate-700">{ar.dateStr || dateStr}</td>
                                            <td className="px-4 py-2.5 font-bold text-slate-900">{ar.subject || "Course Session"}</td>
                                            <td className="px-4 py-2.5 text-slate-500">{ar.time || "-"}</td>
                                            <td className="px-4 py-2.5">
                                              <span
                                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                                  isPresent
                                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                    : isLate
                                                    ? "bg-amber-50 text-amber-700 border border-amber-200"
                                                    : "bg-rose-50 text-rose-700 border border-rose-200"
                                                }`}
                                              >
                                                {ar.status || "absent"}
                                              </span>
                                            </td>
                                            <td className="px-4 py-2.5 text-slate-400 text-[11px] font-mono">{ar.markedBy || "mentor_nit_ramesh"}</td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* 5. Observation Logs Tab (Mentor + CM + KAM) */}
                {activeTab === "logs" && (
                  <div className="space-y-3">
                    {isLoadingProfile ? (
                      <div className="p-8 text-center text-slate-400">
                        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-amber-600" />
                        <p className="text-xs font-medium">Fetching real-time authority logs...</p>
                      </div>
                    ) : (profileData?.multiRoleLogs?.length || 0) === 0 ? (
                      <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center text-slate-400">
                        <Star className="w-8 h-8 mx-auto mb-2 opacity-30 text-slate-400" />
                        <p className="text-xs font-bold text-slate-600">No observation logs recorded yet for this student.</p>
                        <p className="text-[11px] text-slate-400 mt-1">Logs created by Mentor, Campus Manager, or KAM will show up here live.</p>
                      </div>
                    ) : (
                      profileData.multiRoleLogs.map((log: any) => {
                        const isCM = log.roleLabel?.includes("CM");
                        const isKAM = log.roleLabel?.includes("KAM");
                        const isMentor = log.roleLabel === "Mentor";

                        const badgeColor = isCM
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : isKAM
                          ? "bg-amber-100 text-amber-800 border-amber-200"
                          : isMentor
                          ? "bg-blue-100 text-blue-800 border-blue-200"
                          : "bg-slate-100 text-slate-800 border-slate-200";

                        const categoryColor =
                          log.category === "achievement"
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : log.category === "complaint"
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : log.category === "marks"
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200";

                        return (
                          <div
                            key={log.id}
                            className="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-2xs space-y-2 hover:border-slate-300 transition-colors"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${badgeColor}`}>
                                  {log.roleLabel}
                                </span>
                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${categoryColor}`}>
                                  {log.category}
                                </span>
                                <span className="text-xs font-bold text-slate-900">{log.title}</span>
                              </div>
                              <span className="text-[11px] text-slate-400 font-mono flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {new Date(log.created_at).toLocaleString()}
                              </span>
                            </div>

                            {log.details && (
                              <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed pl-1">
                                {log.details}
                              </p>
                            )}

                            {/* Additional metadata tags if available */}
                            {log.metrics && Object.keys(log.metrics).length > 0 && (
                              <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2 text-[10px]">
                                {log.metrics.marksObtained !== undefined && (
                                  <span className="px-2 py-0.5 rounded-md bg-slate-50 text-slate-600 font-semibold border border-slate-200">
                                    Score: {log.metrics.marksObtained}/{log.metrics.maxMarks || 100}
                                  </span>
                                )}
                                {log.metrics.weakTopics && (
                                  <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 font-semibold border border-rose-200">
                                    Focus: {log.metrics.weakTopics}
                                  </span>
                                )}
                                {log.metrics.placementReadiness && (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                                    Status: {log.metrics.placementReadiness}
                                  </span>
                                )}
                                {log.metrics.proofUrl && (
                                  <a
                                    href={log.metrics.proofUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 font-semibold border border-amber-200 hover:underline flex items-center gap-1"
                                  >
                                    Proof Document <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                )}
                              </div>
                            )}

                            <div className="text-[10px] text-slate-400 font-medium pt-1">
                              Logged by: <span className="font-semibold text-slate-700">{log.mentor_name}</span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

              </div>
            )}
          </div>

        </div>

      </div>
    </div>
  );
};
