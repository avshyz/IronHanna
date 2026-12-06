import { cubicBezier } from 'framer-motion'
import { useLayoutEffect, useRef, useState } from 'react'
import { debug } from '../lib/debug'
import { reducedMotion } from '../lib/motion'
import { RollingNumber } from './UI'

/**
 * The week's ring on Home: how many of this week's workouts are done, filling clockwise from the top.
 *
 * It fills on the compositor (rule 7), so it never animates the SVG stroke: the arc is two half rings, each
 * spinning (transform: rotate) inside a half-width clip — the right half's fills the first 180°, then the left
 * half's the rest — with a round cap at each end (the start one fixed, the end one spinning with the fill).
 * Each spin is one WAAPI animation of sampled keyframes with a linear easing, the wait before it held at the
 * start of its keyframes (a WAAPI `delay` that runs out while the main thread is busy never starts).
 */

const SIZE = 68
/** in the 64-unit viewBox */
const R = 26
const STROKE = 7
const C = 2 * Math.PI * R
/** each half overlaps its neighbour by this much (degrees), so the halves meet without a seam */
const EPS = 1.5
const fillEase = cubicBezier(0.65, 0, 0.35, 1)
const SAMPLES = 30

/** where each moving part sits for a fill of `deg` degrees (0–360) */
const pose = (deg: number) => ({
  right: `rotate(${180 + Math.min(deg, 180)}deg)`,
  left: `rotate(${Math.max(0, deg - 180)}deg)`,
  cap: `rotate(${deg}deg)`,
  // nothing at all at 0 (not even the two caps' dots)
  opacity: Math.min(1, deg / 8),
})

type Run = { anim?: Animation; d: number; T: number; a: number; b: number }

/** where a running fill has got to (degrees), by its animation's own clock */
const degNow = (run: Run) => {
  const t = Number(run.anim?.currentTime ?? 0) / debug.slow - run.d
  if (t <= 0) return run.a
  return run.a + (run.b - run.a) * fillEase(Math.min(1, t / run.T))
}

/** an arc of the ring from `from`° to `to`° (clockwise from the top) */
function Arc({ from, to }: { from: number; to: number }) {
  return (
    <svg viewBox="0 0 64 64" width={SIZE} height={SIZE} style={{ display: 'block', transform: 'rotate(-90deg)' }}>
      <circle
        cx="32"
        cy="32"
        r={R}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={STROKE}
        strokeDasharray={`${(C * (to - from)) / 360} ${C}`}
        strokeDashoffset={(-C * from) / 360}
      />
    </svg>
  )
}

/** the round end of the arc, at the top */
function Cap() {
  return (
    <svg viewBox="0 0 64 64" width={SIZE} height={SIZE} style={{ display: 'block' }}>
      <circle cx="32" cy={32 - R} r={STROKE / 2} fill="var(--accent)" />
    </svg>
  )
}

const abs = { position: 'absolute', top: 0, left: 0, width: SIZE, height: SIZE } as const

