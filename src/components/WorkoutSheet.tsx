import { AnimatePresence, motion } from 'framer-motion'
import { useRef, useState } from 'react'
import { estimateMinutes, metaFor, prettyName, PROGRAMS, youtubeUrl, type ProgramId } from '../data'
import { openExternal } from '../lib/format'
import { haptic } from '../lib/haptics'
import { easeOut } from '../lib/motion'
import { sfx } from '../lib/sound'
import { actions, getState, pinKey, plannedWorkout, routineChanges, routineKey, useStore, type RoutineEdit } from '../store'
import { ExercisePicker } from './ExercisePicker'
import { EquipIcon, IconPencil, IconPlay, IconPlus, IconRemove, IconSwap, IconUndo, IconYouTube } from './Icons'
import { Grip, ReorderList } from './Reorder'
import { Btn, MorphHeight, Sheet } from './UI'

export type WorkoutTarget = { program: ProgramId; day: number; again?: boolean; edit?: boolean }

type Snapshot = { routine?: RoutineEdit; pins: Record<string, string> }

const fade = { duration: 0.22, ease: easeOut }

/**
 * One drawer for a workout: what's in it (with how-to videos) and Start — and, behind Edit, the same list to
 * change for good. Editing morphs it in place: each video button turns into a drag grip, additions get a remove
 * button and swaps an undo, and Start gives way to Reset All Changes · Add Exercise · Done · Cancel.
 * Additions are violet, swaps blue. Edits apply to every week of the workout (sets and reps follow the week).
 */
