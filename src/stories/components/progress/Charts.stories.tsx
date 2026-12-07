import type { Meta, StoryObj } from '@storybook/react-vite'
import { BarChart, LineChart, Sparkline } from '../../../components/Charts'
import { Canvas } from '../../helpers'

const meta: Meta = { title: 'Components/Progress/Charts' }
export default meta

const dates = ['Oct 19', 'Oct 26', 'Nov 2', 'Nov 9', 'Nov 16', 'Nov 23', 'Nov 30']
const pts = (ys: number[]) =>
  ys.map((y, i) => ({
    y,
    label: dates[i],
    tip: (
      <>
        <b>{y} kg</b> · {dates[i]} · W{i + 1}
      </>
    ),
  }))

/** Weight per session for one exercise. Touch/drag to inspect. */
export const WeightProgression: StoryObj = {
  render: () => (
    <Canvas>
      <div className="card">
        <LineChart unit="kg" points={pts([60, 62.5, 65, 65, 67.5, 70, 72.5])} />
      </div>
    </Canvas>
  ),
}

export const Plateau: StoryObj = {
  render: () => (
    <Canvas>
      <div className="card">
        <LineChart unit="kg" points={pts([40, 40, 42.5, 42.5, 42.5, 42.5])} />
      </div>
    </Canvas>
  ),
}

export const SinglePoint: StoryObj = {
  render: () => (
    <Canvas>
      <div className="card">
        <LineChart unit="kg" points={pts([50])} />
      </div>
    </Canvas>
  ),
}

/** Workouts completed per week, out of the routine's days. Tap a bar. */
export const WorkoutsPerWeek: StoryObj = {
  render: () => {
    const v = [3, 3, 2, 3, 1, 1, 0, 0]
    return (
      <Canvas>
        <div className="card" style={{ padding: '16px 14px 10px' }}>
          <BarChart
            max={3}
            highlight={5}
            bars={v.map((x, i) => ({ label: `W${i + 1}`, value: x, tip: (<><b>{x}/3</b> in week {i + 1}</>) }))}
          />
        </div>
      </Canvas>
    )
  },
}

export const Sparklines: StoryObj = {
  render: () => (
    <Canvas>
      <div className="list">
        {[
          ['Back Squat', [60, 62.5, 65, 65, 67.5, 70]],
          ['Bench Press', [45, 47.5, 47.5, 50, 52.5]],
          ['Lat Pulldown', [40, 40, 42.5]],
        ].map(([name, vs]) => (
          <div key={name as string} className="cell">
            <div className="grow cell-title" style={{ fontSize: 16 }}>
              {name as string}
            </div>
            <Sparkline values={vs as number[]} />
          </div>
        ))}
      </div>
    </Canvas>
  ),
}
