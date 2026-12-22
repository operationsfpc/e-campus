"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { DashboardLayout } from "@/components/DashboardLayout";
import { TabPageLoader } from "@/components/TabPageLoader";
import { useRoleTab } from "@/hooks/useRoleTab";
import { resolveFeeManagerTab } from "@/lib/utils";

const FeeManagerDashboard = dynamic(
  () => import("@/components/FeeManagerDashboard").then(m => m.FeeManagerDashboard),
  {
    ssr: false,
    loading: () => <TabPageLoader message="Loading Fee Manager…" />
  }
);

export default function FeeManagerTabPage() {
  const params = useParams();
  const routeTab = resolveFeeManagerTab(params?.tab);
  const { activeTab, handleTabChange } = useRoleTab("/fee-manager", routeTab, resolveFeeManagerTab);

  return (
    <DashboardLayout requiredRole="fee_manager">
      <FeeManagerDashboard
        activeTab={activeTab}
        onTabChange={handleTabChange}
      />
    </DashboardLayout>
  );
}
