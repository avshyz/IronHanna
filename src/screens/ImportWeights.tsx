import { AnimatePresence } from 'framer-motion'
import { useMemo, useRef, useState } from 'react'
import type { Nav } from '../App'
import { metaFor, prettyName } from '../data'
import { fmtWeight } from '../lib/format'
import { haptic } from '../lib/haptics'
import { shownWeight } from '../lib/units'
import { firstChoices, parseWeights, supersededAt, weightsToSet, type Choices, type ImportRow } from '../lib/importWeights'
import { actions, useStore, type Unit } from '../store'
import { ConfirmSheet } from '../components/ConfirmSheet'
import { ExercisePicker } from '../components/ExercisePicker'
import { EquipIcon, IconCheck, IconClose, IconUndo } from '../components/Icons'
import { Btn, Collapse, MorphHeight, MorphLabel, Screen } from '../components/UI'
import { sfx } from '../lib/sound'

/**
 * Settings → Import weights: read working weights out of a JSON file and keep them.
 *
 * Weights are one per exercise in the store, so an import reaches every path and every week at once — which is
 * the whole point of it. Sets, reps and rest are not imported (see lib/importWeights for why).
 *
 * Nothing is written until the last button (CLAUDE.md rule 2): the file is read, every row is shown with the
 * weight it would set, and a row whose name the app doesn't know waits for an exercise to be chosen or skipped.
 * Leaving with rows still waiting asks first. One primary button across both steps: Review turns into Set
 * (rule 5), and rows ease between the two sections as they're settled (rule 3).
 */
export function ImportWeights({ nav }: { nav: Nav }) {
  const unit = useStore((s) => s.unit)
  const current = useStore((s) => s.weights)
  const [text, setText] = useState('')
  const [rows, setRows] = useState<ImportRow[] | null>(null)
  /** the exercise each row means: its match, or one chosen by hand (null: nothing known yet) */
  const [picked, setPicked] = useState<Choices>([])
  /** rows left out by hand */
  const [skipped, setSkipped] = useState<boolean[]>([])
  /** rows that have been chosen or skipped: they stop asking to be checked */
  const [seen, setSeen] = useState<boolean[]>([])
  const [error, setError] = useState<string | null>(null)
  /** the row whose exercise is being chosen by hand (an index), or none */
  const [choosing, setChoosing] = useState<number | null>(null)
  const [askLeave, setAskLeave] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  /** what each row would set: the exercise it means, unless it's been skipped */
  const choices = useMemo(() => picked.map((ex, i) => (skipped[i] ? null : ex)), [picked, skipped])
  const dead = useMemo(() => supersededAt(choices), [choices])
  /** rows nothing matched and nobody has chosen for: skipping them is a decision, leaving them isn't */
  const waiting = rows?.reduce((n, _, i) => n + (picked[i] == null && !skipped[i] ? 1 : 0), 0) ?? 0
  const toSet = rows ? weightsToSet(rows, choices) : []

  const read = (raw: string) => {
    const parsed = parseWeights(raw)
    if (!parsed.ok) {
      setError(parsed.error)
      setRows(null)
      haptic('warning')
      return
    }
    setError(null)
    setRows(parsed.rows)
    setPicked(firstChoices(parsed.rows))
    setSkipped(parsed.rows.map(() => false))
    setSeen(parsed.rows.map(() => false))
    haptic('tap')
  }

  const pickFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const raw = await file.text()
      setText(raw)
      read(raw)
    } catch {
      setError('That file couldn’t be read.')
    }
  }

  /** back to the file, keeping what was pasted (so a typo can be fixed and read again) */
  const startOver = () => {
    setRows(null)
    setError(null)
  }

  const leave = () => {
    if (rows && waiting > 0) return setAskLeave(true)
    nav.back()
  }

  const apply = () => {
    actions.importWeights(toSet)
    sfx.select()
    haptic('success')
    nav.back()
  }

  const at = <T,>(list: T[], i: number, v: T) => list.map((was, j) => (j === i ? v : was))
  /** the exercise a row means, chosen by hand */
  const choose = (i: number, ex: string) => {
    setPicked((p) => at(p, i, ex))
    setSkipped((s) => at(s, i, false))
    setSeen((s) => at(s, i, true))
    haptic('select')
  }
  /** leave a row out, or put it back */
  const skip = (i: number, off: boolean) => {
    setSkipped((s) => at(s, i, off))
    setSeen((s) => at(s, i, true))
    haptic(off ? 'warning' : 'select')
  }

  return (
    <Screen
      title="Import weights"
      back={{ onClick: leave }}
      bottom={
        // one button across both steps: its label turns from Review into what it will keep (rule 5)
        <Btn
          className="btn btn-primary btn-block"
          hapticKind={null}
          disabled={rows ? toSet.length === 0 : !text.trim()}
          onClick={() => (rows ? apply() : read(text))}
        >
          <MorphLabel
            on={!!rows}
            off={{ label: 'Review the file' }}
            onState={{ icon: <IconCheck size={18} />, label: toSet.length === 1 ? 'Set 1 weight' : `Set ${toSet.length} weights` }}
          />
        </Btn>
      }
    >
      {/* .import-step establishes a block formatting context: without one the first list header's top margin
          collapses out of the measured box and MorphHeight clips the last line of the step (rule 3's helper
          only animates to the height it is told). */}
      <MorphHeight>
        <div className="import-step">
        {rows ? (
          <Review
            rows={rows}
            picked={picked}
            skipped={skipped}
            seen={seen}
            dead={dead}
            unit={unit}
            current={current}
            waiting={waiting}
            onSkip={skip}
            onPick={setChoosing}
            onStartOver={startOver}
          />
        ) : (
          <Source text={text} error={error} onText={setText} onFile={pickFile} fileInput={fileInput} />
        )}
        </div>
      </MorphHeight>

      {/* a row whose name the app doesn't know (or a guess being corrected): pick the exercise it means */}
      <ExercisePicker
        open={choosing != null}
        onClose={() => setChoosing(null)}
        taken={new Set()}
        title="Which exercise?"
        subtitle={choosing != null && rows ? `“${rows[choosing].raw}” in the file${rows[choosing].note ? ` — ${rows[choosing].note}` : ''}` : undefined}
        onPick={(name) => {
          if (choosing != null) choose(choosing, name)
          setChoosing(null)
        }}
      />

      <ConfirmSheet
        open={askLeave}
        onClose={() => setAskLeave(false)}
        title="Leave the import?"
        message={`${waiting === 1 ? 'One exercise hasn’t' : `${waiting} exercises haven’t`} been matched yet. Nothing has been kept.`}
        confirmLabel="Discard"
        cancelLabel="Keep Going"
        onConfirm={() => {
          setAskLeave(false)
          nav.back()
        }}
      />
    </Screen>
  )
}

