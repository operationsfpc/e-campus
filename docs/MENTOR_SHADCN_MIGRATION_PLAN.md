# Mentor Workspace — shadcn Migration Plan (flow & UI preserved)

Aligns with the repo-wide `SHADCN_MIGRATION_PLAN.md`. Scope: mentor role only.
**Rule:** presentational swaps only — every handler, state, prop, `<input id>`, `aria-*`, keyboard behaviour and payload stays exactly the same. Each phase must render pixel-equivalent classes before commit.

## 0. Ground-truth inventory (verified by scan)

| File | shadcn ui already used | Raw surface |
|---|---|---|
| MentorDashboard.tsx | ActionMenu, Dialog, Pagination, TabErrorBoundary | 10 card/table raw blocks |
| MentorExamMarksStudio.tsx | Dialog, Pagination, **Table** | 26 raw card/table blocks, 5 pill sites |
| MentorProfileModal.tsx | Dialog, Table | 52 raw card/table blocks |
| MentorTaskAssignmentStudio.tsx | Dialog | 4 blocks, 2 pills |
| StudentDirectoryModal.tsx | (none) | 6 blocks, 18 pill sites, raw overlay div |
| StudentLogStudio.tsx | (none) | 1 table, 2 pills, raw buttons |
| AcademicTrackerStudio.tsx | Dialog, Pagination | 3 blocks, 2 pills |
| AttendanceStudio.tsx | Dialog, Pagination | 1 table, 5 pills |
| DemoEvaluationStudio.tsx | (none) | 5 blocks |
| HandoverLedger.tsx | (none) | 2 tables |
| StudyMaterialsStudio.tsx | ActionMenu, Dialog, Pagination | 2 blocks |
| TimetableView.tsx | (none) | 9 pill sites (grid cells) |
| SkillAssessmentTab.tsx | Dialog, Pagination | 4 blocks |
| SkillTrackerStudio.tsx | Dialog, Pagination | 2 blocks, progress bar raw |

**Zero usage today:** Badge, Card, Button, Avatar, Progress, Skeleton, Tooltip, Separator, Tabs, AlertDialog, Input/Textarea/Label, ScrollArea.

## 1. Mapping rules (raw → shadcn, identical visuals)

| Current raw pattern | shadcn replacement | Parity classes |
|---|---|---|
| `<span class="rounded-full text-[11px] bg-emerald-50 text-emerald-700 border-emerald-200">` | `<Badge variant="success">` | already matches Badge's classes |
| amber pill | `<Badge variant="warning">` / default | `Badge.default` |
| rose pill | `<Badge variant="destructive">` |  |
| slate pill | `<Badge variant="secondary">` / outline |  |
| `bg-white border rounded-2xl p-5 shadow-card` section | `<Card>` + `CardHeader/CardTitle/CardDescription/CardContent` | add `className` with the same tokens |
| `bg-slate-900 hover:bg-slate-800 text-white` button | `<Button variant="brand">` | identical |
| `bg-rose-50 text-rose-700` button | `<Button variant="destructive">` (or ghost+classes) | visual check |
| icon square buttons (help, close, refresh) | `<Button variant="outline" size="icon">` |  |
| submit with `isSubmitting` + Loader2 | `<LoadingButton isLoading loadingText>` | already wraps Button |
| raw `<table>` | `<Table>`/`<TableHeader>`/`<TableRow>`/`<TableHead>`/`<TableCell>` | keep all `className` tokens |
| raw `fixed inset-0` overlay (StudentDirectoryModal) | `<Dialog>` | focus trap + Escape for free |
| delete confirm (`confirm()`-style inline JS) | `<AlertDialog>` or existing `ActionDialog` |  |
| student initials circle | `<Avatar>` + `AvatarFallback` |  |
| `bg-amber-500 to-emerald-500 h-1.5` progress bar (SkillTracker) | `<Progress>` | custom indicator class |
| `animate-pulse` loading placeholders (MentorDashboard) | `<Skeleton>` | same heights/rounding |
| `title="…" truncation` | `<Tooltip>` (where a title is the only affordance) | optional phase |
| sub-view toggle (StudentLog directory/studio) | `<Tabs>` segmented style | only if pills match current look |
| internal `overflow-y-auto` panels | keep native (no swap) | — |

