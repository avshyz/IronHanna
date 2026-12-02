import { motion } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { debug } from '../lib/debug'
import { haptic } from '../lib/haptics'
import { easeOut } from '../lib/motion'
import { IconTrash } from './Icons'

const W = 84

export interface SwipeAction {
  label: string
  icon?: ReactNode
  tone: 'danger' | 'accent'
  onPress: () => void
}

type Side = 'leading' | 'trailing' | null
const asList = (a?: SwipeAction | SwipeAction[]) => (a ? (Array.isArray(a) ? a : [a]) : [])
const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * iOS-style swipe row with one or more actions per side (like Mail): swipe left for `trailing`, right for
 * `leading`. Tap (without swiping) calls onTap. Wrap rows in <AnimatePresence initial={false}> so removed rows
 * collapse out. `onDelete` is shorthand for a trailing red Delete action.
 *
 * The row moves by NATIVE SCROLLING, not by JavaScript: its content sits in a sideways scroller with its actions
 * on either side of it, and the scroller snaps to closed / open. So the finger is tracked by the compositor, at
 * the display's own rate (120Hz on a ProMotion iPhone), with iOS's own momentum. A JS-driven drag (what this
 * was) can only move with the page's frames, which Safari caps at 60 a second: next to native scrolling and the
 * sheets it looked like a low frame rate, though no frame was ever late.
 * (A mouse can't swipe a scroller, so a mouse drags it — on a desktop, and in the e2e tests.)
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
  /** a swipe opened the row (e.g. to stop teaching the gesture) */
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
  const open = useRef<Side>(null)
  const scroller = useRef<HTMLDivElement>(null)
  /** where the scroller rests for a side (closed: just past the leading actions) */
  const restAt = (side: Side) => (side === 'leading' ? 0 : side === 'trailing' ? leadW + trailW : leadW)

  // it starts closed — and stays where it is (closed, or open on a side) when its actions change width
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = restAt(open.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadW, trailW])

  // once it has come to rest, that's the side it's open on
  const onOpenedRef = useRef(onOpened)
  onOpenedRef.current = onOpened
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let idle: ReturnType<typeof setTimeout> | undefined
    const rested = () => {
      const at = el.scrollLeft
      // (the hint opening the row by itself isn't the row being opened)
      if (peeking.current) return
      const side: Side = leadW && at < 1 ? 'leading' : trailW && at > leadW + trailW - 1 ? 'trailing' : Math.abs(at - leadW) < 1 ? null : open.current
      if (side === open.current) return
      open.current = side
      if (!side) return
      haptic('select')
      onOpenedRef.current?.()
    }
    // (no `scrollend` before Safari 26.2: a pause in the scroll events stands in for it)
    const onScroll = () => {
      clearTimeout(idle)
      idle = setTimeout(rested, 120)
    }
    const native = 'onscrollend' in window
    el.addEventListener(native ? 'scrollend' : 'scroll', native ? rested : onScroll, { passive: true })
    return () => {
      clearTimeout(idle)
      el.removeEventListener(native ? 'scrollend' : 'scroll', native ? rested : onScroll)
    }
  }, [leadW, trailW])

  /** close it (or open a side) from code: a tap on the open row or on one of its actions, a mouse letting go */
  const settle = (side: Side) => {
    interrupt()
    scroller.current?.scrollTo({ left: restAt(side), behavior: reducedMotion() ? 'instant' : 'smooth' })
  }

  // The peek: the row scrolls itself open to its trailing actions, holds so it reads, and scrolls back (the
  // browser's own smooth scrolling, on the compositor). A finger landing on it mid-peek simply takes over the
  // scroll where it is.
  const peeking = useRef<ReturnType<typeof setTimeout> | null>(null)
  const interrupt = () => {
    if (peeking.current) clearTimeout(peeking.current)
    peeking.current = null
  }
  useEffect(() => {
    if (!peek || !trail.length || reducedMotion()) return
    const start = setTimeout(() => {
      const el = scroller.current
      if (!el || peeking.current || el.scrollLeft !== leadW) return
      el.scrollTo({ left: leadW + trailW, behavior: 'smooth' })
      peeking.current = setTimeout(() => {
        el.scrollTo({ left: leadW, behavior: 'smooth' })
        // (it's a peek until it's back: about as long as the scroll takes)
        peeking.current = setTimeout(() => (peeking.current = null), 600)
      }, 900 * debug.slow)
    }, 1200 * debug.slow)
    return () => {
      clearTimeout(start)
      interrupt()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peek])

  // A mouse drags the scroller (a finger scrolls it natively, and never gets here): it follows the pointer, and
  // letting go opens the side it was dragged or flicked toward.
  const mouse = useRef<{ x: number; left: number; moved: boolean; last: number; t: number; v: number } | null>(null)
  const justDragged = useRef(false)
  const onMouseDrag = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      interrupt()
      justDragged.current = false
      if (e.pointerType !== 'mouse' || e.button !== 0 || !scroller.current) return
      mouse.current = { x: e.clientX, left: scroller.current.scrollLeft, moved: false, last: e.clientX, t: e.timeStamp, v: 0 }
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      const m = mouse.current
      const el = scroller.current
      if (!m || !el) return
      if (!m.moved) {
        if (Math.abs(e.clientX - m.x) < 4) return
        m.moved = true
        el.setPointerCapture(e.pointerId)
        // (snapping would pull it back under the pointer)
        el.style.scrollSnapType = 'none'
      }
      if (e.timeStamp > m.t) m.v = ((e.clientX - m.last) / (e.timeStamp - m.t)) * 1000
      m.last = e.clientX
      m.t = e.timeStamp
      el.scrollLeft = m.left - (e.clientX - m.x)
    },
    onPointerUp: () => {
      const m = mouse.current
      const el = scroller.current
      mouse.current = null
      if (!m?.moved || !el) return
      justDragged.current = true
      el.style.scrollSnapType = ''
      const x = leadW - el.scrollLeft
      // a flick back toward the middle closes whatever is open; otherwise distance or a flick opens a side
      const side: Side =
        (open.current === 'trailing' && m.v > 400) || (open.current === 'leading' && m.v < -400)
          ? null
          : trail.length && (x < -W / 2 || m.v < -400)
            ? 'trailing'
            : lead.length && (x > W / 2 || m.v > 400)
              ? 'leading'
              : null
      settle(side)
    },
  }

  const group = (actions: SwipeAction[], side: 'leading' | 'trailing') => (
    <div className={`swipe-actions ${side}`}>
      {actions.map((a) => (
        <button
          key={a.label}
          className={`swipe-action ${a.tone}`}
          style={{ width: W }}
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
    </div>
  )

  return (
    <motion.div className="swipe-row" initial={false} exit={{ height: 0, opacity: 0, transition: { duration: 0.28, ease: easeOut } }}>
      <div
        ref={scroller}
        className="swipe-scroll"
        {...onMouseDrag}
        onPointerCancel={onMouseDrag.onPointerUp}
        // (the click that ends a mouse drag isn't a tap)
        onClickCapture={(e) => {
          if (justDragged.current) e.stopPropagation()
          justDragged.current = false
        }}
      >
        {lead.length > 0 && group(lead, 'leading')}
        <div
          className="swipe-content"
          onClick={() => {
            const el = scroller.current
            // (a tap while it's open, or still on its way: close it)
            if (el && Math.abs(el.scrollLeft - leadW) > 1) settle(null)
            else onTap?.()
          }}
        >
          {children}
        </div>
        {trail.length > 0 && group(trail, 'trailing')}
      </div>
    </motion.div>
  )
}
