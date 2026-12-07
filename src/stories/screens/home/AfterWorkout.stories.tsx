import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useState } from 'react'
import { forgetRings, Home } from '../../../screens/Home'
import { weekStart } from '../../../lib/streak'
import type { SessionLog, State } from '../../../store'
import { logAt, mockNav, myWorkouts, Phone, seed } from '../../helpers'

/**
 * Back on Home after finishing a workout: Home shows what it showed before for a moment, then (as when the
 * Finish screen slides away) comes back with the new counts — each ring holds the old one for a beat, then
 * fills, the week's first and the streak's just after. Replay runs it again.
 */
const meta: Meta = { title: 'Screens/Home/After a workout', parameters: { layout: 'centered' } }
export default meta

const DAY = 86_400_000
const MIN = 60_000

/** Upper / Lower workouts of program `week`, `minsAgo` minutes ago each (so they're in this calendar week) */
const today = (week: number, days: number[], minsAgo = 180) => days.map((d, i) => logAt('upperlower', week, d, Date.now() - (minsAgo - i * 20) * MIN))

/** a full calendar week of Upper / Lower (4 workouts) `weeksAgo` weeks back, logged as program `week` */
const fullWeekAgo = (weeksAgo: number, week: number): SessionLog[] =>
  [0, 1, 2, 3].map((d) => logAt('upperlower', week, d, weekStart(Date.now()) - weeksAgo * 7 * DAY + (d + 1) * DAY))

/** Home before the workout, then Home after it (remounted, as coming back from the Finish screen) */
function AfterWorkout({ before, after }: { before: Partial<State>; after: Partial<State> }) {
  const [stage, setStage] = useState({ run: 0, done: false })
  useEffect(() => {
    if (stage.done) return
    // the workout: a moment on the old Home, then back with the new counts
    const t = setTimeout(() => {
      seed(after)
      setStage((s) => ({ ...s, done: true }))
    }, 1400)
    return () => clearTimeout(t)
  }, [stage])
  return (
    <div style={{ display: 'grid', gap: 16, justifyItems: 'center' }}>
      <Phone>
        <Home key={`${stage.run}-${stage.done}`} nav={mockNav()} />
      </Phone>
      <button
        className="btn btn-secondary"
        style={{ padding: '0 24px' }}
        onClick={() => {
          forgetRings()
          seed(before)
          setStage((s) => ({ run: s.run + 1, done: false }))
        }}
      >
        Replay
      </button>
    </div>
  )
}

const story = (before: Partial<State>, after: Partial<State>): StoryObj => ({
  beforeEach: () => {
    forgetRings()
    seed(before)
  },
  render: () => <AfterWorkout before={before} after={after} />,
})

/** No streak yet: the week goes 1 → 2 of 4, and so does the streak's ring ("2 more before Monday"). */
export const StreakAtZero: StoryObj = {
  ...story(
    { week: 6, sessions: today(6, [0]), completed: { upperlower: { 6: [0] } } },
    { week: 6, sessions: today(6, [0, 1]), completed: { upperlower: { 6: [0, 1] } } },
  ),
  name: 'Streak 0: both rings fill a step',
}

/**
 * Two weeks of streak, 3 of 4 this week; the workout was another routine's: the program week stays at 3/4,
 * while the streak's ring fills all the way round and pulses, the streak rolls 2 → 3, and the ring makes way
 * for the flame: 🔥 3 ("lit this week").
 */
const twoWeeks = [...fullWeekAgo(2, 4), ...fullWeekAgo(1, 5)]
const done = { 4: [0, 1, 2, 3], 5: [0, 1, 2, 3], 6: [0, 1, 2] }
export const StreakFullOtherWorkout: StoryObj = {
  ...story(
    { week: 6, sessions: [...twoWeeks, ...today(6, [0, 1, 2])], completed: { upperlower: done } },
    {
      week: 6,
      sessions: [...twoWeeks, ...today(6, [0, 1, 2]), logAt('fullbody', 6, 0, Date.now() - 5 * MIN)],
      completed: { upperlower: done, fullbody: { 6: [0] } },
    },
  ),
  name: 'Streak fills to 100% (another routine’s workout)',
}

/** A streak of 1 and nothing yet this calendar week (an empty ring), then the week's first workout: 0 → 1 of 4. */
const lastWeek = fullWeekAgo(1, 5)
export const StreakOneEmpty: StoryObj = {
  ...story(
    { week: 6, sessions: lastWeek, completed: { upperlower: { 5: [0, 1, 2, 3], 6: [] } } },
    { week: 6, sessions: [...lastWeek, ...today(6, [0], 5)], completed: { upperlower: { 5: [0, 1, 2, 3], 6: [0] } } },
  ),
  name: 'Streak 1, from an empty ring',
}

/** No path: your own workouts, 2 of 3 this week, then the third — the wide card's ring fills, pulses and goes: 🔥 2. */
const ownWeekAgo = [0, 1, 2].map((d) => logAt('custom', 1, 1, weekStart(Date.now()) - 7 * DAY + (d + 1) * DAY))
export const StreakLitNoPath: StoryObj = {
  ...story(
    { program: null, week: 1, weeklyGoal: 3, custom: myWorkouts(), sessions: [...ownWeekAgo, ...today(1, [0, 1]).map((x) => ({ ...x, program: 'custom' as const, day: 1 }))], completed: {} },
    {
      program: null,
      week: 1,
      weeklyGoal: 3,
      custom: myWorkouts(),
      sessions: [...ownWeekAgo, ...today(1, [0, 1, 2]).map((x) => ({ ...x, program: 'custom' as const, day: 2 }))],
      completed: {},
    },
  ),
  name: 'No path: the week lit',
}
