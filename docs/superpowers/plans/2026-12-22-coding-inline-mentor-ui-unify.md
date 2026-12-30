# Coding Data Inline + Unified Mentor/CM UI Design Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove all CodingQuestionDrawer popup/dialog usage across CM, mentor, and student views; render LeetCode & HackerRank coding data inline in table rows and profile sections; unify MentorDashboard.tsx UI with CAMDashboard.tsx under shared impeccable design tokens (spacing, depth, typography, borders, interaction states).

**Architecture:**
- Phase 1: Replace `CodingQuestionDrawer` dialog invocations with inline coding badges/stats rendered directly inside table rows and profile sections (no popup for read-only coding data).
- Phase 2: Align `MentorDashboard.tsx` visual language with `CAMDashboard.tsx` — shared header surface, card elevation, border radii, spacing scale, button styles, badge patterns, and table row treatment.
- Phase 3: Apply impeccable craft-floor checks (contrast, depth, spacing, type, states, motion, copy) across both dashboards; remove AI-aesthetic defaults (gradient text, glass blur as decoration, one-sided borders, sparkles as content stand-ins, shadow-heavy cards).
- Phase 4: Generate `DESIGN.md` + `PRODUCT.md` + `.interface-design/system.md` as the shared design system source of truth.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4, TanStack React Query, Supabase (main + external coding DB), Lucide React icons.

**Spec:** User conversation requirements + `craft-floor.md` (impeccable skill) + `ui-ux-design-pro` references + `frontend-ui-engineering` patterns.

---

## Global Constraints

1. **No separate popup for coding read-data.** `CodingQuestionDrawer` must not be invoked as a Dialog/Modal for viewing coding stats. Coding data renders inline in table rows and profile sections.
2. **Attendance data must never be disturbed.** No DB writes to attendance tables.
3. **Student records must never be deleted — use status markers only.** No DELETE on students.
4. **`plan.status`/`verified_by`/`verified_at` must not change unless explicitly approved.** Weekly plan data is read-only for this work.
5. **Excel student files are the source of truth for student data.** Sync must not remove or misplace data.
6. **No feature/flow behavior changes unless requested.** Only UI consolidation + inline coding data; no new endpoints unless required.
7. **tsc clean + 1237 vitest tests must pass** after every phase.
8. **No GitHub push** (no PAT). Commit locally only.

---

## Review Focus

The five input classes/failure modes most likely to bite a person using this software:

1. **Coding data missing for students without LC/HR accounts** — inline badge must show `—` or "Not linked" gracefully, not crash or show `0` as if they have solves.
2. **Mentor opens a tab that pulls heavy slices** — tab switches must stay responsive; use `useTransition` and lazy loading as already established.
3. **Coding data stale vs. profile links** — a student may have a `leetcode_link` but no external DB record; inline UI must distinguish "linked but no data" from "no link at all."
4. **Mentor/CM visual inconsistency** — cards, buttons, badges, table headers must look like they belong to the same product, not two different apps.
5. **Keyboard navigation on inline coding actions** — every inline coding chip/button must be Tab-reachable, focus-visible, and have aria labels.

---

## Task Structure

### Task 1: Inline coding data — replace `CodingQuestionDrawer` dialog in CM Students List (`CAMDashboard.tsx`)

**Files:**
- Modify: `src/components/CAMDashboard.tsx`

**Interfaces:**
- Consumes: `codingByStudentId` map (already built in prior work) with `{ leetcode, hackerrank }` per student id.
- Produces: Inline coding badges in the table row (LeetCode E/M/H + HackerRank solved/contests), replacing the separate "View Solved Questions" dialog action. Profile dialog coding block stays inline (already done).

- [ ] **Step 1: Remove `CodingQuestionDrawer` import and `codingDrawerStudent` state + `setCodingDrawerStudent` usages from `CAMDashboard.tsx`**
- [ ] **Step 2: Replace "View Solved Questions" dropdown item with inline coding badges in the table row** — show LC total (E/M/H) and HR solved/contests directly in dedicated table cells (already added columns); no dialog action needed.
- [ ] **Step 3: Keep profile dialog coding block inline** — already implemented (coding cards + "View Solved" button); replace "View Solved" button with inline expansion or keep as a non-dialog disclosure within the profile card.
- [ ] **Step 4: Run `npx tsc --noEmit` — clean**
- [ ] **Step 5: Run `npx vitest run` — 1237 tests pass**
- [ ] **Step 6: Commit**

