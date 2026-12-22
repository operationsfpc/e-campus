"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { DashboardLayout } from "@/components/DashboardLayout";
import { TabPageLoader } from "@/components/TabPageLoader";
import { useRoleTab } from "@/hooks/useRoleTab";
import { resolveSmeTab } from "@/lib/utils";
import type { SMEDashboardProps } from "@/components/SMEDashboard";

const SMEDashboard = dynamic(() => import("@/components/SMEDashboard").then(m => m.SMEDashboard), {
  ssr: false,
  loading: () => <TabPageLoader message="Loading SME Evaluation Hub…" />
});

type SmeTab = NonNullable<SMEDashboardProps["activeTab"]>;

export default function SMETabPage() {
  const params = useParams();
  const routeTab = resolveSmeTab(params.tab) as SmeTab;
  const { activeTab, handleTabChange } = useRoleTab<SmeTab>("/sme", routeTab, resolveSmeTab);

  return (
    <DashboardLayout requiredRole="sme">
      <SMEDashboard
        activeTab={activeTab}
        onTabChange={handleTabChange}
      />
    </DashboardLayout>
  );
}
