import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { WeekRing } from '../../../components/WeekRing'
import { StreakCard, type Streak } from '../../../screens/Home'
import { Canvas } from '../../helpers'

/** The progress rings: the program week's (Home's week card) and the streak card's beside it — or, with no path,
 *  across the top on its own. */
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

const streak = (weeks: number, doneThisWeek: number, frozen = false, target = 4): Streak => ({
  weeks,
  thisWeekHit: doneThisWeek >= target,
  thisWeekFrozen: frozen,
  inDanger: false,
  target,
  thisWeek: 0,
  doneThisWeek,
  needed: Math.max(0, target - doneThisWeek),
  daysLeft: 3,
})

/** The streak card in each state, at its width beside the week card (a third of the row). A lit week (3 of 3,
 *  4 of 4) shows the flame by the streak instead of its ring. */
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

/** With no path: the streak card on its own across the top (ring: this week toward the goal of 3). */
export const StreakCardsWide: StoryObj = {
  name: 'Streak card · wide (no path)',
  render: () => (
    <Canvas>
      <div style={{ display: 'grid', gap: 10 }}>
        {[streak(0, 0, false, 3), streak(2, 1, false, 3), streak(3, 3, false, 3), streak(2, 1, true, 3)].map((s, i) => (
          <StreakCard key={i} wide streak={s} from={null} landed onLanded={() => {}} draw={false} />
        ))}
      </div>
    </Canvas>
  ),
}

/**
 * The week lit: the ring fills the last step, pulses, the streak rolls up, then the ring shrinks away and the
 * flame pops in by the number. Replay runs it again; Unlit puts the ring back.
 */
function LightUpDemo({ wide }: { wide?: boolean }) {
  const [run, setRun] = useState({ n: 0, lit: true })
  const [landed, setLanded] = useState(false)
  const s = run.lit ? streak(3, 4) : streak(2, 3)
  return (
    <Canvas>
      <div style={{ display: 'grid', gap: 16, justifyItems: 'center' }}>
        <div style={wide ? { width: '100%' } : { width: 112 }}>
          <StreakCard
            key={run.n}
            wide={wide}
            streak={s}
            from={run.lit ? { key: 0, done: 3, weeks: 2 } : null}
            landed={landed}
            onLanded={() => setLanded(true)}
            draw={false}
          />
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-primary"
            style={{ padding: '0 16px' }}
            onClick={() => {
              setLanded(false)
              setRun((r) => ({ n: r.n + 1, lit: true }))
            }}
          >
            Replay
          </button>
          <button className="btn btn-secondary" style={{ padding: '0 16px' }} onClick={() => setRun((r) => ({ ...r, lit: false }))}>
            Unlit
          </button>
        </div>
      </div>
    </Canvas>
  )
}
export const StreakLightUp: StoryObj = { name: 'Streak card: the week lit', render: () => <LightUpDemo /> }
export const StreakLightUpWide: StoryObj = { name: 'Streak card · wide: the week lit', render: () => <LightUpDemo wide /> }
