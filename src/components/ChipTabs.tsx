import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'

/** the pill's move: quick, a touch past the chip, and back (--ease-pop in styles.css: a cubic-bezier with y > 1 —
 *  runs on the compositor) */
const MOVE = '0.42s var(--ease-pop)'

type Box = { x: number; w: number }

/**
 * A row of filter chips with one lime pill that slides to the chosen chip.
 * The pill carries its own copy of the labels, in dark ink, counter-moved so they stay put while the pill
 * travels: as it slides, each label turns dark exactly where the pill covers it (the iOS segmented-control
 * look), and nothing depends on stacking order — WebKit painted a z-index'd label under the moving pill.
 * The pill moves by `transform` with a CSS transition (compositor), not a Motion layoutId (JS, main thread),
 * and the row scrolls sideways to keep the chosen chip in view.
 */
export function ChipTabs({
  ids,
  active,
  onPick,
  labelOf = (id) => id,
  style,
}: {
  ids: string[]
  active?: string
  onPick: (id: string) => void
  labelOf?: (id: string) => string
  style?: CSSProperties
}) {
  const row = useRef<HTMLDivElement>(null)
  const [boxes, setBoxes] = useState<Box[] | null>(null)
  const [ready, setReady] = useState(false)
  const key = ids.join('|')
  useLayoutEffect(() => {
    const r = row.current
    if (!r) return
    const chips = Array.from(r.querySelectorAll<HTMLElement>('[data-id]'))
    const measure = () =>
      setBoxes((prev) => {
        const next = chips.map((el) => ({ x: el.offsetLeft, w: el.offsetWidth }))
        return prev && prev.length === next.length && prev.every((b, i) => b.x === next[i].x && b.w === next[i].w) ? prev : next
      })
    measure()
    // chips change size when the web font arrives (or the text changes): keep the pill on them
    const ro = new ResizeObserver(measure)
    chips.forEach((el) => ro.observe(el))
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [key])
  const at = boxes?.[ids.indexOf(active ?? '')]
  useLayoutEffect(() => {
    const r = row.current
    if (!r || !at) return
    // bring the chosen chip into view — sideways only (scrollIntoView would also scroll a sheet it sits in)
    const pad = 16
    if (at.x - pad < r.scrollLeft) r.scrollTo({ left: at.x - pad, behavior: 'smooth' })
    else if (at.x + at.w + pad > r.scrollLeft + r.clientWidth) r.scrollTo({ left: at.x + at.w + pad - r.clientWidth, behavior: 'smooth' })
    // first placement is instant; only later changes slide
    const t = setTimeout(() => setReady(true), 50)
    return () => clearTimeout(t)
  }, [at?.x, at?.w])

  const transition = ready ? `transform ${MOVE}, width ${MOVE}` : 'none'
  return (
    <div className="chip-tabs" role="tablist" ref={row} style={style}>
      {ids.map((id) => (
        <button key={id} data-id={id} role="tab" aria-selected={id === active} className="chip-tab" onClick={() => onPick(id)}>
          <span className="chip-tab-label">{labelOf(id)}</span>
        </button>
      ))}
      {at && boxes && (
        <span className="chip-tab-pill" aria-hidden style={{ width: at.w, transform: `translate3d(${at.x}px, 0, 0)`, transition }}>
          {/* the same labels, dark, laid exactly over the chips: the pill reveals them as it moves */}
          <span className="chip-tab-ink" style={{ transform: `translate3d(${-at.x}px, 0, 0)`, transition: ready ? `transform ${MOVE}` : 'none' }}>
            {ids.map((id, i) => (
              <span key={id} style={{ left: boxes[i].x, width: boxes[i].w }}>
                {labelOf(id)}
              </span>
            ))}
          </span>
        </span>
      )}
    </div>
  )
}
