import { AnimatePresence, motion, type Variants } from 'framer-motion'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Nav } from '../App'
import { metaFor, prettyName, PROGRAMS, type Exercise } from '../data'
import { SUBS } from '../data/subs'
import { IconClose, IconConvert, IconFire, IconInfo, IconList, IconNext, IconPause, IconPencil, IconPlay, IconRewind, IconSkip, IconSwap } from '../components/Icons'
import { WorkoutSheet, type WorkoutSource } from '../components/WorkoutSheet'
import { ConfirmSheet } from '../components/ConfirmSheet'
import { ExIcon, VideoButton } from '../components/ExerciseBits'
import { SwapSheet } from '../components/SwapSheet'
import { useLastDefined } from '../lib/useLastDefined'
import { RestButton, RestTrack, useRestClock } from '../components/RestTimer'
import { Btn, Collapse, RollingNumber, Screen, Sheet } from '../components/UI'
import { actions, changeSummary, doneAs, getState, pinKey, plannedWorkout, sessionExercises, useStore, type ExStatus } from '../store'
import { fmtWeight, mmss } from '../lib/format'
import { haptic } from '../lib/haptics'
import { sfx, unlockAudio } from '../lib/sound'
import { useWakeLock } from '../lib/wakeLock'
import { easeOut, moveUI } from '../lib/motion'

/** what's coming after the current exercise */
type NextUp = { ex: Exercise; i: number; skipped: boolean; swapped: boolean; added: boolean }

/** how the card changes: move (forward/back by position), skip (forward, old card drops), swap (replaced in place) */
type Dir = { kind: 'move' | 'skip' | 'swap'; back: boolean }

// The old card slides/fades out; the new one follows a beat later with a short slide (~0.45s in all —
// between "instant" and the old 0.57s, tuned on the phone). Transform strings keep it on the compositor.
const D = 40
const at = (x: number, y = 0, scale = 1) => `translate3d(${x}px, ${y}px, 0) scale(${scale})`
const cardVariants: Variants = {
  initial: ({ kind, back }: Dir) => (kind === 'swap' ? { opacity: 0, transform: at(0, 0, 1.04) } : { opacity: 0, transform: at(back ? -D : D) }),
  animate: { opacity: 1, transform: at(0), transition: { duration: 0.36, ease: easeOut, delay: 0.09 } },
  exit: ({ kind, back }: Dir) =>
    kind === 'skip'
      ? { opacity: 0, transform: at(0, 24), transition: { duration: 0.25, ease: easeOut } }
      : kind === 'swap'
        ? { opacity: 0, transform: at(0, 0, 0.96), transition: { duration: 0.22, ease: easeOut } }
        : { opacity: 0, transform: at(back ? D : -D), transition: { duration: 0.22, ease: easeOut } },
}

