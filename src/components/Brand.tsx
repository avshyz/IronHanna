import { motion } from 'framer-motion'
import { easeOut } from '../lib/motion'

// The home-screen icon's geometry, on its 512 grid.
// Plates in loading order — inner left, inner right, outer left, outer right (left, right, left, right):
// [x, y, width, height, radius, slide-in offset from beyond the bar's end]
const PLATES: [number, number, number, number, number, number][] = [
  [146, 208, 34, 96, 12, -84],
  [332, 208, 34, 96, 12, 84],
  [96, 176, 44, 160, 14, -68],
  [372, 176, 44, 160, 14, 68],
]
// the handle runs the full width behind the plates (in the icon only its middle shows)
const BAR = [96, 242, 320, 28, 10] as const

const BAR_AT = 0.1 // s — the handle appears first…
const PLATES_AT = 0.36 // …then the plates go on, one after the other
const PLATE_GAP = 0.075
/** a plate slides on fast and stops with a small knock (~3% past, then back) */
const slideOn = [0.3, 1.3, 0.5, 1] as const

/**
 * The app mark (same as the home-screen icon): a dumbbell. Going from hidden to `shown`, the handle appears
 * and the plates are slid onto it — left, right, left, right — like loading a bar.
 * Built from plain boxes, not SVG: Motion can only animate SVG shapes in JS on the main thread, while HTML
 * boxes with transform/opacity + cubic-bezier easing run on the compositor (smooth on iPhone).
 */
export function LogoMark({ size, shown = true }: { size: number; shown?: boolean }) {
  const u = size / 512
  const box = (x: number, y: number, w: number, h: number, r: number) =>
    ({ position: 'absolute', left: x * u, top: y * u, width: w * u, height: h * u, borderRadius: r * u, background: '#d4ff3a' }) as const
  const off = { duration: 0 }
  return (
    <span aria-hidden style={{ position: 'relative', display: 'block', width: size, height: size, flex: 'none' }}>
      <motion.span
        style={{ position: 'absolute', inset: 0, borderRadius: 112 * u, background: '#1c1c1e' }}
        initial={false}
        animate={shown ? { opacity: 1, transform: 'scale(1)' } : { opacity: 0, transform: 'scale(0.9)' }}
        transition={shown ? { duration: 0.3, ease: easeOut } : off}
      />
      {/* the handle: opens out from the middle, under where the plates will sit */}
      <motion.span
        style={box(...BAR)}
        initial={false}
        animate={shown ? { opacity: 1, transform: 'scaleX(1)' } : { opacity: 0, transform: 'scaleX(0.2)' }}
        transition={shown ? { duration: 0.3, ease: easeOut, delay: BAR_AT } : off}
      />
      {PLATES.map(([x, y, w, h, r, from], i) => {
        const delay = PLATES_AT + i * PLATE_GAP
        return (
          <motion.span
            key={i}
            style={box(x, y, w, h, r)}
            initial={false}
            animate={shown ? { opacity: 1, transform: 'translate3d(0px, 0, 0)' } : { opacity: 0, transform: `translate3d(${from * u}px, 0, 0)` }}
            transition={shown ? { transform: { duration: 0.34, ease: slideOn, delay }, opacity: { duration: 0.1, ease: easeOut, delay } } : off}
          />
        )
      })}
    </span>
  )
}
