import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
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

const SETTLE = 'transform 0.2s cubic-bezier(0.23, 1, 0.32, 1)'
const DROP_MS = 180

type Drag = { id: number; from: number; to: number; y0: number; tops: number[]; heights: number[] }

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
  const rows = useRef<(HTMLDivElement | null)[]>([])
  const drag = useRef<Drag | null>(null)

  const clear = () =>
    rows.current.forEach((el) => {
      if (!el) return
      el.style.transition = 'none'
      el.style.transform = ''
      el.classList.remove('lifted')
    })
  // after a reorder renders, every row is where it belongs: drop the drag transforms before paint
  const order = items.map(keyOf).join('|')
  useLayoutEffect(clear, [order])

  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    e.preventDefault()
    const n = d.tops.length
    const top = d.tops[0]
    const bottom = d.tops[n - 1] + d.heights[n - 1]
    // keep the row inside the list
    const dy = Math.max(top - d.tops[d.from], Math.min(bottom - d.tops[d.from] - d.heights[d.from], e.clientY - d.y0))
    const centre = d.tops[d.from] + d.heights[d.from] / 2 + dy
    let to = d.from
    for (let i = d.from + 1; i < n; i++) if (centre > d.tops[i] + d.heights[i] / 2) to = i
    for (let i = d.from - 1; i >= 0; i--) if (centre < d.tops[i] + d.heights[i] / 2) to = i
    const lifted = rows.current[d.from]
    if (lifted) lifted.style.transform = `translate3d(0px, ${dy}px, 0) scale(1.02)`
    if (to !== d.to) {
      d.to = to
      haptic('select')
      const h = d.heights[d.from]
      rows.current.forEach((el, i) => {
        if (!el || i === d.from) return
        const shift = d.from < i && i <= to ? -h : to <= i && i < d.from ? h : 0
        el.style.transform = `translate3d(0px, ${shift}px, 0)`
      })
    }
  }

  const end = (e: PointerEvent) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    drag.current = null
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    const { from, to, tops, heights } = d
    const lifted = rows.current[from]
    // drop into the slot it was over
    const offset = to > from ? tops[to] + heights[to] - tops[from] - heights[from] : to < from ? tops[to] - tops[from] : 0
    if (lifted) {
      lifted.style.transition = `transform ${DROP_MS}ms cubic-bezier(0.23, 1, 0.32, 1)`
      lifted.style.transform = `translate3d(0px, ${offset}px, 0)`
    }
    setTimeout(() => {
      if (from === to) clear()
      else onReorder(from, to)
    }, DROP_MS)
  }

  const start = (i: number) => (e: PointerEvent) => {
    if (drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    const els = rows.current.slice(0, items.length)
    if (els.some((el) => !el)) return
    drag.current = {
      id: e.pointerId,
      from: i,
      to: i,
      y0: e.clientY,
      tops: els.map((el) => el!.offsetTop),
      heights: els.map((el) => el!.offsetHeight),
    }
    els.forEach((el, j) => {
      el!.style.transition = j === i ? 'none' : SETTLE
    })
    els[i]!.classList.add('lifted')
    els[i]!.style.transform = 'translate3d(0px, 0px, 0) scale(1.02)'
    haptic('medium')
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  return (
    <div className={className} style={{ position: 'relative', ...style }}>
      {items.map((item, i) => (
        <div
          key={keyOf(item)}
          ref={(el) => {
            rows.current[i] = el
          }}
          className="cell reorder-row"
          style={{ padding: 0, gap: 0 }}
        >
          {renderRow(item, i, { onPointerDown: start(i), label: `Reorder ${labelOf(item)}` })}
        </div>
      ))}
    </div>
  )
}
