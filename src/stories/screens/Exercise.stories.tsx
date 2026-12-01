import type { Meta, StoryObj } from '@storybook/react-vite'
import { SessionScreen } from '../../screens/Session'
import { mockNav, Phone, seed } from '../helpers'
import type { Session } from '../../store'

const meta: Meta = { title: 'Screens/Exercise', parameters: { layout: 'centered' } }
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
