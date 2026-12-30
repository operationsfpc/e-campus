# UX Path Catalog: FP Timetable System (E-Campus)

Generated: 2026-12-16 · Evidence: code read (no live pass) · Depth: compact (24 stories, 9 topics)
Coverage: 9 / 9 feature areas in `discovery.md` (100%); HR and Profile are covered by STORY-020 / STORY-024.

## Summary
| Type | Count |
|---|---|
| Short (2-5 steps) | 5 |
| Medium (5-15 steps) | 14 |
| Long (15+ steps) | 5 |

## Coverage Matrix
| Feature Area | Stories | Gaps |
|---|---|---|
| Auth & role landing | STORY-001 | success/error states not walked |
| CM operations | STORY-002, 003, 004, 005, 006 | mobile walk not done |
| KAM portfolio | STORY-007, 008, 009, 010 | campus scoping not exercised |
| Mentor | STORY-011, 012, 013, 014, 015 | Ctrl-K jump palette untested |
| Student | STORY-016, 017, 018 | library alias not exercised |
| SME | STORY-019 | reallocation edge cases not listed |
| Admin | STORY-020, 021 | 27 tabs only sampled |
| Fee manager | STORY-022 | export pagination not walked |
| L&D / HR / Profile | STORY-023, 024 | — |

## Story Dependency Graph
```text
STORY-001 (Sign in & land by role)
├── STORY-002 (CM: review today's timetable) → STORY-003 (Mark/monitor attendance)
├── STORY-007 (KAM: read executive dashboard) → STORY-008 (KAM: drill into pillar)
├── STORY-011 (Mentor: home punch) → STORY-012 (Mentor: mark attendance)
├── STORY-016 (Student: dashboard) → STORY-017 (Student: check skill tasks)
├── STORY-019 (SME: review weekly plan)
├── STORY-020 (Admin: create campus / user)
└── STORY-022 (Fee manager: review dues)
STORY-012 → STORY-003 (attendance mark surfaces on CM monitoring)
STORY-013 → STORY-019 (weekly plan submitted → SME verifies)
```

## All Stories

### Auth & landing
#### STORY-001 — Sign in and land in the right workspace
- **Type**: short · **Persona**: Priya, campus manager · **Goal**: open her campus workspace
- **Preconditions**: valid account
- **Ideal path**: 2 — email/password → workspace home
- **Steps**: 1. Enter email + password → 2. submit → 3. login page calls `getRoleHomePath(role)` and redirects to `/cm/overview` (via `router.replace`) → workspace renders (shell visible while data loads).
- **Alternate paths**: direct `/cm` also renders the workspace without redirect (unlike `/kam`, `/mentor`, `/student`, `/fee-manager` which redirect first); `/audit` redirects by `localStorage.fp_current_role`.
- **Edge cases**: wrong password error; session expiry → `/api/auth/me` fails → login screen.

### CM operations
#### STORY-002 — Check today's timetable
- **Type**: medium · **Persona**: Priya (CM) · **Goal**: see the week's slot matrix
- **Ideal path**: 2 — open Timetable, read it
- **Steps**: 1. Sidebar → Schedules → **Timetable** → `/cm/timetable` → 2. read grid, switch shift tabs, filter mentor/class.
- **Alternate paths**: `/cm/schedule` normalizes to `timetable` (`src/app/cm/[tab]/page.tsx` normalizeCmTab); mobile bottom bar exposes Timetable directly.
- **Edge cases**: empty schedule shows empty grid; bulk import modal.

#### STORY-003 — Monitor and correct attendance
- **Type**: long · **Persona**: Priya (CM) · **Goal**: see which classes were marked and fix a wrong record
- **Ideal path**: 4 — open Attendance Monitoring, pick date range/dept, find class, correct a row
- **Steps**: 1. Sidebar → **Attendance Monitoring** → tab opens and immediately fires `refreshAttendance(activeCollegeId)` (25.8 MB unfiltered, see load audit) → 2. a second effect fires with the 7-day default range → 3. filter by department / semester / section → 4. open a date → 5. open correction modal → 6. save correction.
- **Alternate paths**: CM can also reach attendance through Students Data → student profile; Mentor marks from **Student Attendance**.
- **Edge cases**: truncated flag when the 80k/150k cap is hit (`cappedSections`); Sunday rows excluded client-side.

