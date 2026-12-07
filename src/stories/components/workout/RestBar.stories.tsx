import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { IconNext, IconSkip } from '../../../components/Icons'
import { RestButton, RestTrack, useRestClock } from '../../../components/RestTimer'
import { Btn } from '../../../components/UI'
import { unlockAudio } from '../../../lib/sound'

/** Bottom bar with the Spotify-style rest track. Tap Rest to start; tap the countdown to end early (the bar drains left). */
function RestBarDemo({ seconds }: { seconds: number }) {
  const [endsAt, setEndsAt] = useState<number | null>(null)
  const clock = useRestClock(endsAt, seconds, () => setEndsAt(null))
  return (
    <div style={{ position: 'relative', width: 390, height: 96, background: '#000' }}>
      <div className="toolbar">
        <RestTrack clock={clock} />
        <div className="toolbar-inner">
          <Btn className="btn btn-skip">
            <IconSkip size={18} /> Skip
          </Btn>
          <RestButton
            clock={clock}
            onStart={() => {
              unlockAudio()
              setEndsAt(Date.now() + seconds * 1000)
            }}
          />
          <Btn className="btn btn-primary">
            Next <IconNext size={19} />
          </Btn>
        </div>
      </div>
    </div>
  )
}

const meta: Meta<typeof RestBarDemo> = {
  title: 'Components/Workout/Rest bar',
  component: RestBarDemo,
  args: { seconds: 8 },
  argTypes: { seconds: { control: { type: 'range', min: 4, max: 240, step: 1 } } },
}
export default meta

export const Short: StoryObj<typeof RestBarDemo> = { args: { seconds: 8 } }
export const TwoMinutes: StoryObj<typeof RestBarDemo> = { args: { seconds: 120 } }