export function SessionScreen({
  nav,
  initialSheet = null,
  initialFreshSwaps,
}: {
  nav: Nav
  initialSheet?: 'swap' | 'overview' | null
  /** swaps to treat as just made, as `${index}:${NAME}` — so Storybook can show the "Exercise swapped" prompt */
  initialFreshSwaps?: string[]
}) {
  const live = useStore((s) => s.session)
  // keep rendering the last session while this screen animates out after finishing
  const ses = useLastDefined(live)
  const [dir, setDir] = useState<Dir>({ kind: 'move', back: false })
  const [sheet, setSheet] = useState<null | 'overview' | 'end' | 'confirm' | 'swap' | 'finish'>(initialSheet)
  // "Swapped from …" shows only right after you swap by hand — not for pinned swaps applied at start
  const [freshSwaps, setFreshSwaps] = useState<Set<string>>(() => new Set(initialFreshSwaps))
  const pins = useStore((s) => s.pins ?? {})
  useWakeLock(!!live)
  // rest keeps running across exercises; it clears itself a moment after hitting zero
  const clock = useRestClock(ses?.restEndsAt ?? null, ses?.restTotal ?? 0, () => actions.patchSession({ restEndsAt: null }))
  // the warm-up before the first exercise counts down the same way (ticks, a chime at zero, then "Go!")
  const warm = useRestClock(
    ses?.warmupEndsAt ?? null,
    ses?.warmupTotal ?? 0,
    () => {
      // warm-up over: the first exercise always slides in from the right
      setDir({ kind: 'move', back: false })
      actions.patchSession({ warmupEndsAt: null, warmupPausedLeft: null })
    },
    ses?.warmupPausedLeft ?? null,
  )
  const warmPaused = warm.pausedLeft != null

  if (!ses) return null
  const workout = PROGRAMS[ses.program].weeks[ses.week - 1][ses.day]
  // the session's own list: the workout with your edits, plus whatever was added or reordered today
  const list = sessionExercises(ses)
  const n = list.length
  const idx = ses.current
  // the exercise as actually performed (a swap keeps sets, reps and rest)
  const exAt = (i: number): Exercise => ({ ...list[i], name: doneAs(ses, list[i].name, i) })
  const addedAt = (i: number) => !!ses.added?.[i]
  const planned = list[idx]
  const ex = exAt(idx)
  const skippedIdx = ses.status.map((s, i) => (s === 'skipped' ? i : -1)).filter((i) => i >= 0)
  const othersPending = ses.status.some((s, i) => s !== 'done' && i !== idx)
  // skipped ones you're not currently doing
  const skippedOthers = skippedIdx.filter((i) => i !== idx)

  const findNext = (status: ExStatus[], from: number) => {
    for (let i = from + 1; i < n; i++) if (status[i] === 'pending') return i
    for (let i = 0; i < from; i++) if (status[i] === 'pending') return i
    return -1
  }

  const finish = () => {
    setSheet(null)
    const log = actions.finishSession()
    if (!log) return
    const s = getState()
    const weekDone = (s.completed[log.program]?.[log.week]?.length ?? 0) >= PROGRAMS[log.program].weeks[log.week - 1].length
    nav.replace({ name: 'finish', log, weekDone })
  }

  // anything not done (skipped, or never reached besides the current one) needs a confirm before finishing
  const notStarted = ses.status.filter((st) => st === 'pending').length
  const requestFinish = () => {
    if (skippedIdx.length > 0 || notStarted > 0) {
      haptic('warning')
      setSheet('confirm')
    } else finish()
  }

  const advance = (status: ExStatus[], kind: 'move' | 'skip' = 'move') => {
    const nx = findNext(status, idx)
    if (nx >= 0) {
      // wrapping round to an earlier exercise reads as going back
      setDir({ kind, back: nx < idx })
      actions.patchSession({ current: nx })
      return
    }
    if (status.some((s) => s === 'skipped')) {
      haptic('warning')
      setSheet('end')
    } else setSheet('finish')
  }

  const onNext = () => {
    haptic('select')
    sfx.next()
    actions.completeExercise(idx)
    advance(getState().session!.status)
  }

  const onSkip = () => {
    haptic('warning')
    sfx.skip()
    const status = ses.status.slice()
    status[idx] = 'skipped'
    actions.patchSession({ status })
    advance(status, 'skip')
  }

  const jumpTo = (i: number) => {
    const fromSheet = sheet != null
    setSheet(null)
    if (i === idx) return
    haptic('select')
    sfx.back()
    setDir({ kind: 'move', back: i < idx })
    // a skipped exercise stays skipped until it's actually done (Next) — jumping to it changes nothing else
    // from a sheet: let it start sliding away first so the card's direction is visible
    if (fromSheet) setTimeout(() => actions.patchSession({ current: i }), 160)
    else actions.patchSession({ current: i })
  }

  const onRest = () => {
    unlockAudio()
    haptic('medium')
    sfx.set()
    const setsDone = ses.setsDone.slice()
    if (setsDone[idx] < ex.sets) setsDone[idx] += 1
    const total = ex.rest[0] * 60
    actions.patchSession({ setsDone, restEndsAt: Date.now() + total * 1000, restTotal: total })
  }

  const allSetsDone = ses.setsDone[idx] >= ex.sets
  // what comes after this one: the next unstarted exercise, or — once those run out — the next skipped one
  const nextUp = ((): NextUp | null => {
    const nx = findNext(ses.status, idx)
    const sk = skippedOthers.find((i) => i > idx) ?? skippedOthers[0]
    const i = nx >= 0 ? nx : sk
    if (i == null) return null
    const e = exAt(i)
    const plannedName = list[i].name
    return {
      ex: e,
      i,
      skipped: nx < 0,
      swapped: e.name !== plannedName,
      added: addedAt(i),
    }
  })()

  // added during this session → a picked exercise goes to the end; you can drag it into place
  const addExercise = (name: string) => {
    haptic('success')
    sfx.select()
    actions.addToSession(name)
  }

  // what's different from the program — exactly what the rows show (added in violet, swapped in blue),
  // whether it came from your routine or from today. Exercises you've done stay as done, so they don't count.
  const base = PROGRAMS[ses.program].weeks[ses.week - 1][ses.day].exercises.map((e) => e.name)
  const names = list.map((e) => e.name)
  const open = (i: number) => ses.status[i] !== 'done'
  const today = {
    added: list.filter((e, i) => open(i) && !base.includes(e.name)).length,
    swapped: list.filter((_, i) => open(i) && !!ses.swaps?.[i]).length,
    reordered: names.filter((nm) => base.includes(nm)).join('|') !== base.filter((nm) => names.includes(nm)).join('|'),
  }
  const todaySummary = changeSummary(today, 'new order')
  // does today's workout differ from your routine (its exercises, their order, its swaps)? Only then is there
  // anything for Done to keep "for all workouts" — otherwise it doesn't ask
  // (exercises you've already done are history, not edits: like the summary, they don't count)
  const routineNames = plannedWorkout(ses.program, ses.week, ses.day).exercises.map((e) => e.name)
  const differsFromRoutine =
    names.some((nm, i) => open(i) && !routineNames.includes(nm)) ||
    routineNames.some((nm) => !names.includes(nm)) ||
    names.filter((nm) => routineNames.includes(nm)).join('|') !== routineNames.join('|') ||
    list.some((e, i) => open(i) && (ses.swaps?.[i] ?? null) !== (pins[pinKey(ses.program, ses.day, e.name)] ?? null))

  const overview: WorkoutSource = {
    title: workout.title,
    info: `${ses.status.filter((st) => st === 'done').length} of ${n} done · Week ${ses.week}`,
    rows: list.map((e, i) => ({ key: e.name, ex: e, name: exAt(i).name, added: addedAt(i), swapped: exAt(i).name !== e.name, status: ses.status[i], current: i === idx })),
    summary: todaySummary,
    resetText: `Today’s ${workout.title} goes back to the program${todaySummary ? `: ${todaySummary.replace('new order', 'the order')} undone` : ''}. Exercises you’ve done stay.`,
    resetAll: actions.resetSession,
    reorder: actions.reorderSession,
    remove: (i) => actions.removeFromSession(i),
    canRemove: (i) => ses.status[i] !== 'done',
    swappedTo: (i) => ses.swaps?.[i] ?? null,
    swap: actions.swapExercise,
    add: addExercise,
    pickerSubtitle: `Goes to the end of today’s ${workout.title}. Drag it into place after.`,
    snapshot: () => {
      const st = getState()
      const snap = { session: st.session, routines: st.routines, pins: st.pins }
      return () => actions.restoreSessionEdit(snap)
    },
    saveForGood: differsFromRoutine ? actions.saveSessionToRoutine : undefined,
    onRowTap: jumpTo,
    viewFooter: (
      <Btn className="btn btn-tinted btn-block" onClick={requestFinish}>
        Finish Workout Now
      </Btn>
    ),
  }

  const swapTo = (name: string | null) => {
    haptic('select')
    sfx.select()
    setSheet(null)
    setDir({ kind: 'swap', back: false })
    // show the note for a fresh swap — and for going back to the planned exercise while a swap is pinned
    const pinnedHere = pins[pinKey(ses.program, ses.day, planned.name)]
    if (name || pinnedHere) setFreshSwaps((prev) => new Set(prev).add(`${idx}:${name ?? planned.name}`))
    // let the sheet start closing so the swap is visible
    setTimeout(() => actions.swapExercise(idx, name), 160)
  }

  return (
    <Screen
      modal
      title={`${workout.title} · Week ${ses.week}`}
      scrollKey={idx}
      // keep the weight card snug above the bar; make room only while the skipped chip floats there
      bottomGap={88}
      left={
        <button className="icon-btn" style={{ width: 32, height: 32, marginLeft: 8 }} aria-label="Close workout" onClick={() => { haptic('tap'); sfx.back(); nav.back() }}>
          <IconClose size={16} />
        </button>
      }
      right={
        <button
          className="icon-btn"
          style={{ marginRight: 8, width: 32, height: 32 }}
          onClick={() => {
            haptic('tap')
            sfx.select()
            setSheet('overview')
          }}
          aria-label="Workout overview"
        >
          <IconList size={17} />
        </button>
      }
      bottom={
        warm.visible ? (
        <>
        <RestTrack clock={warm} />
        <div className="toolbar-inner warmup">
          <Btn
            className="btn btn-tinted"
            disabled={warm.finished}
            onClick={() => {
              sfx.select()
              const total = (ses.warmupTotal ?? 0) + 60
              if (warmPaused) actions.patchSession({ warmupPausedLeft: (ses.warmupPausedLeft ?? 0) + 60_000, warmupTotal: total })
              else actions.patchSession({ warmupEndsAt: (ses.warmupEndsAt ?? Date.now()) + 60_000, warmupTotal: total })
            }}
            aria-label="Add a minute to the warm-up"
          >
            +1 min
          </Btn>
          {/* pause holds the clock and the bar where they are; resume carries on from there */}
          <Btn
            className={`btn ${warmPaused ? 'btn-primary' : 'btn-secondary'}`}
            disabled={warm.finished}
            onClick={() => {
              sfx.select()
              if (warmPaused) actions.patchSession({ warmupEndsAt: Date.now() + (ses.warmupPausedLeft ?? 0), warmupPausedLeft: null })
              else actions.patchSession({ warmupPausedLeft: Math.max(0, (ses.warmupEndsAt ?? Date.now()) - Date.now()) })
            }}
            aria-label={warmPaused ? 'Resume the warm-up' : 'Pause the warm-up'}
          >
            {warmPaused ? (
              <>
                <IconPlay size={16} /> Resume
              </>
            ) : (
              <>
                <IconPause size={16} /> Pause
              </>
            )}
          </Btn>
          <Btn
            className="btn btn-secondary"
            onClick={() => {
              sfx.next()
              warm.stop()
            }}
            aria-label="Skip the warm-up"
          >
            Skip <IconNext size={19} />
          </Btn>
        </div>
        </>
        ) : (
        <>
        <RestTrack clock={clock} />
        <div className="toolbar-inner">
          <Btn className="btn btn-secondary" onClick={() => setSheet('swap')} aria-label="Swap or skip this exercise">
            <IconSwap size={18} /> Swap
          </Btn>
          <RestButton clock={clock} onStart={onRest} seconds={ex.rest[0] * 60} primary={!allSetsDone} />
          <Btn
            className={`btn ${allSetsDone ? 'btn-primary' : 'btn-secondary'}`}
            hapticKind={null}
            onClick={onNext}
            style={{ position: 'relative', overflow: 'visible' }}
          >
            {allSetsDone && (
              <motion.span
                aria-hidden
                // one ring that grows and fades — transform + opacity only, so it runs on the compositor
                style={{ position: 'absolute', inset: 0, borderRadius: 14, boxShadow: '0 0 0 2px rgba(212,255,58,.55)', pointerEvents: 'none' }}
                initial={{ transform: 'scale(1)', opacity: 1 }}
                animate={{ transform: 'scale(1.12)', opacity: 0 }}
                transition={{ duration: 0.6, ease: easeOut }}
              />
            )}
            {othersPending ? 'Next' : 'Finish'} <IconNext size={19} />
          </Btn>
        </div>
        </>
        )
      }
    >
      {/* the per-exercise progress only shows once the warm-up is over. It keeps its space while hidden, so
          the warm-up → first exercise slide stays purely sideways (growing it in pushed the page down too) */}
      <motion.div
        initial={false}
        animate={{ opacity: warm.visible ? 0 : 1 }}
        transition={{ duration: 0.3, ease: easeOut, delay: warm.visible ? 0 : 0.12 }}
        style={{ pointerEvents: warm.visible ? 'none' : undefined }}
        aria-hidden={warm.visible || undefined}
      >
        <Segments status={ses.status} current={idx} onJump={jumpTo} />
      </motion.div>
      <div style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column' }}>
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          {warm.visible ? (
          <motion.div
            key="warmup"
            custom={dir}
            variants={cardVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
          >
            <WarmUp sec={warm.sec} finished={warm.finished} paused={warmPaused} first={ex} firstAdded={addedAt(idx)} firstSwapped={ex.name !== planned.name} />
          </motion.div>
          ) : (
          <motion.div
            key={`${idx}-${ex.name}`}
            custom={dir}
            variants={cardVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
          >
            <ExerciseCard
              ex={ex}
              wasSkipped={ses.status[idx] === 'skipped'}
              sessionStart={ses.startedAt}
              nextUp={nextUp}
              skippedOthers={
                skippedOthers.length > 0 && !nextUp?.skipped
                  ? {
                      names: skippedOthers.map((i) => prettyName(exAt(i).name)),
                      onPress: () => {
                        haptic('tap')
                        if (skippedOthers.length === 1) jumpTo(skippedOthers[0])
                        else setSheet('overview')
                      },
                    }
                  : undefined
              }
              onJump={jumpTo}
              swappedFrom={ex.name !== planned.name ? planned.name : undefined}
              added={addedAt(idx)}
              pinned={pins[pinKey(ses.program, ses.day, planned.name)] === ex.name}
              pinnedAlt={ex.name === planned.name ? pins[pinKey(ses.program, ses.day, planned.name)] : undefined}
              onPin={(on) => {
                haptic(on ? 'success' : 'select')
                sfx.select()
                actions.setPin(ses.program, ses.day, planned.name, on ? ex.name : null)
              }}
              showNote={freshSwaps.has(`${idx}:${ex.name}`)}
              onCloseNote={() =>
                setFreshSwaps((prev) => {
                  const next = new Set(prev)
                  next.delete(`${idx}:${ex.name}`)
                  return next
                })
              }
            />
          </motion.div>
          )}
        </AnimatePresence>
      </div>


      {/* the overview: the same drawer as Home's, with today's progress on the rows and Finish instead of Start */}
      <WorkoutSheet open={sheet === 'overview'} onClose={() => setSheet(null)} source={overview} />

      {/* everything done or skipped */}
      <Sheet open={sheet === 'end'} onClose={() => setSheet(null)}>
        <div className="stack gap-16" style={{ alignItems: 'center', textAlign: 'center', padding: '8px 4px 0' }}>
          <motion.div
            initial={{ transform: 'scale(0.9)', opacity: 0 }}
            animate={{ transform: 'scale(1)', opacity: 1 }}
            transition={{ ...moveUI, delay: 0.15 }}
            style={{ width: 64, height: 64, borderRadius: 99, background: 'var(--skip-soft)', color: 'var(--skip)', display: 'grid', placeItems: 'center' }}
          >
            <IconRewind size={30} />
          </motion.div>
          <div>
            <div className="display h2">Done for today?</div>
            <p className="muted" style={{ margin: '6px 0 0', fontSize: 15 }}>
              You’ve been through everything, but skipped {skippedIdx.length} exercise{skippedIdx.length === 1 ? '' : 's'}.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
            {skippedIdx.map((i) => (
              <span key={i} className="chip chip-skip">
                {prettyName(exAt(i).name)}
              </span>
            ))}
          </div>
          <div className="stack gap-8" style={{ width: '100%' }}>
            <Btn
              className="btn btn-primary btn-block"
              onClick={() => {
                if (skippedIdx.length === 1) jumpTo(skippedIdx[0])
                else setSheet('overview')
              }}
            >
              <IconRewind size={18} /> Go to Skipped
            </Btn>
            <Btn className="btn btn-secondary btn-block" onClick={requestFinish}>
              Finish Workout
            </Btn>
          </div>
        </div>
      </Sheet>

      {/* machine taken? swap for one of the book's alternatives, or skip */}
      <SwapSheet
        planned={sheet === 'swap' ? planned.name : null}
        selected={ex.name !== planned.name ? ex.name : null}
        onClose={() => setSheet(null)}
        onPick={(alt) => ((alt ?? planned.name) === ex.name ? setSheet(null) : swapTo(alt))}
        subtitle="Machine taken? Alternatives keep the same sets, reps and rest."
        noteFor={(c) =>
          c.planned
            ? ex.name === planned.name
              ? 'Doing this now'
              : 'Tap to switch back'
            : [
                c.name === ex.name ? 'Doing this now' : '',
                pins[pinKey(ses.program, ses.day, planned.name)] === c.name ? 'Always swapped here' : '',
                c.backExt ? `then add ${planned.sets} × 15 back extensions` : '',
              ]
                .filter(Boolean)
                .join(' · ') || undefined
        }
        footer={
          <Btn
            className="btn btn-skip btn-block"
            style={{ marginTop: 20 }}
            hapticKind={null}
            onClick={() => {
              setSheet(null)
              onSkip()
            }}
          >
            <IconSkip size={18} /> Skip for Now
          </Btn>
        }
      />

      {/* everything done — one last check before wrapping up */}
      <ConfirmSheet
        open={sheet === 'finish'}
        onClose={() => setSheet(null)}
        title="Finish workout?"
        message={`All ${n} exercises done. You can’t add to this workout after finishing.`}
        tone="primary"
        confirmHaptic="success"
        confirmLabel="Finish Workout"
        onConfirm={finish}
        cancelLabel="Not Yet"
      />

      {/* finishing with exercises left over */}
      <ConfirmSheet
        open={sheet === 'confirm'}
        onClose={() => setSheet(null)}
        title="Are you sure?"
        message={`${skippedIdx.length > 0 ? `You still have ${skippedIdx.length} skipped exercise${skippedIdx.length === 1 ? '' : 's'}` : 'You still have exercises left'}${notStarted > 0 && skippedIdx.length > 0 ? ` and ${notStarted} not started` : ''}. They won’t count for this workout.`}
        confirmLabel="Finish Anyway"
        onConfirm={() => {
          setSheet(null)
          finish()
        }}
        onCancel={() => setSheet(skippedIdx.length ? 'end' : null)}
      />
    </Screen>
  )
}

function Segments({ status, current, onJump }: { status: ExStatus[]; current: number; onJump: (i: number) => void }) {
  // forward fills left→right; going back (against the bar's direction) just cross-fades
  const [move, setMove] = useState({ current, back: false })
  if (move.current !== current) setMove({ current, back: current < move.current })
  const fade = { duration: 0.22, ease: easeOut }
  const grow = { duration: 0.3, ease: easeOut }
  return (
    <div className="segments" role="list" aria-label="Workout progress">
      {status.map((s, i) => {
        const on = s !== 'pending' || i === current
        const color = i === current ? 'var(--text)' : s === 'done' ? 'var(--accent)' : s === 'skipped' ? 'var(--skip)' : 'transparent'
        return (
          <button key={i} className="segment" role="listitem" aria-label={`Exercise ${i + 1}: ${s}`} onClick={() => onJump(i)} style={{ padding: 0 }}>
            <motion.span
              // colour changes via CSS; the fill itself is a transform string so it runs on the compositor
              style={{ position: 'absolute', inset: 0, borderRadius: 99, transformOrigin: 'left center', background: color, transition: 'background-color 0.25s cubic-bezier(0.23, 1, 0.32, 1)' }}
              initial={false}
              animate={{ transform: on ? 'scaleX(1)' : 'scaleX(0)', opacity: on ? 1 : 0 }}
              transition={
                move.back
                  ? { default: fade, transform: on ? { duration: 0 } : { duration: 0, delay: fade.duration } }
                  : { default: grow, opacity: on ? { duration: 0 } : { duration: 0, delay: grow.duration } }
              }
            />
          </button>
        )
      })}
    </div>
  )
}

/**
 * A quieter preview of what's coming, so you can set up the next station while resting. When it points at a
 * skipped exercise the whole card is the "do it now" action. `compact`: it shares its row with the skipped
 * tile, so the video button shrinks into the corner and a long name may take two lines instead of being cut.
 */
function NextUpCard({
  ex,
  skipped,
  swapped,
  added = false,
  compact = false,
  onDoNow,
}: {
  ex: Exercise
  skipped: boolean
  swapped: boolean
  added?: boolean
  compact?: boolean
  onDoNow?: () => void
}) {
  const meta = metaFor(ex.name)
  const amount = ex.unit === 'sec' ? `${ex.reps}s hold` : `${ex.reps} reps${meta.perSide ? ' / side' : ''}`
  // full width: a round button at the end of the row. Compact: a small one in the top-right corner, on the
  // "Next up" line, where it costs the name no room.
  const video = <VideoButton name={ex.name} iconSize={compact ? 16 : 20} className={compact ? 'next-up-yt' : ''} style={compact ? undefined : { width: 40, height: 40 }} />
  const body = (
    <>
      <div className="footnote next-up-label" style={{ textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
        {skipped && <IconRewind size={13} />}
        {skipped ? 'Skipped earlier · do it now' : 'Next up'}
      </div>
      {compact && video}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <ExIcon equip={meta.equip} variant="next" swapped={swapped} added={added} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className={`next-up-name ${compact ? 'two-lines' : ''} ${swapped ? 'swap-name' : added ? 'added-name' : ''}`}>{prettyName(ex.name)}</div>
          <div className="footnote rounded" style={{ marginTop: 2 }}>
            {ex.sets} × {amount}
          </div>
        </div>
        {!compact && video}
      </div>
    </>
  )
  // a skipped one is the "do it now" button (a div: it holds the video link, which a button can't)
  return onDoNow ? (
    <Btn as="div" className={`next-up ${skipped ? 'is-skipped' : ''}`} press={0.98} aria-label={`Do ${prettyName(ex.name)} now`} style={{ cursor: 'pointer' }} onClick={onDoNow}>
      {body}
    </Btn>
  ) : (
    <div className={`next-up ${skipped ? 'is-skipped' : ''}`}>{body}</div>
  )
}

/**
 * Before the first exercise: a warm-up countdown (5 min by default; the bar along the bottom drains with it),
 * what to do, and what's first. At zero it says "Go!" and the first exercise comes in.
 */
function WarmUp({ sec, finished, paused, first, firstAdded, firstSwapped }: { sec: number; finished: boolean; paused: boolean; first: Exercise; firstAdded: boolean; firstSwapped: boolean }) {
  return (
    <div className="stack gap-12" style={{ flex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div className="ex-icon" style={{ color: 'var(--skip)' }}>
          <IconFire size={30} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="display" style={{ fontSize: 24, lineHeight: 1.15 }}>
            Warm up
          </h1>
          <div className="footnote" style={{ marginTop: 3 }}>
            Before the first exercise
          </div>
        </div>
      </div>

      <div
        className={`warmup-clock ${paused ? 'paused' : ''}`}
        role="timer"
        aria-live="off"
        aria-label={finished ? 'Warm-up done' : `${mmss(sec)} of warm-up left${paused ? ', paused' : ''}`}
      >
        <span className="warmup-time">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={finished ? 'go' : 'time'}
            initial={{ opacity: 0, transform: 'translate3d(0px, 10px, 0) scale(0.96)' }}
            animate={{ opacity: 1, transform: 'translate3d(0px, 0px, 0) scale(1)' }}
            exit={{ opacity: 0, transform: 'translate3d(0px, -10px, 0) scale(0.96)', transition: { duration: 0.15, ease: easeOut } }}
            transition={{ duration: 0.3, ease: easeOut }}
            style={{ display: 'block', color: finished ? 'var(--accent)' : undefined }}
          >
            {finished ? 'Go!' : mmss(sec)}
          </motion.span>
        </AnimatePresence>
        </span>
      </div>

      <div className="cue">
        <span style={{ flex: 'none', color: 'var(--muted)', display: 'grid' }}>
          <IconInfo size={18} />
        </span>
        <span>A few minutes of easy cardio to get warm, then a couple of light sets of {prettyName(first.name)}.</span>
      </div>

      <div style={{ flex: 1, minHeight: 4 }} />
      <NextUpCard ex={first} skipped={false} swapped={firstSwapped} added={firstAdded} />
    </div>
  )
}



function ExerciseCard({
  ex,
  wasSkipped,
  sessionStart,
  nextUp,
  skippedOthers,
  onJump,
  swappedFrom,
  pinned,
  onPin,
  showNote,
  onCloseNote,
  pinnedAlt,
  added = false,
}: {
  skippedOthers?: { names: string[]; onPress: () => void }
  /** added on top of the program (violet) */
  added?: boolean

  ex: Exercise
  wasSkipped: boolean
  sessionStart: number
  nextUp: NextUp | null
  onJump: (i: number) => void
  /** planned exercise when a substitute is being done */
  swappedFrom?: string
  /** this substitute is set to always replace the planned exercise in this workout */
  pinned: boolean
  onPin: (on: boolean) => void
  showNote: boolean
  onCloseNote: () => void
  /** doing the planned exercise although a swap is pinned for it here */
  pinnedAlt?: string
}) {
  const backExt = !!swappedFrom && !!SUBS[swappedFrom]?.find((a) => a.name === ex.name)?.backExt
  const meta = metaFor(ex.name)
  const history = useStore((s) => s.history)
  const unit = useStore((s) => s.unit)
  const past = useMemo(() => history.filter((h) => h.ex === ex.name && h.t < sessionStart && h.weight), [history, ex.name, sessionStart])
  const last = past[past.length - 1]?.weight
  const best = past.length ? Math.max(...past.map((p) => p.weight as number)) : null
  const showBest = best != null && meta.weightLabel === undefined && best !== last
  // "Last" only says something when today's weight differs from it
  const current = useStore((s) => s.weights[ex.name])
  const showLast = last != null && (current == null || Math.abs(current - last) > 0.001)
  const hint = [showLast ? `Last ${fmtWeight(last)}` : '', showBest ? `Best ${fmtWeight(best)}` : ''].filter(Boolean).join(' · ')
  const [altUnit, setAltUnit] = useState(false)

  return (
    // read-once info at the top, the things you touch every set at the bottom (thumb zone)
    <div className="stack gap-12" style={{ flex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <ExIcon equip={meta.equip} variant="hero" swapped={!!swappedFrom} added={added} draw />
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* a swapped exercise reads green; the "Swapped from…" card says what it replaced */}
          <h1 className="display" style={{ fontSize: 24, lineHeight: 1.15, color: swappedFrom ? 'var(--swap)' : added ? 'var(--added)' : undefined }}>
            {prettyName(ex.name)}
          </h1>
          <div className="footnote" style={{ marginTop: 3 }}>
            {meta.muscles.join(' · ')}
            {wasSkipped && <span style={{ color: 'var(--skip)' }}> · skipped earlier</span>}
          </div>
        </div>
        <VideoButton name={ex.name} iconSize={24} />
      </div>

      <div className="stats-row">
        <div className="stats-cell">
          <div className="stats-value">{ex.sets}</div>
          <div className="stat-label">Sets</div>
        </div>
        <div className="stats-cell">
          <div className="stats-value">
            {ex.reps}
            {ex.unit === 'sec' && <span className="stat-unit">s</span>}
          </div>
          <div className="stat-label">{ex.unit === 'sec' ? 'Hold' : meta.perSide ? 'Reps / side' : 'Reps'}</div>
        </div>
        <div className="stats-cell">
          <div className="stats-value">
            {ex.rest[0]}–{ex.rest[1]}
            <span className="stat-unit">min</span>
          </div>
          <div className="stat-label">Rest</div>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {showNote && (swappedFrom || pinnedAlt) && (
          <Collapse key="swap-note" gap={12}>
          <motion.div
            className="swap-note"
            // text wraps instead of truncating; height changes (pin/unpin) animate
            layout
            transition={{ layout: { duration: 0.25, ease: easeOut } }}
            initial={{ opacity: 0, transform: 'translate3d(0, -6px, 0)' }}
            animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)', transition: { duration: 0.25, ease: easeOut } }}
          >
            {/* one wording for every case: the question is always about the exercise on screen */}
            <span className="swap-note-icon">
              <IconSwap size={16} />
            </span>
            <motion.div layout="position" style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 15 }}>Exercise swapped</div>
              <div className="footnote" style={{ marginTop: 2 }}>
                {pinned ? 'Always used in this workout' : 'Use it every time?'}
              </div>
            </motion.div>
            <Btn
              className={`btn ${pinned ? 'btn-secondary' : 'btn-swap'}`}
              style={{ minHeight: 34, width: 88, padding: 0, fontSize: 14, borderRadius: 10, flex: 'none' }}
              hapticKind={null}
              // swapped: pin / unpin this substitute. Back on the planned one: "always" = drop the pinned substitute
              onClick={() => (swappedFrom ? onPin(!pinned) : onPin(false))}
            >
              {pinned ? 'Unpin' : 'Always'}
            </Btn>
            <button className="icon-btn" style={{ width: 28, height: 28 }} aria-label="Close" onClick={onCloseNote}>
              <IconClose size={13} />
            </button>
          </motion.div>
          </Collapse>
        )}
      </AnimatePresence>

      {backExt && (
        <div className="chip" style={{ alignSelf: 'flex-start', background: 'var(--accent-soft)', color: 'var(--accent)' }}>
          Then add {ex.sets} × 15 back extensions
        </div>
      )}

      {meta.cue && (
        <div className="cue">
          <span style={{ flex: 'none', color: 'var(--muted)', display: 'grid' }}>
            <IconInfo size={18} />
          </span>
          <span>{meta.cue}</span>
        </div>
      )}

      <div style={{ flex: 1, minHeight: 4 }} />

      {/* what's coming: Next up — and, once you've skipped something, a compact "revisit" tile to its left
          (about a third of the row) instead of a card of its own */}
      {(nextUp || skippedOthers) && (
        <div className="queue-row">
          <AnimatePresence initial={false}>
            {skippedOthers && (
              <Btn
                key="skipped"
                className="skipped-tile"
                hapticKind={null}
                initial={{ opacity: 0, transform: 'scale(0.92)' }}
                animate={{ opacity: 1, transform: 'scale(1)', transition: { duration: 0.25, ease: easeOut } }}
                exit={{ opacity: 0, transform: 'scale(0.92)', transition: { duration: 0.15, ease: easeOut } }}
                onClick={skippedOthers.onPress}
                aria-label={`${skippedOthers.names.length} skipped: ${skippedOthers.names.join(', ')}. Revisit`}
              >
                <span className="skipped-tile-label">
                  <RollingNumber value={skippedOthers.names.length} /> skipped
                </span>
                <span className="skipped-tile-action">
                  <span className="skipped-tile-icon">
                    <IconRewind size={24} />
                  </span>
                  Revisit
                </span>
              </Btn>
            )}
          </AnimatePresence>
          {nextUp && (
            <NextUpCard
              ex={nextUp.ex}
              skipped={nextUp.skipped}
              swapped={nextUp.swapped}
              added={nextUp.added}
              compact={!!skippedOthers}
              onDoNow={nextUp.skipped ? () => onJump(nextUp.i) : undefined}
            />
          )}
        </div>
      )}

      {meta.weightLabel !== null && (
        <div className="card stack gap-12" style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{meta.weightLabel ?? 'Weight'}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <AnimatePresence mode="popLayout" initial={false}>
                {hint && (
                  <motion.span
                    key={hint}
                    className="footnote"
                    style={{ whiteSpace: 'nowrap' }}
                    initial={{ opacity: 0, transform: 'translate3d(6px, 0px, 0)' }}
                    animate={{ opacity: 1, transform: 'translate3d(0px, 0px, 0)' }}
                    exit={{ opacity: 0, transform: 'translate3d(6px, 0px, 0)', transition: { duration: 0.15, ease: easeOut } }}
                    transition={{ duration: 0.25, ease: easeOut }}
                  >
                    {hint} {unit}
                  </motion.span>
                )}
              </AnimatePresence>
              {/* this machine labelled in the other unit? view/edit there; saved in your base unit */}
              <button
                className={`unit-toggle ${altUnit ? 'on' : ''}`}
                onClick={() => {
                  haptic('select')
                  sfx.select()
                  setAltUnit((v) => !v)
                }}
                aria-pressed={altUnit}
                aria-label="Show this weight in the other unit"
              >
                {unit}
                <IconConvert size={13} />
                {unit === 'kg' ? 'lb' : 'kg'}
              </button>
            </span>
          </div>
          <WeightStepper name={ex.name} alt={altUnit} />
        </div>
      )}
    </div>
  )
}

/**
 * Weight is always stored in your base unit (Settings). `alt` shows/edits it in the other unit
 * for a machine labelled differently — converted on the fly, never saved as a preference.
 */
type FigKind = 'roll' | 'unit'
const FIG_REST = 'translate3d(0, 0px, 0) scale(1)'
const FIG_ABOVE = 'translate3d(0, -40px, 0) scale(1)' // ≈ the stepper roll's travel (1.1em of the 36px digits)
const FIG_SMALL = 'translate3d(0, 0px, 0) scale(0.94)'
/** the weight (number + unit) */
const figureVariants: Variants = {
  enter: (kind: FigKind) => ({ opacity: 0, transform: kind === 'roll' ? FIG_ABOVE : FIG_SMALL }),
  center: (kind: FigKind) => ({ opacity: 1, transform: FIG_REST, transition: { duration: kind === 'roll' ? 0.32 : 0.25, ease: easeOut } }),
  exit: (kind: FigKind) => ({ opacity: 0, transform: kind === 'roll' ? FIG_ABOVE : FIG_SMALL, transition: { duration: kind === 'roll' ? 0.24 : 0.15, ease: easeOut } }),
}
/** "Tap to set": never moves, only fades — a beat late when the number is rolling away */
const placeholderVariants: Variants = {
  enter: { opacity: 0, transform: FIG_REST },
  center: (kind: FigKind) => ({ opacity: 1, transform: FIG_REST, transition: { duration: 0.22, ease: easeOut, delay: kind === 'roll' ? 0.08 : 0 } }),
  exit: { opacity: 0, transform: FIG_REST, transition: { duration: 0.15, ease: easeOut } },
}

/** kg ⇄ lb letters: each old letter shrinks, blurs and fades while the new one grows in over it, one after the other */
const unitLetter: Variants = {
  from: { opacity: 0, transform: 'scale(0.5)', filter: 'blur(3px)' },
  to: (i: number) => ({ opacity: 1, transform: 'scale(1)', filter: 'blur(0px)', transition: { duration: 0.3, ease: easeOut, delay: 0.05 + i * 0.04 } }),
  gone: (i: number) => ({ opacity: 0, transform: 'scale(0.5)', filter: 'blur(3px)', transition: { duration: 0.2, ease: easeOut, delay: i * 0.04 } }),
}

/**
 * The unit label. Switching units morphs it in place, letter by letter. (Blur is fine here: WebKit runs a
 * cubic-bezier `filter` animation on the compositor — dev-tools/accel-test.html rows 15–16 — and these are two
 * small letters.) Both units share one grid cell with a hidden "kg" sizer, so the label's width never changes
 * and the number next to it never shifts.
 */
function UnitMorph({ unit, color }: { unit: string; color: string }) {
  return (
    <span className="stepper-unit" style={{ display: 'inline-grid' }}>
      <span aria-hidden style={{ gridArea: '1 / 1', visibility: 'hidden' }}>
        kg
      </span>
      <AnimatePresence initial={false}>
        <motion.span key={unit} initial="from" animate="to" exit="gone" style={{ gridArea: '1 / 1', display: 'flex', color }}>
          {[...unit].map((ch, i) => (
            <motion.span key={i} custom={i} variants={unitLetter} style={{ display: 'inline-block' }}>
              {ch}
            </motion.span>
          ))}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/** how the unit and the ≈ follow the number's edges when it gets wider or narrower — in step with its roll */
const FOLLOW = { duration: 320, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' } as const
/** start `el` `from` px away from where layout just put it (plus wherever it was mid-glide) and let it settle */
function glide(el: HTMLElement | null | undefined, from: number) {
  if (!el) return
  const at = new DOMMatrixReadOnly(getComputedStyle(el).transform).m41
  el.getAnimations().forEach((a) => a.cancel())
  el.animate([{ transform: `translate3d(${at + from}px, 0, 0)` }, { transform: 'translate3d(0px, 0, 0)' }], FOLLOW)
}

/**
 * ≈ number unit, on one baseline, centred in the field.
 * Nothing jumps sideways when the number changes width (97.5 → 100, or 47.5 kg → 104.5 lb): the leaving number
 * takes no room and stays centred, so the row is the new width at once and the number's centre never moves;
 * the unit and the ≈, which that width change just displaced by half the difference, glide there instead.
 */
function WeightFigure({ text, unit, alt }: { text: string; unit: string; alt: boolean }) {
  const row = useRef<HTMLSpanElement>(null)
  const lastWidth = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = row.current
    const num = el?.querySelector<HTMLElement>('.stepper-number')
    if (!el || !num) return
    const w = num.offsetWidth
    const dw = lastWidth.current == null ? 0 : w - lastWidth.current
    lastWidth.current = w
    if (!dw) return
    glide(el.querySelector<HTMLElement>('.stepper-unit'), -dw / 2)
    glide(el.querySelector<HTMLElement>('.stepper-approx'), dw / 2)
  }, [text])
  return (
    <span ref={row} className="stepper-row">
      {/* ≈ hangs to the left of the number (zero width in the row): it arrives a beat after the number starts
          rolling (it qualifies it) and leaves first */}
      <AnimatePresence initial={false}>
        {alt && (
          <span key="approx" className="stepper-approx">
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
      <RollingNumber value={text} className="stepper-number" clip={false} travel={110} duration={0.32} centerExit />
      <UnitMorph unit={unit} color={alt ? 'var(--swap)' : 'var(--muted)'} />
    </span>
  )
}

function WeightStepper({ name, alt }: { name: string; alt: boolean }) {
  const weight = useStore((s) => s.weights[name])
  const base = useStore((s) => s.unit)
  const shown = alt ? (base === 'kg' ? 'lb' : 'kg') : base
  const f = !alt ? 1 : base === 'kg' ? 2.20462 : 1 / 2.20462
  const toShown = (w: number) => (alt ? Math.round(w * f * 2) / 2 : w)
  // +/- always move in your base unit's step; the other unit is only an estimate on screen
  const step = base === 'kg' ? 2.5 : 5
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const value = weight ? toShown(weight) : undefined
  // Always one decimal ("10.0", "12.5") wherever halves occur — kg, and the estimate in the other unit — so
  // stepping by 2.5 keeps the same number of digits and the unit next to it stays put (it only moves when the
  // number crosses 10 or 100). Whole pounds stay whole.
  const figureText = value == null ? '' : shown === 'lb' && !alt && Number.isInteger(value) ? String(value) : value.toFixed(1)
  // did this render add/remove the weight (→ roll) or only change how it's shown (→ cross-fade)?
  const hadValue = useRef(!!value)
  const figKind: FigKind = hadValue.current !== !!value ? 'roll' : 'unit'
  useEffect(() => {
    hadValue.current = !!value
  })

  const bump = (d: number) => {
    haptic('rigid')
    sfx.tap()
    actions.setWeight(name, Math.max(0, (weight ?? 0) + d))
  }
  const commit = () => {
    const v = parseFloat(draft.replace(',', '.'))
    if (!Number.isNaN(v)) actions.setWeight(name, v / f)
    setEditing(false)
  }

  return (
    <div className="stepper">
      <Btn className="stepper-btn" press={0.95} hapticKind={null} onClick={() => bump(-step)} aria-label={`Decrease by ${step} ${base}`}>
        <svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M5 12h14" />
        </svg>
      </Btn>
      {/* the number stays mounted under the field while typing, so a typed weight still rolls from the old one */}
      <div style={{ position: 'relative', minWidth: 0 }}>
        <button
          className="stepper-value"
          onClick={() => {
            haptic('tap')
            setDraft(value != null ? String(value) : '')
            setEditing(true)
          }}
          aria-label={value ? `Weight ${value} ${shown}, tap to type` : 'Tap to type a weight'}
        >
          {/* +/- rolls the number. Getting a first weight (or dropping back to none) rolls the whole figure in
              from / out to the top like one more step of that roll, while the placeholder just fades.
              Switching kg ⇄ lb is the same roll for the number, the unit morphs, and the ≈ comes or goes —
              the figure itself stays mounted and nothing shifts sideways. */}
          <span className="stepper-figure-slot">
            <AnimatePresence initial={false} custom={figKind}>
              <motion.span
                key={value ? 'figure' : `empty-${shown}`}
                className="stepper-figure"
                custom={figKind}
                variants={value ? figureVariants : placeholderVariants}
                initial="enter"
                animate="center"
                exit="exit"
              >
                {value ? (
                  <WeightFigure text={figureText} unit={shown} alt={alt} />
                ) : (
                  <span style={{ fontFamily: 'var(--font)', fontSize: 16, fontWeight: 500, color: 'var(--muted)' }}>Tap to set ({shown})</span>
                )}
              </motion.span>
            </AnimatePresence>
          </span>
          <span className="stepper-edit" aria-hidden>
            <IconPencil size={14} />
          </span>
        </button>
        <AnimatePresence>
        {editing && (
          // the typing field fades in over the number instead of popping
          <motion.input
            key="weight-input"
            className="stepper-input"
            style={{ position: 'absolute', inset: 0 }}
            initial={{ opacity: 0, transform: 'scale(0.98)' }}
            animate={{ opacity: 1, transform: 'scale(1)' }}
            exit={{ opacity: 0, transform: 'scale(0.98)', transition: { duration: 0.12, ease: easeOut } }}
            transition={{ duration: 0.18, ease: easeOut }}
            autoFocus
            inputMode="decimal"
            enterKeyHint="done"
            placeholder={shown}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            aria-label={`Weight in ${shown}`}
          />
        )}
        </AnimatePresence>
      </div>
      <Btn className="stepper-btn plus" press={0.95} hapticKind={null} onClick={() => bump(step)} aria-label={`Increase by ${step}`}>
        <svg width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M5 12h14M12 5v14" />
        </svg>
      </Btn>
    </div>
  )
}
