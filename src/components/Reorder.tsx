import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { debug } from '../lib/debug'
import { easeOut } from '../lib/motion'
import { haptic } from '../lib/haptics'
import { IconGrip } from './Icons'

/** what a row needs to render its drag handle */
export interface GripProps {
  onPointerDown: (e: PointerEvent) => void
  label: string
}

/** the drag handle (three-line grip) — put it at the end of a row */
export function Grip({ onPointerDown, label }: GripProps) {
  // A native listener on the grip itself, so it runs before anything further up — a sheet that can be dragged
  // closed listens on its own element, and a React handler (dispatched from the root) would come too late to
  // stop it. It also stops the press from counting as a tap on the row.
  const el = useRef<HTMLSpanElement>(null)
  const handler = useRef(onPointerDown)
  handler.current = onPointerDown
  useEffect(() => {
    const node = el.current
    if (!node) return
    const down = (e: PointerEvent) => {
      e.stopPropagation()
      handler.current(e)
    }
    node.addEventListener('pointerdown', down)
    return () => node.removeEventListener('pointerdown', down)
  }, [])
  return (
    <span
      ref={el}
      className="grip"
      role="button"
      aria-label={label}
      // a tap on the grip must not count as a tap on the row it sits in
      onClick={(e) => e.stopPropagation()}
    >
      <IconGrip size={20} />
    </span>
  )
}

// (stretched by ?debug=slow, like everything else, for checking it frame by frame)
const SETTLE = `transform ${0.2 * debug.slow}s cubic-bezier(0.23, 1, 0.32, 1)`
/** rows moved by something other than your finger (Reset putting the program's order back): slower, so you can
 *  follow each one to its place, starting a beat late so the sheet that caused it is out of the way */
const MOVE = (i: number): KeyframeAnimationOptions => ({ duration: 500, delay: 120 + 30 * i, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'backwards' })
const DROP_MS = 180

type Drag = {
  id: number
  from: number
  to: number
  y0: number
  /** where the finger is now (viewport) */
  y: number
  els: HTMLDivElement[]
  tops: number[]
  heights: number[]
  /** the list's scrolling box, if it scrolls: dragging near its top or bottom edge scrolls it */
  scroller: HTMLElement | null
  scroll0: number
  raf: number
}

/**
 * A list you reorder by dragging rows by their grip, like iOS. The lifted row follows the finger (a transform
 * written straight to the element); the rows it passes slide out of its way with a CSS transition, and on
 * release it drops into its slot. Transform only, so it stays smooth on iPhone. `onReorder` gets the move;
 * the parent re-renders the new order and this clears the transforms before that frame is painted.
 */
