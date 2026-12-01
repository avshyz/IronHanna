import { motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import type { Nav } from '../App'
import { prettyName, PROGRAMS, TOTAL_WEEKS } from '../data'
import { Btn, Confetti, Screen } from '../components/UI'
import { actions, useStore, type SessionLog } from '../store'
import { fmtWeight } from '../lib/format'
import { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'
import { easeInOut, easeOut, springCelebrate, tf } from '../lib/motion'

function Trophy({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M17 6h3v1a4 4 0 0 1-4 4M7 6H4v1a4 4 0 0 0 4 4" />
    </svg>
  )
}

export function Finish({ nav, log, weekDone }: { nav: Nav; log: SessionLog; weekDone: boolean }) {
  const unit = useStore((s) => s.unit)
  const currentWeek = useStore((s) => s.week)
  const workout = PROGRAMS[log.program].weeks[log.week - 1][log.day]
  const prs = log.prs ?? []
  const hasPr = useRef(prs.length > 0)
  const [secondWave, setSecondWave] = useState(false)
  const weekTotal = PROGRAMS[log.program].weeks[log.week - 1].length
  hasPr.current = prs.length > 0

  // schedule once per mount; no "already played" guard — that plus the cleanup's clearTimeout meant any
  // re-run (StrictMode, or the log's PRs arriving a render later) cancelled the fanfare for good
  useEffect(() => {
    const t1 = setTimeout(() => {
      if (weekDone) sfx.weekFanfare()
      else sfx.fanfare()
      haptic('success')
    }, 250)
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
    <Screen modal title="">
      <Confetti />
      {/* finishing the week: a second, bigger burst when the chord lands */}
      {secondWave && <Confetti count={140} originY={0.22} />}
      <div className="spacer" style={{ minHeight: 0 }} />
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center', paddingTop: 8 }}>
        {weekDone ? <WeekBadge week={log.week} last={log.week >= TOTAL_WEEKS} /> : (
        <motion.div
          initial={{ opacity: 0, transform: tf(0, 0, 0.85, 0) }}
          animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}
          transition={{ ...springCelebrate, delay: 0.1 }}
          style={{ width: 112, height: 112, borderRadius: 99, background: 'var(--accent)', display: 'grid', placeItems: 'center', boxShadow: '0 0 80px rgba(212,255,58,.35)' }}
        >
          <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35, delay: 0.35, ease: easeOut }} />
          </svg>
        </motion.div>
        )}

        <motion.div initial={{ opacity: 0, transform: tf(0, 10, 1, 0) }} animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }} transition={{ duration: 0.4, ease: easeOut, delay: 0.4 }}>
          <h1 className="display h1" style={{ marginTop: 22 }}>
            {weekDone ? (log.week >= TOTAL_WEEKS ? 'Program complete!' : `Week ${log.week} complete!`) : 'Workout complete'}
          </h1>
          <div className="muted" style={{ marginTop: 6, fontSize: 15 }}>
            {weekDone ? `All ${weekTotal} workouts done · ${PROGRAMS[log.program].name}` : `${workout.title} · Week ${log.week} · ${PROGRAMS[log.program].name}`}
          </div>
        </motion.div>
      </div>

      {prs.length > 0 && (
        <motion.div
          initial={{ opacity: 0, transform: tf(0, 16, 0.96, 0) }}
          animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}
          transition={{ ...springCelebrate, delay: 1.2 }}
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
        transition={{ duration: 0.4, ease: easeOut, delay: weekDone ? 1.3 : 0.6 }}
      >
        {/* finishing a week: the next step is the main action, side by side with "not now" */}
        {canAdvance || (isLastWeek && weekDone && currentWeek === log.week) ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn
              className="btn btn-primary grow"
              hapticKind="heavy"
              onClick={() => {
                sfx.next()
                if (canAdvance) actions.setWeek(log.week + 1)
                else actions.restartProgram(log.program)
                nav.home()
              }}
            >
              {canAdvance ? `Start week ${log.week + 1}` : 'Run it again'}
            </Btn>
            <Btn className="btn btn-secondary grow" onClick={nav.home}>
              Not now
            </Btn>
          </div>
        ) : (
          <Btn className="btn btn-primary btn-block" onClick={nav.home}>
            Done
          </Btn>
        )}
        <Btn className="btn btn-ghost btn-block" onClick={() => nav.replace({ name: 'progress', program: log.program, tab: 'exercises', group: workout.title })}>
          View progress
        </Btn>
      </motion.div>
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
      initial={{ opacity: 0, transform: tf(0, 0, 0.9, 0) }}
      animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}
      transition={{ ...springCelebrate, delay: 0.05 }}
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
        initial={{ opacity: 0, filter: 'blur(6px)', transform: tf(0, 0, 0.8, 0) }}
        animate={{ transform: tf(0, 0, 1, 0), opacity: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
        transition={{ ...springCelebrate, delay: fillEnd + 0.05 }}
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
