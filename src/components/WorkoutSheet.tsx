import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { formatRest, metaFor, prettyName, PROGRAMS, setsReps, type Equipment, type Exercise, type RoutineId } from '../data'
import { debug } from '../lib/debug'
import { haptic } from '../lib/haptics'
import { easeOut, easeOutCSS } from '../lib/motion'
import { sfx } from '../lib/sound'
import { useLastDefined } from '../lib/useLastDefined'
import { CUSTOM_DRAFT } from '../lib/ownWorkout'
import { actions, beginDraft, getState, moveItem, pinKey, tweaked, plannedWorkout, routineChanges, useCustomEdited, useStore, type Draft, type DraftKey, type ExStatus, type TweakField } from '../store'
import { ExercisePicker } from './ExercisePicker'
import { ConfirmSheet } from './ConfirmSheet'
import { AppSheet } from './SilkSheet'
import { VideoButton } from './ExerciseBits'
import { ExerciseTweakSheet } from './ExerciseTweakSheet'
import { EquipIcon, IconCheck, IconList, IconPencil, IconPlay, IconPlus, IconRemove, IconSkip, IconSwap } from './Icons'
import { SwapSheet } from './SwapSheet'
import { Grip, ReorderList, type GripProps } from './Reorder'
import { SwipeRow, type SwipeAction } from './SwipeRow'
import { Btn, Collapse, MorphLabel } from './UI'
import { workoutSize } from './WeekRow'

/** one exercise in the drawer */
interface SheetRow {
  /** the planned exercise, with the sets, reps and rest you've set for it (name = the planned name) */
  ex: Exercise
  /** the program's prescription for it (what a change to sets, reps or rest is measured against) */
  plan: Exercise
  /** the name shown — the alternative when it's swapped */
  name: string
  added: boolean
  swapped: boolean
  /** can come out of the workout (any exercise of one you built); otherwise only additions can */
  removable?: boolean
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
  /** what you've changed, for the line under the title; empty = nothing */
  summary: string
  /** is there anything for Reset All Changes to undo? (by default: whenever there's a summary) */
  changed?: boolean
  resetAll: () => void
  /** what Reset All Changes asks first (by default: that the program's workout comes back) */
  resetQuestion?: string
  reorder: (from: number, to: number) => void
  /** take out an addition (one not done yet) */
  remove: (i: number) => void
  /** swap exercise i for an alternative (null: back to the planned one) */
  swap: (i: number, alt: string | null) => void
  /** the heading over the exercise being swapped, in its swap sheet (by default: Planned) */
  swapHeading?: string
  add: (name: string) => void
  /** change a row's sets, reps or rest (kept for this workout) */
  tweak: (i: number, field: TweakField, plan: number, value: number) => void
  pickerSubtitle: string
  /** what an edit can change: the slices of the store it drafts (rule 2), from its first change until Done or Cancel */
  draftKeys: readonly DraftKey[]
  /** tapping a row while viewing (jump to it, during a workout) */
  onRowTap?: (i: number) => void
  /** the main button while viewing (Start, or Finish Workout Now): it turns into Done while editing */
  main: MainAction
  /** during a workout: Done asks "just this time, or every time?" — every time keeps today's changes for good */
  saveForGood?: () => void
  /** a workout you build yourself: its name is a field while editing, an empty one says so, and the picker stays
   *  up so you can add one exercise after another */
  rename?: (title: string) => void
  /**
   * A workout you built (its drawer, and its overview during a workout): there's no program behind it, so its
   * sets, reps and rest are simply its own — never marked as changed, with nothing to reset them to but what
   * they were before this change.
   */
  own?: boolean
}

/** the drawer's main button while viewing: its label, what it does, and `tinted` for the softer lime one */
export type MainAction = { label: ReactNode; onClick: () => void; tinted?: boolean; disabled?: boolean }

const fade = { duration: 0.22, ease: easeOut }

/**
 * One drawer for a workout: what's in it (with how-to videos) and its main button — and, behind Edit, the same
 * list to change. Editing morphs it in place: each video button turns into a drag grip, a swipe on a row holds
 * its Edit and Swap (and Remove, for what can come out), the Edit pill turns into Cancel, and the main button
 * gives way to Modify | Done (with a Reset All Changes link above them once something has changed). Additions
 * are violet, swaps blue.
 * Home and All workouts use it for a routine's workout (useRoutineSource); a running workout uses it for its
 * overview, with the exercises' progress on the rows and Finish Workout Now instead of Start.
 */
