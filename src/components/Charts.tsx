import { motion } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { haptic } from '../lib/haptics'

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(el)
    setW(el.getBoundingClientRect().width)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

function niceTicks(min: number, max: number, count = 4) {
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.1)
    min -= pad
    max += pad
  }
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 100) / 100)
  return ticks
}

export interface LinePoint {
  y: number
  label: string
  tip: ReactNode
}

const PAD = { top: 16, right: 14, bottom: 26, left: 38 }

/** Single-series line chart with touch crosshair + tooltip. */
export function LineChart({ points, height = 200, unit }: { points: LinePoint[]; height?: number; unit?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const lastActive = useRef<number | null>(null)

  const ys = points.map((p) => p.y)
  const ticks = niceTicks(Math.min(...ys), Math.max(...ys))
  const yMin = ticks[0]
  const yMax = ticks[ticks.length - 1]
  const iw = Math.max(0, width - PAD.left - PAD.right)
  const ih = height - PAD.top - PAD.bottom
  const x = (i: number) => PAD.left + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw)
  const y = (v: number) => PAD.top + ih - ((v - yMin) / (yMax - yMin || 1)) * ih
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.y)}`).join(' ')
  const area = points.length > 1 ? `${d} L${x(points.length - 1)},${PAD.top + ih} L${x(0)},${PAD.top + ih} Z` : ''

  const pick = (clientX: number) => {
    const el = ref.current
    if (!el || !points.length) return
    const rx = clientX - el.getBoundingClientRect().left
    const i = points.length === 1 ? 0 : Math.round(((rx - PAD.left) / iw) * (points.length - 1))
    const c = Math.max(0, Math.min(points.length - 1, i))
    if (c !== lastActive.current) haptic('tap')
    lastActive.current = c
    setActive(c)
  }

  return (
    <div
      ref={ref}
      style={{ position: 'relative', height, touchAction: 'pan-y' }}
      onPointerDown={(e) => pick(e.clientX)}
      onPointerMove={(e) => (e.pointerType === 'mouse' || e.buttons) && pick(e.clientX)}
      onPointerLeave={() => {
        setActive(null)
        lastActive.current = null
      }}
      onPointerUp={(e) => e.pointerType !== 'mouse' && setTimeout(() => setActive(null), 1600)}
      role="img"
      aria-label={`Line chart, ${points.length} points${unit ? ` in ${unit}` : ''}`}
    >
      {width > 0 && (
        <svg width={width} height={height} style={{ overflow: 'visible' }}>
          <defs>
            <linearGradient id="lc-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="0.5" strokeDasharray={t === yMin ? undefined : '2 4'} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--muted)" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {t}
              </text>
            </g>
          ))}
          <text x={x(0)} y={height - 6} textAnchor={points.length === 1 ? 'middle' : 'start'} fontSize="11" fill="var(--muted)">
            {points[0]?.label}
          </text>
          {points.length > 1 && (
            <text x={x(points.length - 1)} y={height - 6} textAnchor="end" fontSize="11" fill="var(--muted)">
              {points[points.length - 1].label}
            </text>
          )}
          {area && <motion.path d={area} fill="url(#lc-fill)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2, duration: 0.3 }} />}
          {points.length > 1 && (
            <motion.path
              d={d}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.5, ease: [0.77, 0, 0.175, 1] }}
            />
          )}
          {active != null && (
            <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + ih} stroke="var(--muted)" strokeWidth="1" strokeDasharray="3 3" />
          )}
          {points.map((p, i) => (
            <motion.circle
              key={i}
              cx={x(i)}
              cy={y(p.y)}
              r={active === i ? 6 : 4}
              fill="var(--accent)"
              stroke="var(--surface)"
              strokeWidth="2"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2, delay: 0.1 + (i / Math.max(1, points.length)) * 0.4 }}
            />
          ))}
        </svg>
      )}
      {active != null && width > 0 && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(x(active), 60), width - 60), top: y(points[active].y) }}>
          {points[active].tip}
        </div>
      )}
    </div>
  )
}

/** Vertical bars with values 0..max, a label under each, tap for tooltip. */
export function BarChart({
  bars,
  max,
  height = 140,
  highlight,
}: {
  bars: { label: string; value: number; tip: ReactNode }[]
  max: number
  height?: number
  highlight?: number
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const [grown, setGrown] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setGrown(true), 30)
    return () => clearTimeout(t)
  }, [])
  const bottom = 22
  const top = 8
  const ih = height - bottom - top
  const gap = 8
  const bw = bars.length ? (width - gap * (bars.length - 1)) / bars.length : 0
  return (
    <div ref={ref} style={{ position: 'relative', height }}>
      {width > 0 && (
        <svg width={width} height={height}>
          <line x1={0} x2={width} y1={top + ih} y2={top + ih} stroke="var(--line)" strokeWidth="0.5" />
          {bars.map((b, i) => {
            const bx = i * (bw + gap)
            const isHi = i === highlight
            return (
              <g
                key={i}
                onPointerDown={() => {
                  haptic('tap')
                  setActive(active === i ? null : i)
                }}
                style={{ cursor: 'pointer' }}
              >
                <rect x={bx} y={top} width={bw} height={ih + bottom} fill="transparent" />
                <rect x={bx} y={top} width={bw} height={ih} rx="4" fill="var(--surface-2)" />
                <text x={bx + bw / 2} y={height - 6} textAnchor="middle" fontSize="11" fill={isHi ? 'var(--text)' : 'var(--muted)'} fontWeight={isHi ? 600 : 400}>
                  {b.label}
                </text>
              </g>
            )
          })}
        </svg>
      )}
      {/* the bars themselves are HTML layered over the SVG so their grow-in is a compositor-only scaleY:
          each starts empty and shoots up (ease-in-out with a little overshoot), staggered left to right */}
      {width > 0 &&
        bars.map((b, i) => {
          const h = max > 0 ? (b.value / max) * ih : 0
          if (h <= 0) return null
          const isHi = i === highlight
          return (
            <motion.div
              key={i}
              aria-hidden
              style={{
                position: 'absolute',
                left: i * (bw + gap),
                top: top + ih - h,
                width: bw,
                height: h,
                borderRadius: 4,
                background: isHi || active === i ? 'var(--accent)' : 'rgba(212,255,58,.55)',
                transformOrigin: '50% 100%',
                pointerEvents: 'none',
              }}
              // driven by `grown`, not `initial`: the tab switcher's AnimatePresence initial={false} would skip it
              initial={false}
              animate={{ transform: grown ? 'scaleY(1)' : 'scaleY(0)' }}
              transition={grown ? { duration: 0.6, ease: [0.65, 0, 0.35, 1.35], delay: 0.1 + i * 0.06 } : { duration: 0 }}
            />
          )
        })}
      {/* the bars themselves are HTML layered over the SVG so their grow-in is a compositor-only scaleY:
          each starts empty and shoots up (ease-in-out with a little overshoot), staggered left to right */}
      {width > 0 &&
        bars.map((b, i) => {
          const h = max > 0 ? (b.value / max) * ih : 0
          if (h <= 0) return null
          const isHi = i === highlight
          return (
            <motion.div
              key={i}
              aria-hidden
              style={{
                position: 'absolute',
                left: i * (bw + gap),
                top: top + ih - h,
                width: bw,
                height: h,
                borderRadius: 4,
                background: isHi || active === i ? 'var(--accent)' : 'rgba(212,255,58,.55)',
                transformOrigin: '50% 100%',
                pointerEvents: 'none',
              }}
              // driven by `grown`, not `initial`: the tab switcher's AnimatePresence initial={false} would skip it
              initial={false}
              animate={{ transform: grown ? 'scaleY(1)' : 'scaleY(0)' }}
              transition={grown ? { duration: 0.6, ease: [0.65, 0, 0.35, 1.35], delay: 0.1 + i * 0.06 } : { duration: 0 }}
            />
          )
        })}
      {active != null && width > 0 && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(active * (bw + gap) + bw / 2, 56), width - 56), top: top + ih - (max ? (bars[active].value / max) * ih : 0) }}>
          {bars[active].tip}
        </div>
      )}
    </div>
  )
}

/** Tiny trend line for list rows. */
export function Sparkline({ values, width = 64, height = 26 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return <svg width={width} height={height} />
  const min = Math.min(...values)
  const max = Math.max(...values)
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (width - 4) + 2, height - 3 - ((v - min) / (max - min || 1)) * (height - 6)])
  const d = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px},${py}`).join(' ')
  const [lx, ly] = pts[pts.length - 1]
  return (
    <svg width={width} height={height} aria-hidden>
      <motion.path d={d} fill="none" stroke="var(--accent)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={lx} cy={ly} r="2.5" fill="var(--accent)" />
    </svg>
  )
}
