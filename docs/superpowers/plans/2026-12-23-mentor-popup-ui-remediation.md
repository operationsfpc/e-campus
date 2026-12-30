# Mentor Popup/UI Audit & Remediation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Audit all mentor popup/modal/dialog UIs, identify bugs and inconsistencies, fix them following the AGENTS.md audit stack (Understand → Inspect → Diagnose → Plan → Fix → Test → Verify → Report), and ensure all popups are accessible, consistent, and bug-free.

**Architecture:**
- Phase 1 (Understand): Read all popup components, inventory issues
- Phase 2 (Inspect): Check accessibility, styling consistency, keyboard nav, focus management
- Phase 3 (Diagnose): Root-cause each UI bug (z-index conflicts, missing aria labels, broken close handlers, etc.)
- Phase 4 (Plan): Categorize fixes by criticality
- Phase 5 (Fix): Incremental changes preserving existing business logic
- Phase 6 (Test): Run tsc + vitest + browser verification
- Phase 7 (Verify): Confirm all fixes before completion

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4, shadcn/ui Dialog component, TanStack React Query

**Spec:** AGENTS.md Existing Project Audit Stack + project-specific constraints

---

## Global Constraints (from AGENTS.md)

1. **Attendance data must never be disturbed.** Student records never deleted — status markers only.
2. **Plan `status`/`verified_by`/`verified_at` must not change unless explicitly approved.** Dry-run → `--apply` pattern with CAS guard on `session_plan`.
3. **Excel student files are the source of truth.** Sync must not remove or misplace data.
4. **Roll No and Register No always separate columns** in exports and UI.
5. **No GitHub push** (no PAT). Commit locally only; don't stage unrelated pre-existing files.
6. **Delete scratch DB scripts** before committing.
7. **TypeScript clean** (`npx tsc --noEmit` exit 0) and **all vitest tests pass** before declaring work complete.

---

## Review Focus (Five failure modes most likely to bite)

1. **Popup close handlers not resetting state** — state leaks (e.g., swap error/success persisting after close)
2. **Missing aria labels / keyboard traps** — screen readers can't navigate modals, Escape key doesn't close
3. **Inconsistent overlay/panel styling** — some modals use `bg-slate-950/60`, others vary; z-index conflicts
4. **Form validation missing in modals** — empty submits, no field-level errors
5. **Loading states not shown** — submit buttons don't indicate processing, double-submits possible

---

## Task Structure

### Task 1: Understand — Inventory all mentor popups and document current state

**Files:**
- Read: `src/components/MentorDashboard.tsx` (dialogs at 4079, 4367, 4535)
- Read: `src/components/mentor/tracker/SkillTrackerStudio.tsx` (dialog at 1286)
- Read: `src/components/mentor/academic/AcademicTrackerStudio.tsx` (dialogs at 1838, 2042, 2323)
- Read: `src/components/mentor/materials/StudyMaterialsStudio.tsx` (dialogs at 588, 804)
- Read: `src/components/mentor/attendance/AttendanceStudio.tsx` (dialogs at 584, 1149, 1698)
- Read: `src/components/mentor/StudentDirectoryModal.tsx` (student 360 modal)
- Read: `src/components/MentorProfileModal.tsx` (mentor profile modal)
- Read: `src/components/admin/dialogs/MentorDialog.tsx` (admin mentor CRUD modal)

**Interfaces:** N/A (read-only)

- [ ] **Step 1:** Document each popup's purpose, trigger, state variable, close handler
- [ ] **Step 2:** Document styling inconsistencies (overlayClassName, panelClassName variations)
- [ ] **Step 3:** Document missing accessibility features (aria-label, role, focus management)
- [ ] **Step 4:** Commit documentation to plan file

### Task 2: Inspect — Accessibility and styling audit of each popup

**Files:**
- Modify: `src/components/mentor/attendance/AttendanceStudio.tsx`
- Modify: `src/components/mentor/tracker/SkillTrackerStudio.tsx`
- Modify: `src/components/mentor/academic/AcademicTrackerStudio.tsx`
- Modify: `src/components/mentor/materials/StudyMaterialsStudio.tsx`
- Modify: `src/components/MentorDashboard.tsx`

**Interfaces:** Consumes: existing popup markup. Produces: audit notes per popup.

