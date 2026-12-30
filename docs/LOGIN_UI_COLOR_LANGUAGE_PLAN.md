# Login Page — Colour & UI Language Audit + Plan

Audited with the Impeccable skill (Mode: **Operate**) against `DESIGN.md` (slate/amber/obsidian palette, no gradient text, no decorative blur/glass, sentence-case product copy).

Files read:
- `src/app/page.tsx` (login + signup)
- `src/components/ui/LoadingButton.tsx`
- `src/components/ui/button.tsx`
- `src/components/auth/DeviceLimitBlockedModal.tsx`
- `src/app/globals.css` (tokens + helpers)
- `src/app/layout.tsx` (viewport/metadata)

## Audit findings

### Colour code
1. **Off-brand indigo hatch** — `.bg-diagonal-hatch` in `globals.css` draws `rgba(99,102,241,0.12)` (indigo) lines and is used on the login background. Brand is obsidian + warm gold / slate. The hatch is a leftover indigo accent.
2. **Dead `.text-gradient` class** — `.text-gradient` is defined as solid `#0f172a !important` with `background: none !important`, yet the login headline still wraps "Class Schedules," in it. The class name lies and DESIGN.md rejects gradient text.
3. **Decorative blurred orbs + pulse/sparkle** — login has three large blur orbs (`blur-[100px]`/`blur-[120px]`) with infinite float/pulse animations and a pulsing Sparkles icon. DESIGN.md rejects glass/blur decoration; Operate mode favours restraint.
4. **Ad-hoc card shadow** — login card uses `shadow-[0_15px_30px_rgba(0,0,0,0.02)]` instead of the `shadow-card` / `shadow-card-lg` token.
5. **Low-contrast micro-text** — placeholders/icons in `text-slate-400` (~2.6:1 on white); labels, version pill, footer and forgot-password at 9–11px. DESIGN.md/typography floor 12px; WCAG AA for placeholder.
6. **Inconsistent alert tones** — error/success blocks mix `-50/-100/-600` borders and text; standardise to the same surface tokens.
7. **Dead dark-mode classes** — `DeviceLimitBlockedModal.tsx` carries a full `dark:` palette while the app forces light mode (root removes `.dark`). DESIGN.md says light-only; these are dead and inconsistent.
8. **Two conflicting footers** — left panel says "© 2026 FACE Prep E-Campus · All rights reserved." and the right panel says "© 2026 FACE Prep E-Campus · Enterprise Scheduling Platform".

### UI language
1. **Verb inconsistency** — subtitle says "log in", button says "Sign in", signup link says "Request Access" (Title Case) and "Request access" (sentence case in the same screen).
2. **"Sign in to Dashboard"** — lands on the role workspace, not a generic dashboard; product jargon in the CTA.
3. **Login label** — "Email address or Roll number"; the API also accepts Register No / username. Should name the accepted identifiers clearly.
4. **Hero copy style** — "Campus Operations & Class Schedules, Simplified." mixes Title Case and a marketing comma; "UNIVERSITY OPERATIONS" pill is a decorative eyebrow (DESIGN.md rejects eyebrow kickers), "v2.0" is unlabelled noise.
5. **Form labels** — "Re-enter Password" is inconsistent with the rest ("Confirm password").
6. **Modal copy** — "Your request has been dispatched to the Administrator" (courier phrasing, capitalised Administrator); "Request Admin Reset" is jargon; "1 Desktop + 1 Mobile Device Policy" mixes case.
7. **Error copy** — "Network error. Could not connect to the server." names the problem but not the recovery step.
8. **Label styling** — labels use `font-black` (900); DESIGN.md labels call for medium weight. Uppercase tracking is fine.

### Mobile check
- Desktop 1440×900 renders correctly. Mobile 390 px capture shows the login card clipped on the right (Forgot password? / footer cut). Needs verification with a true mobile emulation, then fix overflow (flex child `min-w-0` / card width).

## Plan (no code changes in this step)

### Phase 1 — Colour/token alignment
1. `globals.css`: change `.bg-diagonal-hatch` tint from indigo to a neutral slate/amber wash, or drop it from the login page entirely. Verify no other indigo usage remains.
2. Replace `.text-gradient` on the login headline with plain `text-slate-900`; keep or deprecate the helper.
3. Replace the ad-hoc shadow with `shadow-card-lg` (or `shadow-card`).
4. Remove the decorative blur orbs and the pulsing Sparkles from login; keep the light canvas.
5. Raise placeholder/icon contrast to `text-slate-500`; bump 9–11px text to `text-xs` (12px) on version, footer and recovery note.
6. Standardise alerts: `bg-rose-50 border border-rose-100 text-rose-600` for errors, `bg-emerald-50 border border-emerald-100 text-emerald-600` for success.
7. Remove the dead `dark:` classes in `DeviceLimitBlockedModal.tsx` (light-only product).

### Phase 2 — Copy pass (rewrites)
| Where | Current | Proposed |
|---|---|---|
| Hero headline | "Campus Operations & Class Schedules, Simplified." | "Campus operations and class schedules in one place." |
| Kicker pill | "UNIVERSITY OPERATIONS" | remove |
| Version pill | "v2.0" | remove (or move to footer) |
| Subtitle | "Please log in to your university workspace." | "Sign in to your campus workspace." |
| Identifier label | "Email address or Roll number" | "Email, Roll no, or Register no" |
| Placeholder | "e.g. your.name@faceprep.in" | "name@faceprep.in or 21CS001" |
| CTA | "Sign in to Dashboard" | "Sign in" |
| Signup heading | "Request Access" | "Request access" |
| Signup label | "Re-enter Password" | "Confirm password" |
| Signup CTA | "Submit Access Request" | "Submit request" |
| Recovery note | "Contact your Campus Manager or Administrator to reset your password." | "Ask your Campus Manager or administrator to reset it." |
| Footer | two different footers | one: "© 2026 FACE Prep E-Campus" |
| Modal text | "dispatched to the Administrator" | "sent to your campus administrator" |
| Modal button | "Request Admin Reset" | "Send reset request" |
| Network error | "Network error. Could not connect to the server." | "Couldn't reach the server. Check your connection and try again." |

### Phase 3 — Component-level check
- `src/app/page.tsx` — apply copy/colour edits; keep structure and IDs (`login-email`, `login-password`, `login-submit-btn`) unchanged.
- `src/app/globals.css` — hatch tint, text-gradient, token usage.
- `src/components/auth/DeviceLimitBlockedModal.tsx` — remove `dark:` classes, adjust copy and alert tokens.
- `src/components/ui/button.tsx` / `LoadingButton.tsx` — verify the gradient variant stays obsidian/gold; no changes expected.
- Confirm 44px touch targets and keyboard focus-visible rings remain intact.

### Phase 4 — Verify
1. Re-capture login at 1440×900, 768×1024 and 390×844 and check contrast on the form and modal.
2. Fix mobile horizontal overflow (measure `scrollWidth` vs `clientWidth` at 390).
3. `npx tsc --noEmit` and `npx vitest run`.
4. Update `DESIGN.md` only if the colour world itself changes.
