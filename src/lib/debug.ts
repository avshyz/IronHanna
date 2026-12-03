// Field-debug switches for hunting jank on a real phone, e.g. ?debug=fps or ?debug=nohaptic,nosound,nomotion
// Only read from the address — never remembered — so a normal visit is always the real app.
const read = () => {
  try {
    sessionStorage.removeItem('ironhanna:debug') // clean up the old sticky version
    const q = new URLSearchParams(location.search).get('debug') ?? ''
    return q.split(',').map((s) => s.trim()).filter(Boolean)
  } catch {
    return []
  }
}
const flags = new Set(typeof window === 'undefined' ? [] : read())
export const debug = {
  noHaptic: flags.has('nohaptic'),
  noSound: flags.has('nosound'),
  noMotion: flags.has('nomotion'),
  fps: flags.has('fps'),
  noTouch: flags.has('notouch'),
  freeze: flags.has('freeze'),
  /** ?debug=peek — the gesture hints play every time, even after they've been learned (Home's swipe, the wheels' bob, the drawer's edit-mode wave) */
  peek: flags.has('peek'),
  /** ?debug=update — the "New version" toast shows (as if an update were waiting) */
  update: flags.has('update'),
  /** ?debug=oursheet — every sheet is our own hand-built one (UI's Sheet) instead of Silk's, to compare the two */
  ourSheet: flags.has('oursheet'),
  /** time stretch for animations: 5 with ?debug=slow, otherwise 1 */
  slow: flags.has('slow') ? 5 : 1,
  any: flags.size > 0,
  list: [...flags],
}

// ?debug=freeze — blocks the main thread for 3s shortly after every click. Whatever keeps moving during
// the freeze is running on the compositor; whatever stops is main-thread. (How the spring problem was found.)
// A marker shows the state, so a screenshot proves whether the thread was blocked when it was taken.
if (debug.freeze && typeof window !== 'undefined') {
  const mark = document.createElement('div')
  mark.style.cssText = 'position:fixed;left:8px;top:calc(env(safe-area-inset-top,0px) + 2px);z-index:99999;font:600 10px/1 ui-monospace,monospace;padding:3px 6px;border-radius:6px;background:#30d158;color:#000;pointer-events:none'
  mark.textContent = 'idle'
  addEventListener('DOMContentLoaded', () => document.body.appendChild(mark))
  if (document.body) document.body.appendChild(mark)
  let n = 0
  // the haptics switch's clicks aren't taps (lib/haptics imports this file, so load it lazily)
  let isHapticSwitch = (_: EventTarget | null) => false
  import('./haptics').then((m) => (isHapticSwitch = m.isHapticSwitch))
  window.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted || isHapticSwitch(e.target)) return
      const id = ++n
      mark.textContent = `FREEZING #${id}`
      mark.style.background = '#ff375f'
      setTimeout(() => {
        const end = performance.now() + 3000
        while (performance.now() < end) {
          /* busy */
        }
        mark.textContent = `thawed #${id}`
        mark.style.background = '#30d158'
      }, 120)
    },
    true,
  )
}

// ?debug=slow — every native (Web Animations) animation plays 5x slower, for reviewing motion frame by
// frame. Timers that sequence animations should multiply by `debug.slow` to stay in step.
// It stretches the duration and delay it's created with — not `playbackRate`: WebKit runs an animation whose
// playbackRate changes on the main thread (see the acceleration test), which would make ?debug=freeze lie.
if (debug.slow > 1 && typeof Element !== 'undefined') {
  const orig = Element.prototype.animate
  Element.prototype.animate = function (this: Element, keyframes: Parameters<typeof orig>[0], options?: Parameters<typeof orig>[1]) {
    const k = debug.slow
    const o = typeof options === 'number' ? { duration: options * k } : { ...options }
    if (typeof options === 'object') {
      if (typeof o.duration === 'number') o.duration *= k
      if (o.delay) o.delay *= k
      if (o.endDelay) o.endDelay *= k
    }
    return orig.call(this, keyframes, o)
  }
}
