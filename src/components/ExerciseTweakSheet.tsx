import { AnimatePresence, motion } from 'framer-motion'
import { useRef, useState } from 'react'
import { prettyName, type Exercise } from '../data'
import { haptic } from '../lib/haptics'
import { easeOut } from '../lib/motion'
import { sfx } from '../lib/sound'
import type { TweakField } from '../store'
import { IconAdd, IconMinus, IconUndo } from './Icons'
import { AppSheet } from './SilkSheet'
import { Btn, MorphText, RollingNumber, useFollowNumber } from './UI'

/** the numbers being edited (rest: the low end of its range) */
type Draft = Record<TweakField, number>
const draftOf = (ex: Exercise | null): Draft | null => ex && { sets: ex.sets, reps: ex.reps, rest: ex.rest[0] }

/**
 * Change an exercise's sets, reps and rest for one workout (every week of it). Each is a − value + row; a changed
 * one turns lime and gets an undo by its label, which puts the program's number back (as does stepping back to it).
 * Rest is one number (what the rest timer counts) and steps a minute at a time.
 * It's a draft: nothing is kept until Done, and closing it any other way (swipe down, tap outside, Escape)
 * throws the changes away. Each time it opens, it starts from the exercise as it is.
 */
export function ExerciseTweakSheet({
  open,
  onClose,
  ex,
  plan,
  workout,
  onTweak,
}: {
  open: boolean
  onClose: () => void
  /** the exercise as you do it now (your numbers; its name as done) */
  ex: Exercise | null
  /** the program's prescription for it */
  plan: Exercise | null
  /** the workout's title, for where the change applies */
  workout: string
  /** keep a change (Done): `value` measured against the program's `plan` (back to `plan` drops the change) */
  onTweak: (field: TweakField, plan: number, value: number) => void
}) {
  const [draft, setDraft] = useState(() => draftOf(ex))
  // a fresh draft every time it opens (set while rendering, so the first frame already shows it)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setDraft(draftOf(ex))
  }
  const change = (field: TweakField) => (v: number) => setDraft((d) => d && { ...d, [field]: v })
  const done = () => {
    if (ex && plan && draft) {
      const now = draftOf(ex)!
      const from: Draft = { sets: plan.sets, reps: plan.reps, rest: plan.rest[0] }
      for (const f of ['sets', 'reps', 'rest'] as const) if (draft[f] !== now[f]) onTweak(f, from[f], draft[f])
    }
    onClose()
  }
  return (
    <AppSheet open={open} onClose={onClose}>
      {ex && plan && draft && (
        <div className="stack gap-12">
          <div>
            <div className="sheet-title" style={{ marginTop: 0 }}>
              {prettyName(ex.name)}
            </div>
            <div className="footnote" style={{ margin: '0 4px' }}>
              Kept for every {workout}.
            </div>
          </div>
          <div className="list">
            <TweakRow label="Sets" value={draft.sets} plan={plan.sets} min={1} max={50} onChange={change('sets')} />
            <TweakRow
              label={ex.unit === 'sec' ? 'Hold' : 'Reps'}
              unit={ex.unit === 'sec' ? 's' : undefined}
              value={draft.reps}
              plan={plan.reps}
              min={ex.unit === 'sec' ? 5 : 1}
              max={ex.unit === 'sec' ? 300 : 50}
              step={ex.unit === 'sec' ? 5 : 1}
              onChange={change('reps')}
            />
            {/* rest: half a minute at the short end, then whole minutes */}
            <TweakRow
              label="Rest"
              unit={(v) => (v < 1 ? 's' : 'min')}
              show={(v) => (v < 1 ? `${v * 60}` : `${v}`)}
              value={draft.rest}
              plan={plan.rest[0]}
              min={0.5}
              max={10}
              down={(v) => (v > 1 ? v - 1 : 0.5)}
              up={(v) => (v < 1 ? 1 : v + 1)}
              onChange={change('rest')}
            />
          </div>
          <Btn className="btn btn-primary btn-block" hapticKind="success" onClick={done}>
            Done
          </Btn>
        </div>
      )}
    </AppSheet>
  )
}

function TweakRow({
  label,
  value,
  plan,
  unit: unitOf,
  show = (v) => `${v}`,
  min,
  max,
  step = 1,
  down = (v) => v - step,
  up = (v) => v + step,
  onChange,
}: {
  label: string
  value: number
  plan: number
  /** the unit after the number (a function when it depends on the value: "30 s", "2 min") */
  unit?: string | ((v: number) => string)
  show?: (v: number) => string
  min: number
  max: number
  step?: number
  /** the next value down / up (default: ± step) */
  down?: (v: number) => number
  up?: (v: number) => number
  onChange: (v: number) => void
}) {
  const unit = typeof unitOf === 'function' ? unitOf(value) : unitOf
  const planUnit = typeof unitOf === 'function' ? unitOf(plan) : unitOf
  const set = (v: number) => {
    const next = Math.min(max, Math.max(min, Math.round(v * 100) / 100))
    if (next === value) return
    haptic('select')
    sfx.select()
    onChange(next)
  }
  const changed = value !== plan
  const name = label.toLowerCase()
  // the unit glides aside as the number gets wider or narrower (1 min → 30 s) instead of jumping
  const box = useRef<HTMLSpanElement>(null)
  useFollowNumber(box, value, { number: '.tweak-number', after: '.stat-unit' })
  return (
    <div className="cell tweak-row">
      <span className="grow tweak-label">
        {label}
        <AnimatePresence initial={false}>
          {changed && (
            <motion.span
              key="undo"
              className="tweak-undo-slot"
              initial={{ opacity: 0, transform: 'scale(0.5) rotate(90deg)' }}
              animate={{ opacity: 1, transform: 'scale(1) rotate(0deg)' }}
              exit={{ opacity: 0, transform: 'scale(0.5) rotate(90deg)', transition: { duration: 0.15, ease: easeOut } }}
              transition={{ duration: 0.25, ease: easeOut }}
            >
              <Btn className="stat-undo" press={0.85} hapticKind={null} onClick={() => set(plan)} aria-label={`Reset ${name} to ${show(plan)}${planUnit ? ` ${planUnit}` : ''}`}>
                <IconUndo size={13} />
              </Btn>
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      <Btn className="stat-step" press={0.85} hapticKind={null} disabled={value <= min} onClick={() => set(down(value))} aria-label={`Less ${name}`}>
        <IconMinus />
      </Btn>
      <span ref={box} className={`tweak-value ${changed ? 'changed' : ''}`} aria-live="polite" aria-label={`${show(value)}${unit ? ` ${unit}` : ''} ${name}`}>
        {/* rolls through the whole row's height (the value box spans it and clips there); a leaving number stays centred where it was, so 9 → 10 doesn't nudge it sideways */}
        <RollingNumber value={show(value)} order={value} className="tweak-number" clip={false} travel={150} duration={0.32} centerExit />
        {/* the unit morphs when it switches (1 min ⇄ 30 s) */}
        {unit && <MorphText text={unit} sizer={typeof unitOf === 'function' ? 'min' : unit} className="stat-unit" />}
      </span>
      <Btn className="stat-step" press={0.85} hapticKind={null} disabled={value >= max} onClick={() => set(up(value))} aria-label={`More ${name}`}>
        <IconAdd />
      </Btn>
    </div>
  )
}
