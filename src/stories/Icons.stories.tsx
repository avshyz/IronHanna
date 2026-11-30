import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { EquipIcon, IconBack, IconChart, IconCheck, IconChevron, IconClose, IconGear, IconList, IconNext, IconPlay, IconPlus, IconRewind, IconSkip, IconTimer, IconYouTube } from '../components/Icons'
import type { Equipment as EquipmentType } from '../data'
import { Canvas } from './helpers'

const meta: Meta = { title: 'Foundations/Icons' }
export default meta

const EQUIP: EquipmentType[] = ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight']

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
              <EquipIcon type={e} size={64} draw />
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

export const Interface: StoryObj = {
  render: () => {
    const icons = { IconBack, IconNext, IconChevron, IconClose, IconCheck, IconSkip, IconTimer, IconRewind, IconList, IconGear, IconPlay, IconChart, IconPlus, IconYouTube }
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
