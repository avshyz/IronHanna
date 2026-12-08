import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'
import { useArgs } from 'storybook/preview-api'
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

/** The unit and the path pickers. Pick one in the canvas, or with the controls. */
export const SegmentedControl: StoryObj<{ unit: string; path: string; onChange: (v: string) => void }> = {
  args: { unit: 'kg', path: 'fullbody', onChange: fn() },
  argTypes: {
    unit: { control: 'inline-radio', options: ['kg', 'lb'] },
    path: { control: 'inline-radio', options: ['fullbody', 'upperlower', 'bodypart'] },
  },
  render: function Render({ unit, path, onChange }) {
    const [, update] = useArgs()
    return (
      <Canvas>
        <div className="stack gap-16">
          <Segmented options={[['kg', 'Kilograms'], ['lb', 'Pounds']]} value={unit} onChange={(v) => {
              onChange(v)
              update({ unit: v })
            }} />
          <Segmented
            options={[['fullbody', 'Full Body'], ['upperlower', 'Upper/Lower'], ['bodypart', 'Body Part']]}
            value={path}
            onChange={(v) => {
              onChange(v)
              update({ path: v })
            }}
          />
        </div>
      </Canvas>
    )
  },
}

export const SwitchToggle: StoryObj<{ checked: boolean; label: string; onChange: (v: boolean) => void }> = {
  args: { checked: true, label: 'Sound effects', onChange: fn() },
  argTypes: { checked: { control: 'boolean' }, label: { control: 'text' } },
  render: function Render({ checked, label, onChange }) {
    const [, update] = useArgs()
    return (
      <Canvas>
        <div className="list">
          <div className="cell">
            <div className="grow cell-title">{label}</div>
            <Switch checked={checked} onChange={(v) => {
              onChange(v)
              update({ checked: v })
            }} label={label} />
          </div>
        </div>
      </Canvas>
    )
  },
}

/** Numbers you swipe up or down (the exercise page's sets, reps, rest and weight). A tap on the value above or below steps to it. */
export const Wheels: StoryObj<{ reps: number; weight: number; hint: boolean }> = {
  args: { reps: 8, weight: 60, hint: true },
  argTypes: {
    reps: { control: { type: 'range', min: 1, max: 50, step: 1 } },
    weight: { control: { type: 'range', min: 0, max: 400, step: 2.5 } },
    hint: { control: 'boolean', description: 'the nudge that shows the wheel turns (plays as it mounts: Remount to see it again)' },
  },
  render: function Render({ reps, weight, hint }) {
    const [, update] = useArgs()
    return (
      <Canvas>
        <div className="card wheel-card">
          <div className="wheels" style={{ gridTemplateColumns: '1fr 1.6fr' }}>
            <div className="wheel-col">
              <Wheel label="Reps" values={Array.from({ length: 50 }, (_, i) => i + 1)} value={reps} onChange={(v) => update({ reps: v })} changed={reps !== 8} hint={hint} />
              <div className="wheel-label">Reps</div>
            </div>
            <div className="wheel-col">
              <Wheel
                label="Weight"
                values={Array.from({ length: 161 }, (_, i) => i * 2.5)}
                value={weight}
                onChange={(v) => update({ weight: v })}
                render={(v) => (
                  <>
                    {v.toFixed(1)}
                    <span className="stat-unit">kg</span>
                  </>
                )}
                hint={hint}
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

/** The app's bottom sheet (Silk's): swipe it down (a flick is enough), tap outside or press Escape to dismiss. `open` brings it back. */
export const BottomSheet: StoryObj<{ open: boolean; onClose: () => void }> = {
  args: { open: true, onClose: fn() },
  argTypes: { open: { control: 'boolean' } },
  render: function Render({ open, onClose }) {
    const [, update] = useArgs()
    const close = () => {
      onClose()
      update({ open: false })
    }
    return (
      <Canvas>
        <AppSheet open={open} onClose={close}>
          <div className="stack gap-8">
            <div className="list center" style={{ padding: 16 }}>
              <div style={{ fontSize: 17, fontWeight: 600 }}>Are you sure?</div>
              <div className="footnote" style={{ marginTop: 6 }}>
                You still have 2 skipped exercises. They won’t count for this workout.
              </div>
            </div>
            <Btn className="btn btn-danger btn-block" onClick={close}>
              Finish Anyway
            </Btn>
            <Btn className="btn btn-secondary btn-block" onClick={close}>
              Cancel
            </Btn>
          </div>
        </AppSheet>
      </Canvas>
    )
  },
}