export function ReorderList<T>({
  items,
  keyOf,
  labelOf,
  renderRow,
  onReorder,
  className = 'list',
  style,
}: {
  items: T[]
  keyOf: (item: T) => string
  /** for the grip's accessible label: "Reorder {label}" */
  labelOf: (item: T) => string
  renderRow: (item: T, i: number, grip: GripProps) => ReactNode
  onReorder: (from: number, to: number) => void
  className?: string
  style?: CSSProperties
}) {
  // rows by key: rows that are leaving (collapsing out) stay in the DOM a moment, so an index would go stale
  const byKey = useRef(new Map<string, HTMLDivElement>())
  const drag = useRef<Drag | null>(null)
  const listEl = useRef<HTMLDivElement>(null)
  const fromDrag = useRef(false)
  const keys = items.map(keyOf)
  const order = keys.join('|')
  const rowsNow = () => keys.map((k) => byKey.current.get(k) ?? null)

  // where every row was before this render (read from the DOM while it still shows the old order), so rows
  // that move for any reason other than a drag — Reset putting the program's order back — can slide there
  const before = useRef<{ order: string; tops: Map<string, number> }>({ order, tops: new Map() })
  if (before.current.order !== order) {
    const tops = new Map<string, number>()
    byKey.current.forEach((el, k) => tops.set(k, el.offsetTop))
    before.current = { order, tops }
  }

  useLayoutEffect(() => {
    const els = rowsNow()
    const dragged = fromDrag.current
    fromDrag.current = false
    // after a drag the rows are already where they belong: drop the drag transforms before paint
    els.forEach((el) => {
      if (!el) return
      el.style.transition = 'none'
      el.style.transform = ''
      el.classList.remove('lifted')
    })
    if (dragged) return
    // anything else that moved rows: start each at its old place and let it slide to the new one
    // (one native animation per row, from its old place to its new one — compositor, no frame-timing tricks)
    const anims: Animation[] = []
    keys.forEach((k, i) => {
      const el = els[i]
      const was = before.current.tops.get(k)
      if (!el || was == null || was === el.offsetTop || typeof el.animate !== 'function') return
      anims.push(el.animate([{ transform: `translate3d(0px, ${was - el.offsetTop}px, 0)` }, { transform: 'translate3d(0px, 0px, 0)' }], MOVE(i)))
    })
    return () => anims.forEach((a) => a.cancel())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order])

  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    e.preventDefault()
    d.y = e.clientY
    update(d)
  }

  // while a row is held near the top or bottom edge of a list that scrolls, scroll it (faster the closer you get);
  // the row stays under the finger because its offset counts the scrolling too
  const autoScroll = () => {
    const d = drag.current
    if (!d) return
    const sc = d.scroller
    if (sc) {
      const r = sc.getBoundingClientRect()
      const edge = 64
      const v = d.y < r.top + edge ? -Math.min(1, (r.top + edge - d.y) / edge) : d.y > r.bottom - edge ? Math.min(1, (d.y - r.bottom + edge) / edge) : 0
      if (v) {
        const was = sc.scrollTop
        sc.scrollTop += v * 14
        if (sc.scrollTop !== was) update(d)
      }
    }
    d.raf = requestAnimationFrame(autoScroll)
  }

  const update = (d: Drag) => {
    const n = d.tops.length
    const top = d.tops[0]
    const bottom = d.tops[n - 1] + d.heights[n - 1]
    // keep the row inside the list
    const scrolled = (d.scroller?.scrollTop ?? 0) - d.scroll0
    const dy = Math.max(top - d.tops[d.from], Math.min(bottom - d.tops[d.from] - d.heights[d.from], d.y - d.y0 + scrolled))
    const centre = d.tops[d.from] + d.heights[d.from] / 2 + dy
    const minDy = top - d.tops[d.from]
    const maxDy = bottom - d.tops[d.from] - d.heights[d.from]
    let to = d.from
    for (let i = d.from + 1; i < n; i++) if (centre > d.tops[i] + d.heights[i] / 2) to = i
    for (let i = d.from - 1; i >= 0; i--) if (centre < d.tops[i] + d.heights[i] / 2) to = i
    // held against the top or bottom of the list: that's the first / last place (rows of different heights
    // can leave the centre short of the end row's middle)
    if (dy <= minDy + 0.5) to = 0
    else if (dy >= maxDy - 0.5) to = n - 1
    const lifted = d.els[d.from]
    lifted.style.transform = `translate3d(0px, ${dy}px, 0) scale(1.02)`
    if (to !== d.to) {
      d.to = to
      haptic('select')
      const h = d.heights[d.from]
      d.els.forEach((el, i) => {
        if (i === d.from) return
        const shift = d.from < i && i <= to ? -h : to <= i && i < d.from ? h : 0
        el.style.transform = `translate3d(0px, ${shift}px, 0)`
      })
    }
  }

  const end = (e: PointerEvent) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    drag.current = null
    cancelAnimationFrame(d.raf)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    const { from, to, tops, heights, els } = d
    const lifted = els[from]
    // drop into the slot it was over
    const offset = to > from ? tops[to] + heights[to] - tops[from] - heights[from] : to < from ? tops[to] - tops[from] : 0
    lifted.style.transition = `transform ${DROP_MS}ms cubic-bezier(0.23, 1, 0.32, 1)`
    lifted.style.transform = `translate3d(0px, ${offset}px, 0)`
    setTimeout(() => {
      if (from === to) {
        els.forEach((el) => {
          el.style.transition = 'none'
          el.style.transform = ''
          el.classList.remove('lifted')
        })
        return
      }
      fromDrag.current = true
      onReorder(from, to)
    }, DROP_MS)
  }

  const start = (i: number) => (e: PointerEvent) => {
    if (drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    const els = rowsNow()
    if (els.some((el) => !el)) return
    const rows = els as HTMLDivElement[]
    drag.current = {
      id: e.pointerId,
      from: i,
      to: i,
      y0: e.clientY,
      y: e.clientY,
      els: rows,
      tops: rows.map((el) => el.offsetTop),
      heights: rows.map((el) => el.offsetHeight),
      scroller: listEl.current?.closest<HTMLElement>('.sheet-scroll') ?? null,
      scroll0: listEl.current?.closest<HTMLElement>('.sheet-scroll')?.scrollTop ?? 0,
      raf: requestAnimationFrame(autoScroll),
    }
    rows.forEach((el, j) => {
      el.style.transition = j === i ? 'none' : SETTLE
    })
    rows[i].classList.add('lifted')
    rows[i].style.transform = 'translate3d(0px, 0px, 0) scale(1.02)'
    haptic('medium')
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  return (
    <div ref={listEl} className={className} style={{ position: 'relative', ...style }}>
      {/* rows grow in when added and collapse out when removed */}
      <AnimatePresence initial={false}>
        {items.map((item, i) => {
          const k = keys[i]
          return (
            <motion.div
              key={k}
              ref={(el: HTMLDivElement | null) => {
                if (el) byKey.current.set(k, el)
                else byKey.current.delete(k)
              }}
              className="cell reorder-row"
              style={{ padding: 0, gap: 0 }}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1, transition: { duration: 0.28 * debug.slow, ease: easeOut } }}
              exit={{ height: 0, opacity: 0, transition: { duration: 0.26 * debug.slow, ease: easeOut } }}
            >
              {renderRow(item, i, { onPointerDown: start(i), label: `Reorder ${labelOf(item)}` })}
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
