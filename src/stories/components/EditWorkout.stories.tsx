import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { ExercisePicker } from '../../components/ExercisePicker'
import { WorkoutSheet } from '../../components/WorkoutSheet'
import { Phone, seed } from '../helpers'

const meta: Meta = { title: 'Components/Edit workout', parameters: { layout: 'centered' } }
export default meta

/** Every exercise the app knows, by body part, with a search. Ones already in the workout are greyed out. */
export const Picker: StoryObj = {
  name: 'Exercise picker',
  render: function Render() {
    const [open, setOpen] = useState(true)
    return (
      <Phone>
        <div style={{ position: 'absolute', inset: 0, transform: 'translateZ(0)', display: 'grid', placeItems: 'center' }}>
          <button className="btn btn-secondary" style={{ padding: '0 24px' }} onClick={() => setOpen(true)}>
            Open picker
          </button>
          <ExercisePicker
            open={open}
            onClose={() => setOpen(false)}
            onPick={() => setOpen(false)}
            taken={new Set(['DEADLIFT', 'LEG PRESS', 'LYING LEG CURL'])}
            subtitle="Goes to the end of today’s Lower Body #1. Drag it into place after."
          />
        </div>
      </Phone>
    )
  },
}

/** The workout drawer in edit mode: one exercise added (violet), one swapped (blue), a new order. Done → view mode. */
export const Editor: StoryObj = {
  name: 'Workout drawer · editing',
  beforeEach: () =>
    seed({
      week: 6,
      routines: { 'upperlower|0': { added: ['SEATED FACE PULL'], order: ['GOBLET SQUAT', 'DEADLIFT'] } },
      pins: { 'upperlower|0|LEG PRESS': 'WALKING LUNGE' },
    }),
  render: function Render() {
    const [open, setOpen] = useState(true)
    return (
      <Phone>
        <div style={{ position: 'absolute', inset: 0, transform: 'translateZ(0)', display: 'grid', placeItems: 'center' }}>
          <button className="btn btn-secondary" style={{ padding: '0 24px' }} onClick={() => setOpen(true)}>
            Edit Lower Body #1
          </button>
          <WorkoutSheet target={open ? { program: 'upperlower', day: 0, edit: true } : null} week={6} onClose={() => setOpen(false)} onStart={() => {}} />
        </div>
      </Phone>
    )
  },
}

/** The same drawer as it opens from "Exercises": the list with videos and Start; Edit turns it into the editor. */
export const Viewing: StoryObj = {
  name: 'Workout drawer',
  beforeEach: Editor.beforeEach,
  render: function Render() {
    const [open, setOpen] = useState(true)
    return (
      <Phone>
        <div style={{ position: 'absolute', inset: 0, transform: 'translateZ(0)', display: 'grid', placeItems: 'center' }}>
          <button className="btn btn-secondary" style={{ padding: '0 24px' }} onClick={() => setOpen(true)}>
            Lower Body #1
          </button>
          <WorkoutSheet target={open ? { program: 'upperlower', day: 0 } : null} week={6} onClose={() => setOpen(false)} onStart={() => {}} />
        </div>
      </Phone>
    )
  },
}
