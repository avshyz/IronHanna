import { AnimatePresence, motion, useIsPresent } from 'framer-motion'
import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Nav } from '../App'
import { estimateMinutes, PROGRAMS, prettyName, TOTAL_WEEKS, type ProgramId, type Workout } from '../data'
import { bodyFocusFor, IconChart, IconFire, IconHeart, IconCheck, IconSnowflake, IconChevron, IconClose, IconGear, IconList, IconNext, IconPlay } from '../components/Icons'
import { Btn, Confetti, NavCtx, Screen, Sheet, SwipeDismiss, Switch } from '../components/UI'
import { actions, lastProgram, useStore, type Session, type SessionLog } from '../store'
import { fmtDay, fmtDuration } from '../lib/format'

/** minutes since the running workout started */
const elapsed = (s: Session | null) => (s ? `${Math.max(0, Math.round((Date.now() - s.startedAt) / 60000))} min` : '')
import { sfx } from '../lib/sound'
import { haptic } from '../lib/haptics'
import { easeInOut, easeOut, moveUI, stagger, tf } from '../lib/motion'
import { useStartWorkout } from '../lib/useStartWorkout'
import { SwipeRow } from '../components/SwipeRow'
import { WorkoutPreviewSheet } from '../components/WorkoutPreview'
import { FreezeSplash } from '../components/FreezeSplash'
import { WeekRow, type WeekRowData } from '../components/WeekRow'
import { LogoMark } from '../components/Brand'
import { weeklyStreak, weekStart } from '../lib/streak'

// content cross-fades while the container's height morphs between the two sizes (one motion, not two)
const resetSwap = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.25, ease: easeOut, delay: 0.05 } },
  exit: { opacity: 0, transition: { duration: 0.15, ease: easeOut } },
}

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

