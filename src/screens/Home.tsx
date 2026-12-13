import { useAccount } from '../lib/account'
import { AnimatePresence, motion, useIsPresent } from 'framer-motion'
import { useContext, useEffect, useRef, useState } from 'react'
import type { Nav } from '../App'
import type { SetupMode } from './Setup'
import { PROGRAMS, prettyName, routineName, setsReps, TOTAL_WEEKS, type ProgramId, type Workout } from '../data'
import { bodyFocusFor, IconChart, IconFire, IconHeart, IconCheck, IconSnowflake, IconChevron, IconClose, IconGear, IconList, IconNext, IconPlay, IconPlus, WorkoutIcon } from '../components/Icons'
import { AppSheet } from '../components/SilkSheet'
import { Btn, Collapse, Confetti, MorphHeight, MorphLabel, NavCtx, Screen, Switch } from '../components/UI'
import { ConfirmSheet, DeleteWorkoutSheet } from '../components/ConfirmSheet'
import { actions, doneAs, lastProgram, programWorkout, sessionExercises, useStore, useWorkoutDays, useWorkoutTotal, weekDoneCount, weeklyGoal, type Session, type SessionLog } from '../store'
import { fmtDate, fmtDay, fmtDuration } from '../lib/format'

/** minutes since the running workout started */
const elapsed = (s: Session | null) => (s ? `${Math.max(0, Math.round((Date.now() - s.startedAt) / 60000))} min` : '')
import { sfx } from '../lib/sound'
import { debug } from '../lib/debug'
import { haptic } from '../lib/haptics'
import { canWakeLock } from '../lib/wakeLock'
import { easeInOut, easeOut, moveUI, reducedMotion, stagger, tf } from '../lib/motion'
import { useStartWorkout } from '../lib/useStartWorkout'
import { SwipeRow } from '../components/SwipeRow'
import { useRoutineSource, WorkoutSheet, type WorkoutTarget } from '../components/WorkoutSheet'
import { FreezeSplash } from '../components/FreezeSplash'
import { customWorkoutRow, plannedSub, WeekRow, type WeekRowData } from '../components/WeekRow'
import { LogoMark } from '../components/Brand'
import { SyncPill } from '../components/SyncPill'
import { beforeSignOut, forgetThisPhone, useSyncStatus } from '../sync/run'
import type { SyncStatus } from '../sync/engine'
import { WeekRing } from '../components/WeekRing'
import { StreakBadge, useStreakFlame } from '../components/StreakBadge'
import { weeklyStreak } from '../lib/streak'
import { dropIfEmpty, newOwnWorkout } from '../lib/ownWorkout'

// the top slot's two cards (running workout ⇄ week + streak) cross-fade in place
const slotSwap = {
  initial: { opacity: 0, transform: 'scale(0.97)' },
  animate: { opacity: 1, transform: 'scale(1)', transition: { duration: 0.32, ease: easeOut } },
  exit: { opacity: 0, transform: 'scale(0.97)', transition: { duration: 0.2, ease: easeOut } },
}

export type Streak = ReturnType<typeof weeklyStreak>
/** what the streak card showed: this calendar week's workouts, and the streak's weeks */
type StreakShown = { key: number; done: number; weeks: number }

/**
 * The weekly streak, in its own card beside the week's: calendar weeks (Mon–Sun) in a row with as many workouts
 * as your weekly goal, any routine and repeats included — apart from the program week the main ring shows.
 * Its badge is this calendar week's workouts toward the goal as a ring, the streak's weeks in the middle; once
 * the week is lit, the ring makes way for a flame by the number (🔥 3). Its title: Week Streak.
 * `from`: what it showed before (back on Home after a workout): it holds that, then fills just after the main ring.
 * `draw`: the ring draws in from empty (Home's first show) — unless the week is already lit.
 * `wide`: on its own across the top (no path, so no week card): the badge, the title beside it.
 */
export function StreakCard({ streak, from, landed, onLanded, draw, wide = false }: { streak: Streak; from: StreakShown | null; landed: boolean; onLanded: () => void; draw: boolean; wide?: boolean }) {
  const done = streak.doneThisWeek
  const shownDone = landed || !from ? done : from.done
  const weeks = landed || !from ? streak.weeks : from.weeks
  const needed = Math.max(0, streak.target - shownDone)
  const lit = needed === 0
  // (a frozen week that's lit after all is just lit)
  const frozen = streak.thisWeekFrozen && !lit
  // (for a screen reader: the card shows it by the ring, the flame and the ring's colour)
  const sub = lit ? 'lit this week' : frozen ? 'frozen this week' : `${needed} more before Monday`
  const color = frozen ? 'var(--swap)' : 'var(--skip)'
  // (with no week ring before it, it doesn't wait for one)
  const after = wide ? 0 : STREAK_AFTER
  const ringFrom = from?.done ?? (draw && done < streak.target ? 0 : undefined)
  const delay = from ? RING_WAIT + after : 0.15 + after
  const flame = useStreakFlame({ done, target: streak.target, from: ringFrom, delay, onLanded })
  return (
    <div className={`card streak-card ${wide ? 'wide' : ''}`} role="group" aria-label={`${weeks} week streak, ${sub}`}>
      <StreakBadge
        done={done}
        target={streak.target}
        weeks={weeks}
        fire={flame.fire}
        from={ringFrom}
        delay={delay}
        onLanded={flame.landed}
        size={wide ? 68 : 56}
        color={color}
        track={frozen ? 'var(--swap-soft)' : 'var(--skip-soft)'}
        label={`${done} of ${streak.target} workouts this calendar week`}
      />
      <div className={`streak-title ${wide ? 'display h2' : ''}`}>Week Streak</div>
    </div>
  )
}

