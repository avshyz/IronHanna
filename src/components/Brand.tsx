import { motion } from 'framer-motion'
import { easeOut, springCelebrate } from '../lib/motion'

/** The app mark (same as the home-screen icon): a dumbbell. Going from hidden to `shown`, the plates slide in
 *  from the sides and the bar snaps between them. */
export function LogoMark({ size, shown = true }: { size: number; shown?: boolean }) {
  const t = (delay: number) => (shown ? { ...springCelebrate, delay } : { duration: 0 })
  const slide = (x: number) => (shown ? { opacity: 1, x: 0 } : { opacity: 0, x })
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden style={{ flex: 'none', overflow: 'visible' }}>
      <motion.rect width="512" height="512" rx="112" fill="#1c1c1e" initial={false} animate={shown ? { scale: 1, opacity: 1 } : { scale: 0.9, opacity: 0 }} transition={t(0)} style={{ originX: 0.5, originY: 0.5 }} />
      <g fill="#d4ff3a">
        <motion.rect x="96" y="176" width="44" height="160" rx="14" initial={false} animate={slide(-60)} transition={t(0.15)} />
        <motion.rect x="146" y="208" width="34" height="96" rx="12" initial={false} animate={slide(-40)} transition={t(0.22)} />
        <motion.rect x="372" y="176" width="44" height="160" rx="14" initial={false} animate={slide(60)} transition={t(0.15)} />
        <motion.rect x="332" y="208" width="34" height="96" rx="12" initial={false} animate={slide(40)} transition={t(0.22)} />
        {/* the bar opens out from the middle by growing its own x/width (a reveal, not a scale from 0 —
            and SVG attributes animate reliably in Safari, unlike clip-path on SVG shapes) */}
        <motion.rect
          y="242"
          height="28"
          rx="10"
          initial={false}
          animate={shown ? { attrX: 180, width: 152 } : { attrX: 246, width: 20 }}
          transition={shown ? { duration: 0.35, ease: easeOut, delay: 0.32 } : { duration: 0 }}
        />
      </g>
    </svg>
  )
}
