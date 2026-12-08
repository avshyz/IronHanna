import type { Meta, StoryObj } from '@storybook/react-vite'
import { SessionScreen } from '../../../screens/Session'
import { mockNav, Phone, seed } from '../../helpers'
import type { Session } from '../../../store'
import { PROGRAMS, prescriptionFor } from '../../../data'

const meta: Meta = { title: 'Screens/Workout/Exercise', parameters: { layout: 'centered' } }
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

export const Exercise: StoryObj = {
  beforeEach: () => seed({ session: session() }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}
export const SwapSheet: StoryObj = {
  name: 'swap or skip',
  beforeEach: () => seed({ session: session() }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} initialSheet="swap" />
    </Phone>
  ),
}
export const ExerciseSwapped: StoryObj = {
  name: 'swapped',
  beforeEach: () => seed({ session: session({ current: 0, status: ['pending', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending'], swaps: ['TRAP BAR DEADLIFT', null, null, null, null, null, null] }) }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}
export const ExerciseResting: StoryObj = {
  name: 'resting',
  beforeEach: () => seed({ session: session({ restEndsAt: Date.now() + 75_000, restTotal: 90 }) }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}

/** Three earlier exercises skipped: the tile beside Next up counts them and opens the overview. */
export const ExerciseSeveralSkipped: StoryObj = {
  name: 'Several skipped',
  beforeEach: () => seed({ session: session({ current: 4, status: ['skipped', 'done', 'skipped', 'skipped', 'pending', 'pending', 'pending'], setsDone: [0, 3, 0, 0, 1, 0, 0] }) }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}

/** Something skipped and a long name next: beside the skipped tile the name takes two lines instead of being cut. */
export const ExerciseSkippedLongNext: StoryObj = {
  name: 'Skipped, long next name',
  beforeEach: () => seed({ session: session({ current: 0, status: ['pending', 'pending', 'pending', 'skipped', 'pending', 'pending', 'pending'], setsDone: [0, 0, 0, 0, 0, 0, 0] }) }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}

/**
 * The busiest the screen gets: the current exercise was swapped (so the "use it every time?" prompt is up)
 * and three earlier ones were skipped.
 */
export const ExerciseSwappedAndSkipped: StoryObj = {
  name: 'Swapped + several skipped',
  beforeEach: () =>
    seed({
      session: session({
        current: 4,
        status: ['skipped', 'done', 'skipped', 'skipped', 'pending', 'pending', 'pending'],
        setsDone: [0, 3, 0, 0, 0, 0, 0],
        swaps: [null, null, null, null, 'CLOSE-GRIP BENCH PRESS', null, null],
      }),
    }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} initialFreshSwaps={['4:CLOSE-GRIP BENCH PRESS']} />
    </Phone>
  ),
}

/** Full Body #2, week 6, with Face Pulls added at the end (the fullbody day the other stories use) */
const withAdded = (): Partial<Session> => {
  const base = PROGRAMS.fullbody.weeks[5][1].exercises
  const exercises = [...base, prescriptionFor('SEATED FACE PULL', 'fullbody', 6)]
  return {
    exercises,
    added: exercises.map((_, i) => i === base.length),
    status: exercises.map((_, i) => (i < 2 ? 'done' : 'pending')),
    setsDone: exercises.map((_, i) => (i < 2 ? 3 : 0)),
    swaps: exercises.map(() => null),
    current: 2,
  }
}

/** The workout overview after adding an exercise: violet + badge, a grip on every row to drag it into place. */
export const OverviewWithAdded: StoryObj = {
  name: 'Overview · added exercise',
  beforeEach: () => seed({ session: session(withAdded()) }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} initialSheet="overview" />
    </Phone>
  ),
}

/** On an added exercise: violet title and icon with a + badge. */
export const AddedExercise: StoryObj = {
  name: 'Added exercise',
  beforeEach: () => seed({ session: session({ ...withAdded(), current: 7 }) }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}

/** A workout just started: the warm-up counts down first, with Skip and +1 min; at zero the first exercise comes in. */
export const WarmUp: StoryObj = {
  name: 'Warm-up',
  beforeEach: () =>
    seed({
      session: session({ current: 0, status: Array(7).fill('pending'), setsDone: Array(7).fill(0), warmupEndsAt: Date.now() + 252_000, warmupTotal: 300 }),
    }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}

/** An exercise held for time (Plank, 3 × 20s hold): the hold's timer in the middle of the screen, play to start it. */
export const Hold: StoryObj = {
  name: 'A hold (plank)',
  beforeEach: () =>
    seed({
      week: 4,
      session: session({
        program: 'upperlower',
        week: 4,
        day: 2,
        current: 6,
        status: ['done', 'done', 'done', 'done', 'done', 'done', 'pending'],
        setsDone: [3, 3, 3, 3, 3, 3, 1],
      }),
    }),
  render: () => (
    <Phone>
      <SessionScreen nav={mockNav()} />
    </Phone>
  ),
}
