---
name: emil-kowalski-motion
description: Emil Kowalski's motion principles (restraint, speed, purposeful motion; Sonner and Vaul) applied to IronHanna. Use when adding, tuning or reviewing an animation or gesture here — deciding whether something should animate at all, how fast, with which easing, how a stagger or a first-time hint should behave — and when the user asks to "consult Emil" or "Kowalski".
---

# Emil Kowalski's motion principles, for IronHanna

Emil's question is "should this animate?" before "how". His full notes are in `emil-kowalski.md` next to this
file; read them for the reasoning and the Sonner / Vaul details. This page is how they apply in this app.

## Decide whether it animates: how often it happens

| How often | Here, for example | Motion |
|---|---|---|
| Many times a workout | stepping a wheel, Next, starting rest | fast and small (under ~250ms), or none |
| Now and then | opening a drawer, entering edit mode, swapping an exercise | subtle, under ~300ms per move |
| Once, to teach | Home's swipe peek, the wheels' bob, the drawer's edit-mode wave | delight is welcome — and it stops once you've learned it (`swipeLearned`, `wheelLearned`, `drawerSwipeLearned` in `src/store.ts`) |
| From the keyboard | Escape, arrow keys on a wheel | don't animate the keypress itself |

## How it moves

- **Fast.** A UI move stays under 300ms; 180–250ms feels more responsive than 400ms. Sheets are the exception:
  they match iOS's own (`easeDrawer`, the Vaul curve, ~0.35–0.5s).
- **Custom easing, never `ease`.** Use the tokens in `src/lib/motion.ts`: `easeOut` for things arriving,
  `easeInOut` for things moving from one place to another, `easeDrawer` for sheets and settling rows.
- **"Spring" means a cubic-bezier with overshoot here** (`--ease-pop`, a y above 1). Emil reaches for springs on
  interactive elements; in iOS WebKit a spring runs on the main thread (rule 7 in `CLAUDE.md`), so keep the
  feel and use the curve.
- **Never from nothing.** Don't grow from `scale(0)`; start at 0.8–0.9 with opacity.
- **Interruptible.** A state that can flip back mid-way (edit ⇄ view, open ⇄ closed) is a CSS transition on a
  class, which retargets smoothly. One-shot sequences are a single `element.animate()`.
- **Origin-aware.** Things grow from where they come from (a tab on a card's edge, an action under a finger).

## Staggers and waves

- Keep each item's motion short compared with the whole run, so the eye follows one moving front down the list
  instead of seeing everything move at once. The drawer's wave: ~650ms per row, 80ms apart, open only a little.
- Small steps between items: 15–30ms for a morph, 50–80ms for a wave. Cap how many items get a delay, and write
  it into the keyframes, not `delay` (see the `ios-animation-perf` skill).
- Leaving can be quicker than arriving (half the stagger, or none).

## Gestures

- Decide by velocity, not only distance: a quick short flick should count (`SwipeRow`, the wheels).
- Capture the pointer for a drag so it keeps tracking past the element's edge.
- Follow the finger with native scrolling where possible (see the `ios-animation-perf` skill: it stays smooth in
  Low Power Mode).
- One thing open at a time, and a tap elsewhere closes it, as in iOS's lists.

## Before you call it done

Run the checks in the `ios-animation-perf` skill: a row in `dev-tools/accel-rows.js` for any new technique,
`npm run test:accel`, and a look in the simulator in slow motion. Respect Reduce Motion: hints don't play, and
moves become instant.
