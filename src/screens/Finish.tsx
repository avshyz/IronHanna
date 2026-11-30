import { motion } from 'framer-motion'
import { useEffect, useRef } from 'react'
import type { Nav } from '../App'
import { prettyName, PROGRAMS, TOTAL_WEEKS } from '../data'
import { Btn, Confetti, Screen } from '../components/UI'
import { actions, useStore, type SessionLog } from '../store'
import { fmtWeight } from '../lib/format'
import { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'
import { easeOut, springCelebrate } from '../lib/motion'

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
  hasPr.current = prs.length > 0

  // schedule once per mount; no "already played" guard — that plus the cleanup's clearTimeout meant any
  // re-run (StrictMode, or the log's PRs arriving a render later) cancelled the fanfare for good
  useEffect(() => {
    const t1 = setTimeout(() => {
      sfx.fanfare()
      haptic('success')
    }, 250)
    const t2 = setTimeout(() => {
      if (!hasPr.current) return
      sfx.pr()
      haptic('heavy')
    }, 1500)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [])

  const isLastWeek = log.week >= TOTAL_WEEKS
  const canAdvance = weekDone && !isLastWeek && currentWeek === log.week

  return (
    <Screen modal title="">
      <Confetti />
      <div className="spacer" style={{ minHeight: 0 }} />
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center', paddingTop: 8 }}>
        <motion.div
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ ...springCelebrate, delay: 0.1 }}
          style={{ width: 112, height: 112, borderRadius: 99, background: 'var(--accent)', display: 'grid', placeItems: 'center', boxShadow: '0 0 80px rgba(212,255,58,.35)' }}
        >
          <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35, delay: 0.35, ease: easeOut }} />
          </svg>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: easeOut, delay: 0.4 }}>
          <h1 className="display h1" style={{ marginTop: 22 }}>
            Workout complete
          </h1>
          <div className="muted" style={{ marginTop: 6, fontSize: 15 }}>
            {workout.title} · Week {log.week} · {PROGRAMS[log.program].name}
          </div>
        </motion.div>
      </div>

      {prs.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ ...springCelebrate, delay: 1.2 }}
          className="card"
          style={{ marginTop: 24, background: 'linear-gradient(135deg, rgba(255,214,10,.2), rgba(255,159,10,.12))', boxShadow: 'inset 0 0 0 1px rgba(255,214,10,.35)' }}
        >
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <motion.span
              style={{ color: '#ffd60a', flex: 'none' }}
              animate={{ rotate: [0, -14, 12, -8, 0] }}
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

      {weekDone && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: easeOut, delay: 0.9 }}
          className="card"
          style={{ marginTop: 16, background: 'var(--accent-soft)', boxShadow: 'inset 0 0 0 1px rgba(212,255,58,.3)' }}
        >
          <div style={{ fontWeight: 700, color: 'var(--accent)' }}>{isLastWeek ? 'Program complete!' : `Week ${log.week} complete`}</div>
          <div className="footnote" style={{ marginTop: 4 }}>
            {isLastWeek ? 'All 8 weeks done. Run it again or try another path.' : 'Every workout this week is done.'}
          </div>
          {canAdvance && (
            <Btn
              className="btn btn-primary btn-block"
              style={{ marginTop: 12 }}
              hapticKind="heavy"
              onClick={() => {
                sfx.next()
                actions.setWeek(log.week + 1)
              }}
            >
              Start Week {log.week + 1}
            </Btn>
          )}
          {isLastWeek && currentWeek === log.week && (
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <Btn
                className="btn btn-primary grow"
                hapticKind="success"
                onClick={() => {
                  sfx.next()
                  actions.restartProgram(log.program)
                }}
              >
                Run it again
              </Btn>
              <Btn className="btn btn-secondary grow" onClick={() => nav.go({ name: 'setup', mode: 'path' })}>
                Switch path
              </Btn>
            </div>
          )}
          {weekDone && currentWeek !== log.week && (
            <div style={{ marginTop: 10, fontWeight: 600 }}>You’re on week {currentWeek} now 💪</div>
          )}
        </motion.div>
      )}

      <div className="spacer" />
      <div className="stack gap-8" style={{ marginTop: 24 }}>
        <Btn className="btn btn-primary btn-block" onClick={nav.home}>
          Done
        </Btn>
        <Btn className="btn btn-ghost btn-block" onClick={() => nav.replace({ name: 'progress', program: log.program, tab: 'exercises', group: workout.title })}>
          View Progress
        </Btn>
      </div>
    </Screen>
  )
}