export function WeekRing({
  done,
  total,
  from,
  delay = 0,
  onLanded,
}: {
  done: number
  total: number
  /** the count it starts at, filling to `done` (on mount) */
  from?: number
  /** how long it waits before that first fill, in seconds */
  delay?: number
  /** the fill has arrived */
  onLanded?: () => void
}) {
  const fracDeg = (n: number) => (total ? Math.min(1, n / total) * 360 : 0)
  const target = fracDeg(done)
  // the first fill waits until then; later changes go at once
  const [startAt] = useState(() => performance.now() + delay * 1000 * debug.slow)
  /** where the next fill starts: where the last one went, or where it was stopped */
  const deg = useRef(from != null ? fracDeg(from) : target)
  const run = useRef<Run | null>(null)
  // the number rolls on as the fill arrives
  const [shown, setShown] = useState(from ?? done)
  const landed = useRef(onLanded)
  landed.current = onLanded

  const ring = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const right = useRef<HTMLDivElement>(null)
  const left = useRef<HTMLDivElement>(null)
  const cap = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const now = performance.now()
    const a = deg.current
    deg.current = target
    if (a === target || reducedMotion()) {
      run.current = null
      setShown(done)
      landed.current?.()
      return
    }
    const d = Math.max(0, (startAt - now) / debug.slow)
    const T = 450 + (500 * Math.abs(target - a)) / 360
    const thisRun: Run = { d, T, a, b: target }
    run.current = thisRun
    const hold = d / (d + T)
    const frames = (f: (deg: number) => Keyframe) => {
      const k: Keyframe[] = [{ ...f(a), offset: 0 }]
      if (d > 0) k.push({ ...f(a), offset: hold })
      for (let i = 1; i <= SAMPLES; i++) {
        const p = i / SAMPLES
        k.push({ ...f(a + (target - a) * fillEase(p)), offset: hold + (1 - hold) * p })
      }
      return k
    }
    const timing = { duration: d + T, easing: 'linear' }
    const anims = [
      right.current?.animate(frames((x) => ({ transform: pose(x).right })), timing),
      left.current?.animate(frames((x) => ({ transform: pose(x).left })), timing),
      cap.current?.animate(frames((x) => ({ transform: pose(x).cap })), timing),
      fill.current?.animate(frames((x) => ({ opacity: pose(x).opacity })), timing),
    ]
    // filling up lands with a small pulse
    if (target > a) {
      const span = d + T + 360
      anims.push(
        ring.current?.animate(
          [
            { transform: 'scale(1)', offset: 0 },
            { transform: 'scale(1)', offset: (d + T) / span, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            { transform: 'scale(1.08)', offset: (d + T + 120) / span, easing: 'cubic-bezier(0.45, 0, 0.55, 1)' },
            { transform: 'scale(1)', offset: 1 },
          ],
          { duration: span, easing: 'linear' },
        ),
      )
    }
    // what follows the fill goes by the fill's own clock (not a timer, which can drift from it)
    thisRun.anim = anims[2]
    thisRun.anim?.finished.then(
      () => {
        if (run.current !== thisRun) return
        run.current = null
        setShown(done)
        landed.current?.()
      },
      () => {}, // cancelled: a new fill took over
    )
    return () => {
      // interrupted (a new count, or React re-running the effect): the next fill starts from here
      if (run.current === thisRun) {
        deg.current = degNow(thisRun)
        run.current = null
      }
      anims.forEach((x) => x?.cancel())
    }
  }, [target, done, startAt])

  // at rest it shows where it's going; a fill's animations hold it where it was until they run
  const p = pose(target)
  return (
    <div
      ref={ring}
      role="img"
      aria-label={`${done} of ${total} workouts done this week`}
      data-fill={Math.round(target)}
      style={{ position: 'relative', width: SIZE, height: SIZE, flex: 'none' }}
    >
      <svg viewBox="0 0 64 64" width={SIZE} height={SIZE} style={{ display: 'block' }}>
        <circle cx="32" cy="32" r={R} fill="none" stroke="var(--accent-soft)" strokeWidth={STROKE} />
      </svg>
      <div ref={fill} style={{ ...abs, opacity: p.opacity }}>
        {/* the first half: spins in from the left, shown only on the right */}
        <div style={{ ...abs, left: SIZE / 2, width: SIZE / 2, overflow: 'hidden' }}>
          <div ref={right} style={{ ...abs, left: -SIZE / 2, transform: p.right }}>
            <Arc from={0} to={180 + EPS} />
          </div>
        </div>
        {/* the second half: spins in from the right, shown only on the left */}
        <div style={{ ...abs, width: SIZE / 2, overflow: 'hidden' }}>
          <div ref={left} style={{ ...abs, transform: p.left }}>
            <Arc from={-EPS} to={180} />
          </div>
        </div>
        <div style={abs}>
          <Cap />
        </div>
        <div ref={cap} data-part="cap" style={{ ...abs, transform: p.cap }}>
          <Cap />
        </div>
      </div>
      <div className="num" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 17 }}>
        <span>
          <RollingNumber value={shown} />/{total}
        </span>
      </div>
    </div>
  )
}
