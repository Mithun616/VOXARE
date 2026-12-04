# Accessibility Statement & Verification (`VOXARE Dashboard`)

VOXARE targets WCAG 2.1 Level AA usability in its React + TypeScript companion interface (`dashboard/`).

## Implemented Accessibility Controls

1. **Skip Navigation & Landmarks**
   - A keyboard-focusable `<a href="#vx-main" className="vx-skip-link">Skip to main controls</a>` jumps past the header directly to `<main id="vx-main">`.
   - Semantic regions organize the header (`<header>`), main stack (`<main>`), labeled panels (`<section aria-labelledby="...">`), tablists (`role="tablist"`, `role="tab"`, `aria-selected`), and live status banners (`role="status"`, `aria-live="polite"`, `role="alert"`).
2. **Keyboard Operability & Focus Visibility**
   - Explicit `2px solid var(--accent-cyan)` (`:focus-visible`) outline with `2px` offset across buttons, inputs, selects, and links (`dashboard/src/styles.css`).
   - All recording, mode switching (`Mock Arena` vs `Advisory Only`), scenario switching, confirmation, and reset actions operate cleanly with keyboard navigation (`Tab`, `Enter`, `Space`).
3. **Motion Sensitivity (`prefers-reduced-motion`)**
   - `@media (prefers-reduced-motion: reduce)` disables the pulsing microphone recording animation and transitions (`dashboard/src/styles.css`).
4. **Screen-Reader Status Announcements & Error Identification**
   - Backend health, mic recording state (`Idle`, `Listening`, `Processing`, `Error`), elixir `role="progressbar"` (`aria-valuenow`, `aria-valuetext`), and execution gate badges expose live semantic roles.
   - Microphone permission errors and pipeline errors render explicit descriptive `<p role="alert">` feedback.
5. **Responsive Companion Layout**
   - Built cleanly for narrow companion side-by-side panes (`360px`–`420px`) as well as wider desktop viewports (`>=768px`, `1280px`), stacking dual columns gracefully below `390px`.

## Automated Checks

- **ESLint Accessibility Plugin (`eslint-plugin-jsx-a11y`)**: `npm run lint` in `dashboard/` passes with `0` errors and `0` warnings.
- **Vitest + Testing Library UI Tests (`dashboard/src/__tests__/App.test.tsx`)**: Verifies skip link, `banner`/`main` landmarks, `tablist`/`tab` `aria-selected` state switching, `Reset Arena` keyboard/click trigger, disconnected fallback, and mic unavailability `role="alert"`.

## Known Accessibility Limitations

- Live assistive-technology manual testing with NVDA / VoiceOver and automated Lighthouse/axe browser scoring have not yet been executed in CI.
- Real-time human touch-target sizing for mobile devices (`>=44x44px` on secondary compact icon buttons) uses compact `36px` height on narrow side-by-side companion controls; larger primary microphone control (`78x76px`) exceeds `44px`.
