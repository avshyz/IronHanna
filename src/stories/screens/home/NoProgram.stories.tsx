import type { Meta, StoryObj } from '@storybook/react-vite'
import { userEvent, within } from 'storybook/test'
import { Home, OwnWorkoutsEmpty } from '../../../screens/Home'
import { weekStart } from '../../../lib/streak'
import type { SessionLog } from '../../../store'
import { beat, Canvas, logAt, mockNav, myWorkouts, Phone, seed } from '../../helpers'

/**
 * Home with no path (no routine at onboarding, or the program ended): the streak across the top — this
 * calendar week toward your weekly goal — then the workouts you built, or how to build one.
 */
const meta: Meta = { title: 'Screens/Home/No program', parameters: { layout: 'centered' } }
export default meta

const DAY = 86_400_000
/** `n` of your own workouts in the calendar week `weeksAgo` weeks back (0: this one, done before now) */
const ownIn = (weeksAgo: number, n: number): SessionLog[] =>
  Array.from({ length: n }, (_, i) => {
    const t = weeksAgo === 0 ? Date.now() - (i + 1) * 3_600_000 : weekStart(Date.now()) - weeksAgo * 7 * DAY + (i + 1) * DAY
    return logAt('custom', 1, myWorkouts()[i % 3].id, t)
  })

const home = () => (
  <Phone>
    <Home nav={mockNav()} />
  </Phone>
)

/** Three workouts of your own, a 2-week streak at 3 a week, one done this week. */
export const YourWorkouts: StoryObj = {
  name: 'Your workouts',
  beforeEach: () => seed({ program: null, week: 1, weeklyGoal: 3, custom: myWorkouts(), sessions: [...ownIn(2, 3), ...ownIn(1, 3), ...ownIn(0, 1)], history: [], completed: {} }),
  render: home,
}

/** This week's goal reached: the card says so. */
export const GoalReached: StoryObj = {
  name: 'Goal reached this week',
  beforeEach: () => seed({ program: null, week: 1, weeklyGoal: 3, custom: myWorkouts(), sessions: [...ownIn(1, 3), ...ownIn(0, 3)], history: [], completed: {} }),
  render: home,
}

/** No path and nothing built yet: an empty state that makes a workout. */
export const Empty: StoryObj = {
  name: 'Nothing built yet',
  beforeEach: () => seed({ program: null, week: 1, weeklyGoal: 3, custom: [], sessions: [], history: [], completed: {} }),
  render: home,
}

/** Create a workout: a new one of your own opens in its drawer, ready to edit (left empty, it isn't kept). */
export const CreateWorkout: StoryObj = {
  name: 'Nothing built yet: Create a workout',
  beforeEach: Empty.beforeEach,
  render: home,
  play: async ({ canvasElement }) => {
    await beat(600)
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Create a workout' }))
  },
}

/** Week 8 done: End program asks first. Confirmed, Home turns into the one above (Your workouts). */
export const EndProgram: StoryObj = {
  name: 'Program complete: End program',
  beforeEach: () =>
    seed({
      week: 8,
      weeklyGoal: 4,
      custom: myWorkouts(),
      sessions: [0, 1, 2, 3].map((d) => logAt('upperlower', 8, d, Date.now() - (24 - d) * 3_600_000)),
      completed: { upperlower: { 8: [0, 1, 2, 3] } },
    }),
  render: home,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'End program' }, { timeout: 3000 }))
  },
}

/** The empty state on its own. */
export const EmptyCard: StoryObj = {
  name: 'Empty state card',
  render: () => (
    <Canvas>
      <OwnWorkoutsEmpty onCreate={() => {}} />
    </Canvas>
  ),
}
