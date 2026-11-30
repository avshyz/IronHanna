import type { Meta, StoryObj } from '@storybook/react-vite'
import { Home } from '../screens/Home'
import { Picker } from '../screens/Picker'
import { SessionScreen } from '../screens/Session'
import { Finish } from '../screens/Finish'
import { Progress } from '../screens/Progress'
import { ExerciseProgress } from '../screens/ExerciseProgress'
import { Setup } from '../screens/Setup'
import { mockNav, Phone, sampleHistory, seed } from './helpers'
import type { Session } from '../store'

/** Full screens in a phone frame, backed by seeded local data. */
const meta: Meta = {
  title: 'Screens',
  parameters: { layout: 'centered' },
}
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

export const Onboarding: StoryObj = {
  beforeEach: () => seed({ week: null, program: null }),
  render: () => (
    <Phone>
      <Setup nav={mockNav()} mode="first" />
    </Phone>
  ),
}

export const HomeSplash: StoryObj = {
  name: 'Home',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

/** Path workouts in order, then a redo and a workout from another routine done this week. */
export const HomeThisWeekExtras: StoryObj = {
  name: 'Home — redo & other routine this week',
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
  name: 'Home — week complete',
  beforeEach: () => seed({ week: 6, sessions: [...sampleHistory().sessions, ...fullWeek(6)], completed: { upperlower: { 4: [0, 1, 2, 3], 5: [0, 1, 2, 3], 6: [0, 1, 2, 3] } } }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

export const HomeProgramComplete: StoryObj = {
  name: 'Home — program complete',
  beforeEach: () => seed({ week: 8, sessions: fullWeek(8), completed: { upperlower: { 8: [0, 1, 2, 3] } } }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

export const HomeStaleWeek: StoryObj = {
  name: 'Home — week dragging on (nudge)',
  beforeEach: () => seed({ week: 6, sessions: fullWeek(6, 9).slice(0, 2), completed: { upperlower: { 6: [0, 1] } } }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

export const HomeWithResume: StoryObj = {
  name: 'Home — resume workout',
  beforeEach: () => seed({ session: session() }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

export const WorkoutPicker: StoryObj = {
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Picker nav={mockNav()} />
    </Phone>
  ),
}

export const Exercise: StoryObj = {
  beforeEach: () => seed({ session: session() }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}

/** Machine taken? Swap opens the book's alternatives (each with a YouTube link) and Skip. */
export const SwapSheet: StoryObj = {
  name: 'Exercise — swap or skip',
  beforeEach: () => seed({ session: session() }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} initialSheet="swap" />
    </Phone>
  ),
}

export const ExerciseSwapped: StoryObj = {
  name: 'Exercise — swapped',
  beforeEach: () => seed({ session: session({ current: 0, status: ['pending', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending'], swaps: ['TRAP BAR DEADLIFT', null, null, null, null, null, null] }) }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}

export const SwitchPath: StoryObj = {
  name: 'Settings — switch path',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Setup nav={mockNav()} mode="path" />
    </Phone>
  ),
}

export const ExerciseResting: StoryObj = {
  name: 'Exercise — resting',
  beforeEach: () => seed({ session: session({ restEndsAt: Date.now() + 75_000, restTotal: 90 }) }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}

export const WorkoutComplete: StoryObj = {
  name: 'Workout complete — PRs',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Finish
        nav={mockNav()}
        weekDone
        log={{
          t: Date.now(),
          program: 'fullbody',
          week: 6,
          day: 2,
          done: 6,
          skipped: 1,
          sets: 18,
          volume: 6400,
          durationSec: 3120,
          prs: [
            { ex: 'BARBELL BENCH PRESS', weight: 80, prev: 77.5 },
            { ex: 'BACK SQUAT', weight: 100, prev: 97.5 },
          ],
        }}
      />
    </Phone>
  ),
}

export const ProgressOverview: StoryObj = {
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Progress nav={mockNav()} program="upperlower" />
    </Phone>
  ),
}

export const ProgressExercisesTab: StoryObj = {
  name: 'Progress — exercises tab',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Progress nav={mockNav()} program="upperlower" tab="exercises" />
    </Phone>
  ),
}

export const ProgressExercise: StoryObj = {
  name: 'Progress — exercise graph',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <ExerciseProgress nav={mockNav()} program="fullbody" exercise="BACK SQUAT" />
    </Phone>
  ),
}