/** Animates its height to fit whatever it holds. */
function MorphHeight({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const inner = useRef<HTMLDivElement>(null)
  const [h, setH] = useState<number | 'auto'>('auto')
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const ro = new ResizeObserver(() => setH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // also measure right after every render, so a content swap starts the morph on the same frame
  useLayoutEffect(() => {
    const el = inner.current
    if (el && el.offsetHeight !== h) setH(el.offsetHeight)
  })
  return (
    <motion.div className={className} style={{ ...style, overflow: 'hidden' }} initial={false} animate={{ height: h }} transition={{ duration: 0.32, ease: easeOut }}>
      <div ref={inner} style={{ position: 'relative' }}>
        {children}
      </div>
    </motion.div>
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

export function Home({ nav }: { nav: Nav }) {
  const program = useStore(lastProgram)
  const navTrans = useContext(NavCtx)
  // arriving from onboarding: onboarding dissolves first, then Home's sections fade up
  const [firstShow] = useState(() => !homeShownBefore || !!navTrans.fade)
  useEffect(() => {
    homeShownBefore = true
  }, [])
  const it = (i: number) => (firstShow ? item(i, navTrans.fade ? 0.22 : 0) : { initial: false as const })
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
  const [preview, setPreview] = useState<{ program: ProgramId; day: number; again?: boolean } | null>(null)
  const { choose, confirmSheet } = useStartWorkout(() => nav.go({ name: 'session' }))

  const days = program ? PROGRAMS[program].weeks[week - 1] : []
  const doneDays = (program && completed[program]?.[week]) || []
  const cycleStart = useStore((s) => s.cycleStart ?? {})
  // only this lap of each routine counts (after "Keep training", earlier laps don't fill the list)
  const cycleSessions = sessions.filter((s) => s.t >= (cycleStart[s.program] ?? 0))
  const rows = buildWeekRows(program, week, days, doneDays, cycleSessions, session)
  const weekDone = days.length > 0 && doneDays.length >= days.length
  const programDone = weekDone && week >= TOTAL_WEEKS
  // nudge when a week has dragged on: 7+ days since its first workout and still not finished
  const firstThisWeek = cycleSessions.filter((s) => s.program === program && s.week === week).reduce((m, s) => Math.min(m, s.t), Infinity)
  const daysIn = Number.isFinite(firstThisWeek) ? Math.floor((Date.now() - firstThisWeek) / 86_400_000) : 0
  const staleDays = !weekDone && week < TOTAL_WEEKS && daysIn >= 7 ? daysIn : null
  const sw = session ? PROGRAMS[session.program].weeks[session.week - 1][session.day] : null
  const sDone = session ? session.status.filter((x) => x === 'done').length : 0
  const mins = session ? Math.round((Date.now() - session.startedAt) / 60000) : 0
  const current = session && sw ? sw.exercises[session.current] : null
  const freezes = useStore((s) => s.freezes ?? [])
  const streak = program ? weeklyStreak(sessions, program, freezes) : null
  const [freezeAsk, setFreezeAsk] = useState(false)
  const [nudgeClosed, setNudgeClosed] = useState(false)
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
                      {sDone}/{sw.exercises.length} done{current ? ` · ${prettyName(current.name)}` : ''}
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
                key={`${week}-${weekDone}`}
                initial={{ opacity: 0, transform: 'translate3d(0, 12px, 0)' }}
                animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)', transition: { duration: 0.35, ease: easeOut } }}
                exit={{ opacity: 0, transform: 'translate3d(0, -12px, 0)', transition: { duration: 0.18, ease: easeOut } }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <WeekRing done={doneDays.length} total={days.length} draw={firstShow} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="display h2">
                      {programDone ? 'Program complete' : weekDone ? `Week ${week} complete` : `Week ${week}`}
                    </div>
                    <StreakLine streak={streak} />
                  </div>
                </div>

                {weekDone && !programDone && (
                  <Btn
                    className="btn btn-primary btn-block"
                    style={{ marginTop: 16 }}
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
                )}

                {programDone && program && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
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
                )}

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
              {rows.map((r) => {
                const open = () => {
                  haptic('select')
                  if (r.state === 'active') nav.go({ name: 'session' })
                  else choose(r.program, r.day)
                }
                // done workouts: swipe left to delete a faulty log
                const peek = { label: 'Exercises', icon: <IconList size={18} />, tone: 'accent' as const, onPress: () => setPreview({ program: r.program, day: r.day, again: !!r.log }) }
                // done: swipe left for Exercises + Delete, right for Exercises
                if (r.log)
                  return (
                    <SwipeRow
                      key={r.key}
                      onTap={open}
                      leading={peek}
                      trailing={peek}
                      onDelete={() => setPendingDelete(r.log!)}
                    >
                      <WeekRow row={r} />
                    </SwipeRow>
                  )
                // not done yet: swipe either way to look at its exercises before starting
                if (r.state === 'todo' || r.state === 'next') {
                  return (
                    <SwipeRow key={r.key} onTap={open} leading={peek} trailing={peek}>
                      <WeekRow row={r} />
                    </SwipeRow>
                  )
                }
                // in progress: Exercises either way, Discard on the left swipe
                if (r.state === 'active')
                  return (
                    <SwipeRow
                      key={r.key}
                      onTap={open}
                      leading={peek}
                      trailing={[peek, { label: 'Discard', icon: <IconClose size={16} />, tone: 'danger', onPress: () => setConfirmDiscard(true) }]}
                    >
                      <WeekRow row={r} />
                    </SwipeRow>
                  )
                return <WeekRow key={r.key} row={r} onClick={open} />
              })}
            </AnimatePresence>
          </div>
        </motion.div>
      )}

      <div className="spacer" style={{ minHeight: 24 }} />

      {/* bottom banners, right above the actions — one at a time: a streak in danger beats the next-week nudge */}
      <AnimatePresence initial={false}>
        {streak?.inDanger && (
          <motion.div
            key="danger"
            className="nudge danger"
            initial={{ opacity: 0, height: 0, marginBottom: 0 }}
            animate={{ opacity: 1, height: 'auto', marginBottom: 12 }}
            exit={{ opacity: 0, height: 0, marginBottom: 0, transition: { duration: 0.22, ease: easeOut } }}
            transition={{ duration: 0.28, ease: easeOut }}
          >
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
          </motion.div>
        )}
        {!streak?.inDanger && staleDays != null && !nudgeClosed && (
          // the slot collapses in height; the card inside can be swiped off sideways to dismiss it
          <motion.div
            key="nudge"
            className="nudge-slot"
            initial={{ opacity: 0, height: 0, marginBottom: 0 }}
            animate={{ opacity: 1, height: 'auto', marginBottom: 12 }}
            exit={{ opacity: 0, height: 0, marginBottom: 0, transition: { duration: 0.22, ease: easeOut } }}
            transition={{ duration: 0.28, ease: easeOut }}
          >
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
          </motion.div>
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
      <Sheet open={freezeAsk} onClose={() => setFreezeAsk(false)}>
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
      </Sheet>
      <WorkoutPreviewSheet target={preview} week={week} onClose={() => setPreview(null)} onStart={choose} />

      {/* delete a logged workout — always confirm */}
      <Sheet open={pendingDelete != null} onClose={() => setPendingDelete(null)}>
        <div className="stack gap-8">
          <div className="list center" style={{ padding: 16 }}>
            <div style={{ fontSize: 17, fontWeight: 600 }}>
              Delete {pendingDelete ? PROGRAMS[pendingDelete.program].weeks[pendingDelete.week - 1][pendingDelete.day].title : ''}?
            </div>
            <div className="footnote" style={{ marginTop: 6, fontSize: 14 }}>
              Are you sure? Its lifts are removed from your graphs and it’s no longer marked done. This can’t be undone.
            </div>
          </div>
          <Btn
            className="btn btn-danger btn-block"
            hapticKind="warning"
            onClick={() => {
              sfx.skip()
              if (pendingDelete) actions.deleteSession(pendingDelete)
              setPendingDelete(null)
            }}
          >
            Delete Workout
          </Btn>
          <Btn className="btn btn-secondary btn-block" onClick={() => setPendingDelete(null)}>
            Cancel
          </Btn>
        </div>
      </Sheet>

      {/* discard confirm — iOS action sheet */}
      <Sheet open={confirmDiscard} onClose={() => setConfirmDiscard(false)}>
        <div className="stack gap-8">
          <div className="list center" style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>Discard this workout?</div>
            <div className="footnote" style={{ marginTop: 4 }}>
              Finished exercises stay in your progress history, but the workout won’t be marked done.
            </div>
          </div>
          <Btn
            className="btn btn-block btn-danger"
            hapticKind="warning"
            onClick={() => {
              sfx.skip()
              actions.discardSession()
              setConfirmDiscard(false)
            }}
          >
            Discard Workout
          </Btn>
          <Btn className="btn btn-secondary btn-block" onClick={() => setConfirmDiscard(false)}>
            Cancel
          </Btn>
        </div>
      </Sheet>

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
      sub: done ? (first ? `${fmtDay(first.t)} · ${fmtDuration(first.durationSec)}` : 'Done') : active ? `In progress · ${elapsed(session)}` : `${d.exercises.length} exercises · ~${estimateMinutes(d)} min`,
      skipped: done ? first?.skipped : undefined,
      log: done ? first : undefined,
      focus: bodyFocusFor(d.title),
    }]
  })
  for (const s of extras) {
    const w = PROGRAMS[s.program].weeks[s.week - 1][s.day]
    rows.push({
      key: `extra-${s.t}`,
      program: s.program,
      day: s.day,
      title: w.title,
      routine: s.program !== program ? PROGRAMS[s.program].name : s.week !== week ? `Week ${s.week}` : undefined,
      state: 'done',
      sub: `${fmtDay(s.t)} · ${fmtDuration(s.durationSec)}`,
      skipped: s.skipped,
      log: s,
      focus: bodyFocusFor(w.title),
    })
  }
  // a running workout that isn't already one of the path rows above (a redo, or another routine)
  if (session && session.week === week && !rows.some((r) => r.state === 'active')) {
    const w = PROGRAMS[session.program].weeks[session.week - 1][session.day]
    rows.push({
      key: 'active',
      program: session.program,
      day: session.day,
      title: w.title,
      routine: session.program !== program ? PROGRAMS[session.program].name : undefined,
      state: 'active',
      sub: `In progress · ${elapsed(session)}`,
      focus: bodyFocusFor(w.title),
    })
  }
  return rows
}


