import { cubicBezier } from 'framer-motion'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { debug } from '../lib/debug'
import { reducedMotion } from '../lib/motion'
import { RollingNumber } from './UI'

/**
 * A progress ring that fills clockwise from the top: the program week's on Home (how many of its workouts are
 * done), and the streak card's (this calendar week's workouts toward the streak).
 *
 * It fills on the compositor (rule 7), so it never animates the SVG stroke: the arc is two half rings, each
 * spinning (transform: rotate) inside a half-width clip — the right half's fills the first 180°, then the left
 * half's the rest — with a round cap at each end (the start one fixed, the end one spinning with the fill).
 * Each spin is one WAAPI animation of sampled keyframes with a linear easing, the wait before it held at the
 * start of its keyframes (a WAAPI `delay` that runs out while the main thread is busy never starts).
 *
 * With `fillMs` it's a timer (a hold's, on the exercise screen): it fills at an even pace over that long, and
 * does so with reduced motion too (it's the time going by, not decoration). With `drop`, emptying has weight: it
 * lingers a beat, then falls away fast and lands hard (`DROP_MS`) instead of the usual even sweep.
 */

/** in the 64-unit viewBox (drawn at any size) */
const R = 26
const STROKE = 7
const C = 2 * Math.PI * R
/** each half overlaps its neighbour by this much (degrees), so the halves meet without a seam */
const EPS = 1.5
/** the second half stops this short of its clip's edge (degrees), so it leaves no hairline at 6 o'clock while
 * it waits its turn; the end cap covers the lag, and the start cap the gap at the top when the ring is full */
const LAG = 2
const fillEase = cubicBezier(0.65, 0, 0.35, 1)
/** a `drop`: how long emptying takes, and its ease — a slow start, then accelerating to the end */
export const DROP_MS = 520
const dropEase = cubicBezier(0.7, 0, 0.84, 0)
const SAMPLES = 30

/** the round end's radius as an angle along the ring (degrees) */
const CAP = (STROKE / 2 / R) * (180 / Math.PI)

/**
 * Where each moving part sits for a fill of `deg` degrees (0–360). The ink runs from 12 o'clock to the
 * fraction, round ends included: the start's round end begins at 12 (its centre `CAP` after it — the whole
 * fill is turned by `CAP`) and the tip of the far end lands on the fraction, so three quarters ends exactly at
 * 9 o'clock. `end` is the far cap's centre in the turned fill, `2 × CAP` short of the fraction.
 */
const pose = (deg: number) => {
  const end = Math.max(0, deg - 2 * CAP)
  return {
    right: `rotate(${180 + Math.min(end, 180)}deg)`,
    left: `rotate(${Math.max(0, end - 180)}deg)`,
    cap: `rotate(${end}deg)`,
    // nothing at all at 0 (not even the two caps' dots)
    opacity: Math.min(1, deg / 8),
    // full: one whole circle over the halves, so where they meet leaves no hairline at any pixel density
    whole: deg >= 360 ? 1 : 0,
  }
}

type Run = { anim?: Animation; d: number; T: number; a: number; b: number; ease: (p: number) => number }

/** where a running fill has got to (degrees), by its animation's own clock */
const degNow = (run: Run) => {
  const t = Number(run.anim?.currentTime ?? 0) / debug.slow - run.d
  if (t <= 0) return run.a
  return run.a + (run.b - run.a) * run.ease(Math.min(1, t / run.T))
}

/** an arc of the ring from `from`° to `to`° (clockwise from the top) */
function Arc({ from, to, size, color }: { from: number; to: number; size: number; color: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} style={{ display: 'block', transform: 'rotate(-90deg)' }}>
      <circle
        cx="32"
        cy="32"
        r={R}
        fill="none"
        stroke={color}
        strokeWidth={STROKE}
        strokeDasharray={`${(C * (to - from)) / 360} ${C}`}
        strokeDashoffset={(-C * from) / 360}
      />
    </svg>
  )
}

/** the round end of the arc, at the top */
function Cap({ size, color }: { size: number; color: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} style={{ display: 'block' }}>
      <circle cx="32" cy={32 - R} r={STROKE / 2} fill={color} />
    </svg>
  )
}

