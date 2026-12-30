# HackerRank & LeetCode Progress — Schema, Current Access, and Plan

## 1. Database Schema (from cred.txt + live inspection)

There are **TWO separate Supabase databases**:

### A. E-Campus Database (`wxpufmwwakkeftooeqmq`, Singapore)
Connection: `postgresql://postgres.wxpufmwwakkeftooeqmq:33Ot3mhG04N4MgSZ!@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres`

| Table | Key Columns | Purpose |
|-------|-------------|---------|
| `students` | `id`, `name`, `email`, `register_number`, `roll_number`, `college_id`, `department`, `classgroup`, `hackerrank_link`, `leetcode_link` | Student profiles with HR/LC profile URL links |
| `mentors` | `id`, `name`, `email`, `department`, `college_id`, `subjects`, `classes` | Mentor profiles |
| `student_assessment_scores` | `id`, `student_id`, `assessment_name`, `total_questions`, `questions_solved`, `questions_right`, `marks_pct` | Local exam/assessment scores |
| `student_assessment_summaries` | `id`, `student_id`, `total_questions`, `questions_solved`, `overall_accuracy_pct` | Per-student assessment summaries |
| `student_achievements` | `id`, `college_id`, `title`, `topic`, `achievement_level`, `student_ids`, `student_names` | Achievement records |

### B. HackerRank & LeetCode Database (`obtuzeqstivzrcmtkzvp`, Singapore)
Connection: `postgresql://postgres.obtuzeqstivzrcmtkzvp:9n3qeEFHrZHt%258F@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres`

**LeetCode tables:**
| Table | Key Columns | Purpose |
|-------|-------------|---------|
| `lc_students` | `id`, `college_id`, `name`, `username`, `profile_url`, `ranking`, `contest_rating`, `solved_easy`, `solved_medium`, `solved_hard`, `solved_total`, `found`, `sync_status`, `last_synced_at`, `register_number`, `email`, `department`, `section`, `year`, `campus` | LeetCode student stats |
| `lc_practice_completions` | `student_id`, `problem_id`, `completed_at`, `solved_timestamp` | Per-problem completion records |
| `lc_practice_problems` | `id`, `college_id`, `title`, `slug`, `url`, `difficulty`, `topic`, `domain`, `video_url`, `due_date` | Assigned practice problems |
| `lc_stat_snapshots` | `id`, `student_id`, `taken_at`, `solved_easy/medium/hard/total` | Historical stat snapshots |
| `lc_monthly_activity` | `student_id`, `ym`, `submissions`, `college_id` | Monthly submission counts |

**HackerRank tables:**
| Table | Key Columns | Purpose |
|-------|-------------|---------|
| `hc_students` | `id`, `college`, `name`, `hr_username`, `register_no`, `email`, `department`, `section`, `year`, `campus` | HackerRank student profiles |
| `hc_student_progress` | `slug`, `username_key`, `question`, `points`, `max_score`, `solved`, `attempted`, `first_solved_at`, `last_synced_at` | Per-question progress |
| `hc_scrapes` | `id`, `slug`, `contest_name`, `total_users`, `total_questions`, `payload` (jsonb), `created_at` | Contest scrape snapshots |
| `hc_contests` | `id`, `college`, `name`, `contest_url`, `slug`, `share_token`, `semester`, `is_archived`, `primary_label`, `course`, `study_year`, `subject` | College contests |
| `hc_contest_students` | `contest_id`, `username_key` | Contest participants |

### C. API: `/api/coding-stats`
Route: `src/app/api/coding-stats/route.ts`
Env: `HACKERRANK_LEETCODE_DB_URL` (configured in `.env.local`)

| Mode | Params | Returns |
|------|--------|---------|
| **Single student** | `studentId` / `registerNumber` / `email` / `name` + optional `collegeId`, `collegeName`, `leetcodeUrl`, `hackerrankUrl` | `{ leetcode: {found, username, profileUrl, ranking, solvedTotal, solvedEasy, solvedMedium, solvedHard, lastSyncedAt}, hackerrank: {found, contestName, rank, solved, attempted, computedScore, totalQuestions, username, profileUrl, lastScrapedAt} }` |
| **Batch (college-wide)** | `collegeName` + `batch=true` | `{ leetcodeByReg, leetcodeByEmail, hackerrankByReg, hackerrankByEmail, hackerrankByUsername, summary: {totalLeetcodeStudents, totalHackerrankStudents, totalScrapes} }` |

Cache: 5-minute TTL in-memory cache.

---

## 2. Where Each Role Can See HackerRank / LeetCode Progress

