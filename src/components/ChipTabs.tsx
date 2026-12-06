import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { easeOutCSS, translateX } from '../lib/motion'

/** the pill's move: quick, a touch past the chip, and back (--ease-pop in styles.css: a cubic-bezier with y > 1 —
 *  runs on the compositor) */
const MOVE = '0.42s var(--ease-pop)'
/** the same move for the chips themselves, when some come or go and the rest close up (WAAPI can't read a var) */
const SLIDE = { duration: 420, easing: 'cubic-bezier(0.34, 1.26, 0.64, 1)' }

type Box = { x: number; w: number }

/**
 * A row of filter chips with one lime pill that slides to the chosen chip.
 * The pill carries its own copy of the labels, in dark ink, counter-moved so they stay put while the pill
 * travels: as it slides, each label turns dark exactly where the pill covers it (the iOS segmented-control
 * look), and nothing depends on stacking order — WebKit painted a z-index'd label under the moving pill.
 * The pill moves by `transform` with a CSS transition (compositor), not a Motion layoutId (JS, main thread),
 * and the row scrolls sideways to keep the chosen chip in view.
 * The chips can change (a filter above leaves some with nothing to show): one that goes fades out where it was, one
 * that comes grows in, and the others slide into their new places — with the pill and its labels, on the same curve.
 */
export function ChipTabs({
  ids,
  active,
  onPick,
  labelOf = (id) => id,
  style,
  className = '',
  label,
}: {
  ids: string[]
  active?: string
  onPick: (id: string) => void
  labelOf?: (id: string) => string
  style?: CSSProperties
  /** `compact`: smaller chips, for a second row of filters */
  className?: string
  /** what the row filters by, for a screen reader (two rows in one place need telling apart) */
  label?: string
}) {
  const row = useRef<HTMLDivElement>(null)
  // where each chip is, by id (the last measured: on a change of chips, where they were)
  const [boxes, setBoxes] = useState<Record<string, Box> | null>(null)
  const measured = useRef<Record<string, Box> | null>(null)
  // chips that have just gone: a copy of each, fading out where it was
  const [leaving, setLeaving] = useState<(Box & { id: string })[]>([])
  const [ready, setReady] = useState(false)
  const key = ids.join('|')
  useLayoutEffect(() => {
    const r = row.current
    if (!r) return
    const chips = Array.from(r.querySelectorAll<HTMLElement>('[data-id]'))
    const before = measured.current
    if (before && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      const gone = Object.entries(before).filter(([id]) => !ids.includes(id))
      if (gone.length) setLeaving((was) => [...was.filter((g) => !ids.includes(g.id) && !before[g.id]), ...gone.map(([id, b]) => ({ id, ...b }))])
      for (const el of chips) {
        // (a change during the last one's slide: from where the chip is on screen right now)
        const shift = translateX(el)
        el.getAnimations().forEach((a) => a.cancel())
        const was = before[el.dataset.id!]
        if (!was) {
          el.animate([{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 300, easing: easeOutCSS, delay: 80 })
          continue
        }
        const dx = was.x + shift - el.offsetLeft
        if (Math.abs(dx) > 0.5) el.animate([{ transform: `translate3d(${dx}px, 0px, 0)` }, { transform: 'translate3d(0px, 0px, 0)' }], SLIDE)
      }
    }
    const measure = () =>
      setBoxes((prev) => {
        const next = Object.fromEntries(chips.map((el) => [el.dataset.id!, { x: el.offsetLeft, w: el.offsetWidth }]))
        const same = prev && Object.keys(prev).length === chips.length && chips.every((el) => prev[el.dataset.id!]?.x === next[el.dataset.id!].x && prev[el.dataset.id!]?.w === next[el.dataset.id!].w)
        measured.current = same ? prev : next
        return same ? prev : next
      })
    measure()
    // chips change size when the web font arrives (or the text changes): keep the pill on them
    const ro = new ResizeObserver(measure)
    chips.forEach((el) => ro.observe(el))
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [key])
  const at = boxes?.[active ?? '']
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
    <div className={`chip-tabs ${className}`} role="tablist" aria-label={label} ref={row} style={style}>
      {ids.map((id) => (
        <button key={id} data-id={id} role="tab" aria-selected={id === active} className="chip-tab" onClick={() => onPick(id)}>
          <span className="chip-tab-label">{labelOf(id)}</span>
        </button>
      ))}
      {leaving.map((g) => (
        <span
          key={g.id}
          className="chip-tab leaving"
          aria-hidden
          style={{ left: g.x, width: g.w }}
          onAnimationEnd={() => setLeaving((was) => was.filter((x) => x.id !== g.id))}
        >
          <span className="chip-tab-label">{labelOf(g.id)}</span>
        </span>
      ))}
      {at && boxes && (
        <span className="chip-tab-pill" aria-hidden style={{ width: at.w, transform: `translate3d(${at.x}px, 0, 0)`, transition }}>
          {/* the same labels, dark, laid exactly over the chips: the pill reveals them as it moves */}
          <span className="chip-tab-ink" style={{ transform: `translate3d(${-at.x}px, 0, 0)`, transition: ready ? `transform ${MOVE}` : 'none' }}>
            {ids.map((id) =>
              boxes[id] ? (
                <span key={id} style={{ width: boxes[id].w, transform: `translate3d(${boxes[id].x}px, 0, 0)`, transition: ready ? `transform ${MOVE}` : 'none' }}>
                  {labelOf(id)}
                </span>
              ) : null,
            )}
          </span>
        </span>
      )}
    </div>
  )
}
