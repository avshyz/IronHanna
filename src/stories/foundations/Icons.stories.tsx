import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { EquipIcon, WorkoutIcon, type BodyFocus, IconBack, IconChart, IconCheck, IconChevron, IconClose, IconConvert, IconGear, IconList, IconNext, IconPlay, IconPlus, IconRewind, IconSkip, IconTimer, IconYouTube } from '../../components/Icons'
import type { Equipment as EquipmentType } from '../../data'
import { Canvas } from '../helpers'
import { metaFor, prettyName, PROGRAMS } from '../../data'

const meta: Meta = { title: 'Foundations/Icons' }
export default meta

const EQUIP: EquipmentType[] = ['barbell', 'ezbar', 'bench', 'dumbbell', 'cable', 'machine', 'chestMachine', 'bar', 'bodyweight', 'mat', 'band', 'plate']

/** Equipment glyphs draw themselves in. Click "Replay" to see it again. */
export const Equipment: StoryObj = {
  render: () => {
    const [k, setK] = useState(0)
    return (
      <Canvas width={520}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 12 }} key={k}>
          {EQUIP.map((e) => (
            <div key={e} className="hero" style={{ height: 120 }}>
              <div className="hero-grid" />
              <EquipIcon type={e} size={48} draw />
              <span className="footnote" style={{ position: 'absolute', bottom: 8 }}>
                {e}
              </span>
            </div>
          ))}
        </div>
        <button className="btn btn-secondary" style={{ marginTop: 16 }} onClick={() => setK(k + 1)}>
          Replay
        </button>
      </Canvas>
    )
  },
}

/** Body-focus icons used for workouts (Home, picker). */
export const Workouts: StoryObj = {
  render: () => (
    <Canvas width={520}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
        {(['full', 'upper', 'lower', 'chest', 'back', 'legsAbs', 'shoulders'] as BodyFocus[]).map((f) => (
          <div key={f} className="stack" style={{ alignItems: 'center', gap: 6 }}>
            <span className="accent">
              <WorkoutIcon focus={f} size={36} />
            </span>
            <span className="footnote">{f}</span>
          </div>
        ))}
      </div>
    </Canvas>
  ),
}

export const Interface: StoryObj = {
  render: () => {
    const icons = { IconBack, IconNext, IconChevron, IconClose, IconCheck, IconSkip, IconTimer, IconRewind, IconList, IconGear, IconPlay, IconChart, IconPlus, IconYouTube, IconConvert }
    return (
      <Canvas width={420}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 16 }}>
          {Object.entries(icons).map(([name, I]) => (
            <div key={name} className="stack" style={{ alignItems: 'center', gap: 6 }}>
              <span className="accent">
                <I size={24} />
              </span>
              <span className="footnote" style={{ fontSize: 10 }}>
                {name.replace('Icon', '')}
              </span>
            </div>
          ))}
        </div>
      </Canvas>
    )
  },
}

/** Every exercise in the program with the icon it gets. */
export const AllExercises: StoryObj = {
  render: () => {
    const names: string[] = []
    Object.values(PROGRAMS).forEach((p) => p.weeks.forEach((w) => w.forEach((d) => d.exercises.forEach((e) => !names.includes(e.name) && names.push(e.name)))))
    names.sort()
    return (
      <Canvas width={760}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
          {names.map((n) => (
            <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="cell-icon" style={{ width: 34, height: 34, flex: 'none' }}>
                <EquipIcon type={metaFor(n).equip} size={22} />
              </span>
              <span style={{ fontSize: 11, lineHeight: 1.2 }}>
                {prettyName(n)}
                <br />
                <span className="footnote" style={{ fontSize: 10 }}>{metaFor(n).equip}</span>
              </span>
            </div>
          ))}
        </div>
      </Canvas>
    )
  },
}
