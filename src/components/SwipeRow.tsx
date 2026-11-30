import { animate, motion, useMotionValue, useTransform } from 'framer-motion'
import { useRef, type ReactNode } from 'react'
import { haptic } from '../lib/haptics'
import { easeOut, springGesture } from '../lib/motion'

const W = 96

export interface SwipeAction {
  label: string
  icon?: ReactNode
  tone: 'danger' | 'accent'
  onPress: () => void
}

type Side = 'leading' | 'trailing' | null

/**
 * iOS-style swipe row. Swipe left reveals the trailing action, swipe right the leading one.
 * Tracks the finger 1:1, opens on distance OR a flick, settles with a velocity-seeded spring.
 * Tap (without dragging) calls onTap. Wrap rows in <AnimatePresence initial={false}> so removed rows collapse out.
 * `onDelete` is shorthand for a trailing red Delete action.
 */
export function SwipeRow({
  children,
  onTap,
  onDelete,
  leading,
  trailing,
}: {
  children: ReactNode
  onTap?: () => void
  onDelete?: () => void
  leading?: SwipeAction
  trailing?: SwipeAction
}) {
  const trail: SwipeAction | undefined = trailing ?? (onDelete ? { label: 'Delete', tone: 'danger', onPress: onDelete } : undefined)
  const x = useMotionValue(0)
  const open = useRef<Side>(null)
  const trailOpacity = useTransform(x, [-W, -24, 0], [1, 0.5, 0])
  const leadOpacity = useTransform(x, [0, 24, W], [0, 0.5, 1])

  const settle = (side: Side, velocity = 0) => {
    if (side !== open.current && side) haptic('select')
    open.current = side
    animate(x, side === 'trailing' ? -W : side === 'leading' ? W : 0, { ...springGesture, velocity })
  }

  const pick = (offset: number, velocity: number): Side => {
    // a flick back toward the middle closes whatever is open
    if (open.current === 'trailing' && velocity > 400) return null
    if (open.current === 'leading' && velocity < -400) return null
    if (trail && (offset < -W / 2 || velocity < -400)) return 'trailing'
    if (leading && (offset > W / 2 || velocity > 400)) return 'leading'
    return null
  }

  const actionButton = (a: SwipeAction, side: 'leading' | 'trailing') => (
    <motion.button
      className={`swipe-action ${side} ${a.tone}`}
      style={{ opacity: side === 'trailing' ? trailOpacity : leadOpacity }}
      onClick={() => {
        haptic(a.tone === 'danger' ? 'warning' : 'select')
        settle(null)
        a.onPress()
      }}
    >
      {a.icon}
      {a.label}
    </motion.button>
  )

  return (
    <motion.div className="swipe-row" initial={false} exit={{ height: 0, opacity: 0, transition: { duration: 0.28, ease: easeOut } }}>
      {leading && actionButton(leading, 'leading')}
      {trail && actionButton(trail, 'trailing')}
      <motion.div
        className="swipe-content"
        style={{ x }}
        drag="x"
        dragConstraints={{ left: trail ? -W : 0, right: leading ? W : 0 }}
        dragElastic={{ left: trail ? 0.2 : 0.05, right: leading ? 0.2 : 0.05 }}
        dragMomentum={false}
        onDragEnd={(_, info) => settle(pick(x.get(), info.velocity.x), info.velocity.x)}
        onTap={() => {
          if (open.current) settle(null)
          else onTap?.()
        }}
      >
        {children}
      </motion.div>
    </motion.div>
  )
}
