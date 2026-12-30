"use client";

import { useApp } from "@/context/AppContext";
import { DashboardLayout } from "@/components/DashboardLayout";
import { NotificationsView } from "@/components/NotificationsView";

export default function CamNotificationsPage() {
  const { currentCAM, currentUser } = useApp();
  const effectiveUserId = currentCAM?.id || currentUser?.reference_id || currentUser?.id || "cam_user";

  return (
    <DashboardLayout requiredRole="cm">
      <div className="p-4 md:p-8 min-h-dvh bg-slate-50/50">
        <NotificationsView userId={effectiveUserId} portalType="cm" />
      </div>
    </DashboardLayout>
  );
}
