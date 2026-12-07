import type { Meta, StoryObj } from '@storybook/react-vite'
import { Progress } from '../../../screens/Progress'
import { ExerciseProgress } from '../../../screens/ExerciseProgress'
import { mockNav, myWorkouts, Phone, seed } from '../../helpers'

const meta: Meta = { title: 'Screens/Browse/Progress', parameters: { layout: 'centered' } }
export default meta

export const ProgressOverview: StoryObj = {
  // your path's workouts, then the ones you built
  beforeEach: () => seed({ custom: myWorkouts() }),
  render: () => (
    <Phone>
      <Progress nav={mockNav()} program="upperlower" />
    </Phone>
  ),
}
export const ProgressExercise: StoryObj = {
  name: 'exercise graph',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <ExerciseProgress nav={mockNav()} program="fullbody" exercise="BACK SQUAT" />
    </Phone>
  ),
}
/** pull-ups with no weight: the reps are what change, so they're the headline and the graph */
export const ProgressBodyweight: StoryObj = {
  name: 'exercise graph, no weight',
  beforeEach: () =>
    seed({
      history: [6, 7, 8, 8, 10].map((reps, i) => ({
        t: Date.now() - (5 - i) * 7 * 86_400_000,
        program: 'upperlower' as const,
        week: i + 1,
        day: 0,
        ex: 'PULL-UP',
        weight: null,
        sets: 3,
        reps,
        unit: 'reps' as const,
      })),
    }),
  render: () => (
    <Phone>
      <ExerciseProgress nav={mockNav()} program="upperlower" exercise="PULL-UP" />
    </Phone>
  ),
}
