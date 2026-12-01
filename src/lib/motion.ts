// Motion tokens (after Emil Kowalski's standards + Apple's fluid-interface defaults).
// Enter/exit: strong ease-out. On-screen movement: ease-in-out. Sheets/pushes: iOS drawer curve.
// Springs are critically damped (bounce 0) unless a drag/fling or a celebration preceded them.
export const easeOut = [0.23, 1, 0.32, 1] as const
export const easeInOut = [0.77, 0, 0.175, 1] as const
export const easeDrawer = [0.32, 0.72, 0, 1] as const

/** UI state changes (pills, numbers, toggles): no overshoot */
export const springUI = { type: 'spring', duration: 0.35, bounce: 0 } as const
/** release after a drag / fling: a little life, because force was applied */
export const springGesture = { type: 'spring', duration: 0.5, bounce: 0.32 } as const
/** rare celebration moments only */
export const springCelebrate = { type: 'spring', duration: 0.6, bounce: 0.35 } as const

/** press feedback: fast, subtle */
export const press = { duration: 0.12, ease: easeOut } as const
/** screen push / modal present (full-width, edge-attached → iOS sheet timing) */
export const push = { type: 'tween', ease: easeDrawer, duration: 0.45 } as const
/** small enter/exit (≤300ms) */
export const enter = { duration: 0.26, ease: easeOut } as const
export const exit = { duration: 0.18, ease: easeOut } as const

/** stagger delay for item i, capped so long lists never feel slow */
export const stagger = (i: number, step = 0.04, max = 0.24) => Math.min(i * step, max)
/** snap-back after letting go of a drag that didn't commit (sheet, swipe-back): springy, like iOS */
export const dragSnap = { bounceStiffness: 420, bounceDamping: 22 } as const
/** swipe-row settle: the bounciest gesture spring — a row is light and flicked often */
export const springRow = { type: 'spring', duration: 0.55, bounce: 0.45 } as const

/**
 * Full transform string for Motion. Animating `transform` (instead of x / y / scale / rotate) lets Motion
 * hand the animation — springs included, via a linear() easing — to the browser's compositor, so it runs
 * at the display's refresh rate on iPhone instead of ~60fps on the JS main thread.
 */
const unit = (v: number | string) => (typeof v === 'number' ? `${v}px` : v)
export const tf = (x: number | string = 0, y: number | string = 0, scale = 1, rotate = 0) =>
  `translate3d(${unit(x)}, ${unit(y)}, 0) scale(${scale}) rotate(${rotate}deg)`