#### STORY-004 — Approve a mentor leave / swap request
- **Type**: medium · **Persona**: Priya (CM) · **Goal**: approve a leave and let coverage land
- **Ideal path**: 3 — open Requests & Approvals, open request, approve
- **Steps**: 1. Sidebar → **Requests & Approvals** → `/cm/handovers` → 2. pick pending request → 3. approve → client builds ApprovedHandover locally (see DATA_FLOW_AUDIT D3) → 4. confirm dialog.
- **Alternate paths**: `/cm/approvals`, `/cm/leaves`, `/cm/requests` all normalize to `handovers`; realtime bell notification deep-links to same tab.
- **Edge cases**: leave approval also upserts attendance for affected slots.

#### STORY-005 — Review student profile edit requests
- **Type**: short · **Persona**: Priya (CM) · **Goal**: accept or reject a student's requested profile change
- **Ideal path**: 2 — open queue, approve
- **Steps**: 1. Sidebar → Students → **Student Profile Edit Requests** → 2. diff view → approve/reject.
- **Alternate paths**: notification deep link.
- **Edge cases**: none unique.

#### STORY-006 — Add a batch / academic configuration
- **Type**: medium · **Persona**: Priya (CM) · **Goal**: create courses/departments and set day order
- **Ideal path**: 4 — open Academic Configuration, add course/department, set daily config
- **Steps**: 1. Sidebar → **Academic Configuration** → 2. tabbed sub-sections → 3. add course modal → 4. save; day-order configurator opens from `/cm/config?open=daily_config` deep link.
- **Alternate paths**: `/cm/daily_config`, `/cm/daily-configs` both normalize to `config?open=daily_config`; Admin has its own Courses/Subjects/Holidays tabs.
- **Edge cases**: runtime DDL/migrations; validation.

### KAM portfolio
#### STORY-007 — Read the executive dashboard
- **Type**: medium · **Persona**: Arjun (KAM) · **Goal**: multi-campus health at a glance
- **Ideal path**: 1 — land on Executive Dashboard
- **Steps**: 1. `/kam/overview` → 2. KPI cards, campus selector, SLA targets → 3. click a campus card to drill in.
- **Alternate paths**: `/kam` redirects to `/kam/overview` (client redirect + `RedirectingLoader`).
- **Edge cases**: fail-closed when KAM has no campuses (403 from `/api/data`, `kamInClause = (NULL)`).

#### STORY-008 — Drill into a pillar with sub-tabs
- **Type**: medium · **Persona**: Arjun (KAM) · **Goal**: open Academic Delivery & Marks → CIA & Exam Marks Studio
- **Ideal path**: 2 — pillar → sub-tab
- **Steps**: 1. Pillar **Academic Delivery & Marks** → lands on `academic_tracker` → 2. horizontal sub-tab pill row → **CIA & Exam Marks Studio** → `/kam/exams_and_marks`.
- **Alternate paths**: mobile: bottom bar **Academics** → `academic_tracker`; More grid lists 16 more destinations.
- **Edge cases**: pillar id and sub-tab id sometimes share the same name (`campus_log` exists both as a pillar and as a Faculty Staffing sub-tab — see redundancy).

#### STORY-009 — Approve faculty substitution & leave
- **Type**: medium · **Persona**: Arjun (KAM) · **Goal**: approve a swap
- **Ideal path**: 3 — Faculty Staffing → Swap & Leave Approvals → approve
- **Steps**: 1. Pillar **Faculty Staffing** → 2. sub-tab **Swap & Leave Approvals** → `/kam/handovers` → 3. approve.
- **Alternate paths**: `/kam/approvals`, `/kam/leave-approvals`, `/kam/requests` normalize to `handovers`.
- **Edge cases**: same screen as CM's "Requests & Approvals" with a different label.

#### STORY-010 — Read faculty attendance logs
- **Type**: short · **Persona**: Arjun (KAM) · **Goal**: see punch-in/out punctuality
- **Ideal path**: 2 — Faculty Staffing → Faculty Attendance Logs
- **Steps**: 1. Pillar **Faculty Staffing** → 2. **Faculty Attendance Logs** (`mentor_attendance`) → 3. filter mentor/date.
- **Alternate paths**: none.
- **Edge cases**: CM has no equivalent tab (`mentor_attendance` missing from `cmNav.ts`).

