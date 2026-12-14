"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { RedirectingLoader } from "@/components/RedirectingLoader";

/**
 * Retired surface (CM-workspace decision a): the duplicate /cm/approvals hub
 * is gone — the inline "Requests & Approvals" tab in CAMDashboard is the one
 * approval surface. Legacy links (notifications, bookmarks) land there.
 * Query params are passed through best-effort: ?tab=student_od lands on the
 * approvals tab (the Student OD panel itself only remains in CMApprovalsHub,
 * still reachable from /cam/approvals), ?tab=late_attendance / exam_marks /
 * late_punches / handovers are read by CAMDashboard and applied as the
 * category filter.
 */
export default function CAMApprovalsPage() {
  const router = useRouter();
  useEffect(() => {
    const search = typeof window !== "undefined" ? window.location.search : "";
    router.replace(`/cm/handovers${search}`);
  }, [router]);
  return <RedirectingLoader label="Loading Requests & Approvals…" />;
}
