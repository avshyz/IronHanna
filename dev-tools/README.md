# dev-tools

Diagnostic pages, served only by the dev server (`npm run dev`) — not part of the production build.

- `accel-test.html` — which kinds of animation does this browser run on the compositor? The page freezes its
  own main thread; rows that keep moving are GPU-driven. This is how we found that WebKit (every iPhone
  browser) does not accelerate Motion springs (they compile to a `linear(…)` easing).
- `fps-test.html` — a control page with no app code and a frame meter, to tell app jank from browser jank
  (a tap in iOS Safari costs one long frame on any page).

In the app itself: `?debug=fps` (frame meter), `?debug=freeze` (block the main thread for 3s after each tap),
`?debug=slow` (animations 5× slower, for reviewing motion frame by frame),
`?debug=nosound,nohaptic,nomotion,notouch`.

The full method is written up as a skill: `.claude/skills/ios-animation-perf/SKILL.md`.
