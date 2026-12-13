import { useRef, useState } from 'react'
import { metaFor, prettyName, type Exercise } from '../data'
import { actions, useStore, type TweakField } from '../store'
import { shownWeight } from '../lib/units'
import { StatWheels, useStillWheels, WeightWheel, type Numbers } from './ExerciseWheels'
import { AppSheet } from './SilkSheet'
import { Btn } from './UI'

const STATS = ['sets', 'reps', 'rest'] as const
const numbersOf = (ex: Exercise | null, weight: number | undefined): Numbers | null => ex && { sets: ex.sets, reps: ex.reps, rest: ex.rest[0], weight: weight ?? 0 }

/**
 * Change an exercise's numbers from a workout's list: its sets, reps and rest for that workout (every week of it),
 * and its weight. The same wheels as on the exercise's own page (`ExerciseWheels`), already open: swipe one up or
 * down; a changed one turns lime and its label puts the program's number back.
 * It's a draft: nothing is kept until Done, and Cancel, or closing it any other way (swipe down, tap outside,
 * Escape), throws the changes away. Each time it opens, it starts from the exercise as it is.
 * `own` — a workout you built has no program to measure against: a number is "changed" only while this draft has
 * moved it, and its label puts it back where it was when the sheet opened. Once Done has kept it, it's simply the
 * exercise's number: no lime, nothing to reset, until it's changed again.
 */
export function ExerciseTweakSheet({
  open,
  onClose,
  ex,
  plan,
  workout,
  own = false,
  onTweak,
  onWeight,
}: {
  open: boolean
  onClose: () => void
  /** the exercise as you do it now (your numbers; its name as done) */
  ex: Exercise | null
  /** the program's prescription for it */
  plan: Exercise | null
  /** the workout's title, for where the change applies */
  workout: string
  /** a workout you built: "changed" is measured against the numbers it opened with, not a program's */
  own?: boolean
  /** keep a change (Done): `value` measured against the program's `plan` (back to `plan` drops the change) */
  onTweak: (field: TweakField, plan: number, value: number) => void
  /** keep a changed weight (Done); by default it's simply the exercise's weight from now on */
  onWeight?: (name: string, weight: number) => void
}) {
  // in your unit (it's kept in kg)
  const current = useStore((s) => (ex ? shownWeight(s.weights[ex.name], s.unit) : undefined))
  const now = numbersOf(ex, current)
  const [draft, setDraft] = useState(now)
  // a fresh draft every time it opens (set while rendering, so the first frame already shows it)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setDraft(now)
  }
  const { onSpin, whenStill } = useStillWheels()
  const latest = useRef({ draft, now })
  latest.current = { draft, now }
  // (Done waits for a wheel that's still rolling: what's kept is the draft as it is once they've all stopped)
  const done = () =>
    whenStill(() => {
      const { draft, now } = latest.current
      if (ex && plan && draft && now) {
        const from: Record<TweakField, number> = { sets: plan.sets, reps: plan.reps, rest: plan.rest[0] }
        for (const f of STATS) if (draft[f] !== now[f]) onTweak(f, from[f], draft[f])
        if (draft.weight !== now.weight) (onWeight ?? actions.setWeight)(ex.name, draft.weight)
      }
      onClose()
    })
  const meta = ex && metaFor(ex.name)
  const hasWeight = !!meta && meta.weightLabel !== null
  return (
    <AppSheet open={open} onClose={onClose}>
      {ex && plan && draft && now && (
        <div className="stack gap-12">
          <div>
            <div className="sheet-title" style={{ marginTop: 0 }}>
              {prettyName(ex.name)}
            </div>
            <div className="footnote" style={{ margin: '0 4px' }}>
              Kept for every {workout}.
            </div>
          </div>
          <div className="card wheel-card editing in-sheet">
            <div className="wheels" style={{ gridTemplateColumns: hasWeight ? '0.8fr 0.9fr 1fr 1.9fr' : '1fr 1fr 1fr' }}>
              <StatWheels
                ex={ex}
                planned={own ? now : { sets: plan.sets, reps: plan.reps, rest: plan.rest[0] }}
                shown={draft}
                now={now}
                open
                onChange={(field, v) => setDraft((d) => d && { ...d, [field]: v })}
                onSpin={onSpin}
              />
              {hasWeight && <WeightWheel label={meta?.weightLabel ?? 'Weight'} perSide={!!meta?.weightPerSide} weight={draft.weight} open onChange={(w) => setDraft((d) => d && { ...d, weight: w })} onSpin={onSpin} />}
            </div>
          </div>
          <div className="wheel-sheet-actions">
            <Btn className="btn btn-secondary" onClick={onClose}>
              Cancel
            </Btn>
            <Btn className="btn btn-primary" hapticKind="success" onClick={done}>
              Done
            </Btn>
          </div>
        </div>
      )}
    </AppSheet>
  )
}
