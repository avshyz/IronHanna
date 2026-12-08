import type { Meta, StoryObj } from '@storybook/react-vite'
import { useArgs } from 'storybook/preview-api'
import { fn } from 'storybook/test'
import { SettingsSheet } from '../../../screens/Home'
import { mockNav, PhoneStage, seed } from '../../helpers'

/**
 * Settings: the path (or none), its week, and the weekly goal, each changed on its own. With no path it says
 * None, and there's no week to change.
 */
type Args = { open: boolean; onClose: () => void }
type Story = StoryObj<Args>

/** The sheet is open as the story starts; closed, `open` brings it back. */
const meta: Meta<Args> = { title: 'Screens/Home/Settings', parameters: { layout: 'centered' }, args: { open: true, onClose: fn() }, argTypes: { open: { control: 'boolean' } } }
export default meta

/** (Storybook's hooks: in the story's render only) */
function Render() {
  const [{ open, onClose }, update] = useArgs<Args>()
  const close = () => {
    onClose()
    update({ open: false })
  }
  return (
    <PhoneStage>
      <SettingsSheet open={open} onClose={close} nav={mockNav()} />
    </PhoneStage>
  )
}

export const OnAPath: Story = {
  name: 'On a path',
  beforeEach: () => seed({ week: 6, weeklyGoal: 3 }),
  render: Render,
}

export const NoPath: Story = {
  name: 'No path',
  beforeEach: () => seed({ program: null, weeklyGoal: 3 }),
  render: Render,
}