/* ---------------------------------------------------------------- step one: the file */

function Source({
  text,
  error,
  onText,
  onFile,
  fileInput,
}: {
  text: string
  error: string | null
  onText: (v: string) => void
  onFile: (f: File | undefined) => void
  fileInput: React.RefObject<HTMLInputElement | null>
}) {
  return (
    <>
      <div className="list-header">File</div>
      <div className="list">
        <Btn className="cell" as="div" onClick={() => fileInput.current?.click()}>
          <div className="grow cell-title">Choose a JSON file</div>
          <span className="cell-value">Files, iCloud…</span>
        </Btn>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json,.txt"
        aria-label="Choose a JSON file"
        className="file-input"
        onChange={(e) => {
          onFile(e.target.files?.[0])
          // so the same file can be chosen again after it's been edited
          e.target.value = ''
        }}
      />

      <div className="list-header">Or paste it</div>
      <div className="list" style={{ padding: 12 }}>
        <textarea
          className="paste-field"
          value={text}
          onChange={(e) => onText(e.target.value)}
          placeholder={'{\n  "unit": "kg",\n  "exercises": [\n    { "ex": "Lat Pulldown", "weight": 35 }\n  ]\n}'}
          aria-label="Paste the JSON"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          rows={8}
        />
      </div>

      <AnimatePresence initial={false}>
        {error && (
          <Collapse key="error">
            <div className="import-error" role="alert">
              {error}
            </div>
          </Collapse>
        )}
      </AnimatePresence>

      <div className="list-footer">
        Each exercise gets one working weight, shared by all three paths and every week. Sets, reps and rest stay the program’s — change those in a
        workout. Weights are read as kilograms unless the file says <code>"unit": "lb"</code>.
      </div>
    </>
  )
}

/* ---------------------------------------------------------------- step two: the review */