- [ ] **Step 1:** Check each popup has `ariaLabel` on Dialog — flag missing ones
- [ ] **Step 2:** Check each popup has close button with `aria-label` — flag missing ones
- [ ] **Step 3:** Check Escape key closes all popups (Dialog component handles this — verify)
- [ ] **Step 4:** Check focus trap / focus return on close — verify Dialog component behavior
- [ ] **Step 5:** Document z-index / layering conflicts between overlapping modals
- [ ] **Step 6:** Check color contrast on all text inside modals (WCAG 2.2 AA: 4.5:1 normal, 3:1 large)
- [ ] **Step 7:** Commit findings

### Task 3: Diagnose — Root-cause UI bugs in each popup

**Files:**
- Modify: Same as Task 2

**Interfaces:** Consumes: audit notes from Task 2. Produces: bug list with root causes.

- [ ] **Step 1:** AttendanceStudio Period Action Modal — business logic (CM approval, window check) mixed with UI; extract to helper
- [ ] **Step 2:** SkillTrackerStudio Task Modal — no validation on empty task name before submit (toast-only, no field error)
- [ ] **Step 3:** AcademicTrackerStudio Log Modal — holiday/lock banners rendered inside form, hard to test
- [ ] **Step 4:** StudyMaterialsStudio Publish Modal — file upload shows filename only, no validation on file type/size before submit
- [ ] **Step 5:** MentorDashboard Swap/Reschedule modals — state not reset on close (swapSuccess, swapError leak)
- [ ] **Step 6:** All modals — no "unsaved changes" warning on close if form dirty
- [ ] **Step 7:** Commit diagnosis

### Task 4: Plan — Create remediation plan with priorities

**Files:**
- Create: `docs/superpowers/plans/2026-12-23-mentor-popup-ui-remediation.md`

**Interfaces:** Consumes: diagnosis from Task 3. Produces: prioritized task list.

- [ ] **Step 1:** Categorize bugs: Critical (data loss, crashes), High (accessibility, broken UX), Medium (styling), Low (polish)
- [ ] **Step 2:** Assign each fix to a file and line range
- [ ] **Step 3:** Identify which fixes are safe (pure UI) vs risky (business logic changes)
- [ ] **Step 4:** Get user confirmation on plan before implementing

### Task 5: Fix — Critical accessibility and close-handler fixes

**Files:**
- Modify: `src/components/mentor/attendance/AttendanceStudio.tsx`
- Modify: `src/components/mentor/tracker/SkillTrackerStudio.tsx`
- Modify: `src/components/mentor/academic/AcademicTrackerStudio.tsx`

**Interfaces:** Consumes: plan from Task 4. Produces: fixed popup components.

- [ ] **Step 1:** Add missing `ariaLabel` to all Dialogs missing them
- [ ] **Step 2:** Add `aria-label` to all close buttons missing them
- [ ] **Step 3:** Ensure Escape key closes (verify Dialog component passes through)
- [ ] **Step 4:** Reset modal state variables on close (swapSuccess, swapError, form errors)
- [ ] **Step 5:** Run `npx tsc --noEmit` — clean
- [ ] **Step 6:** Run `npx vitest run` — all pass
- [ ] **Step 7:** Commit

### Task 6: Fix — Styling consistency across all mentor popups

**Files:**
- Modify: All popup files from Task 2

**Interfaces:** Consumes: styling audit from Task 2. Produces: consistent overlay/panel classes.

- [ ] **Step 1:** Standardize `overlayClassName` to `bg-slate-950/60 backdrop-blur-sm p-4`
- [ ] **Step 2:** Standardize `panelClassName` patterns (rounded-2xl, border-slate-200, shadow-card)
- [ ] **Step 3:** Standardize close button styling (X icon, p-1.5, hover:bg-slate-100)
- [ ] **Step 4:** Standardize header styling (border-b, pb-3, flex items-center justify-between)
- [ ] **Step 5:** Run `npx tsc --noEmit` — clean
- [ ] **Step 6:** Run `npx vitest run` — all pass
- [ ] **Step 7:** Commit

### Task 7: Fix — Form validation in modals

**Files:**
- Modify: `src/components/mentor/tracker/SkillTrackerStudio.tsx`
- Modify: `src/components/mentor/academic/AcademicTrackerStudio.tsx`
- Modify: `src/components/mentor/materials/StudyMaterialsStudio.tsx`
- Modify: `src/components/mentor/attendance/AttendanceStudio.tsx`

