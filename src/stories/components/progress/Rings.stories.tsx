import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { WeekRing } from '../../../components/WeekRing'
import { StreakCard, type Streak } from '../../../screens/Home'
import { Canvas } from '../../helpers'

/** The progress rings: the program week's (Home's week card) and the streak card's beside it. */
const meta: Meta = { title: 'Components/Progress/Rings' }
export default meta

/** Every count of a 4-workout week. */
export const WeekRings: StoryObj = {
  name: 'Week ring',
  render: () => (
    <Canvas>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {[0, 1, 2, 3, 4].map((n) => (
          <WeekRing key={n} done={n} total={4} />
        ))}
      </div>
    </Canvas>
  ),
}

/** Tap a count: the ring fills (or empties) to it, and the number rolls as it arrives. */
function FillDemo() {
  const [done, setDone] = useState(1)
  return (
    <Canvas>
      <div style={{ display: 'grid', gap: 16, justifyItems: 'center' }}>
        <WeekRing done={done} total={4} />
        <div style={{ display: 'flex', gap: 8 }}>
          {[0, 1, 2, 3, 4].map((n) => (
            <button key={n} className={`btn ${n === done ? 'btn-primary' : 'btn-secondary'}`} style={{ padding: '0 16px' }} onClick={() => setDone(n)}>
              {n}
            </button>
          ))}
        </div>
      </div>
    </Canvas>
  )
}
export const WeekRingFill: StoryObj = { name: 'Week ring: fill', render: () => <FillDemo /> }

const streak = (weeks: number, doneThisWeek: number, frozen = false): Streak => ({
  weeks,
  thisWeekHit: doneThisWeek >= 4,
  thisWeekFrozen: frozen,
  inDanger: false,
  target: 4,
  thisWeek: 0,
  doneThisWeek,
  needed: Math.max(0, 4 - doneThisWeek),
  daysLeft: 3,
})

/** The streak card in each state, at its width beside the week card (a third of the row). */
export const StreakCards: StoryObj = {
  name: 'Streak card',
  render: () => (
    <Canvas>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
        {[streak(0, 0), streak(0, 1), streak(1, 0), streak(2, 3), streak(3, 4), streak(2, 1, true)].map((s, i) => (
          <StreakCard key={i} streak={s} from={null} landed onLanded={() => {}} draw={false} />
        ))}
      </div>
    </Canvas>
  ),
}
