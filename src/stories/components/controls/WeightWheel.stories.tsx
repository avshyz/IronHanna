import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { WeightWheel } from '../../../components/ExerciseWheels'
import { Canvas, seed } from '../../helpers'

const meta: Meta = { title: 'Components/Controls/Weight wheel', beforeEach: () => seed({}) }
export default meta

/**
 * One weight, in a box as wide as its column on the exercise's card. Reading: tap the label to see it in the other
 * unit. "Edit" opens the wheel (as a tap on the card does in the app), "Done" closes it.
 */
function Demo({ title, label = 'Weight', perSide = false, start }: { title: string; label?: string; perSide?: boolean; start: number }) {
  const [weight, setWeight] = useState(start)
  const [open, setOpen] = useState(false)
  const [alt, setAlt] = useState(false)
  const edit = () => {
    setAlt(false)
    setOpen(true)
  }
  return (
    <div className="stack gap-8" style={{ width: 150 }}>
      <div className="footnote">{title}</div>
      <div className={`card wheel-card ${open ? 'editing' : ''}`} style={{ marginTop: 0 }} onClick={open ? undefined : edit}>
        <div className="wheels" style={{ gridTemplateColumns: '1fr' }}>
          <WeightWheel label={label} perSide={perSide} weight={weight} open={open} onOpen={edit} alt={alt} onAlt={() => setAlt((v) => !v)} onChange={setWeight} />
        </div>
      </div>
      <button className="btn btn-secondary" style={{ minHeight: 36, height: 36, fontSize: 14 }} onClick={() => (open ? setOpen(false) : edit())}>
        {open ? 'Done' : 'Edit'}
      </button>
    </div>
  )
}

/**
 * A weight that's one side's (one of two dumbbells, the arm that works) says "/ side" after the unit switch's button.
 * Editing, the button fades and the two words glide together: "WEIGHT / SIDE".
 */
export const PerSide: StoryObj = {
  name: 'Per side',
  render: () => (
    <Canvas width={360}>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <Demo title="Per side (dumbbells)" perSide start={20} />
        <Demo title="The whole weight (a barbell)" start={60} />
        <Demo title="Per side, no weight yet" perSide start={0} />
        <Demo title="Another label, per side" label="Assist" perSide start={15} />
      </div>
    </Canvas>
  ),
}

/**
 * A long figure is scaled to fit its box: three digits and a decimal, and in the other unit an ≈ in front of it.
 * Tap the label to switch unit: the number rolls and the figure glides to its new size.
 */
export const LongFigures: StoryObj = {
  name: 'Long figures',
  render: () => (
    <Canvas width={360}>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <Demo title="135 kg ≈ 297.5 lb" start={135} />
        <Demo title="45 kg ≈ 99.0 lb" start={45} />
        <Demo title="47.5 kg ≈ 104.5 lb, per side" perSide start={47.5} />
        <Demo title="5 kg ≈ 11.0 lb" start={5} />
      </div>
    </Canvas>
  ),
}

/**
 * The wheel goes up to 100 kg, or 20 steps above the weight; near its last value, 20 more are added ahead of it.
 * Edit, then swipe up: there's always further to go.
 */
export const GrowingRange: StoryObj = {
  name: 'A range that grows',
  render: () => (
    <Canvas width={360}>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <Demo title="From nothing" start={0} />
        <Demo title="From 90 kg" start={90} />
      </div>
    </Canvas>
  ),
}
