# Mentor Student Attendance — Card-less "Ledger" UI Plan

**File:** `src/components/mentor/attendance/AttendanceStudio.tsx`
**Type:** Presentational redesign (no functional change)
**Direction:** No `Card` containers, no KPI/metric cards. Flat, typographic, ledger-style
layout — page canvas + section headings + hairline dividers + tables.
**References:** `DESIGN.md` (Operate mode; "printed timetables, handwritten attendance
registers"), `impeccable` skill (`distill`: *cards are not needed for basic layout*).

---

## 1. Objective

Restructure the attendance page as a flat attendance register:

- remove all card containers (page body and inside dialogs)
- remove the metrics/KPI strip entirely
- use typography, spacing and dividers for hierarchy instead of boxes and shadows
- migrate raw controls to shadcn primitives
- reduce popup density: one status alert, collapsed secondary panels

### Constraints

- No changes to flows, handlers, state, props or API payloads.
- Palette: slate / amber / emerald / rose. Fonts untouched.
- Card-free: `Card` must not appear anywhere in this file after the change.
- `FilterBar` is excluded — it renders a bordered card container.

---

## 2. Layout blueprint

```
Student Attendance                                 [All Time|Nov|Oct]  [Class ▾]
24 sessions · 84% avg · 240 present · 20 absent

TODAY · Friday, 27 December                                              2 periods
──────────────────────────────────────────────────────────────────────────────────
09:00   Data Structures   CSE-A · S3                                     [Mark attendance]
11:10   DBMS              CSE-A · S3                                     [Marked ✓]
──────────────────────────────────────────────────────────────────────────────────

Friday, 27 December                        86% avg · 2 periods
  Time    Subject                 Attendance                  Action
  09:00   Data Structures CSE-A   ▓▓▓▓▓▓▓░░░ 86% 24P / 4A    View
  11:10   DBMS             CSE-A  ▓▓▓▓▓░░░░░ 74% 18P / 6A    Edit

Thursday, 26 December                      92% avg · 3 periods
  ...
```

No boxes. Sections are separated by `border-t border-slate-100` and vertical spacing.

---

## 3. Component map (no cards)

| Area | Component | Notes |
|---|---|---|
| Page header | `PageHeader` | flat: title, icon, meta line, actions slot (already border-b only) |
| Month filter | `Tabs` / `TabsList` / `TabsTrigger` | controlled, keys the same state |
| Class filter | `Combobox` | replaces native `<select>` |
| Filters row | plain flex row | `Reset` text button; no `FilterBar` |
| Today's periods | flat list, `divide-y divide-slate-100` | period row: time, subject + class chip, status action |
| Timeline | `Table` per date | `TableHeader`, `TableRow` (clickable), card-less container |
| Attendance cell | `Progress` (`size="sm"`, success/danger) + `%` | removes inline styles and the split-bar divs |
| Row action | `Button variant="ghost"` (Edit / View) | same handlers |
| Status tags | `Badge` | max 1–2 per row |
| Roster status filter | `Tabs` | counts in the labels |
| Roster search | `Input` | reuses current state |
| Roster list | flat list, `divide-y` | no card per student |
| Student marker | `Avatar` + `AvatarFallback` initials | |
| Status messages | `Alert` (one, highest priority) | replaces stacked banners |
| Loading | `Skeleton` rows in the table | optional, needs a loading flag |
| Dialogs | existing `Dialog` | no card containers inside |

---

## 4. Popup declutter

### Popup 2 — Attendance Roster (main offender: 11 banner strips, 54 alert boxes)

Target order:

1. Header — title, 2 badges max (status + class), one meta line (date · time · location)
2. One `Alert` — the single highest-priority state:
   holiday > day config > weekly plan missing > submitted/locked > unlocked
3. Weekly plan panel → collapsed summary row that expands on click
4. Toolbar — `Tabs` (All / Present / Absent / OD with counts) + `Input` search + 2 buttons
5. Roster — flat `divide-y` list: avatar initials, name, roll no, 3-way status control
6. Footer — Back to options · Cancel · Save (`LoadingButton`)

Everything else (day order, day type, notes, reminders) reduces to inline meta text.

### Popup 1 — Period Action

- Header → class meta line → single state message → two list rows
  (Mark attendance / Request handover), each one line with chevron.
- Remove the nested tinted boxes for pending/rejected/approved states → one `Alert` + text.

### Popup 3 — Request Edit Permission

- Header → session meta line → one `Alert` → `Textarea` + `Label` → footer buttons.

---

## 5. Gaps addressed

| ID | Gap | Resolution |
|---|---|---|
| G1 | No page header | `PageHeader` |
| G2 | Split, hand-rolled filters | `Tabs` + `Combobox` in a plain flex row |
| G3 | Month chips raw buttons | `Tabs` |
| G4 | Native selects | `Combobox` |
| G5 | 34 raw buttons | `Button` variants |
| G6 | 9 hand-styled banners | one `Alert` per state |
| G7 | Session cards not keyboard reachable | table row button semantics + focus ring |
| G8 | Inline-style split bar | `Progress` |
| G9–G10 | Raw input/textarea | `Input`, `Textarea`, `Label` |
| G11 | No student identifier | `Avatar` initials |
| G12 | No loading state | `Skeleton` rows (optional) |
| G13 | Card containers (page + dialogs) | removed entirely |

---

## 6. Phases

1. **Header + filters** — `PageHeader`, month `Tabs`, class `Combobox`, reset link, flat row.
2. **Today's periods** — flat divided list, touch-safe status actions.
3. **Timeline** — `Table` per date, `Progress` attendance cell, clickable rows with keyboard support.
4. **Dialogs** — single `Alert` per dialog, collapsed weekly-plan panel, `Tabs` + `Input` toolbar, flat roster list with `Avatar`.
5. **Controls** — `Button` variants, `Textarea`, `Label`, `Combobox` for covering staff.
6. **Verify** — `tsc`, `vitest`, keyboard walkthrough, screenshots at 1440 / 390.

---

## 7. Definition of Done

- `npx tsc --noEmit` exits 0.
- `npx vitest run` passes the full suite.
- `Card` count in `AttendanceStudio.tsx` = 0.
- No raw `<button>`, `<select>`, `<input>`, `<textarea>` left.
- No inline `style={{}}` for progress widths.
- Keyboard walkthrough: header → filters → today list → table rows → dialogs → Esc close.
- Palette unchanged (slate/amber/emerald/rose), fonts untouched.

---

## 8. Out of scope

- Data flow, API calls, state shape.
- File split / hook extraction.
- Copy changes beyond primitive defaults.
- Other mentor studio pages.
