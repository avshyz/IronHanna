import type { Meta, StoryObj } from '@storybook/react-vite'
import { useArgs } from 'storybook/preview-api'
import { fn } from 'storybook/test'
import { ExercisePicker } from '../../../components/ExercisePicker'
import { useRoutineSource, WorkoutSheet } from '../../../components/WorkoutSheet'
import { PhoneStage, seed } from '../../helpers'

type Args = { open: boolean; onClose: () => void }
type Story = StoryObj<Args>

/** Each drawer is open as the story starts; closed (swipe down, tap outside, Escape), `open` brings it back. */
const meta: Meta<Args> = { title: 'Components/Workout/Edit workout', parameters: { layout: 'centered' }, args: { open: true, onClose: fn() }, argTypes: { open: { control: 'boolean' } } }
export default meta

/** the story's `open`, and closing it (as the drawer does) */
function useOpen(): [boolean, () => void] {
  const [{ open, onClose }, update] = useArgs<Args>()
  const close = () => {
    onClose()
    update({ open: false })
  }
  return [open, close]
}

/** Every exercise the app knows, by body part, with a search. Ones already in the workout are greyed out. */
export const Picker: Story = {
  name: 'Exercise picker',
  render: function Render() {
    const [open, close] = useOpen()
    return (
      <PhoneStage>
        <ExercisePicker
          open={open}
          onClose={close}
          onPick={close}
          taken={new Set(['DEADLIFT', 'LEG PRESS', 'LYING LEG CURL'])}
          subtitle="Goes to the end of today’s Lower Body #1. Drag it into place after."
        />
      </PhoneStage>
    )
  },
}

/** The workout drawer in edit mode: one exercise added (violet), one swapped (blue), a new order. Done → view mode. */
export const Editor: Story = {
  name: 'Workout drawer · editing',
  beforeEach: () =>
    seed({
      week: 6,
      routines: { 'upperlower|0': { added: ['SEATED FACE PULL'], order: ['GOBLET SQUAT', 'DEADLIFT'] } },
      pins: { 'upperlower|0|LEG PRESS': 'WALKING LUNGE' },
    }),
  render: function Render() {
    const [open, close] = useOpen()
    const src = useRoutineSource({ program: 'upperlower', day: 0 }, 6, close)
    return (
      <PhoneStage>
        <WorkoutSheet open={open} onClose={close} source={src} startInEdit />
      </PhoneStage>
    )
  },
}

/** The same drawer as it opens from "Exercises": the list with videos and Start; Edit turns it into the editor. */
export const Viewing: Story = {
  name: 'Workout drawer',
  beforeEach: Editor.beforeEach,
  render: function Render() {
    const [open, close] = useOpen()
    const src = useRoutineSource({ program: 'upperlower', day: 0 }, 6, close)
    return (
      <PhoneStage>
        <WorkoutSheet open={open} onClose={close} source={src} />
      </PhoneStage>
    )
  },
}