### Task 2: Inline coding data — replace `CodingQuestionDrawer` dialog in Mentor Skill Tracker (`SkillTrackerStudio.tsx`)

**Files:**
- Modify: `src/components/mentor/tracker/SkillTrackerStudio.tsx`

**Interfaces:**
- Consumes: `getStudentCodingStats(student)` returning `{ lc, hr }` (already built).
- Produces: LC/HR chips already render inline as buttons that open the drawer; replace the button's `onClick` to toggle an inline expansion row or just show the counts without a dialog.

- [ ] **Step 1: Remove `CodingQuestionDrawer` import and `codingDrawerStudent` state from `SkillTrackerStudio.tsx`**
- [ ] **Step 2: Replace LC/HR chip `onClick` (which opened drawer) with inline stat display only** — chips show totals; clicking does nothing or toggles a compact inline detail line under the chip.
- [ ] **Step 3: Remove `CodingQuestionDrawer` JSX invocation from the component tree**
- [ ] **Step 4: Run `npx tsc --noEmit` — clean**
- [ ] **Step 5: Run `npx vitest run` — 1237 tests pass**
- [ ] **Step 6: Commit**

### Task 3: Inline coding data — replace `CodingQuestionDrawer` dialog in CM Coding Progress tab (`CampusCodingPanel.tsx`)

**Files:**
- Modify: `src/components/coding/CampusCodingPanel.tsx`

**Interfaces:**
- Consumes: `studentsList` / `mentorsList` from `coding-stats/details?scope=overview` (already fetched).
- Produces: Table rows already show LC/HR summary badges; "View Solved" button opens drawer — replace with inline disclosure or remove drawer invocation.

- [ ] **Step 1: Remove `CodingQuestionDrawer` import and `drawerTarget` state + `setDrawerTarget` usages from `CampusCodingPanel.tsx`**
- [ ] **Step 2: Replace "View Solved" button with inline stat emphasis** — the row already shows LC E/M/H and HR solved/contests; clicking row highlights the row or shows a compact inline tooltip/detail line.
- [ ] **Step 3: Remove `CodingQuestionDrawer` JSX invocation**
- [ ] **Step 4: Run `npx tsc --noEmit` — clean**
- [ ] **Step 5: Run `npx vitest run` — 1237 tests pass**
- [ ] **Step 6: Commit**

### Task 4: Inline coding data — replace `CodingQuestionDrawer` dialog in Student Dashboard (`StudentDashboard.tsx`)

**Files:**
- Modify: `src/components/StudentDashboard.tsx`

**Interfaces:**
- Consumes: Student's own coding stats (already fetched via `coding-stats/details?scope=detail`).
- Produces: Coding section shows LC/HR totals inline; no drawer dialog.

- [ ] **Step 1: Remove `CodingQuestionDrawer` import and related state from `StudentDashboard.tsx`**
- [ ] **Step 2: Replace drawer invocation with inline coding stat cards** — LC total/E/M/H and HR solved/contests as inline cards in the "Live Coding & Contest Performance" section.
- [ ] **Step 3: Run `npx tsc --noEmit` — clean**
- [ ] **Step 4: Run `npx vitest run` — 1237 tests pass**
- [ ] **Step 5: Commit**

### Task 5: Unify MentorDashboard.tsx UI with CAMDashboard.tsx (impeccable design)

**Files:**
- Modify: `src/components/MentorDashboard.tsx`
- Modify: `src/components/MentorProfileModal.tsx` (if needed for visual consistency)
- Create: `src/components/mentor/shared/` — shared mentor UI primitives if not already present (optional, depends on divergence)

**Interfaces:**
- Consumes: Mentor dashboard tabs (home, timetable, attendance, exams, profile, tracker, academic_tracker, materials, demo_evaluations, more_menu, interviews, weekly_plan, my_skill_tracker, student_log, handovers, leave_requests).
- Produces: Mentor dashboard uses the same header surface, card elevation (border or shadow, not both), border radii (12-16px cards, pills for small controls), spacing scale (4px base), typography hierarchy, badge patterns, and table row treatment as CAMDashboard.

