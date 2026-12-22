"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { DashboardLayout } from "@/components/DashboardLayout";
import { TabPageLoader } from "@/components/TabPageLoader";
import { useRoleTab } from "@/hooks/useRoleTab";
import type { AdminTab } from "@/components/admin/types";

const AdminDashboard = dynamic(() => import("@/components/AdminDashboard").then(m => m.AdminDashboard), {
  ssr: false,
  loading: () => <TabPageLoader message="Loading Admin Central…" />
});

const normalizeAdminTab = (t?: string): AdminTab => {
  if (t === "schedule") return "schedules";
  if (t === "exams") return "examinations";
  if (t === "tasks") return "mentor_tasks";
  if (t === "approvals") return "oversight";
  if (t === "audit" || t === "audit_logs") return "logs";
  if (t === "attendance") return "monitoring";
  return (t || "overview") as AdminTab;
};

export default function AdminTabPage() {
  const params = useParams();
  const rawTab = (params?.tab as string) || "overview";
  const routeTab = normalizeAdminTab(rawTab);
  const { activeTab, handleTabChange } = useRoleTab<AdminTab>("/admin", routeTab, normalizeAdminTab);

  return (
    <DashboardLayout requiredRole="admin">
      <AdminDashboard
        activeTab={activeTab}
        onTabChange={handleTabChange}
      />
    </DashboardLayout>
  );
}
