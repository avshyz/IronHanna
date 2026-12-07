---
name: ios-animation-perf
description: Check animation performance and choreography in real iOS WebKit using the iOS Simulator. Use whenever you add or change an animation (its technique must have a row in the acceleration test, and `npm run test:accel` must pass), when an animation is reported as laggy, janky or low-framerate on iPhone/Safari, or when reviewing how an animation sequence looks frame by frame.
---

# iOS animation performance check

Prove where an animation runs before changing code. Chrome on the Mac and a hidden browser pane are not
evidence for iPhone: every iPhone browser is WebKit, and WebKit decides differently which animations go to
the GPU. Never iterate "guess a fix → ask the user to re-test on their phone".

## When you add or change an animation

Do this before calling the work done. It is the difference between "should be smooth" and "is".

1. **Name the technique.** What is being animated (transform, opacity, filter, colour…), with which easing
   (cubic-bezier, spring, steps, per-keyframe easings), through which API (Motion `animate` prop, keyframe
   arrays with `times`, `repeat`, a CSS transition, `element.animate`)?
2. **Give it a row** in `dev-tools/accel-rows.js` if no existing row covers that exact combination. A row is
   one technique, not one animation: the streak splash and the freeze splash share rows. Set
   `expect: 'gpu'`. Keep the lime box and the single-screen layout — the test reads a screenshot.
3. **Run the test** with an iPhone simulator booted:

   ```bash
   npm run test:accel
   ```

   It opens `dev-tools/accel-test.html` in the simulator's Safari (taking over whatever was open there),
   lets the page block its own main thread, and compares two screenshots: every `gpu` row must have kept
   moving, every `main` row must have frozen. It starts the dev server if needed and exits non-zero on any
   mismatch.
4. **If your row froze**, the technique runs on the main thread in WebKit. Do not ship it. Change the
   property or easing until the row moves (see the table below), then use that in the app.
5. **Then look at the real thing** in the simulator in slow motion (`?debug=slow`, below), in the real
   navigation flow — not only in Storybook, where screens open without the app's transitions.

The test proves where an animation runs, not its frame rate, and it cannot see cost that stays on the GPU
(many large blurred layers, say). For those, `?debug=fps` on the real device is still the last word.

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

For a technique rather than an app screen, use the acceleration test (`npm run test:accel`, above): one row
per technique on `/dev-tools/accel-test.html`, the page freezes itself, rows that keep moving are GPU-driven.
You can also open that page by hand and watch it.

### 2. Is the jank ours? — the control page

`/dev-tools/fps-test.html` has no app code and a frame meter. `?debug=fps` puts the same meter on the app.
A tap in iOS Safari costs one long frame (~28ms) on any page, including the control page. That is the
browser, not a bug to chase.

The meter's second line is the last touch, finger down to finger up: its fps, worst frame, long frames,
`work` (the time spent inside each frame: rAF callbacks, style, layout, paint) and `busy` (how much of the whole
touch the main thread was occupied, touch handlers and renders between frames included). Read it after a drag.
To tell whether a drag got slower, build two commits and compare `busy` for the same drag.

### 2b. A drag that looks low-frame-rate but drops no frames

If a drag reads a steady 60 fps with ~1ms of work and still looks choppy on the phone, it is not slow: it is
driven by JavaScript. Safari updates the page 60 times a second at most, even on a 120Hz iPhone, while native
scrolling and compositor animations run at the display's rate — so a JS-driven drag looks like half the frame
rate next to them. In Low Power Mode Safari halves the page's rate to 30, which makes it obvious (this is how
it was first noticed: ask whether Low Power Mode is on, or read the meter's Hz, before hunting for a
regression). The fix is to let native scrolling follow the finger (a scroller with scroll snap), as the
swipe rows (`src/components/SwipeRow.tsx`), the exercise page's number wheels (`src/components/Wheel.tsx`) and Silk's
sheets do. Things learned doing that:

- A scroller with `pointer-events: none` does not scroll on iOS, even from a child that takes touches.
- Don't animate a transform on a snap scroller's content: the browser re-snaps as the content moves. Scroll
  it instead (`scrollTo` with `behavior: 'smooth'`).
- Playwright's mobile WebKit can't scroll by touch or wheel. Give the component a mouse-drag path, and test
  the native path by scrolling the element (`el.scrollTo`).

### 3. Which subsystem? — switches

`?debug=nosound`, `nohaptic`, `nomotion`, `notouch` turn one subsystem off each. If the lag survives
`nomotion`, it is not an animation problem.