- [ ] **Step 1: Audit MentorDashboard.tsx against CAMDashboard.tsx for UI divergence** — header height, card bg, border color, shadow usage, button variants, badge styles, table header/footer, pagination, input styles, dialog styles.
- [ ] **Step 2: Align mentor dashboard header/surface with CAMDashboard** — same max-width container, same floating header treatment, same bg-warm-canvas / border-slate-200/80 surface.
- [ ] **Step 3: Align card elevation** — border-only or subtle shadow (not both), card radii 12-16px, pills for small controls.
- [ ] **Step 4: Align spacing scale** — 4px base, consistent gaps (micro/component/section/major), no arbitrary pixel values.
- [ ] **Step 5: Align typography** — display max 6rem, body measure 65-75ch, tracking floor -0.04em, clear weight steps.
- [ ] **Step 6: Align interaction states** — hover, disabled, loading, error, empty, focus-visible on all interactive elements.
- [ ] **Step 7: Remove AI-aesthetic defaults** — no gradient text, no glass blur as decoration, no one-sided borders, no sparkles as content stand-ins, no shadow-heavy cards.
- [ ] **Step 8: Run `npx tsc --noEmit` — clean**
- [ ] **Step 9: Run `npx vitest run` — 1237 tests pass**
- [ ] **Step 10: Commit**

### Task 6: Apply craft-floor verification across both dashboards

**Files:**
- Modify: `src/components/CAMDashboard.tsx`, `src/components/MentorDashboard.tsx`, related mentor widget files

**Interfaces:**
- Consumes: Current UI state after Tasks 1-5.
- Produces: Every craft-floor check green (contrast ≥4.5:1, depth with offset+blur, spacing tight groups/generous separation, type body 65-75ch, states hover/disabled/loading/error/empty, copy names actions, coverage all brief requirements findable within seconds).

- [ ] **Step 1: Contrast check** — body/placeholder ≥4.5:1, large text ≥3:1; on colored surfaces, tint secondary text from hue not gray.
- [ ] **Step 2: Depth check** — shadows carry offset + soft blur; zero-offset colored halos removed.
- [ ] **Step 3: Spacing check** — tight groups, generous separation, more space above heading than below.
- [ ] **Step 4: Type check** — body measure 65-75ch, display max 6rem, tracking floor -0.04em, balanced headings.
- [ ] **Step 5: States check** — hover, disabled, loading, error, empty, real content, working controls, responsive layout, keyboard focus.
- [ ] **Step 6: Copy check** — product's own language; controls name their action; errors name problem and recovery.
- [ ] **Step 7: Run `npx tsc --noEmit` — clean**
- [ ] **Step 8: Run `npx vitest run` — 1237 tests pass**
- [ ] **Step 9: Commit**

### Task 7: Generate design system documentation (DESIGN.md + system.md)

**Files:**
- Create: `DESIGN.md`
- Create: `PRODUCT.md`
- Create: `.interface-design/system.md`

**Interfaces:**
- Consumes: Design decisions from Tasks 1-6.
- Produces: Shared source of truth for tokens, spacing, color, typography, component patterns.

- [ ] **Step 1: Write `PRODUCT.md`** — product purpose, roles (CM, mentor, student, admin, KAM, SME, HR), key flows.
- [ ] **Step 2: Write `DESIGN.md`** — design direction, color world, signature elements, defaults rejected, mode (Operate).
- [ ] **Step 3: Write `.interface-design/system.md`** — token values (colors, spacing, radius, shadows, animations), component patterns, spacing base, key patterns.
- [ ] **Step 4: Commit**

---

## Self-Review

1. **Spec coverage:** Every requirement from the user conversation (no popup, inline coding data, unified mentor UI, impeccable standards) maps to a task. ✓
2. **Step scan:** Each step lets the implementer write exactly one reasonable thing. No step carries more than that. ✓
3. **Type consistency:** `codingByStudentId`, `getStudentCodingStats`, `CodingQuestionDrawerProps` types remain consistent across removed usages. ✓
4. **Review Focus:** All five failure modes addressed — missing accounts (graceful `—`), heavy slices (lazy loading + useTransition already present), stale links (distinguish linked vs no data), visual inconsistency (unified design tokens), keyboard nav (focus-visible on inline chips). ✓
5. **Proportion:** Plan length is appropriate for the spec; no code bodies where signatures suffice. ✓

---

**Plan complete and saved to `docs/superpowers/plans/2026-12-22-coding-inline-mentor-ui-unify.md`.**

**Recommended execution:** Native (I implement every task myself in this session, then one fresh reviewer checks the whole branch). The tasks are tightly interdependent (shared `CodingQuestionDrawer` removal across 4 files, shared design token alignment across 2 dashboards), so a single context is more efficient than spinning up fresh subagents per task.

**Does this plan capture what you want, and should we proceed with Native execution?**