function ActionTile({ icon, title, sub, primary, onClick }: { icon: React.ReactNode; title: string; sub: string; primary?: boolean; onClick: () => void }) {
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
        background: primary ? 'var(--accent)' : 'var(--surface)',
        color: primary ? 'var(--accent-ink)' : 'var(--text)',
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
          background: primary ? 'var(--accent-ink)' : 'var(--accent-soft)',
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

function WeekRing({ done, total, draw }: { done: number; total: number; draw: boolean }) {
  const r = 26
  const c = 2 * Math.PI * r
  const frac = total ? done / total : 0
  return (
    <div style={{ position: 'relative', width: 68, height: 68, flex: 'none' }}>
      <svg viewBox="0 0 64 64" width="68" height="68" style={{ transform: 'rotate(-90deg)' }}>
        <circle cx="32" cy="32" r={r} fill="none" stroke="var(--accent-soft)" strokeWidth="7" />
        {frac > 0 && (
          <motion.circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={c}
            initial={draw ? { strokeDashoffset: c } : false}
            animate={{ strokeDashoffset: c * (1 - frac) }}
            transition={{ duration: 0.5, ease: easeOut, delay: draw ? 0.15 : 0 }}
          />
        )}
      </svg>
      <div className="num" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 17 }}>
        {done}/{total}
      </div>
    </div>
  )
}

