// One row per animation TECHNIQUE the app uses or might reach for — not one per animation.
// Shared by the page (accel-test.html, which runs them) and the test (check-accel.mjs, which knows what to
// expect of each): keep them in the order they should appear, and give every new technique a row here.
//
//   expect: 'gpu'  — must keep moving while the main thread is frozen (it runs on the compositor)
//   expect: 'main' — known to run on the main thread in WebKit; listed so nobody reaches for it by accident
//   motion: true   — needs Motion; `run` gets the framer-motion module as its second argument

/** every row travels this far, in this long */
export const D = 16000
export const DIST = 268

const cubic = 'cubic-bezier(0.4, 0, 0.6, 1)'
const at = (x, rest = '') => `translate3d(${x}px, 0px, 0)${rest}`
const from = at(0)
const to = at(DIST)
const waapi = (extra = {}) => ({ duration: D, easing: cubic, fill: 'both', ...extra })

export const rows = [
  // --- controls: these two prove the run itself is valid
  {
    id: 'js-raf',
    label: 'JS requestAnimationFrame (control: must freeze)',
    expect: 'main',
    run: (box) => {
      const t0 = performance.now()
      const tick = (t) => {
        box.style.transform = at(Math.min(1, (t - t0) / D) * DIST)
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    },
  },
  { id: 'waapi-cubic', label: 'WAAPI cubic-bezier, px (control: must move)', expect: 'gpu', run: (box) => box.animate({ transform: [from, to] }, waapi()) },

  // --- easings
  { id: 'waapi-linear-fn', label: 'WAAPI linear(…) easing — what Motion turns a spring into', expect: 'main', run: (box) => box.animate({ transform: [from, to] }, waapi({ easing: 'linear(0, 0.3 30%, 0.7 70%, 1)' })) },
  { id: 'waapi-steps', label: 'WAAPI steps(40)', expect: 'main', run: (box) => box.animate({ transform: [from, to] }, waapi({ easing: 'steps(40)' })) },
  { id: 'waapi-overshoot', label: 'WAAPI cubic-bezier with overshoot (y > 1) — our "springy"', expect: 'gpu', run: (box) => box.animate({ transform: [from, to] }, waapi({ easing: 'cubic-bezier(0.34, 1.3, 0.64, 1)' })) },

  // --- keyframes
  { id: 'waapi-keyframes', label: 'WAAPI 20 explicit keyframes', expect: 'gpu', run: (box) => box.animate({ transform: Array.from({ length: 21 }, (_, i) => at((i / 20) * DIST)) }, waapi({ easing: 'linear' })) },
  {
    id: 'waapi-offsets-easings',
    label: 'WAAPI keyframes with offsets + a cubic-bezier per keyframe',
    expect: 'gpu',
    run: (box) =>
      box.animate(
        [
          { transform: from, easing: 'cubic-bezier(0.42, 0, 1, 1)' },
          { transform: at(DIST * 0.3), offset: 0.3, easing: 'cubic-bezier(0, 0, 0.58, 1)' },
          { transform: to },
        ],
        { duration: D, fill: 'both' },
      ),
  },
  { id: 'waapi-infinite', label: 'WAAPI iterations: Infinity', expect: 'gpu', run: (box) => box.animate({ transform: [from, to] }, { duration: 9000, easing: cubic, iterations: Infinity }) },

  // --- what gets animated
  { id: 'css-transition', label: 'CSS transition, cubic-bezier', expect: 'gpu', run: (box) => { box.style.transition = `transform ${D}ms ${cubic}`; box.getBoundingClientRect(); box.style.transform = to } },
  {
    id: 'css-transition-opacity-scale',
    label: 'CSS transition, transform + scale and opacity together, by a class flip (the sync pill’s states cross-fading)',
    expect: 'gpu',
    run: (box) => {
      box.style.transition = `transform ${D}ms ${cubic}, opacity ${D}ms ${cubic}`
      box.getBoundingClientRect()
      box.style.transform = `${to} scale(0.85)`
      box.style.opacity = '0.4'
    },
  },
  {
    id: 'css-transition-rotate-overshoot',
    label: 'CSS transition, rotate + scale and opacity by a class flip, overshooting cubic-bezier (the hold button’s faces, MorphLabel’s icons)',
    expect: 'gpu',
    run: (box) => {
      box.style.transition = `transform ${D}ms cubic-bezier(0.34, 1.4, 0.64, 1), opacity ${D}ms ${cubic}`
      box.getBoundingClientRect()
      box.style.transform = at(DIST, ' rotate(90deg) scale(0.6)')
      box.style.opacity = '0.4'
    },
  },
  {
    id: 'css-transition-calc',
    label: 'CSS transition, translate calc(% − px) (the drawer’s main button turning into Done)',
    expect: 'gpu',
    run: (box) => {
      box.style.transition = `transform ${D}ms ${cubic}`
      box.getBoundingClientRect()
      box.style.transform = `translate3d(calc(${(DIST / 12) * 100 + 100}% - 12px), 0, 0)`
    },
  },
  {
    id: 'css-keyframes-calc-var',
    label: 'CSS @keyframes, translate calc(var − var) (onboarding’s brand rising into Home’s title)',
    expect: 'gpu',
    run: (box) => {
      const style = document.createElement('style')
      style.textContent = `@keyframes accel-calc-var { from { transform: translate3d(calc(var(--accel-a) - var(--accel-b)), 0, 0); } }`
      document.head.append(style)
      box.style.setProperty('--accel-a', `${DIST * 2}px`)
      box.style.setProperty('--accel-b', `${DIST * 2}px`)
      // (a keyframe for the start only: it travels from there to the box's own transform)
      box.style.transform = to
      box.style.animation = `accel-calc-var ${D}ms ${cubic} both`
    },
  },
  {
    id: 'css-transition-pseudo',
    label: 'CSS transition, transform + opacity on a ::after (the workout name’s underline drawing in)',
    expect: 'gpu',
    run: (box) => {
      const style = document.createElement('style')
      style.textContent = `.box.accel-pseudo { background: transparent; }
        .box.accel-pseudo::after { content: ''; position: absolute; inset: 0; border-radius: inherit; background: #d4ff3a; opacity: 0.6; transition: transform ${D}ms ${cubic}, opacity ${D}ms ${cubic}; }
        .box.accel-pseudo.go::after { transform: ${to}; opacity: 1; }`
      document.head.append(style)
      box.classList.add('accel-pseudo')
      box.getBoundingClientRect()
      box.classList.add('go')
    },
  },
  {
    id: 'css-transition-scaley-clip-child',
    label: 'CSS transition, translate + scaleY on a rounded overflow:hidden box, its child scaling sideways inside it (the progress bar’s piece thickening under the finger, its fill growing in it)',
    expect: 'gpu',
    run: (box) => {
      box.style.overflow = 'hidden'
      box.innerHTML = '<div style="position: absolute; inset: 0; border-radius: inherit; background: #fff; transform-origin: left center"></div>'
      box.firstElementChild.animate({ transform: ['scaleX(0)', 'scaleX(1)'] }, waapi())
      box.style.transition = `transform ${D}ms ${cubic}`
      box.getBoundingClientRect()
      box.style.transform = at(DIST, ' scaleY(1.5)')
    },
  },
  {
    id: 'css-keyframes-opacity-forwards',
    label: 'CSS @keyframes, transform + opacity, to-only, forwards (a filter chip leaving the row)',
    expect: 'gpu',
    run: (box) => {
      const style = document.createElement('style')
      style.textContent = `@keyframes accel-leave { to { transform: ${to} scale(0.6); opacity: 0.4; } }`
      document.head.append(style)
      box.style.animation = `accel-leave ${D}ms ${cubic} forwards`
    },
  },
  {
    id: 'css-keyframes-rotate-infinite',
    label: 'CSS @keyframes, rotate, infinite, cubic-bezier (the logo’s signing-in spinner)',
    expect: 'gpu',
    run: (box) => {
      const style = document.createElement('style')
      style.textContent = `@keyframes accel-spin { from { transform: ${at(0, ' rotate(0deg)')}; } to { transform: ${at(DIST, ' rotate(180deg)')}; } }`
      document.head.append(style)
      box.style.animation = `accel-spin ${D}ms cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite`
    },
  },
  { id: 'waapi-percent', label: 'WAAPI translate in %', expect: 'gpu', run: (box) => box.animate({ transform: ['translate3d(0%, 0, 0)', `translate3d(${(DIST / 12) * 100}%, 0, 0)`] }, waapi()) },
  { id: 'waapi-em', label: 'WAAPI translate in em', expect: 'gpu', run: (box) => box.animate({ transform: ['translate3d(0em, 0, 0)', `translate3d(${DIST / 10}em, 0, 0)`] }, waapi()) },
  { id: 'waapi-tsr', label: 'WAAPI translate3d + scale + rotate in one string', expect: 'gpu', run: (box) => box.animate({ transform: [at(0, ' scale(1) rotate(0deg)'), at(DIST, ' scale(1) rotate(0deg)')] }, waapi()) },
  { id: 'waapi-squash', label: 'WAAPI translate + scale(x, y) squash', expect: 'gpu', run: (box) => box.animate({ transform: [at(0, ' scale(1, 1)'), at(DIST, ' scale(1.3, 0.7)')] }, waapi()) },
  {
    id: 'waapi-opacity-separate',
    label: 'WAAPI transform + a separate opacity animation',
    expect: 'gpu',
    run: (box) => {
      box.animate({ transform: [from, to] }, waapi())
      box.animate({ opacity: [0.4, 1] }, waapi())
    },
  },
  {
    id: 'waapi-opacity-keyframes',
    label: 'WAAPI transform + opacity keyframes with offsets in one animation',
    expect: 'gpu',
    run: (box) =>
      box.animate(
        [
          { transform: from, opacity: 1 },
          { transform: at(DIST * 0.5), opacity: 1, offset: 0.5 },
          { transform: to, opacity: 0.4 },
        ],
        waapi(),
      ),
  },
  {
    id: 'css-radius',
    label: 'CSS transition on transform + border-radius together (the app receding behind a page sheet)',
    expect: 'gpu',
    run: (box) => {
      box.style.overflow = 'hidden'
      box.style.transition = `transform ${D}ms ${cubic}, border-radius ${D}ms ${cubic}`
      box.getBoundingClientRect()
      box.style.transform = to
      box.style.borderRadius = '24px'
    },
  },
  {
    id: 'css-width',
    label: 'CSS transition on width (the chip pill’s resize — layout, so main thread)',
    expect: 'main',
    run: (box) => {
      box.style.transition = `width ${D}ms ${cubic}`
      box.getBoundingClientRect()
      box.style.width = `${DIST}px`
    },
  },
  {
    id: 'waapi-snap-scroller',
    label: 'WAAPI transform on a scroll-snap scroller itself (the wheels’ hint bobs the drum, not its rows)',
    expect: 'gpu',
    run: (box) => {
      box.style.overflowY = 'auto'
      box.style.scrollSnapType = 'y mandatory'
      box.innerHTML = '<div style="height: 16px; scroll-snap-align: center"></div>'.repeat(4)
      box.animate({ transform: [from, to] }, waapi())
    },
  },
  {
    id: 'waapi-in-scroller',
    label: 'WAAPI transform on the content of a sideways scroller, snapping off (the drawer rows’ swipe wave)',
    expect: 'gpu',
    run: (box) => {
      const scroller = document.createElement('div')
      scroller.style.cssText = 'overflow-x: auto; scroll-snap-type: none; width: 100%; height: 100%'
      box.replaceWith(scroller)
      scroller.append(box)
      box.animate({ transform: [from, to] }, waapi())
    },
  },
  {
    id: 'waapi-delay-during-freeze',
    label: 'WAAPI with a delay that runs out while the main thread is busy (a stagger’s late rows) — never starts',
    expect: 'main',
    run: (box) => box.animate({ transform: [from, to] }, waapi({ delay: 2500 })),
  },
  {
    id: 'waapi-stagger-in-keyframes',
    label: 'WAAPI with no delay, the stagger held at the start of its keyframes instead (the drawer’s wave)',
    expect: 'gpu',
    run: (box) => box.animate([{ transform: from, offset: 0 }, { transform: from, offset: 0.15 }, { transform: to }], waapi({ easing: 'linear' })),
  },
  {
    id: 'waapi-rotate-in-clip',
    label: 'WAAPI rotate inside an overflow:hidden clip, the wait held in 30 linear keyframes (the week ring’s fill, and the hold timer’s)',
    expect: 'gpu',
    run: (box) => {
      box.parentElement.style.overflow = 'hidden'
      const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
      const hold = 0.1
      const n = 30
      box.animate(
        [
          { transform: at(0, ' rotate(0deg)'), offset: 0 },
          { transform: at(0, ' rotate(0deg)'), offset: hold },
          ...Array.from({ length: n }, (_, i) => {
            const p = (i + 1) / n
            return { transform: at(ease(p) * DIST, ` rotate(${ease(p) * 180}deg)`), offset: hold + (1 - hold) * p }
          }),
        ],
        waapi({ easing: 'linear' }),
      )
    },
  },
  {
    id: 'css-transition-rotate-in-clip-path-fading',
    label: 'CSS transition rotate + scale inside a fading overflow:hidden + clip-path parent (the weight’s pencil’s old turn: GPU, yet it lagged on a phone)',
    expect: 'gpu',
    run: (box) => {
      const p = box.parentElement
      p.style.cssText += `overflow: hidden; clip-path: inset(0); transition: opacity ${D}ms ${cubic}`
      box.innerHTML = '<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>'
      box.style.transition = `transform ${D}ms ${cubic}`
      box.getBoundingClientRect()
      p.style.opacity = '0.6'
      box.style.transform = at(DIST, ' rotate(90deg) scale(0.6)')
    },
  },
  {
    id: 'waapi-playback-rate',
    label: 'WAAPI with playbackRate changed after it starts (so ?debug=slow stretches durations instead)',
    expect: 'main',
    run: (box) => {
      const a = box.animate({ transform: [from, to] }, waapi({ duration: D / 5 }))
      a.playbackRate = 0.2
    },
  },
  { id: 'waapi-blur-same', label: 'WAAPI transform + filter blur in one animation', expect: 'gpu', run: (box) => box.animate({ transform: [from, to], filter: ['blur(0px)', 'blur(3px)'] }, waapi()) },
  {
    id: 'waapi-blur-separate',
    label: 'WAAPI transform + a separate filter blur animation',
    expect: 'gpu',
    run: (box) => {
      box.animate({ transform: [from, to] }, waapi())
      box.animate({ filter: ['blur(0px)', 'blur(3px)'] }, waapi())
    },
  },

  // --- Silk (the sheet library in the Silk POC): on WebKit it bakes its spring into ~60 evenly spaced keyframes
  //     with a linear easing, and animates each Outlet's properties together — the receding app's transform
  //     and corner radius in one animation
  {
    id: 'silk-keyframes-radius',
    label: 'WAAPI 60 linear keyframes, transform + border-radius in one animation (Silk Outlet)',
    expect: 'gpu',
    run: (box) => {
      const n = 60
      const ease = (t) => 1 - Math.pow(1 - t, 3)
      box.animate(
        Array.from({ length: n + 1 }, (_, i) => ({ transform: at(ease(i / n) * DIST), borderRadius: `${ease(i / n) * 12}px` })),
        waapi({ easing: 'linear' }),
      )
    },
  },

  // --- Motion (what our components actually call)
  { id: 'motion-tween', motion: true, label: 'Motion tween (cubic-bezier), transform string', expect: 'gpu', run: (box, fm) => fm.animate(box, { transform: [from, to] }, { duration: D / 1000, ease: [0.4, 0, 0.6, 1] }) },
  {
    id: 'motion-em-opacity',
    motion: true,
    label: 'Motion tween, translate in em + opacity together (the rolling numbers)',
    expect: 'gpu',
    run: (box, fm) => fm.animate(box, { transform: ['translate3d(0em, 0, 0)', `translate3d(${DIST / 10}em, 0, 0)`], opacity: [1, 0.4] }, { duration: D / 1000, ease: [0.23, 1, 0.32, 1] }),
  },
  { id: 'motion-spring', motion: true, label: 'Motion spring, transform string', expect: 'main', run: (box, fm) => fm.animate(box, { transform: [from, to] }, { type: 'spring', duration: D / 1000, bounce: 0 }) },
  { id: 'motion-x-tween', motion: true, label: 'Motion independent x, tween', expect: 'gpu', run: (box, fm) => fm.animate(box, { x: DIST }, { duration: D / 1000, ease: [0.4, 0, 0.6, 1] }) },
  { id: 'motion-x-spring', motion: true, label: 'Motion independent x, spring', expect: 'main', run: (box, fm) => fm.animate(box, { x: DIST }, { type: 'spring', duration: D / 1000, bounce: 0 }) },
  {
    id: 'motion-size',
    motion: true,
    label: 'Motion size animation (width/height — the list rows’ collapse; layout, so main thread)',
    expect: 'main',
    run: (box, fm) => fm.animate(box, { width: [12, DIST] }, { duration: D / 1000, ease: [0.4, 0, 0.6, 1] }),
  },
  {
    id: 'motion-keyframes-times',
    motion: true,
    label: 'Motion keyframes + times + an ease per segment (the streak splash)',
    expect: 'gpu',
    run: (box, fm) => fm.animate(box, { transform: [from, at(DIST * 0.3), to] }, { duration: D / 1000, times: [0, 0.3, 1], ease: ['easeIn', 'easeOut'] }),
  },
  { id: 'motion-repeat', motion: true, label: 'Motion repeat: Infinity (the flame’s flicker)', expect: 'gpu', run: (box, fm) => fm.animate(box, { transform: [from, to] }, { duration: 9, ease: 'easeInOut', repeat: Infinity }) },
  {
    id: 'motion-repeat-pulse',
    motion: true,
    label: 'Motion repeat: Infinity + start delay, transform + opacity keyframes (the glow’s pulse)',
    expect: 'gpu',
    run: (box, fm) =>
      fm.animate(box, { transform: [at(0, ' scale(1)'), at(DIST * 0.5, ' scale(1.2)'), at(DIST, ' scale(1)')], opacity: [0.8, 1, 0.6] }, { duration: 9, ease: 'easeInOut', repeat: Infinity, delay: 0.12 }),
  },
]
