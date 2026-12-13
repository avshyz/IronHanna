import { AnimatePresence, motion, type Variants } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import type { Nav } from '../App'
import { metaFor, prettyName, setsReps, type Exercise } from '../data'
import { SUBS } from '../data/subs'
import { IconCheck, IconClose, IconFire, IconInfo, IconList, IconNext, IconPause, IconPlay, IconRewind, IconSkip, IconSwap } from '../components/Icons'
import { WorkoutSheet, type WorkoutSource } from '../components/WorkoutSheet'
import { ExerciseWheels } from '../components/ExerciseWheels'
import { ConfirmSheet } from '../components/ConfirmSheet'
import { ExIcon, VideoButton } from '../components/ExerciseBits'
import { HoldButton } from '../components/HoldButton'
import { SwapSheet } from '../components/SwapSheet'
import { useLastDefined } from '../lib/useLastDefined'
import { RestButton, RestTrack, useRestClock } from '../components/RestTimer'
import { AppSheet } from '../components/SilkSheet'
import { Btn, Collapse, MorphLabel, RollingNumber, Screen } from '../components/UI'
import { actions, changeSummary, doneAs, getState, isAdjusted, isNaturalOrder, pinKey, plannedWorkout, programWorkout, sessionExercises, tweaked, useCustomEdited, useStore, weekComplete, type ExStatus, type TweakField } from '../store'
import { mmss } from '../lib/format'
import { debug } from '../lib/debug'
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
  const tweaks = useStore((s) => s.tweaks)
  // opt-in (Settings): iOS stops the app when the phone locks, and then the rest timer can't beep
  const keepAwake = useStore((s) => !!s.keepAwake)
  useWakeLock(!!live && keepAwake)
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
  // A workout you built has no program behind it: a swap you keep ("Always") isn't pinned over the planned
  // exercise, it becomes the exercise (see the store's `keepOwnSwap`). The card goes on showing it as the swap it
  // was, saying so, until its note has closed — `kept`: where, and what it replaced.
  const [kept, setKept] = useState<{ idx: number; from: string } | null>(null)
  // (and whether the overview's edit has changed its sets, reps or rest since they were last kept)
  const ownEdited = useCustomEdited(ses?.program === 'custom' ? ses.day : null)

  if (!ses) return null
  const own = ses.program === 'custom'
  const workout = programWorkout(ses)
  // the session's own list: the workout with your edits, plus whatever was added or reordered today
  const list = sessionExercises(ses)
  const n = list.length
  const idx = ses.current
  // the exercise as actually performed (a swap keeps sets, reps and rest), with the sets and reps you've set for it
  // in this workout
  const exAt = (i: number): Exercise => {
    const name = doneAs(ses, list[i].name, i)
    return tweaked({ tweaks }, { ...list[i], name }, pinKey(ses.program, ses.day, name))
  }
  const addedAt = (i: number) => !!ses.added?.[i]
  const planned = list[idx]
  // the substitute always done instead of this one in this workout (a pinned swap), if any
  const pinnedHere = pins[pinKey(ses.program, ses.day, planned.name)]
  const ex = exAt(idx)
  // (moved on to another exercise: the swap kept on the last one is simply its exercise by now)
  if (kept && kept.idx !== idx) setKept(null)
  const keptHere = kept?.idx === idx ? kept : null
  // the planned exercise this one is done instead of, if any
  const swappedFrom = ex.name !== planned.name ? planned.name : keptHere?.from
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
    // (a week of your path: another routine's week, or one done with no path, doesn't move anything on)
    nav.replace({ name: 'finish', log, weekDone: log.program === getState().program && weekComplete(getState(), log.program, log.week) })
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

  // a set done: count it and start the rest (quietly when a hold's timer did it: it has chimed already)
  const onRest = (quiet = false) => {
    if (!quiet) {
      unlockAudio()
      haptic('medium')
      sfx.set()
    }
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

  // what's different from the program — exactly what the rows show (added in violet, swapped in blue),
  // whether it came from your routine or from today. An addition you've done stays (it's in your history), so it
  // doesn't count; a swap counts even on a done exercise — Reset puts the program's exercise back there too.
  const base = workout.exercises.map((e) => e.name)
  const names = list.map((e) => e.name)
  const open = (i: number) => ses.status[i] !== 'done'
  const today = {
    added: list.filter((e, i) => open(i) && !base.includes(e.name)).length,
    swapped: list.filter((_, i) => !!ses.swaps?.[i]).length,
    // the natural order is the program's, then the additions: anything else is a new order (what saving stores)
    reordered: !isNaturalOrder(names, base),
    // sets, reps or rest that aren't the program's, on the rows that show them (kept for this workout; Reset puts
    // the program's back too). In a workout you built they're simply its own: nothing to count
    adjusted: own ? 0 : list.filter((e, i) => isAdjusted({ ex: exAt(i), plan: e })).length,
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
    info: `${ses.status.filter((st) => st === 'done').length} of ${n} done${ses.program === 'custom' ? '' : ` · Week ${ses.week}`}`,
    rows: list.map((e, i) => ({ ex: { ...exAt(i), name: e.name }, plan: e, name: exAt(i).name, added: addedAt(i), swapped: exAt(i).name !== e.name, status: ses.status[i], current: i === idx })),
    summary: todaySummary,
    // a workout you built: back to it as it's kept — today's changes, and numbers this edit hasn't kept yet
    own,
    ...(own && { changed: !!todaySummary || ownEdited, resetQuestion: `This puts today’s workout back to ${workout.title} as you saved it.` }),
    resetAll: actions.resetSession,
    reorder: actions.reorderSession,
    remove: actions.removeFromSession,
    swap: actions.swapExercise,
    // a picked exercise goes to the end of today's workout; you can drag it into place
    add: actions.addToSession,
    tweak: (i, field, plan, value) => actions.tweak(ses.program, ses.day, exAt(i).name, field, plan, value),
    pickerSubtitle: `Goes to the end of today’s ${workout.title}. Drag it into place after.`,
    // today's workout, and — through "every time" — the routine's edits and swaps; sets, reps, rest and weights too
    draftKeys: ['session', 'routines', 'pins', 'tweaks', 'weights'],
    saveForGood: differsFromRoutine ? actions.saveSessionToRoutine : undefined,
    onRowTap: jumpTo,
    main: { label: 'Finish Workout Now', onClick: requestFinish, tinted: true },
  }

  const swapTo = (name: string | null) => {
    haptic('select')
    sfx.select()
    setSheet(null)
    setDir({ kind: 'swap', back: false })
    // show the note for a fresh swap — and for going back to the planned exercise while a swap is pinned
    if (name || pinnedHere) setFreshSwaps((prev) => new Set(prev).add(`${idx}:${name ?? planned.name}`))
    // let the sheet start closing so the swap is visible
    setTimeout(() => actions.swapExercise(idx, name), 160)
  }

  return (
    <Screen
      modal
      title={ses.program === 'custom' ? workout.title : `${workout.title} · Week ${ses.week}`}
      scrollKey={idx}
      // keep the weight card snug above the bar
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
            <MorphLabel on={warmPaused} off={{ icon: <IconPause size={18} />, label: 'Pause' }} onState={{ icon: <IconPlay size={18} />, label: 'Resume' }} />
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
          <RestButton clock={clock} onStart={() => onRest()} seconds={ex.rest[0] * 60} primary={!allSetsDone} />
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
              plan={planned}
              onTweak={(field, plan, value) => actions.tweak(ses.program, ses.day, ex.name, field, plan, value)}
              workoutTitle={workout.title}
              wasSkipped={ses.status[idx] === 'skipped'}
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
              // a hold's timer: starting the next set ends the rest; finishing one counts it and starts the rest
              onHoldStart={() => clock.active && !clock.finished && clock.stop()}
              onHoldDone={() => onRest(true)}
              swappedFrom={swappedFrom}
              added={addedAt(idx)}
              own={own}
              pinned={own ? !!keptHere : pinnedHere === ex.name}
              pinnedAlt={ex.name === planned.name ? pinnedHere : undefined}
              onPin={(on) => {
                haptic(on ? 'success' : 'select')
                sfx.select()
                if (!own) return actions.setPin(ses.program, ses.day, planned.name, on ? ex.name : null)
                // a workout you built: from now on it's the workout's exercise, in the other's place
                if (!on || keptHere) return
                setKept({ idx, from: planned.name })
                actions.keepOwnSwap(idx)
              }}
              // ("every time" is about the workout: an exercise that's only in today's has no every time)
              showNote={freshSwaps.has(`${idx}:${ex.name}`) && (!!keptHere || routineNames.includes(planned.name))}
              onCloseNote={() => {
                setKept(null)
                setFreshSwaps((prev) => {
                  const next = new Set(prev)
                  next.delete(`${idx}:${ex.name}`)
                  return next
                })
              }}
            />
          </motion.div>
          )}
        </AnimatePresence>
      </div>


      {/* the overview: the same drawer as Home's, with today's progress on the rows and Finish instead of Start */}
      <WorkoutSheet open={sheet === 'overview'} onClose={() => setSheet(null)} source={overview} />

      {/* everything done or skipped */}
      <AppSheet open={sheet === 'end'} onClose={() => setSheet(null)}>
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
      </AppSheet>

      {/* machine taken? swap for one of its alternatives (not one that's in today's workout already), or skip */}
      <SwapSheet
        planned={sheet === 'swap' ? planned.name : null}
        selected={ex.name !== planned.name ? ex.name : null}
        taken={new Set(list.flatMap((e, i) => (i === idx ? [] : [e.name, exAt(i).name])))}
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
                pinnedHere === c.name ? 'Always swapped here' : '',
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
        // back to where you came from: "Done for today?" only if you'd been through everything (just skips left)
        onCancel={() => setSheet(skippedIdx.length && notStarted === 0 ? 'end' : null)}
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
          // the button is a tall strip around its 6px piece of the bar (.segment in styles.css): easy to hit, and clear of the header's buttons
          <button key={i} className="segment" role="listitem" aria-label={`Exercise ${i + 1}: ${s}`} onClick={() => onJump(i)}>
            <span className="segment-track">
              <motion.span
                // colour changes via CSS; the fill itself is a transform string so it runs on the compositor
                style={{ position: 'absolute', inset: 0, borderRadius: 99, transformOrigin: 'left center', background: color, transition: 'background-color 0.25s var(--ease-out)' }}
                initial={false}
                animate={{ transform: on ? 'scaleX(1)' : 'scaleX(0)', opacity: on ? 1 : 0 }}
                transition={
                  move.back
                    ? { default: fade, transform: on ? { duration: 0 } : { duration: 0, delay: fade.duration } }
                    : { default: grow, opacity: on ? { duration: 0 } : { duration: 0, delay: grow.duration } }
                }
              />
            </span>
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
  // full width: a round button at the end of the row. Compact: a small one in the top-right corner, on the
  // "Next up" line, where it costs the name no room.
  const video = <VideoButton name={ex.name} iconSize={compact ? 13 : 20} className={compact ? 'next-up-yt' : ''} style={compact ? undefined : { width: 40, height: 40 }} />
  const body = (
    <>
      <div className="footnote next-up-label" style={{ textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: compact ? 4 : 10, display: 'flex', alignItems: 'center', gap: 6 }}>
        {skipped && <IconRewind size={13} />}
        {skipped ? 'Skipped earlier · do it now' : 'Next up'}
      </div>
      {compact && video}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <ExIcon equip={meta.equip} variant="next" swapped={swapped} added={added} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className={`next-up-name ${compact ? 'two-lines' : ''} ${swapped ? 'swap-name' : added ? 'added-name' : ''}`}>{prettyName(ex.name)}</div>
          <div className="footnote rounded" style={{ marginTop: 2 }}>
            {setsReps(ex)}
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
  plan: plannedEx,
  onTweak: tweak,
  workoutTitle,
  wasSkipped,
  nextUp,
  skippedOthers,
  onJump,
  onHoldStart,
  onHoldDone,
  swappedFrom,
  pinned,
  onPin,
  showNote,
  onCloseNote,
  pinnedAlt,
  added = false,
  own = false,
}: {
  skippedOthers?: { names: string[]; onPress: () => void }
  /** added on top of the program (violet) */
  added?: boolean
  /** in a workout you built: its sets, reps and rest are its own, not changes to a program's */
  own?: boolean

  ex: Exercise
  /** the program's prescription for it (what changing sets or reps is measured against) */
  plan: Exercise
  onTweak: (field: TweakField, plan: number, value: number) => void
  /** the workout's title (where a change to sets, reps or rest applies) */
  workoutTitle: string
  wasSkipped: boolean
  nextUp: NextUp | null
  onJump: (i: number) => void
  /** an exercise held for time: its timer started, and ran out (the set is done) */
  onHoldStart: () => void
  onHoldDone: () => void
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
  // the swap note, just pinned from: it says so for a moment, then closes itself
  const [justPinned, setJustPinned] = useState(false)
  const closeNote = useRef(onCloseNote)
  closeNote.current = onCloseNote
  useEffect(() => {
    if (!justPinned) return
    const t = setTimeout(() => closeNote.current(), 1100 * debug.slow)
    return () => clearTimeout(t)
  }, [justPinned])

  return (
    // read-once info at the top, the things you touch every set at the bottom (thumb zone)
    <div className="stack gap-12" style={{ flex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <ExIcon equip={meta.equip} variant="hero" swapped={!!swappedFrom} added={added} draw />
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* a swapped exercise reads blue; the "Exercise swapped" note asks whether it's for every time. (Kept
              for good in a workout you built, it's no swap any more: the blue fades out) */}
          <h1 className="display ex-title" style={{ fontSize: 24, lineHeight: 1.15, color: swappedFrom ? 'var(--swap)' : added ? 'var(--added)' : undefined }}>
            {prettyName(ex.name)}
          </h1>
          <div className="footnote" style={{ marginTop: 3 }}>
            {meta.muscles.join(' · ')}
            {wasSkipped && <span style={{ color: 'var(--skip)' }}> · skipped earlier</span>}
          </div>
        </div>
        <VideoButton name={ex.name} iconSize={24} />
      </div>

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

      {/* Right after a swap: should it be this exercise every time? It sits under the cue (read once, then gone).
          Pinning it says so for a moment — the button turns into a tick — and the note closes itself. */}
      <AnimatePresence initial={false}>
        {showNote && (swappedFrom || pinnedAlt) && (
          // (its room closes up once it has all but left; and it's clipped at the screen's edge, not the column's)
          <Collapse key="swap-note" gap={12} exit={0.36} exitDelay={0.26} style={{ marginLeft: -16, marginRight: -16, paddingLeft: 16, paddingRight: 16 }}>
            <motion.div
              className="swap-note"
              // text wraps instead of truncating; height changes (pin/unpin) animate
              layout
              transition={{ layout: { duration: 0.25, ease: easeOut } }}
              initial={{ opacity: 0, transform: 'translate3d(0, -6px, 0) scale(1)' }}
              animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0) scale(1)', transition: { duration: 0.25, ease: easeOut } }}
              // (it slides away to the left, and its room closes up behind it)
              exit={{ opacity: 0, transform: 'translate3d(-60%, 0px, 0) scale(1)', transition: { duration: 0.2, ease: [0.4, 0, 0.9, 0.6] } }}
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
                className={`btn ${pinned ? (justPinned ? 'btn-tinted-swap' : 'btn-secondary') : 'btn-swap'}`}
                style={{ minHeight: 34, width: 88, padding: 0, fontSize: 14, borderRadius: 10, flex: 'none', pointerEvents: justPinned ? 'none' : undefined }}
                hapticKind={null}
                // swapped: pin / unpin this substitute. Back on the planned one: "always" = drop the pinned substitute
                onClick={() => {
                  if (!swappedFrom) return onPin(false)
                  if (!pinned) setJustPinned(true)
                  onPin(!pinned)
                }}
              >
                {/* (in a workout you built there's nothing pinned: the swap is the workout's exercise, saved) */}
                <MorphLabel on={pinned} off={{ label: 'Always' }} onState={justPinned ? { icon: <IconCheck size={15} />, label: own ? 'Saved' : 'Pinned' } : { label: 'Unpin' }} />
              </Btn>
              <button className="icon-btn" style={{ width: 28, height: 28 }} aria-label="Close" onClick={onCloseNote}>
                <IconClose size={13} />
              </button>
            </motion.div>
          </Collapse>
        )}
      </AnimatePresence>

      {/* the free space in the middle — where an exercise held for time has its timer */}
      {ex.unit === 'sec' ? (
        <div className="hold-space">
          <HoldButton seconds={ex.reps} onStart={onHoldStart} onDone={onHoldDone} />
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 4 }} />
      )}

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

      {/* sets, reps, rest and weight: one card of wheels, each swiped up or down */}
      <ExerciseWheels ex={ex} plan={plannedEx} workout={workoutTitle} own={own} onTweak={tweak} />
    </div>
  )
}
