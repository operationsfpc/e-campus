# Redundancy Map — FP Timetable System

Date: 2026-12-16 · Evidence: code read (`docs/ux-paths/catalog.md`, `docs/ux-flow/report.md`)

## Duplicate Paths

| # | Goal | Path A | Path B | Same result? | Recommendation |
|---|---|---|---|---|---|
| 1 | Open CM workspace | `/cm/overview` (`src/app/cm/page.tsx`) | `/cam/overview` (`src/app/cam/page.tsx`, `cam/[tab]/page.tsx`) | Yes — both render `CAMDashboard` inline | Make `/cam/*` a redirect (or vice versa); keep one canonical |
| 2 | Open L&D workspace | `/l-and-d` (canonical) | `/l-d`, `/ld`, `/allocator` (`LndPortalShell`) | Yes — same shell, no tabs in URL | Redirect the 3 legacy URLs to `/l-and-d` (or keep as aliases but add `?tab=`) |
| 3 | Open Campus E-Audit | `/audit` (redirects using `localStorage.fp_current_role`) | `/cm/audit` / `/kam/audit` tab | Yes, but redirect depends on localStorage not session | Route via session role; make `/audit` a server redirect |
| 4 | Open handovers / approvals | CM `/cm/handovers` | `/cm/approvals`, `/cm/leaves`, `/cm/requests`, `/cm/leave-approvals` | Yes (`normalizeCmTab`) | Keep one slug; let the rest 301 to `/cm/handovers` |
| 5 | Open handovers (KAM) | `/kam/handovers` | `/kam/approvals`, `/kam/leave-approvals`, `/kam/requests` | Yes | Same |
| 6 | Open oversight | Admin `oversight` | Admin `approvals` (alias in `adminTabAliases`) | Yes | Same |
| 7 | Exams | Admin `examinations` | CM/KAM `exams_and_marks`, Mentor `exams`, Student `exams`; aliases `/admin/exams`, `/cm/exams`, `/cm/marks`, `/mentor/marks`, `/student/marks` | Same slice, different components | One canonical slug per role, add shared alias map |
| 8 | Profile | `/profile` (`RoleProfilePage`) | inline `profile` tab on CM / Mentor / Student / SME | **No** — two different surfaces for the same account edit | Pick one: inline tab for all, or `/profile` page for all (KAM already redirects to `/profile`) |
| 9 | Faculty attendance logs | KAM `mentor_attendance` | CM `mentor_attendance` (renders, no nav) | Yes | Add to `cmNav.ts` or gate the render |
| 10 | Mentor skill dev tracker | CM `mentor_skill_tracker` | KAM `mentor_skill_tracker` (renders, no nav) | Yes | Add to `kamNav.ts` |
| 11 | Campus log / concerns | CM `concerns` | KAM `campus_log` + KAM faculty sub-tab `campus_log` | Yes | One slug (`concerns` or `campus_log`) across roles; remove the duplicate sub-tab |
| 12 | Student materials | `materials` | `library` (alias in `VALID_STUDENT_TABS`) | Yes (alias) | Fine as alias — document it |

## Duplicate Information

| Fact | Surface 1 | Surface 2 | Surface 3 | Recommendation |
|---|---|---|---|---|
| Pending approvals | Sidebar badge (`getNotificationCount` / `getPillarPendingCount`) | Bell (`DashboardLayout` notifications query) | Dashboard cards / hero counts | One derived source (React Query key), pass to nav badge |
| Campus scope | Header campus `<select>` (`DashboardLayout`) | CM/KAM internal `activeCollegeId` / `selectedCollegeId` | Admin campus wizard | Make header selector the single owner of campus scope |
| Attendance total / % | Dashboard cards | Attendance Monitoring tab | Campus Insight report / student profile | Keep one canonical per role, the rest reference |
| Skill tracker ledger | Student "Skill Development" | Mentor "Student Skill Matrix" | SME "Skill Approvals" + CM "Skill Development Tracker" + Admin "Skill Development" report | Same data, 5 names — decide one name for the ledger, role prefixes for the action |
| Fee dues | Student "Fees" cards | Fee manager Student Directory | Admin Fee Collections | Reuse label "Fees / Dues" |
| Exam schedule & marks | Admin `examinations` | CM/KAM `exams_and_marks` | Mentor `exams`, Student `exams` | — |
| Audit / NPS | `/hr` HR portal | CM/KAM `audit` tab | Admin 5 `report_*` tabs | — |

## Overlapping Features

