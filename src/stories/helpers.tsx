import { fn } from 'storybook/test'
import { Fragment, useState, type ReactNode } from 'react'
import type { Nav } from '../App'
import { setState, type CustomWorkout, type LogEntry, type SessionLog, type State } from '../store'

export const mockNav = (): Nav => ({ go: fn(), replace: fn(), back: fn(), home: fn() })

/** A 390×844 phone viewport that hosts a full screen. */
export function Phone({ children }: { children: ReactNode }) {
  return (
    <div className="app" style={{ width: 390, height: 844, borderRadius: 44, boxShadow: '0 0 0 10px #1c1c1e, 0 30px 80px rgba(0,0,0,.6)' }}>
      {children}
    </div>
  )
}

/**
 * A phone with its content centred. The transformed box keeps anything position: fixed (sheets, splashes)
 * inside the phone frame, as a screen does.
 */
export function PhoneStage({ children }: { children: ReactNode }) {
  return (
    <Phone>
      <div style={{ position: 'absolute', inset: 0, transform: 'translateZ(0)', display: 'grid', placeItems: 'center' }}>{children}</div>
    </Phone>
  )
}

/** Plays something (a splash) on a tap, and again on the next tap — browsers only allow sound after one. */
export function TapToPlay({ label, className = 'btn-primary', play }: { label: ReactNode; className?: string; play: (onDone: () => void) => ReactNode }) {
  const [run, setRun] = useState(0)
  const [playing, setPlaying] = useState(false)
  return (
    <PhoneStage>
      <button
        className={`btn ${className}`}
        style={{ padding: '0 28px' }}
        onClick={() => {
          setRun((n) => n + 1)
          setPlaying(true)
        }}
      >
        {label}
      </button>
      {playing && <Fragment key={run}>{play(() => setPlaying(false))}</Fragment>}
    </PhoneStage>
  )
}

/** A narrow card-width canvas for single components. */
export function Canvas({ children, width = 358 }: { children: ReactNode; width?: number }) {
  return <div style={{ width, padding: 16, background: '#000', color: '#fff', fontFamily: 'var(--font)' }}>{children}</div>
}

const DAY = 86_400_000
const now = Date.now()

/** Six weeks of believable history — Full Body for weeks 1–3, then a switch to Upper/Lower — for graphs, PRs and the path timeline. */
export function sampleHistory(): { history: LogEntry[]; sessions: SessionLog[] } {
  const history: LogEntry[] = []
  const sessions: SessionLog[] = []
  const lifts: [string, number, number, number][] = [
    ['BACK SQUAT', 60, 2.5, 6],
    ['BARBELL BENCH PRESS', 45, 2.5, 8],
    ['LAT PULLDOWN', 40, 2.5, 10],
    ['ROMANIAN DEADLIFT', 50, 5, 10],
    ['DUMBBELL SUPINATED CURL', 10, 1, 10],
    ['STANDING CALF RAISE', 40, 0, 10],
  ]
  for (let w = 1; w <= 6; w++) {
    const t = now - (6 - w) * 7 * DAY - 2 * DAY
    const startedAt = t - 3300 * 1000
    lifts.forEach(([ex, base, step, reps], i) => {
      // a stall in week 4 makes the lines more realistic
      const weight = base + step * (w >= 4 ? w - 1 : w)
      history.push({ t: startedAt + (i + 1) * 8 * 60_000, sid: startedAt, program: w <= 3 ? 'fullbody' : 'upperlower', week: w, day: 0, ex, weight, sets: 3, reps, unit: 'reps' })
    })
    sessions.push({ t, startedAt, program: w <= 3 ? 'fullbody' : 'upperlower', week: w, day: 0, done: 7, skipped: 0, sets: 21, volume: 5200 + w * 300, durationSec: 3300, prs: w > 1 && w !== 4 ? [{ ex: 'BACK SQUAT', weight: 60 + 2.5 * w, prev: 60 + 2.5 * (w - 1) }] : [] })
  }
  return { history, sessions }
}

/** a finished workout at time `t` (for seeding the week and the streak) */
export const logAt = (program: SessionLog['program'], week: number, day: number, t: number): SessionLog => ({
  t,
  startedAt: t - 3_000_000,
  program,
  week,
  day,
  done: 7,
  skipped: 0,
  sets: 21,
  volume: 0,
  durationSec: 3000,
})

export function seed(patch: Partial<State>) {
  setState({
    onboarded: true,
    program: 'upperlower',
    week: 6,
    // (what an earlier story set doesn't carry over)
    weeklyGoal: undefined,
    custom: [],
    unit: 'kg',
    sound: false,
    weights: { 'BACK SQUAT': 75, 'BARBELL BENCH PRESS': 57.5, 'LAT PULLDOWN': 52.5 },
    completed: { fullbody: { 1: [0, 1, 2], 2: [0, 1, 2], 3: [0, 1] }, upperlower: { 4: [0, 1, 2, 3], 5: [0, 1, 3], 6: [0] } },
    session: null,
    cycleStart: {},
    pins: {},
    freezes: [],
    ...sampleHistory(),
    ...patch,
  })
}

/** Workouts of your own: a push, a pull and a leg day. */
export const myWorkouts = (): CustomWorkout[] => [
  { id: 1, title: 'Push Day', exercises: ['BARBELL BENCH PRESS', 'DUMBBELL INCLINE PRESS', 'OVERHEAD PRESS', 'CABLE TRICEP KICKBACK'] },
  { id: 2, title: 'Pull Day', exercises: ['LAT PULLDOWN', 'CABLE SEATED ROW', 'EZ BAR CURL', 'SEATED FACE PULL'] },
  { id: 3, title: 'Leg Day', exercises: ['BACK SQUAT', 'ROMANIAN DEADLIFT', 'LEG EXTENSION', 'STANDING CALF RAISE'] },
]

/** Onboarding's intro (the logo building) is skipped as a tap would: on to the path picker. */
export function skipIntro(root: HTMLElement) {
  root.querySelector<HTMLElement>('div[aria-hidden="true"][style*="z-index: 50"]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
}

/** a beat, for a screen or a sheet to arrive before the next tap */
export const beat = (ms = 450) => new Promise((r) => setTimeout(r, ms))
