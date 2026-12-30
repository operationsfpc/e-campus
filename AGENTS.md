<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Output & Generated File Rule (No Brain Saving)
- **NEVER** save deliverables, exported files (`.xlsx`, `.csv`, `.pdf`, `.json`, reports, schedules), or generated artifacts inside `~/.gemini/antigravity/brain/`.
- Always save generated files and exports inside the active project folder (for example `E:\FP time table system\exports\`), keeping temporary scratch scripts strictly out of git commits.


<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Existing Project Audit Stack (Required Before Any Fix)

Before modifying any existing code, follow this workflow: **Understand → Inspect → Diagnose → Plan → Fix → Test → Verify → Report**. Never modify existing code before understanding its dependencies and current behaviour.

### Phase 1: Understand Existing Code
Read project structure, framework, components, APIs, and dependencies.
- `codebase-onboarding` — Understand the existing project structure and architecture.
- `codebase-design` — Understand the current codebase design and module boundaries.
- `context-engineering` — Load relevant context files (AGENTS.md, CLAUDE.md, DESIGN.md, .interface-design/system.md).

### Phase 2: Audit Existing UI
Inspect every page, component, responsive layout, console error, and network request.
- `code-review-and-quality` — Multi-axis code review before any change.
- `frontend-ui-engineering` — Inspect and improve frontend implementation (React 19, Tailwind v4).
- `ui-ux-design-pro` — Identify UI/UX problems and improve usability.
- `web-design-guidelines` — Audit UI against web design guidelines.
- `design-taste-frontend` — Improve visual quality and craft.
- `accessibility-engineering` — Audit for WCAG 2.2 AA conformance (contrast, keyboard nav, focus rings).
- `react` — Inspect and fix React components (hooks, state, effects).
- `nextjs` — Inspect and fix Next.js 16 App Router (routing, caching, server components).
- `tailwind` — Inspect and fix Tailwind CSS v4 styling.
- `shadcn` — Inspect and fix shadcn/ui components.

### Phase 3: Diagnose Problems
Find broken functionality, poor UI, duplicate code, slow APIs, and architectural issues.
- `systematic-debugging` — Find the actual root cause before changing code.
- `debugging-and-error-recovery` — Investigate existing errors and test failures.
- `performance-analysis` — Find performance bottlenecks (N+1 queries, memory, render costs).
- `observability-and-instrumentation` — Inspect request traces and application behaviour.

### Phase 4: Prepare a Fixing Plan
Categorize issues by criticality and identify affected files. Use `writing-plans` to document tasks with exact interfaces, file paths, and testable deliverables.

### Phase 5: Fix Existing Implementation
Make minimal changes. Preserve existing functionality, permissions, and business logic.
- `incremental-implementation` — Fix issues in small, controlled changes (deliverables per task).
- `refactor-legacy-code` — Improve existing legacy code without changing behavior.
- `refactoring-patterns` — Apply named refactoring transformations (extract, inline, move, etc.).
- `clean-code` — Write readable, maintainable code (naming, small functions, error handling).
- `performance-optimization` — Optimize slow code paths.
- `error-handling-patterns` — Fix improper error handling (exceptions, Result types, graceful degradation).
- `constraint-driven-development` — Preserve existing project constraints (never delete student records, attendance data untouched, plan status only changes with approval, dry-run → `--apply` pattern, CAS guard on `session_plan`).

### Phase 6: Verify Before Completion
Run browser tests, API tests, regression tests, and performance comparisons.
- `playwright` — End-to-end tests and flaky-test fixes.
- `browser-testing-with-devtools` — Inspect DOM, console errors, network requests with Chrome DevTools.
- `vitest` — Unit tests (target: 1237+ tests passing).
- `verification-before-completion` — Run verification commands and confirm output before claiming work is complete; evidence before assertions.

### Project-Specific Constraints (Always Enforced)
1. **Attendance data must never be disturbed.** Student records must never be deleted — use status markers (Left/Discontinued/Graduated) instead.
2. **Plan `status`/`verified_by`/`verified_at` must not change unless explicitly approved.** Dry-run → `--apply` pattern with CAS guard on `session_plan`.
3. **Excel student files are the source of truth for student data.** Sync must not remove or misplace any data.
4. **Roll No and Register No always as separate columns** in exports and UI; never merged.
5. **No GitHub push** (no GitHub PAT). Commit locally only; do not stage unrelated pre-existing modified files.
6. **Delete scratch DB scripts** (e.g., `scripts/*_cjs`) before committing.
7. **TypeScript must be clean** (`npx tsc --noEmit` exit 0) and **all vitest tests must pass** before declaring work complete.