function Review({
  rows,
  picked,
  skipped,
  seen,
  dead,
  unit,
  current,
  waiting,
  onSkip,
  onPick,
  onStartOver,
}: {
  rows: ImportRow[]
  picked: Choices
  skipped: boolean[]
  seen: boolean[]
  dead: boolean[]
  unit: Unit
  current: Record<string, number>
  waiting: number
  onSkip: (i: number, off: boolean) => void
  onPick: (i: number) => void
  onStartOver: () => void
}) {
  /** a row asks to be checked until it's been settled: the app didn't know the name, or only guessed at it */
  const needsLook = (i: number) => !seen[i] && !skipped[i] && rows[i].match.kind !== 'exact'
  const all = rows.map((_, i) => i)
  /** the four groups, in the order they're shown — every row is in exactly one */
  const replaced = all.filter((i) => dead[i])
  const check = all.filter((i) => !dead[i] && needsLook(i))
  const ready = all.filter((i) => !dead[i] && !needsLook(i) && !skipped[i] && picked[i] != null)
  const out = all.filter((i) => !dead[i] && !needsLook(i) && (skipped[i] || picked[i] == null))

  const row = (i: number) => {
    const r = rows[i]
    const off = skipped[i]
    /** the exercise it means (even while skipped, so putting it back brings it along) */
    const ex = picked[i]
    const was = ex != null ? current[ex] : undefined
    const sub = off
      ? 'Left out'
      : ex == null
        ? 'Not in the app'
        : r.match.kind !== 'exact'
          ? `From “${r.raw}”`
          : (r.note ?? (was != null && was !== r.kg ? `Was ${fmtWeight(shownWeight(was, unit))} ${unit}` : 'New'))
    return (
      <Collapse key={`${i}|${r.raw}`}>
        <div className={`cell import-row ${off || ex == null ? 'skipped' : ''}`}>
          <button
            className="grow import-row-main"
            onClick={() => {
              haptic('tap')
              onPick(i)
            }}
            aria-label={ex ? `${prettyName(ex)} — change the exercise` : `“${r.raw}” — choose an exercise`}
          >
            <span className="cell-icon">
              <EquipIcon type={metaFor(ex ?? r.raw).equip} size={20} />
            </span>
            <span className="import-row-text">
              <span className="cell-title">{ex ? prettyName(ex) : r.raw}</span>
              <span className="cell-sub">{sub}</span>
            </span>
          </button>
          <span className="import-row-weight">{r.kg === 0 ? 'Bar only' : `${fmtWeight(shownWeight(r.kg, unit))} ${unit}`}</span>
          {/* leaving a row out, and putting it back. A row nothing matched can be left out too: that settles it,
              so it stops asking to be checked and leaving the screen doesn't ask about it. */}
          <button
            className="import-row-skip"
            onClick={() => onSkip(i, !off)}
            aria-label={off ? `Put ${ex ? prettyName(ex) : r.raw} back` : `Skip ${ex ? prettyName(ex) : r.raw}`}
          >
            {off ? <IconUndo size={15} /> : <IconClose size={15} />}
          </button>
        </div>
      </Collapse>
    )
  }

  return (
    <>
      {/* what the file came to, counted the way the button keeps it: left-out rows are neither ready nor pending */}
      <div className="list-header">
        {ready.length === 0 ? 'Nothing to set' : `${ready.length} ready`}
        {check.length > 0 && ` · ${check.length} to check`}
        {out.length > 0 && ` · ${out.length} left out`}
      </div>

      <AnimatePresence initial={false}>
        {check.length > 0 && (
          <Collapse key="check">
            <div className="list">{check.map(row)}</div>
            <div className="list-footer">
              {waiting > 0 ? 'Tap one to say which exercise it is, or leave it out.' : 'These were guessed from the names in the file — tap one to change it.'}
            </div>
          </Collapse>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {ready.length > 0 && (
          <Collapse key="ready">
            {check.length > 0 && <div className="list-header">Ready</div>}
            <div className="list">{ready.map(row)}</div>
          </Collapse>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {out.length > 0 && (
          <Collapse key="out">
            <div className="list-header">Left out</div>
            <div className="list">{out.map(row)}</div>
          </Collapse>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {replaced.length > 0 && (
          <Collapse key="replaced">
            <div className="list-header">Mentioned twice</div>
            <div className="list import-replaced">
              {replaced.map((i) => (
                <div className="cell" key={`dup-${i}`}>
                  <div className="grow">
                    <div className="cell-title">{rows[i].raw}</div>
                    <div className="cell-sub">A later line sets this exercise</div>
                  </div>
                  <span className="cell-value">
                    {fmtWeight(shownWeight(rows[i].kg, unit))} {unit}
                  </span>
                </div>
              ))}
            </div>
          </Collapse>
        )}
      </AnimatePresence>

      <div className="list" style={{ marginTop: 22 }}>
        <Btn className="cell" as="div" onClick={onStartOver}>
          <div className="grow cell-title" style={{ color: 'var(--accent)' }}>
            Choose another file
          </div>
        </Btn>
      </div>
    </>
  )
}