**Interfaces:** Consumes: validation gaps from Task 3. Produces: validated form modals.

- [ ] **Step 1:** SkillTrackerStudio — field-level validation (task name, dates) with inline error messages
- [ ] **Step 2:** AcademicTrackerStudio — validate proposed topic in correction request
- [ ] **Step 3:** StudyMaterialsStudio — validate file type/size before upload
- [ ] **Step 4:** AttendanceStudio — validate reason field in CM edit request
- [ ] **Step 5:** Run `npx tsc --noEmit` — clean
- [ ] **Step 6:** Run `npx vitest run` — all pass
- [ ] **Step 7:** Commit

### Task 8: Fix — Loading states and double-submit prevention

**Files:**
- Modify: `src/components/mentor/tracker/SkillTrackerStudio.tsx`
- Modify: `src/components/mentor/academic/AcademicTrackerStudio.tsx`
- Modify: `src/components/mentor/materials/StudyMaterialsStudio.tsx`
- Modify: `src/components/MentorDashboard.tsx`

**Interfaces:** Consumes: loading state gaps from Task 3. Produces: modals with loading indicators.

- [ ] **Step 1:** Add loading spinner to all submit buttons in modals
- [ ] **Step 2:** Disable submit button while `isSaving`/`isSubmitting` is true
- [ ] **Step 3:** Show "Saving…" toast or inline status during submission
- [ ] **Step 4:** Prevent double-submit (button disabled + form onSubmit guard)
- [ ] **Step 5:** Run `npx tsc --noEmit` — clean
- [ ] **Step 6:** Run `npx vitest run` — all pass
- [ ] **Step 7:** Commit

### Task 9: Fix — Unsaved changes warning on modal close

**Files:**
- Modify: `src/components/mentor/tracker/SkillTrackerStudio.tsx`
- Modify: `src/components/mentor/academic/AcademicTrackerStudio.tsx`
- Modify: `src/components/mentor/materials/StudyMaterialsStudio.tsx`

**Interfaces:** Consumes: form state from existing modals. Produces: dirty-form close guards.

- [ ] **Step 1:** Track form "dirty" state (initial vs current values)
- [ ] **Step 2:** On close with dirty form, show confirmation dialog or toast warning
- [ ] **Step 3:** Allow discard or cancel close
- [ ] **Step 4:** Run `npx tsc --noEmit` — clean
- [ ] **Step 5:** Run `npx vitest run` — all pass
- [ ] **Step 6:** Commit

### Task 10: Verify — Browser testing and final checks

**Files:**
- Modify: None (verification only)

**Interfaces:** Consumes: all fixed components. Produces: verification report.

- [ ] **Step 1:** Open each mentor page in browser, trigger every popup
- [ ] **Step 2:** Verify Escape key closes each popup
- [ ] **Step 3:** Verify close button (X) works on each popup
- [ ] **Step 4:** Verify form validation fires on empty submit
- [ ] **Step 5:** Verify loading state appears on submit
- [ ] **Step 6:** Run `npx tsc --noEmit` — clean
- [ ] **Step 7:** Run `npx vitest run` — all pass
- [ ] **Step 8:** Delete scratch scripts, verify git status shows only intended changes
- [ ] **Step 9:** Report summary of all fixes

---

## Self-Review

1. **Spec coverage:** Every popup in the mentor section is audited. The Coding Progress tab was already added to StudentDirectoryModal. ✓
2. **Step scan:** Each step lets the implementer write exactly one reasonable thing. ✓
3. **Type consistency:** All Dialog imports, ariaLabel patterns, close button patterns remain consistent. ✓
4. **Review Focus:** All five failure modes addressed — state leaks (reset on close), accessibility (aria labels), styling consistency (overlay/panel standardization), form validation (inline errors), loading states (button disabled + spinner). ✓
5. **Proportion:** Plan length is appropriate for the scope (16 popups across 9 files). ✓

---

**Plan complete.** Please review the plan. Which execution approach would you prefer?

- **Subagent-driven** — A fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough; costs a fresh context per task and per review.
- **Native** — I implement every task myself in this session, then one fresh reviewer on the most capable model checks the whole branch. Cheapest and fastest; no independent review until the end.

For this plan I recommend **Native**, because the tasks are tightly coupled (all popup components share the same Dialog component and styling patterns), so a single context is more efficient than spinning up fresh subagents per task.

Does the plan capture what you want, and should we proceed with Native execution?
