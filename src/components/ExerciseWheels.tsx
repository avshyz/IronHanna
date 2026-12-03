import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { metaFor, type Exercise } from '../data'
import { debug } from '../lib/debug'
import { fmtWeight } from '../lib/format'
import { haptic } from '../lib/haptics'
import { easeOut } from '../lib/motion'
import { sfx } from '../lib/sound'
import { actions, useStore, type TweakField } from '../store'
import { IconCheck, IconConvert, IconPencil, IconUndo } from './Icons'
import { Btn, Collapse, MorphText, RollingNumber, useFollowNumber } from './UI'
import { Wheel } from './Wheel'

const range = (from: number, to: number, step = 1) => Array.from({ length: Math.floor((to - from) / step + 1e-9) + 1 }, (_, i) => from + i * step)
/** a wheel's values: its usual steps, plus whatever else it has to show (a typed weight, a program's 90 seconds) */
const withAll = (steps: number[], ...others: number[]) => [...new Set([...steps, ...others])].sort((a, b) => a - b)

/** an exercise's numbers (rest: the low end of its range; weight: in your base unit, 0 for none) */
export type Numbers = Record<TweakField, number> & { weight: number }
type Draft = Numbers
const STATS = ['sets', 'reps', 'rest'] as const

/**
 * Editing waits for its wheels: "keep this" (Done, a tap elsewhere) said while one is still rolling is acted on
 * once they have all stopped, so the number it lands on is the one kept.
 * Returns the wheels' `onSpin`, whether any is rolling, and `whenStill(fn)`.
 */
export function useStillWheels() {
  const [spinning, setSpinning] = useState(0)
  const onSpin = (on: boolean) => setSpinning((n) => Math.max(0, n + (on ? 1 : -1)))
  const waiting = useRef<(() => void) | null>(null)
  const [, poke] = useState(0)
  useEffect(() => {
    if (spinning || !waiting.current) return
    const fn = waiting.current
    waiting.current = null
    fn()
  })
  const whenStill = (fn: () => void) => {
    waiting.current = fn
    poke((n) => n + 1)
  }
  return { spinning: spinning > 0, onSpin, whenStill }
}

/** the wheels' hint has played since the app opened (it plays once per launch until you've swiped one) */
let hintShown = false

/** how the card's tabs come and go */
const tabMotion = {
  initial: { opacity: 0, transform: 'scale(0.8)' },
  animate: { opacity: 1, transform: 'scale(1)', transition: { duration: 0.25, ease: easeOut } },
  exit: { opacity: 0, transform: 'scale(0.8)', transition: { duration: 0.15, ease: easeOut } },
}

/**
 * An exercise's numbers on one card: sets, reps, rest and weight.
 * It starts as four numbers to read, each in its box (a field: it says "tap me"). A tap on the card grows each
 * box into a wheel you swipe up or down (`Wheel`). That's a draft: Done — or a tap anywhere off the card — keeps it,
 * and Cancel or Escape throws it away. (It isn't a drawer: finishing by tapping elsewhere is how you leave it.) Sets, reps and rest are kept for this workout, every week of it: a changed one shows in lime, and while
 * editing its label is the way back to the program's number. Weight is kept per exercise.
 * While reading, the weight's label shows it in the other unit (for a machine labelled differently): converted on
 * the fly (≈), never saved as a preference, and switched off again when you edit — weight is edited in your unit.
 */