| Pair | Overlap | Recommendation |
|---|---|---|
| Concerns (`concerns`) vs Campus Log (`campus_log`) | Same concern/log surface, different ids and names across CM/KAM | Merge under one id `concerns`, one label "Concerns & Logs" |
| Weekly plan (4 tabs) | Mentor `weekly_plan`, SME `weekly_plans`, CM/KAM `faculty_weekly_plan` — one entity, 3 ids | Keep per-role tabs but one shared name "Weekly Teaching Plan" and one id `weekly_plan` |
| Course/subject/batch admin | Admin Courses/Subjects vs CM Config (departments, subjects, day orders) vs Batch Creation | Differentiate: Admin = institution catalog, CM = campus config; label accordingly |
| Audit surfaces | `/hr` audit portal + CM/KAM `audit` + Admin `report_*` | One "Audit & NPS" hub; HR is the HR-side entry |
| Events / holidays / academic calendar | CM/KAM `events`, Admin `holidays`, Admin `academic_events` slice | One calendar entity surfaced in Events for all roles |
| Student directory | CM `students_list`, KAM `students`, Admin `students`, Fee manager `students`, `mentor/students` API | Same list, 4 role labels — ok if the name "Student Directory" is unified |

## Hierarchy & IA

- **CM groups**: 10 groups for 22 leaves; 6 of 10 groups hold a single item (Dashboard, Fee Collection, Campus Insight, Campus E-Audit, Events, My Profile) → group headers add a click each without grouping value. Collapse single-item groups into a flatter "My workspace" + "Campus" split.
- **KAM pillars**: 7 pillars, but only 3 have sub-tabs; `campus_log` is both a pillar and a sub-tab of Faculty Staffing. Decide: pillars are pages, sub-tabs are sections — no id twice.
- **Admin**: 29 tabs, 6 groups, no search/jump palette (only Mentor has Ctrl+K). Add jump palette or a search box.
- **KAM profile** lives only in the mobile "More" grid (navigates to `/profile`), not in the desktop pillar sidebar → on desktop, KAM cannot reach `My Profile` at all.
- **SME profile** has no nav entry on desktop or mobile (orphan tab renders at `SMEDashboard.tsx:2712`).
- **Mobile nav counts**: 3 (L&D, SME primary), 4 (KAM, Fee manager, CM, Admin, Mentor primary), 5+More (Student 6 buttons). Two surfaces ship two mobile navs (Admin bottom bar + drawer; SME pill row + bottom bar).
- **One concept, one name** failures (full table in `report.md` §2): Timetable (5 names), Exams (5), Skill Development (5), Approvals (5), Weekly plan (4).

## Gaps & Next Checks
- Live walk (ux-walker) needed for: SME profile, KAM desktop profile, `/audit` redirect, `/cam` and L&D aliases.
- Token/colour consistency is tracked separately in `docs/UI_CONSISTENCY_AUDIT_2026-11-30.md` (Phase 2/3 still open).

---

# CHANGELOG — what was resolved (2026-12-16)

| Row | Status | Change |
|---|---|---|
| Duplicate paths 1 (CM /cam) | ✱ Resolved | src/app/cam/page.tsx + cam/[tab]/page.tsx now server-redirect to /cm and /cm/[tab]. |
| Duplicate paths 2 (L&D 4 URLs) | ✱ Resolved | /ld, /l-d, /allocator redirect to /l-and-d; tabs are addressable via ?tab=. |
| Duplicate paths 3 (/audit localStorage) | ✱ Resolved | /audit reads the verified session cookie via getSessionFromRequest. |
| Duplicate paths 4/5/6 (approval slug aliases) | ✱ Resolved | useRoleTab + per-page normalizers keep aliases working on canonical URLs. |
| Duplicate paths 9 (CM mentor_attendance) | ✱ Resolved | Added to cmNav.ts. |
| Duplicate paths 10 (KAM mentor_skill_tracker) | ✱ Resolved | Added to kamNav.ts. |
| Duplicate paths 11 (concerns vs campus_log) | ~ Clarified | They render different components (FacultyConcernsTab vs CampusLogTab). Removed the duplicate KAM Faculty sub-tab entry; ids stay role-specific. |
| Duplicate paths 12 (library alias) | ✱ Resolved | Normalizer maps library → materials. |
| Mobile nav count (bottom bar / pills / drawer) | ✱ Partly resolved | Admin's extra drawer trigger removed; SME still has a pill bar + bottom bar (pills left in place). |
| Orphan tabs (SME profile) | ✱ Resolved | Added to SME sidebar + More grid. |
| KAM desktop profile | ✱ Resolved | Added My Profile button to KAM desktop sidebar footer. |
| One concept one name | ✱ Resolved | Canonical labels applied — see eport.md changelog table. |
| Collapse persistence (KAM, L&D) | ✱ Resolved | Both persist p_sidebar_collapsed. |
| Quick jump only on Mentor | ✱ Resolved | Shared QuickJump component on all 8 workspaces. |
