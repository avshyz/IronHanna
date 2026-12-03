# Plan: home-screen app edges on iOS (bottom band, status bar, top blur)

Branch: `main` (commit + push only when user says). **Status: built and checked in the simulator (iOS 27.2), new icon + Safari tab; not committed.** Target: iOS 26/27 home-screen web app. Safari tab behaviour must not change.

## Problem (measured, iOS 27.2 simulator, iPhone 18 Pro, 402×874pt)

Current head has `apple-mobile-web-app-status-bar-style: black-translucent`.

| Mode | viewport (`innerHeight`, `100%`, `dvh`) | fixed `inset:0` | safe top/bottom | result |
|---|---|---|---|---|
| translucent (today) | 812 | 0..812, nothing fixed draws below 812 (tried `100lvh`, `bottom:-62px`) | 62 / 34 | last 62pt of screen = body bg only → black band under drawers |
| default (meta removed, fresh install) | 812 | 0..812 = screen 62..874 | 0 / 34 | page sits exactly between status bar and bottom edge; drawer reaches edge |

Other measured facts:
- Status bar (default mode) + the band (translucent mode) take **body background**, live (changed at runtime → updates).
- iOS draws blur over top of page (header row) in **both** modes. App has no blur of its own. One opaque `position:fixed` full-width 12px strip at top removes it (header crisp).
- Status-bar style read **when icon is added**; changing meta needs remove + re-add.
- `navigator.standalone === true` in home-screen app always; `(display-mode: standalone)` true only with manifest `display: standalone` (ours has it).
- Update toast "Reload" didn't reload in home-screen app (fixed in working tree, verified).

## What's documented vs not

Documented (Apple archive `SafariHTMLRef/Articles/MetaTags.html`, `ConfiguringWebApplications.html`; webkit.org/blog/7929):
- `default`/`black`: "web content is displayed below the status bar". `black-translucent`: "displayed on the entire screen, partially obscured by the status bar".
- `window.navigator.standalone` = standalone detection.
- Inset area "filled with the page's background-color (as specified on the `<body>` or `<html>`)".

Not documented anywhere official: viewport height in web apps, top blur, any page control for it, colour sampling from fixed elements. Blur lever comes from WebKit source only (`WKWebViewIOS.mm _shouldHideTopScrollPocket`, `LocalFrameView.cpp fixedContainerEdges`): pocket hidden when top "colour extension" exists = fixed/sticky el, hit at top-centre 4px in, ≥90% viewport width, >10px tall, opaque, no backdrop-filter, not negative z. Apple engineer (bugs.webkit.org 317153): black-translucent "deprecated for multiple releases… remove this key".

## Decision

1. **Layout: documented route.** Drop `black-translucent`. No height tricks.
2. **Status bar colour: documented route.** Drive via body background.
3. **Top blur: only lever available**, isolated in one CSS rule + one element, home-screen only. If iOS changes rule → blur returns, nothing else breaks.
4. **Legacy installs** (icon added before change, still translucent): **no fallback** (user's decision). Remove + re-add the icon once; the home-screen app's data is lost (accepted).
5. **Status bar colour follows the sheet's travel** (user's decision), not a class flip at rest.

Rejected (heuristic/flaky): `html{min-height:min(100lvh, 100% + inset)}` (works in sim, relies on undocumented "taller page → full viewport"), `lvh` sizing, `theme-color`, JS `innerHeight`.

## As built

### 1. `index.html`
- Removed `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />`. Kept `viewport-fit=cover`, `apple-mobile-web-app-capable`.
- Inline script in `<head>` (pre-paint): `navigator.standalone === true || matchMedia('(display-mode: standalone)').matches` → `<html class="standalone">`.
- First child of `<body>`: `<div class="edge-top" aria-hidden="true"></div>`.

### 2. `src/lib/homeScreen.ts`
- `export const homeScreen = document.documentElement.classList.contains('standalone')`. No legacy probe.

### 3. `src/styles.css`
- `html.standalone { --safe-t: max(env(safe-area-inset-top, 0px), 12px); }` (content clears the strip).
- `.edge-top`: hidden in a tab; in standalone `position: fixed; top/left/right: 0; height: 12px; z-index: 100; background-color: inherit; pointer-events: none`. Constraints: fixed at top, full width, >10px tall, opaque, no backdrop-filter.
- Removed `body.sheet-up`. No `receded` / `sheet-over` / `status-overlay` classes.
- `.toast-content`: `max(var(--safe-t), var(--toast-pad))`.

### 4. `src/components/SilkSheet.tsx`
- `homeScreen` imported from `lib/homeScreen`; `homeScreenEdges()` removed; `restingUp` returns early in the home-screen app.
- `travelled()`: in the home-screen app sets `document.body.style.backgroundColor = color-mix(in srgb, var(--behind-app) <grey>%, #000)` (grey = receded × (1 − 0.5 × dimmed)), cleared at 0. Status bar + `.edge-top` (inherits) follow the page sheet's travel and dim under a regular sheet.
- `sceneryAnimation.translateY` uses `var(--safe-t)` (receded card sits below the strip).
- `src/components/UpdateToast.tsx`: Reload waits for `controllerchange`, 1.5s fallback.

### 5. `dev-tools/viewport-test.html`
- Probes `.probe` → `position: fixed` (absolute `100lvh` probe made doc tall → hid the bug).
- Remove `black-translucent` meta (mirror app). Print `navigator.standalone`, display-mode, inner/dvh/lvh, safe insets, fixed rect.

### 6. Tests — `e2e/home-screen.spec.ts`
Playwright can't open a home-screen app; `navigator.standalone` is stubbed. 5 tests: tab has no strip, standalone starts 12px lower; strip fixed/12px/full width/body colour; body + strip `36, 36, 38` with a page sheet up, black after, receded card below the strip; tab body stays black; update toast at y=12.

### 7. Simulator check (done, iPhone 18 Pro, iOS 27.2)
Recipe: preview on :4173 (`npx vite build`), Safari → `http://127.0.0.1:4173/` → ⋯ → Share → View More → Add to Home Screen → Add. **Must be a new icon** (style read at add).
- New icon: Home, workout screen and drawers reach the bottom edge; header crisp, buttons not clipped; drawer up → status bar + strip grey (37), eased over ~0.4s with the travel (from a 60fps recording, status bar one frame behind the strip); regular sheet over it → dims (18); closed → black.
- Safari tab: unchanged (status bar grey with the drawer up, black after; toolbar as before).
- Not checked on a real phone.

### 8. Docs
- `CLAUDE.md` rule 9.
- After deploy: remove + re-add the home-screen icon once (its data is lost).

## Don't
- No `min-height`/`lvh` viewport tricks, no `theme-color` changes, no sizing from `innerHeight`.
- Don't touch Safari-tab strips (`.silk-status-tint`, `.silk-toolbar-tint`).
- Body bg is set per travel step as an inline `background-color` (not a custom property: that would restyle the whole tree).

## Decisions (were open questions)
1. Data loss on icon re-add: accepted.
2. Status bar colour: follows the sheet's travel.
3. Top strip: keep.
4. Legacy installs: no fallback.
5. 12pt extra top space: OK.

## Unresolved questions
None.
