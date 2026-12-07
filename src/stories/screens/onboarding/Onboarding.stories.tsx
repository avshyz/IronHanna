import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { Setup } from '../../../screens/Setup'
import { beat, mockNav, Phone, seed, skipIntro } from '../../helpers'

/**
 * Onboarding and the Settings screens it shares: path (or no routine) → weekly goal → week (with a path).
 * The goal is suggested from the path, then it's yours: the path never changes it.
 */
const meta: Meta = { title: 'Screens/Onboarding/Setup', parameters: { layout: 'centered' } }
export default meta

const screen = (mode: Parameters<typeof Setup>[0]['mode']) => () => (
  <Phone>
    <Setup nav={mockNav()} mode={mode} />
  </Phone>
)

export const Onboarding: StoryObj = {
  beforeEach: () => seed({ onboarded: false, week: null, program: null }),
  render: screen('first'),
}

/** First run with a path: Upper / Lower, then the goal it suggests (its 4 workouts a week), then the week. */
export const OnboardingWithPath: StoryObj = {
  name: 'onboarding: a path',
  beforeEach: () => seed({ onboarded: false, week: null, program: null }),
  render: screen('first'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    skipIntro(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: /Upper \/ Lower/ }))
    await userEvent.click(canvas.getByRole('button', { name: 'Continue' }))
    await expect(await canvas.findByRole('button', { name: '4 a week' })).toHaveAttribute('aria-pressed', 'true')
    await beat()
    await userEvent.click(canvas.getByRole('button', { name: 'Continue' }))
    await canvas.findByRole('button', { name: 'Start week 1' })
  },
}

/** First run with no routine: just your own workouts. The goal starts at 3 a week, and that's the last step. */
export const OnboardingNoRoutine: StoryObj = {
  name: 'onboarding: no routine',
  beforeEach: () => seed({ onboarded: false, week: null, program: null }),
  render: screen('first'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    skipIntro(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: /Your own workouts/ }))
    await userEvent.click(canvas.getByRole('button', { name: 'Continue' }))
    await expect(await canvas.findByRole('button', { name: '3 a week' })).toHaveAttribute('aria-pressed', 'true')
    await canvas.findByRole('button', { name: 'Let’s go' })
  },
}

export const SwitchPath: StoryObj = {
  name: 'switch path',
  beforeEach: () => seed({}),
  render: screen('path'),
}

/** On a path, picking no routine ends the program. */
export const SwitchToNone: StoryObj = {
  name: 'switch path: to no routine',
  beforeEach: () => seed({}),
  render: screen('path'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: /Your own workouts/ }))
    await canvas.findByRole('button', { name: 'End program' })
  },
}

/** With no path (Settings → Pick a path): no routine is current; a path goes on to its week. */
export const PickPathFromNone: StoryObj = {
  name: 'pick a path (none yet)',
  beforeEach: () => seed({ program: null, weeklyGoal: 3 }),
  render: screen('path'),
}

/** …picking Full Body, then the week to start it from. Your goal stays 3 a week. */
export const PickPathWeek: StoryObj = {
  name: 'pick a path: its week',
  beforeEach: () => seed({ program: null, weeklyGoal: 3, week: 1 }),
  render: screen('path'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: /Full Body/ }))
    await userEvent.click(canvas.getByRole('button', { name: 'Continue' }))
    await canvas.findByRole('button', { name: 'Start week 1' })
  },
}

/** From Settings: the weekly goal on its own (workouts a calendar week that light the streak). */
export const WeeklyGoal: StoryObj = {
  name: 'weekly goal',
  beforeEach: () => seed({}),
  render: screen('goal'),
}

/** The weekly goal with no path: every workout counts toward it. */
export const WeeklyGoalNoPath: StoryObj = {
  name: 'weekly goal (no path)',
  beforeEach: () => seed({ program: null, weeklyGoal: 3 }),
  render: screen('goal'),
}

export const ChangeWeek: StoryObj = {
  name: 'change week',
  beforeEach: () => seed({}),
  render: screen('week'),
}
