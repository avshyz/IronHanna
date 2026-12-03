import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { haptic } from '../lib/haptics'
import { easeOutCSS } from '../lib/motion'
import { sfx } from '../lib/sound'

/** px: the height of one value's row (`--wheel-row` in styles.css) */
const ROW = 38
/** rows from its last value: this close, it asks for more (`onNearEnd`) */
const NEAR = 8
const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * A number you swipe up or down to change, like one drum of iOS's picker: its value sits in the middle, and the
 * values before and after it show above and below, fading out — which is what says it can be swiped.
 * Swipe up for more, down for less; a tap on the value above or below steps to it; the arrow keys step too.
 * (A mouse can't swipe a scroller, so a mouse drags it, or turns it with its wheel.)
 * Closed (`open={false}`) it's just its value in its box, and can't be moved: opening it grows the box into the
 * drum around that value, which stays where it is. (Closed, Enter or Space on it asks to be opened: `onOpen`.)
 *
 * It moves by NATIVE SCROLLING (a scroller that snaps to each value), not by JavaScript, so the finger is tracked
 * at the display's rate and keeps being so in Low Power Mode (see the swipe rows, `SwipeRow.tsx`).
 * `onChange` is called once it has come to rest on another value.
 */
export function Wheel({
  values,
  value,
  onChange,
  render = (v) => v,
  label,
  text = String,
  changed = false,
  open = true,
  onOpen,
  hint = false,
  hintDelay = 0,
  onSwiped,
  onSpin,
  onNearEnd,
}: {
  /** every value it can rest on, ascending (`value` is one of them) */
  values: number[]
  value: number
  onChange: (v: number) => void
  /** what a value looks like on the wheel */
  render?: (v: number) => ReactNode
  /** its name, and how a value is read aloud */
  label: string
  text?: (v: number) => string
  /** it isn't on its usual value (it shows in lime) */
  changed?: boolean
  /** closed, only its value shows and it can't be moved */
  open?: boolean
  /** closed, it was asked to open (from the keyboard; a tap is its card's business) */
  onOpen?: () => void
  /** teach the gesture: it bobs up and back (after `hintDelay` ms), as if nudged by a finger */
  hint?: boolean
  hintDelay?: number
  /** a finger (or a tap, or a key) moved it to another value */
  onSwiped?: () => void
  /** it started moving (true), or came to rest (false) — whoever moved it */
  onSpin?: (spinning: boolean) => void
  /**
   * It has come within a few rows of its last value (once per list of values): the moment to give it more of them,
   * for a list that grows as it goes (the weight). Rows added at the end leave it where it is, also mid-roll.
   */
  onNearEnd?: () => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const index = Math.max(0, values.indexOf(value))
  // the latest props, for the listeners below
  const live = useRef({ values, value, onChange, onSwiped, onSpin, onNearEnd })
  live.current = { values, value, onChange, onSwiped, onSpin, onNearEnd }
  /** the list of values (its length) it last asked more for */
  const askedFor = useRef(0)
  /** the value the wheel itself last reported (so a change that comes from anywhere else can be told apart) */
  const reported = useRef(value)
  const mounted = useRef(false)
  /** when a finger, a mouse wheel, a tap or a key last moved it: only then is where it rests a new value */
  const moved = useRef(-Infinity)
  /** a finger is on it */
  const held = useRef(false)
  /** it's moving (a finger, its own momentum, a roll to a value): from its first scroll until it has come to rest */
  const rolling = useRef(false)

  /**
   * Stop it where it is: the mouse's coasting, and a finger's momentum — which only stops when the scroller briefly
   * isn't one. That rebuilds the scroller (and its rows) in the browser, which costs a late frame or two on a
   * phone: so only for a wheel that is in fact moving, not for every wheel whenever its card closes.
   */
  const halt = (el: HTMLDivElement) => {
    stopCoasting()
    mouse.current = null
    moved.current = -Infinity
    el.style.scrollSnapType = ''
    if (!rolling.current) return
    el.style.overflowY = 'hidden'
    void el.offsetHeight
    el.style.overflowY = ''
  }

  // Keep it on its value. When the wheel itself moved there, it already is (at most its rows shifted under it:
  // put it back at once). When the value changed elsewhere (typed, reset), it rolls there.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const top = index * ROW
    // The value changed elsewhere while it was still spinning (a tap on Reset mid-fling): that wins. Stop the spin —
    // the mouse's coasting, and a finger's momentum (which only stops when the scroller briefly isn't one) — and
    // forget it was moved, so where it was heading isn't taken as a new value.
    if (mounted.current && value !== reported.current) halt(el)
    // Its rows changed while it's being moved (more were added at its end, or a parent just re-rendered): it's where
    // the finger or its momentum put it, not on its value — leave it there.
    else if (mounted.current && (rolling.current || held.current)) return
    if (Math.abs(el.scrollTop - top) >= 1) {
      if (!mounted.current || value === reported.current || reducedMotion()) el.scrollTop = top
      else el.scrollTo({ top, behavior: 'smooth' })
    }
    mounted.current = true
    reported.current = value
  }, [index, value, values.length])

  // Closed, it stops wherever it was going and sits on its value (a wheel still rolling when its card closes).
  useLayoutEffect(() => {
    const el = scroller.current
    if (open || !el || !mounted.current) return
    halt(el)
    const top = Math.max(0, live.current.values.indexOf(live.current.value)) * ROW
    if (Math.abs(el.scrollTop - top) >= 1) el.scrollTop = top
  }, [open])

  // Once it has come to rest on a row, that's its value. "At rest" means nothing is moving it any more: not a
  // finger or the mouse (even paused on a row mid-drag), not its own coasting, not the browser's scrolling.
  /** look again whether it has come to rest (for when no scroll event will say so: it was let go exactly on a row) */
  const check = useRef(() => {})
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let idle: ReturnType<typeof setTimeout> | undefined
    let lastScroll = -Infinity
    let spinning = false
    const spin = (on: boolean) => {
      if (spinning === on) return
      spinning = on
      rolling.current = on
      live.current.onSpin?.(on)
    }
    /** `sure`: the browser said the scrolling ended (otherwise it's a guess, and recent scrolling means not yet) */
    const rested = (sure: boolean) => {
      if (held.current || mouse.current || coasting.current) return
      if (!sure && performance.now() - lastScroll < 150) return
      const { values, value, onChange, onSwiped } = live.current
      const i = Math.min(values.length - 1, Math.max(0, Math.round(el.scrollTop / ROW)))
      // Nobody moved it (the browser dropped its scroll position: its element was rebuilt, or hidden): that's not
      // a new value — put it back on its own. (A fling coasts for a couple of seconds after the finger lifts.)
      if (performance.now() - moved.current > 4000) {
        const top = Math.max(0, values.indexOf(value)) * ROW
        if (Math.abs(el.scrollTop - top) >= 1) el.scrollTop = top
        spin(false)
        return
      }
      // Left between two rows (WebKit can miss the snap when a finger catches it mid-roll): it rolls onto the
      // nearest (so it isn't at rest yet).
      if (Math.abs(el.scrollTop - i * ROW) > 1) {
        el.scrollTo({ top: i * ROW, behavior: reducedMotion() ? 'instant' : 'smooth' })
        return
      }
      spin(false)
      const v = values[i]
      if (v === value) return
      reported.current = v
      haptic('select')
      sfx.select()
      onChange(v)
      onSwiped?.()
      // Not taken (whoever owns the value had stopped listening: its card was just closed)? Then it isn't on its
      // value: back it goes.
      setTimeout(() => {
        const { values, value } = live.current
        if (value === v) return
        reported.current = value
        moved.current = -Infinity
        el.scrollTo({ top: Math.max(0, values.indexOf(value)) * ROW, behavior: reducedMotion() ? 'instant' : 'smooth' })
      }, 60)
    }
    check.current = () => rested(false)
    // (no `scrollend` before Safari 26.2: a pause in the scroll events stands in for it)
    const native = 'onscrollend' in window
    const ended = () => rested(true)
    const onScroll = () => {
      const now = performance.now()
      // Scrolling that carries straight on from a touch is still that touch's: a hard fling coasts for longer than
      // the few seconds `rested` allows between a touch and a new value. (One scroll event out of nowhere — the
      // browser dropping its scroll position — carries nothing on.)
      if (now - lastScroll < 250 && now - moved.current < 4000) moved.current = now
      lastScroll = now
      spin(true)
      const { values, onNearEnd } = live.current
      if (onNearEnd && askedFor.current !== values.length && el.scrollTop >= (values.length - 1 - NEAR) * ROW) {
        askedFor.current = values.length
        onNearEnd()
      }
      // (with `scrollend`, a pause is still looked at, a little later: not every scroll event is followed by one —
      // the browser putting the scroller on its snap point as it's laid out, for one)
      clearTimeout(idle)
      idle = setTimeout(native ? () => rested(false) : ended, native ? 300 : 120)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    if (native) el.addEventListener('scrollend', ended, { passive: true })
    let lifted: ReturnType<typeof setTimeout> | undefined
    const touch = (e: Event) => {
      moved.current = performance.now()
      if (e.type === 'touchstart') held.current = true
      if (e.type === 'touchend' || e.type === 'touchcancel') {
        held.current = false
        clearTimeout(lifted)
        lifted = setTimeout(() => rested(false), 250)
      }
    }
    const touches = ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel'] as const
    for (const t of touches) el.addEventListener(t, touch, { passive: true })
    return () => {
      clearTimeout(idle)
      clearTimeout(lifted)
      spin(false)
      el.removeEventListener('scroll', onScroll)
      el.removeEventListener('scrollend', ended)
      for (const t of touches) el.removeEventListener(t, touch)
    }
  }, [])

  // The hint: the whole drum bobs up a little and back (as a finger starting a swipe would move it). It's the
  // scroller that moves, not its rows: transforming a snap scroller's content makes the browser re-snap it.
  useEffect(() => {
    const el = scroller.current
    if (!hint || !open || !el || reducedMotion()) return
    const bob = el.animate([{ transform: 'translate3d(0, 0px, 0)' }, { transform: 'translate3d(0, -11px, 0)', offset: 0.4 }, { transform: 'translate3d(0, 0px, 0)' }], {
      // (slow motion stretches these by itself: `src/lib/debug.ts`)
      duration: 620,
      delay: hintDelay,
      easing: easeOutCSS,
    })
    const stop = () => bob.cancel()
    el.addEventListener('pointerdown', stop, { once: true })
    return () => {
      bob.cancel()
      el.removeEventListener('pointerdown', stop)
    }
  }, [hint, open, hintDelay])

  /** the row it's on right now (mid-scroll: the nearest) */
  const at = () => Math.round((scroller.current?.scrollTop ?? 0) / ROW)
  const go = (i: number) => {
    moved.current = performance.now()
    scroller.current?.scrollTo({ top: Math.min(values.length - 1, Math.max(0, i)) * ROW, behavior: reducedMotion() ? 'instant' : 'smooth' })
  }

  // A mouse drags the drum (a finger scrolls it natively, and never gets here): it follows the pointer, and
  // letting go lets it coast on at the speed it was thrown, slowing down, onto a value — as a finger's fling does.
  const mouse = useRef<{ y: number; top: number; moved: boolean; caught: boolean; last: number; t: number; v: number } | null>(null)
  const justDragged = useRef(false)
  const coasting = useRef(0)
  const stopCoasting = () => {
    const was = !!coasting.current
    cancelAnimationFrame(coasting.current)
    coasting.current = 0
    return was
  }
  useEffect(() => () => void stopCoasting(), [])
  const onMouseDrag = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      justDragged.current = false
      // (a press catches it mid-coast)
      const caught = stopCoasting()
      if (!open || e.pointerType !== 'mouse' || e.button !== 0 || !scroller.current) return
      mouse.current = { y: e.clientY, top: scroller.current.scrollTop, moved: false, caught, last: e.clientY, t: e.timeStamp, v: 0 }
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      const m = mouse.current
      const el = scroller.current
      if (!m || !el) return
      if (!m.moved) {
        if (Math.abs(e.clientY - m.y) < 4) return
        m.moved = true
        el.setPointerCapture(e.pointerId)
        // (snapping would pull it back under the pointer)
        el.style.scrollSnapType = 'none'
      }
      // its speed, in px of scroll per ms (smoothed over the last few moves)
      if (e.timeStamp > m.t) m.v = 0.6 * ((m.last - e.clientY) / (e.timeStamp - m.t)) + 0.4 * m.v
      m.last = e.clientY
      m.t = e.timeStamp
      moved.current = performance.now()
      el.scrollTop = m.top - (e.clientY - m.y)
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
      const m = mouse.current
      const el = scroller.current
      mouse.current = null
      if (!el || !m || (!m.moved && !m.caught)) return
      justDragged.current = true
      // (held still before letting go: no throw)
      const v = e.timeStamp - m.t > 80 ? 0 : m.v
      const from = el.scrollTop
      // Friction slows it by the same share every ms (K), so thrown at v it travels v / K — to the value nearest that.
      const K = 0.004
      const to = Math.min(values.length - 1, Math.max(0, Math.round((from + v / K) / ROW))) * ROW
      const land = () => {
        coasting.current = 0
        el.style.scrollSnapType = ''
        moved.current = performance.now()
        el.scrollTop = to
        setTimeout(() => check.current(), 200)
      }
      if (Math.abs(v) < 0.15) {
        // not thrown: it just rolls onto the nearest value
        el.style.scrollSnapType = ''
        go(to / ROW)
        setTimeout(() => check.current(), 250)
        return
      }
      if (reducedMotion()) return land()
      const t0 = performance.now()
      const tick = (now: number) => {
        const left = (to - from) * Math.exp(-K * (now - t0))
        if (Math.abs(left) < 0.5) return land()
        moved.current = now
        el.scrollTop = to - left
        coasting.current = requestAnimationFrame(tick)
      }
      coasting.current = requestAnimationFrame(tick)
    },
  }

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    // (the click that ends a mouse drag isn't a tap)
    if (justDragged.current) {
      justDragged.current = false
      return
    }
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-i]')
    if (!row || !open) return
    const i = Number(row.dataset.i)
    // a tap on the value above or below steps to it
    if (i !== at()) go(i)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!open) {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      onOpen?.()
      return
    }
    const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
    if (!d) return
    e.preventDefault()
    go(at() + d)
  }

  return (
    <div className={`wheel ${open ? 'open' : ''} ${changed ? 'changed' : ''}`}>
      {/* the drum is always its full height, centred on the value: closed, the box around it is just tall enough
          for that (so nothing scrolls or moves inside as the box grows) */}
      <div className="wheel-drum">
        <div
          ref={scroller}
          className="wheel-scroll"
          role="spinbutton"
          tabIndex={0}
          aria-readonly={!open || undefined}
          aria-label={label}
          aria-valuenow={value}
          aria-valuetext={text(value)}
          aria-valuemin={values[0]}
          aria-valuemax={values[values.length - 1]}
          {...onMouseDrag}
          onPointerCancel={onMouseDrag.onPointerUp}
          // (a mouse held down and dragged past the drum's edge makes the browser scroll it back by itself, as
          // when selecting text: there's nothing to select here)
          onMouseDown={(e) => {
            if (!open) return
            e.preventDefault()
            if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
          }}
          onClick={onClick}
          onKeyDown={onKeyDown}
        >
          {values.map((v, i) => (
            <div key={v} data-i={i} className={`wheel-row ${v === value ? 'on' : ''}`} aria-hidden={v !== value}>
              {render(v)}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
