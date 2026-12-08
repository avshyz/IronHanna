import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { HoldButton } from '../../../components/HoldButton'
import { Canvas } from '../../helpers'

/**
 * The timer of an exercise held for time (a plank), in the middle of the exercise screen. One button whose faces
 * morph into each other: tap play, and it turns into the seconds left while the ring fills around it; at zero, a
 * check (`onDone`: the set is counted), and a couple of seconds later the ring drops away and play comes back with a
 * bounce. A tap while holding stops it, and nothing is counted.
 */
const meta: Meta<typeof HoldButton> = {
  title: 'Components/Workout/Hold button',
  component: HoldButton,
  args: { seconds: 5, onStart: fn(), onDone: fn() },
  argTypes: { seconds: { control: { type: 'range', min: 3, max: 120, step: 1 }, description: 'how long the hold is' } },
  render: (args) => (
    <Canvas>
      <div style={{ display: 'grid', placeItems: 'center', minHeight: 220 }}>
        <HoldButton {...args} />
      </div>
    </Canvas>
  ),
}
export default meta

/** A short hold, to see it through: play → the seconds and the filling ring → the check → play again. */
export const Short: StoryObj<typeof HoldButton> = {}

/** A plank as the program has it. */
export const Plank: StoryObj<typeof HoldButton> = { args: { seconds: 20 } }