/** how long a drawer takes to go: a new workout that's thrown away stays until then, so it doesn't empty as it leaves */
const LEAVE_MS = 450

/**
 * The rows' keys: a row is its planned exercise. But where that exercise gives way to another in the same place,
 * the row stays the row, and its content changes in place (as for any swap) instead of one row leaving while
 * another comes in: a swap in a workout you built puts the alternative there, and keeping a swap made during one
 * does the same. `was`: the planned names and their keys the last time.
 */
function rowKeys(was: { names: string[]; keys: string[] }, names: string[]): string[] {
  if (was.names.length === names.length && was.names.every((n, i) => n === names[i])) return was.keys
  const before = new Map(was.names.map((n, i) => [n, was.keys[i]]))
  const here = new Set(names)
  const samePlaces = was.names.length === names.length
  // the rows that stay: by name — or, a new name where another has gone, by place
  const keys = names.map((n, i) => before.get(n) ?? (samePlaces && !here.has(was.names[i]) ? was.keys[i] : null))
  const used = new Set(keys)
  // a new row is its name (with a number, should a row that has changed in place still go by that name)
  return keys.map((k, i) => {
    if (k != null) return k
    let key = names[i]
    for (let n = 2; used.has(key); n++) key = `${names[i]}~${n}`
    used.add(key)
    return key
  })
}

