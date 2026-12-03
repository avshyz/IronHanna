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
import { Btn, Collapse, MorphLabel, MorphText, RollingNumber, useFollowNumber } from './UI'
import { Wheel } from './Wheel'

const range = (from: number, to: number, step = 1) => Array.from({ length: Math.floor((to - from) / step + 1e-9) + 1 }, (_, i) => from + i * step)
/** a wheel's values: its usual steps, plus whatever else it has to show (a typed weight, a program's 90 seconds) */
const withAll = (steps: number[], ...others: number[]) => [...new Set([...steps, ...others])].sort((a, b) => a - b)

/** the numbers being edited (rest: the low end of its range; weight: in your base unit, 0 for none) */
type Draft = Record<TweakField, number> & { weight: number }

/** the wheels' hint has played since the app opened (it plays once per launch until you've swiped one) */
let hintShown = false

/**
 * An exercise's numbers on one card: sets, reps, rest and weight.
 * It starts as plain numbers, to read. Edit (or a tap on the card) grows each number's box into a wheel you swipe
 * up or down (`Wheel`). That's a draft: Done keeps it, and Cancel — or a tap anywhere else, or Escape — throws it
 * away. Sets, reps and rest are kept for this workout, every week of it: a changed one shows in lime, and while
 * editing its label is the way back to the program's number. Weight is kept per exercise; while editing, a tap on
 * it types one.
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
  const sec = ex.unit === 'sec'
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
    for (const f of ['sets', 'reps', 'rest'] as const) if (d[f] !== now[f]) onTweak(f, planned[f], d[f])
    if (hasWeight && d.weight !== now.weight) actions.setWeight(ex.name, d.weight)
    setDraft(null)
  }

  // a tap anywhere off the card, or Escape, cancels the edit
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!editing) return
    const away = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node)) cancel()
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

  const stats: { field: TweakField; label: string; name: string; steps: number[]; show: (v: number) => string; unit: (v: number) => string }[] = [
    { field: 'sets', label: 'Sets', name: 'sets', steps: range(1, 20), show: String, unit: () => '' },
    { field: 'reps', label: sec ? 'Hold' : meta.perSide ? 'Per side' : 'Reps', name: sec ? 'hold' : 'reps', steps: sec ? range(5, 300, 5) : range(1, 50), show: String, unit: () => (sec ? 's' : '') },
    // rest: half a minute at the short end, then whole minutes
    { field: 'rest', label: 'Rest', name: 'rest', steps: [0.5, ...range(1, 10)], show: (v) => `${v < 1 ? v * 60 : v}`, unit: (v) => (v < 1 ? 's' : 'min') },
  ]
  const kept = editing && stats.some((s) => shown[s.field] !== planned[s.field])

  // what you lifted before, when it says something today's weight doesn't
  const history = useStore((s) => s.history)
  const past = useMemo(() => history.filter((h) => h.ex === ex.name && h.t < sessionStart && h.weight), [history, ex.name, sessionStart])
  const last = past[past.length - 1]?.weight
  const best = past.length ? Math.max(...past.map((p) => p.weight as number)) : null
  const showBest = best != null && meta.weightLabel === undefined && best !== last
  const showLast = last != null && (current == null || Math.abs(current - last) > 0.001)
  const before = hasWeight ? [showLast ? `Last ${fmtWeight(last)}` : '', showBest ? `Best ${fmtWeight(best)}` : ''].filter(Boolean).join(' · ') : ''

  return (
    <div ref={card} className={`card wheel-card ${editing ? 'editing' : ''}`} onClick={editing ? undefined : edit}>
      {/* the card's buttons sit on its top edge, a corner each. Edit turns into Done; Cancel comes with it. */}
      <AnimatePresence initial={false}>
        {editing && (
          <Btn
            key="cancel"
            className="wheel-tab cancel"
            press={0.92}
            initial={{ opacity: 0, transform: 'scale(0.8)' }}
            animate={{ opacity: 1, transform: 'scale(1)', transition: { duration: 0.25, ease: easeOut } }}
            exit={{ opacity: 0, transform: 'scale(0.8)', transition: { duration: 0.15, ease: easeOut } }}
            onClick={cancel}
          >
            <span className="wheel-tab-text">Cancel</span>
          </Btn>
        )}
      </AnimatePresence>
      <Btn
        className={`wheel-tab edit ${editing ? 'done' : ''}`}
        press={0.92}
        hapticKind={editing ? 'success' : 'tap'}
        onClick={(e) => {
          e.stopPropagation()
          if (draft) keep(draft)
          else edit()
        }}
        aria-expanded={editing}
        aria-label={editing ? 'Done' : `Change sets, reps${hasWeight ? ', rest and weight' : ' and rest'}`}
      >
        <MorphLabel on={editing} off={{ icon: <IconPencil size={11} />, label: 'Edit' }} onState={{ icon: <IconCheck size={11} />, label: 'Done' }} />
      </Btn>
      <div className="wheels" style={{ gridTemplateColumns: hasWeight ? '0.8fr 1fr 1fr 1.6fr' : '1fr 1fr 1fr' }}>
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
                onChange={(v) => change(s.field, v)}
                text={text}
                render={(v) => (
                  <>
                    {s.show(v)}
                    {s.unit(v) && <span className="stat-unit">{s.unit(v)}</span>}
                  </>
                )}
                changed={off}
                open={editing}
                hint={hint}
                hintDelay={380 + i * 90}
                onSwiped={actions.learnWheel}
              />
              {/* its label — and, while editing a changed one, the way back to the program's number */}
              <button
                className={`wheel-label ${off ? 'changed' : ''}`}
                disabled={!off || !editing}
                aria-label={off && editing ? `Reset ${s.name} to ${text(planned[s.field])}` : undefined}
                onClick={() => {
                  haptic('select')
                  sfx.select()
                  change(s.field, planned[s.field])
                }}
              >
                <span className="wheel-label-text">
                  {s.label}
                  {/* (the undo mark hangs after the label, taking no room) */}
                  <span className="wheel-label-mark" aria-hidden>
                    <AnimatePresence initial={false}>
                      {off && editing && (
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
        {hasWeight && (
          <WeightWheel
            label={meta.weightLabel ?? 'Weight'}
            weight={shown.weight}
            open={editing}
            alt={alt}
            onAlt={() => setAlt((v) => !v)}
            onChange={(w) => change('weight', w)}
            // typed straight from the pencil: that was the whole edit
            onTyped={(w) => draft && keep({ ...draft, weight: w })}
            hint={hint}
          />
        )}
      </div>
      {/* under the numbers: where a changed one is kept (while editing), and what you lifted before */}
      <AnimatePresence initial={false}>
        {(kept || before) && (
          <Collapse key="notes">
            <div className="wheel-notes footnote">
              <span>{kept ? `Kept for every ${workout}` : ''}</span>
              <span>{before ? `${before} ${unit}` : ''}</span>
            </div>
          </Collapse>
        )}
      </AnimatePresence>
    </div>
  )
}

