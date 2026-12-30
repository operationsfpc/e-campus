# Kamaraj College — Excel vs DB Comparison & Fill Plan

**Source:** `EVEN SEMESTER(2026-2027)-MASTER TRACKER.xlsx` (3 sheets)
**Target DB:** Production Supabase (`Clg_KAMRAJ` = Kamaraj College)
**Date:** Thu Dec 17 2026

---

## 1. Excel Sheet → DB Mapping

| Excel Sheet | Purpose | DB Tables |
|-------------|---------|-----------|
| **Master tracker** | College/dept onboarding status per dept (syllabus, signoff, E-Campus) | `students`, `mentors`, `slots` |
| **CAMPUS TRACKER EVEN SEM** | Per-dept tracker sheet links, pending subjects | `weekly_tasks`, `student_tracker`, `student_academic_tracker` |
| **Hackerrank Contest link** | Contest links per dept (FOP, Leetcode, OOPS, DSA, Algorithms) | `student_assessment_scores`, `student_achievements` |

---

## 2. Kamaraj Data in Excel (11 departments)

**Sheet 1 — Master tracker** (all 11 rows):
- Even semester start: 2026-12-02
- Syllabus: "Completed and Shared" for all
- Departments: I BCA-A, I BCA-B, II BCA-A, I MCA, I MBA, II BCA-B, III BCA, I BBA DM, II BBA DM, I B.Com.(Hons), II B.Com.(Hons)

**Sheet 2 — Campus tracker** (tracker sheet links + pending subjects):
| Dept | Tracker Sheet Link | Pending |
|------|-------------------|---------|
| I BCA-A | Google Sheet | Aptitude, Communication & Skill subjects |
| I BCA-B | Google Sheet | Aptitude, Communication & Skill subjects |
| II BCA-A | Google Sheet | Communication & Skill subjects |
| I MCA | Google Sheet | Aptitude, Communication & Skill subjects |
| I MBA | Google Sheet | Aptitude, Communication & Skill subjects |
| II BCA-B | Google Sheet | Skill subjects |
| III BCA | Google Sheet | Aptitude & Communication |
| I BBA DM | Google Sheet | — |
| II BBA DM | Google Sheet | Aptitude & Skill subjects |
| I B.Com.(Hons) | Google Sheet | Aptitude & Skill subjects |
| II B.Com.(Hons) | Google Sheet | Aptitude, Communication & Skill subjects |

**Sheet 3 — Hackerrank:** Contest links per dept for FOP/Leetcode/OOPS/DSA/Algorithms

---

## 3. Kamaraj Data in Production DB (`Clg_KAMRAJ`)

| Table | Count |
|-------|-------|
| students | 502 |
| mentors | 34 |
| slots | 335 |
| student_attendance | 202,828 |
| student_tracker | 845 |
| weekly_tasks | 209 |

**Key finding:** Production already has attendance (202K records), tracker entries (845), and weekly tasks (209). The DB is NOT empty — it has live Kamaraj data.

---

## 4. Gap Analysis: What's Missing vs Excel

| Area | Excel says | Prod DB has | Gap / Action |
|------|-----------|-------------|--------------|
| Students/departments | 11 depts | 502 students | ✅ Populated |
| Mentors | — | 34 mentors | ✅ Populated |
| Slots (timetable) | — | 335 slots | ✅ Populated |
| **Attendance** | (tracker pending) | 202,828 records | ✅ Already filled — verify date range covers Dec 2026+ |
| **Skill dev (tracker)** | "Skill subjects pending" | 845 tracker entries | ⚠️ Partially — pending subjects need weekly_tasks + student_tracker rows |
| **Mentor dev** | Mentor certification rolled out | (check mentor tables) | ⚠️ Need to verify mentor_concerns_log, mentor_skill_clearances, mentor_weekly_plans |
| **Hackerrank/Leetcode** | Contest links per dept | (check assessment tables) | ⚠️ Need to verify student_assessment_scores |

---

## 5. Recommended Fill Plan (in order)

### Phase 1 — Verify attendance covers the current even semester
- Check `student_attendance` date range for Kamaraj (should start ~2026-12-02 per Excel)
- If missing recent dates, generate attendance rows for the 502 students × 335 slots × active dates

### Phase 2 — Skill development (student_tracker + weekly_tasks)
- For each of the 11 Excel departments with "Skill subjects pending":
  - Create `weekly_tasks` rows (class_group, subject, week_number, mentor_id, task_name)
  - Create `student_tracker` rows (student_id, class_group, subject, week_number, submission_url, marks)
- Map Excel "Aptitude, Communication & Skill subjects" → subject names

### Phase 3 — Mentor development
- Verify `mentor_concerns_log`, `mentor_skill_clearances`, `mentor_weekly_plans` have Kamaraj mentor rows
- If mentor certification sheet (Excel col 13) is "Rolled out", ensure `mentor_skill_clearances` populated for 34 mentors

### Phase 4 — Hackerrank / coding assessment
- Map Excel contest links → `student_assessment_scores` or `student_achievements` per dept
- Link mentor Hackerrank IDs from Excel to mentors table

---

## 6. Next Step Needed from You

The prod DB query for detailed schema (student columns, slot columns) timed out on the pooler. Before I write the fill scripts, I need to confirm:

1. **Do you want me to fill data into PRODUCTION (`Clg_KAMRAJ`) or a local/staging copy?** (Filling 202K+ attendance rows into prod is high-risk.)
2. **Which area is priority:** attendance, skill dev (tracker), mentor dev, or all?
3. **Do you have the exact student/mentor/roll-number mapping** from the Excel tracker sheets (the Google Sheet links in Sheet 2) — those contain the actual student lists per department?

Let me know and I'll write the fill scripts with dry-run + verification.
