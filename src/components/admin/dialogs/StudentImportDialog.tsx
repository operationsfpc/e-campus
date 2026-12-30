"use client";

import React, { useRef, useState } from "react";
import { FileSpreadsheet, AlertTriangle, X, Upload, Download, Loader2, CheckCircle2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";

export interface StudentImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported?: () => void;
}

interface PreviewRow {
  id: string;
  name: string;
  email: string;
  roll_number: string;
  register_number: string;
  can_id: string;
  department: string;
  classGroup: string;
  semester: string;
  section: string;
  shift: string;
  phone: string;
  parent_phone: string;
  college_id: string;
}

const TEMPLATE_HEADERS = [
  "Roll No",
  "Register No",
  "CAN ID",
  "Name",
  "Email",
  "Department",
  "Shift",
  "Year",
  "Section",
  "Semester",
  "Student Phone",
  "Parent Phone",
];

const TEMPLATE_SAMPLE = [
  "21CS001",
  "21CS001",
  "CAN0001",
  "[SAMPLE] Anitha R",
  "anitha@example.com",
  "BCA",
  "Shift 1",
  "Year 1",
  "A",
  "Semester 1",
  "9876543210",
  "9876543211",
];

const normHeader = (value: unknown) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

function semesterFromYear(value: unknown): string {
  const match = String(value ?? "").match(/\d+/);
  if (!match) return "Semester 1";
  const year = Math.max(1, parseInt(match[0], 10));
  return `Semester ${(year - 1) * 2 + 1}`;
}

function mapRowToStudent(row: Record<string, any>, collegeId: string): PreviewRow {
  const mapped: Record<string, string> = {};

  Object.keys(row).forEach((colHeader) => {
    const norm = normHeader(colHeader);
    const raw = row[colHeader];
    const val = raw !== undefined && raw !== null ? String(raw).trim() : "";
    if (!val) return;

    if (norm === "canid" || norm === "can" || norm === "canno" || norm === "cannumber" || norm === "canidno" || norm === "canidnumber") {
      mapped.can_id = val;
    } else if (norm === "regno" || norm === "registernumber" || norm === "registrationnumber" || norm === "regnumber") {
      mapped.register_number = val;
    } else if (norm === "rollno" || norm === "rollnumber" || norm === "id" || norm === "studentid") {
      mapped.roll_number = val;
    } else if (norm === "name" || norm === "studentname" || norm === "fullname") {
      mapped.name = val;
    } else if (norm === "email" || norm === "emailid" || norm === "mail") {
      mapped.email = val;
    } else if (norm === "department" || norm === "dept" || norm === "course" || norm === "stream") {
      mapped.department = val;
    } else if (norm === "classgroup" || norm === "class" || norm === "cohort" || norm === "batch") {
      mapped.classGroup = val;
    } else if (norm === "semester" || norm === "sem") {
      mapped.semester = val;
    } else if (norm === "year" || norm === "studyingyear" || norm === "academicyear" || norm === "batchyear") {
      mapped.year = val;
    } else if (norm === "section" || norm === "sec") {
      mapped.section = val;
    } else if (norm === "shift") {
      mapped.shift = val;
    } else if (norm === "phone" || norm === "mobile" || norm === "studentphone" || norm === "studentmobile" || norm === "contact") {
      mapped.phone = val;
    } else if (norm === "parentphone" || norm === "parent" || norm === "guardian" || norm === "whatsapp") {
      mapped.parent_phone = val;
    }
  });

  const department = mapped.department || "General";
  const semester = mapped.semester || (mapped.year ? semesterFromYear(mapped.year) : "Semester 1");
  const shift = mapped.shift || "General";
  const section = mapped.section || "";
  const classGroup =
    mapped.classGroup ||
    ((shift && shift !== "General" ? `${department} - ${shift} - ${semester}` : `${department} - ${semester}`) +
      (section ? ` - ${section}` : ""));

  const roll = mapped.roll_number || mapped.register_number || "";
  const register = mapped.register_number || mapped.roll_number || "";
  const id = roll || register;
  const email = mapped.email || (id ? `${id.toLowerCase().replace(/[^a-z0-9._-]/g, "")}@student.local` : "");

  return {
    id,
    name: mapped.name || "",
    email,
    roll_number: roll,
    register_number: register,
    can_id: mapped.can_id || "",
    department,
    classGroup,
    semester,
    section,
    shift,
    phone: mapped.phone || "",
    parent_phone: mapped.parent_phone || "",
    college_id: collegeId,
  };
}