export function WorkoutSheet({
  open,
  onClose,
  source,
  startInEdit = false,
  draft: given = null,
}: {
  open: boolean
  onClose: () => void
  source: WorkoutSource | null
  /** opens in edit mode — a new workout you're building: Cancel then throws it away and closes the drawer */
  startInEdit?: boolean
  /** the draft a new workout was made in (by whoever opened the drawer): the edit it opens in carries on with it */
  draft?: Draft | null
}) {
  const [editing, setEditing] = useState(false)
  const [picker, setPicker] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [swapAt, setSwapAt] = useState<number | null>(null)
  // the row whose sets, reps and rest are being changed
  const [tweakAt, setTweakAt] = useState<number | null>(null)
  const [askKeep, setAskKeep] = useState(false)
  const [askClose, setAskClose] = useState(false)
  // the edit's changes, held back until Done (begun at the first change) — and whether you've changed anything
  const draft = useRef<Draft | null>(null)
  const touched = useRef(false)
  // the edit it opened in (a new workout): cancelling it closes the drawer
  const fresh = useRef(false)
  // the rows' keys, as they were (see rowKeys)
  const keyed = useRef<{ names: string[]; keys: string[] }>({ names: [], keys: [] })
  const scroller = useRef<HTMLDivElement>(null)
  // Going into edit mode, the rows show what a swipe on them holds: they slide open a little and close again, one
  // after the other down the list — until you've used one of those actions once. (Opening straight into edit
  // mode, it waits for the drawer to arrive first.)
  const [wave, setWave] = useState({ id: 0, from: 0 })
  const swipeLearned = useStore((s) => !!s.drawerSwipeLearned)
  const listEl = useRef<HTMLDivElement>(null)
  // Row by row, a beat apart: the video buttons and the grips turn into each other, a done or skipped row's mark
  // turns into its equipment (and back), a done row's strikethrough is wiped away, and a swapped or added row's
  // badge grows in. Driven here rather than by
  // CSS transitions with a delay each, for the same reason as the wave (see SwipeRow): a delayed start waits for
  // the main thread, which is busy just then. The state itself flips at once (no transitions in CSS).
  const morphed = useRef(editing)
  useLayoutEffect(() => {
    if (morphed.current === editing) return
    morphed.current = editing
    const list = listEl.current
    if (!list || !open || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const step = editing ? 28 : 14
    const gone = (r: number) => ({ opacity: 0, transform: `scale(0.8) rotate(${r}deg)` })
    const here = { opacity: 1, transform: 'scale(1) rotate(0deg)' }
    const small = { opacity: 0, transform: 'scale(0.3) rotate(0deg)' }
    list.querySelectorAll<HTMLElement>('.sheet-swipe-body').forEach((row, i) => {
      const hold = Math.min(i, 8) * step
      const total = hold + 260
      const morph = (from: Keyframe, to: Keyframe) => [
        { ...from, offset: 0 },
        { ...from, offset: hold / total, easing: 'cubic-bezier(0.34, 1.26, 0.64, 1)' },
        { ...to, offset: 1 },
      ]
      /** `inEdit`: it's there while editing (otherwise while viewing); it turns by `r` degrees, or grows from small */
      const turn = (sel: string, inEdit: boolean, r: number | null) => {
        const el = row.querySelector<HTMLElement>(sel)
        if (!el) return
        el.getAnimations().forEach((a) => a.cancel())
        const away = r == null ? small : gone(r)
        el.animate(inEdit === editing ? morph(away, here) : morph(here, away), { duration: total })
      }
      turn('.row-yt', false, 90)
      turn('.row-grip', true, -90)
      turn('.row-icon-mark', false, 90)
      turn('.row-icon-equip.over', true, -90)
      turn('.row-badge', true, null)
      // a done row's strikethrough: drawn from the left as you go back to reading, wiped away to the right as you
      // start editing (a line that shrinks towards its right end: it moves right as it gets shorter)
      const drawn = { transform: 'translateX(0%) scaleX(1)' }
      const strike = (from: Keyframe, to: Keyframe) => [
        { ...from, offset: 0 },
        { ...from, offset: hold / (hold + 320), easing: easeOutCSS },
        { ...to, offset: 1 },
      ]
      row.querySelectorAll<HTMLElement>('.row-strike').forEach((el) => {
        el.getAnimations().forEach((a) => a.cancel())
        el.animate(editing ? strike(drawn, { transform: 'translateX(100%) scaleX(0)' }) : strike({ transform: 'translateX(0%) scaleX(0)' }, drawn), { duration: hold + 320 })
      })
    })
  }, [editing, open])
  // every opening starts in its own mode (normally viewing)
  const wasOpen = useRef(false)
  if (open && !wasOpen.current) {
    wasOpen.current = true
    if (startInEdit && (debug.peek || !getState().drawerSwipeLearned)) setWave((w) => ({ id: w.id + 1, from: 560 }))
    if (editing !== startInEdit) setEditing(startInEdit)
    keyed.current = { names: [], keys: [] }
    draft.current = startInEdit ? given : null
    fresh.current = startInEdit
    // a new workout that comes with exercises (a copy) is already something to lose: closing it asks
    touched.current = startInEdit && !!source?.rows.length
  }
  if (!open) wasOpen.current = false
  // gone (closed, or taken away) with a draft still open: nothing kept it, so it's thrown away
  useEffect(() => {
    if (open) return
    const d = draft.current
    draft.current = null
    if (d) setTimeout(d.discard, LEAVE_MS)
  }, [open])
  useEffect(() => () => draft.current?.discard(), [])
  if (!source) return null
  // every change made in edit mode goes through here: the first one starts the draft, and Done knows there's
  // something to keep
  const touch =
    <A extends unknown[]>(fn: (...a: A) => void) =>
    (...a: A) => {
      touched.current = true
      draft.current ??= beginDraft(source.draftKeys)
      fn(...a)
    }
  const src: WorkoutSource = {
    ...source,
    resetAll: touch(source.resetAll),
    reorder: touch(source.reorder),
    remove: touch(source.remove),
    swap: touch(source.swap),
    add: touch(source.add),
    tweak: touch(source.tweak),
    rename: source.rename && touch(source.rename),
  }
  const { rows } = src
  const changed = src.changed ?? !!src.summary
  const names = rows.map((r) => r.ex.name)
  keyed.current = { names, keys: rowKeys(keyed.current, names) }
  const keyOf = new Map(rows.map((r, i) => [r, keyed.current.keys[i]]))

  const startEditing = () => {
    haptic('select')
    sfx.select()
    touched.current = false
    fresh.current = false
    setEditing(true)
    // (in the same render as editing: no second pass over every row as the wave starts)
    // (?debug=peek shows it again after it's been learned)
    if (debug.peek || !getState().drawerSwipeLearned) setWave((w) => ({ id: w.id + 1, from: 120 }))
  }
  /** end the edit's draft: keep it, or throw it away (`later`: once the drawer has gone) */
  const endDraft = (keep: boolean, later = false) => {
    const d = draft.current
    draft.current = null
    touched.current = false
    if (!d) return
    if (keep) d.commit()
    else if (later) setTimeout(d.discard, LEAVE_MS)
    else d.discard()
  }
  const leaveEditing = (keep: boolean) => {
    setEditing(false)
    endDraft(keep)
  }
  // outside a workout every edit is the routine's; during one, changes are today's — Done asks whether they're for all workouts
  const done = () => (touched.current && src.saveForGood ? setAskKeep(true) : leaveEditing(true))
  const cancel = () => {
    // a new workout you were building: nothing's left to look at, so the drawer goes (and the workout with it)
    if (fresh.current) {
      endDraft(false, true)
      return onClose()
    }
    leaveEditing(false)
  }
  const openPicker = () => {
    if (!editing) startEditing()
    setPicker(true)
  }
  // closing the drawer (swipe it down, tap outside) in the middle of an edit: ask what to do with the changes
  // first. It stays up meanwhile; backing out of the question goes back to editing.
  const dirty = editing && touched.current
  const requestClose = () => (dirty ? setAskClose(true) : onClose())
  const closeWith = (keep: 'forGood' | 'today' | 'discard') => {
    if (keep === 'forGood') src.saveForGood?.()
    // the drawer goes away as it is (still in edit mode); it opens in its own mode next time
    endDraft(keep !== 'discard', fresh.current)
    setAskClose(false)
    onClose()
  }
  const swapRow = swapAt != null ? rows[swapAt] : null
  const pick = (alt: string | null) => {
    if (!swapRow || swapAt == null) return
    haptic('select')
    sfx.select()
    // (the one it is already: nothing changes, so there's nothing to keep either)
    if ((alt ?? swapRow.ex.name) !== swapRow.name) src.swap(swapAt, alt)
    setSwapAt(null)
  }
  const tweakRow = tweakAt != null ? rows[tweakAt] : null

  return (
    <>
      <AppSheet open={open} onClose={requestClose} page dismissible={!dirty}>
        <div className={`workout-sheet ${editing ? 'editing' : ''}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {src.rename ? (
              /* a workout you built: its name is a field — read-only while viewing, an underline comes in to edit it */
              <label className="title-field">
              <input
                className="sheet-title title-input"
                value={src.title}
                readOnly={!editing}
                tabIndex={editing ? 0 : -1}
                enterKeyHint="done"
                autoComplete="off"
                maxLength={40}
                aria-label="Workout name"
                onChange={(e) => src.rename!(e.target.value)}
                onBlur={(e) => !e.target.value.trim() && src.rename!('My Workout')}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
              </label>
            ) : (
              <div className="sheet-title" style={{ flex: 1, minWidth: 0 }}>
                {src.title}
              </div>
            )}
            {/* one pill: Edit while viewing, Cancel while editing (the label morphs in place) */}
            <Btn
              className="btn btn-secondary edit-pill"
              hapticKind={null}
              onClick={editing ? cancel : startEditing}
              aria-label={editing ? 'Cancel editing' : 'Edit'}
            >
              <MorphLabel on={editing} off={{ icon: <IconPencil size={14} />, label: 'Edit' }} onState={{ label: 'Cancel' }} />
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
                    {rows.length > 0 && 'Drag to reorder'}
                    {src.summary && <span style={{ color: 'var(--added)' }}> · {src.summary}</span>}
                  </>
                ) : (
                  src.info
                )}
              </motion.span>
            </AnimatePresence>
          </div>

          {/* only the list scrolls; the title above and the buttons below stay put */}
          <div className="sheet-scroll workout-sheet-list" ref={(el) => { scroller.current = el; listEl.current = el }}>
            <ReorderList
              items={rows}
              keyOf={(r) => keyOf.get(r)!}
              labelOf={(r) => prettyName(r.name)}
              style={{ ['--sep-inset' as string]: '58px' }}
              onReorder={src.reorder}
              renderRow={(r, i, grip) => (
                <Row
                  r={r}
                  i={i}
                  src={src}
                  editing={editing}
                  grip={grip}
                  onSwap={() => setSwapAt(i)}
                  onTweak={() => setTweakAt(i)}
                  wave={editing && wave.id && (debug.peek || !swipeLearned) ? { id: wave.id, delay: wave.from + i * 80, reveal: 56 } : null}
                />
              )}
            />
            {/* nothing in it yet (a workout you're building): say so, in the middle of the list's space, and offer
                the picker — laid over the list, so it fades in and out without moving anything */}
            <AnimatePresence initial={false}>
              {rows.length === 0 && (
                <motion.div
                  key="empty"
                  className="workout-empty-box"
                  initial={{ opacity: 0, transform: 'scale(0.96)' }}
                  animate={{ opacity: 1, transform: 'scale(1)', transition: { duration: 0.3, ease: easeOut } }}
                  exit={{ opacity: 0, transform: 'scale(0.96)', transition: { duration: 0.18, ease: easeOut } }}
                >
                  <div className="workout-empty">
                    <span className="workout-empty-icon">
                      <IconList size={26} />
                    </span>
                    <div className="workout-empty-title">No exercises yet</div>
                    <div className="footnote">Pick them from the list: filter by push, pull, upper or lower, or by body part.</div>
                    <Btn className="btn btn-secondary workout-empty-add" onClick={openPicker}>
                      <IconPlus size={18} /> Add Exercises
                    </Btn>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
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

          {/* the main button (Start …, Finish Workout Now) morphs into Done: one button, whose pill draws back into
              the Done half as Modify comes in beside it, its label sliding along and turning into Done.
              Transform and opacity only (CSS transitions, see .drawer-actions) */}
          {/* (a workout with nothing in it yet has nothing to modify or keep: no buttons — the empty state offers the
              picker; they grow in with its first exercise) */}
          <AnimatePresence initial={false}>
          {rows.length > 0 && (
          <Collapse key="actions">
          <div className={`drawer-actions ${editing ? 'editing' : ''} ${src.main.tinted ? 'tinted' : ''}`}>
            <Btn className="btn btn-secondary drawer-add" onClick={() => setPicker(true)}>
              <IconPencil size={16} /> Modify
            </Btn>
            <Btn className="btn drawer-main" hapticKind={editing ? 'success' : undefined} disabled={!editing && src.main.disabled} onClick={editing ? done : src.main.onClick}>
              {/* the pill: its own half, and a piece reaching across the other half that slides in under it */}
              <span className="drawer-main-fill" aria-hidden />
              <span className="drawer-main-fill reach" aria-hidden />
              {/* both labels, over the whole row: centred on it, then on the Done half */}
              <span className="drawer-main-labels">
                <span className="drawer-main-label view" aria-hidden={editing}>
                  {src.main.label}
                </span>
                <span className="drawer-main-label edit" aria-hidden={!editing}>
                  <IconCheck size={16} /> Done
                </span>
              </span>
            </Btn>
          </div>
          </Collapse>
          )}
          </AnimatePresence>
        </div>
      </AppSheet>

      <ExercisePicker
        open={picker}
        onClose={() => setPicker(false)}
        taken={new Set(rows.flatMap((r) => [r.ex.name, r.name]))}
        // what can come out of the workout can also come out from here: tap it again
        removable={new Set(rows.filter((r) => (r.added || r.removable) && r.status !== 'done').flatMap((r) => [r.ex.name, r.name]))}
        onUnpick={(name) => {
          sfx.skip()
          src.remove(rows.findIndex((r) => r.ex.name === name || r.name === name))
        }}
        subtitle={src.pickerSubtitle}
        onPick={(name) => {
          haptic('success')
          sfx.select()
          src.add(name)
          // building a workout: the picker stays up for the next one (the one you picked shows as added)
          if (src.rename) return
          setPicker(false)
          // it goes to the end: bring it into view once the picker is out of the way
          setTimeout(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }), 320)
        }}
      />

      {/* swap: the planned exercise, or one of its alternatives (not one that's in the workout already) */}
      <SwapSheet
        planned={swapRow?.ex.name ?? null}
        selected={swapRow?.swapped ? swapRow.name : null}
        taken={new Set(rows.flatMap((r, i) => (i === swapAt ? [] : [r.ex.name, r.name])))}
        plannedTitle={src.swapHeading}
        onPick={pick}
        onClose={() => setSwapAt(null)}
      />

      {/* a row's sets, reps, rest and weight (its edit button, while editing) */}
      <ExerciseTweakSheet
        open={tweakRow != null}
        onClose={() => setTweakAt(null)}
        ex={tweakRow ? { ...tweakRow.ex, name: tweakRow.name } : null}
        plan={tweakRow?.plan ?? null}
        workout={src.title}
        own={src.own}
        onTweak={(field, plan, value) => tweakAt != null && src.tweak(tweakAt, field, plan, value)}
        // (a weight is the exercise's, wherever it's done — but it's still part of this edit: Cancel takes it back)
        onWeight={touch((name: string, weight: number) => actions.setWeight(name, weight))}
      />

      {/* resetting everything can't be undone from here (Cancel only covers this edit) — ask first */}
      <ConfirmSheet
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Are you sure?"
        message={src.resetQuestion ?? 'You’re going to revert changes made to this program.'}
        confirmLabel="Reset All Changes"
        onConfirm={() => {
          setConfirmReset(false)
          src.resetAll()
        }}
        cancelLabel="Keep My Changes"
      />

      {/* during a workout: today only, or from now on? */}
      <ConfirmSheet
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
          leaveEditing(true)
        }}
        cancelLabel="Just Today"
        onCancel={() => {
          setAskKeep(false)
          leaveEditing(true)
        }}
      />

      {/* closing mid-edit: keep the changes (during a workout: every time, or just today) or throw them away */}
      <ConfirmSheet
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

function Row({
  r,
  i,
  src,
  editing,
  grip,
  onSwap,
  onTweak,
  wave,
}: {
  r: SheetRow
  i: number
  src: WorkoutSource
  editing: boolean
  grip: GripProps
  onSwap: () => void
  onTweak: () => void
  /** going into edit mode: its turn in the wave down the list */
  wave: { id: number; delay: number; reveal?: number } | null
}) {
  const meta = metaFor(r.name)
  const tint = r.swapped ? 'var(--swap)' : r.added ? 'var(--added)' : undefined
  const st = r.status
  // an addition (or any exercise of a workout you built) can come out again, unless you've already done it
  const canRemove = (r.added || !!r.removable) && st !== 'done'
  // its sets, reps or rest aren't the program's (they show in lime) — in a workout you built they're simply its own
  const adjusted = !src.own && (r.ex.sets !== r.plan.sets || r.ex.reps !== r.plan.reps || r.ex.rest[0] !== r.plan.rest[0])
  // while viewing (during a workout), a tap jumps to it
  const tap = !editing && src.onRowTap ? () => src.onRowTap!(i) : undefined
  // (One element in both modes, a button only by its role: as a <button> while viewing and a <div> while editing,
  // everything in it was rebuilt on the way in and out of edit mode — and what's rebuilt can't change colour
  // smoothly, or have its strikethrough wiped away.)
  const asButton = tap && {
    role: 'button',
    tabIndex: 0,
    onClick: tap,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      tap()
    },
  }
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
      easing: easeOutCSS,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.name])
  const name = prettyName(r.name)
  // what a swipe on it holds, while editing: change its numbers, swap it for an alternative (every exercise has
  // some) — and, at the edge, take it out again: an addition, or any exercise of a workout you built
  const behind: SwipeAction[] = [
    {
      label: 'Edit',
      icon: <IconPencil size={18} />,
      tone: 'accent',
      ariaLabel: `Change sets, reps and rest of ${name}`,
      onPress: () => {
        sfx.select()
        actions.learnDrawerSwipe()
        onTweak()
      },
    },
    { label: 'Swap', icon: <IconSwap size={18} />, tone: 'swap', ariaLabel: `Swap ${prettyName(r.ex.name)} for an alternative`, onPress: () => (sfx.select(), actions.learnDrawerSwipe(), onSwap()) },
    ...(canRemove ? [{ label: 'Remove', icon: <IconRemove size={20} />, tone: 'danger' as const, ariaLabel: `Remove ${name}`, onPress: () => (sfx.skip(), actions.learnDrawerSwipe(), src.remove(i)) }] : []),
  ]
  return (
    <>
      <span ref={flash} className="row-flash" style={{ background: tint ?? 'var(--text)' }} />
      {/* where you are (during a workout): the row is tinted lime, and the tint fades over to the next one as you go */}
      <span className={`row-current ${r.current ? 'on' : ''}`} aria-hidden />
      {/* (the reorder list animates a row's leaving itself) */}
      <SwipeRow className="sheet-swipe" trailing={behind} disabled={!editing} wave={wave} collapseOnExit={false}>
        <span className="sheet-swipe-body">
          <div className="cell" style={{ flex: 1, minWidth: 0, background: 'transparent', paddingRight: 4 }} aria-current={r.current ? 'step' : undefined} {...asButton}>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={r.name}
                className={`row-main ${st === 'done' ? 'done' : ''} ${r.current ? 'current' : ''}`}
                // (what it's tinted with while editing: see .row-title, .row-icon)
                style={{ ['--tint' as string]: tint } as CSSProperties}
                initial={{ opacity: 0, transform: 'translate3d(0px, 18px, 0)' }}
                animate={{ opacity: 1, transform: 'translate3d(0px, 0px, 0)', transition: { duration: 0.34, ease: easeOut, delay: delay + 0.06 } }}
                exit={{ opacity: 0, transform: 'translate3d(0px, -18px, 0)', transition: { duration: 0.22, ease: easeOut, delay } }}
              >
                <RowIcon equip={meta.equip} status={st} swapped={r.swapped} added={r.added} />
                <span className="grow" style={{ minWidth: 0, textAlign: 'left' }}>
                  <RowTitle name={name} done={st === 'done'} bold={r.current} />
                  <span className={`cell-sub row-sub ${adjusted ? 'adjusted' : ''}`} style={{ display: 'block' }}>
                    {setsReps(r.ex, r.name)} · {formatRest(r.ex.rest)} rest
                  </span>
                </span>
              </motion.span>
            </AnimatePresence>
          </div>
          {/* the video button and the drag grip share one slot and morph into each other (the grip slides with
              the row: its actions come in from the row's edge, past it) */}
          <span className="row-swap-slot">
            <span className="row-yt">
              <VideoButton name={r.name} hidden={editing} iconSize={20} />
            </span>
            <span className="row-grip">
              <Grip {...grip} />
            </span>
          </span>
        </span>
      </SwipeRow>
    </>
  )
}

/**
 * A row's name. One that's done is struck through while reading: a line over each line of the name (a long one
 * wraps), drawn as its own element so it can be drawn and wiped away with a transform — WorkoutSheet does that on
 * the way into and out of edit mode, where the line isn't shown.
 */
function RowTitle({ name, done, bold = false }: { name: string; done: boolean; bold?: boolean }) {
  const text = useRef<HTMLSpanElement>(null)
  const [lines, setLines] = useState<{ left: number; top: number; width: number }[]>([])
  useLayoutEffect(() => {
    const el = text.current
    const box = el?.parentElement
    if (!el || !box || !done) return setLines((was) => (was.length ? [] : was))
    const measure = () => {
      const b = box.getBoundingClientRect()
      // (through the middle of the lowercase letters, a little below the line's own middle)
      const now = [...el.getClientRects()].map((r) => ({ left: Math.round(r.left - b.left), top: Math.round(r.top - b.top + r.height * 0.54), width: Math.round(r.width) }))
      setLines((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    return () => ro.disconnect()
  }, [name, done])
  return (
    <span className="cell-title row-title" style={{ display: 'block', position: 'relative', fontSize: 16, fontWeight: bold ? 600 : 400 }}>
      <span ref={text}>{name}</span>
      {lines.map((l, i) => (
        <span key={i} className="row-strike" style={l} aria-hidden />
      ))}
    </span>
  )
}

/**
 * A row's icon. Reading, the list is quiet: the equipment with no colour — or, for an exercise that's done or
 * skipped, that mark in its place (a done row is greyed, name and all) — and nothing about swaps and additions. Editing is where the workout's make-up matters:
 * the mark turns into the equipment, it takes its colour (lime; blue for a swap, violet for an addition), and a
 * swap's or an addition's badge grows in. (The two states are in `.workout-sheet.editing`'s CSS; WorkoutSheet
 * animates between them, row by row.)
 */
function RowIcon({ equip, status, swapped, added }: { equip: Equipment; status?: ExStatus; swapped?: boolean; added?: boolean }) {
  const mark = status === 'done' || status === 'skipped' ? status : null
  return (
    <span className="cell-icon row-icon">
      {mark && (
        <span className="row-icon-mark" data-status={mark}>
          {mark === 'done' ? <IconCheck size={16} /> : <IconSkip size={14} />}
        </span>
      )}
      <span className={`row-icon-equip ${mark ? 'over' : ''}`}>
        <EquipIcon type={equip} size={20} />
      </span>
      {/* (its mark can go while the row stays — a swap kept for good in a workout you built: it shrinks away) */}
      <AnimatePresence initial={false}>
        {(swapped || added) && (
          <motion.span key="badge" className="row-badge-slot" exit={{ opacity: 0, transform: 'scale(0.3)', transition: { duration: 0.2, ease: easeOut } }}>
            <span className={`ex-badge row-badge ${swapped ? '' : 'added'}`}>{swapped ? <IconSwap size={9} /> : <IconPlus size={10} />}</span>
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}

/* ------------------------------------------------------------------ a workout of a routine */

/** what an edit of a routine's workout changes: its additions and order, swaps, sets/reps/rest — and weights,
 *  which are the exercises' but can be changed from here */
const ROUTINE_DRAFT: readonly DraftKey[] = ['routines', 'pins', 'tweaks', 'weights']

/** a workout to show in the drawer; `fresh`: a new one of your own, opened to edit — made in `draft` */
export type WorkoutTarget = { program: RoutineId; day: number; again?: boolean; fresh?: boolean; draft?: Draft }

/**
 * The drawer's source for a workout of a routine (Home, All workouts): the workout as you'll do it, with your
 * additions, order and pinned swaps; edits are kept for every week of it. Keeps the last workout while closing.
 */
export function useRoutineSource(target: WorkoutTarget | null, week: number, onStart: (program: RoutineId, day: number, confirmed?: boolean) => void): WorkoutSource | null {
  // re-render on any change to the edits or the pinned swaps
  useStore((s) => s.routines)
  useStore((s) => s.pins)
  useStore((s) => s.tweaks)
  useStore((s) => s.custom)
  const shown = useLastDefined(target)
  // (a workout you built: has an edit changed it since it was last kept?)
  const edited = useCustomEdited(shown?.program === 'custom' ? shown.day : null)
  if (!shown) return null
  const { program, day } = shown
  if (program === 'custom') return customSource(day, week, onStart, edited)
  const s = getState()
  const w = plannedWorkout(program, week, day, s)
  const pins = s.pins ?? {}
  const changes = routineChanges(program, day, s)
  const { summary } = changes
  return {
    title: w.title,
    info: `${PROGRAMS[program].name} · Week ${week} · ${workoutSize(w)}`,
    rows: w.exercises.map((e, i) => {
      const alt = pins[pinKey(program, day, e.name)]
      // with the sets and reps you've set for it in this workout
      return { ex: tweaked(s, e, pinKey(program, day, alt ?? e.name)), plan: e, name: alt ?? e.name, added: w.added[i], swapped: !!alt }
    }),
    summary,
    resetAll: () => actions.resetRoutine(program, day),
    reorder: (from, to) => actions.setRoutineOrder(program, day, moveItem(w.exercises.map((e) => e.name), from, to)),
    remove: (i) => actions.setRoutineAdded(program, day, w.exercises[i].name, false),
    swap: (i, alt) => actions.setPin(program, day, w.exercises[i].name, alt),
    add: (name) => actions.setRoutineAdded(program, day, name, true),
    tweak: (i, field, plan, value) => {
      const e = w.exercises[i]
      actions.tweak(program, day, pins[pinKey(program, day, e.name)] ?? e.name, field, plan, value)
    },
    pickerSubtitle: `Added to the end of every ${w.title}. Drag it into place after.`,
    draftKeys: ROUTINE_DRAFT,
    main: {
      label: (
        <>
          <IconPlay size={14} /> {shown.again ? 'Do it again' : `Start ${w.title}`}
        </>
      ),
      // the drawer stays up meanwhile: a question (a workout already in progress) comes up over it, and the
      // drawer closes once the workout opens (whoever opens it closes the drawer)
      onClick: () => onStart(program, day, !!shown.again),
    },
  }
}

/* ------------------------------------------------------------------ a workout you built */

/**
 * The drawer's source for a workout you built (All workouts → Add your own workout): its exercises in your order,
 * every one of them yours to take out, its name a field while editing. There's no program behind it: the workout
 * as it's kept is the program. So nothing in it is marked as a change (no blue, violet or lime), a swap puts the
 * alternative in the exercise's place, and Reset All Changes is only there while this edit has changed something
 * (`edited`) — it puts the workout back as it was last kept, like Cancel but still editing. (A new one has
 * nothing to go back to: Cancel throws it away.)
 */
function customSource(id: number, week: number, onStart: (program: RoutineId, day: number, confirmed?: boolean) => void, edited: boolean): WorkoutSource {
  const s = getState()
  const w = plannedWorkout('custom', week, id, s)
  const names = w.exercises.map((e) => e.name)
  return {
    title: w.title,
    info: names.length ? `Your workout · ${workoutSize(w)}` : 'Your workout · no exercises yet',
    rows: w.exercises.map((e) => ({ ex: tweaked(s, e, pinKey('custom', id, e.name)), plan: e, name: e.name, added: false, removable: true, swapped: false })),
    own: true,
    summary: '',
    changed: edited,
    resetAll: () => actions.revertCustom(id),
    resetQuestion: `This puts ${w.title} back as it was before you started editing.`,
    reorder: (from, to) => actions.updateCustom(id, { exercises: moveItem(names, from, to) }),
    remove: (i) => actions.updateCustom(id, { exercises: names.filter((_, j) => j !== i) }),
    // (nothing is planned here but the workout itself: the first choice is simply the exercise that's there)
    swapHeading: 'In your workout',
    swap: (i, alt) => alt && actions.swapInCustom(id, names[i], alt, week),
    add: (name) => !names.includes(name) && actions.updateCustom(id, { exercises: [...names, name] }),
    tweak: (i, field, plan, value) => actions.tweak('custom', id, names[i], field, plan, value),
    rename: (title) => actions.updateCustom(id, { title }),
    pickerSubtitle: 'Tap each one you want. Drag them into place after.',
    draftKeys: CUSTOM_DRAFT,
    main: {
      label: (
        <>
          <IconPlay size={14} /> Start Workout
        </>
      ),
      disabled: names.length === 0,
      onClick: () => onStart('custom', id, true),
    },
  }
}
