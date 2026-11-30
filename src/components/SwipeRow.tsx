import { animate, motion, useMotionValue, useTransform } from 'framer-motion'
import { useRef, type ReactNode } from 'react'
import { haptic } from '../lib/haptics'
import { easeOut, springGesture } from '../lib/motion'

const W = 88

/**
 * iOS-style swipe-to-delete row. Tracks the finger 1:1, opens on distance OR a flick,
 * settles with a velocity-seeded spring. Tap (without dragging) calls onTap.
 * Wrap rows in <AnimatePresence initial={false}> so deleted rows collapse out.
 */
export function SwipeRow({ children, onDelete, onTap }: { children: ReactNode; onDelete: () => void; onTap?: () => void }) {
  const x = useMotionValue(0)
  const open = useRef(false)
  const btnOpacity = useTransform(x, [-W, -24, 0], [1, 0.5, 0])

  const settle = (toOpen: boolean, velocity = 0) => {
    if (toOpen !== open.current) haptic('select')
    open.current = toOpen
    animate(x, toOpen ? -W : 0, { ...springGesture, velocity })
  }

  return (
    <motion.div
      className="swipe-row"
      initial={false}
      exit={{ height: 0, opacity: 0, transition: { duration: 0.28, ease: easeOut } }}
    >
      <motion.button
        className="swipe-delete"
        style={{ opacity: btnOpacity }}
        onClick={() => {
          haptic('warning')
          onDelete()
        }}
      >
        Delete
      </motion.button>
      <motion.div
        className="swipe-content"
        style={{ x }}
        drag="x"
        dragConstraints={{ left: -W, right: 0 }}
        dragElastic={{ left: 0.2, right: 0.05 }}
        dragMomentum={false}
        onDragEnd={(_, info) => settle(info.offset.x < -W / 2 || info.velocity.x < -400 ? true : info.velocity.x > 400 ? false : x.get() < -W / 2, info.velocity.x)}
        onTap={() => {
          if (open.current) settle(false)
          else onTap?.()
        }}
      >
        {children}
      </motion.div>
    </motion.div>
  )
}
