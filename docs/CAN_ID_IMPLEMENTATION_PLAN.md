# CAN ID — Implementation Plan

## Audit findings

### Data model
- `can_id` does not exist anywhere in the codebase (grep: 0 matches).
- Student identifiers today: `id`, `register_number`, `roll_number`, plus `aadhar_number`, `pan_number`.
- Schema source: `postgres_schema.sql` (students table) and runtime migrations in `src/lib/migrations.ts`.
- Type: `Student` interface in `src/context/AppContext.tsx` (has `register_number`, `roll_number`, `aadhar_number`, ...).

### Import / upload path (where it will be uploaded)
- The existing Excel student importer lives in **`src/components/CAMDashboard.tsx`** (CM role):
  - Template download: `handleDownloadStudentTemplate` — starts line 9529, headers at line ~9581.
  - File parse: `handleStudentFileSelect` — line ~9763.
  - Column mapping: `mapRowToStudentObject` — line 9712.
  - Confirm/import: `handleConfirmStudentImportSubmit` — line ~9901 → `POST /api/students`.
- **Admin has no Excel student importer today.** `/admin/students` (`src/components/admin/people/StudentsTab.tsx`) renders `StudentDirectory` which only supports search + Excel export.
- `POST /api/students` (`src/app/api/students/route.ts`) accepts a JSON array (bulk, allowed for `admin` and `cm`) and upserts into `students` + `users`.
- `PUT /api/students` edits a single student (allowed for student/cm/admin/mentor; students are gated by `profile_edit_allowed_classes`).
- `GET /api/data` already uses `SELECT * FROM students` for all scoped roles (student sees own row, CM/mentor sees campus rows, KAM sees managed campuses), so a new column flows through automatically once added to the table and type.

### Display locations (where it will show)
| Role | Surface | File |
|---|---|---|
| Admin | Students tab directory + Student 360 + Excel export | `src/components/admin/people/StudentsTab.tsx`, `src/components/kam/students/StudentDirectory.tsx`, `Student360.tsx` |
| CM | Student Directory table + Student 360 + export | `src/components/CAMDashboard.tsx`, `src/components/kam/students/StudentsRegistryTable.tsx`, `Student360.tsx` |
| Mentor | Student 360 modal | `src/components/mentor/StudentDirectoryModal.tsx` |
| KAM | Students Registry + Student 360 + export | `src/components/kam/students/StudentsRegistryTable.tsx`, `StudentDirectory.tsx`, `Student360.tsx` |
| Student | Own profile card + profile page | `src/components/StudentDashboard.tsx`, `src/components/RoleProfilePage.tsx` |

## Plan

### Phase 1 — Database + schema
1. Add `can_id` to the `students` table:
   - `postgres_schema.sql`: `can_id VARCHAR(100)`.
   - `src/lib/migrations.ts`: `ensureMigration("students_can_id")` with `ALTER TABLE students ADD COLUMN IF NOT EXISTS can_id VARCHAR(100)`.
2. Add `can_id?: string` to the `Student` interface (`src/context/AppContext.tsx`).
3. Index: non-unique by default; unique only if business confirms CAN IDs are unique. Blank/null allowed.

### Phase 2 — API + import
4. `POST /api/students` (bulk):
   - destructure `can_id`, add to `normalizedStudents`, add to the INSERT column list / placeholders / ON CONFLICT update set.
5. `PUT /api/students`:
   - accept `can_id`; allow only `admin` and `cm` to change it (never student self-edit).
6. `src/components/CAMDashboard.tsx`:
   - `mapRowToStudentObject`: allow `canid`, `can`, `canno`, `cannumber`, `canidno` → `mapped.can_id`.
   - `handleDownloadStudentTemplate`: add a `CAN ID` column to the generated template.
7. Admin import entry:
   - Extract the CM import parse/preview into a shared module/component (e.g. `src/lib/studentImport.ts` + `src/components/admin/dialogs/StudentImportDialog.tsx`), or mount the existing preview modal inside Admin `StudentsTab` with an **Import Students** button.
   - Admin uploads the same template containing the CAN ID column; preview shows CAN ID before confirm.
   - Keep the existing `POST /api/students` call so no new endpoint is required.

### Phase 3 — Existing UI display (no new UI elements)
No new panels, cards, badges, columns, or components. CAN ID is appended into the existing identifier display that already renders each student's Roll/Register data, so it updates live from the same data fetch:
8. Admin / CM / KAM directories (`StudentDirectory`, `StudentsRegistryTable`, `CAMDashboard` student directory): render CAN ID inline inside the existing Roll/Register identifier cell/text (e.g. existing `Roll: … Reg: …` line → `Roll: … Reg: … CAN: …`); no new table column.
9. `Student360` header: append `CAN: …` to the existing `Roll: … • Reg: …` line.
10. Mentor `StudentDirectoryModal.tsx`: append CAN ID into the existing register/roll badge line in the student hero card.
11. Student portal (`StudentDashboard.tsx` profile block, `RoleProfilePage.tsx` existing profile values list): show CAN ID inline with the existing register/roll rows, read-only; no new section.
12. Exports (`StudentDirectory.tsx`, `StudentsRegistryTable.tsx`, `Student360.tsx`, CM directory export): include CAN ID in the exported data rows (append within existing identifier field or add only to the Excel row data, not a UI element).

### Phase 4 — Verification
12. `npx tsc --noEmit` clean.
13. `npx vitest run` all passing.
14. Import a sample Excel with CAN ID as admin, verify it appears for mentor, CM, KAM, and the student.
15. Confirm student self-edit cannot modify `can_id`.

## Constraints
- Never delete student records; no destructive migration.
- Roll No and Register No stay separate columns; CAN ID is a new separate column.
- Preserve attendance data and import behavior; blank CAN ID must not block import.