export const StudentImportDialog: React.FC<StudentImportDialogProps> = ({
  open,
  onOpenChange,
  onImported,
}) => {
  const { colleges = [], refreshData } = useApp() as any;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [collegeId, setCollegeId] = useState<string>(colleges[0]?.id || "");
  const [preview, setPreview] = useState<PreviewRow[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [parsing, setParsing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  const reset = () => {
    setPreview([]);
    setWarnings([]);
    setError("");
    setSuccessMessage("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleClose = (next: boolean) => {
    if (submitting) return;
    if (!next) reset();
    onOpenChange(next);
  };

  const handleDownloadTemplate = async () => {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS, TEMPLATE_SAMPLE]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Students");
    XLSX.writeFile(wb, "Students_Import_Template.xlsx");
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!collegeId) {
      setError("Select a campus before importing students.");
      return;
    }
    setParsing(true);
    setError("");
    setWarnings([]);
    setSuccessMessage("");
    try {
      const XLSX = await import("xlsx");
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: "array" });
      const rows: any[] = [];
      wb.SheetNames.forEach((sheetName) => {
        const ws = wb.Sheets[sheetName];
        if (!ws) return;
        rows.push(...XLSX.utils.sheet_to_json(ws, { defval: "" }));
      });

      if (rows.length === 0) {
        setError("The uploaded spreadsheet is empty.");
        return;
      }

      const warningList: string[] = [];
      const parsed = rows
        .map((row, idx) => {
          const student = mapRowToStudent(row, collegeId);
          if (!student.name) warningList.push(`Row ${idx + 2}: missing student name.`);
          if (!student.roll_number && !student.register_number) {
            warningList.push(`Row ${idx + 2}: missing Roll No / Register No.`);
          }
          return student;
        })
        .filter((s) => s.name || s.id);

      setPreview(parsed);
      setWarnings(warningList);
    } catch (err: any) {
      setError("Failed to parse the spreadsheet: " + (err?.message || "Unknown error"));
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!preview.length) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preview.map((s) => ({ ...s, college_id: collegeId }))),
      });
      const data = await res.json();
      if (!data.success) {
        setError(data.message || "Student import failed.");
        return;
      }
      setSuccessMessage(data.message || `${preview.length} students imported.`);
      if (typeof refreshData === "function") {
        try { await refreshData(true); } catch { /* ignore refresh failure */ }
      }
      onImported?.();
      setPreview([]);
      setWarnings([]);
    } catch (err: any) {
      setError("Import failed: " + (err?.message || "Network error"));
    } finally {
      setSubmitting(false);
    }
  };

  const closeBtn = (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Close student import dialog"
      onClick={() => handleClose(false)}
      className="h-auto w-auto p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
    >
      <X className="h-5 w-5" />
    </Button>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={handleClose}
      ariaLabel="Import Students"
      overlayClassName="p-4 bg-slate-950/60 backdrop-blur-sm animate-fadeIn"
      panelClassName="max-w-4xl w-full p-4 sm:p-6 space-y-5 max-h-[90dvh] flex flex-col"
    >
      <div className="flex items-center justify-between border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-amber-50 text-amber-600 border border-amber-200">
            <FileSpreadsheet className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Import Students</h3>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Upload the student Excel sheet (including the CAN ID column).
            </p>
          </div>
        </div>
        {closeBtn}
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <select
          aria-label="Select campus"
          value={collegeId}
          onChange={(e) => setCollegeId(e.target.value)}
          className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-amber-500"
        >
          {colleges.length === 0 && <option value="">No campuses available</option>}
          {colleges.map((c: any) => (
            <option key={c.id} value={c.id}>{c.name || c.id}</option>
          ))}
        </select>
        <Button type="button" variant="outline" onClick={handleDownloadTemplate} className="text-xs">
          <Download className="h-4 w-4" />
          Download Template
        </Button>
        <Button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={parsing || submitting || !collegeId}
          className="text-xs"
        >
          {parsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          Choose Excel File
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={handleFileChange}
        />
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{successMessage}</span>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold space-y-1 max-h-32 overflow-y-auto">
          <div className="font-extrabold flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Warnings ({warnings.length})
          </div>
          {warnings.map((w, idx) => (
            <p key={idx}>• {w}</p>
          ))}
        </div>
      )}

      {preview.length > 0 && (
        <div className="overflow-auto border border-slate-200 rounded-xl max-h-[45dvh]">
          <Table>
            <TableHeader className="bg-slate-50 border-b border-slate-200">
              <TableRow>
                <TableHead className="p-2.5 text-[11px] font-black uppercase">Student</TableHead>
                <TableHead className="p-2.5 text-[11px] font-black uppercase">Roll / Reg No</TableHead>
                <TableHead className="p-2.5 text-[11px] font-black uppercase">CAN ID</TableHead>
                <TableHead className="p-2.5 text-[11px] font-black uppercase">Dept &amp; Class</TableHead>
                <TableHead className="p-2.5 text-[11px] font-black uppercase">Email</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-slate-100">
              {preview.map((st, idx) => (
                <TableRow key={`${st.id}-${idx}`}>
                  <TableCell className="p-2.5 text-xs font-bold text-slate-900">{st.name || "—"}</TableCell>
                  <TableCell className="p-2.5 text-xs font-mono text-slate-700">
                    {st.roll_number || st.register_number || "—"}
                  </TableCell>
                  <TableCell className="p-2.5 text-xs font-mono text-amber-700">{st.can_id || "—"}</TableCell>
                  <TableCell className="p-2.5 text-xs text-slate-600">{st.classGroup || "—"}</TableCell>
                  <TableCell className="p-2.5 text-xs text-slate-500">{st.email || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
        <p className="text-[11px] text-slate-500 font-semibold">
          {preview.length > 0 ? `${preview.length} student record(s) ready to import.` : "No file selected."}
        </p>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" onClick={() => handleClose(false)} disabled={submitting} className="text-xs">
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleConfirmImport}
            disabled={submitting || preview.length === 0}
            className="text-xs"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Import {preview.length > 0 ? `(${preview.length})` : ""}
          </Button>
        </div>
      </div>
    </Dialog>
  );
};
