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