export function WorkoutSheet({
  target,
  week,
  onClose,
  onStart,
}: {
  target: WorkoutTarget | null
  week: number
  onClose: () => void
  onStart: (program: ProgramId, day: number, confirmed?: boolean) => void
}) {
  // re-render on any change to the edits or the pinned swaps
  useStore((s) => s.routines)
  useStore((s) => s.pins)
  // keep showing the last workout while the sheet slides away
  const last = useRef(target)
  if (target) last.current = target
  const shown = target ?? last.current

  const [editing, setEditing] = useState(false)
  const [picker, setPicker] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  // the workout as it was when you tapped Edit, for Cancel
  const snap = useRef<Snapshot | null>(null)
  // a new target opens in its own mode (Exercises → view, the Edit swipe → edit)
  const opened = useRef<WorkoutTarget | null>(null)
  if (target && target !== opened.current) {
    opened.current = target
    if (!!target.edit !== editing) setEditing(!!target.edit)
    snap.current = target.edit ? snapshot(target.program, target.day) : null
  }
  if (!target) opened.current = null

  if (!shown) return null
  const { program, day } = shown
  const s = getState()
  const w = plannedWorkout(program, week, day, s)
  const pins = s.pins ?? {}
  const rows = w.exercises.map((e, i) => ({ e, added: w.added[i], alt: pins[pinKey(program, day, e.name)] }))
  const changes = routineChanges(program, day, s)
  const changed = changes.added + changes.swapped > 0 || changes.reordered
  const summary = [changes.added ? `${changes.added} added` : '', changes.swapped ? `${changes.swapped} swapped` : '', changes.reordered ? 'your order' : '']
    .filter(Boolean)
    .join(' · ')

  const startEditing = () => {
    haptic('select')
    sfx.select()
    snap.current = snapshot(program, day)
    setEditing(true)
  }
  const done = () => {
    setEditing(false)
    snap.current = null
  }
  const cancel = () => {
    const sn = snap.current
    if (sn) actions.restoreRoutine(program, day, sn.routine, sn.pins)
    done()
  }
  const reorder = (from: number, to: number) => {
    const names = w.exercises.map((e) => e.name)
    const [x] = names.splice(from, 1)
    names.splice(to, 0, x)
    actions.setRoutineOrder(program, day, names)
  }

  return (
    <>
      <Sheet open={!!target} onClose={onClose}>
        <div className={`workout-sheet ${editing ? 'editing' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="sheet-title" style={{ flex: 1, minWidth: 0 }}>
              {w.title}
            </div>
            {/* Edit, only while viewing — in edit mode the buttons below take over */}
            <AnimatePresence initial={false}>
              {!editing && (
                <motion.span
                  key="edit"
                  initial={{ opacity: 0, transform: 'scale(0.8)' }}
                  animate={{ opacity: 1, transform: 'scale(1)' }}
                  exit={{ opacity: 0, transform: 'scale(0.8)' }}
                  transition={fade}
                >
                  <Btn className="btn btn-secondary edit-pill" hapticKind={null} onClick={startEditing}>
                    <IconPencil size={14} /> Edit
                  </Btn>
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          {/* the line under the title says what you're looking at — and, while editing, what you've changed */}
          <div className="workout-sheet-sub footnote">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={editing ? 'edit' : 'view'}
                style={{ display: 'block' }}
                initial={{ opacity: 0, transform: 'translate3d(0px, 4px, 0)' }}
                animate={{ opacity: 1, transform: 'translate3d(0px, 0px, 0)' }}
                exit={{ opacity: 0, transform: 'translate3d(0px, -4px, 0)', transition: { duration: 0.12 } }}
                transition={fade}
              >
                {editing ? (
                  <>
                    Every week of {w.title} · drag to reorder
                    {summary && <span style={{ color: 'var(--added)' }}> · {summary}</span>}
                  </>
                ) : (
                  <>
                    {PROGRAMS[program].name} · Week {week} · {w.exercises.length} exercises · ~{estimateMinutes(w)} min
                  </>
                )}
              </motion.span>
            </AnimatePresence>
          </div>

          <ReorderList
            items={rows}
            keyOf={(r) => r.e.name}
            labelOf={(r) => prettyName(r.alt ?? r.e.name)}
            style={{ ['--sep-inset' as string]: '58px', marginTop: 16 }}
            onReorder={reorder}
            renderRow={(r, _i, grip) => {
              const name = r.alt ?? r.e.name
              const meta = metaFor(name)
              const tint = r.alt ? 'var(--swap)' : r.added ? 'var(--added)' : undefined
              const amount = r.e.unit === 'sec' ? `${r.e.reps}s hold` : `${r.e.reps} reps${meta.perSide ? ' / side' : ''}`
              return (
                <>
                  <div className="cell" style={{ flex: 1, minWidth: 0, background: 'transparent', paddingRight: 4 }}>
                    <span className="cell-icon" style={{ position: 'relative', color: tint }}>
                      <EquipIcon type={meta.equip} size={20} />
                      {(r.alt || r.added) && (
                        <span className={`ex-badge ${r.alt ? '' : 'added'}`} style={{ width: 16, height: 16, right: -5, bottom: -5 }}>
                          {r.alt ? <IconSwap size={9} /> : <IconPlus size={10} />}
                        </span>
                      )}
                    </span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="cell-title" style={{ fontSize: 16, color: tint }}>
                        {prettyName(name)}
                      </div>
                      <div className="cell-sub">
                        {r.alt ? `instead of ${prettyName(r.e.name)} · ` : ''}
                        {r.e.sets} × {amount} · {r.e.rest[0]}–{r.e.rest[1]} min rest
                      </div>
                    </div>
                  </div>
                  {/* edit mode only: remove an addition / put a swapped exercise back. The slot opens from zero
                      width, so the text makes room smoothly */}
                  {(r.added || r.alt) && (
                    <span className="row-extra" aria-hidden={!editing}>
                      <span>
                        {r.added ? (
                          <button
                            className="row-action remove"
                            tabIndex={editing ? 0 : -1}
                            aria-label={`Remove ${prettyName(name)}`}
                            onClick={() => {
                              haptic('warning')
                              sfx.skip()
                              actions.setRoutineAdded(program, day, r.e.name, false)
                            }}
                          >
                            <IconRemove size={21} />
                          </button>
                        ) : (
                          <button
                            className="row-action undo"
                            tabIndex={editing ? 0 : -1}
                            aria-label={`Put ${prettyName(r.e.name)} back`}
                            onClick={() => {
                              haptic('select')
                              sfx.back()
                              actions.setPin(program, day, r.e.name, null)
                            }}
                          >
                            <IconUndo size={18} />
                          </button>
                        )}
                      </span>
                    </span>
                  )}
                  {/* the video button and the drag grip share one slot and morph into each other */}
                  <span className="row-swap-slot">
                    <span className="row-yt">
                    <a
                      className="yt-btn"
                      tabIndex={editing ? -1 : 0}
                      aria-hidden={editing}
                      href={youtubeUrl(name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        haptic('tap')
                        openExternal(e, youtubeUrl(name))
                      }}
                      aria-label={`Watch how to do ${prettyName(name)} on YouTube`}
                    >
                      <IconYouTube size={18} />
                    </a>
                    </span>
                    <span className="row-grip">
                      <Grip {...grip} />
                    </span>
                  </span>
                </>
              )
            }}
          />

          {/* Start ⇄ the four edit buttons: a quick cross-fade, the drawer's height following */}
          <MorphHeight style={{ marginTop: 12 }}>
            <AnimatePresence mode="wait" initial={false}>
              {editing ? (
                <motion.div
                  key="edit"
                  className="editor-actions"
                  style={{ marginTop: 0 }}
                  initial={{ opacity: 0, transform: 'scale(0.97)' }}
                  animate={{ opacity: 1, transform: 'scale(1)' }}
                  exit={{ opacity: 0, transform: 'scale(0.97)', transition: { duration: 0.12 } }}
                  transition={fade}
                >
                  <Btn className="btn btn-secondary" style={{ color: changed ? 'var(--danger)' : undefined }} disabled={!changed} hapticKind="warning" onClick={() => setConfirmReset(true)}>
                    Reset All Changes
                  </Btn>
                  <Btn className="btn btn-secondary" onClick={() => setPicker(true)}>
                    <IconPlus size={18} /> Add Exercise
                  </Btn>
                  <Btn className="btn btn-primary" hapticKind="success" onClick={done}>
                    Done
                  </Btn>
                  <Btn className="btn btn-secondary" onClick={cancel}>
                    Cancel
                  </Btn>
                </motion.div>
              ) : (
                <motion.div
                  key="view"
                  initial={{ opacity: 0, transform: 'scale(0.97)' }}
                  animate={{ opacity: 1, transform: 'scale(1)' }}
                  exit={{ opacity: 0, transform: 'scale(0.97)', transition: { duration: 0.12 } }}
                  transition={fade}
                >
                  <Btn
                    className="btn btn-primary btn-block"
                    onClick={() => {
                      onClose()
                      onStart(program, day, !!shown.again)
                    }}
                  >
                    <IconPlay size={14} /> {shown.again ? 'Do it again' : `Start ${w.title}`}
                  </Btn>
                </motion.div>
              )}
            </AnimatePresence>
          </MorphHeight>
        </div>
      </Sheet>

      <ExercisePicker
        open={picker}
        onClose={() => setPicker(false)}
        taken={new Set(rows.flatMap((r) => [r.e.name, r.alt ?? r.e.name]))}
        subtitle={`Added to the end of every ${w.title}. Drag it into place after.`}
        onPick={(name) => {
          haptic('success')
          sfx.select()
          setPicker(false)
          actions.setRoutineAdded(program, day, name, true)
        }}
      />

      {/* resetting everything can't be undone from here (Cancel only covers this edit) — ask first */}
      <Sheet open={confirmReset} onClose={() => setConfirmReset(false)}>
        <div className="stack gap-8">
          <div className="list center" style={{ padding: 16 }}>
            <div style={{ fontSize: 17, fontWeight: 600 }}>Are you sure?</div>
            <div className="footnote" style={{ marginTop: 6, fontSize: 14 }}>
              {w.title} goes back to the program{summary ? `: ${summary.replace('your order', 'the program’s order')} undone` : ''}.
            </div>
          </div>
          <Btn
            className="btn btn-danger btn-block"
            hapticKind="warning"
            onClick={() => {
              setConfirmReset(false)
              actions.resetRoutine(program, day)
            }}
          >
            Reset All Changes
          </Btn>
          <Btn className="btn btn-secondary btn-block" onClick={() => setConfirmReset(false)}>
            Keep My Changes
          </Btn>
        </div>
      </Sheet>
    </>
  )
}

function snapshot(program: ProgramId, day: number): Snapshot {
  const s = getState()
  const prefix = `${program}|${day}|`
  return { routine: s.routines?.[routineKey(program, day)], pins: Object.fromEntries(Object.entries(s.pins ?? {}).filter(([k]) => k.startsWith(prefix))) }
}
