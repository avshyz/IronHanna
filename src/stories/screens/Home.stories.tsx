import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { Home } from '../../screens/Home'
import { FreezeSplash } from '../../components/FreezeSplash'
import { mockNav, Phone, sampleHistory, seed } from '../helpers'
import { weekStart } from '../../lib/streak'
import type { SessionLog } from '../../store'
import type { Session } from '../../store'

const meta: Meta = { title: 'Screens/Home', parameters: { layout: 'centered' } }
export default meta

const session = (patch: Partial<Session> = {}): Session => ({
  program: 'fullbody',
  week: 6,
  day: 1,
  startedAt: Date.now() - 23 * 60_000,
  current: 3,
  status: ['done', 'done', 'skipped', 'pending', 'pending', 'pending', 'pending'],
  setsDone: [3, 3, 0, 1, 0, 0, 0],
  restEndsAt: null,
  restTotal: 0,
  ...patch,
})

export const HomeSplash: StoryObj = {
  name: 'Default',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}
export const HomeThisWeekExtras: StoryObj = {
  name: 'Redo & other routine this week',
  beforeEach: () => {
    const base = sampleHistory()
    const now = Date.now()
    const extra = (program: 'upperlower' | 'fullbody' | 'bodypart', day: number, hoursAgo: number) => ({
      t: now - hoursAgo * 3_600_000,
      startedAt: now - hoursAgo * 3_600_000 - 3_000_000,
      program,
      week: 6,
      day,
      done: 7,
      skipped: 0,
      sets: 21,
      volume: 0,
      durationSec: 3000,
    })
    seed({
      sessions: [...base.sessions, { ...extra('upperlower', 2, 50), done: 5, skipped: 2 }, extra('bodypart', 0, 30), extra('upperlower', 0, 5)],
      history: base.history,
      completed: { fullbody: { 1: [0, 1, 2], 2: [0, 1, 2], 3: [0, 1] }, upperlower: { 4: [0, 1, 2, 3], 5: [0, 1, 3], 6: [0, 2] }, bodypart: { 6: [0] } },
    })
  },
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

const fullWeek = (week: number, daysAgo = 1) =>
  [0, 1, 2, 3].map((day) => ({
    t: Date.now() - (daysAgo * 24 - day) * 3_600_000,
    startedAt: Date.now() - (daysAgo * 24 - day) * 3_600_000 - 3_000_000,
    program: 'upperlower' as const,
    week,
    day,
    done: 7,
    skipped: 0,
    sets: 21,
    volume: 0,
    durationSec: 3000,
  }))
export const HomeWeekComplete: StoryObj = {
  name: 'Week complete',
  beforeEach: () => seed({ week: 6, sessions: [...sampleHistory().sessions, ...fullWeek(6)], completed: { upperlower: { 4: [0, 1, 2, 3], 5: [0, 1, 2, 3], 6: [0, 1, 2, 3] } } }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}
export const HomeProgramComplete: StoryObj = {
  name: 'Program complete',
  beforeEach: () => seed({ week: 8, sessions: fullWeek(8), completed: { upperlower: { 8: [0, 1, 2, 3] } } }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}
export const HomeStaleWeek: StoryObj = {
  name: 'Next-week nudge (week dragging on)',
  beforeEach: () => seed({ week: 6, sessions: fullWeek(6, 9).slice(0, 2), completed: { upperlower: { 6: [0, 1] } } }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}
export const HomeWithResume: StoryObj = {
  name: 'Resume workout',
  beforeEach: () => seed({ session: session() }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

// ---- weekly streak -------------------------------------------------------------------------------

const DAY = 86_400_000
/** `n` workouts in the calendar week `weeksAgo` weeks before the one containing `now` */
const inWeek = (now: number, weeksAgo: number, n: number): SessionLog[] =>
  Array.from({ length: n }, (_, i) => {
    const t = weekStart(now) - weeksAgo * 7 * DAY + (i + 1) * DAY - 1
    return { t, startedAt: t - 3_000_000, program: 'upperlower', week: 6, day: i % 4, done: 7, skipped: 0, sets: 21, volume: 0, durationSec: 3000 }
  })

/** pretend the story opened on Saturday noon this week, so "days left" is 2 — the clock keeps running from
 *  there, so the countdown on the danger card ticks (undone on cleanup) */
const onSaturday = () => {
  const real = Date.now
  const opened = real()
  const sat = new Date(weekStart(opened) + 5 * DAY + 12 * 3_600_000).getTime()
  Date.now = () => sat + (real() - opened)
  return () => {
    Date.now = real
  }
}

/** Three calendar weeks in a row at the path's 4 workouts/week. */
export const HomeStreak: StoryObj = {
  name: 'Streak',
  beforeEach: () => seed({ sessions: [1, 2, 3].flatMap((w) => inWeek(Date.now(), w, 4)), completed: { upperlower: { 6: [] } } }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

/** Saturday, 0 of 4 done this week: can't make it by Sunday → the streak-freeze pill. */
export const HomeStreakInDanger: StoryObj = {
  name: 'Streak in danger',
  beforeEach: () => {
    const restore = onSaturday()
    seed({ sessions: [1, 2].flatMap((w) => inWeek(Date.now(), w, 4)), completed: { upperlower: { 6: [] } } })
    return restore
  },
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

/** The freeze drawer, opened from the danger pill. */
export const HomeStreakFreeze: StoryObj = {
  ...HomeStreakInDanger,
  name: 'Streak freeze drawer',
  play: async ({ canvasElement }) => {
    await new Promise((r) => setTimeout(r, 600))
    canvasElement.querySelector<HTMLButtonElement>('.nudge.danger .nudge-go')?.click()
  },
}

/** After "He approved": this week is frozen, the streak holds. */
export const HomeStreakFrozen: StoryObj = {
  name: 'Streak frozen this week',
  beforeEach: () => {
    const restore = onSaturday()
    seed({ sessions: [1, 2].flatMap((w) => inWeek(Date.now(), w, 4)), freezes: [weekStart(Date.now())], completed: { upperlower: { 6: [] } } })
    return restore
  },
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

/** Plays the freeze splash on a tap (browsers only allow sound after one), and again on the next tap. */
function FreezeDemo({ weeks }: { weeks: number }) {
  const [run, setRun] = useState(0)
  const [playing, setPlaying] = useState(false)
  return (
    <Phone>
      {/* a transformed box keeps the splash (position: fixed) inside the phone frame, as a screen does */}
      <div style={{ position: 'absolute', inset: 0, transform: 'translateZ(0)', display: 'grid', placeItems: 'center' }}>
        <button
          className="btn btn-swap"
          style={{ padding: '0 28px' }}
          onClick={() => {
            setRun((n) => n + 1)
            setPlaying(true)
          }}
        >
          Freeze a {weeks} week streak
        </button>
        {playing && <FreezeSplash key={run} weeks={weeks} onDone={() => setPlaying(false)} />}
      </div>
    </Phone>
  )
}

/** After "He approved": the flame turns into a snowflake and the streak turns ice blue. */
export const HomeFreezeSplash: StoryObj = {
  name: 'Streak freeze splash',
  render: () => <FreezeDemo weeks={2} />,
}
