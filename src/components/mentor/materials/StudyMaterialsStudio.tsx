"use client";

import React, { useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mentor } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/apiFetch";
import { announceDataChanged } from "@/lib/dataSync";
import { qk } from "@/lib/queryKeys";
import { isSubjectNameMatch, parseDbDate } from "@/lib/utils";
import { Pagination } from "@/components/ui/Pagination";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { Dialog } from "@/components/ui/dialog";
import { Book, BookOpen, Check, CheckCircle, Edit2, ExternalLink, Eye, Filter, GraduationCap, Loader2, Plus, RefreshCw, Save, Search, Target, Trash2, Upload, Video, X } from "lucide-react";
/* ─── Mentor Study Materials Studio & Courseware Hub ─── */
export interface MentorStudyMaterialsStudioProps {
  mentor: Mentor;
  mentorSubjects: string[];
  mentorClasses: string[];
  subjectsList: any[];
}

export const MentorStudyMaterialsStudio: React.FC<MentorStudyMaterialsStudioProps> = ({
  mentor,
  mentorSubjects = [],
  mentorClasses = [],
  subjectsList = []
}) => {
  const { toast, confirm: showConfirm } = useToast();
  const queryClient = useQueryClient();
  const [selectedSubject, setSelectedSubject] = useState<string>(mentorSubjects[0] || "");
  const [selectedUnit, setSelectedUnit] = useState<number | "all">("all");
  const [selectedType, setSelectedType] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [materialsPage, setMaterialsPage] = useState<number>(1);
  const [materialsPageSize, setMaterialsPageSize] = useState<number>(10);

  useEffect(() => {
    setMaterialsPage(1);
  }, [selectedSubject, selectedUnit, selectedType, searchQuery]);

  // Upload / Edit Modal
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form Fields
  const [formSubject, setFormSubject] = useState(selectedSubject || mentorSubjects[0] || "");
  const [formClassGroup, setFormClassGroup] = useState<string>("");
  const [formUnit, setFormUnit] = useState<number>(1);
  const [formType, setFormType] = useState<string>("notes");
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formFileUrl, setFormFileUrl] = useState("");
  const [formFileSize, setFormFileSize] = useState("");

  // Preview Modal
  const [previewItem, setPreviewItem] = useState<any | null>(null);
  // Deleting item tracking
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const materialsQuery = useQuery({
    queryKey: qk.materials(`mentor:${mentor.id}:${selectedSubject || "all"}`),
    queryFn: async () => {
      const url = selectedSubject ? `/api/materials?subject=${encodeURIComponent(selectedSubject)}` : `/api/materials`;
      const data = await apiFetch(url);
      return data?.success && Array.isArray(data.materials) ? (data.materials as any[]) : [];
    },
  });
  const materials = materialsQuery.data || [];
  const loading = materialsQuery.isFetching;

  const fetchMaterials = (subj?: string) => {
    if (subj !== undefined && subj !== selectedSubject) {
      setSelectedSubject(subj);
      return Promise.resolve();
    }
    return materialsQuery.refetch().catch((err: any) => {
      toast("Failed to reload study materials: " + (err.message || "Network error"), "error");
    });
  };

  const hasInitializedSubjectRef = useRef(false);
  useEffect(() => {
    if (!hasInitializedSubjectRef.current && mentorSubjects.length > 0) {
      hasInitializedSubjectRef.current = true;
      if (!selectedSubject) {
        setSelectedSubject(mentorSubjects[0]);
      }
    }
  }, [mentorSubjects, selectedSubject]);

  const handleOpenUpload = (itemToEdit?: any) => {
    if (itemToEdit) {
      setEditingItem(itemToEdit);
      setFormSubject(itemToEdit.subject || selectedSubject || mentorSubjects[0] || "");
      setFormClassGroup(itemToEdit.class_group || "");
      setFormUnit(itemToEdit.unit_number || 1);
      setFormType(itemToEdit.material_type || "notes");
      setFormTitle(itemToEdit.title || "");
      setFormDescription(itemToEdit.description || "");
      setFormFileUrl(itemToEdit.file_url || itemToEdit.external_url || "");
      setFormFileSize(itemToEdit.file_size || "");
    } else {
      setEditingItem(null);
      setFormSubject(selectedSubject || mentorSubjects[0] || "");
      setFormClassGroup("");
      setFormUnit(1);
      setFormType("notes");
      setFormTitle("");
      setFormDescription("");
      setFormFileUrl("");
      setFormFileSize("");
    }
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formSubject.trim() || !formTitle.trim()) {
      toast("Subject and Title are required", "error");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        id: editingItem?.id || undefined,
        subject: formSubject.trim(),
        unit_number: formUnit,
        title: formTitle.trim(),
        description: formDescription.trim() || null,
        material_type: formType,
        file_url: formFileUrl.trim() || null,
        external_url: formFileUrl.trim() || null,
        file_size: formFileSize.trim() || null,
        uploaded_by: mentor.name,
        mentor_id: mentor.id,
        class_group: formClassGroup.trim() || null,
        college_id: mentor.college_id || null
      };

      const res = await fetch("/api/materials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (data.success) {
        toast(editingItem ? "Study material updated successfully!" : "Study material published to student portal!", "success");
        setShowModal(false);
        setEditingItem(null);
        await queryClient.invalidateQueries({ queryKey: ["materials"] });
        announceDataChanged("materials");
      } else {
        toast(data.message || "Failed to save study material", "error");
      }
    } catch (err: any) {
      toast("Error: " + err.message, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    const ok = await showConfirm({
      message: "Delete this study material? Students will no longer see it.",
      danger: true,
      confirmLabel: "Delete"
    });
    if (!ok) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/materials?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        toast("Material deleted successfully", "success");
        queryClient.setQueryData(qk.materials(`mentor:${mentor.id}:${selectedSubject || "all"}`), (prev: any[] | undefined) =>
          (prev || []).filter((m) => m.id !== id)
        );
        announceDataChanged("materials");
      } else {
        toast(data.message || "Failed to delete material", "error");
      }
    } catch (err: any) {
      toast("Error: " + err.message, "error");
    } finally {
      setDeletingId(null);
    }
  };

  // Filtered materials
  const filteredMaterials = (materials || []).filter(item => {
    const matchesSubject = !selectedSubject || isSubjectNameMatch(item.subject, selectedSubject) || item.subject.toLowerCase().trim() === selectedSubject.toLowerCase().trim();
    const matchesUnit = selectedUnit === "all" || item.unit_number === selectedUnit;
    const matchesType = selectedType === "all" ||
      item.material_type === selectedType ||
      (selectedType === "ppt" && item.material_type === "slides") ||
      (selectedType === "slides" && item.material_type === "ppt") ||
      (selectedType === "notes" && item.material_type === "notes") ||
      (selectedType === "assignment" && item.material_type === "question_bank") ||
      (selectedType === "question_bank" && item.material_type === "assignment");
    const matchesSearch = !searchQuery ||
      item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.description && item.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (item.class_group && item.class_group.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesSubject && matchesUnit && matchesType && matchesSearch;
  });

  // Calculate unique units with uploads
  const unitsWithUploads = Array.from(new Set(materials.map(m => m.unit_number))).filter(Boolean);

  // Available subjects for selector: combine assigned subjects and all subjects
  const displaySubjects = mentorSubjects.length > 0
    ? mentorSubjects
    : subjectsList.map((s: any) => s.name || s);

  return (
    <div className="space-y-6 animate-fadeIn pb-12">
      {/* ── Top Header Banner & Stats Bar ── */}
      <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div className="flex items-center gap-3.5">
            <div className="h-10 w-10 rounded-xl bg-zinc-100 border border-zinc-200 flex items-center justify-center text-amber-500 shrink-0">
              <Book className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-black text-slate-900 leading-tight">
                  Study Materials &amp; Courseware Hub
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/60 text-[9px] font-black uppercase">
                  Faculty Publishing Studio
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Upload verified unit-wise notes, PPTs, question banks, and video reference links for your enrolled students.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => fetchMaterials(selectedSubject)}
              className="p-2.5 rounded-xl bg-sunken hover:bg-white border border-slate-200 inset-shadow-well text-slate-600 transition-colors cursor-pointer shadow-2xs"
              title="Refresh Materials"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin text-amber-600" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => handleOpenUpload()}
              className="px-4 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-white border border-white/10 rounded-xl text-xs font-black transition-all flex items-center gap-2 shadow-xs cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Upload Study Material
            </button>
          </div>
        </div>

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="p-3 bg-slate-50/70 rounded-xl border border-slate-100">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Materials</span>
            <span className="text-lg font-black text-slate-800 mt-0.5 block">{materials.length}</span>
          </div>
          <div className="p-3 bg-zinc-50 rounded-xl border border-zinc-200">
            <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider block">Units Covered</span>
            <span className="text-lg font-black text-zinc-950 mt-0.5 block">{unitsWithUploads.length} / 5 Units</span>
          </div>
          <div className="p-3 bg-emerald-50/50 rounded-xl border border-emerald-100">
            <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block">Active Subject</span>
            <span className="text-xs font-black text-emerald-900 mt-1 block truncate" title={selectedSubject}>
              {selectedSubject || "All Subjects"}
            </span>
          </div>
          <div className="p-3 bg-amber-50/50 rounded-xl border border-amber-200">
            <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider block">Student Sync Status</span>
            <span className="text-xs font-black text-zinc-900 mt-1 block flex items-center gap-1">
              <CheckCircle className="h-3.5 w-3.5 text-amber-700 shrink-0" /> Real-time Live
            </span>
          </div>
        </div>

        {/* Subject Pills Filter */}
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <div className="flex items-center justify-between">
            <label className="text-[10px] text-slate-400 font-black uppercase tracking-wider block">
              Filter by Assigned Subject ({displaySubjects.length})
            </label>
            {selectedSubject && (
              <button
                type="button"
                onClick={() => setSelectedSubject("")}
                className="text-[10px] font-bold text-amber-600 hover:text-amber-800 cursor-pointer"
              >
                Show All Subjects
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {displaySubjects.map((subjName: string) => {
              const isSelected = selectedSubject.toLowerCase().trim() === subjName.toLowerCase().trim();
              return (
                <button
                  key={subjName}
                  type="button"
                  onClick={() => setSelectedSubject(subjName)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 border shadow-2xs ${isSelected
                      ? "bg-slate-900 border-slate-900 text-white ring-2 ring-amber-500/40 scale-105"
                      : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                >
                  <GraduationCap className={`h-3.5 w-3.5 shrink-0 ${isSelected ? "text-amber-400" : "text-slate-400"}`} />
                  <span>{subjName}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Filter Toolbar: Units & Types ── */}
      <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Unit Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/80 p-1 rounded-xl border border-slate-200/60">
            <button
              type="button"
              onClick={() => setSelectedUnit("all")}
              className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${selectedUnit === "all"
                  ? "bg-zinc-900 text-white shadow-2xs border border-zinc-800 font-extrabold"
                  : "text-slate-500 hover:text-slate-800"
                }`}
            >
              All Units
            </button>
            {[1, 2, 3, 4, 5].map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setSelectedUnit(u)}
                className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${selectedUnit === u
                    ? "bg-zinc-900 text-white shadow-2xs border border-zinc-800 font-extrabold"
                    : "text-slate-500 hover:text-slate-800"
                  }`}
              >
                Unit {u}
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search title, description, cohort..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2 bg-sunken border border-slate-200 inset-shadow-well rounded-2xl text-xs font-bold text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 focus:bg-white transition-all shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full hover:bg-slate-100 cursor-pointer"
                title="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Material Type Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <span className="text-[10px] text-slate-400 font-black uppercase tracking-wider mr-1">Type:</span>
          {[
            { id: "all", label: "All Types" },
            { id: "notes", label: "PDF Notes" },
            { id: "ppt", label: "Slides (PPT)" },
            { id: "assignment", label: "Question Banks / Tasks" },
            { id: "video", label: "Video Reference" },
            { id: "syllabus", label: "Syllabus" }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSelectedType(t.id)}
              className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer border ${selectedType === t.id
                  ? "bg-amber-50 border-amber-200 text-amber-700"
                  : "bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100"
                }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Materials Grid List ── */}
      {loading ? (
        <div className="py-20 text-center text-sm font-bold text-slate-400 flex flex-col items-center justify-center gap-3 bg-white border border-slate-100 rounded-2xl">
          <Loader2 className="h-7 w-7 text-amber-600 animate-spin" />
          <span>Loading study materials...</span>
        </div>
      ) : filteredMaterials.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-12 text-center space-y-4 shadow-xs">
          <div className="h-12 w-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto border border-amber-200">
            <BookOpen className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-800">No Study Materials Found</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto mt-1">
              {selectedUnit !== "all"
                ? `No materials found for Unit ${selectedUnit} in ${selectedSubject || "this filter"}. Click the button below to upload notes or PPTs.`
                : `You have not yet published any notes, PPTs, or question banks for ${selectedSubject || "this course"}.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleOpenUpload()}
            className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-white border border-white/10 rounded-xl text-xs font-black transition-all inline-flex items-center gap-2 shadow-xs cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Publish First Study Material
          </button>
        </div>
      ) : (() => {
        const totalMaterialsPages = Math.max(1, Math.ceil(filteredMaterials.length / materialsPageSize));
        const safeMaterialsPage = Math.min(Math.max(1, materialsPage), totalMaterialsPages);
        const paginatedMaterials = filteredMaterials.slice(
          (safeMaterialsPage - 1) * materialsPageSize,
          safeMaterialsPage * materialsPageSize
        );

        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {paginatedMaterials.map((mat) => {
                const isPPT = mat.material_type === "ppt" || mat.material_type === "slides";
                const isQuestionBank = mat.material_type === "question_bank" || mat.material_type === "assignment";
                const isVideo = mat.material_type === "video";
                const isSyllabus = mat.material_type === "syllabus";
                const formattedDate = mat.created_at ? parseDbDate(mat.created_at).toLocaleDateString() : "Active Semester";
                const targetUrl = mat.file_url || mat.external_url;

                return (
                  <div
                    key={mat.id}
                    className="bg-white border border-slate-100 rounded-2xl p-5 shadow-card hover:shadow-card-lg hover:border-amber-300 transition-all flex flex-col justify-between space-y-4 group"
                  >
                    <div className="space-y-3">
                      {/* Card Header Badges */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-1 rounded-xl bg-slate-900 text-white font-black text-[10px] uppercase tracking-wider shadow-2xs">
                            Unit {mat.unit_number}
                          </span>
                          <span
                            className={`px-2.5 py-1 rounded-xl text-[9.5px] font-black uppercase tracking-wider border ${isPPT
                                ? "bg-amber-50 text-amber-800 border-amber-200"
                                : isQuestionBank
                                  ? "bg-amber-50 text-amber-800 border-amber-200"
                                  : isVideo
                                    ? "bg-rose-50 text-rose-800 border-rose-200"
                                    : isSyllabus
                                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                      : "bg-amber-50 text-amber-800 border-amber-200"
                              }`}
                          >
                            {isPPT
                              ? "Slides (PPT)"
                              : isQuestionBank
                                ? "Question Bank / Task"
                                : isVideo
                                  ? "Video Lecture"
                                  : isSyllabus
                                    ? "Syllabus"
                                    : "Lecture Notes"}
                          </span>
                          {mat.class_group && (
                            <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-bold">
                              {mat.class_group}
                            </span>
                          )}
                        </div>

                        <ActionMenu
                          triggerVariant="icon"
                          items={[
                            {
                              label: "Edit Material",
                              icon: <Edit2 className="h-4 w-4" />,
                              onClick: () => handleOpenUpload(mat),
                            },
                            {
                              label: "Delete Material",
                              icon: <Trash2 className="h-4 w-4" />,
                              variant: "destructive",
                              onClick: () => handleDelete(mat.id),
                              disabled: deletingId === mat.id,
                            },
                          ]}
                        />
                      </div>

                      {/* Card Title & Subject */}
                      <div>
                        <h4 className="text-sm font-black text-slate-900 group-hover:text-amber-600 transition-colors leading-snug">
                          {mat.title}
                        </h4>
                        <span className="text-[10px] font-bold text-slate-400 block mt-0.5">
                          Subject: {mat.subject}
                        </span>
                      </div>

                      {/* Description */}
                      {mat.description && (
                        <p className="text-xs text-slate-500 font-medium line-clamp-2 leading-relaxed">
                          {mat.description}
                        </p>
                      )}
                    </div>

                    {/* Card Footer: Metadata & Actions */}
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 text-[10.5px]">
                      <div className="text-slate-400 font-semibold truncate">
                        <span>Published: {formattedDate}</span>
                        {mat.file_size && <span className="ml-1 text-slate-500">• {mat.file_size}</span>}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {targetUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewItem(mat)}
                            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer"
                            title="Preview details"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Preview</span>
                          </button>
                        )}
                        {targetUrl ? (
                          <a
                            href={targetUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200/80 rounded-lg font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                          >
                            <span>Open Resource</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-[10px] text-slate-400 italic">No link attached</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredMaterials.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <Pagination
                  currentPage={safeMaterialsPage}
                  totalItems={filteredMaterials.length}
                  pageSize={materialsPageSize}
                  onPageChange={setMaterialsPage}
                  onPageSizeChange={(newSize) => {
                    setMaterialsPageSize(newSize);
                    setMaterialsPage(1);
                  }}
                />
              </div>
            )}
          </div>
        );
      })()}

      {/* ── Publish / Edit Study Material Modal ── */}
      {showModal && (
        <Dialog
          open={showModal}
          onOpenChange={(next) => {
            if (!next) setShowModal(false);
          }}
          ariaLabel={editingItem ? "Edit study material" : "Publish study material"}
          overlayClassName="bg-slate-950/60 backdrop-blur-sm"
          panelClassName="max-w-lg rounded-2xl p-0 space-y-0 overflow-hidden flex flex-col max-h-[90vh] bg-white dark:bg-slate-900"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full flex flex-col min-h-0 space-y-0"
          >
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/50 shrink-0">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-amber-50 dark:bg-zinc-900/40 text-amber-600 flex items-center justify-center border border-amber-200 dark:border-zinc-800">
                  <Book className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white leading-tight">
                    {editingItem ? "Edit Study Material" : "Publish New Study Material"}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-semibold mt-0.5">
                    Materials published here will immediately appear in your students&apos; study portal.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setEditingItem(null);
                }}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Form Body */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
              {/* Subject Field */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Course Subject <span className="text-rose-500">*</span>
                </label>
                <select
                  value={formSubject}
                  onChange={(e) => setFormSubject(e.target.value)}
                  required
                  className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[var(--surface-well)] font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 cursor-pointer"
                  aria-label="Course Subject"
                >
                  <option value="" disabled>Select Subject</option>
                  {displaySubjects.map((s: string) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              {/* Class Group / Target Cohort */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Target Class / Cohort <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <select
                  value={formClassGroup}
                  onChange={(e) => setFormClassGroup(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[var(--surface-well)] font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 cursor-pointer"
                  aria-label="Target Class / Cohort (Optional)"
                >
                  <option value="">All Students (General / Enrolled)</option>
                  {mentorClasses.map((cg: string) => (
                    <option key={cg} value={cg}>{cg}</option>
                  ))}
                </select>
              </div>

              {/* Unit Number & Material Type Row */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Curriculum Unit <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formUnit}
                    onChange={(e) => setFormUnit(parseInt(e.target.value, 10) || 1)}
                    required
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[var(--surface-well)] font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 cursor-pointer"
                    aria-label="Curriculum Unit"
                  >
                    {[1, 2, 3, 4, 5].map(u => (
                      <option key={u} value={u}>Unit {u}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Material Type <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value)}
                    required
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[var(--surface-well)] font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 cursor-pointer"
                    aria-label="Material Type"
                  >
                    <option value="notes">Lecture Notes (PDF / Doc)</option>
                    <option value="ppt">Presentation Slides (PPT / Canva)</option>
                    <option value="assignment">Question Bank / Assignment</option>
                    <option value="video">Recorded Video Lecture</option>
                    <option value="syllabus">Syllabus &amp; Blueprint</option>
                  </select>
                </div>
              </div>

              {/* Title Field */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Material Title / Chapter Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Unit 2: Stack Applications & Expression Evaluation"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 placeholder-slate-400"
                  aria-label="Material Title / Chapter Name"
                />
              </div>

              {/* Description / Summary Field */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Description / Topic Highlights <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <textarea
                  rows={2}
                  placeholder="Brief overview of the topics covered, recommended reading, or exam tips..."
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 placeholder-slate-400"
                  aria-label="Description / Topic Highlights (Optional)"
                />
              </div>

              {/* Resource URL / Cloud File Link */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Resource Link / Document URL <span className="text-slate-400 font-normal">(Google Drive, OneDrive, GitHub, YouTube)</span>
                </label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/file/d/..."
                  value={formFileUrl}
                  onChange={(e) => setFormFileUrl(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 placeholder-slate-400"
                  aria-label="Resource Link / Document URL (Google Drive, OneDrive, GitHub, YouTube)"
                />
              </div>

              {/* Format / File Size Label */}
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Format / Size Badge <span className="text-slate-400 font-normal">(e.g. &quot;PDF • 2.4 MB&quot;, &quot;PPTX • 25 Slides&quot;)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. PDF • 2.4 MB or 30-min Video"
                  value={formFileSize}
                  onChange={(e) => setFormFileSize(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-white font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 placeholder-slate-400"
                  aria-label="Format / Size Badge"
                />
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="p-4 border-t border-slate-100 flex items-center justify-end gap-2.5 bg-slate-50 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setEditingItem(null);
                }}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-xs font-black text-white btn-gradient border border-amber-500/30 hover:border-amber-500/60 rounded-xl transition-all shadow-xs flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>{editingItem ? "Save Changes" : "Publish Material"}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* ── Document Preview Modal ── */}
      {previewItem && (
        <Dialog
          open={Boolean(previewItem)}
          onOpenChange={(next) => {
            if (!next) setPreviewItem(null);
          }}
          ariaLabel={previewItem ? `Preview ${previewItem.material_type || "study material"}` : "Document preview"}
          overlayClassName="bg-slate-950/60 backdrop-blur-sm"
          panelClassName="max-w-md rounded-2xl p-6 space-y-4 bg-white max-h-[90vh]"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-white font-black text-[10px] uppercase">
                Unit {previewItem.unit_number}
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 font-black text-[10px] uppercase border border-amber-200">
                {previewItem.material_type}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPreviewItem(null)}
              className="p-1 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-800 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div>
            <h3 className="text-base font-black text-slate-900">{previewItem.title}</h3>
            <p className="text-xs text-slate-400 font-bold mt-0.5">Subject: {previewItem.subject}</p>
          </div>

          {previewItem.description && (
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs text-slate-600 font-medium">
              {previewItem.description}
            </div>
          )}

          <div className="text-[11px] text-slate-500 space-y-1">
            {previewItem.class_group && <div>Cohort: <strong>{previewItem.class_group}</strong></div>}
            {previewItem.file_size && <div>Format / Size: <strong>{previewItem.file_size}</strong></div>}
            <div>Uploaded By: <strong>{previewItem.uploaded_by || mentor.name}</strong></div>
          </div>

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setPreviewItem(null)}
              className="flex-1 py-2 text-xs font-bold text-slate-600 border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors cursor-pointer"
            >
              Close
            </button>
            {(previewItem.file_url || previewItem.external_url) && (
              <a
                href={previewItem.file_url || previewItem.external_url}
                target="_blank"
                rel="noreferrer"
                className="flex-1 py-2 text-xs font-black text-white btn-gradient border border-amber-500/30 hover:border-amber-500/60 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
              >
                <span>Open Resource</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
};
