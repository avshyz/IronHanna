# IronHanna

A mobile workout web app (Vite + React 19 + TypeScript + framer-motion), used mostly in iPhone Safari and from the home screen. State lives in localStorage (`src/store.ts`).

## Rules

1. **Drawers and surfaces use Silk.** Every bottom sheet, drawer and page sheet is built on Silk's components (`@silk-hq/components`, through `src/components/SilkSheet.tsx`). Don't hand-build a new one or add one on the old `Sheet` in `src/components/UI.tsx`; that one only remains as the `?debug=oursheet` fallback.

2. **Drawers are staging grounds.** Changes made in a drawer are a draft. A confirm button (Done, Save…) commits them. Closing the drawer any other way (swipe down, tap outside, Escape) commits nothing and throws the draft away. If closing would lose real edits, ask first rather than saving silently.
   A drawer that edits the store holds its changes in a draft (`beginDraft` in `src/store.ts`): everyone sees them, but they live in memory only, never saved (or synced), so a reload drops them. Done commits the draft; anything else discards it. Don't write a drawer's edits straight into the store and put them back on cancel. (e2e: `saved` reads what's kept, `live` what the screen shows, draft included.)

3. **Nothing jumps.** When an element mounts or unmounts, or a list's items are added, removed or reordered, animate it, and animate the layout around it so neighbours move into place instead of jumping (the app's helpers: `Collapse`, `MorphHeight`, the reorder list's FLIP moves in `src/components/Reorder.tsx`).

4. **Icons come from Hugeicons** (`@hugeicons/core-free-icons` via `HugeiconsIcon`, wrapped in `src/components/Icons.tsx`). Don't hand-draw new SVG icons.

5. **Switching states morph, never swap.** A button that switches state (Pause ⇄ Resume, Edit ⇄ Cancel) keeps one button: its icon and text morph into each other (`MorphLabel` in `src/components/UI.tsx`) and its colours transition. Text that switches (kg ⇄ lb, s ⇄ min) morphs in place (`MorphText`), and numbers roll (`RollingNumber`).
   When a drawer's or surface's set of buttons changes (view ⇄ edit), its primary button morphs into the new primary: it stays one button, its shape moves to where the new primary sits, its label turns into the new one and its colour transitions, while the other buttons come and go around it. See the workout drawer's Start ⇄ Done (`.drawer-actions` in `src/styles.css`).

6. **Numbers with − / + controls are steppers.** The number rolls when stepped (`RollingNumber` with `clip={false}`), and the roll spans the full height of its nearest container (the field or row it sits in), clipped at that container's edge rather than at the number's own line box.

7. **New animations go into the acceleration test.** Animations must run on the compositor in iOS WebKit: transform and opacity, cubic-bezier easings (no springs or `linear()`). When you add an animation, or a technique the test doesn't cover yet, add a row to `dev-tools/accel-rows.js` and run `npm run test:accel` (it drives the iOS Simulator). See `.claude/skills/ios-animation-perf/SKILL.md`.

8. **A word next to an icon is centred by its capitals.** A label in a pill, tab or button is centred on its capital letters, not on its line box: the line box keeps room for descenders the word doesn't have, and browsers place text in it differently (a pixel high in Chrome), so the word ends up off the icon's middle. Give the word its own element with `text-box: trim-both cap alphabetic` and centre it and the icon with flex or grid (`align-items: center`); don't nudge it with padding or a relative offset. See the numbers card's tabs and labels (`.wheel-tab`, `.wheel-label-text` in `src/styles.css`).

9. **The home-screen app keeps the default status bar.** Never add `apple-mobile-web-app-status-bar-style: black-translucent`: with it iOS makes the page a status bar shorter than the screen, and drawers stop above a black band. With the default, the page lies from below the status bar to the bottom edge, and the status bar takes the **body's background colour**, live. So the body's colour is the status bar's colour: a page sheet sets it as it travels (`travelled()` in `src/components/SilkSheet.tsx`). `index.html` marks the home-screen app with `<html class="standalone">` (`navigator.standalone`; `homeScreen` in `src/lib/homeScreen.ts`), and content starts below `--safe-t` (12px there). The strip `.edge-top` stops iOS from blurring the top of the page; it only works while it is fixed at the top, full width, more than 10px tall, opaque, with no backdrop-filter. iOS reads the status-bar style when the icon is added, so check a change with a **new** home-screen icon in the simulator (Safari → ⋯ → Share → Add to Home Screen), and check the Safari tab too. The page's side is tested in `e2e/home-screen.spec.ts`.

## Commands

- `npm run dev`: dev server.
- `npm run build`: type-check and build.
- `npm run test:e2e`: Playwright end-to-end suite (WebKit, iPhone-sized), in `e2e/`. Add or update tests with every user-facing change.
- `npm run test:pwa`: the installable app, on a build: it opens offline, a new deploy shows the "New version" toast, and the Storybook deployed beside it (`<site>/storybook/`) is neither answered with the app nor writes the app's saved data.
- `npm run test:accel`: animation acceleration test in the iOS Simulator.
- `npm run test:convex`: the Convex functions (`convex/`): their type check, and `convex/*.test.ts` with vitest against convex-test's in-memory backend. Deploying them is `npx convex dev` (dev) or the deploy workflow (production).
- `npm run storybook`: component stories.
