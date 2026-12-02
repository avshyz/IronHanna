import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { estimateMinutes, metaFor, prettyName, PROGRAMS, type Exercise, type ProgramId } from '../data'
import { SUBS } from '../data/subs'
import { haptic } from '../lib/haptics'
import { easeOut } from '../lib/motion'
import { sfx } from '../lib/sound'
import { useLastDefined } from '../lib/useLastDefined'
import { actions, getState, pinKey, plannedWorkout, routineChanges, routineKey, useStore, type ExStatus, type RoutineEdit } from '../store'
import { ExercisePicker } from './ExercisePicker'
import { ConfirmSheet } from './ConfirmSheet'
import { SilkSheet, silkOn } from './SilkSheet'
import { ExIcon, VideoButton } from './ExerciseBits'
import { IconPencil, IconPlay, IconPlus, IconRemove, IconSwap } from './Icons'
import { SwapSheet } from './SwapSheet'
import { Grip, ReorderList, type GripProps } from './Reorder'
import { Btn, Collapse, MorphHeight, Sheet } from './UI'

/** one exercise in the drawer */
export interface SheetRow {
  key: string
  /** the planned exercise (its sets, reps and rest; name = the planned name) */
  ex: Exercise
  /** the name shown — the alternative when it's swapped */
  name: string
  added: boolean
  swapped: boolean
  /** during a workout: how far you got, and where you are */
  status?: ExStatus
  current?: boolean
}

/**
 * What the drawer shows and what its edits do. Two kinds: a workout of a routine (Home, All workouts — edits
 * are kept for every week) and the workout you're doing (edits change today's workout).
 */
export interface WorkoutSource {
  title: string
  /** the line under the title while viewing */
  info: ReactNode
  rows: SheetRow[]
  /** what you've changed, for the line under the title and the reset question; empty = nothing */
  summary: string
  /** the "Are you sure?" text for Reset All Changes */
  resetText: string
  resetAll: () => void
  reorder: (from: number, to: number) => void
  remove: (i: number) => void
  canRemove: (i: number) => boolean
  /** the alternative chosen for row i (null = the planned exercise) */
  swappedTo: (i: number) => string | null
  swap: (i: number, alt: string | null) => void
  add: (name: string) => void
  pickerSubtitle: string
  /** remember things as they are now; the returned function puts them back (Cancel) */
  snapshot: () => () => void
  /** tapping a row while viewing (jump to it, during a workout) */
  onRowTap?: (i: number) => void
  /** the buttons while viewing (Start, or Finish Workout Now) */
  viewFooter: ReactNode
  /** during a workout: Done asks "just this time, or every time?" — every time keeps today's changes for good */
  saveForGood?: () => void
}

const fade = { duration: 0.22, ease: easeOut }

// POC: the drawer and its questions in Silk's sheets (see SilkSheet); ?debug=oursheet for ours
const Drawer: ComponentType<{ open: boolean; onClose: () => void; children: ReactNode; page?: boolean; dismissible?: boolean }> = silkOn ? SilkSheet : Sheet

/**
 * One drawer for a workout: what's in it (with how-to videos) and its main button — and, behind Edit, the same
 * list to change. Editing morphs it in place: each video button turns into a drag grip, program exercises get a
 * Swap button and additions a remove button, and the main button gives way to
 * Reset All Changes · Add Exercise · Done · Cancel. Additions are violet, swaps blue.
 * Home and All workouts use it for a routine's workout (useRoutineSource); a running workout uses it for its
 * overview, with the exercises' progress on the rows and Finish Workout Now instead of Start.
 */
