import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { Heatmap } from '../../../components/Heatmap'
import type { SessionLog } from '../../../store'
import { Canvas } from '../../helpers'

const meta: Meta = { title: 'Components/Progress/Heatmap' }
export default meta

const DAY = 86_400_000

/** a year of training, about three times a week with gaps (deterministic: the same every time) */
function year(): SessionLog[] {
  const out: SessionLog[] = []
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const today = new Date()
  today.setHours(18, 0, 0, 0)
  for (let i = 364; i >= 0; i--) {
    const t = today.getTime() - i * DAY
    // a quiet month in the spring, busier lately
    const odds = i > 200 && i < 235 ? 0.08 : i < 60 ? 0.6 : 0.42
    if (rnd() < odds) out.push({ t, program: 'upperlower', week: 1, day: out.length % 4, done: 7, skipped: 0, sets: 21, volume: 5000, durationSec: 3000 })
  }
  return out
}

function Demo({ sessions, goal }: { sessions: SessionLog[]; goal: number }) {
  const [day, setDay] = useState<number | null>(null)
  return (
    <Canvas>
      <Heatmap days={sessions.map((s) => s.t)} goal={goal} selected={day} onPick={setDay} />
    </Canvas>
  )
}

type Story = StoryObj<{ goal: number }>
const goal = { goal: { control: { type: 'range', min: 1, max: 7, step: 1 }, description: 'workouts a week that light the whole week' } } as const

/** A year of workouts. Lime: a day you trained. Muted lime: the rest of a week that reached the goal. Tap a lit day to pick it. */
export const AYear: Story = { args: { goal: 3 }, argTypes: goal, render: ({ goal }) => <Demo sessions={year()} goal={goal} /> }

/** Nothing logged yet. */
export const Empty: Story = { args: { goal: 3 }, argTypes: goal, render: ({ goal }) => <Demo sessions={[]} goal={goal} /> }
