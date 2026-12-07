import type { Meta, StoryObj } from '@storybook/react-vite'
import { Setup } from '../../../screens/Setup'
import { mockNav, Phone, seed } from '../../helpers'

const meta: Meta = { title: 'Screens/Onboarding/Setup', parameters: { layout: 'centered' } }
export default meta

export const Onboarding: StoryObj = {
  beforeEach: () => seed({ week: null, program: null }),
  render: () => (
    <Phone>
      <Setup nav={mockNav()} mode="first" />
    </Phone>
  ),
}
export const SwitchPath: StoryObj = {
  name: 'switch path',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Setup nav={mockNav()} mode="path" />
    </Phone>
  ),
}
/** From Settings: the weekly goal on its own (workouts a calendar week that light the streak). */
export const WeeklyGoal: StoryObj = {
  name: 'weekly goal',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Setup nav={mockNav()} mode="goal" />
    </Phone>
  ),
}
export const ChangeWeek: StoryObj = {
  name: 'change week',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Setup nav={mockNav()} mode="week" />
    </Phone>
  ),
}
