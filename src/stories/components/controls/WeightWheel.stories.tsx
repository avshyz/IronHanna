import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { useArgs } from 'storybook/preview-api'
import { WeightWheel } from '../../../components/ExerciseWheels'
import { Canvas, seed } from '../../helpers'

type Args = {
  /** the wheel is open, as a tap on the card opens it in the app (Done on the exercise's card closes it) */
  open: boolean
  /** reading in the other unit (a tap on the label switches it) */
  alt: boolean
}
type Story = StoryObj<Args>

const meta: Meta<Args> = {
  title: 'Components/Controls/Weight wheel',
  beforeEach: () => seed({}),
  args: { open: false, alt: false },
  argTypes: { open: { control: 'boolean' }, alt: { control: 'boolean' } },
}
export default meta

/** One weight, in a box as wide as its column on the exercise's card. Its weight is its own: the wheel turns it. */
type Wheel = Args & { edit: () => void; flip: () => void }
function Demo({ wheel, title, label = 'Weight', perSide = false, start }: { wheel: Wheel; title: string; label?: string; perSide?: boolean; start: number }) {
  const { open, alt, edit, flip } = wheel
  const [weight, setWeight] = useState(start)
  return (
    <div className="stack gap-8" style={{ width: 150 }}>
      <div className="footnote">{title}</div>
      <div className={`card wheel-card ${open ? 'editing' : ''}`} style={{ marginTop: 0 }} onClick={open ? undefined : edit}>
        <div className="wheels" style={{ gridTemplateColumns: '1fr' }}>
          <WeightWheel label={label} perSide={perSide} weight={weight} open={open} onOpen={edit} alt={alt} onAlt={flip} onChange={setWeight} />
        </div>
      </div>
    </div>
  )
}

/** the story's `open` and `alt`, for every box on its canvas (Storybook's hooks: in the story's render only) */
function useWheel(): Wheel {
  const [{ open, alt }, update] = useArgs<Args>()
  return { open, alt, edit: () => update({ open: true, alt: false }), flip: () => update({ alt: !alt }) }
}

/**
 * A weight that's one side's (one of two dumbbells, the arm that works) says "/ side" after the unit switch's button.
 * Open, the button fades and the two words glide together: "WEIGHT / SIDE".
 */
export const PerSide: Story = {
  name: 'Per side',
  render: function Render() {
    const wheel = useWheel()
    return (
      <Canvas width={360}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <Demo wheel={wheel} title="Per side (dumbbells)" perSide start={20} />
          <Demo wheel={wheel} title="The whole weight (a barbell)" start={60} />
          <Demo wheel={wheel} title="Per side, no weight yet" perSide start={0} />
          <Demo wheel={wheel} title="Another label, per side" label="Assist" perSide start={15} />
        </div>
      </Canvas>
    )
  },
}

/**
 * A long figure is scaled to fit its box: three digits and a decimal, and in the other unit an ≈ in front of it.
 * Tap the label (or `alt`) to switch unit: the number rolls and the figure glides to its new size.
 */
export const LongFigures: Story = {
  name: 'Long figures',
  render: function Render() {
    const wheel = useWheel()
    return (
      <Canvas width={360}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <Demo wheel={wheel} title="135 kg ≈ 297.5 lb" start={135} />
          <Demo wheel={wheel} title="45 kg ≈ 99.0 lb" start={45} />
          <Demo wheel={wheel} title="47.5 kg ≈ 104.5 lb, per side" perSide start={47.5} />
          <Demo wheel={wheel} title="5 kg ≈ 11.0 lb" start={5} />
        </div>
      </Canvas>
    )
  },
}

/**
 * The wheel goes up to 100 kg, or 20 steps above the weight; near its last value, 20 more are added ahead of it.
 * Open it (`open`), then swipe up: there's always further to go.
 * (With `open`, every box on the canvas opens: they're one wheel's states side by side.)
 */
export const GrowingRange: Story = {
  name: 'A range that grows',
  args: { open: true },
  render: function Render() {
    const wheel = useWheel()
    return (
      <Canvas width={360}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <Demo wheel={wheel} title="From nothing" start={0} />
          <Demo wheel={wheel} title="From 90 kg" start={90} />
        </div>
      </Canvas>
    )
  },
}
