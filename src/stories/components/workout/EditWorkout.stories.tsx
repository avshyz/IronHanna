import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'
import { useArgs } from 'storybook/preview-api'
import { fn } from 'storybook/test'
import { ExercisePicker } from '../../../components/ExercisePicker'
import { SilkDepth } from '../../../components/SilkSheet'
import { SwapSheet } from '../../../components/SwapSheet'
import { useRoutineSource, WorkoutSheet } from '../../../components/WorkoutSheet'
import { prescriptionFor } from '../../../data'
import { myWorkouts, PhoneStage, seed } from '../../helpers'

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

/**
 * The stage for the workout drawer: it's a page sheet, which joins the app's sheet stack — so it needs the app's
 * frame (SilkDepth) around it, as in the app. (Without one it can't render at all.)
 */
function DrawerStage({ children }: { children: ReactNode }) {
  return (
    <PhoneStage>
      <SilkDepth>{children}</SilkDepth>
    </PhoneStage>
  )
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
      <DrawerStage>
        <WorkoutSheet open={open} onClose={close} source={src} startInEdit />
      </DrawerStage>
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
      <DrawerStage>
        <WorkoutSheet open={open} onClose={close} source={src} />
      </DrawerStage>
    )
  },
}

/**
 * A workout you built, in edit mode. There's no program behind it, so nothing in it is marked as a change: no
 * blue, violet or lime (its pulldowns are at 4 sets here, simply how the workout is), and no Reset All Changes
 * until this edit changes something. A swipe on a row holds Edit, Swap and Remove; a swap puts the alternative in
 * the exercise's place.
 */
export const OwnEditor: Story = {
  name: 'Your own workout · editing',
  beforeEach: () => {
    const plan = prescriptionFor('LAT PULLDOWN', 'custom', 6)
    seed({ week: 6, custom: myWorkouts(), routines: {}, tweaks: { 'custom|2|LAT PULLDOWN': { sets: { plan: plan.sets, value: plan.sets + 1 } } } })
  },
  render: function Render() {
    const [open, close] = useOpen()
    const src = useRoutineSource({ program: 'custom', day: 2 }, 6, close)
    return (
      <DrawerStage>
        <WorkoutSheet open={open} onClose={close} source={src} startInEdit />
      </DrawerStage>
    )
  },
}

/**
 * Swapping an exercise: the book's substitutes ("From the program"), then the app's own ("More suggestions").
 * One that's in the workout already can't be picked.
 */
export const Swap: Story = {
  name: 'Swap sheet · the program’s substitutes and more',
  render: function Render() {
    const [open, close] = useOpen()
    return (
      <PhoneStage>
        <SwapSheet planned={open ? 'ROMANIAN DEADLIFT' : null} selected={null} taken={new Set(['BARBELL HIP THRUST'])} onPick={close} onClose={close} />
      </PhoneStage>
    )
  },
}

/**
 * An exercise the book lists no substitutes for (one you added, or a substitute itself): the app's alternatives.
 * Here as in a workout you built, where the first choice is simply the exercise that's there.
 */
export const SwapOwn: Story = {
  name: 'Swap sheet · an exercise with no substitutes in the program',
  render: function Render() {
    const [open, close] = useOpen()
    return (
      <PhoneStage>
        <SwapSheet planned={open ? 'CABLE CURL' : null} selected={null} plannedTitle="In your workout" onPick={close} onClose={close} />
      </PhoneStage>
    )
  },
}
