import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { Btn, Confetti } from '../../../components/UI'
import { sfx, unlockAudio } from '../../../lib/sound'
import { Canvas } from '../../helpers'

const meta: Meta = { title: 'Components/Feedback/Celebration' }
export default meta

/**
 * Confetti + fanfare used on the workout-complete splash. (A tap plays it: browsers only let a page make a sound
 * after one.)
 */
export const ConfettiFanfare: StoryObj<{ sound: boolean }> = {
  args: { sound: true },
  argTypes: { sound: { control: 'boolean' } },
  render: function Render({ sound }) {
    const [k, setK] = useState(0)
    return (
      <Canvas>
        {k > 0 && <Confetti key={k} />}
        <Btn
          className="btn btn-primary btn-block"
          onClick={() => {
            if (sound) {
              unlockAudio()
              sfx.fanfare()
            }
            setK(k + 1)
          }}
        >
          Celebrate
        </Btn>
      </Canvas>
    )
  },
}

type Effect = keyof typeof sfx
/** The app's sound effects: pick one with `effect`, and tap to hear it (a tap: browsers only allow sound after one). */
export const SoundEffects: StoryObj<{ effect: Effect }> = {
  args: { effect: 'fanfare' },
  argTypes: { effect: { control: 'select', options: Object.keys(sfx) as Effect[] } },
  render: ({ effect }) => (
    <Canvas>
      <Btn
        className="btn btn-secondary btn-block"
        onClick={() => {
          unlockAudio()
          sfx[effect]()
        }}
      >
        Play {effect}
      </Btn>
    </Canvas>
  ),
}
