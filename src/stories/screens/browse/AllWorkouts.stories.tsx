import type { Meta, StoryObj } from '@storybook/react-vite'
import { Picker } from '../../../screens/Picker'
import { mockNav, Phone, seed } from '../../helpers'

const meta: Meta = { title: 'Screens/Browse/All workouts', parameters: { layout: 'centered' } }
export default meta

export const WorkoutPicker: StoryObj = {
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Picker nav={mockNav()} />
    </Phone>
  ),
}
