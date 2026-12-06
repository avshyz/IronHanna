import { useAccount } from '../lib/account'
import { AnimatePresence, motion, useIsPresent } from 'framer-motion'
import { useContext, useEffect, useRef, useState } from 'react'
import type { Nav } from '../App'
import { PROGRAMS, prettyName, routineName, TOTAL_WEEKS, type ProgramId, type Workout } from '../data'
import { bodyFocusFor, IconChart, IconFire, IconHeart, IconCheck, IconSnowflake, IconChevron, IconClose, IconGear, IconList, IconNext, IconPlay } from '../components/Icons'
import { AppSheet } from '../components/SilkSheet'
import { Btn, Collapse, Confetti, MorphHeight, NavCtx, Screen, SwipeDismiss, Switch } from '../components/UI'
import { ConfirmSheet, DeleteWorkoutSheet } from '../components/ConfirmSheet'
import { actions, doneAs, lastProgram, programWorkout, sessionExercises, useStore, weekDoneCount, type Session, type SessionLog } from '../store'
import { fmtDay, fmtDuration } from '../lib/format'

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
import { WeekRing } from '../components/WeekRing'
import { weeklyStreak, weekStart } from '../lib/streak'

// the top slot's two cards (running workout ⇄ week/streak) cross-fade in place
const slotSwap = {
  initial: { opacity: 0, transform: 'scale(0.97)' },
  animate: { opacity: 1, transform: 'scale(1)', transition: { duration: 0.32, ease: easeOut } },
  exit: { opacity: 0, transform: 'scale(0.97)', transition: { duration: 0.2, ease: easeOut } },
}

function StreakLine({ streak }: { streak: ReturnType<typeof weeklyStreak> | null }) {
  if (!streak) return null
  const { weeks } = streak
  return (
    <>
      <div className="footnote" style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 5, color: weeks > 0 ? 'var(--skip)' : undefined }}>
        <span style={{ display: 'inline-flex', opacity: weeks > 0 ? 1 : 0.6 }}>
          <IconFire size={15} />
        </span>
        <span style={{ minWidth: 0, fontWeight: weeks > 0 ? 600 : undefined }}>
          {weeks > 0 ? `${weeks} week${weeks === 1 ? '' : 's'} in a row!` : streak.needed > 0 ? `${streak.needed} more workout${streak.needed === 1 ? '' : 's'} to light your streak` : 'Streak lit — see you next week'}
          {streak.thisWeekFrozen && <span style={{ color: 'var(--swap)', fontWeight: 500 }}> · frozen this week</span>}
        </span>
      </div>
    </>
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


// Home is seen every app open: one quick, staggered fade-up, nothing that loops
// Home is remounted every time you navigate back to it; its entrance only plays the first time per launch
let homeShownBefore = false

const item = (i: number, base = 0) => ({
  // transform strings → Motion runs these on the compositor (WAAPI), not the JS frame loop
  initial: { opacity: 0, transform: 'translate3d(0, 8px, 0)' },
  animate: { opacity: 1, transform: 'translate3d(0, 0px, 0)' },
  transition: { duration: 0.35, ease: easeOut, delay: base + stagger(i) },
})

/** the dragged-on-week nudge was dismissed since the app opened */
let nudgeDismissed = false

/** the swipe hint has played since the app opened (it plays once per launch until you've swiped) */
let swipePeekShown = false

/** what the week ring last showed (which week of which lap, and how many done), so coming back to Home after
 * a workout it can fill up from there */
