import { motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import type { Nav } from '../App'
import { prettyName, PROGRAMS, routineName, TOTAL_WEEKS } from '../data'
import { Btn, Confetti, Screen } from '../components/UI'
import { StreakSplash } from '../components/StreakSplash'
import { actions, programWorkout, useStore, type SessionLog } from '../store'
import { fmtWeight } from '../lib/format'
import { debug } from '../lib/debug'
import { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'
import { easeInOut, easeOut, popIn, tf } from '../lib/motion'
import { weeklyStreak } from '../lib/streak'

/**
 * This screen does not slide in: the workout dissolves away (≈0.25s) and the hero — the check, the week ring,
 * the trophy — grows and fades in on black. It starts as that dissolve is finishing, and everything else on
 * the screen follows it.
 */
const ARRIVED = 0.15

function Trophy({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M17 6h3v1a4 4 0 0 1-4 4M7 6H4v1a4 4 0 0 0 4 4" />
    </svg>
  )
}

export function Finish({
  nav,
  log,
  weekDone,
  streakUp: streakUpOverride,
}: {
  nav: Nav
  log: SessionLog
  weekDone: boolean
  /** for Storybook: say whether this workout earned the streak instead of working it out from the log */
  streakUp?: { from: number; to: number } | null
}) {
  const unit = useStore((s) => s.unit)
  const currentWeek = useStore((s) => s.week)
  const sessions = useStore((s) => s.sessions)
  const freezes = useStore((s) => s.freezes)
  const path = useStore((s) => s.program) ?? (log.program === 'custom' ? 'fullbody' : log.program)
  // Did this workout light the calendar week's streak (the week just reached the path's workouts)?
  // Worked out once, when the screen opens.
  const [streakUp] = useState(() => {
    if (streakUpOverride !== undefined) return streakUpOverride
    const after = weeklyStreak(sessions, path, freezes ?? [], log.t)
    const before = weeklyStreak(sessions.filter((s) => s.t !== log.t), path, freezes ?? [], log.t)
    return !before.thisWeekHit && after.thisWeekHit ? { from: before.weeks, to: after.weeks } : null
  })
  // leaving this screen: if the streak was earned, its splash plays first (once), then we go
  const [afterSplash, setAfterSplash] = useState<null | (() => void)>(null)
  const splashSeen = useRef(false)
  const leave = (go: () => void) => {
    if (!streakUp || splashSeen.current) return go()
    splashSeen.current = true
    setAfterSplash(() => go)
  }
  const workout = programWorkout(log)
  const prs = log.prs ?? []
  const hasPr = useRef(prs.length > 0)
  const [secondWave, setSecondWave] = useState(false)
  // The confetti bursts out of the hero (the check circle, or the week ring) at the moment it pops in:
  // `burst` is how far down the screen its centre sits (0–1), set when it is time to fire.
  const hero = useRef<HTMLDivElement>(null)
  const [burst, setBurst] = useState<number | null>(null)
  useEffect(() => {
    const t = setTimeout(
      () => {
        const el = hero.current
        const screen = el?.closest('.screen')
        if (!el || !screen) return setBurst(0.3)
        // measured against the screen itself, so it is right even while the screen is still sliding in
        const r = el.getBoundingClientRect()
        const s = screen.getBoundingClientRect()
        setBurst((r.top + r.height / 2 - s.top) / s.height)
      },
      ARRIVED * 1000 * debug.slow,
    )
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const weekTotal = log.program === 'custom' ? 0 : PROGRAMS[log.program].weeks[log.week - 1].length
  hasPr.current = prs.length > 0

  // schedule once per mount; no "already played" guard — that plus the cleanup's clearTimeout meant any
  // re-run (StrictMode, or the log's PRs arriving a render later) cancelled the fanfare for good
  useEffect(() => {
    const t1 = setTimeout(() => {
      if (weekDone) sfx.weekFanfare()
      else sfx.fanfare()
      haptic('success')
      // the plain fanfare starts with the check's pop; the week one keeps its own timing with the ring
    }, weekDone ? 250 : (ARRIVED + 0.08) * 1000)
    // the week fanfare's big chord lands ~0.9s in: second confetti wave + a heavy haptic with it
    const t3 = weekDone
      ? setTimeout(() => {
          setSecondWave(true)
          haptic('heavy')
        }, 250 + 920)
      : undefined
    const t2 = setTimeout(() => {
      if (!hasPr.current) return
      sfx.pr()
      haptic('heavy')
    }, weekDone ? 2500 : 1500)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
      if (t3) clearTimeout(t3)
    }
  }, [])

  const isLastWeek = log.week >= TOTAL_WEEKS
  const canAdvance = weekDone && !isLastWeek && currentWeek === log.week

  return (
    <Screen modal still title="">
      {burst != null && <Confetti originY={burst} />}
      {/* finishing the week: a second, bigger burst when the chord lands */}
      {secondWave && <Confetti count={140} originY={burst ?? 0.3} />}
      <div className="spacer" style={{ minHeight: 0 }} />
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center', paddingTop: 8 }}>
        <div ref={hero}>
        {weekDone ? <WeekBadge week={log.week} last={log.week >= TOTAL_WEEKS} /> : (
        // grows in from half size (a little past full, then settles) while it fades in
        <motion.div
          initial={{ opacity: 0, transform: tf(0, 0, 0.5, 0) }}
          animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}
          transition={{ transform: { ...popIn, duration: 0.6, delay: ARRIVED }, opacity: { duration: 0.3, ease: easeOut, delay: ARRIVED } }}
          style={{ width: 112, height: 112, borderRadius: 99, background: 'var(--accent)', display: 'grid', placeItems: 'center', boxShadow: '0 0 80px rgba(212,255,58,.35)' }}
        >
          <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35, delay: ARRIVED + 0.28, ease: easeOut }} />
          </svg>
        </motion.div>
        )}
        </div>

        <motion.div initial={{ opacity: 0, transform: tf(0, 10, 1, 0) }} animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }} transition={{ duration: 0.4, ease: easeOut, delay: weekDone ? 0.4 : ARRIVED + 0.3 }}>
          <h1 className="display h1" style={{ marginTop: 22 }}>
            {/* the ring above already says which week — the headline says what happened, the line under it which path */}
            {weekDone ? (log.week >= TOTAL_WEEKS ? 'Program complete!' : `All ${weekTotal} workouts done!`) : 'Workout complete'}
          </h1>
          <div className="muted" style={{ marginTop: 6, fontSize: 15 }}>
            {weekDone
              ? log.week >= TOTAL_WEEKS
                ? `All ${TOTAL_WEEKS} weeks done · ${routineName(log.program)}`
                : routineName(log.program)
              : workout.title}
          </div>
        </motion.div>
      </div>

      {prs.length > 0 && (
        <motion.div
          initial={{ opacity: 0, transform: tf(0, 16, 0.96, 0) }}
          animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}
          transition={{ ...popIn, delay: 1.2 }}
          className="card"
          style={{ marginTop: 24, background: 'linear-gradient(135deg, rgba(255,214,10,.2), rgba(255,159,10,.12))', boxShadow: 'inset 0 0 0 1px rgba(255,214,10,.35)' }}
        >
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <motion.span
              style={{ color: '#ffd60a', flex: 'none' }}
              animate={{ transform: [tf(0, 0, 1, 0), tf(0, 0, 1, -14), tf(0, 0, 1, 12), tf(0, 0, 1, -8), tf(0, 0, 1, 0)] }}
              transition={{ delay: 1.4, duration: 0.6, ease: easeOut }}
            >
              <Trophy size={22} />
            </motion.span>
            <span style={{ fontSize: 17, fontWeight: 700 }}>You broke {prs.length === 1 ? 'a record' : `${prs.length} records`}!</span>
          </div>
          <div className="stack gap-8" style={{ marginTop: 12, paddingLeft: 32 }}>
            {prs.map((p) => (
              <div key={p.ex} style={{ fontSize: 16 }}>
                {prettyName(p.ex)} —{' '}
                <strong className="rounded" style={{ color: '#ffd60a' }}>
                  {fmtWeight(p.weight)}
                  {unit}!
                </strong>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {weekDone && currentWeek !== log.week && (
        <div className="center" style={{ marginTop: 14, fontWeight: 600 }}>
          You’re on week {currentWeek} now 💪
        </div>
      )}

      <div className="spacer" />
      <motion.div
        className="stack gap-8"
        style={{ marginTop: 24 }}
        initial={{ opacity: 0, transform: tf(0, 10, 1, 0) }}
        animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}
        transition={{ duration: 0.4, ease: easeOut, delay: weekDone ? 1.3 : ARRIVED + 0.5 }}
      >
        {/* finishing a week: the next step is the main action, side by side with "not now" */}
        {canAdvance || (isLastWeek && weekDone && currentWeek === log.week) ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn
              className="btn btn-primary grow"
              hapticKind="heavy"
              onClick={() => {
                sfx.next()
                // after the last week there is no next one: stay on it and do its workouts again
                if (canAdvance) actions.setWeek(log.week + 1)
                else if (log.program !== 'custom') actions.keepTraining(log.program)
                leave(nav.home)
              }}
            >
              {canAdvance ? `Start week ${log.week + 1}` : 'Keep training'}
            </Btn>
            <Btn className="btn btn-secondary grow" onClick={() => leave(nav.home)}>
              Not now
            </Btn>
          </div>
        ) : (
          <Btn className="btn btn-primary btn-block" onClick={() => leave(nav.home)}>
            Done
          </Btn>
        )}
        <Btn className="btn btn-ghost btn-block" onClick={() => leave(() => nav.replace({ name: 'progress', program: log.program === 'custom' ? path : log.program, tab: 'exercises', group: workout.title }))}>
          View progress
        </Btn>
      </motion.div>
      {afterSplash && streakUp && <StreakSplash from={streakUp.from} to={streakUp.to} onDone={afterSplash} />}
    </Screen>
  )
}

