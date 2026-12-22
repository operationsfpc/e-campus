"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { DashboardLayout } from "@/components/DashboardLayout";
import { TabPageLoader } from "@/components/TabPageLoader";
import { useRoleTab } from "@/hooks/useRoleTab";

const KAMDashboard = dynamic(() => import("@/components/KAMDashboard").then(m => m.KAMDashboard), {
  ssr: false,
  loading: () => <TabPageLoader message="Loading KAM Portfolio…" />
});

const normalizeKamTab = (t: string): string => {
  if (t === "schedule") return "timetable";
  if (t === "approvals" || t === "leave-approvals" || t === "requests") return "handovers";
  if (t === "concerns") return "campus_log";
  if (t === "students_list") return "students";
  return t || "overview";
};

export default function KAMTabPage() {
  const params = useParams();
  const routeTab = normalizeKamTab((params?.tab as string) || "overview");
  const { activeTab, handleTabChange } = useRoleTab("/kam", routeTab, normalizeKamTab);

  return (
    <DashboardLayout requiredRole="kam">
      <KAMDashboard
        activeTab={activeTab}
        onTabChange={handleTabChange}
      />
    </DashboardLayout>
  );
}
