import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { IconNext, IconRewind, IconSkip, IconTimer } from '../../../components/Icons'
import { AppSheet } from '../../../components/SilkSheet'
import { Btn, Switch } from '../../../components/UI'
import { Wheel } from '../../../components/Wheel'
import { Segmented } from '../../../screens/Home'
import { Canvas } from '../../helpers'

const meta: Meta = { title: 'Components/Controls/Basics' }
export default meta

export const Buttons: StoryObj = {
  render: () => (
    <Canvas>
      <div className="stack gap-8">
        <Btn className="btn btn-primary btn-block">Primary</Btn>
        <Btn className="btn btn-secondary btn-block">Secondary</Btn>
        <Btn className="btn btn-tinted btn-block">Tinted</Btn>
        <Btn className="btn btn-skip btn-block">
          <IconSkip size={18} /> Skip
        </Btn>
        <Btn className="btn btn-danger btn-block">Destructive</Btn>
        <Btn className="btn btn-ghost btn-block">Plain</Btn>
        <div className="toolbar-inner" style={{ marginTop: 12 }}>
          <Btn className="btn btn-skip">
            <IconSkip size={18} /> Skip
          </Btn>
          <Btn className="btn btn-secondary">
            <IconTimer size={19} /> Rest
          </Btn>
          <Btn className="btn btn-primary">
            Next <IconNext size={19} />
          </Btn>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <span className="chip">Quads</span>
          <span className="chip">Glutes</span>
          <span className="chip chip-skip">
            <IconRewind size={14} /> 2 Skipped
          </span>
        </div>
      </div>
    </Canvas>
  ),
}

export const SegmentedControl: StoryObj = {
  render: () => {
    const [v, setV] = useState('kg')
    const [p, setP] = useState('fullbody')
    return (
      <Canvas>
        <div className="stack gap-16">
          <Segmented options={[['kg', 'Kilograms'], ['lb', 'Pounds']]} value={v} onChange={setV} />
          <Segmented options={[['fullbody', 'Full Body'], ['upperlower', 'Upper/Lower'], ['bodypart', 'Body Part']]} value={p} onChange={setP} />
        </div>
      </Canvas>
    )
  },
}

export const SwitchToggle: StoryObj = {
  render: () => {
    const [on, setOn] = useState(true)
    return (
      <Canvas>
        <div className="list">
          <div className="cell">
            <div className="grow cell-title">Sound effects</div>
            <Switch checked={on} onChange={setOn} label="Sound effects" />
          </div>
        </div>
      </Canvas>
    )
  },
}

/** Numbers you swipe up or down (the exercise page's sets, reps, rest and weight). A tap on the value above or below steps to it. */
export const Wheels: StoryObj = {
  render: () => {
    const [reps, setReps] = useState(8)
    const [w, setW] = useState(60)
    return (
      <Canvas>
        <div className="card wheel-card">
          <div className="wheels" style={{ gridTemplateColumns: '1fr 1.6fr' }}>
            <div className="wheel-col">
              <Wheel label="Reps" values={Array.from({ length: 50 }, (_, i) => i + 1)} value={reps} onChange={setReps} changed={reps !== 8} hint />
              <div className="wheel-label">Reps</div>
            </div>
            <div className="wheel-col">
              <Wheel
                label="Weight"
                values={Array.from({ length: 161 }, (_, i) => i * 2.5)}
                value={w}
                onChange={setW}
                render={(v) => (
                  <>
                    {v.toFixed(1)}
                    <span className="stat-unit">kg</span>
                  </>
                )}
                hint
                hintDelay={90}
              />
              <div className="wheel-label">Weight</div>
            </div>
          </div>
        </div>
      </Canvas>
    )
  },
}

/** The app's bottom sheet (Silk's): swipe it down (a flick is enough), tap outside or press Escape to dismiss. */
export const BottomSheet: StoryObj = {
  render: () => {
    const [open, setOpen] = useState(true)
    return (
      <Canvas>
        <Btn className="btn btn-secondary btn-block" onClick={() => setOpen(true)}>
          Open sheet
        </Btn>
        <AppSheet open={open} onClose={() => setOpen(false)}>
          <div className="stack gap-8">
            <div className="list center" style={{ padding: 16 }}>
              <div style={{ fontSize: 17, fontWeight: 600 }}>Are you sure?</div>
              <div className="footnote" style={{ marginTop: 6 }}>
                You still have 2 skipped exercises. They won’t count for this workout.
              </div>
            </div>
            <Btn className="btn btn-danger btn-block" onClick={() => setOpen(false)}>
              Finish Anyway
            </Btn>
            <Btn className="btn btn-secondary btn-block" onClick={() => setOpen(false)}>
              Cancel
            </Btn>
          </div>
        </AppSheet>
      </Canvas>
    )
  },
}
