import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { SettingsSheet } from '../../../screens/Home'
import { mockNav, PhoneStage, seed } from '../../helpers'

/**
 * Settings: the path (or none), its week, and the weekly goal, each changed on its own. With no path it says
 * None, and there's no week to change.
 */
const meta: Meta = { title: 'Screens/Home/Settings', parameters: { layout: 'centered' } }
export default meta

function SettingsDemo() {
  const [open, setOpen] = useState(true)
  return (
    <PhoneStage>
      <button className="btn btn-secondary" style={{ padding: '0 24px' }} onClick={() => setOpen(true)}>
        Open Settings
      </button>
      <SettingsSheet open={open} onClose={() => setOpen(false)} nav={mockNav()} />
    </PhoneStage>
  )
}

export const OnAPath: StoryObj = {
  name: 'On a path',
  beforeEach: () => seed({ week: 6, weeklyGoal: 3 }),
  render: () => <SettingsDemo />,
}

export const NoPath: StoryObj = {
  name: 'No path',
  beforeEach: () => seed({ program: null, weeklyGoal: 3 }),
  render: () => <SettingsDemo />,
}
