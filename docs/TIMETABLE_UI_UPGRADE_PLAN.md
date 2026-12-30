# Timetable Grid Density + Typography + Performance — Plan

## Audit of the current PC timetable

Measured from `src/components/mentor/timetable/TimetableView.tsx`:
- Fixed columns: `DAY_COL_W = 120`, `PERIOD_COL_W = 156`, `BREAK_COL_W = 48`, `LUNCH_COL_W = 60`.
- A typical 7-period day produces a `min-width` of ~1,500px. On a 1440px laptop with the 256px sidebar and panel padding, the content area is ~1,050px, so the grid always scrolls horizontally and every column is squeezed.
- Each period cell (`min-h-[108px]`, `p-2`) stacks: dept badge, year badge, semester badge, subject-kind badge, subject title (line-clamped to 1), location row, L&D demo alert, attendance state, handover badges — all at `text-xs` and `font-black`. Visual hierarchy collapses and the title gets truncated.
- Period header is two lines (`Period N` + time) at 12px black uppercase inside `h-14`.
- Day column holds day, date and up to 3 status pills in 120px.
- `TimetableView` uses Outfit (a geometric display face) at 12px for dense table content. No tabular numerals, so times and periods don't align.
- `src/app/layout.tsx` loads four font families (`Geist`, `Geist Mono`, `Outfit`, `Plus Jakarta Sans`) even though `--font-sans` only references Outfit + Jakarta. Payload is larger than necessary.

## Research brief (web)

- **UI/dashboard legibility:** Inter is the UI-optimised workhorse for dense interfaces (tall x-height, tabular numerals, contextual alternates); Plus Jakarta Sans is better for branding/headlines; Geist is a lighter modern UI face.
- **Font weight (file size):** Fontier's 2026 measurements — Geist variable 29.3 KB, Manrope variable 24.4 KB, Plus Jakarta Sans 27.3 KB, Inter variable 48.4 KB, Geist Mono 23.1 KB. Dropping unused families and using a single UI family + mono is the fastest win.
- **Variable fonts:** one variable file replaces 4 static weights, cutting font payload and LCP.

Sources:
- https://fontier.ai/fastest-fonts
- https://madegooddesigns.com/plus-jakarta-vs-inter/
- https://www.pravinkumar.co/blog/inter-geist-plus-jakarta-sans-webflow-b2b-2026
- https://typescope.app/blog/best-variable-fonts-web-design-preview

## Plan

### Phase 1 — Typography system (fast + professional)
1. **Keep only two fonts** in `src/app/layout.tsx`:
   - UI: **Inter** (best dense-table legibility, tabular figures) — or **Geist** (already loaded, 29.3KB) if zero added payload is the priority.
   - Data/mono: **Geist Mono** (already loaded, 23.1 KB).
   - Remove `Outfit` and `Plus Jakarta Sans` imports and CSS variables.
2. `globals.css`: set `--font-sans` to the chosen UI family; add a `.tabular` utility (`font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1`) applied to timetable times, period headers, and numeric cells.
3. Type scale for dense UI:
   - Cell subject title: 13px, weight 600, line-height 1.25.
   - Metadata/location: 12px, weight 500, slate-500.
   - Period header: 12px weight 600 uppercase, single line; time 11px mono/slate-500.
   - Labels: 11px weight 600 uppercase tracking-wide (max).
   - Reserve 700+ weights for page headings only.

### Phase 2 — Timetable grid de-congestion (PC first)
1. **Fluid columns on desktop:** replace fixed 156px tracks with `minmax(168px, 1fr)`-style CSS grid/table percentages so the grid fits the available width when there is room. Keep a ~1,280px floor, not 1,500px. Let break/lunch stay narrow (40–48px).
2. **Reduce cell chrome:**
   - Move dept/year/sem/kind into one compact meta line with a max of two pills + a "+N" overflow chip.
   - Subject name is the primary element (2-line clamp, tooltip).
   - Location + attendance status share the bottom row; demo alert and handover badges become compact icon chips.
   - Increase cell padding from `p-2` to `p-3` and min-height to ~124px.
3. **Day column:** widen to 128px, stack day/date/status cleanly; status pills become one small dot + label.
4. **Premium surface treatment (lightweight CSS only):**
   - Soft row separators (`border-slate-100`), subtle hover tint on row + cell, focus-visible ring.
   - Sticky top header + sticky day column with a soft shadow only on scroll (CSS `position: sticky`, no JS).
   - Today row highlight and a clear empty-period state.
   - Status colour rail on the cell edge instead of extra badges.
5. **Laptop < 1360px:** offer a "compact" density class (CSS custom property for row height / padding) and keep horizontal scroll with a visible hint + sticky columns. No new JS.
6. **Tablet/mobile:** keep the existing phone card list; ensure cards use the same type scale and status rail.

### Phase 3 — Performance / response
1. Remove the two unused font families (above) — fewer requests and smaller CSS.
2. Avoid new UI libraries or chart libs; all changes are CSS + existing components.
3. Trim per-cell DOM: reduce badges, avoid inline IIFEs inside repeated cells where possible.
4. Keep `xlsx` and heavy editors dynamically imported (already done).
5. Suggested checks: `next build` bundle report + Lighthouse; compare font transfer size before/after.

### Phase 4 — Components / files
- `src/app/layout.tsx` — font imports
- `src/app/globals.css` — font vars, tabular utility, density tokens
- `src/components/mentor/timetable/TimetableView.tsx` — grid, cell markup, typography
- `src/components/MentorDashboard.tsx` — minor surrounding header consistency (font weights)
- `docs/DESIGN.md` — record the chosen type system

### Phase 5 — Verification
1. Screenshots of Timetable at 1440×900, 1366×768, 1280×800, 768×1024, 390×844.
2. Measure: no clipped text, cell title visible, `scrollWidth` vs `clientWidth` at 1280/1366.
3. `npx tsc --noEmit`, `npx vitest run`.
4. Compare font payload before/after.

## Non-goals
- No changes to booking, attendance, handover, or API logic.
- No new dependency.