export function WorkoutSheet({ open, onClose, source, startInEdit = false }: { open: boolean; onClose: () => void; source: WorkoutSource | null; startInEdit?: boolean }) {
  const [editing, setEditing] = useState(false)
  const [picker, setPicker] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [swapAt, setSwapAt] = useState<number | null>(null)
  const [askKeep, setAskKeep] = useState(false)
  const [askClose, setAskClose] = useState(false)
  // what things were like when you tapped Edit, for Cancel — and whether you've changed anything since
  const undo = useRef<(() => void) | null>(null)
  const touched = useRef(false)
  const scroller = useRef<HTMLDivElement>(null)
  // every opening starts in its own mode (normally viewing)
  const wasOpen = useRef(false)
  if (open && !wasOpen.current) {
    wasOpen.current = true
    if (editing !== startInEdit) setEditing(startInEdit)
    undo.current = startInEdit && source ? source.snapshot() : null
  }
  if (!open) wasOpen.current = false
  if (!source) return null
  // every change made in edit mode goes through here, so Done knows whether there's anything to keep
  const touch =
    <A extends unknown[]>(fn: (...a: A) => void) =>
    (...a: A) => {
      touched.current = true
      fn(...a)
    }
  const src: WorkoutSource = {
    ...source,
    resetAll: touch(source.resetAll),
    reorder: touch(source.reorder),
    remove: touch(source.remove),
    swap: touch(source.swap),
    add: touch(source.add),
  }
  const { rows } = src
  const changed = !!src.summary

  const startEditing = () => {
    haptic('select')
    sfx.select()
    undo.current = src.snapshot()
    touched.current = false
    setEditing(true)
  }
  const leaveEditing = () => {
    setEditing(false)
    undo.current = null
    touched.current = false
  }
  // outside a workout every edit is the routine's; during one, changes are today's — Done asks whether they're for all workouts
  const done = () => (touched.current && src.saveForGood ? setAskKeep(true) : leaveEditing())
  const cancel = () => {
    undo.current?.()
    leaveEditing()
  }
  // closing the drawer (swipe it down, tap outside) in the middle of an edit: ask what to do with the changes
  // first. It stays up meanwhile; backing out of the question goes back to editing.
  const dirty = editing && touched.current
  const requestClose = () => (dirty ? setAskClose(true) : onClose())
  const closeWith = (keep: 'forGood' | 'today' | 'discard') => {
    if (keep === 'forGood') src.saveForGood?.()
    if (keep === 'discard') undo.current?.()
    // the drawer goes away as it is (still in edit mode); it opens in its own mode next time
    undo.current = null
    touched.current = false
    setAskClose(false)
    onClose()
  }
  const pick = (alt: string | null) => {
    if (swapAt == null) return
    haptic('select')
    sfx.select()
    src.swap(swapAt, alt)
    setSwapAt(null)
  }
  const swapRow = swapAt != null ? rows[swapAt] : null

  return (
    <>
      <Drawer open={open} onClose={requestClose} page dismissible={!dirty}>
        <div className={`workout-sheet ${editing ? 'editing' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="sheet-title" style={{ flex: 1, minWidth: 0 }}>
              {src.title}
            </div>
            {/* one pill: Edit while viewing, Cancel while editing (the labels cross-fade in place) */}
            <Btn
              className="btn btn-secondary edit-pill"
              hapticKind={null}
              onClick={editing ? cancel : startEditing}
              aria-label={editing ? 'Cancel editing' : 'Edit'}
            >
              <span className="edit-pill-labels" aria-hidden>
                <span className={editing ? 'off' : undefined}>
                  <IconPencil size={14} /> Edit
                </span>
                <span className={editing ? undefined : 'off'}>Cancel</span>
              </span>
            </Btn>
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
                    Drag to reorder
                    {src.summary && <span style={{ color: 'var(--added)' }}> · {src.summary}</span>}
                  </>
                ) : (
                  src.info
                )}
              </motion.span>
            </AnimatePresence>
          </div>

          {/* only the list scrolls; the title above and the buttons below stay put */}
          <div className="sheet-scroll workout-sheet-list" ref={scroller}>
            <ReorderList
              items={rows.map((r, i) => ({ r, i }))}
              keyOf={({ r }) => r.key}
              labelOf={({ r }) => prettyName(r.name)}
              style={{ ['--sep-inset' as string]: '58px' }}
              onReorder={src.reorder}
              renderRow={({ r, i }, _j, grip) => <Row r={r} i={i} src={src} editing={editing} grip={grip} onSwap={() => setSwapAt(i)} />}
            />
          </div>

          {/* back to the original workout: rare and destructive, so a quiet link (it asks first) — there only
              while editing something that has changes; it grows in and out, easing the buttons below along */}
          <AnimatePresence initial={false}>
            {editing && changed && (
              <Collapse key="reset">
                <div className="editor-reset-row">
                  <motion.button
                    className="editor-reset"
                    initial={{ opacity: 0, transform: 'scale(0.9)' }}
                    animate={{ opacity: 1, transform: 'scale(1)' }}
                    exit={{ opacity: 0, transform: 'scale(0.9)', transition: { duration: 0.2, ease: easeOut } }}
                    transition={{ duration: 0.3, ease: easeOut }}
                    onClick={() => {
                      haptic('warning')
                      setConfirmReset(true)
                    }}
                  >
                    Reset All Changes
                  </motion.button>
                </div>
              </Collapse>
            )}
          </AnimatePresence>

          {/* the main button ⇄ Add Exercise + Done: a quick cross-fade, the drawer's height following */}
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
                  <Btn className="btn btn-secondary" onClick={() => setPicker(true)}>
                    <IconPlus size={18} /> Add Exercise
                  </Btn>
                  <Btn className="btn btn-primary" hapticKind="success" onClick={done}>
                    Done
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
                  {src.viewFooter}
                </motion.div>
              )}
            </AnimatePresence>
          </MorphHeight>
        </div>
      </Drawer>

      <ExercisePicker
        open={picker}
        onClose={() => setPicker(false)}
        taken={new Set(rows.flatMap((r) => [r.ex.name, r.name]))}
        subtitle={src.pickerSubtitle}
        onPick={(name) => {
          haptic('success')
          sfx.select()
          setPicker(false)
          src.add(name)
          // it goes to the end: bring it into view once the picker is out of the way
          setTimeout(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }), 320)
        }}
      />

      {/* swap: the planned exercise, or one of the book's alternatives */}
      <SwapSheet planned={swapRow?.ex.name ?? null} selected={swapAt != null ? src.swappedTo(swapAt) : null} onPick={pick} onClose={() => setSwapAt(null)} />

      {/* resetting everything can't be undone from here (Cancel only covers this edit) — ask first */}
      <ConfirmSheet
        sheet={Drawer}
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Are you sure?"
        message={src.resetText}
        confirmLabel="Reset All Changes"
        onConfirm={() => {
          setConfirmReset(false)
          src.resetAll()
        }}
        cancelLabel="Keep My Changes"
      />

      {/* during a workout: today only, or from now on? */}
      <ConfirmSheet
        sheet={Drawer}
        open={askKeep}
        onClose={() => setAskKeep(false)}
        title="Keep these changes?"
        message={`Use them every time you do ${src.title}, or just today.`}
        tone="primary"
        confirmHaptic="success"
        confirmLabel="Every Time"
        onConfirm={() => {
          setAskKeep(false)
          src.saveForGood?.()
          leaveEditing()
        }}
        cancelLabel="Just Today"
        onCancel={() => {
          setAskKeep(false)
          leaveEditing()
        }}
      />

      {/* closing mid-edit: keep the changes (during a workout: every time, or just today) or throw them away */}
      <ConfirmSheet
        sheet={Drawer}
        open={askClose}
        onClose={() => setAskClose(false)}
        title="Keep your changes?"
        message={src.saveForGood ? `Use them every time you do ${src.title}, just today, or discard them.` : `Save what you changed in ${src.title}, or discard it.`}
        tone="primary"
        confirmHaptic="success"
        confirmLabel={src.saveForGood ? 'Every Time' : 'Save Changes'}
        onConfirm={() => closeWith(src.saveForGood ? 'forGood' : 'today')}
        alt={src.saveForGood ? { label: 'Just Today', onClick: () => closeWith('today') } : undefined}
        cancelLabel="Discard Changes"
        cancelTone="danger"
        onCancel={() => closeWith('discard')}
      />
    </>
  )
}

function Row({ r, i, src, editing, grip, onSwap }: { r: SheetRow; i: number; src: WorkoutSource; editing: boolean; grip: GripProps; onSwap: () => void }) {
  const meta = metaFor(r.name)
  const tint = r.swapped ? 'var(--swap)' : r.added ? 'var(--added)' : undefined
  const amount = r.ex.unit === 'sec' ? `${r.ex.reps}s hold` : `${r.ex.reps} reps${meta.perSide ? ' / side' : ''}`
  const st = r.status
  const canSwap = !r.added && !!SUBS[r.ex.name]?.length
  const canRemove = r.added && src.canRemove(i)
  const tap = !editing && src.onRowTap ? () => src.onRowTap!(i) : undefined
  const Body = tap ? 'button' : 'div'
  // the exercise changed under this row (a swap, or Reset swapping it back): the old one rolls up and out, the
  // new one rolls in from below, and the row flashes its new colour. A beat late — so it plays as the sheet
  // that made the change gets out of the way — and a touch later per row, so a Reset ripples down the list.
  const shown = useRef(r.name)
  const flash = useRef<HTMLSpanElement>(null)
  const delay = 0.14 + 0.04 * i
  useEffect(() => {
    if (shown.current === r.name) return
    shown.current = r.name
    flash.current?.animate([{ opacity: 0 }, { opacity: tint ? 0.22 : 0.1, offset: 0.25 }, { opacity: 0 }], {
      duration: 900,
      delay: delay * 1000,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.name])
  return (
    <>
      <span ref={flash} className="row-flash" style={{ background: tint ?? 'var(--text)' }} />
      <Body className="cell" style={{ flex: 1, minWidth: 0, background: 'transparent', paddingRight: 4 }} onClick={tap}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={r.name}
            className="row-main"
            initial={{ opacity: 0, transform: 'translate3d(0px, 18px, 0)' }}
            animate={{ opacity: 1, transform: 'translate3d(0px, 0px, 0)', transition: { duration: 0.34, ease: easeOut, delay: delay + 0.06 } }}
            exit={{ opacity: 0, transform: 'translate3d(0px, -18px, 0)', transition: { duration: 0.22, ease: easeOut, delay } }}
          >
            <ExIcon equip={meta.equip} status={st} swapped={r.swapped} added={r.added} current={r.current} />
            <span className="grow" style={{ minWidth: 0, textAlign: 'left' }}>
              <span className="cell-title" style={{ display: 'block', fontSize: 16, fontWeight: r.current ? 600 : 400, color: tint ?? (st === 'skipped' ? 'var(--skip)' : undefined) }}>
                {prettyName(r.name)}
              </span>
              <span className="cell-sub" style={{ display: 'block' }}>
                {r.ex.sets} × {amount} · {r.ex.rest[0]}–{r.ex.rest[1]} min rest
              </span>
            </span>
          </motion.span>
        </AnimatePresence>
      </Body>
      {/* where you are (during a workout) — folds away while editing to make room */}
      {r.current && (
        <span className="row-chip">
          <span>
            <span className="chip" style={{ height: 22, fontSize: 11, background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              Current
            </span>
          </span>
        </span>
      )}
      {/* edit mode only: remove an addition, or swap a program exercise for an alternative (blue when it's
          swapped). The slot opens from zero width, so the text makes room smoothly */}
      {(canRemove || canSwap) && (
        <span className="row-extra" aria-hidden={!editing}>
          <span>
            {canRemove ? (
              <button
                className="row-action remove"
                tabIndex={editing ? 0 : -1}
                aria-label={`Remove ${prettyName(r.name)}`}
                onClick={() => {
                  haptic('warning')
                  sfx.skip()
                  src.remove(i)
                }}
              >
                <IconRemove size={21} />
              </button>
            ) : (
              <button
                className={`row-action swap ${r.swapped ? 'on' : ''}`}
                tabIndex={editing ? 0 : -1}
                aria-label={`Swap ${prettyName(r.ex.name)} for an alternative`}
                onClick={() => {
                  haptic('tap')
                  sfx.select()
                  onSwap()
                }}
              >
                <IconSwap size={17} />
              </button>
            )}
          </span>
        </span>
      )}
      {/* the video button and the drag grip share one slot and morph into each other */}
      <span className="row-swap-slot">
        <span className="row-yt">
          <VideoButton name={r.name} hidden={editing} />
        </span>
        <span className="row-grip">
          <Grip {...grip} />
        </span>
      </span>
    </>
  )
}

/* ------------------------------------------------------------------ a workout of a routine */

export type WorkoutTarget = { program: ProgramId; day: number; again?: boolean; edit?: boolean }

/**
 * The drawer's source for a workout of a routine (Home, All workouts): the workout as you'll do it, with your
 * additions, order and pinned swaps; edits are kept for every week of it. Keeps the last workout while closing.
 */
export function useRoutineSource(target: WorkoutTarget | null, week: number, onStart: (program: ProgramId, day: number, confirmed?: boolean) => void, onClose: () => void): WorkoutSource | null {
  // re-render on any change to the edits or the pinned swaps
  useStore((s) => s.routines)
  useStore((s) => s.pins)
  const shown = useLastDefined(target)
  if (!shown) return null
  const { program, day } = shown
  const s = getState()
  const w = plannedWorkout(program, week, day, s)
  const pins = s.pins ?? {}
  const { summary } = routineChanges(program, day, s)
  return {
    title: w.title,
    info: `${PROGRAMS[program].name} · Week ${week} · ${w.exercises.length} exercises · ~${estimateMinutes(w)} min`,
    rows: w.exercises.map((e, i) => {
      const alt = pins[pinKey(program, day, e.name)]
      return { key: e.name, ex: e, name: alt ?? e.name, added: w.added[i], swapped: !!alt }
    }),
    summary,
    resetText: `${w.title} goes back to the program${summary ? `: ${summary.replace('your order', 'the program’s order')} undone` : ''}.`,
    resetAll: () => actions.resetRoutine(program, day),
    reorder: (from, to) => {
      const names = w.exercises.map((e) => e.name)
      const [x] = names.splice(from, 1)
      names.splice(to, 0, x)
      actions.setRoutineOrder(program, day, names)
    },
    remove: (i) => actions.setRoutineAdded(program, day, w.exercises[i].name, false),
    canRemove: () => true,
    swappedTo: (i) => pins[pinKey(program, day, w.exercises[i].name)] ?? null,
    swap: (i, alt) => actions.setPin(program, day, w.exercises[i].name, alt),
    add: (name) => actions.setRoutineAdded(program, day, name, true),
    pickerSubtitle: `Added to the end of every ${w.title}. Drag it into place after.`,
    snapshot: () => {
      const st = getState()
      const routine: RoutineEdit | undefined = st.routines?.[routineKey(program, day)]
      const prefix = `${program}|${day}|`
      const mine = Object.fromEntries(Object.entries(st.pins ?? {}).filter(([k]) => k.startsWith(prefix)))
      return () => actions.restoreRoutine(program, day, routine, mine)
    },
    viewFooter: (
      <Btn
        className="btn btn-primary btn-block"
        onClick={() => {
          onClose()
          onStart(program, day, !!shown.again)
        }}
      >
        <IconPlay size={14} /> {shown.again ? 'Do it again' : `Start ${w.title}`}
      </Btn>
    ),
  }
}
