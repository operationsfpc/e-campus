# Mentor Workspace — Colour & UI Language Audit + Plan

Audited with the Impeccable skill (Mode: **Operate**) against `DESIGN.md` (slate + amber/gold + obsidian palette; border OR shadow, never both; no gradient text/blur decoration; sentence-case product copy; 12px text floor).

Scope: `src/components/MentorDashboard.tsx` and all components in `src/components/mentor/` — `TimetableView`, `AttendanceStudio`, `AcademicTrackerStudio`, `SkillTrackerStudio`, `StudentLogStudio`, `StudentDirectoryModal`, `StudyMaterialsStudio`, `DemoEvaluationStudio`, `HandoverLedger`.

## Audit findings

### Colour
1. **No off-brand hues** — good: every mentor file uses slate/amber/emerald/rose only (0 indigo/purple/pink/blue matches).
2. **Dead `dark:` classes** — ~44 lines in `MentorDashboard.tsx` and ~28 across mentor studios while the app forces light mode. Remove or make consistent.
3. **Inconsistent primary action colours** — primary buttons alternate between obsidian (`btn-gradient`, `bg-slate-900`) and amber gradients (e.g. `DemoEvaluationStudio.tsx:166` uses `bg-gradient-to-r from-amber-500 to-amber-600`). DESIGN.md primary is obsidian + gold accent; make primary obsidian and reserve amber for accent/status.
4. **Gradient hero bands** — `StudentLogStudio.tsx:277,469` uses `bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950 ... shadow-xl rounded-3xl`; DESIGN.md rejects decorative gradients and combines border + shadow in places.
5. **Ad-hoc shadow** — `SkillTrackerStudio.tsx:1008` uses `shadow-[0_1px_0_0_rgba(226,232,240,1)]` instead of a token border.
6. **Label weight overload** — section headers repeatedly `font-black` / `font-extrabold` uppercase; DESIGN.md labels are medium/semibold.
7. **11px micro-typography** — 11px text appears in every mentor file: MentorDashboard 126, TimetableView 72, AcademicTracker 69, Attendance 67, StudentDirectoryModal 61, SkillTracker 37, Demo 30, StudentLog 20, Materials 19, Handover 9. Below the 12px floor for body/captions.

### UI language / naming
1. **Multiple names for the same surface** — "Student 360° Profile", "Student 360° Directory & Profile Hub", "Student Log Studio", "360° Profile Hub", "Log Observation (Open Studio)". Pick one glossary: *Students*, *Student profile*, *Student log*.
2. **Jargon headings** — "More Tools & Portals" (Portals), "Open Evaluations Hub" (Hub), "Lesson Conduction Tracker", "My Schedule" (nav says Timetable), "Open Studio".
3. **Demo naming drift** — nav `Demo Evaluations`, internal headings "Upcoming L&D Reviews", "Upcoming Reviews", "Completed Evaluations", "Swap Proposals Received"; standardise on "Demo" with L&D named once.
4. **Empty-state casing** — "No Study Materials Found" (Title Case) vs "No academic periods logged yet" (sentence case).
5. **Broken encoding** — `MentorDashboard.tsx:4564` renders `âœ“ SME Maintained (No Replacement)` instead of "✓ SME maintained (no replacement)".
6. **Verbose expansions repeated** — "Subject Matter Expert (SME)", "CIA (Continuous Internal Assessment)", "L&D (Learning & Development)" expanded inline in many places; expand once, then use the short form.
7. **Capitalization inconsistency** — Title Case labels (`Total Materials`, `Units Covered`) mixed with sentence case elsewhere.

## Plan

### Phase 1 — Colour/token alignment
1. Delete dead `dark:` utility strings from `MentorDashboard.tsx` and mentor studios (light-only product).
2. Normalise all primary buttons to the obsidian `btn-gradient` / `bg-slate-900` pattern; replace amber gradient CTAs with accent/outline.
3. Remove the gradient header band in `StudentLogStudio.tsx`; use `bg-white border-slate-100 rounded-2xl shadow-card` per DESIGN.md.
4. Replace `shadow-[...]` in `SkillTrackerStudio.tsx` with a hairline border (`border-b border-slate-200`).
5. Reduce `font-black` on section labels to `font-semibold`; keep uppercase tracking.

### Phase 2 — Copy pass (glossary)
| Current | Proposed |
|---|---|
| More Tools & Portals | More tools |
| Open Evaluations Hub | Open demo evaluations |
| Upcoming L&D Reviews / Upcoming Reviews | Upcoming demos |
| Completed Evaluations | Completed demos |
| My Schedule (page title) | Timetable |
| Lesson Conduction Tracker | Academic tracker |
| Student 360° Profile / 360° Profile Hub | Student profile |
| Student 360° Directory & Profile Hub | Students |
| Student Log Studio | Student log |
| Log Observation (Open Studio) | Add observation |
| No Study Materials Found | No study materials yet |
| `âœ“ SME Maintained (No Replacement)` | "✓ SME maintained (no replacement)" |
| "Subject Matter Expert (SME)" repeated | expand once, then "SME" |
| "CIA (Continuous Internal Assessment)" | "CIA marks" (tooltip keeps expansion) |

### Phase 3 — Typography floor
- Raise 11px captions/body text to `text-xs` (12px); keep 11px only for numeric badges (if required).
- Standardise label weight across the studio headers.

### Phase 4 — Components to touch
- `src/components/MentorDashboard.tsx`
- `src/components/mentor/timetable/TimetableView.tsx`
- `src/components/mentor/attendance/AttendanceStudio.tsx`
- `src/components/mentor/academic/AcademicTrackerStudio.tsx`
- `src/components/mentor/tracker/SkillTrackerStudio.tsx`
- `src/components/mentor/StudentLogStudio.tsx`
- `src/components/mentor/StudentDirectoryModal.tsx`
- `src/components/mentor/materials/StudyMaterialsStudio.tsx`
- `src/components/mentor/demo/DemoEvaluationStudio.tsx`
- `src/components/mentor/handover/HandoverLedger.tsx`

### Phase 5 — Verify
1. Screenshots of the mentor workspace at 1440×900, 768×1024, 390×844.
2. Re-check contrast (placeholder/text), keyboard focus rings, touch targets.
3. `npx tsc --noEmit` + `npx vitest run`.
4. Carry the earlier responsive fixes (StudentDirectoryModal mobile layout, dialog semantics, small tap targets) into the same pass if approved.