export function WeekRing({
  done,
  total,
  from,
  delay = 0,
  onLanded,
  size = 68,
  color = 'var(--accent)',
  track = 'var(--accent-soft)',
  fillMs,
  drop = false,
  label = `${done} of ${total} workouts done this week`,
  center = (n) => (
    <span className="num ring-num" style={{ fontSize: 17 }}>
      <RollingNumber value={n} />/{total}
    </span>
  ),
}: {
  done: number
  total: number
  size?: number
  color?: string
  track?: string
  /** what it says to a screen reader */
  label?: string
  /** what sits in the middle, given the count it shows (which changes as a fill arrives) */
  center?: (shown: number) => ReactNode
  /** the count it starts at, filling to `done` (on mount) */
  from?: number
  /** how long it waits before that first fill, in seconds */
  delay?: number
  /** the fill has arrived */
  onLanded?: () => void
  /** a timer: filling takes this long (ms), at an even pace — read when the count changes */
  fillMs?: number
  /** emptying falls away with weight (see above) */
  drop?: boolean
}) {
  const SIZE = size
  const abs = { position: 'absolute', top: 0, left: 0, width: SIZE, height: SIZE } as const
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
  // (read when a fill starts: a timer's length doesn't restart a fill that's running)
  const timed = useRef(fillMs)
  timed.current = fillMs
  const drops = useRef(drop)
  drops.current = drop

  const ring = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const right = useRef<HTMLDivElement>(null)
  const left = useRef<HTMLDivElement>(null)
  const cap = useRef<HTMLDivElement>(null)
  const whole = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const now = performance.now()
    const a = deg.current
    deg.current = target
    const timer = timed.current != null && target > a
    if (a === target || (reducedMotion() && !timer)) {
      run.current = null
      setShown(done)
      landed.current?.()
      return
    }
    const d = Math.max(0, (startAt - now) / debug.slow)
    const dropping = drops.current && target < a
    const T = timer ? Math.max(1, timed.current!) : dropping ? DROP_MS : 450 + (500 * Math.abs(target - a)) / 360
    const ease = timer ? (p: number) => p : dropping ? dropEase : fillEase
    const thisRun: Run = { d, T, a, b: target, ease }
    run.current = thisRun
    const hold = d / (d + T)
    const frames = (f: (deg: number) => Keyframe) => {
      const k: Keyframe[] = [{ ...f(a), offset: 0 }]
      if (d > 0) k.push({ ...f(a), offset: hold })
      for (let i = 1; i <= SAMPLES; i++) {
        const p = i / SAMPLES
        k.push({ ...f(a + (target - a) * ease(p)), offset: hold + (1 - hold) * p })
      }
      return k
    }
    const timing = { duration: d + T, easing: 'linear' }
    const anims = [
      right.current?.animate(frames((x) => ({ transform: pose(x).right })), timing),
      left.current?.animate(frames((x) => ({ transform: pose(x).left })), timing),
      cap.current?.animate(frames((x) => ({ transform: pose(x).cap })), timing),
      fill.current?.animate(frames((x) => ({ opacity: pose(x).opacity })), timing),
      whole.current?.animate(frames((x) => ({ opacity: pose(x).whole })), timing),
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
      aria-label={label}
      data-fill={Math.round(target)}
      style={{ position: 'relative', width: SIZE, height: SIZE, flex: 'none' }}
    >
      <svg viewBox="0 0 64 64" width={SIZE} height={SIZE} style={{ display: 'block' }}>
        <circle cx="32" cy="32" r={R} fill="none" stroke={track} strokeWidth={STROKE} />
      </svg>
      <div ref={fill} style={{ ...abs, opacity: p.opacity, transform: `rotate(${CAP}deg)` }}>
        {/* the first half: spins in from the left, shown only on the right */}
        <div style={{ ...abs, left: SIZE / 2, width: SIZE / 2, overflow: 'hidden' }}>
          <div ref={right} style={{ ...abs, left: -SIZE / 2, transform: p.right }}>
            <Arc from={0} to={180 + EPS} size={SIZE} color={color} />
          </div>
        </div>
        {/* the second half: spins in from the right, shown only on the left */}
        <div style={{ ...abs, width: SIZE / 2, overflow: 'hidden' }}>
          <div ref={left} style={{ ...abs, transform: p.left }}>
            <Arc from={-EPS} to={180 - LAG} size={SIZE} color={color} />
          </div>
        </div>
        <div style={abs}>
          <Cap size={SIZE} color={color} />
        </div>
        <div ref={cap} data-part="cap" style={{ ...abs, transform: p.cap }}>
          <Cap size={SIZE} color={color} />
        </div>
        <div ref={whole} style={{ ...abs, opacity: p.whole }}>
          <svg viewBox="0 0 64 64" width={SIZE} height={SIZE} style={{ display: 'block' }}>
            <circle cx="32" cy="32" r={R} fill="none" stroke={color} strokeWidth={STROKE} />
          </svg>
        </div>
      </div>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>{center(shown)}</div>
    </div>
  )
}