function SettingsSheet({ open, onClose, nav }: { open: boolean; onClose: () => void; nav: Nav }) {
  const unit = useStore((s) => s.unit)
  const sound = useStore((s) => s.sound)
  const path = useStore((s) => s.program)
  const week = useStore((s) => s.week)
  const [confirmReset, setConfirmReset] = useState(false)
  return (
    <Sheet
      open={open}
      onClose={() => {
        setConfirmReset(false)
        onClose()
      }}
    >
      <div className="sheet-title">Settings</div>

      <div className="list-header">Units</div>
      <div className="list" style={{ padding: 12 }}>
        <Segmented
          id="unit"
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

      {/* the button folds into the confirm panel: old one collapses/fades, new one opens/fades in */}
      <MorphHeight className="list" style={{ marginTop: 24 }}>
        <AnimatePresence initial={false} mode="popLayout">
        {!confirmReset ? (
          <motion.div key="reset" {...resetSwap}>
            <button className="cell" style={{ justifyContent: 'center', color: 'var(--danger)', width: '100%' }} onClick={() => { haptic('warning'); setConfirmReset(true) }}>
              Reset All Data
            </button>
          </motion.div>
        ) : (
          <motion.div key="confirm" {...resetSwap}>
          <div style={{ padding: 14 }} className="stack gap-12">
            <div className="footnote center">Deletes weights, history and progress on this device. This can’t be undone.</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Btn className="btn btn-secondary grow" onClick={() => setConfirmReset(false)}>
                Cancel
              </Btn>
              <Btn
                className="btn btn-danger grow"
                hapticKind="warning"
                onClick={() => {
                  actions.resetAll()
                  setConfirmReset(false)
                  onClose()
                }}
              >
                Delete
              </Btn>
            </div>
          </div>
          </motion.div>
        )}
        </AnimatePresence>
      </MorphHeight>
    </Sheet>
  )
}

export function Segmented({ options, value, onChange }: { id: string; options: [string, string][]; value: string; onChange: (v: string) => void }) {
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
