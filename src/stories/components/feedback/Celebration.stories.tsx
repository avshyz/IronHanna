import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { Btn, Confetti } from '../../../components/UI'
import { sfx, unlockAudio } from '../../../lib/sound'
import { Canvas } from '../../helpers'

const meta: Meta = { title: 'Components/Feedback/Celebration' }
export default meta

/** Confetti + fanfare used on the workout-complete splash. */
export const ConfettiFanfare: StoryObj = {
  render: () => {
    const [k, setK] = useState(0)
    return (
      <Canvas>
        {k > 0 && <Confetti key={k} />}
        <Btn
          className="btn btn-primary btn-block"
          onClick={() => {
            unlockAudio()
            sfx.fanfare()
            setK(k + 1)
          }}
        >
          Celebrate
        </Btn>
      </Canvas>
    )
  },
}

export const SoundEffects: StoryObj = {
  render: () => (
    <Canvas>
      <div className="stack gap-8">
        {(Object.keys(sfx) as (keyof typeof sfx)[]).map((k) => (
          <Btn
            key={k}
            className="btn btn-secondary btn-block"
            onClick={() => {
              unlockAudio()
              sfx[k]()
            }}
          >
            {k}
          </Btn>
        ))}
      </div>
    </Canvas>
  ),
}