### Mentor
#### STORY-011 — Start the day: punch in from Home
- **Type**: medium · **Persona**: Meera (Mentor) · **Goal**: punch in and see today's agenda
- **Ideal path**: 2 — open home, punch in
- **Steps**: 1. `/mentor/home` → punch widget loads `/api/mentor-attendance` on mount → 2. tap Punch In → 3. widget shows today's classes from timetable slice.
- **Alternate paths**: `/mentor` client-redirects to `/mentor/home`; Ctrl/Cmd-K quick jump lists all 14 tabs.
- **Edge cases**: lunch/back-to-back sessions; widget-only punch does not refresh the attendance table tab (DATA_FLOW_AUDIT).

#### STORY-012 — Mark student attendance for a class
- **Type**: medium · **Persona**: Meera · **Goal**: mark a class present/absent
- **Ideal path**: 4 — Student Attendance → pick slot → mark → save
- **Steps**: 1. Sidebar → **Student Attendance** (mobile label "Attendance") → 2. pick today's slot from schedule → 3. toggle students → 4. save → server emits `domain: "attendance"` → 5. toast.
- **Alternate paths**: Home punch card → active class shortcut.
- **Edge cases**: optimistic state with synthesized IDs (DATA_FLOW_AUDIT D6); correction flow.

#### STORY-013 — Submit the weekly teaching plan
- **Type**: long · **Persona**: Meera · **Goal**: author weekly plan for SME verification
- **Ideal path**: 6 — Weekly Teaching Plan → add week rows → submit
- **Steps**: 1. Sidebar → **Weekly Teaching Plan** → 2. pick class/subject → 3. add topics per period → 4. save draft → 5. submit for SME → 6. status chip updates after `fetchPlans()`.
- **Alternate paths**: `/mentor/weekly-plan` normalizes to `weekly_plan`; opens WeeklyPlanStudio.
- **Edge cases**: 500 on save leaves stale row; realtime `fp_weekly_plan_updated` event.

#### STORY-014 — Log academic tracker entries
- **Type**: long · **Persona**: Meera · **Goal**: log date-wise topics/units/marks
- **Ideal path**: 5 — Academic Tracker → choose class → log periods → save
- **Steps**: 1. Sidebar → **Academic Tracker** → tab open triggers `ensureSlices(["academicTracker"])` ✓ → 2. choose class/subject → 3. add entries → 4. save → 5. switch to student log.
- **Alternate paths**: `/mentor/academic-tracker`; realtime `tracker` domain invalidates queries + triggers a light `/api/data`.
- **Edge cases**: missing slices if `/api/data` skip list omits them at login; the tracker tab pulls them on open.

#### STORY-015 — Check my skill development & demo feedback
- **Type**: medium · **Persona**: Meera · **Goal**: see own skill tasks and demo results
- **Ideal path**: 3 — My Skill Development → open task → submit / see score
- **Steps**: 1. Sidebar section **My Development & Requests** (collapsible) → **My Skill Development** → 2. task list with SME feedback → 3. open demo evaluations for reschedule.
- **Alternate paths**: `/mentor/my-skill-tracker`, `/mentor/demos`, `/mentor/lnd` normalize to `my_skill_tracker` / `demo_evaluations`.
- **Edge cases**: demo reschedule request flow.

