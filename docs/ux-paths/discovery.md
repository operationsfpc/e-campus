# App Discovery: FP Timetable System (E-Campus)

Run date: 2026-12-16 · Source: code read (no live pass) · Skill: `ux-paths` step 1

## Application Type
Web app (Next.js 16 App Router, client-heavy dashboards, one role workspace per URL prefix).

## Tech Stack
- Next.js 16 / React 19, Tailwind v4, lucide-react icons, TanStack Query (notifications), custom `AppContext` for the workspace bundle.
- Postgres via `src/lib/db.ts`; `src/app/api/**` routes; SSE realtime (`/api/realtime`).
- Role workspaces: `src/components/*Dashboard.tsx`, each mounted inside shared `DashboardLayout` (header, bell, campus selector, feedback FAB).

## User Roles
| Role | Home path | Workspace component | Nav source |
|---|---|---|---|
| Admin / superadmin | `/admin/overview` | `AdminDashboard.tsx` + `admin/AdminSidebar.tsx` | `ADMIN_NAV_GROUPS` (AdminDashboard.tsx:173) |
| CM (campus manager, routes `/cm` + `/cam`) | `/cm/overview` | `CAMDashboard.tsx` | `cmNav.ts` → `cmNavGroups()` |
| KAM | `/kam/overview` | `KAMDashboard.tsx` | `kamNav.ts` → `KAM_PILLARS` |
| Mentor | `/mentor/home` | `MentorDashboard.tsx` | `mentorNav.ts` → `MENTOR_NAV_SECTIONS` |
| Student | `/student/dashboard` | `StudentDashboard.tsx` | inline list (StudentDashboard.tsx:1553) |
| SME | `/sme/overview` | `SMEDashboard.tsx` | inline `sidebarNavItems` (SMEDashboard.tsx:817) |
| Fee Manager | `/fee-manager/overview` | `FeeManagerDashboard.tsx` | inline tabs (FeeManagerDashboard.tsx:1106) |
| L&D | `/l-and-d` (also `/l-d`, `/ld`, `/allocator`) | `LndAllocationDashboard.tsx` via `LndPortalShell` | inline (LndAllocationDashboard.tsx:1008) |
| HR | `/hr` | `hr/page.tsx` → `CampusAuditManager` | no nav (single page) |
| Program Ops | `/profile` | `RoleProfilePage.tsx` | no nav |

## Navigation Structure
- Login at `/` → `getRoleHomePath(role)` (`src/lib/utils.ts` `ROLE_HOME_PATHS`).
- Per-role tab route: `/{role}/[tab]/page.tsx` + `/{role}/page.tsx` index.
- Shared header/topbar: `DashboardLayout.tsx` (notification bell via React Query, campus scope, feedback FAB).
- Each dashboard ships **its own sidebar + mobile nav** (no shared shell except the leaf renderer `components/dashboard/SidebarNavItem.tsx`, used by 5 of 8).
- Alternate spellings kept as first-class routes: `/cm` = `/cam`, `/l-and-d` = `/l-d` = `/ld` = `/allocator`, `/audit` redirects by stored role.

## Feature Map
### Campus operations (CM)
Timetable & slot booking · Attendance monitoring · Academic configuration (departments/subjects/day orders) · Batch creation · Mentor subject allocation · Concerns · Requests & approvals · Weekly teaching plan · Mentor skill dev tracker · Demo schedule · Students data · Student profile edit requests · Skill development tracker · Fee collection · Campus insight report · Campus E-Audit · Events · My profile.

### KAM portfolio (same data, renamed navigation)
Executive dashboard · Syllabus delivery pace · CIA & exam marks · Academic configuration · Batch & section structure · Mentor subject allocation · Campus concerns & logs · Weekly lesson plans · Swap & leave approvals · Faculty attendance logs · L&D demo evaluations · Campus log & concerns (pillar) · Master timetable matrix · Attendance monitoring · Placement mock interviews · Students registry table · Skill development tracker · Profile verification queue · Fee realization · Campus e-audit & NPS · Comparative analytics · Campus events & milestones · My profile (routes to `/profile`).

### Admin central
Overview · Campuses · Courses · Subjects · Hierarchy · Student directory · KAMs · CAMs · Faculty mentors · SMEs · User credentials · Schedules · Oversight & approvals · Attendance monitoring · Mentor skill tasks · Examinations · Mock interviews · Fee collections · Holidays · Announcements · 5 reports (campus insight, skill development, mentor NPS, student NPS, client NPS) · Settings · Login sessions · Feedback · Audit logs.

### Mentor
Home (punch + agenda) · My schedule · Student attendance · Weekly teaching plan · Academic tracker · Study materials · Student skill matrix · Exam marks · Student log · Interviews · My skill development · Demo evaluations · Leaves & handovers · Profile. Lazy per-tab slices (`MENTOR_TAB_SLICES` → `ensureSlices`) and Ctrl/Cmd-K jump palette.

### Student
Dashboard · Schedule · My interviews · Skill development · Exams & marks · Subject materials (`/student/library` alias) · Fees · On duty · My profile.

### SME
Overview · Weekly plans · Skill approvals · Evaluation criteria · Availability · Leaves · Reallocation · History · Profile.

### Fee manager
Executive overview · Colleges breakdown · Student directory · Fee transactions (paged `/api/fees?mode=students`).

### L&D
Dashboard (matrix) · Settings (rules) · Demos (queue).

### HR
Single HR Audit Portal page with a campus `<select>` and `CampusAuditManager`.

## Data Entities
- colleges, courses, departments, subjects, academic_years, holidays, semester_date_configs
- mentors, kam_users, users, user_sessions, login_history, cam_capacity_responses
- students, student_attendance, mentor_attendance, student_academic_tracker, academic_tracker, weekly_academic_tasks, student_tracker, weekly_tasks, student_fees, student_exam_marks, student_interfviews/evaluations
- leave_requests, handover_requests, approved_handovers, leave_balances, faculty_leave_requests, sme_leaves
- demo_sessions, demo_swap_requests, demo_rules, demo_reallocation_requests, demo_eval_criteria
- notifications, announcements, approvals, audit_logs, event_outbox, feedback, tickets/campus_audits

## Integrations
- Postgres (primary), Supabase (audit sources), Google Sheets/gviz (NPS), Brevo/SMTP (mail), Web Push (VAPID), Google Calendar (Meet links).

## Loading / Error / Empty States
- Shared `TabPageLoader` (CM, CAM, Admin, KAM, Mentor, Student), `RedirectingLoader` (index redirects), inline custom spinner in `sme/page.tsx` and `LndPortalShell.tsx`.
- Global data error banner + `cappedSections` notices in `DashboardLayout` from `/api/data` `partial` / `truncatedSections`.

## Recommended Story Topics
1. Sign in & role landing - covers entry points and redirect differences.
2. CM daily operations - timetable → attendance monitoring → concerns.
3. CM student data & trackers - students data, skill tracker, profile edit requests.
4. KAM portfolio review - pillar navigation, sub-tabs, campus scope.
5. Mentor daily classroom - home punch → schedule → attendance marking.
6. Mentor academic & development - weekly plan, academic tracker, skill matrix, demos.
7. Student self-service - schedule, tracker, exams, materials, fees, on duty.
8. SME evaluation workflow - weekly plan review, skill approvals, demo reallocation.
9. Admin governance - user/campus CRUD, oversight, audit logs.
10. Fee manager collection - overview → colleges → students → transactions.
11. L&D allocation - matrix → rules → demo queue.
12. Cross-role approvals & handovers - mentor request → CM/KAM approval → student OD.
