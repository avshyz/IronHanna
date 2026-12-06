// Motion tokens (after Emil Kowalski's standards + Apple's fluid-interface defaults).
// Enter/exit: strong ease-out. On-screen movement: ease-in-out. Sheets/pushes: iOS drawer curve.
import { debug } from './debug'
export const easeOut = [0.23, 1, 0.32, 1] as const
export const easeInOut = [0.77, 0, 0.175, 1] as const
export const easeDrawer = [0.32, 0.72, 0, 1] as const

/** a curve as a CSS / Web Animations easing string */
export const cssEase = (e: readonly number[]) => `cubic-bezier(${e.join(', ')})`
/** the same curves for native Web Animations (`element.animate`) and inline CSS transitions */
export const easeOutCSS = cssEase(easeOut)
export const easeInOutCSS = cssEase(easeInOut)
export const easeDrawerCSS = cssEase(easeDrawer)

/** where an element sits sideways right now, in px — mid-animation included (what's on screen, not what's set) */
export const translateX = (el: Element) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41

/** start `el` `from` px sideways from where layout just put it (plus wherever it was mid-glide) and let it settle */
export function glideX(el: HTMLElement | null | undefined, from: number, timing: KeyframeAnimationOptions = { duration: 320, easing: easeOutCSS }) {
  if (!el) return
  const at = translateX(el)
  el.getAnimations().forEach((a) => a.cancel())
  el.animate([{ transform: `translate3d(${at + from}px, 0, 0)` }, { transform: 'translate3d(0px, 0, 0)' }], timing)
}

// NO SPRINGS on anything the browser can composite. Motion compiles a spring into a `linear(…)` easing,
// and WebKit (every iPhone browser) refuses to hardware-accelerate `linear()` — the animation then runs on
// the main thread, where it stutters with every tap. Verified in the iOS simulator with a frozen main
// thread (dev-tools/accel-test.html): cubic-bezier tweens keep moving, springs stop dead. So "springy"
// motion here is a cubic-bezier with overshoot (y > 1), which WebKit hands to Core Animation.

/** UI state changes (pills, toggles, chevrons): quick start, soft landing, no overshoot */
export const moveUI = { duration: 0.35, ease: easeDrawer } as const
/** release after a drag / fling — only for JS-driven motion values (e.g. the sheet's scrim), never for
 *  element transforms */
export const springGesture = { type: 'spring', duration: 0.5, bounce: 0.32 } as const
/** rare celebration moments only: pops past its size by ~8% and settles */
export const popIn = { duration: 0.5, ease: [0.3, 1.5, 0.5, 1] } as const
/** the onboarding brand rising into the header: thrown, ~4% overshoot, one settle */
export const riseIn = { duration: 0.8, ease: [0.25, 1.35, 0.5, 1] } as const

/** press feedback: fast, subtle */
export const press = { duration: 0.12, ease: easeOut } as const
/** screen push / modal present (full-width, edge-attached → iOS sheet timing) */
export const push = { type: 'tween', ease: easeDrawer, duration: 0.45 } as const
/** small enter (≤300ms) */
export const enter = { duration: 0.26, ease: easeOut } as const

/** stagger delay for item i, capped so long lists never feel slow */
export const stagger = (i: number, step = 0.04, max = 0.24) => Math.min(i * step, max)
/** snap-back after letting go of a drag that didn't commit (sheet, swipe-back): springy, like iOS */
export const dragSnap = { bounceStiffness: 420, bounceDamping: 22 } as const
/** how something that was dragged slides back into place (native Web Animations): a SwipeDismiss card that wasn't
 *  thrown far enough, a reordered list's rows closing a gap */
export const rowSettle = { duration: 320, easing: easeDrawerCSS } as const

/**
 * Full transform string for Motion. With a cubic-bezier (tween) transition the browser runs it on the
 * compositor, off the main thread — as long as the easing isn't a spring (see the note at the top).
 */
const unit = (v: number | string) => (typeof v === 'number' ? `${v}px` : v)
export const tf = (x: number | string = 0, y: number | string = 0, scale = 1, rotate = 0) =>
  `translate3d(${unit(x)}, ${unit(y)}, 0) scale(${scale}) rotate(${rotate}deg)`

/** the user asked for less motion (or ?debug=nomotion): animations jump straight to their end */
export const reducedMotion = () => debug.noMotion || (typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