let ringShown: { key: string; done: number } | null = null
/** coming back to a changed ring: the screen you were on slides away first, then a beat, then it fills */
const RING_WAIT = 0.75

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
  const totalSessions = sessions.length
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
  const weekDone = !!program && doneCount >= days.length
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
  // nudge when a week has dragged on: 7+ days since its first workout and still not finished
  const firstThisWeek = cycleSessions.filter((s) => s.program === program && s.week === week).reduce((m, s) => Math.min(m, s.t), Infinity)
  const daysIn = Number.isFinite(firstThisWeek) ? Math.floor((Date.now() - firstThisWeek) / 86_400_000) : 0
  const staleDays = !weekDone && week < TOTAL_WEEKS && daysIn >= 7 ? daysIn : null
  const sw = session ? programWorkout(session) : null
  const sDone = session ? session.status.filter((x) => x === 'done').length : 0
  const mins = session ? Math.round((Date.now() - session.startedAt) / 60000) : 0
  // the exercise you're on, as you're doing it (a swap shows as the swap)
  const current = session ? doneAs(session, sessionExercises(session)[session.current]?.name ?? '', session.current) : null
  const freezes = useStore((s) => s.freezes ?? [])
  const streak = program ? weeklyStreak(sessions, program, freezes) : null
  const [freezeAsk, setFreezeAsk] = useState(false)
  // a dismissed nudge stays away while the app is open (Home remounts on every return); it's back next launch
  const [nudgeClosed, setNudgeClosedState] = useState(() => nudgeDismissed)
  const setNudgeClosed = (v: boolean) => {
    nudgeDismissed = v
    setNudgeClosedState(v)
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, position: 'relative' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, opacity: 0.6 }}>{mins < 1 ? 'Just started' : `Started ${mins} min ago`}</div>
                    <div className="display h2" style={{ marginTop: 2 }}>
                      {sw.title}
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 500, marginTop: 4, opacity: 0.75, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {sDone}/{session.status.length} done{current ? ` · ${prettyName(current)}` : ''}
                    </div>
                  </div>
                  <span style={{ width: 50, height: 50, borderRadius: 99, background: 'var(--accent-ink)', color: 'var(--accent)', display: 'grid', placeItems: 'center', flex: 'none' }}>
                    <IconPlay size={22} />
                  </span>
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
        ) : (
          <motion.div key="week" {...slotSwap} className="card" style={{ padding: 18, overflow: 'hidden' }}>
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
                    <StreakLine streak={streak} />
                  </div>
                </div>

                {/* the next step opens up under the card once the ring has filled */}
                <AnimatePresence initial={false}>
                {shownDone && !programDone && (
                  <Collapse key="next-week">
                  <div style={{ paddingTop: 16 }}>
                  <Btn
                    className="btn btn-primary btn-block"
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
                  </Collapse>
                )}

                {programDone && program && (
                  <Collapse key="program-done">
                  <div style={{ display: 'flex', gap: 8, paddingTop: 16 }}>
                    <Btn
                      className="btn btn-primary grow"
                      hapticKind="success"
                      onClick={() => {
                        sfx.next()
                        // no week after the last one: stay on it and do its workouts again
                        actions.keepTraining(program)
                      }}
                    >
                      Keep training
                    </Btn>
                    <Btn className="btn btn-secondary grow" onClick={() => nav.go({ name: 'setup', mode: 'path' })}>
                      Switch path
                    </Btn>
                  </div>
                  </Collapse>
                )}
                </AnimatePresence>
              </motion.div>
            </AnimatePresence>
          </motion.div>
        )}
        </AnimatePresence>
      </MorphHeight>
      </motion.div>

      {/* this week: your path's workouts in order, then anything extra you did (redos, other routines) */}
      {program && (
        <motion.div {...it(2)}>
          <div className="list-header">This week</div>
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
      )}

      <div className="spacer" style={{ minHeight: 24 }} />

      {/* bottom banners, right above the actions — one at a time: a streak in danger beats the next-week nudge */}
      <AnimatePresence initial={false}>
        {streak?.inDanger && (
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
        {!streak?.inDanger && staleDays != null && !nudgeClosed && (
          // the slot collapses in height, clipped top and bottom only: the card inside can still be swiped off sideways
          <Collapse key="nudge" style={{ overflowX: 'visible', overflowY: 'clip' }}>
          <div style={{ paddingBottom: 12 }}>
            <SwipeDismiss className="nudge" onDismiss={() => setNudgeClosed(true)}>
            <div className="nudge-text">
              <div className="nudge-title">{staleDays} days on week {week}</div>
              <div className="nudge-sub">Ready to move on?</div>
            </div>
            <Btn
              className="nudge-go"
              hapticKind="select"
              onClick={() => {
                sfx.next()
                actions.setWeek(week + 1)
              }}
            >
              Week {week + 1} <IconNext size={14} />
            </Btn>
            <button
              className="nudge-close"
              aria-label="Dismiss"
              onClick={() => {
                haptic('tap')
                setNudgeClosed(true)
              }}
            >
              <IconClose size={13} />
            </button>
            </SwipeDismiss>
          </div>
          </Collapse>
        )}
      </AnimatePresence>
      <div className="tile-grid">
        <motion.div {...it(3)}>
          <ActionTile icon={<IconList size={22} />} title="All workouts" sub="Other weeks & routines" onClick={() => nav.go({ name: 'picker' })} />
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
              if (streak) {
                actions.freezeWeek(streak.thisWeek)
                setFreezeSplash(streak.weeks)
              }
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
      <WorkoutSheet open={!!preview} onClose={() => setPreview(null)} source={previewSource} />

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
  // "This week" is the calendar week (Mon–Sun): what you did since Monday, plus what's left of your
  // current program week. You set the program's pace; the list just shows this week's training.
  const since = weekStart(Date.now())
  const thisWeek = sessions.filter((s) => s.t >= since).sort((a, b) => a.t - b.t)
  const firstOf = new Map<number, SessionLog>()
  const extras: SessionLog[] = []
  for (const s of thisWeek) {
    if (s.program === program && s.week === week && !firstOf.has(s.day)) firstOf.set(s.day, s)
    else extras.push(s)
  }
  const activeHere = (p: ProgramId, d: number) => !!session && session.program === p && session.week === week && session.day === d
  const nextDay = session ? -1 : days.findIndex((_, i) => !doneDays.includes(i))

  const rows: WeekRowData[] = days.flatMap((d, i): WeekRowData[] => {
    const done = doneDays.includes(i)
    const first = firstOf.get(i)
    // done in an earlier calendar week: it counts in the ring, but it isn't this week's training
    if (done && !first) return []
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
      key: `extra-${s.t}`,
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

function SettingsSheet({ open, onClose, nav }: { open: boolean; onClose: () => void; nav: Nav }) {
  const unit = useStore((s) => s.unit)
  const sound = useStore((s) => s.sound)
  const keepAwake = useStore((s) => !!s.keepAwake)
  const path = useStore((s) => s.program)
  const week = useStore((s) => s.week)
  const account = useAccount()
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
        <button
          className="cell"
          onClick={() => {
            haptic('tap')
            onClose()
            nav.go({ name: 'setup', mode: 'path' })
          }}
        >
          <div className="grow cell-title">Switch path</div>
          <span className="cell-value">{path ? PROGRAMS[path].name : ''}</span>
          <span className="cell-chevron">
            <IconChevron size={18} />
          </span>
        </button>
        <button
          className="cell"
          onClick={() => {
            haptic('tap')
            onClose()
            nav.go({ name: 'setup', mode: 'week' })
          }}
        >
          <div className="grow cell-title">Change week</div>
          <span className="cell-value">Week {week}</span>
          <span className="cell-chevron">
            <IconChevron size={18} />
          </span>
        </button>
      </div>

      <div className="list-header">Account</div>
      <div className="list">
        <div className="cell">
          <div className="grow cell-title">Signed in as</div>
          <span className="cell-value" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{account.email}</span>
        </div>
        <button
          className="cell"
          style={{ justifyContent: 'center', color: 'var(--accent)', width: '100%' }}
          onClick={() => {
            haptic('tap')
            onClose()
            // (the sign-in screen takes over once the sheet has gone; workouts stay on the phone)
            void account.signOut()
          }}
        >
          Sign Out
        </button>
      </div>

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