export function ExerciseWheels({
  ex,
  plan,
  workout,
  sessionStart,
  onTweak,
}: {
  /** the exercise as you do it now */
  ex: Exercise
  /** the program's prescription for it (what a change to sets, reps or rest is measured against) */
  plan: Exercise
  /** the workout's title (where a change to sets, reps or rest is kept) */
  workout: string
  sessionStart: number
  onTweak: (field: TweakField, plan: number, value: number) => void
}) {
  const meta = metaFor(ex.name)
  const hasWeight = meta.weightLabel !== null
  const unit = useStore((s) => s.unit)
  const current = useStore((s) => s.weights[ex.name])
  const [alt, setAlt] = useState(false)

  // what's kept, and — while editing — the draft shown in its place
  const now: Draft = { sets: ex.sets, reps: ex.reps, rest: ex.rest[0], weight: current ?? 0 }
  const planned: Record<TweakField, number> = { sets: plan.sets, reps: plan.reps, rest: plan.rest[0] }
  const [draft, setDraft] = useState<Draft | null>(null)
  const editing = !!draft
  const shown = draft ?? now
  const change = (field: keyof Draft, v: number) => setDraft((d) => d && { ...d, [field]: v })
  const edit = () => {
    // (weight is edited in your own unit)
    setAlt(false)
    setDraft(now)
  }
  const cancel = () => setDraft(null)
  const keep = (d: Draft) => {
    for (const f of STATS) if (d[f] !== now[f]) onTweak(f, planned[f], d[f])
    if (hasWeight && d.weight !== now.weight) actions.setWeight(ex.name, d.weight)
    setDraft(null)
  }
  // (Done waits for a wheel that's still rolling: what's kept is the draft as it is once they've all stopped)
  const { spinning, onSpin, whenStill } = useStillWheels()
  const latest = useRef({ draft, keep })
  latest.current = { draft, keep }
  const done = () =>
    whenStill(() => {
      const { draft, keep } = latest.current
      if (draft) keep(draft)
    })

  // a tap anywhere off the card is Done; Escape is Cancel
  const card = useRef<HTMLDivElement>(null)
  const doneRef = useRef(done)
  doneRef.current = done
  useEffect(() => {
    if (!editing) return
    const away = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node)) doneRef.current()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
    }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', key)
    }
  }, [editing])

  // until you've swiped a wheel once, they bob one after the other when they open (once per app launch)
  const learned = useStore((s) => !!s.wheelLearned)
  const [hint, setHint] = useState(false)
  useEffect(() => {
    if (!editing || !(debug.peek || (!learned && !hintShown))) return
    hintShown = true
    setHint(true)
    const t = setTimeout(() => setHint(false), 2000 * debug.slow)
    return () => {
      clearTimeout(t)
      setHint(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  // The line under the numbers says where a changed one is kept. The card grows to make room for it, and shrinks
  // again without it — but only once every wheel has stopped, and stayed stopped for a moment: a card that
  // changes height under a wheel that's still rolling (a reset, a fling) or between two taps pulls the eye, and
  // the wheels, away.
  const changed = STATS.some((f) => shown[f] !== planned[f])
  const [kept, setKept] = useState(changed)
  useEffect(() => {
    if (spinning) return
    const t = setTimeout(() => setKept(changed), 400 * debug.slow)
    return () => clearTimeout(t)
  }, [changed, spinning])

  // what you lifted before, when it says something today's weight doesn't
  const history = useStore((s) => s.history)
  const past = useMemo(() => history.filter((h) => h.ex === ex.name && h.t < sessionStart && h.weight), [history, ex.name, sessionStart])
  const last = past[past.length - 1]?.weight
  const best = past.length ? Math.max(...past.map((p) => p.weight as number)) : null
  const showBest = best != null && meta.weightLabel === undefined && best !== last
  const showLast = last != null && (current == null || Math.abs(current - last) > 0.001)
  const before = hasWeight ? [showLast ? `Last ${fmtWeight(last)}` : '', showBest ? `Best ${fmtWeight(best)}` : ''].filter(Boolean).join(' · ') : ''

  return (
    <div ref={card} className={`card wheel-card ${editing ? 'editing' : ''}`} data-spinning={spinning || undefined} onClick={editing ? undefined : edit}>
      {/* while editing, the card's buttons sit on its top edge, a corner each: Cancel and Done */}
      <AnimatePresence initial={false}>
        {draft && (
          <Btn key="cancel" className="wheel-tab cancel" press={0.92} {...tabMotion} onClick={cancel}>
            <span className="wheel-tab-text">Cancel</span>
          </Btn>
        )}
        {draft && (
          <Btn key="done" className="wheel-tab done" press={0.92} hapticKind="success" {...tabMotion} onClick={done}>
            <IconCheck size={11} />
            <span className="wheel-tab-text">Done</span>
          </Btn>
        )}
      </AnimatePresence>
      <div className="wheels" style={{ gridTemplateColumns: hasWeight ? '0.8fr 0.9fr 1fr 1.9fr' : '1fr 1fr 1fr' }}>
        <StatWheels ex={ex} planned={planned} shown={shown} now={now} open={editing} onOpen={edit} onChange={change} hint={hint} onSpin={onSpin} />
        {hasWeight && (
          <WeightWheel
            label={meta.weightLabel ?? 'Weight'}
            weight={shown.weight}
            open={editing}
            onOpen={edit}
            alt={alt}
            onAlt={() => setAlt((v) => !v)}
            onChange={(w) => change('weight', w)}
            hint={hint}
            onSpin={onSpin}
          />
        )}
      </div>
      {/* under the numbers: where a changed one is kept (while editing), and what you lifted before */}
      <AnimatePresence initial={false}>
        {((editing && kept) || before) && (
          <Collapse key="notes">
            <div className="wheel-notes footnote">
              <span>
                <AnimatePresence initial={false}>
                  {editing && kept && (
                    <motion.span key="kept" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: easeOut }}>
                      Kept for every {workout}
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
              <span>{before ? `${before} ${unit}` : ''}</span>
            </div>
          </Collapse>
        )}
      </AnimatePresence>
    </div>
  )
}

/**
 * The wheels of an exercise's sets, reps and rest, each over its label — which, for a changed one while it's
 * open, is the way back to the program's number. (Columns of a `.wheels` grid.)
 */
export function StatWheels({
  ex,
  planned,
  shown,
  now = shown,
  open,
  onOpen,
  onChange,
  hint = false,
  onSpin,
}: {
  ex: Exercise
  /** the program's numbers (what "changed" is measured against) */
  planned: Record<TweakField, number>
  /** the numbers on the wheels */
  shown: Record<TweakField, number>
  /** the numbers kept so far (they keep their place on the wheels while a draft moves away from them) */
  now?: Record<TweakField, number>
  open: boolean
  onOpen?: () => void
  onChange: (field: TweakField, v: number) => void
  hint?: boolean
  onSpin?: (spinning: boolean) => void
}) {
  const sec = ex.unit === 'sec'
  const stats: { field: TweakField; label: string; name: string; steps: number[]; show: (v: number) => string; unit: (v: number) => string }[] = [
    { field: 'sets', label: 'Sets', name: 'sets', steps: range(1, 20), show: String, unit: () => '' },
    { field: 'reps', label: sec ? 'Hold' : metaFor(ex.name).perSide ? 'Per side' : 'Reps', name: sec ? 'hold' : 'reps', steps: sec ? range(5, 300, 5) : range(1, 50), show: String, unit: () => (sec ? 's' : '') },
    // rest: half a minute at the short end, then whole minutes
    { field: 'rest', label: 'Rest', name: 'rest', steps: [0.5, ...range(1, 10)], show: (v) => `${v < 1 ? v * 60 : v}`, unit: (v) => (v < 1 ? 's' : 'min') },
  ]
  return (
    <>
      {stats.map((s, i) => {
        const text = (v: number) => `${s.show(v)}${s.unit(v) ? ` ${s.unit(v)}` : ''}`
        const value = shown[s.field]
        const off = value !== planned[s.field]
        return (
          <div key={s.field} className="wheel-col">
            <Wheel
              label={s.label === 'Per side' ? 'Reps' : s.label}
              values={withAll(s.steps, value, planned[s.field], now[s.field])}
              value={value}
              onChange={(v) => onChange(s.field, v)}
              text={text}
              render={(v) => (
                <>
                  {s.show(v)}
                  {s.unit(v) && <span className="stat-unit">{s.unit(v)}</span>}
                </>
              )}
              changed={off}
              open={open}
              onOpen={onOpen}
              hint={hint}
              hintDelay={380 + i * 90}
              onSwiped={actions.learnWheel}
              onSpin={onSpin}
            />
            {/* its label — and, while editing a changed one, the way back to the program's number */}
            <button
              className={`wheel-label ${off ? 'changed' : ''}`}
              disabled={!off || !open}
              aria-label={off && open ? `Reset ${s.name} to ${text(planned[s.field])}` : undefined}
              onClick={() => {
                haptic('select')
                sfx.select()
                onChange(s.field, planned[s.field])
              }}
            >
              <span className="wheel-label-text">
                {s.label}
                {/* (the undo mark hangs after the label, taking no room) */}
                <span className="wheel-label-mark" aria-hidden>
                  <AnimatePresence initial={false}>
                    {off && open && (
                      <motion.span
                        key="undo"
                        style={{ display: 'grid' }}
                        initial={{ opacity: 0, transform: 'scale(0.5) rotate(90deg)' }}
                        animate={{ opacity: 1, transform: 'scale(1) rotate(0deg)' }}
                        exit={{ opacity: 0, transform: 'scale(0.5) rotate(90deg)', transition: { duration: 0.15, ease: easeOut } }}
                        transition={{ duration: 0.25, ease: easeOut }}
                      >
                        <IconUndo size={11} />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
              </span>
            </button>
          </div>
        )
      })}
    </>
  )
}

/**
 * The weight. It's stored in your base unit (Settings) and steps by that unit's plate (2.5 kg, 5 lb).
 * Reading, it's a figure laid over its (hidden) wheel, and its label switches it to the other unit: the number
 * rolls, the unit morphs and an ≈ comes in. Open, it's the wheel, in your unit.
 * With no weight yet it's a pencil, which turns into a dash as the card opens: the wheel's first value, to swipe
 * up from.
 */
export function WeightWheel({
  label,
  weight,
  open,
  onOpen,
  alt = false,
  onAlt,
  onChange,
  hint = false,
  onSpin,
}: {
  label: string
  /** in your base unit; 0 for none */
  weight: number
  open: boolean
  onOpen?: () => void
  alt?: boolean
  onAlt?: () => void
  onChange: (w: number) => void
  hint?: boolean
  onSpin?: (spinning: boolean) => void
}) {
  const base = useStore((s) => s.unit)
  const other = base === 'kg' ? 'lb' : 'kg'
  const shown = alt ? other : base
  const toShown = (w: number) => (alt ? Math.round(w * (base === 'kg' ? 2.20462 : 1 / 2.20462) * 2) / 2 : w)
  const step = base === 'kg' ? 2.5 : 5
  // every plate step up to more than anyone lifts, plus the weight itself when it isn't on one (an older, typed one)
  const values = useMemo(() => withAll(range(0, Math.max(base === 'kg' ? 400 : 900, Math.ceil(weight / step) * step + 20 * step), step), weight), [base, step, weight])
  // Always one decimal ("10.0", "12.5") wherever halves occur — kg, and the estimate in the other unit — so
  // stepping keeps the same number of digits. Whole pounds stay whole.
  const figure = (v: number, u: string, estimate = false) => (u === 'lb' && !estimate && Number.isInteger(v) ? String(v) : v.toFixed(1))

  return (
    // (with no weight, its wheel shows even while reading: the pencil is its first row, and becomes the dash there)
    <div className={`wheel-col weight ${alt ? 'alt' : ''} ${weight ? '' : 'unset'}`}>
      <div className="wheel-slot">
        <Wheel
          label={label}
          values={values}
          value={weight}
          onChange={onChange}
          text={(w) => (w ? `${toShown(w)} ${shown}` : 'Not set')}
          render={(w) =>
            w ? (
              <>
                {figure(w, base)}
                <span className="stat-unit">{base}</span>
              </>
            ) : (
              // none: a pencil while reading, a dash once it's a wheel (one turns into the other)
              <span className="wheel-unset">
                <span className="a">
                  <IconPencil size={15} />
                </span>
                <span className="b">–</span>
              </span>
            )
          }
          open={open}
          onOpen={onOpen}
          hint={hint}
          hintDelay={650}
          onSwiped={actions.learnWheel}
          onSpin={onSpin}
        />
        {!!weight && (
          <div className={`wheel-figure ${open ? 'out' : ''}`} aria-hidden>
            <WeightFigure text={figure(toShown(weight), shown, alt)} unit={shown} alt={alt} />
          </div>
        )}
      </div>
      {/* With a weight to show, its label is the unit switch while reading (this machine labelled in the other unit?
          read the weight there): a plain label turns into the button. */}
      <button
        className={`wheel-label unit ${alt ? 'on' : ''}`}
        disabled={open || !weight}
        onClick={(e) => {
          e.stopPropagation()
          haptic('select')
          sfx.select()
          onAlt?.()
        }}
        aria-pressed={alt}
        aria-label="Show this weight in the other unit"
      >
        <span className="wheel-label-text">
          {label}
          <span className="wheel-unit-mark" aria-hidden>
            <IconConvert size={12} />
          </span>
        </span>
      </button>
    </div>
  )
}

/**
 * ≈ number unit, on one baseline, centred in the weight's box.
 * Nothing jumps sideways when the number changes width (47.5 kg → 104.5 lb): the leaving number takes no room and
 * stays centred, so the row is the new width at once and the number's centre never moves; the unit and the ≈,
 * which that width change just displaced by half the difference, glide there instead.
 */
function WeightFigure({ text, unit, alt }: { text: string; unit: string; alt: boolean }) {
  const row = useRef<HTMLSpanElement>(null)
  useFollowNumber(row, text, { number: '.wheel-figure-number', after: '.stat-unit', before: '.wheel-figure-approx' })
  return (
    <span ref={row} className="wheel-figure-row">
      {/* ≈ hangs to the left of the number (zero width in the row), level with the middle of the digits: it arrives
          a beat after the number starts rolling (it qualifies it) and leaves first */}
      <AnimatePresence initial={false}>
        {alt && (
          <span key="approx" className="wheel-figure-approx">
            <motion.span
              initial={{ opacity: 0, transform: 'translate3d(6px, 0, 0) scale(0.7)' }}
              animate={{ opacity: 1, transform: 'translate3d(0px, 0, 0) scale(1)' }}
              exit={{ opacity: 0, transform: 'translate3d(6px, 0, 0) scale(0.7)', transition: { duration: 0.12, ease: easeOut } }}
              transition={{ duration: 0.25, ease: easeOut, delay: 0.12 }}
            >
              ≈
            </motion.span>
          </span>
        )}
      </AnimatePresence>
      <RollingNumber value={text} className="wheel-figure-number" clip={false} travel={110} duration={0.32} centerExit />
      <MorphText text={unit} sizer="kg" className="stat-unit" color={alt ? 'var(--swap)' : 'var(--muted)'} />
    </span>
  )
}