/**
 * The weight. It's stored in your base unit (Settings) and steps by that unit's plate (2.5 kg, 5 lb).
 * Reading, it's a figure laid over its (hidden) wheel, and its label switches it to the other unit: the number
 * rolls, the unit morphs and an ≈ comes in. Open, it's the wheel, in your unit; a tap on it types one.
 * With no weight yet (a pencil), a tap on it while reading opens the card straight into typing one.
 */
function WeightWheel({
  label,
  weight,
  open,
  alt,
  onAlt,
  onChange,
  onTyped,
  hint,
}: {
  label: string
  /** in your base unit; 0 for none */
  weight: number
  open: boolean
  alt: boolean
  onAlt: () => void
  onChange: (w: number) => void
  /** a weight typed from the pencil was confirmed on the keyboard */
  onTyped: (w: number) => void
  hint: boolean
}) {
  const base = useStore((s) => s.unit)
  const other = base === 'kg' ? 'lb' : 'kg'
  const shown = alt ? other : base
  const toShown = (w: number) => (alt ? Math.round(w * (base === 'kg' ? 2.20462 : 1 / 2.20462) * 2) / 2 : w)
  const step = base === 'kg' ? 2.5 : 5
  // every plate step up to more than anyone lifts, plus the weight itself when it was typed between two steps
  const values = useMemo(() => withAll(range(0, Math.max(base === 'kg' ? 400 : 900, Math.ceil(weight / step) * step + 20 * step), step), weight), [base, step, weight])
  // Always one decimal ("10.0", "12.5") wherever halves occur — kg, and the estimate in the other unit — so
  // stepping keeps the same number of digits. Whole pounds stay whole.
  const figure = (v: number, u: string, estimate = false) => (u === 'lb' && !estimate && Number.isInteger(v) ? String(v) : v.toFixed(1))

  // typing a weight (in your own unit)
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState('')
  /** typing was the reason the card opened (the pencil): Enter is then the whole edit's Done */
  const quick = useRef(false)
  const entered = useRef(false)
  const type = () => {
    haptic('tap')
    quick.current = !open
    entered.current = false
    setDraft(weight ? String(weight) : '')
    setTyping(true)
  }
  const commit = () => {
    const v = parseFloat(draft.replace(',', '.'))
    setTyping(false)
    if (Number.isNaN(v)) return
    const w = Math.max(0, Math.round(v * 100) / 100)
    if (quick.current && entered.current) onTyped(w)
    else onChange(w)
  }

  return (
    <div
      className={`wheel-col weight ${alt ? 'alt' : ''}`}
      // no weight yet (a pencil): a tap on it, while reading, goes straight to typing one (the card opens as it does)
      onClick={open || weight ? undefined : type}
    >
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
              <span className="wheel-unset">
                <IconPencil size={15} />
              </span>
            )
          }
          open={open}
          onTap={type}
          hint={hint}
          hintDelay={650}
          onSwiped={actions.learnWheel}
        />
        <div className={`wheel-figure ${open ? 'out' : ''}`} aria-hidden>
          {weight ? (
            <WeightFigure text={figure(toShown(weight), shown, alt)} unit={shown} alt={alt} />
          ) : (
            <span className="wheel-unset">
              <IconPencil size={15} />
            </span>
          )}
        </div>
        <AnimatePresence>
          {typing && (
            // the typing field fades in over the wheel instead of popping
            <motion.input
              key="weight-input"
              className="wheel-input"
              initial={{ opacity: 0, transform: 'scale(0.98)' }}
              animate={{ opacity: 1, transform: 'scale(1)' }}
              exit={{ opacity: 0, transform: 'scale(0.98)', transition: { duration: 0.12, ease: easeOut } }}
              transition={{ duration: 0.18, ease: easeOut }}
              autoFocus
              // the number pad with a decimal key (a weight can be 47.5) — and nothing but digits and one separator
              inputMode="decimal"
              pattern="[0-9]*[.,]?[0-9]*"
              enterKeyHint="done"
              placeholder={base}
              value={draft}
              onChange={(e) => setDraft(e.target.value.replace(/[^0-9.,]/g, '').replace(/([.,].*)[.,]/g, '$1'))}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                entered.current = true
                ;(e.target as HTMLInputElement).blur()
              }}
              onClick={(e) => e.stopPropagation()}
              aria-label={`${label} in ${base}`}
            />
          )}
        </AnimatePresence>
      </div>
      {/* its label is the unit switch while reading: this machine labelled in the other unit? read the weight there */}
      <button
        className={`wheel-label unit ${alt ? 'on' : ''}`}
        disabled={open}
        onClick={(e) => {
          e.stopPropagation()
          haptic('select')
          sfx.select()
          onAlt()
        }}
        aria-pressed={alt}
        aria-label="Show this weight in the other unit"
      >
        <span className="wheel-label-text">{label}</span>
        <span className="wheel-unit-mark" aria-hidden>
          <IconConvert size={12} />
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
