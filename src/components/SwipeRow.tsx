import { motion } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { debug } from '../lib/debug'
import { useDesktop } from '../lib/desktop'
import { haptic } from '../lib/haptics'
import { easeOut, cssEase } from '../lib/motion'
import { IconTrash } from './Icons'

const W = 84

/** the row that's open (or being swiped open) right now, by how to close it: only one is, as in iOS's lists */
let openRow: (() => void) | null = null

export interface SwipeAction {
  label: string
  icon?: ReactNode
  tone: 'danger' | 'accent' | 'swap'
  onPress: () => void
  /** what it's called to a screen reader, when the label alone doesn't say (Edit → "Change … of Back Squat") */
  ariaLabel?: string
}

type Side = 'leading' | 'trailing' | null
const asList = (a?: SwipeAction | SwipeAction[]) => (a ? (Array.isArray(a) ? a : [a]) : [])
const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** The wave: out and decelerating (~215ms), a brief hold, then back with a touch of bounce past closed (~365ms).
 *  Short next to the whole list's run, so that down a list it reads as a wave: the open one moves down the rows,
 *  instead of them all standing open together. */
const WAVE_OUT = cssEase([0.22, 1, 0.36, 1])
const WAVE_BACK = cssEase([0.34, 1.18, 0.64, 1])
const WAVE_MS = 650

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
 * (A mouse can't swipe a scroller, so a mouse drags it — in the e2e tests.)
 *
 * On desktop (lib/desktop) there's no swiping: the actions are buttons in the row, shown while the mouse is over it
 * (DesktopRow below), and the swipe hints (peek, wave) don't play.
 */
export function SwipeRow(props: SwipeRowProps) {
  const desktop = useDesktop()
  return desktop ? <DesktopRow {...props} /> : <TouchRow {...props} />
}

type SwipeRowProps = Parameters<typeof TouchRow>[0]

/** desktop: the row's actions (both sides, once each) as buttons over its right end, while the mouse is over it */
function DesktopRow({ children, onTap, onDelete, leading, trailing, disabled = false, collapseOnExit = true, className = '' }: SwipeRowProps) {
  const actions: SwipeAction[] = []
  for (const a of [...asList(leading), ...asList(trailing), ...(onDelete ? [{ label: 'Delete', icon: <IconTrash size={16} />, tone: 'danger' as const, onPress: onDelete }] : [])])
    if (!actions.some((b) => b.label === a.label)) actions.push(a)
  return (
    <motion.div className={`swipe-row desktop ${className}`} initial={false} exit={collapseOnExit ? { height: 0, opacity: 0, transition: { duration: 0.28, ease: easeOut } } : undefined}>
      <div className="swipe-content" onClick={() => onTap?.()}>
        {children}
        {actions.length > 0 && (
          <div className={`hover-actions ${disabled ? 'off' : ''}`} inert={disabled || undefined} aria-hidden={disabled || undefined} onClick={(e) => e.stopPropagation()}>
            {actions.map((a) => (
              <button
                key={a.label}
                className={`hover-action ${a.tone}`}
                aria-label={a.ariaLabel}
                onClick={() => {
                  haptic(a.tone === 'danger' ? 'warning' : 'select')
                  a.onPress()
                }}
              >
                {a.icon}
                <span className="hover-action-text">{a.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  )
}

function TouchRow({
  children,
  onTap,
  onDelete,
  leading,
  trailing,
  peek = false,
  onOpened,
  disabled = false,
  wave = null,
  collapseOnExit = true,
  className = '',
}: {
  /** no swiping (and its actions are out of reach); an open row closes */
  disabled?: boolean
  /** Show off the actions: the row slides open by itself and closes again, bouncing a little — on its own, or as
   *  one wave down a list (each row a beat after the one above). Plays each time `id` changes, after `delay` ms;
   *  `reveal` px of the actions show (all of them by default). */
  wave?: { id: number; delay: number; reveal?: number } | null
  /** collapse when it leaves (a list of swipe rows); off when what holds it animates its own leaving */
  collapseOnExit?: boolean
  className?: string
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
  const [isOpen, setIsOpen] = useState(false)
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
      setIsOpen(!!side)
      if (!side) {
        if (openRow === closeMe.current) openRow = null
        return
      }
      claim()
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
    // a finger starting to swipe it closes whichever other row is open
    el.addEventListener('touchstart', claim, { passive: true })
    return () => {
      clearTimeout(idle)
      el.removeEventListener(native ? 'scrollend' : 'scroll', native ? rested : onScroll)
      el.removeEventListener('touchstart', claim)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadW, trailW])

  // While it's open, a tap anywhere else closes it. A tap on another row only closes it (it doesn't also open
  // that row's workout); a tap on anything else does what it does as well.
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!isOpen) return
    let swallow: ReturnType<typeof setTimeout> | undefined
    const eat = (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
    }
    const away = (e: PointerEvent) => {
      const t = e.target as Element
      if (row.current?.contains(t)) return
      settle(null)
      if (t.closest?.('.swipe-row')) {
        document.addEventListener('click', eat, { capture: true, once: true })
        clearTimeout(swallow)
        swallow = setTimeout(() => document.removeEventListener('click', eat, true), 600)
      }
    }
    document.addEventListener('pointerdown', away, true)
    return () => {
      document.removeEventListener('pointerdown', away, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])
  useEffect(
    () => () => {
      if (openRow === closeMe.current) openRow = null
    },
    [],
  )

  /** close it (or open a side) from code: a tap on the open row or on one of its actions, a mouse letting go */
  const settle = (side: Side) => {
    interrupt()
    const el = scroller.current
    if (!el) return
    el.scrollTo({ left: restAt(side), behavior: reducedMotion() ? 'instant' : 'smooth' })
    // Let go by a mouse, it slides the rest of the way. Snapping comes back on once it's there: back on at once,
    // it would jump there instead.
    if (el.style.scrollSnapType === 'none') {
      const restore = () => {
        clearTimeout(t)
        el.removeEventListener('scrollend', restore)
        el.style.scrollSnapType = ''
      }
      const t = setTimeout(restore, 700)
      el.addEventListener('scrollend', restore)
    }
  }
  /** this row is the one open now: close the one that was */
  // (one closer for the row's whole life, calling the latest settle: it's how the open row is told apart)
  const settleRef = useRef(settle)
  settleRef.current = settle
  const closeMe = useRef(() => settleRef.current(null))
  const claim = () => {
    if (openRow && openRow !== closeMe.current) openRow()
    openRow = closeMe.current
  }

  // The peek: the row scrolls itself open to its trailing actions, holds so it reads, and scrolls back (the
  // browser's own smooth scrolling, on the compositor). A finger landing on it mid-peek simply takes over the
  // scroll where it is.
  const peeking = useRef<ReturnType<typeof setTimeout> | null>(null)
  const waving = useRef<Animation[]>([])
  const interrupt = () => {
    if (peeking.current) clearTimeout(peeking.current)
    peeking.current = null
    if (waving.current.length) {
      waving.current.forEach((a) => a.cancel())
      waving.current = []
      if (scroller.current) scroller.current.style.scrollSnapType = ''
    }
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

  // The wave. The row's parts (actions, content) slide over by the trailing actions' width and back, as one: a
  // transform on the compositor, not the scroll position — and with snapping off meanwhile, or the browser
  // would snap the scroller back as its content moves. A finger landing on it stops it where it is.
  useEffect(() => {
    const el = scroller.current
    if (!wave || !el || !trailW || reducedMotion() || Math.abs(el.scrollLeft - leadW) > 1) return
    el.style.scrollSnapType = 'none'
    const at = (x: number) => `translate3d(${x}px, 0px, 0)`
    const reveal = Math.min(trailW, wave.reveal ?? trailW)
    // Its turn in the wave is held still at the start of the keyframes, not a `delay`: in iOS WebKit a delayed
    // animation only starts once the main thread gets to it — and right after a tap it's busy, so the rows
    // further down would start late and skip. Without a delay it's all on the compositor from the first frame
    // (the `waapi-delay-during-freeze` and `waapi-stagger-in-keyframes` rows of the acceleration test).
    const total = wave.delay + WAVE_MS
    const t = (f: number) => (wave.delay + f * WAVE_MS) / total
    const slide = [
      { transform: at(0), offset: 0 },
      { transform: at(0), offset: t(0), easing: WAVE_OUT },
      { transform: at(-reveal), offset: t(0.33), easing: 'linear' },
      { transform: at(-reveal), offset: t(0.44), easing: WAVE_BACK },
      { transform: at(0), offset: 1 },
    ]
    const timing: KeyframeAnimationOptions = { duration: total }
    const parts = [...el.children] as HTMLElement[]
    waving.current = parts.map((p) => p.animate(slide, timing))
    const all = waving.current
    Promise.all(all.map((a) => a.finished))
      .then(() => {
        if (waving.current !== all) return
        waving.current = []
        el.style.scrollSnapType = ''
      })
      .catch(() => {})
    return () => {
      if (waving.current === all) interrupt()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wave?.id])

  // switched off while open: it closes
  useEffect(() => {
    if (disabled && open.current) settle(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled])

  // A mouse drags the scroller (a finger scrolls it natively, and never gets here): it follows the pointer, and
  // letting go opens the side it was dragged or flicked toward.
  const mouse = useRef<{ x: number; left: number; moved: boolean; last: number; t: number; v: number } | null>(null)
  const justDragged = useRef(false)
  const onMouseDrag = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      interrupt()
      justDragged.current = false
      if (disabled || e.pointerType !== 'mouse' || e.button !== 0 || !scroller.current) return
      mouse.current = { x: e.clientX, left: scroller.current.scrollLeft, moved: false, last: e.clientX, t: e.timeStamp, v: 0 }
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      const m = mouse.current
      const el = scroller.current
      if (!m || !el) return
      if (!m.moved) {
        if (Math.abs(e.clientX - m.x) < 4) return
        m.moved = true
        claim()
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
    <div className={`swipe-actions ${side}`} inert={disabled || undefined} aria-hidden={disabled || undefined}>
      {actions.map((a) => (
        <button
          key={a.label}
          className={`swipe-action ${a.tone}`}
          style={{ width: W }}
          aria-label={a.ariaLabel}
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
    <motion.div ref={row} className={`swipe-row ${className}`} initial={false} exit={collapseOnExit ? { height: 0, opacity: 0, transition: { duration: 0.28, ease: easeOut } } : undefined}>
      <div
        ref={scroller}
        className={`swipe-scroll ${disabled ? 'off' : ''}`}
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