### Students
| Location | File | What's Shown |
|----------|------|-------------|
| **Student Dashboard → Dashboard tab** | `src/components/StudentDashboard.tsx` (lines 514-6158) | **LeetCode card**: username, ranking (#), solved total/easy/medium/hard, profile link, last synced. **HackerRank card**: contest name, rank #, contest score, questions solved/total, attempted, profile link, contest link. |
| **Role Profile Page** | `src/components/RoleProfilePage.tsx` (line 34) | Simple profile links: HackerRank and LeetCode URLs from `students.hackerrank_link` / `students.leetcode_link`. |

**Tabs available:** dashboard, schedule, interviews, tracker, exams, materials, library, fees, on_duty, profile, more_menu
**No dedicated coding tab** — coding stats are embedded in the dashboard tab.

### Mentors
| Location | File | What's Shown |
|----------|------|-------------|
| **Student360 (KAM dashboard)** | `src/components/kam/students/Student360.tsx` (lines 57-181) | Individual student coding stats: LeetCode (solved easy/medium/hard/total, ranking, username, profile URL), HackerRank (contest name, rank, score, questions solved, attempted, username, profile). |
| **SkillTrackerStudio (Mentor)** | `src/components/mentor/tracker/SkillTrackerStudio.tsx` (line 37) | Coding stats query for mentor's college via `/api/coding-stats?collegeId=...&batch=true`. |

### Campus Manager (CM)
| Location | File | What's Shown |
|----------|------|-------------|
| **CAM Dashboard** | `src/components/CAMDashboard.tsx` (line 81) | College-wide batch mode coding stats via `/api/coding-stats?collegeName=...&batch=true`. |
| **CAM Placement Panel** | `src/components/CAMPlacementPanel.tsx` (line 81) | College-wide coding stats batch query. |

---

## 3. Gap Analysis

| Area | Status | Gap |
|------|--------|-----|
| **Backend API** | ✅ Complete | `/api/coding-stats` handles both single-student and batch modes, queries both DBs, 5-min cache |
| **Student view** | ⚠️ Partially complete | Coding stats shown in dashboard tab only; no dedicated coding tab |
| **Mentor view** | ✅ Complete | Student360 shows per-student stats; SkillTrackerStudio queries college stats |
| **CM view** | ✅ Complete | Batch mode college-wide stats in CAM Dashboard and Placement Panel |
| **Profile links** | ✅ Complete | `students.hackerrank_link` / `students.leetcode_link` stored and displayed in RoleProfilePage |
| **Dedicated coding page** | ❌ Missing | No standalone "Coding Progress" or "Competitive Programming" page for any role |
| **Real-time sync status** | ⚠️ Partial | `lc_students.sync_status` and `last_synced_at` tracked but no manual refresh UI |
| **Practice problem tracking** | ❌ Missing | `lc_practice_completions` and `lc_practice_problems` tables exist but are not displayed in any dashboard |

---

## 4. Recommended Plan

### Phase 1: Dedicated Coding Progress Page (High Priority)
Create a standalone `/student/coding`, `/mentor/coding`, and `/cam/coding` tab page that gives a full-screen view of:
- **Student view**: Full LeetCode breakdown (all problems, difficulty distribution, monthly activity trend), HackerRank contest history, profile links, sync status
- **Mentor view**: All students in mentor's classes with LeetCode/HackerRank stats, sortable table, filter by department/section
- **CM view**: College-wide leaderboard, department-wise comparison, monthly activity heatmap, top performers

Files to create:
- `src/app/student/coding/page.tsx`
- `src/app/mentor/coding/page.tsx`
- `src/app/cam/coding/page.tsx`
- Update `VALID_STUDENT_TABS`, `VALID_MENTOR_TABS`, `VALID_CAM_TABS` to include `"coding"`

### Phase 2: Practice Problem Tracking (Medium Priority)
Display `lc_practice_problems` assigned to the student with completion status from `lc_practice_completions`. Show due dates, difficulty, topics, and video links.

Files to modify:
- `src/components/StudentDashboard.tsx` — add practice problems section
- New component: `src/components/student/coding/PracticeProblems.tsx`

### Phase 3: Manual Sync / Refresh (Medium Priority)
Add a "Refresh / Sync Now" button in the coding stats cards that triggers a fresh fetch from `/api/coding-stats` bypassing the 5-minute cache.

Files to modify:
- `src/components/StudentDashboard.tsx` — add sync button to coding cards
- `src/components/kam/students/Student360.tsx` — add sync button

### Phase 4: College-wide Leaderboard (Low Priority)
CM-only page showing top students by LeetCode solved total and HackerRank score, with department-wise breakdown.

Files to create:
- `src/app/cam/coding-leaderboard/page.tsx`

---

## 5. Immediate Next Steps

1. **Verify the API is reachable** — Test `/api/coding-stats?studentId=...` with a real student ID from the e-campus DB
2. **Check if `lc_students` / `hc_students` have data for Kamaraj College** — The dry-run earlier showed assessment data exists; verify HL DB has matching student records
3. **Add "coding" tab** to student/mentor/CAM tab pages
4. **Build dedicated coding progress page** using the existing `/api/coding-stats` API

Would you like me to proceed with any of these phases?