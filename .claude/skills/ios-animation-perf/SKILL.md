---
name: ios-animation-perf
description: Check animation performance and choreography in real iOS WebKit using the iOS Simulator. Use when an animation is reported as laggy, janky or low-framerate on iPhone/Safari, before shipping new or changed motion, or when reviewing how an animation sequence looks frame by frame.
---

# iOS animation performance check

Prove where an animation runs before changing code. Chrome on the Mac and a hidden browser pane are not
evidence for iPhone: every iPhone browser is WebKit, and WebKit decides differently which animations go to
the GPU. Never iterate "guess a fix → ask the user to re-test on their phone".

## What the simulator can and cannot tell you

- **Can**: whether an animation runs on the compositor (GPU, immune to main-thread work) or on the main
  thread (stutters with every tap, render or timer). It is the same WebKit as the phone.
- **Cannot**: absolute frame rate. The simulator renders with the Mac's GPU. A final fps number comes from
  the real device with `?debug=fps`.

## Setup

1. Xcode must be the active developer directory. `xcode-select -p` should print a path inside `Xcode.app`.
   If it prints the Command Line Tools, prefix commands with
   `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`, or ask the user to run
   `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer` (needs their password).
2. Dev server reachable from the simulator and the LAN:
   `npx vite --port 5180 --strictPort --host 0.0.0.0`
3. Boot an iPhone simulator and open the app. With the simulator tool: `attach`, then `open_url`.
   Without it: `xcrun simctl boot "<device name>"`, `xcrun simctl openurl booted http://127.0.0.1:5180/`.
   The simulator shares the Mac's localhost. A real phone uses the Mac's LAN IP on the same port.
4. `127.0.0.1` and the LAN IP are different origins with separate localStorage. Keep one onboarded and one
   fresh to test both the app and the first-run intro without resetting data.

`xcrun simctl` cannot tap. Taps need the simulator tool (or the user).

## The checks

Debug switches are read from the URL only (`src/lib/debug.ts`), combine with commas, and never persist:
`?debug=freeze,fps`.

### 1. Is it on the compositor? — the freeze test

`?debug=freeze` blocks the main thread for 3s, starting 120ms after every real tap. A marker in the top-left
corner reads `FREEZING #n` (red) while blocked and `thawed #n` (green) after.

1. Open the screen with `?debug=freeze`.
2. Tap the control that starts the animation and capture a burst of screenshots in the same step.
3. Compare frames whose marker says `FREEZING`:
   - the element moved between them → compositor. Good.
   - the element is stuck at its start (or jumps to the end at `thawed`) → main thread. This is the lag.

For a primitive rather than an app screen, use `/dev-tools/accel-test.html`: one row per animation technique,
the page freezes itself, rows that keep moving are GPU-driven. Add a row there when a new technique is in
question.

### 2. Is the jank ours? — the control page

`/dev-tools/fps-test.html` has no app code and a frame meter. `?debug=fps` puts the same meter on the app.
A tap in iOS Safari costs one long frame (~28ms) on any page, including the control page. That is the
browser, not a bug to chase.

### 3. Which subsystem? — switches

`?debug=nosound`, `nohaptic`, `nomotion`, `notouch` turn one subsystem off each. If the lag survives
`nomotion`, it is not an animation problem.

### 4. Does it look right? — slow motion

`?debug=slow` plays every Web Animations animation 5× slower. Timers that sequence animations must multiply
by `debug.slow` to stay in step. A screenshot takes about 0.4s, so real-speed animations are over before the
second frame; slow motion gives 5–10 usable frames.

## Capturing frames

Send the tap and the capture loop in the same step so the burst catches the animation. Write frames to a
scratch directory, not the repo.

```bash
for i in 1 2 3 4 5; do xcrun simctl io booted screenshot f$i.png; done
```

Crop to the element before reading (screenshots are device pixels: points × 3):

```bash
sips -c <height> <width> --cropOffset <top> <left> f1.png --out f1c.png
```

Read the first, middle and last frame at minimum. Do not downscale when checking clipping or 1–2pt
alignment.

Pitfalls:

- The user may be tapping in the simulator panel at the same time. Take a "before" screenshot and trust
  on-screen markers over assumptions about state.
- A Vite full reload (HMR on some edits) resets the page and drops in-memory state.
- A sequence that only runs once (the onboarding intro) needs a fresh origin or a reload per attempt.

## What WebKit accelerates

Proven with the freeze test on iOS 27 WebKit:

| Runs on the GPU | Falls back to the main thread |
|---|---|
| `transform` / `opacity` with a `cubic-bezier()` easing | any `linear(…)` easing with points — this is what Motion compiles a **spring** into |
| CSS transitions, explicit keyframes | `steps()` easings |
| transforms in px, % or em | |
| `filter: blur()` with a `cubic-bezier()` easing, alone or with `transform` | |

Rules this repo follows as a result (tokens and reasons in `src/lib/motion.ts`):

- No springs on element transforms or opacity. "Springy" is a cubic-bezier with overshoot (a y above 1), e.g.
  `popIn`, `riseIn`, `rowFling`. Springs are only for JS-driven motion values.
- Animate a full `transform` string (the `tf()` helper) plus `opacity`. Nothing else.
- No `backdrop-filter` on bars, no `layout` / `layoutId` for pills: use one measured element moved by
  `transform`, or a plain CSS colour transition.
- An animated `filter: blur()` is composited, so it is fine on small elements (the kg ⇄ lb label). Keep it
  off large or many elements at once: that cost is GPU fill, which the freeze test does not measure.
- Animated shapes are HTML boxes, not SVG. Motion animates SVG shapes in JS on the main thread.
- Long continuous animations (rest bar, swipe settle) are a single native `element.animate()` call.

Motion gotchas that look like performance bugs but are not:

- `AnimatePresence initial={false}` suppresses `initial` on every descendant. Drive hidden → visible through
  `animate` with a mounted/phase flag.
- `whileTap` with a transform string needs an explicit resting `animate={{ transform: 'scale(1)' }}`,
  otherwise the element is released to `none` and can end at `scale(0)`.

## Loop

1. Reproduce in the simulator and name the animation.
2. Freeze test → compositor or main thread.
3. If main thread: find which property or easing disqualifies it (table above, or a new row in
   `accel-test.html`), change it, re-run the freeze test until it keeps moving.
4. Slow-motion pass to check the result still looks right.
5. `npx tsc -b && npm run build`, then ask the user for one confirmation on the device with `?debug=fps`.

Report what was measured and what was not: "moves during the freeze in the simulator" is verified; "smooth
on the phone" is not until the user confirms it.
