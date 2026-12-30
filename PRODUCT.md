# PRODUCT.md — FACE Prep E-Campus

## Product
FACE Prep E-Campus is a campus operations and timetable system for colleges (Kamaraj College primary). It manages weekly teaching plans, student attendance, coding progress (LeetCode & HackerRank), student status tracking, mentor assignments, exam marks, and handovers — all tied to verified session plans that gate attendance unlocking.

## Roles
- **CM (Campus Manager)** — Campus-level oversight: students list, coding progress overview, exports, approvals, events.
- **Mentor** — Faculty: timetable, attendance, weekly plans, skill tracker, exams, demo evaluations, profile.
- **Student** — Portal: attendance, marks, coding profile, coding progress.
- **SME (Subject Matter Expert)** — Verifies weekly teaching plans.
- **KAM (Key Account Manager)** — Multi-campus portfolio oversight.
- **Admin** — Super admin: all colleges, user management, system config.
- **HR** — HR audit portal.

## Key Flows
1. **Weekly plan lifecycle** → Mentor submits plan → SME verifies → Plan `status`/`verified_by`/`verified_at` locked → Attendance gate checks `hasMatchingVerifiedPlan` (exact date + topic + periodSlot + dayOrder).
2. **Student status** → CM marks `Left`/`Discontinued`/re-activates via `PATCH /api/students?id=` — status marker only, attendance history preserved, audit log written.
3. **Coding data** — External HackerRank/LeetCode DB (`HACKERRANK_LEETCODE_DB_URL`) queried read-only; solved counts/topics/questions displayed inline in student tables and profile cards; no popup dialogs for read-only data.
4. **Excel sync** — 12 source Excel files (459 students) are the source of truth; `sync_db_from_excel_v2.cjs` updates fields where Excel has non-empty data; corrupted classgroups repaired from dept+semester+section.

## Global Constraints
- Attendance data must never be disturbed.
- Student records must never be deleted — use status markers only.
- Plan `status`/`verified_by`/`verified_at` must not change unless explicitly approved (dry-run → `--apply` pattern, CAS guard on `session_plan`).
- No feature/flow behavior changes unless requested.
- Excel student files are the source of truth for student data.
- Weekly plan view: single accordion, department-wise grouping (no per-week views).
- Student export AND UI use the 21-column template: Roll No, Register No (separate columns), Student Name, Email ID, Dept & Class, Hire Score, EFSET Score, Father Name, Mother Name, Parent Phone (WhatsApp), Aadhar Number, PAN Number, 10th/11th/12th Mark (%), Group, Medium, Blood Group, DOB, Student Phone, Social & Code Links.
- Roll No and Register No always as separate columns.
- Git push blocked: no GitHub write credential; don't stage unrelated pre-existing modified files.
- Scratch DB scripts must be deleted before commits.
