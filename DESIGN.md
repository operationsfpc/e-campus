# DESIGN.md — FACE Prep E-Campus Design System

## Mode
**Operate** — the visitor completes tasks (apps, dashboards, tools). Scanability, consistency, and the real usage scene lead. Precision and restraint over bold persuasion.

## Domain
Campus operations, timetable management, student attendance, skill development tracking, competitive coding progress, mentor-student relationships, subject-matter expert verification.

## Color World
Physical space of a college campus: morning light, notice boards, paper forms, ink stamps, amber alert tones, emerald success tones, slate structural neutrals. Not "warm" or "cool" generically — the colors of academic administration: printed timetables, handwritten attendance registers, verified stamps.

## Signature Element
**Verified stamp badge** — a small, high-contrast pill that appears next to every plan, attendance record, and coding stat that has been externally verified (SME verification, LeetCode/HackerRank sync). It is the one element that only exists for this product's "verified" workflow.

## Defaults Rejected
| Default | Replacement |
|---|---|
| Same-size icon+heading+text card grids as page structure | Cards sized to content priority; no nested cards |
| Hero-metric template (big number, small label, supporting stats) | Inline data badges within table rows; metrics as contextual labels |
| Kicker/eyebrow above heading | Heading directly, label only when needed |
| Section numbers (01/02/03) | None unless sequence carries information |
| Modals for non-interruptive tasks | Inline disclosure, inline badges, expandable rows |
| Gradient text | Weight or size for emphasis |
| Glass/blur as decoration | Solid surface, border, or tint |
| One-sided borders / gradient bars | Full border, tint, or leading icon/label |
| Hard offset shadows outside neobrutalism | Border or shadow, never both |
| Sparkles/progress rings standing in for content | Real data, real labels |
| Monospace as technical costume | Monospace only for codes, data, measurement |
| Pure black dark mode backgrounds | Not used (light mode only per project) |
| Native form elements | Custom controls per design system |

## Surface Elevation
- Base canvas: `bg-warm-canvas` / `text-gray-800`
- Cards: `bg-white border border-slate-100 shadow-card rounded-2xl` — border OR shadow, never both
- Dropdowns/overlays: one level above parent, `bg-slate-950/60 backdrop-blur-sm`
- Focus rings: `focus:ring-2 focus:ring-amber-500`
- Cards radii: 12-16px (`rounded-2xl`); pills for small controls

## Typography
- Body measure: 65-75ch
- Display max: 6rem
- Tracking floor: -0.04em (usually -0.02 to -0.03em)
- Headlines: heavy weight, tight tracking
- Body: comfortable weight
- Labels: medium, smaller, uppercase tracking-wider
- Data: monospace, tabular-nums
- No skipped heading levels

## Spacing
- Base: 4px (Tailwind 0.25rem increments)
- Scale: micro (icon gaps) → component (within cards) → section → major
- Symmetrical padding
- More space above heading than below

## Depth Strategy
Borders-only with subtle shadows (`shadow-card`). No layered shadows. No hard offset shadows (`box-shadow: 4px 4px 0`). No gradient text. No glass as decoration.

## Interaction States
Every interactive element: default, hover, active, focus-visible, disabled.
Every data view: loading (skeleton), empty, error.
Keyboard navigation: every action Tab-reachable, focus-visible styling.

## Component Patterns
- **Status badges**: Active=emerald, Left=slate, Discontinued=rose, Graduated=amber
- **Coding badges**: LeetCode=amber (E/M/H), HackerRank=emerald (solved/contests)
- **Table headers**: `bg-gradient-to-r from-slate-50 to-amber-50/30`, `text-slate-600 font-extrabold uppercase text-[11px] tracking-wider`
- **Action dropdowns**: `DropdownMenu` → `ActionDropdownButton` → `DropdownMenuItem` (icon + text, gap-2, text-xs)
- **Inline coding data**: No popup dialogs; LC/HR totals as badges directly in table rows

## Copy
Product's own language; controls name their action; errors name problem and recovery.
