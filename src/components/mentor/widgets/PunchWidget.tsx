"use client";

import React, { useState, useMemo, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp, Mentor } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/apiFetch";
import { announceDataChanged } from "@/lib/dataSync";
import { getServerNow } from "@/lib/serverTime";
import { qk } from "@/lib/queryKeys";
import { parseTimeToMinutes } from "@/lib/utils";
import { isAnyPendingCmRequest } from "@/lib/requestStatus";
import { Loader2, Check, CheckCircle, Clock, UserCheck, Lock } from "lucide-react";
import { Button } from "@/components/Button";

export interface MentorPunchWidgetProps {
  mentor: Mentor;
}

export const MentorPunchWidget: React.FC<MentorPunchWidgetProps> = ({ mentor }) => {
  const { toast, confirm: showConfirm } = useToast();
  const { requests, setRequests, refreshData, colleges, attendanceLockEnabled } = useApp();
  const queryClient = useQueryClient();
  const [punchStatus, setPunchStatus] = useState<string>("Not Punched");
  const [punchTime, setPunchTime] = useState<string | null>(null);
  const [punchReason, setPunchReason] = useState<string | null>(null);
  const [showReasonInput, setShowReasonInput] = useState(false);
  const [targetStatus, setTargetStatus] = useState<"Present" | "OD">("Present");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // F17: a mis-tap used to become a Campus Manager correction request. The server
  // allows a short self-undo window, so the punch toast carries a real Undo action.
  const [undoingPunch, setUndoingPunch] = useState(false);

  // Late Punch CM Request state
  const [latePunchExplanation, setLatePunchExplanation] = useState("");
  const [submittingLatePunchReq, setSubmittingLatePunchReq] = useState(false);

  // ROLE_UI_AUDIT T4 (P1): local date, NOT toISOString() — UTC dates shift a day
  // for IST after 5:30 PM, misdating punches near midnight.
  const todayStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  // College start time & 30-minute deadline calculation
  const collegeObj = colleges.find(c => c.id === mentor.college_id);
  const collegeStartTimeStr = useMemo(() => {
    if ((collegeObj as any)?.start_time) return (collegeObj as any).start_time;
    if (collegeObj?.shift_configs) {
      try {
        const parsed = typeof collegeObj.shift_configs === "string" ? JSON.parse(collegeObj.shift_configs) : collegeObj.shift_configs;
        const customStart = parsed?.custom_shift_params?.general?.startTime || parsed?.general?.[0]?.split("-")[0]?.trim();
        if (customStart) return customStart;
      } catch (_) { }
    }
    return "08:30 AM";
  }, [collegeObj]);

  const { isDeadlinePassed, collegeStartTimeFormatted, deadlineTimeFormatted } = useMemo(() => {
    // ROLE_UI_AUDIT T1 (P1): use the shared parser instead of the fragile regex —
    // it handles 24-hour times ("14:30"), "8.30AM", and AM/PM variants.
    const totalMinutes = parseTimeToMinutes(collegeStartTimeStr);
    // Authoritative server-calibrated time (prevents mobile clock manipulation)
    const now = getServerNow();
    let hours = 8;
    let minutes = 30;
    if (totalMinutes > 0) {
      hours = Math.floor(totalMinutes / 60);
      minutes = totalMinutes % 60;
    }

    const startTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0);
    const deadline = new Date(startTime.getTime() + 30 * 60 * 1000); // 30 minutes after start time

    const cStartFormatted = startTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const cDeadlineFormatted = deadline.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    return {
      isDeadlinePassed: now > deadline,
      collegeStartTimeFormatted: cStartFormatted,
      deadlineTimeFormatted: cDeadlineFormatted
    };
  }, [collegeStartTimeStr]);

  // ROLE_UI_AUDIT T2: match on the structured requestType marker ("late_punch")
  // with a legacy fallback to the old reason-text sniffing for pre-existing rows.
  const isLatePunchRequest = (r: any) =>
    r.requestType === "late_punch" || r.request_type === "late_punch" ||
    r.reason?.includes("Late Mentor Attendance Punch") || r.targetStaffName?.includes("CM Approval") || r.course?.includes("Late Mentor Punch");

  const approvedLateCamReq = useMemo(() => {
    return requests.find(r =>
      r.requestorId === mentor.id &&
      r.dateStr === todayStr &&
      r.status === "approved" &&
      isLatePunchRequest(r)
    );
  }, [requests, mentor.id, todayStr]);

  const pendingLateCamReq = useMemo(() => {
    return requests.find(r =>
      r.requestorId === mentor.id &&
      r.dateStr === todayStr &&
      (isAnyPendingCmRequest(r.status)) &&
      isLatePunchRequest(r)
    );
  }, [requests, mentor.id, todayStr]);

  const isPunchLocked = isDeadlinePassed && punchStatus === "Not Punched" && !approvedLateCamReq && attendanceLockEnabled;
  const isAlreadyPunched = punchStatus !== "Not Punched";

  const attendanceQuery = useQuery({
    queryKey: qk.mentorAttendance(mentor.id),
    queryFn: async () => {
      const json = await apiFetch(`/api/mentor-attendance?mentorId=${encodeURIComponent(mentor.id)}`);
      return json?.success && Array.isArray(json.records) ? (json.records as any[]) : [];
    },
  });
  const loading = attendanceQuery.isFetching;
  const statusLoading = loading && attendanceQuery.data === undefined;

  useEffect(() => {
    const todayRec = attendanceQuery.data?.find((r: any) => r.date_str === todayStr);
    if (todayRec) {
      setPunchStatus(todayRec.status);
      setPunchTime(todayRec.punch_in_time);
      setPunchReason(todayRec.reason);
    }
  }, [attendanceQuery.data, todayStr]);

  const handlePunch = async (status: "Present" | "OD", reasonText?: string) => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/mentor-attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mentorId: mentor.id,
          collegeId: mentor.college_id || "general",
          dateStr: todayStr,
          status,
          reason: reasonText || null,
          markedBy: "self",
          markedById: mentor.id
        })
      });
      const json = await res.json();
      if (json.success) {
        const punchedAt = new Date().toLocaleTimeString("en-US", { hour12: true, hour: "2-digit", minute: "2-digit" });
        setPunchStatus(status);
        setPunchTime(punchedAt);
        setPunchReason(reasonText || null);
        setShowReasonInput(false);
        queryClient.invalidateQueries({ queryKey: qk.mentorAttendance(mentor.id) });
        announceDataChanged("attendance");
        // The Undo action is the only revert path a mentor has; the server closes it
        // after two minutes and then only a Campus Manager can correct the record.
        toast(`Punched as ${status} at ${punchedAt}`, "success", {
          action: { label: "Undo", onClick: () => { void handleUndoPunch(); } },
          durationMs: 8000
        });
      } else {
        toast(json.message || "Failed to punch attendance", "error", {
          action: { label: "Retry", onClick: () => { void handlePunch(status, reasonText); } },
          durationMs: 10000
        });
      }
    } catch (e: any) {
      toast("Error: " + e.message, "error", {
        action: { label: "Retry", onClick: () => { void handlePunch(status, reasonText); } },
        durationMs: 10000
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUndoPunch = async () => {
    // Guards a double-tap on the toast action: one DELETE per punch.
    if (undoingPunch) return;
    setUndoingPunch(true);
    try {
      const res = await fetch("/api/mentor-attendance", { method: "DELETE" });
      const json = await res.json().catch(() => ({} as any));
      if (res.ok && json?.success) {
        // Server already deleted today's row: put the widget back to the pre-punch
        // state so the Present / OD buttons return, then re-read the day.
        setPunchStatus("Not Punched");
        setPunchTime(null);
        setPunchReason(null);
        setShowReasonInput(false);
        await queryClient.invalidateQueries({ queryKey: qk.mentorAttendance(mentor.id) });
        announceDataChanged("attendance");
        toast(json.message || "Punch undone. You can punch again today.", "success");
        return;
      }

      const code = String(json?.code || "");
      if (code === "UNDO_WINDOW_CLOSED") {
        // Server message already names the 2-minute window and the Campus Manager.
        toast(json.message || "The 2-minute undo window has closed. Ask your Campus Manager to correct this attendance.", "error", {
          durationMs: 10000
        });
      } else if (code === "NOTHING_TO_UNDO") {
        // Someone else already cleared it — resync so the UI stops showing a punch.
        setPunchStatus("Not Punched");
        setPunchTime(null);
        setPunchReason(null);
        await queryClient.invalidateQueries({ queryKey: qk.mentorAttendance(mentor.id) });
        toast(json.message || "There is no attendance record for today to undo.", "info");
      } else if (code === "NOT_SELF_MARKED") {
        toast(json.message || "This attendance was recorded by a Campus Manager and can only be changed by them.", "error", {
          durationMs: 10000
        });
      } else {
        toast(json?.message || "Could not undo this punch. Try again or contact your Campus Manager.", "error");
      }
    } catch (e: any) {
      toast("Error undoing punch: " + (e?.message || "network error"), "error", {
        action: { label: "Retry", onClick: () => { void handleUndoPunch(); } },
        durationMs: 10000
      });
    } finally {
      setUndoingPunch(false);
    }
  };

  const triggerPunchClick = async (status: "Present" | "OD") => {
    if (isAlreadyPunched) {
      toast(`Attendance is already marked as ${punchStatus} for today and cannot be changed.`, "warning");
      return;
    }
    if (isPunchLocked) {
      toast("30-Minute Daily Punch Deadline Expired. Please submit an explanation to CM for approval.", "warning");
      return;
    }
    if (status === "Present") {
      const ok = await showConfirm({
        title: "Mark today's attendance as Present?",
        message: "This punches you in as Present for today. You can undo it from the toast for 2 minutes; after that only the Campus Manager (CM) can correct it.",
        confirmLabel: "Punch Present",
      });
      if (ok) handlePunch("Present");
    } else {
      setTargetStatus(status);
      setShowReasonInput(true);
    }
  };

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-card space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-zinc-100 flex items-center justify-center text-amber-500 shrink-0">
            <UserCheck className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-extrabold text-slate-900">Today's Attendance Punch</h3>
              <span className="text-[10px] font-medium text-slate-400 font-mono">({todayStr})</span>
              {approvedLateCamReq && punchStatus === "Not Punched" && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9.5px] font-extrabold">
                  ✓ CM (Campus Manager) Unlocked
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5">
              {statusLoading ? (
                <span className="text-slate-500 font-bold flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                  Checking today's attendance…
                </span>
              ) : punchStatus === "Not Punched" ? (
                isPunchLocked ? (
                  <span className="text-rose-600 font-bold flex items-center gap-1">
                    <Clock className="h-3 w-3 shrink-0" />
                    30m Deadline Passed (College Start: {collegeStartTimeFormatted})
                  </span>
                ) : (
                  "Record presence or OD status within 30m of college start."
                )
              ) : (
                <span className="flex items-center gap-1.5 text-slate-600">
                  <CheckCircle className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>
                    Punched as <span className="font-bold text-slate-800">{punchStatus}</span> at <span className="font-mono font-bold text-slate-700">{punchTime || "Today"}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                    <Lock className="h-2.5 w-2.5" /> Status Locked
                  </span>
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={submitting || statusLoading || isPunchLocked || isAlreadyPunched}
            onClick={() => triggerPunchClick("Present")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${punchStatus === "Present"
                ? "bg-emerald-600 text-white shadow-xs cursor-default ring-2 ring-emerald-600/30"
                : isAlreadyPunched || isPunchLocked || statusLoading
                ? "bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed opacity-50"
                : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 cursor-pointer"
              }`}
          >
            {punchStatus === "Present" && <Check className="h-3 w-3 inline mr-1 -mt-0.5" />}
            Present
          </button>
          <button
            type="button"
            disabled={submitting || statusLoading || isPunchLocked || isAlreadyPunched}
            onClick={() => triggerPunchClick("OD")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${punchStatus === "OD"
                ? "bg-zinc-900 text-white shadow-xs cursor-default ring-1 ring-zinc-800"
                : isAlreadyPunched || isPunchLocked || statusLoading
                ? "bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed opacity-50"
                : "bg-zinc-100 text-zinc-900 hover:bg-zinc-200 border border-zinc-200 cursor-pointer"
              }`}
          >
            {punchStatus === "OD" && <Check className="h-3 w-3 inline mr-1 -mt-0.5" />}
            OD (On Duty)
          </button>

        </div>
      </div>

      {/* Minimal Inline Request Form when Punch is Locked */}
      {isPunchLocked && (
        pendingLateCamReq ? (
          <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-amber-900 bg-amber-50/50 p-2.5 rounded-lg border border-amber-200/60">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              <span className="truncate font-medium">
                Late Punch Request sent to CM (Campus Manager): <span className="italic">"{pendingLateCamReq.reason?.replace("[Late Mentor Attendance Punch] ", "")}"</span>
              </span>
            </div>
            <span className="text-[10px] font-black uppercase text-amber-700 bg-white px-2 py-0.5 rounded border border-amber-200 shrink-0">
              Pending Campus Manager (CM)
            </span>
          </div>
        ) : (
          <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row items-center gap-2">
            <input
              type="text"
              value={latePunchExplanation}
              onChange={e => setLatePunchExplanation(e.target.value)}
              placeholder="Reason for late punch (e.g. Bus delay, field assignment...)"
              className="flex-1 w-full text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 inset-shadow-well focus:bg-white dark:focus:bg-[var(--surface-1)] focus:outline-none focus:border-rose-400 bg-sunken/50 text-slate-800 placeholder:text-slate-400"
            />
            <button
              type="button"
              disabled={!latePunchExplanation.trim() || submittingLatePunchReq}
              onClick={async () => {
                if (!latePunchExplanation.trim()) return;
                setSubmittingLatePunchReq(true);
                try {
                  const res = await fetch("/api/requests", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      mentorId: mentor.id,
                      slotId: "mentor_daily_punch_" + mentor.id,
                      dateStr: todayStr,
                      dateFormatted: todayStr,
                      targetStaffId: "cam_approval",
                      targetStaffName: "CM Approval (Late Mentor Attendance Punch)",
                      reason: "[Late Mentor Attendance Punch] " + latePunchExplanation.trim(),
                      course: "Late Mentor Attendance Punch",
                      classGroup: mentor.mentor_group || mentor.department || "Faculty",
                      requestType: "late_punch"
                    })
                  });
                  const json = await res.json();
                  if (json.success) {
                    toast("Late Punch request sent to CM (Campus Manager) for approval!", "success");
                    // Surgical update: prepend the new request to state without a full reload
                    if (json.request) {
                      setRequests(prev => [json.request, ...prev]);
                    }
                  } else {
                    toast(json.message || "Failed to submit request", "error");
                  }
                } catch (err: any) {
                  toast("Error submitting request: " + err.message, "error");
                } finally {
                  setSubmittingLatePunchReq(false);
                }
              }}
              className="w-full sm:w-auto px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold shrink-0 transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              {submittingLatePunchReq ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Request CM (Campus Manager) Exemption"}
            </button>
          </div>
        )
      )}

      {showReasonInput && !isPunchLocked && !isAlreadyPunched && (
        <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row items-center gap-2">
          <input
            type="text"
            placeholder={`Remarks for ${targetStatus} (e.g. Workshop at Auditorium)`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="flex-1 w-full text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20 text-slate-800"
          />
          <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setShowReasonInput(false)}
              className="flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-bold text-slate-500 bg-slate-100 hover:bg-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={async () => { const ok = await showConfirm({ title: `Mark today as ${targetStatus} (On Duty)?`, message: "This records your On Duty status for today. You can undo it from the toast for 2 minutes; after that only the Campus Manager (CM) can correct it.", confirmLabel: "Submit Punch" }); if (ok) handlePunch(targetStatus, reason); }}
              className="flex-1 sm:flex-none px-3.5 py-1.5 rounded-lg text-xs font-bold text-white btn-gradient border border-amber-500/30 hover:border-amber-500/60 shadow-xs cursor-pointer"
            >
              Submit Punch →
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
