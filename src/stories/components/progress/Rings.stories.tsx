import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { WeekRing } from '../../../components/WeekRing'
import { StreakCard, type Streak } from '../../../screens/Home'
import { Canvas } from '../../helpers'

/** The progress rings: the program week's (Home's week card) and the streak card's beside it — or, with no path,
 *  across the top on its own. */
const meta: Meta = { title: 'Components/Progress/Rings' }
export default meta

/** Every count of a week: 0 to `total`. */
export const WeekRings: StoryObj<{ total: number }> = {
  name: 'Week ring',
  args: { total: 4 },
  argTypes: { total: { control: { type: 'range', min: 1, max: 7, step: 1 } } },
  render: ({ total }) => (
    <Canvas>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {Array.from({ length: total + 1 }, (_, n) => (
          <WeekRing key={n} done={n} total={total} />
        ))}
      </div>
    </Canvas>
  ),
}

/** Change `done`: the ring fills (or empties) to it, and the number rolls as it arrives. */
export const WeekRingFill: StoryObj<{ done: number; total: number }> = {
  name: 'Week ring: fill',
  args: { done: 1, total: 4 },
  argTypes: {
    done: { control: { type: 'range', min: 0, max: 7, step: 1 } },
    total: { control: { type: 'range', min: 1, max: 7, step: 1 } },
  },
  render: ({ done, total }) => (
    <Canvas>
      <div style={{ display: 'grid', justifyItems: 'center' }}>
        <WeekRing done={Math.min(done, total)} total={total} />
      </div>
    </Canvas>
  ),
}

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
 * The week lit: the ring fills the last step, pulses, the streak rolls up, then the ring shrinks away and the flame
 * pops in by the number. Turn `lit` off for the week before it (3 of 4, unlit) and on again to light it; Remount
 * (the toolbar) plays it again.
 */
function LightUp({ lit, wide }: { lit: boolean; wide?: boolean }) {
  return (
    <Canvas>
      <div style={{ display: 'grid', justifyItems: 'center' }}>
        <div style={wide ? { width: '100%' } : { width: 112 }}>
          {/* (lit again: a new card, so it plays from the start) */}
          <LitCard key={String(lit)} lit={lit} wide={wide} />
        </div>
      </div>
    </Canvas>
  )
}
function LitCard({ lit, wide }: { lit: boolean; wide?: boolean }) {
  const [landed, setLanded] = useState(false)
  return (
    <StreakCard
      wide={wide}
      streak={lit ? streak(3, 4) : streak(2, 3)}
      from={lit ? { key: 0, done: 3, weeks: 2 } : null}
      landed={landed}
      onLanded={() => setLanded(true)}
      draw={false}
    />
  )
}
type LightUpStory = StoryObj<{ lit: boolean }>
const lit = { lit: { control: 'boolean' } } as const
export const StreakLightUp: LightUpStory = { name: 'Streak card: the week lit', args: { lit: true }, argTypes: lit, render: ({ lit }) => <LightUp lit={lit} /> }
export const StreakLightUpWide: LightUpStory = { name: 'Streak card · wide: the week lit', args: { lit: true }, argTypes: lit, render: ({ lit }) => <LightUp lit={lit} wide /> }
