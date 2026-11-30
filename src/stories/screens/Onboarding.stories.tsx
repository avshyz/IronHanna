import type { Meta, StoryObj } from '@storybook/react-vite'
import { Setup } from '../../screens/Setup'
import { mockNav, Phone, seed } from '../helpers'

const meta: Meta = { title: 'Screens/Onboarding', parameters: { layout: 'centered' } }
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
