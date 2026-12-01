import { motion } from 'framer-motion'
import { easeOut, popIn } from '../lib/motion'

// the home-screen icon's geometry, on its 512 grid: [x, y, width, height, radius, slide-in offset]
const PLATES: [number, number, number, number, number, number, number][] = [
  [96, 176, 44, 160, 14, -60, 0.15],
  [146, 208, 34, 96, 12, -40, 0.22],
  [372, 176, 44, 160, 14, 60, 0.15],
  [332, 208, 34, 96, 12, 40, 0.22],
]

/**
 * The app mark (same as the home-screen icon): a dumbbell. Going from hidden to `shown`, the plates slide in
 * from the sides and the bar opens between them.
 * Built from plain boxes, not SVG: Motion can only animate SVG shapes in JS on the main thread, while HTML
 * boxes with transform/opacity + cubic-bezier easing run on the compositor (smooth on iPhone).
 */
export function LogoMark({ size, shown = true }: { size: number; shown?: boolean }) {
  const u = size / 512
  const t = (delay: number) => (shown ? { ...popIn, delay } : { duration: 0 })
  const box = (x: number, y: number, w: number, h: number, r: number) =>
    ({ position: 'absolute', left: x * u, top: y * u, width: w * u, height: h * u, borderRadius: r * u, background: '#d4ff3a' }) as const
  return (
    <span aria-hidden style={{ position: 'relative', display: 'block', width: size, height: size, flex: 'none' }}>
      <motion.span
        style={{ position: 'absolute', inset: 0, borderRadius: 112 * u, background: '#1c1c1e' }}
        initial={false}
        animate={shown ? { opacity: 1, transform: 'scale(1)' } : { opacity: 0, transform: 'scale(0.9)' }}
        transition={t(0)}
      />
      {PLATES.map(([x, y, w, h, r, from, delay], i) => (
        <motion.span
          key={i}
          style={box(x, y, w, h, r)}
          initial={false}
          animate={shown ? { opacity: 1, transform: 'translate3d(0px, 0, 0)' } : { opacity: 0, transform: `translate3d(${from * u}px, 0, 0)` }}
          transition={t(delay)}
        />
      ))}
      {/* the bar opens out from the middle */}
      <motion.span
        style={box(180, 242, 152, 28, 10)}
        initial={false}
        animate={{ transform: shown ? 'scaleX(1)' : 'scaleX(0.13)', opacity: shown ? 1 : 0 }}
        transition={shown ? { duration: 0.35, ease: easeOut, delay: 0.32 } : { duration: 0 }}
      />
    </span>
  )
}
