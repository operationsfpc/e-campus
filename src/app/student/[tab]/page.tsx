"use client";

import { useCallback } from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { DashboardLayout } from "@/components/DashboardLayout";
import { TabPageLoader } from "@/components/TabPageLoader";
import { useRoleTab } from "@/hooks/useRoleTab";

const StudentDashboard = dynamic(() => import("@/components/StudentDashboard").then(m => m.StudentDashboard), {
  ssr: false,
  loading: () => <TabPageLoader message="Loading Student Portal…" />
});

const VALID_STUDENT_TABS = [
  "dashboard",
  "schedule",
  "interviews",
  "tracker",
  "exams",
  "materials",
  "library",
  "fees",
  "on_duty",
  "profile",
  "more_menu"
] as const;

type StudentTab = (typeof VALID_STUDENT_TABS)[number];

const normalizeStudentTab = (t?: string): StudentTab => {
  if (t === "marks") return "exams";
  if (t === "tasks" || t === "academic-tracker") return "tracker";
  if (t === "library") return "materials";
  return VALID_STUDENT_TABS.includes(t as StudentTab) ? (t as StudentTab) : "dashboard";
};

export default function StudentTabPage() {
  const params = useParams();
  const router = useRouter();
  const rawTab = params?.tab as string;
  const routeTab = normalizeStudentTab(rawTab);
  const { activeTab, handleTabChange } = useRoleTab("/student", routeTab, normalizeStudentTab);

  // Tab targets that carry a query (e.g. "exams?focus=3") need a real navigation so
  // the dashboard's searchParams pick them up.
  const onTabChange = useCallback(
    (newTab: string) => {
      if (newTab.includes("?")) {
        router.push(`/student/${newTab}`);
        return;
      }
      handleTabChange(newTab);
    },
    [handleTabChange, router]
  );

  return (
    <DashboardLayout requiredRole="student">
      <StudentDashboard
        activeTab={activeTab}
        onTabChange={onTabChange}
      />
    </DashboardLayout>
  );
}
