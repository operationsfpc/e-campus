"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { DashboardLayout } from "@/components/DashboardLayout";
import { TabPageLoader } from "@/components/TabPageLoader";
import { useRoleTab } from "@/hooks/useRoleTab";
import type { CAMTabId } from "@/components/CAMDashboard";

const CAMDashboard = dynamic(() => import("@/components/CAMDashboard").then(m => m.CAMDashboard), {
  ssr: false,
  loading: () => <TabPageLoader message="Loading CM Dashboard…" />
});

const normalizeCmTab = (t?: string): CAMTabId => {
  if (t === "schedule") return "timetable";
  if (t === "daily_config" || t === "daily-configs") return "config";
  if (t === "leave-approvals" || t === "leaves" || t === "requests" || t === "approvals") return "handovers";
  if (t === "weekly-plan") return "faculty_weekly_plan";
  if (t === "academic-tracker") return "academic_tracker";
  if (t === "exams" || t === "marks") return "exams_and_marks";
  if (t === "concern" || t === "tickets" || t === "campus_log") return "concerns";
  return (t || "overview") as CAMTabId;
};

export default function CAMTabPage() {
  const params = useParams();
  const rawTab = (params?.tab as string) || "overview";
  const routeTab = normalizeCmTab(rawTab);
  const { activeTab, handleTabChange } = useRoleTab<CAMTabId>("/cm", routeTab, normalizeCmTab);

  // /cm/daily_config deep link: land on Config with ?open=daily_config so
  // CAMDashboard opens the Day Order configurator modal on mount.
  useEffect(() => {
    if (rawTab === "daily_config" || rawTab === "daily-configs") {
      if (typeof window !== "undefined" && !window.location.search.includes("open=daily_config")) {
        window.history.replaceState(null, "", "/cm/config?open=daily_config");
      }
    }
  }, [rawTab]);

  return (
    <DashboardLayout requiredRole="cm">
      <CAMDashboard
        activeTab={activeTab}
        onTabChange={handleTabChange}
      />
    </DashboardLayout>
  );
}