### 4. Does it look right? — slow motion

`?debug=slow` plays every Web Animations animation 5× slower. Timers that sequence animations must multiply
by `debug.slow` to stay in step. It stretches each animation's duration and delay when it's created; it must
never set `playbackRate`, because WebKit then runs the animation on the main thread (the `waapi-playback-rate`
row), and `?debug=freeze,slow` would report every animation as frozen. A screenshot takes about 0.4s, so real-speed animations are over before the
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

Proven by `npm run test:accel` on iOS 27 WebKit. The rows in `dev-tools/accel-rows.js` are the source of
truth; this table is a summary of them:

| Runs on the GPU | Falls back to the main thread |
|---|---|
| `transform` / `opacity` with a `cubic-bezier()` easing, including overshoot (y > 1) | any `linear(…)` easing with points — this is what Motion compiles a **spring** into |
| CSS transitions | `steps()` easings |
| explicit keyframes, with offsets (`times`) and a cubic-bezier per keyframe | Motion `type: 'spring'`, on a transform string or on independent `x` |
| `iterations: Infinity` / Motion `repeat: Infinity` | a start `delay` (or `transition-delay`) that runs out while the main thread is busy: it doesn't start until the thread is free |
| a stagger held at the start of the keyframes, with no delay | |
| transforms in px, % or em; `scale(x, y)` squash; translate + scale + rotate in one string | |
| opacity keyframes in the same animation as transform, or as a separate animation | |
| `filter: blur()` with a `cubic-bezier()` easing, in the same animation as `transform` or separate | |

Rules this repo follows as a result (tokens and reasons in `src/lib/motion.ts`):

- No springs on element transforms or opacity. "Springy" is a cubic-bezier with overshoot (a y above 1), e.g.
  `popIn`, `riseIn`. Springs are only for JS-driven motion values.
- Animate a full `transform` string (the `tf()` helper) plus `opacity`. Nothing else.
- No `backdrop-filter` on bars, no `layout` / `layoutId` for pills: use one measured element moved by
  `transform`, or a plain CSS colour transition.
- An animated `filter: blur()` is composited, so it is fine on small elements (the kg ⇄ lb label). Keep it
  off large or many elements at once: that cost is GPU fill, which the freeze test does not measure.
- Animated shapes are HTML boxes, not SVG. Motion animates SVG shapes in JS on the main thread.
- Passing the acceleration test isn't always enough. The weight's pencil (an SVG icon) turned and shrank by a CSS
  transition inside a fading `overflow: hidden; clip-path` box. Its row moves during the freeze, yet the card lagged
  on an iPhone and only there. Letting the pencil fade with its box fixed it. If the lag happens only in one state,
  remove the animation that only that state plays before looking anywhere else.
- Long continuous animations (rest bar, swipe settle) are a single native `element.animate()` call.
- Staggers go in the keyframes, not in `delay`: each item's animation starts at once and holds still for its
  turn (`offset`), then moves. A delayed start waits for the main thread, and right after a tap it's busy, so the
  later items start late and skip (the drawer's edit-mode wave, the grip morph).

Motion gotchas that look like performance bugs but are not:

- `AnimatePresence initial={false}` suppresses `initial` on every descendant. Drive hidden → visible through
  `animate` with a mounted/phase flag.
- `whileTap` with a transform string needs an explicit resting `animate={{ transform: 'scale(1)' }}`,
  otherwise the element is released to `none` and can end at `scale(0)`.
- A `times` array in a transition applies to every property it animates. If `transform` has three keyframes
  and `opacity` has two, the opacity fades in, sags back, and snaps at the end. Give each property its own
  transition (`transition={{ transform: {…, times}, opacity: {…} }}`).
- One animation should own a sequence. Handing off between two animations with a timer (jump, then hit)
  leaves a visible pause; put the whole move in one keyframe list and use timers only to cue what reacts.
- An entrance that plays while its screen is still sliding in is lost in that movement. Start it once the
  screen has arrived, or make the screen not slide (`<Screen still>`), and check it in the real flow.

## Loop

1. Reproduce in the simulator and name the animation.
2. Freeze test → compositor or main thread.
3. If main thread: find which property or easing disqualifies it (table above, or a new row in
   `accel-test.html`), change it, re-run the freeze test until it keeps moving.
4. Slow-motion pass to check the result still looks right.
5. `npx tsc -b && npm run build`, then ask the user for one confirmation on the device with `?debug=fps`.

Report what was measured and what was not: "moves during the freeze in the simulator" is verified; "smooth
on the phone" is not until the user confirms it.
