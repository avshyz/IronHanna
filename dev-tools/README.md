# dev-tools

Diagnostic pages, served only by the dev server (`npm run dev`) — not part of the production build.

- `accel-test.html` — which kinds of animation does this browser run on the compositor? The page freezes its
  own main thread; rows that keep moving are GPU-driven. This is how we found that WebKit (every iPhone
  browser) does not accelerate Motion springs (they compile to a `linear(…)` easing).
- `accel-rows.js` — the rows of that page: one per animation technique, each marked `gpu` or `main`. Add a row
  when you use a technique that has none.
- `check-accel.mjs` — `npm run test:accel`: runs the page in the booted iOS simulator and checks every row
  against its mark from two screenshots taken during the freeze. Run it after adding or changing an animation.
- `port.mjs` — the ports the test servers use (e2e, PWA, Storybook, acceleration): fixed per checkout and different from
  other checkouts', so two worktrees' runs never share, reuse or stop each other's server.
- `fps-test.html` — a control page with no app code and a frame meter, to tell app jank from browser jank
  (a tap in iOS Safari costs one long frame on any page).

In the app itself: `?debug=fps` (frame meter), `?debug=freeze` (block the main thread for 3s after each tap),
`?debug=slow` (animations 5× slower, for reviewing motion frame by frame),
`?debug=nosound,nohaptic,nomotion,notouch`.

The full method is written up as a skill: `.claude/skills/ios-animation-perf/SKILL.md`.