/** Home with no path and no workouts of your own yet: what to do about it. */
export function OwnWorkoutsEmpty({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="card">
      <div className="workout-empty own-empty">
        <span className="workout-empty-icon">
          <WorkoutIcon focus="full" size={30} />
        </span>
        <div className="workout-empty-title">Create your own workouts</div>
        <div className="footnote">Build one from any exercise, or copy one from a routine in All workouts. Every workout counts toward your streak.</div>
        <Btn className="btn btn-primary workout-empty-add" onClick={onCreate}>
          <IconPlus size={18} /> Create a workout
        </Btn>
      </div>
    </div>
  )
}

/** Monday 00:00 after the calendar week starting at `weekStart` (via the date, so DST shifts don't matter) */
function nextWeekStart(weekStart: number) {
  const d = new Date(weekStart)
  d.setDate(d.getDate() + 7)
  return d.getTime()
}

/** hh:mm:ss left until `until`, ticking once a second (hours keep counting past 24) */
function Countdown({ until }: { until: number }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor((until - Date.now()) / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    <span className="rounded" style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
      {pad(Math.floor(s / 3600))}:{pad(Math.floor((s % 3600) / 60))}:{pad(s % 60)}
    </span>
  )
}

/** time since `since`, ticking once a second: m:ss, then h:mm:ss past an hour */
function ElapsedClock({ since }: { since: number }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  const text = h > 0 ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`
  return (
    <span className="resume-clock rounded">
      {text}
    </span>
  )
}

// Home is seen every app open: one quick, staggered fade-up, nothing that loops
// Home is remounted every time you navigate back to it; its entrance only plays the first time per launch
let homeShownBefore = false

const item = (i: number, base = 0) => ({
  // transform strings → Motion runs these on the compositor (WAAPI), not the JS frame loop
  initial: { opacity: 0, transform: 'translate3d(0, 8px, 0)' },
  animate: { opacity: 1, transform: 'translate3d(0, 0px, 0)' },
  transition: { duration: 0.35, ease: easeOut, delay: base + stagger(i) },
})

/** the swipe hint has played since the app opened (it plays once per launch until you've swiped) */
let swipePeekShown = false

/** what the week ring last showed (which week of which lap, and how many done), so coming back to Home after
 * a workout it can fill up from there */
let ringShown: { key: string; done: number } | null = null
/** coming back to a changed ring: the screen you were on slides away first, then a beat, then it fills */
const RING_WAIT = 0.75
/** the streak's ring fills this long after the week's */
const STREAK_AFTER = 0.3

/** what the streak card last showed, so it too can fill up from there coming back to Home */
let streakShown: StreakShown | null = null

/** forget what the rings last showed: the next Home shows its counts as they are (Storybook's replays) */
export function forgetRings() {
  ringShown = null
  streakShown = null
}

export function Home({ nav }: { nav: Nav }) {
  const program = useStore(lastProgram)
  const navTrans = useContext(NavCtx)
  // arriving from onboarding: onboarding dissolves first, then Home's sections fade up
  const [firstShow] = useState(() => !homeShownBefore || !!navTrans.fade)
  useEffect(() => {
    homeShownBefore = true
  }, [])
  const it = (i: number) => (firstShow ? item(i, navTrans.fade ? 0.22 : 0) : { initial: false as const })
  // until you've swiped a workout row open once, one peeks open by itself (once per app launch)
  const swipeLearned = useStore((s) => !!s.swipeLearned)
  const [peekNow] = useState(() => debug.peek || (!swipeLearned && !swipePeekShown))
  useEffect(() => {
    if (peekNow) swipePeekShown = true
  }, [peekNow])
  const week = useStore((s) => s.week)!
  const liveSession = useStore((s) => s.session)
  // While Home is sliding away (e.g. you just started a workout), keep showing what was there: swapping the
  // week card for the lime resume card mid-transition reads as a flash. Home picks up the change next time it's shown.
  const isPresent = useIsPresent()
  const shownSession = useRef(liveSession)
  if (isPresent) shownSession.current = liveSession
  const session = shownSession.current
  const completed = useStore((s) => s.completed)
  const sessions = useStore((s) => s.sessions)
  const totalSessions = useWorkoutTotal()
  const workoutDays = useWorkoutDays()
  const [settings, setSettings] = useState(false)
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    const r = requestAnimationFrame(() => setMounted(true))
    return () => cancelAnimationFrame(r)
  }, [])
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<SessionLog | null>(null)
  // a workout's drawer: its exercises and Start (and, behind Edit, the same list to change)
  const [preview, setPreview] = useState<WorkoutTarget | null>(null)
  // starting from the drawer: the workout opens first, then the drawer closes over it
  const { choose, confirmSheet } = useStartWorkout(() => {
    nav.go({ name: 'session' })
    setPreview(null)
  })
  const previewSource = useRoutineSource(preview, week ?? 1, choose)

  const days = program ? PROGRAMS[program].weeks[week - 1] : []
  const doneDays = (program && completed[program]?.[week]) || []
  const cycleStart = useStore((s) => s.cycleStart ?? {})
  // only this lap of each routine counts (after "Keep training", earlier laps don't fill the list)
  const cycleSessions = sessions.filter((s) => s.t >= ((s.program === 'custom' ? 0 : cycleStart[s.program]) ?? 0))
  // after this week's workouts: the ones you built (any you're doing is already among them, in progress)
  const custom = useStore((s) => s.custom ?? []).filter((c) => c.exercises.length > 0)
  const weekRows = buildWeekRows(program, week, days, doneDays, cycleSessions, session)
  const rows = [
    ...weekRows,
    ...custom.filter((c) => !weekRows.some((r) => r.state === 'active' && r.program === 'custom' && r.day === c.id)).map((c) => customWorkoutRow(c, week, session)),
  ]
  // on a workout you haven't done: its left swipe shows just Exercises (done / in-progress rows also have
  // Delete / Discard there, which a hint shouldn't flash)
  const peekAt = peekNow ? rows.findIndex((r) => !r.log && (r.state === 'todo' || r.state === 'next')) : -1
  // every workout this week counts — doing one twice too
  const doneCount = program ? weekDoneCount({ completed, sessions, cycleStart }, program, week) : 0
  // Back on Home with a different count than the ring last showed (you just finished a workout): it shows the
  // old count for a beat, then fills to the new one — and only then does the card say the week is complete.
  const ringKey = `${program}:${week}:${program ? (cycleStart[program] ?? 0) : 0}`
  const [ringFrom] = useState(() =>
    !firstShow && !reducedMotion() && ringShown?.key === ringKey && ringShown.done !== doneCount ? ringShown.done : null,
  )
  const [ringLanded, setRingLanded] = useState(ringFrom == null)
  useEffect(() => {
    ringShown = { key: ringKey, done: doneCount }
  })
  const shownDone = !!program && (ringLanded ? doneCount : ringFrom!) >= days.length
  const programDone = shownDone && week >= TOTAL_WEEKS
  const sw = session ? programWorkout(session) : null
  const sDone = session ? session.status.filter((x) => x === 'done').length : 0
  // the exercise you're on, as you're doing it (a swap shows as the swap)
  const currentEx = session ? (sessionExercises(session)[session.current] ?? null) : null
  const current = session && currentEx ? doneAs(session, currentEx.name, session.current) : null
  const freezes = useStore((s) => s.freezes ?? [])
  const goal = useStore(weeklyGoal)
  // the streak is yours, path or none
  const streak = weeklyStreak(workoutDays, goal, freezes)
  const [streakFrom] = useState(() =>
    !firstShow && !reducedMotion() && streakShown?.key === streak.thisWeek && streakShown.done !== streak.doneThisWeek ? streakShown : null,
  )
  const [streakLanded, setStreakLanded] = useState(streakFrom == null)
  useEffect(() => {
    streakShown = { key: streak.thisWeek, done: streak.doneThisWeek, weeks: streak.weeks }
  })
  const [freezeAsk, setFreezeAsk] = useState(false)
  // the program's done: end it (asks first)
  const [endAsk, setEndAsk] = useState(false)
  // a new workout of your own (no path, nothing built yet): its drawer opens ready to edit
  const createOwn = () => setPreview(newOwnWorkout())
  const closePreview = () => {
    setPreview(null)
    dropIfEmpty(preview)
  }
  // "Start Week N": a small pop of confetti from the button (y = where on the screen it was)
  const [burst, setBurst] = useState<{ id: number; y: number } | null>(null)
  useEffect(() => {
    if (!burst) return
    const t = setTimeout(() => setBurst(null), 2800)
    return () => clearTimeout(t)
  }, [burst])
  const [freezeSteps, setFreezeSteps] = useState<number[]>([])
  // just froze the week: the streak (this many weeks) turns to ice in a short full-screen beat
  const [freezeSplash, setFreezeSplash] = useState<number | null>(null)

  return (
    <Screen
      title="IronHanna"
      large
      compactTop
      titleIcon={<LogoMark size={34} />}
      // sync's status, next to the logo (Offline · Syncing · Synced): nothing while all's well
      titleBadge={<SyncPill />}
      titleAccessory={
        // settings arrives a beat after the screen, so it doesn't compete with the title
        // (driven by `mounted`, not `initial`: the app's AnimatePresence initial={false} skips initials on launch)
        <motion.button
          initial={false}
          animate={mounted ? { opacity: 1, transform: 'scale(1)' } : { opacity: 0, transform: 'scale(0.9)' }}
          transition={mounted ? { duration: 0.3, ease: easeOut, delay: 0.25 } : { duration: 0 }}
          className="icon-btn"
          aria-label="Settings"
          style={{ width: 36, height: 36, flex: 'none' }}
          onClick={() => {
            haptic('tap')
            sfx.select()
            setSettings(true)
          }}
        >
          <IconGear size={19} />
        </motion.button>
      }
    >
      {/* one slot at the top: the running workout when there is one, otherwise the week + streak card.
          Swapping (start, discard) cross-fades the two while the slot's height morphs between them. */}
      <motion.div {...it(0)}>
      <MorphHeight>
        <AnimatePresence initial={false} mode="popLayout">
        {session && sw ? (
          <motion.div key="resume" {...slotSwap}>
              <Btn
                hapticKind="select"
                press={0.97}
                className="card"
                style={{ width: '100%', textAlign: 'left', padding: 18, background: 'var(--accent)', color: 'var(--accent-ink)', position: 'relative', overflow: 'hidden' }}
                aria-label={`Resume ${sw.title}, ${sDone}/${session.status.length} done${current ? `, on ${prettyName(current)}` : ''}`}
                onClick={() => {
                  sfx.next()
                  nav.go({ name: 'session' })
                }}
              >
                {firstShow && (
                <motion.span
                  aria-hidden
                  style={{ position: 'absolute', inset: 0, background: 'linear-gradient(100deg, transparent 30%, rgba(255,255,255,.4) 50%, transparent 70%)' }}
                  initial={{ transform: tf('-100%') }}
                  animate={{ transform: tf('100%') }}
                  transition={{ duration: 1.1, delay: 0.5, ease: easeInOut }}
                />
                )}
                {/* the workout, and the exercise you're on with its sets × reps; how long you've been at it; and resume */}
                <div className="resume-head">
                  <div className="display h2 resume-name">{sw.title}</div>
                  <ElapsedClock since={session.startedAt} />
                  <span className="resume-play" aria-hidden>
                    <IconPlay size={22} />
                  </span>
                  {currentEx && current && (
                    <div className="resume-sub rounded">
                      {prettyName(current)} · {setsReps(currentEx, current)}
                    </div>
                  )}
                </div>
                {/* progress through the workout, across the full width of the card */}
                <div style={{ display: 'flex', gap: 3, marginTop: 14, position: 'relative' }}>
                  {session.status.map((st, i) => (
                    <span
                      key={i}
                      style={{ flex: 1, height: 4, borderRadius: 9, background: st === 'done' ? 'var(--accent-ink)' : st === 'skipped' ? '#c56a00' : 'rgba(0,0,0,.18)' }}
                    />
                  ))}
                </div>
              </Btn>
              <div className="center">
                <button
                  className="footnote"
                  style={{ padding: '10px 12px' }}
                  onClick={() => {
                    haptic('tap')
                    setConfirmDiscard(true)
                  }}
                >
                  Discard this workout
                </button>
              </div>
          </motion.div>
        ) : !program ? (
          // no path: your week is the calendar's, toward your goal
          <motion.div key="streak" {...slotSwap}>
            <StreakCard wide streak={streak} from={streakFrom} landed={streakLanded} onLanded={() => setStreakLanded(true)} draw={firstShow} />
          </motion.div>
        ) : (
          <motion.div key="week" {...slotSwap}>
          <div className="week-row">
          <div className="card" style={{ padding: 16, overflow: 'hidden', minWidth: 0, display: 'grid', alignContent: 'center' }}>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={week}
                initial={{ opacity: 0, transform: 'translate3d(0, 12px, 0)' }}
                animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)', transition: { duration: 0.35, ease: easeOut } }}
                exit={{ opacity: 0, transform: 'translate3d(0, -12px, 0)', transition: { duration: 0.18, ease: easeOut } }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <WeekRing
                    done={doneCount}
                    total={days.length}
                    from={ringFrom ?? (firstShow ? 0 : undefined)}
                    delay={ringFrom != null ? RING_WAIT : 0.15}
                    onLanded={() => setRingLanded(true)}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {/* "Week 3" turns into "Week 3 complete" in place, once the ring has filled */}
                    <div className="display h2" style={{ display: 'grid' }}>
                      <AnimatePresence initial={false}>
                        <motion.div
                          key={programDone ? 'program' : shownDone ? 'done' : 'week'}
                          style={{ gridArea: '1 / 1' }}
                          initial={{ opacity: 0, transform: 'translate3d(0, 10px, 0)' }}
                          animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)', transition: { duration: 0.35, ease: easeOut, delay: 0.08 } }}
                          exit={{ opacity: 0, transform: 'translate3d(0, -10px, 0)', transition: { duration: 0.18, ease: easeOut } }}
                        >
                          {programDone ? 'Program complete' : shownDone ? `Week ${week} complete` : `Week ${week}`}
                        </motion.div>
                      </AnimatePresence>
                    </div>
                  </div>
                </div>

              </motion.div>
            </AnimatePresence>
          </div>
          {/* the streak: its own card on the right, a third of the row */}
          <StreakCard streak={streak} from={streakFrom} landed={streakLanded} onLanded={() => setStreakLanded(true)} draw={firstShow} />
          </div>
          {/* the next step: a bar under the week and the streak, opening once the ring has filled */}
          <AnimatePresence initial={false}>
            {shownDone && !programDone && (
              <Collapse key="next-week">
                <div style={{ paddingTop: 10 }}>
                  <div className="card next-step">
                    <Btn
                      className="btn btn-primary grow"
                      hapticKind="success"
                      onClick={(e) => {
                        // a small fanfare for moving up a week: rising run + a pop of confetti from the button
                        const btn = e.currentTarget.getBoundingClientRect()
                        const screen = (e.currentTarget.closest('.screen') ?? document.documentElement).getBoundingClientRect()
                        setBurst({ id: Date.now(), y: (btn.top + btn.height / 2 - screen.top) / screen.height })
                        sfx.levelUp()
                        actions.setWeek(week + 1)
                      }}
                    >
                      Start Week {week + 1} <IconNext size={18} />
                    </Btn>
                  </div>
                </div>
              </Collapse>
            )}
            {programDone && program && (
              <Collapse key="program-done">
                <div style={{ paddingTop: 10 }}>
                  <div className="card next-step">
                    {/* done with this path: end it (just your own workouts from here), or stay on its last week */}
                    <Btn className="btn btn-secondary grow" onClick={() => setEndAsk(true)}>
                      End program
                    </Btn>
                    <Btn
                      className="btn btn-primary grow"
                      hapticKind="success"
                      onClick={() => {
                        sfx.next()
                        // no week after the last one: stay on it and do its workouts again
                        actions.keepTraining(program)
                      }}
                    >
                      Repeat week {TOTAL_WEEKS}
                    </Btn>
                  </div>
                </div>
              </Collapse>
            )}
          </AnimatePresence>
          </motion.div>
        )}
        </AnimatePresence>
      </MorphHeight>
      </motion.div>

      {/* the program week: your path's workouts in order, then anything extra you did (redos, other routines) and
          the workouts you built. With no path: just the ones you built — or, none yet, how to make one. Switching
          between them (ending the program, building your first) cross-fades while the height morphs. */}
      <motion.div {...it(2)}>
        <MorphHeight>
          <AnimatePresence initial={false} mode="popLayout">
            {program || rows.length ? (
              <motion.div key={program ? 'week' : 'own'} {...slotSwap} className="flow-root">
                <div className="list-header">{program ? `Week ${week} workouts` : 'Your workouts'}</div>
                <div className="list" style={{ ['--sep-inset' as string]: '58px' }}>
                  <AnimatePresence initial={false}>
                    {rows.map((r, i) => {
                      const open = () => {
                        haptic('select')
                        if (r.state === 'active') nav.go({ name: 'session' })
                        else choose(r.program, r.day)
                      }
                      // Every row: swipe either way for its exercises (editing lives in that drawer) — on a workout not
                      // done yet, to look at them before starting. A left swipe also has Delete on a done one (to remove
                      // a faulty log) and Discard on the one in progress.
                      const peek = { label: 'Exercises', icon: <IconList size={18} />, tone: 'accent' as const, onPress: () => setPreview({ program: r.program, day: r.day, again: !!r.log }) }
                      return (
                        <SwipeRow
                          key={r.key}
                          onTap={open}
                          leading={peek}
                          trailing={r.state === 'active' ? [peek, { label: 'Discard', icon: <IconClose size={16} />, tone: 'danger', onPress: () => setConfirmDiscard(true) }] : peek}
                          onDelete={r.log ? () => setPendingDelete(r.log!) : undefined}
                          peek={i === peekAt}
                          onOpened={actions.learnSwipe}
                        >
                          <WeekRow row={r} />
                        </SwipeRow>
                      )
                    })}
                  </AnimatePresence>
                </div>
              </motion.div>
            ) : (
              <motion.div key="empty" {...slotSwap} className="flow-root">
                <div className="list-header">Your workouts</div>
                <OwnWorkoutsEmpty onCreate={createOwn} />
              </motion.div>
            )}
          </AnimatePresence>
        </MorphHeight>
      </motion.div>

      <div className="spacer" style={{ minHeight: 24 }} />

      {/* a streak in danger, right above the actions */}
      <AnimatePresence initial={false}>
        {streak.inDanger && (
          <Collapse key="danger">
          <div className="nudge danger" style={{ marginBottom: 12 }}>
            {/* the snowflake gives a little shiver when the card appears */}
            <motion.span
              className="nudge-icon"
              initial={{ transform: 'rotate(0deg)' }}
              animate={{ transform: ['rotate(0deg)', 'rotate(-10deg)', 'rotate(8deg)', 'rotate(-5deg)', 'rotate(3deg)', 'rotate(0deg)'] }}
              transition={{ duration: 0.7, delay: 0.35, ease: easeOut }}
            >
              <IconSnowflake size={22} />
            </motion.span>
            <div className="nudge-text">
              <div className="nudge-title">Streak in danger</div>
              <div className="nudge-sub">
                <Countdown until={nextWeekStart(streak.thisWeek)} /> to complete {streak.needed} workout{streak.needed === 1 ? '' : 's'}
              </div>
            </div>
            <Btn
              className="nudge-go"
              hapticKind="nudge"
              onClick={() => {
                setFreezeSteps([])
                setFreezeAsk(true)
              }}
            >
              Freeze it
            </Btn>
          </div>
          </Collapse>
        )}
      </AnimatePresence>
      <div className="tile-grid">
        <motion.div {...it(3)}>
          <ActionTile icon={<IconList size={22} />} title="All workouts" sub={program ? 'Other weeks & routines' : 'Routines & your own'} onClick={() => nav.go({ name: 'picker' })} />
        </motion.div>
        <motion.div {...it(4)}>
          <ActionTile
            icon={<IconChart size={24} />}
            title="Progress"
            sub={`${totalSessions} workout${totalSessions === 1 ? '' : 's'} logged`}
            onClick={() => nav.go({ name: 'progress', program: program ?? 'fullbody' })}
          />
        </motion.div>
      </div>

      {confirmSheet}
      {/* streak freeze: needs sign-off */}
      <AppSheet open={freezeAsk} onClose={() => setFreezeAsk(false)}>
        <div style={{ color: 'var(--swap)', marginTop: 8, display: 'grid', placeItems: 'center' }}>
          <IconFire size={40} />
        </div>
        <div className="sheet-title center">To use a streak freeze:</div>
        <ol className="freeze-steps">
          {[
            'Call Avishay',
            <>
              Tell him “Avishay, I fucking love{' '}
              <span style={{ whiteSpace: 'nowrap' }}>
                you{' '}
                <span style={{ display: 'inline-flex', color: '#ff6fae', verticalAlign: '-2px' }}>
                  <IconHeart size={15} />
                </span>
                ”
              </span>
            </>,
            'Ask him “Can I use a streak freeze?”',
          ].map((step, i) => {
            const done = freezeSteps.includes(i)
            return (
              <li key={i}>
                <button
                  className={`freeze-step ${done ? 'done' : ''}`}
                  aria-pressed={done}
                  onClick={() => {
                    haptic(done ? 'tap' : 'success')
                    sfx.select()
                    setFreezeSteps((d) => (done ? d.filter((x) => x !== i) : [...d, i]))
                  }}
                >
                  <span className="freeze-step-num">
                    <AnimatePresence initial={false} mode="popLayout">
                      <motion.span
                        key={done ? 'check' : 'num'}
                        initial={{ opacity: 0, transform: 'scale(0.5)' }}
                        animate={{ opacity: 1, transform: 'scale(1)' }}
                        exit={{ opacity: 0, transform: 'scale(0.5)', transition: { duration: 0.12 } }}
                        transition={moveUI}
                        style={{ display: 'grid' }}
                      >
                        {done ? <IconCheck size={14} /> : i + 1}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                  <span className="freeze-step-text">{step}</span>
                </button>
              </li>
            )
          })}
        </ol>
        <div className="stack gap-8" style={{ marginTop: 20 }}>
          <Btn
            className="btn btn-love btn-block"
            hapticKind="success"
            onClick={() => {
              actions.freezeWeek(streak.thisWeek)
              setFreezeSplash(streak.weeks)
              sfx.next()
              setFreezeAsk(false)
            }}
          >
            <IconHeart size={18} /> He approved
          </Btn>
          <Btn className="btn btn-secondary btn-block" onClick={() => setFreezeAsk(false)}>
            I’ll do that later
          </Btn>
        </div>
      </AppSheet>
      <WorkoutSheet open={!!preview} onClose={closePreview} source={previewSource} startInEdit={!!preview?.fresh} draft={preview?.draft} />

      {/* ending the program: Home shows your own workouts from then on */}
      <ConfirmSheet
        open={endAsk}
        onClose={() => setEndAsk(false)}
        title={program ? `End ${PROGRAMS[program].name}?` : 'End program?'}
        message="Home will show just your own workouts. Your history, weekly goal and streak stay, and Settings can start a path again."
        confirmLabel="End Program"
        tone="primary"
        onConfirm={() => {
          sfx.next()
          actions.endProgram()
          setEndAsk(false)
        }}
      />

      {/* delete a logged workout — always confirm */}
      <DeleteWorkoutSheet log={pendingDelete} onClose={() => setPendingDelete(null)} />

      {/* discard confirm — iOS action sheet */}
      <ConfirmSheet
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        small
        title="Discard this workout?"
        message="Finished exercises stay in your progress history, but the workout won’t be marked done."
        confirmLabel="Discard Workout"
        onConfirm={() => {
          sfx.skip()
          actions.discardSession()
          setConfirmDiscard(false)
        }}
      />

      <SettingsSheet open={settings} onClose={() => setSettings(false)} nav={nav} />
      {burst && <Confetti key={burst.id} count={40} originY={burst.y} spread={0.55} />}
      {freezeSplash != null && <FreezeSplash weeks={freezeSplash} onDone={() => setFreezeSplash(null)} />}
    </Screen>
  )
}


/** Path workouts in order (✓ + date of the first time), then extra sessions this week in date order, then a running one. */
function buildWeekRows(
  program: ProgramId | null,
  week: number,
  days: Workout[],
  doneDays: number[],
  sessions: SessionLog[],
  session: Session | null,
): WeekRowData[] {
  if (!program) return []
  // The program week: its workouts in order, done or not (whenever they were done — a program week ends when
  // they're all done, not on Sunday), then anything else logged for this week number (redos, other routines).
  const logged = sessions.filter((s) => s.week === week).sort((a, b) => a.t - b.t)
  const firstOf = new Map<number, SessionLog>()
  const extras: SessionLog[] = []
  for (const s of logged) {
    if (s.program === program && s.week === week && !firstOf.has(s.day)) firstOf.set(s.day, s)
    else extras.push(s)
  }
  const activeHere = (p: ProgramId, d: number) => !!session && session.program === p && session.week === week && session.day === d
  const nextDay = session ? -1 : days.findIndex((_, i) => !doneDays.includes(i))

  const rows: WeekRowData[] = days.flatMap((d, i): WeekRowData[] => {
    const done = doneDays.includes(i) || firstOf.has(i)
    const first = firstOf.get(i)
    const active = !done && activeHere(program, i)
    return [{
      key: `base-${i}`,
      program,
      day: i,
      title: d.title,
      state: done ? 'done' : active ? 'active' : i === nextDay ? 'next' : 'todo',
      sub: done ? (first ? `${fmtDay(first.t)} · ${fmtDuration(first.durationSec)}` : 'Done') : active ? `In progress · ${elapsed(session)}` : plannedSub(program, week, i),
      skipped: done ? first?.skipped : undefined,
      log: done ? first : undefined,
      focus: bodyFocusFor(d.title),
    }]
  })
  for (const s of extras) {
    const w = programWorkout(s)
    rows.push({
      key: `extra-${s.t}-${s.program}-${s.day}`,
      program: s.program,
      day: s.day,
      title: w.title,
      routine: s.program === 'custom' ? undefined : s.program !== program ? routineName(s.program) : s.week !== week ? `Week ${s.week}` : undefined,
      state: 'done',
      sub: `${fmtDay(s.t)} · ${fmtDuration(s.durationSec)}`,
      skipped: s.skipped,
      log: s,
      focus: bodyFocusFor(w.title),
    })
  }
  // a running workout that isn't already one of the path rows above (a redo, or another routine)
  if (session && session.week === week && !rows.some((r) => r.state === 'active')) {
    const w = programWorkout(session)
    rows.push({
      key: 'active',
      program: session.program,
      day: session.day,
      title: w.title,
      routine: session.program !== program && session.program !== 'custom' ? routineName(session.program) : undefined,
      state: 'active',
      sub: `In progress · ${elapsed(session)}`,
      focus: bodyFocusFor(w.title),
    })
  }
  return rows
}



function ActionTile({ icon, title, sub, onClick }: { icon: React.ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <Btn
      press={0.96}
      className="card"
      style={{
        width: '100%',
        textAlign: 'left',
        minHeight: 132,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: 'var(--surface)',
        color: 'var(--text)',
      }}
      onClick={() => {
        sfx.select()
        onClick()
      }}
    >
      <span
        style={{
          width: 42,
          height: 42,
          borderRadius: 99,
          display: 'grid',
          placeItems: 'center',
          background: 'var(--accent-soft)',
          color: 'var(--accent)',
        }}
      >
        {icon}
      </span>
      <span>
        <span style={{ display: 'block', fontSize: 19, fontWeight: 700 }}>{title}</span>
        <span style={{ display: 'block', fontSize: 13, opacity: 0.65, marginTop: 2 }}>{sub}</span>
      </span>
    </Btn>
  )
}

/** a row in Settings that opens a screen to change something: its name, what it is now, a chevron */
function SettingsLink({ title, value, onClick }: { title: string; value: string; onClick: () => void }) {
  return (
    <button
      className="cell"
      onClick={() => {
        haptic('tap')
        onClick()
      }}
    >
      <div className="grow cell-title">{title}</div>
      <span className="cell-value">{value}</span>
      <span className="cell-chevron">
        <IconChevron size={18} />
      </span>
    </button>
  )
}

/** Settings: units, sound, the screen staying on; the path (or none), its week and your weekly goal; the account. */
export function SettingsSheet({ open, onClose, nav }: { open: boolean; onClose: () => void; nav: Nav }) {
  const sync = useSyncStatus()
  const [signingOut, setSigningOut] = useState(false)
  const [askLose, setAskLose] = useState<{ waiting: number; workout: boolean } | null>(null)
  /** sign out — and, with everything on the server, the phone's copy goes (it comes back down on sign-in) */
  const leave = async (clear: boolean) => {
    onClose()
    await account.signOut()
    if (clear) forgetThisPhone()
  }
  // what's waiting goes up first; without sync here, the workouts simply stay on the phone, as before
  const signOut = async () => {
    haptic('tap')
    setSigningOut(true)
    const r = await beforeSignOut()
    setSigningOut(false)
    if (r.kind === 'ask') return setAskLose(r)
    await leave(r.kind === 'clear')
  }
  const unit = useStore((s) => s.unit)
  const sound = useStore((s) => s.sound)
  const keepAwake = useStore((s) => !!s.keepAwake)
  const path = useStore((s) => s.program)
  const week = useStore((s) => s.week)
  const goal = useStore(weeklyGoal)
  const account = useAccount()
  const setup = (mode: SetupMode) => {
    onClose()
    nav.go({ name: 'setup', mode })
  }
  return (
    <AppSheet
      open={open}
      onClose={onClose}
    >
      <div className="sheet-title">Settings</div>

      <div className="list-header">Units</div>
      <div className="list" style={{ padding: 12 }}>
        <Segmented
          options={[
            ['kg', 'Kilograms'],
            ['lb', 'Pounds'],
          ]}
          value={unit}
          onChange={(u) => actions.setUnit(u as 'kg' | 'lb')}
        />
      </div>

      <div className="list-header">General</div>
      <div className="list">
        <div className="cell">
          <div className="grow cell-title">Sound effects</div>
          <Switch checked={sound} label="Sound effects" onChange={(v) => actions.setSound(v)} />
        </div>
        {canWakeLock && (
          <div className="cell">
            <div className="grow">
              <div className="cell-title">Keep screen on</div>
              <div className="cell-sub">In a workout, so the rest timer can beep</div>
            </div>
            <Switch checked={keepAwake} label="Keep screen on" onChange={(v) => actions.setKeepAwake(v)} />
          </div>
        )}
      </div>

      {/* the path and the weekly goal are apart: each changes on its own, and the goal stays whatever the path */}
      <div className="list-header">Training</div>
      <div className="list">
        <SettingsLink title={path ? 'Switch path' : 'Pick a path'} value={path ? PROGRAMS[path].name : 'None'} onClick={() => setup('path')} />
        {path && <SettingsLink title="Change week" value={`Week ${week}`} onClick={() => setup('week')} />}
        <SettingsLink title="Weekly goal" value={`${goal} workout${goal === 1 ? '' : 's'}`} onClick={() => setup('goal')} />
      </div>
      <div className="list-footer">
        {path ? 'Your weekly goal stays as it is when you switch or end the path.' : 'No program running: Home shows your own workouts.'}
      </div>

      {/* weights are one per exercise, so a file of them reaches every path and every week at once */}
      <div className="list-header">Weights</div>
      <div className="list">
        <SettingsLink
          title="Import weights"
          value="From a file"
          onClick={() => {
            onClose()
            nav.go({ name: 'import' })
          }}
        />
      </div>
      <div className="list-footer">Read your working weights from a JSON file. They apply to all three paths.</div>

      <div className="list-header">Account</div>
      <div className="list">
        <div className="cell">
          <div className="grow cell-title">Signed in as</div>
          <span className="cell-value" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{account.email}</span>
        </div>
        {sync && (
          <div className="cell">
            <div className="grow cell-title">Sync</div>
            <span className="cell-value">{syncLine(sync)}</span>
          </div>
        )}
        <button className="cell" style={{ justifyContent: 'center', color: 'var(--accent)', width: '100%' }} disabled={signingOut} onClick={() => void signOut()}>
          {/* (one button: it says what it's doing while what's waiting goes up first) */}
          <MorphLabel on={signingOut} off={{ label: 'Sign Out' }} onState={{ label: 'Syncing…' }} />
        </button>
      </div>

      {/* changes that haven't gone up (or a workout in progress) would be lost: ask first */}
      <ConfirmSheet
        open={!!askLose}
        onClose={() => setAskLose(null)}
        title={`Sign out and lose ${askLose && askLose.waiting + (askLose.workout ? 1 : 0) === 1 ? 'it' : 'them'}?`}
        message={askLose ? loseMessage(askLose) : ''}
        confirmLabel="Sign Out"
        onConfirm={() => {
          setAskLose(null)
          void leave(true)
        }}
        cancelLabel="Stay Signed In"
      />

    </AppSheet>
  )
}

export function Segmented({ options, value, onChange }: { options: [string, string][]; value: string; onChange: (v: string) => void }) {
  const i = Math.max(0, options.findIndex(([v]) => v === value))
  return (
    <div className="seg-control" role="group">
      {/* one pill, one option wide, slid by whole widths — a transform the compositor animates (no layoutId) */}
      <motion.span
        className="seg-pill"
        aria-hidden
        style={{ width: `calc((100% - 4px) / ${options.length})` }}
        initial={false}
        animate={{ transform: `translate3d(${i * 100}%, 0, 0)` }}
        transition={moveUI}
      />
      {options.map(([v, label]) => (
        <button
          key={v}
          className="seg-option"
          aria-pressed={value === v}
          onClick={() => {
            if (v === value) return
            haptic('select')
            sfx.select()
            onChange(v)
          }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** Settings' line about sync: offline, what's waiting, or when it last caught up */
function syncLine(s: SyncStatus) {
  const n = s.waiting
  const changes = `${n} change${n === 1 ? '' : 's'}`
  if (s.phase === 'refused') return 'Paused'
  if (s.phase === 'offline' || s.phase === 'error') return n ? `Offline · ${n} waiting` : 'Offline'
  if (n) return `${changes} waiting`
  if (!s.syncedAt) return 'Syncing…'
  const ago = Date.now() - s.syncedAt
  if (ago < 60_000) return 'Synced just now'
  if (ago < 3_600_000) return `Synced ${Math.floor(ago / 60_000)} min ago`
  if (ago < 86_400_000) return `Synced ${Math.floor(ago / 3_600_000)} h ago`
  return `Synced ${fmtDate(s.syncedAt)}`
}

/** what signing out now would lose */
function loseMessage({ waiting, workout }: { waiting: number; workout: boolean }) {
  const changes = `${waiting} change${waiting === 1 ? '' : 's'} ${waiting === 1 ? 'hasn’t' : 'haven’t'} synced yet`
  if (waiting && workout) return `${changes}, and your workout in progress is only on this phone.`
  if (waiting) return `${changes}: ${waiting === 1 ? 'it’s' : 'they’re'} only on this phone.`
  return 'Your workout in progress is only on this phone.'
}

