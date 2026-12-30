"use client";

import React, { useState } from "react";
import { GraduationCap, Upload } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/button";
import { StudentDirectory } from "@/components/kam/students/StudentDirectory";
import { StudentImportDialog } from "@/components/admin/dialogs/StudentImportDialog";

export const StudentsTab: React.FC = () => {
  const [importOpen, setImportOpen] = useState(false);

  return (
    <div className="space-y-4 animate-fadeIn font-sans text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          icon={GraduationCap}
          title="Student Directory"
        />
        <Button type="button" onClick={() => setImportOpen(true)} className="text-xs">
          <Upload className="h-4 w-4" />
          Import Students
        </Button>
      </div>

      <StudentDirectory />

      <StudentImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
      />
    </div>
  );
};
