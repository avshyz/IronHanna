import type { Meta, StoryObj } from '@storybook/react-vite'
import { Home } from '../../../screens/Home'
import { FreezeSplash } from '../../../components/FreezeSplash'
import { mockNav, Phone, seed, TapToPlay } from '../../helpers'
import { weekStart } from '../../../lib/streak'
import type { SessionLog } from '../../../store'

/** The weekly streak's card beside the week's: calendar weeks (Mon–Sun) with the path's workouts, any routine. */
const meta: Meta = { title: 'Screens/Home/Streak', parameters: { layout: 'centered' } }
export default meta

const DAY = 86_400_000
/** `n` workouts in the calendar week `weeksAgo` weeks before the one containing `now` */
const inWeek = (now: number, weeksAgo: number, n: number): SessionLog[] =>
  Array.from({ length: n }, (_, i) => {
    const t = weekStart(now) - weeksAgo * 7 * DAY + (i + 1) * DAY - 1
    // logged as the program week that many weeks back, so this one (week 6) starts empty
    return { t, startedAt: t - 3_000_000, program: 'upperlower', week: 6 - weeksAgo, day: i % 4, done: 7, skipped: 0, sets: 21, volume: 0, durationSec: 3000 }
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

/** A streak of 1 (last calendar week lit), and nothing yet this week: its ring is empty. */
export const HomeStreakOneEmpty: StoryObj = {
  name: 'Streak 1, empty ring (new week)',
  beforeEach: () => seed({ sessions: inWeek(Date.now(), 1, 4), completed: { upperlower: { 5: [0, 1, 2, 3], 6: [] } } }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

/** Saturday, 0 of 4 done this week: can't make it before Monday → the streak-freeze pill. */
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

/** After "He approved": the flame turns into a snowflake and the streak turns ice blue. Played on a tap (and again on
 *  the next: browsers only allow sound after one). */
export const HomeFreezeSplash: StoryObj<{ weeks: number }> = {
  name: 'Streak freeze splash',
  args: { weeks: 2 },
  argTypes: { weeks: { control: { type: 'number', min: 1 } } },
  render: ({ weeks }) => (
    <TapToPlay label={`Freeze a ${weeks} week streak`} className="btn-swap" play={(onDone) => <FreezeSplash weeks={weeks} onDone={onDone} />} />
  ),
}
