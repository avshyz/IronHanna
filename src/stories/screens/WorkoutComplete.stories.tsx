import type { Meta, StoryObj } from '@storybook/react-vite'
import { Finish } from '../../screens/Finish'
import { mockNav, Phone, seed } from '../helpers'

const meta: Meta = { title: 'Screens/Workout Complete', parameters: { layout: 'centered' } }
export default meta

export const WorkoutComplete: StoryObj = {
  name: 'PRs',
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
