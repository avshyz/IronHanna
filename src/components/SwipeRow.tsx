import { animate, motion, useMotionValue, useTransform } from 'framer-motion'
import { useRef, type ReactNode } from 'react'
import { haptic } from '../lib/haptics'
import { easeOut, springRow, springUI } from '../lib/motion'
import { IconTrash } from './Icons'

const W = 84
const TONE_BG = { danger: 'var(--danger)', accent: 'var(--accent)', neutral: 'var(--surface-3)' } as const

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
  // The action strip spans the whole row and simply sits underneath it: the row sliding (a transform)
  // is what reveals it, and the strip only fades (opacity) — both compositor-only, so nothing repaints
  // or re-lays-out per frame of a drag. (clip-path looked right but Safari repaints it every frame.)
  // At rest the strip is fully transparent, so no sliver of colour shows at the list's rounded corners.

  // bounce only when a finger threw it (drag/fling); taps settle without overshoot
  const settle = (side: Side, velocity?: number) => {
    if (side !== open.current && side) haptic('select')
    open.current = side
    const to = side === 'trailing' ? -trailW : side === 'leading' ? leadW : 0
    animate(x, to, velocity === undefined ? springUI : { ...springRow, velocity })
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
      style={{
        opacity: side === 'trailing' ? trailOpacity : leadOpacity,
        // over-swiping past the actions extends the colour of the action next to the gap (the one nearest
        // the row), never the outermost one — so a row with Discard on the edge doesn't flood red
        background: TONE_BG[(side === 'trailing' ? actions[0] : actions[actions.length - 1]).tone],
      }}
    >
      {actions.map((a) => (
        <button
          key={a.label}
          className={`swipe-action ${a.tone}`}
          style={{ width: W, flexShrink: 0 }}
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