### Student
#### STORY-016 — See today's schedule and tasks
- **Type**: short · **Persona**: Divya (Student) · **Goal**: land on dashboard and understand the day
- **Ideal path**: 1 — open `/student/dashboard`
- **Steps**: 1. land → dashboard cards (today's classes, pending tasks, fees due) → 2. tap any card jumps to tab.
- **Alternate paths**: `/student` redirects to `/student/dashboard`; `/student` also in sidebar as **Dashboard** (mobile label "Home").
- **Edge cases**: empty day state.

#### STORY-017 — Submit a weekly skill task
- **Type**: medium · **Persona**: Divya · **Goal**: submit a coding/lab task link for the week
- **Ideal path**: 4 — Skill Development → pick task → paste link → submit
- **Steps**: 1. Sidebar → **Skill Development** (mobile "Skills") → 2. pick week → 3. paste submission URL → 4. submit → 5. badge count drops.
- **Alternate paths**: `/student/tasks` and `/student/academic-tracker` normalize to `tracker`.
- **Edge cases**: `/student/library` is a valid URL that renders the materials tab under a different name.

#### STORY-018 — Pay / view fees and on-duty requests
- **Type**: medium · **Persona**: Divya · **Goal**: check dues and request on duty
- **Ideal path**: 4 — Fees → see due; On Duty → submit request
- **Steps**: 1. Sidebar → **Fees** → 2. statement cards → 3. **On Duty** → 4. submit leave/OD request → appears on CM side.
- **Alternate paths**: mobile More menu; notification deep links.
- **Edge cases**: fee recompute is client-local after payment.

### SME
#### STORY-019 — Review mentor weekly plans and skill submissions
- **Type**: long · **Persona**: Kavya (SME) · **Goal**: verify weekly plans, grade skill tasks, handle reallocation
- **Ideal path**: 5 — Weekly Plans → open plan → approve; Skill Approvals → grade
- **Steps**: 1. `/sme/overview` → 2. Sidebar → **Weekly Plans** → 3. open plan → approve/return → 4. **Skill Approvals** → 5. **Reallocation** if demo clash.
- **Alternate paths**: `/sme/calendar` → availability, `/sme/reallocation_hub` → reallocation, `/sme/demo_list` → overview; Profile is in `SME_TABS` but not in the sidebar list (reached via More on mobile).
- **Edge cases**: mobile has two nav surfaces (horizontal pill bar + bottom bar).

### Admin
#### STORY-020 — Provision a campus, KAM, CAM and users
- **Type**: long · **Persona**: Rahul (Admin) · **Goal**: create a campus and its staff accounts
- **Ideal path**: 6 — Campuses → new campus (wizard) → KAMs → CAMs → Mentors → Users
- **Steps**: 1. Admin sidebar **Organization → Campuses** → 2. Campus Wizard dialog (multi-step) → 3. **People → Key Account Managers** → create → 4. Campus Managers → 5. Faculty Mentors → 6. User Credentials.
- **Alternate paths**: `AdminDashboard.tsx:173` groups; mobile has a drawer trigger *and* a bottom bar; after each create `handleKamSubmit` calls `fetchAdminDetails()` (full refetch) → see DATA_FLOW_AUDIT D1.
- **Edge cases**: session restricted to admin; duplicate emails.

#### STORY-021 — Oversight & audit review
- **Type**: medium · **Persona**: Rahul · **Goal**: see approvals and audit trail
- **Ideal path**: 3 — Oversight & Approvals → filter → open; Audit Logs → filter
- **Steps**: 1. Sidebar **Operations → Oversight & Approvals** → 2. review list → 3. **System → Audit Logs**.
- **Alternate paths**: `/admin/approvals` → oversight; `/admin/audit`, `/admin/audit_logs` → logs; `/admin/tasks` → mentor_tasks; `/admin/exams` → examinations.
- **Edge cases**: audit log list only refreshes on full `refreshData`.

### Fee manager
#### STORY-022 — Review fee collection totals and drill into students
- **Type**: medium · **Persona**: Nisha (Fee Manager) · **Goal**: see dues and open a student ledger
- **Ideal path**: 4 — Executive Overview → Colleges Breakdown → Student Directory → open student
- **Steps**: 1. `/fee-manager/overview` → 2. **Colleges Breakdown** → 3. **Student Directory** (paged `/api/fees?mode=students&page=`) → 4. open ledger sheet.
- **Alternate paths**: `/fee-manager` redirects to `/fee-manager/overview`; mobile bottom bar has all 4 tabs, no More.
- **Edge cases**: export uses `collectFeeStudentRows` and refuses partial workbooks.

### L&D / HR / Profile
#### STORY-023 — Allocate demo sessions
- **Type**: medium · **Persona**: Lakshmi (L&D) · **Goal**: review demo matrix, adjust rules, clear queue
- **Ideal path**: 3 — Dashboard (matrix) → Settings (rules) → Demos (queue)
- **Steps**: 1. `/l-and-d` → matrix → 2. **Settings** → save allocation rules → 3. **Demos** → approve / reassign.
- **Alternate paths**: `/l-d`, `/ld`, `/allocator` render the same shell first-class (no redirect).
- **Edge cases**: queue rebalances on rule change.

#### STORY-024 — HR campus audit & profile edit
- **Type**: short · **Persona**: Nandhini (HR) / any role · **Goal**: record a campus audit or edit own profile
- **Ideal path**: 2 — `/hr` → pick campus → audit; `/profile` → edit → save
- **Steps**: 1. `/hr` renders HR Audit Portal with a campus `<select>` → 2. `CampusAuditManager`; or `/profile` → `RoleProfilePage`.
- **Alternate paths**: KAM **My Profile** (mobile More grid) navigates to `/profile`; CM/Mentor/Student/SME profile is an inline tab instead.
- **Edge cases**: profile edit policy `/api/profile-edit-policy`.

## Redundancy Candidates
### Duplicate paths (same goal, multiple routes)
- **CM workspace**: `/cm` and `/cam` and `/cm/[tab]` and `/cam/[tab]` — both render directly (same component), same result.
- **L&D workspace**: `/l-and-d`, `/l-d`, `/ld`, `/allocator` — four URLs, same shell, no tab in URL.
- **Audit portal**: `/audit` redirects to `/kam/audit` or `/cm/audit` based on `localStorage.fp_current_role`; also reachable as `audit` tab inside each workspace.
- **Handovers/approvals tab**: CM `/cm/handovers` = `/cm/approvals` = `/cm/leaves` = `/cm/requests`; KAM `/kam/handovers` = `/kam/approvals` = `/kam/leave-approvals` = `/kam/requests`; Admin `oversight` = `approvals`.
- **Attendance**: CM `monitoring` tab vs `/api/attendance?college_id=` bulk fetch vs student profile attendance history — three surfaces, same data.
- **Profile**: KAM `/profile` page vs CM/Mentor/Student/SME inline `profile` tab.
- **Students directory**: CM `students_list` ("Students Data") vs KAM `students` ("Students Registry Table") vs Admin `students` ("Student Directory") vs Fee manager `students` ("Student Directory") — same `/api/data` students slice.
- **Exam marks**: Admin `examinations` vs CM `exams_and_marks` vs KAM `exams_and_marks` vs Mentor `exams` vs Student `exams`.

### Duplicate information (same fact, multiple surfaces)
- **Pending approval counts**: sidebar badge, bell notifications, dashboard cards — all derived separately (`getPillarPendingCount`, `getNotificationCount`, `queryClient`).
- **Campus scope**: header campus selector (DashboardLayout) + CAM/KAM internal selected campus + admin campus wizard context.
- **Attendance totals**: CAM dashboard cards, Attendance Monitoring tab, Campus Insight report, student profile.
- **Skill tracker progress**: student "Skill Development", mentor "Student Skill Matrix", SME "Skill Approvals", CM "Skill Development Tracker", Admin "Skill Development" report — five surfaces, one ledger.

### Overlapping features/tools
- **Concerns vs Campus Log**: CM "Concerns" (`concerns`) and KAM "Campus Concerns & Logs" (`campus_log`, also a Faculty Staffing sub-tab and a top-level pillar) render the same concern/log surface, with different labels and duplicate ids.
- **Weekly teaching plan**: Mentor authors, SME verifies, CM/KAM view — 4 separate tab entries (`faculty_weekly_plan` CM/KAM, `weekly_plan` mentor, `weekly_plans` SME).
- **Announcements**: Admin has an **Announcements** tab (admin panel), while CM/KAM have no announcements tab (only the bell notifications / Announcements route).
- **Events**: "Events" tab exists for CM/KAM; Admin handles holidays + academic calendar separately (`holidays`, `academic_events`).
- **Campus audit**: `/hr` HR audit portal, `/cm/audit`, `/kam/audit`, Admin reports (`report_*`) — several NPS/audit entry points.

## Gaps & Recommendations
- HR (`/hr`) and `/profile` have no tab navigation and are not listed in any role's home path table except HR/program_ops — check discoverability.
- No live walkthrough yet: run `ux-walker` on STORY-001, 002, 003, 007, 011, 012, 019, 020 to capture screenshots and verify the aliases above resolve.
- The KAM pillar `campus_log` and the `Faculty Staffing` sub-tab `campus_log` share an id — decide one canonical path before fixing IA.