/**
 * Week-complete hero: a thick ring draws all the way round, then glows and the week number pops in the
 * middle — bigger than the workout check, so finishing a week feels like more.
 */
function WeekBadge({ week, last }: { week: number; last: boolean }) {
  const size = 132
  const r = 56
  const c = size / 2
  const fillEnd = 1.0 // the ring finishes drawing as the fanfare's chord lands
  return (
    <motion.div
      style={{ position: 'relative', width: size, height: size, display: 'grid', placeItems: 'center' }}
      // same entrance as the workout check: grows in from half size (a little past full) while it fades in
      initial={{ opacity: 0, transform: tf(0, 0, 0.5, 0) }}
      animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}
      transition={{ transform: { ...popIn, duration: 0.6, delay: ARRIVED }, opacity: { duration: 0.3, ease: easeOut, delay: ARRIVED } }}
    >
      {/* glow that blooms once the ring is full */}
      <motion.div
        aria-hidden
        style={{ position: 'absolute', inset: 6, borderRadius: 99, background: 'var(--accent)', filter: 'blur(28px)' }}
        initial={{ opacity: 0, transform: tf(0, 0, 0.6, 0) }}
        animate={{ opacity: [0, 0.55, 0.3], transform: [tf(0, 0, 0.6, 0), tf(0, 0, 1.15, 0), tf(0, 0, 1, 0)] }}
        transition={{ delay: fillEnd, duration: 0.9, ease: easeOut }}
      />
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
        <circle cx={c} cy={c} r={r} stroke="var(--surface-3)" strokeWidth={14} fill="none" />
        <motion.circle
          cx={c}
          cy={c}
          r={r}
          stroke="var(--accent)"
          strokeWidth={14}
          strokeLinecap="round"
          fill="none"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ delay: 0.2, duration: fillEnd - 0.2, ease: easeInOut }}
        />
      </svg>
      <motion.div
        style={{ position: 'relative', textAlign: 'center', lineHeight: 1 }}
        initial={{ opacity: 0, transform: tf(0, 0, 0.8, 0) }}
        animate={{ transform: tf(0, 0, 1, 0), opacity: 1 }}
        transition={{ ...popIn, delay: fillEnd + 0.05 }}
      >
        {last ? (
          <span style={{ color: '#ffd60a' }}>
            <Trophy size={52} />
          </span>
        ) : (
          <>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--muted)' }}>WEEK</div>
            <div className="rounded" style={{ fontSize: 48, fontWeight: 800, color: 'var(--accent)', marginTop: 2 }}>
              {week}
            </div>
          </>
        )}
      </motion.div>
    </motion.div>
  )
}
