import { animate, motion, useMotionValue, useTransform } from 'framer-motion'
import { useRef, type ReactNode } from 'react'
import { haptic } from '../lib/haptics'
import { easeOut, springRow } from '../lib/motion'
import { IconTrash } from './Icons'

const W = 84

export interface SwipeAction {
  label: string
  icon?: ReactNode
  tone: 'danger' | 'accent' | 'neutral'
  onPress: () => void
}

type Side = 'leading' | 'trailing' | null
const asList = (a?: SwipeAction | SwipeAction[]) => (a ? (Array.isArray(a) ? a : [a]) : [])

/**
 * iOS-style swipe row with one or more actions per side (like Mail): swipe left for `trailing`,
 * right for `leading`. Tracks the finger 1:1, opens on distance OR a flick, settles with a
 * velocity-seeded spring. Tap (without dragging) calls onTap. Wrap rows in
 * <AnimatePresence initial={false}> so removed rows collapse out.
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
  leading?: SwipeAction | SwipeAction[]
  trailing?: SwipeAction | SwipeAction[]
}) {
  const lead = asList(leading)
  const trail = [...asList(trailing), ...(onDelete ? [{ label: 'Delete', icon: <IconTrash size={18} />, tone: 'danger' as const, onPress: onDelete }] : [])]
  const leadW = lead.length * W
  const trailW = trail.length * W
  const x = useMotionValue(0)
  const open = useRef<Side>(null)
  // on touch, lifting the finger after a swipe also fires a tap — which would close the row we just opened
  const dragged = useRef(false)
  const trailOpacity = useTransform(x, [-Math.max(trailW, 1), -24, 0], [1, 0.5, 0])
  const leadOpacity = useTransform(x, [0, 24, Math.max(leadW, 1)], [0, 0.5, 1])
  // the action area is exactly as wide as the gap the row opens — nothing sits under the row,
  // so no sliver of action colour can show at its edges or the list's rounded corners
  const trailWidth = useTransform(x, (v) => Math.max(0, Math.ceil(-v)))
  const leadWidth = useTransform(x, (v) => Math.max(0, Math.ceil(v)))

  const settle = (side: Side, velocity = 0) => {
    if (side !== open.current && side) haptic('select')
    open.current = side
    animate(x, side === 'trailing' ? -trailW : side === 'leading' ? leadW : 0, { ...springRow, velocity })
  }

  const pick = (offset: number, velocity: number): Side => {
    // a flick back toward the middle closes whatever is open
    if (open.current === 'trailing' && velocity > 400) return null
    if (open.current === 'leading' && velocity < -400) return null
    if (trail.length && (offset < -W / 2 || velocity < -400)) return 'trailing'
    if (lead.length && (offset > W / 2 || velocity > 400)) return 'leading'
    return null
  }

  const group = (actions: SwipeAction[], side: 'leading' | 'trailing') => (
    <motion.div
      className={`swipe-actions ${side}`}
      style={{ width: side === 'trailing' ? trailWidth : leadWidth, opacity: side === 'trailing' ? trailOpacity : leadOpacity }}
    >
      {actions.map((a, i) => (
        <button
          key={a.label}
          className={`swipe-action ${a.tone}`}
          // over-swiping past the actions stretches the outermost one (like iOS) instead of exposing the row behind
          style={{ width: W, flexGrow: (side === 'trailing' ? i === actions.length - 1 : i === 0) ? 1 : 0, flexShrink: 0 }}
          onClick={() => {
            haptic(a.tone === 'danger' ? 'warning' : 'select')
            settle(null)
            a.onPress()
          }}
        >
          {a.icon}
          {a.label}
        </button>
      ))}
    </motion.div>
  )

  return (
    <motion.div className="swipe-row" initial={false} exit={{ height: 0, opacity: 0, transition: { duration: 0.28, ease: easeOut } }}>
      {lead.length > 0 && group(lead, 'leading')}
      {trail.length > 0 && group(trail, 'trailing')}
      <motion.div
        className="swipe-content"
        style={{ x }}
        drag="x"
        dragConstraints={{ left: -trailW, right: leadW }}
        dragElastic={{ left: trail.length ? 0.35 : 0.05, right: lead.length ? 0.35 : 0.05 }}
        dragMomentum={false}
        onPointerDown={() => (dragged.current = false)}
        onDragStart={() => (dragged.current = true)}
        onDragEnd={(_, info) => settle(pick(x.get(), info.velocity.x), info.velocity.x)}
        onTap={() => {
          if (dragged.current) return
          if (open.current) settle(null)
          else onTap?.()
        }}
      >
        {children}
      </motion.div>
    </motion.div>
  )
}
