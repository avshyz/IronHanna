import { motion, useMotionValue, useTransform } from 'framer-motion'
import { useEffect, useRef, type ReactNode } from 'react'
import { debug } from '../lib/debug'
import { haptic } from '../lib/haptics'
import { easeOut, rowFling, rowSettle } from '../lib/motion'
import { IconTrash } from './Icons'

const W = 84
const TONE_BG = { danger: 'var(--danger)', accent: 'var(--accent)', neutral: 'var(--surface-3)', added: 'var(--added)' } as const

export interface SwipeAction {
  label: string
  icon?: ReactNode
  tone: 'danger' | 'accent' | 'neutral' | 'added'
  onPress: () => void
}

type Side = 'leading' | 'trailing' | null
/** how visible an action strip is when the row has opened `gap` px toward it (0 → hidden, `full` → solid) */
const stripOpacity = (gap: number, full: number) => {
  if (gap <= 0 || full <= 0) return 0
  if (gap < 24) return (gap / 24) * 0.5
  return gap >= full ? 1 : 0.5 + ((gap - 24) / Math.max(1, full - 24)) * 0.5
}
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
  peek = false,
  onOpened,
}: {
  /** teach the gesture: shortly after it appears, the row slides left on its own to show its trailing actions, then back */
  peek?: boolean
  /** a finger swiped the row open (e.g. to stop teaching the gesture) */
  onOpened?: () => void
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
  const trailOpacity = useTransform(x, (v) => stripOpacity(-v, trailW))
  const leadOpacity = useTransform(x, (v) => stripOpacity(v, leadW))
  // The action strip spans the whole row and simply sits underneath it: the row sliding (a transform)
  // is what reveals it, and the strip only fades (opacity) — both compositor-only, so nothing repaints
  // or re-lays-out per frame of a drag. (clip-path looked right but Safari repaints it every frame.)
  // At rest the strip is fully transparent, so no sliver of colour shows at the list's rounded corners.

  // Settling runs as native Web Animations with cubic-bezier easing, so iOS hands it to the compositor.
  // (A Motion spring on `x` runs in JS on the main thread — and letting go of the row is exactly when
  // Safari's main thread hitches, so the settle stuttered.) The motion value jumps to the target and the
  // native animation covers the distance on top of it.
  const content = useRef<HTMLDivElement>(null)
  const strips = useRef<{ leading: HTMLDivElement | null; trailing: HTMLDivElement | null }>({ leading: null, trailing: null })
  const running = useRef<Animation[]>([])
  const stop = () => {
    running.current.forEach((a) => a.cancel())
    running.current = []
  }
  /** grabbing the row mid-settle: pick it up from where it visibly is */
  const interrupt = () => {
    const el = content.current
    if (!el || !running.current.length) return
    const at = new DOMMatrixReadOnly(getComputedStyle(el).transform).m41
    stop()
    x.set(at)
  }
  // bounce only when a finger threw it (drag/fling); taps settle without overshoot
  const settle = (side: Side, velocity?: number) => {
    if (side !== open.current && side) haptic('select')
    open.current = side
    const to = side === 'trailing' ? -trailW : side === 'leading' ? leadW : 0
    const el = content.current
    const from = el && running.current.length ? new DOMMatrixReadOnly(getComputedStyle(el).transform).m41 : x.get()
    stop()
    x.set(to)
    if (!el || Math.abs(from - to) < 0.5 || typeof el.animate !== 'function') return
    const opts = velocity === undefined ? rowSettle : rowFling
    const anims = [el.animate([{ transform: `translate3d(${from}px, 0, 0)` }, { transform: `translate3d(${to}px, 0, 0)` }], opts)]
    const { leading: l, trailing: t } = strips.current
    if (t) anims.push(t.animate([{ opacity: stripOpacity(-from, trailW) }, { opacity: stripOpacity(-to, trailW) }], opts))
    if (l) anims.push(l.animate([{ opacity: stripOpacity(from, leadW) }, { opacity: stripOpacity(to, leadW) }], opts))
    running.current = anims
    anims[0].onfinish = () => {
      if (running.current === anims) running.current = []
    }
  }

  // the peek: one native animation (compositor) — open to the full action, hold so it reads, settle back.
  // Grabbing the row mid-peek picks it up from where it is (it's in `running`, like a settle).
  useEffect(() => {
    if (!peek || !trail.length) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const t = setTimeout(() => {
      const el = content.current
      const strip = strips.current.trailing
      if (!el || running.current.length || open.current || x.get() !== 0 || typeof el.animate !== 'function') return
      const at = (v: number) => ({ transform: `translate3d(${v}px, 0px, 0)` })
      const opts = { duration: 1400 }
      const anims = [
        el.animate(
          [
            { ...at(0), easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            { ...at(-trailW), offset: 0.3 },
            { ...at(-trailW), offset: 0.62, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
            at(0),
          ],
          opts,
        ),
      ]
      if (strip)
        anims.push(
          strip.animate(
            [
              { opacity: 0, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
              { opacity: 1, offset: 0.3 },
              { opacity: 1, offset: 0.62, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
              { opacity: 0 },
            ],
            opts,
          ),
        )
      running.current = anims
      anims[0].onfinish = () => {
        if (running.current === anims) running.current = []
      }
    }, 1200 * debug.slow)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peek])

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
      ref={(el) => {
        strips.current[side] = el
      }}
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
        ref={content}
        className="swipe-content"
        style={{ x }}
        drag="x"
        dragConstraints={{ left: -trailW, right: leadW }}
        dragElastic={{ left: trail.length ? 0.35 : 0.05, right: lead.length ? 0.35 : 0.05 }}
        dragMomentum={false}
        onPointerDown={() => {
          dragged.current = false
          interrupt()
        }}
        onDragStart={() => (dragged.current = true)}
        onDragEnd={(_, info) => {
          const side = pick(x.get(), info.velocity.x)
          settle(side, info.velocity.x)
          if (side) onOpened?.()
        }}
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