## 2. Do NOT convert (flow/affordance changes)
- Native `<select>` dropdowns (35+) — shadcn Select is a popover; the repo plan wants Combobox, but that changes interaction. Later, opt-in phase only.
- Toasts (`ToastContext`) — already standardised app-wide.
- QuickJump palette — custom, works.
- Student360 recharts — only revisit under the repo-wide `chart.tsx` phase.
- Calendar/date `<input type="date">` — native is fine.

## 3. Phases (mentor only)

**Phase 1 — Badge (lowest risk, widest reach)**
Files: TimetableView (9), StudentDirectoryModal (18), AttendanceStudio (5), MentorExamMarksStudio (5), StudentLogStudio (2), AcademicTrackerStudio (2), MentorTaskAssignmentStudio (2), MentorDashboard.
Checklist: map each tone to Badge variant; keep `title=`, truncation classes via `className`.
Verify: tsc, vitest, screenshots of Timetable + Attendance + StudentDirectory pill rows.

**Phase 2 — Card**
Files (raw blocks): MentorProfileModal (52), MentorExamMarksStudio (26), MentorDashboard (10), StudentDirectoryModal (6), DemoEvaluationStudio (5), SkillAssessmentTab (4), MentorTaskAssignmentStudio (4), AcademicTrackerStudio (3), HandoverLedger (2), StudyMaterialsStudio (2), SkillTrackerStudio (2), StudentLogStudio, TimetableView frame, AttendanceStudio.
Checklist: `Card` root + `CardHeader/CardTitle/CardDescription`; keep the exact padding/border classes on `className`.
Verify: side-by-side screenshots per tab before/after.

**Phase 3 — Button + LoadingButton**
Files: StudentLogStudio, StudentDirectoryModal, DemoEvaluationStudio, TimetableView (help/week/Now), StudyMaterialsStudio, AcademicTrackerStudio, AttendanceStudio, MentorDashboard quick actions.
Checklist: variant mapping (brand/secondary/ghost/outline/destructive/success); sizes `xs|sm|icon`; keep `id`, `aria-*`, `title`.
Verify: focus-visible rings, disabled states, loading text unchanged.

**Phase 4 — Table**
Files: HandoverLedger, StudentLogStudio recent-logs, StudentDirectoryModal (5 tables), SkillTrackerStudio, AcademicTrackerStudio, AttendanceStudio, MentorTaskAssignmentStudio.
Checklist: keep `min-w` wrappers and sticky thead classes; port `<thead>`/`<tr>` classes into `TableHead/TableRow` classNames.
Verify: horizontal scroll + sticky behaviour at 1440/768/390.

**Phase 5 — Dialog / AlertDialog**
Files: StudentDirectoryModal (replace raw overlay — the only remaining one), destructive confirms in StudentLogStudio + MentorTaskAssignmentStudio (use `AlertDialog`/`ActionDialog`).
Verify: Escape, focus trap, backdrop, aria labels identical.

**Phase 6 — Avatar, Progress, Skeleton, Tooltip**
- Avatar: student initials in StudentDirectoryModal + StudentLogStudio cards.
- Progress: SkillTrackerStudio ratio bar.
- Skeleton: MentorDashboard loading placeholders.
- Tooltip: truncated badges/labels that rely only on `title`.
Verify: tsc, vitest, screenshots.

**Phase 7 — Tabs (visual-parity only, opt-in)**
Targets: StudentLogStudio directory/studio switch; DemoEvaluationStudio left/right split headers; StudyMaterials unit pills — convert only where the segmented styling matches the current pill look; skip otherwise.

## 4. Verification per phase
1. `npx tsc --noEmit`
2. `npx vitest run` (baseline 1,255 passing)
3. Before/after screenshots at 1440×900, 768×1024, 390×844 for every touched tab
4. Manual keyboard pass (Tab/Enter/Escape) on converted controls
5. No changes to ids, handlers, state, API calls, or data flow

## 5. Suggested order of execution
Phase 1 → 3 → 2 → 4 → 5 → 6 (→ 7 opt-in). Badge/Button are drop-ins with existing parity tokens; Card and Table need class porting; Dialog/AlertDialog close the last accessibility gaps.
