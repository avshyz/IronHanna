import { AnimatePresence, motion } from 'framer-motion'
import { useState } from 'react'
import type { Nav } from '../App'
import { PROGRAM_IDS, PROGRAM_META, PROGRAMS, TOTAL_WEEKS, type ProgramId } from '../data'
import { IconCheck } from '../components/Icons'
import { Btn, Screen, spring } from '../components/UI'
import { actions, getState } from '../store'
import { sfx } from '../lib/sound'
import { haptic } from '../lib/haptics'
import { enter } from '../lib/motion'

export type SetupMode = 'first' | 'week' | 'path'

/**
 * First run: week → path. From Settings: just the week, or just the path ("Switch path").
 * Switching path keeps your week number; past workouts stay in Progress under their routine.
 */
export function Setup({ nav, mode }: { nav: Nav; mode: SetupMode }) {
  const s = getState()
  const firstRun = mode === 'first'
  const [step, setStep] = useState<'week' | 'path'>(mode === 'path' || (firstRun && s.week != null) ? 'path' : 'week')
  const [week, setWeek] = useState<number>(s.week ?? 1)
  const [program, setProgram] = useState<ProgramId | null>(s.program)
  const switching = mode === 'path' && s.program != null

  const finish = () => {
    if (!program) return
    haptic('success')
    sfx.next()
    actions.setWeek(week)
    actions.setProgram(program)
    if (!firstRun) nav.back()
  }

  const back =
    step === 'path' && firstRun && s.week == null
      ? { label: 'Week', onClick: () => setStep('week') }
      : !firstRun
        ? { label: 'Cancel', onClick: nav.back }
        : undefined

  const bottom =
    step === 'week' && firstRun ? (
      <Btn className="btn btn-primary btn-block" onClick={() => setStep('path')}>
        Continue
      </Btn>
    ) : step === 'week' ? (
      <Btn className="btn btn-primary btn-block" hapticKind={null} onClick={finish}>
        Switch to week {week}
      </Btn>
    ) : (
      <Btn className="btn btn-primary btn-block" hapticKind={null} disabled={!program || (switching && program === s.program)} onClick={finish}>
        {switching ? (program === s.program ? 'Pick a different path' : `Switch to ${program ? PROGRAMS[program].name : ''}`) : `Start week ${week}`}
      </Btn>
    )

  return (
    <Screen title={step === 'week' ? 'Week' : 'Path'} back={back} bottom={bottom}>
      <AnimatePresence mode="wait" initial={false}>
        {step === 'week' ? (
          <motion.div key="week" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0, transition: enter }} exit={{ opacity: 0, x: -20, transition: { duration: 0.15 } }}>
            <div style={{ margin: '8px 4px 20px' }}>
              {firstRun && (
                <div className="footnote accent" style={{ fontWeight: 600 }}>
                  WELCOME TO IRONHANNA
                </div>
              )}
              <h1 className="display h1" style={{ marginTop: 4 }}>
                Which week are you on?
              </h1>
            </div>
            <div className="week-grid">
              {Array.from({ length: TOTAL_WEEKS }, (_, i) => i + 1).map((w) => (
                <Btn
                  key={w}
                  hapticKind="select"
                  className="week-cell"
                  press={1}
                  aria-pressed={w === week}
                  onClick={() => {
                    sfx.select()
                    setWeek(w)
                  }}
                >
                  {w === week && <motion.span layoutId="week-pill" className="seg-pill" transition={spring} />}
                  <span className="week-num">{w}</span>
                </Btn>
              ))}
            </div>
            <p className="list-footer" style={{ marginTop: 14 }}>
              Weeks 1–4 build a strength base; weeks 5–8 switch to new exercise variations.
            </p>
          </motion.div>
        ) : (
          <motion.div key="path" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0, transition: enter }} exit={{ opacity: 0, x: 20, transition: { duration: 0.15 } }}>
            <div style={{ margin: '8px 4px 0' }}>
              <div className="footnote" style={{ textTransform: 'uppercase' }}>
                Week {week} of 8
              </div>
              <h1 className="display h1" style={{ marginTop: 4 }}>
                {switching ? 'Switch your path' : 'Choose your path'}
              </h1>
              <p className="muted" style={{ margin: '8px 0 0', fontSize: 15 }}>
                {switching
                  ? `You'll continue at week ${week}. Workouts you've logged stay in Progress under their routine.`
                  : 'Run one split for the full 8 weeks, then repeat it or try another. All three work equally well — pick the one you’ll stick to.'}
              </p>
            </div>

            <div className="list-header">Routines</div>
            <div className="list">
              {PROGRAM_IDS.map((id) => {
                const sel = program === id
                const current = switching && s.program === id
                return (
                  <button
                    key={id}
                    className="cell"
                    style={{ minHeight: 56 }}
                    onClick={() => {
                      haptic('select')
                      sfx.select()
                      setProgram(id)
                    }}
                  >
                    <span className="days-chip" style={sel ? { background: 'var(--accent)', color: 'var(--accent-ink)' } : undefined}>
                      {PROGRAM_META[id].days} days a week
                    </span>
                    <span className="grow cell-title" style={{ fontWeight: 600 }}>
                      {PROGRAMS[id].name}
                    </span>
                    {current && (
                      <span className="chip" style={{ height: 22, fontSize: 12 }}>
                        Current
                      </span>
                    )}
                    <AnimatePresence>
                      {sel && (
                        <motion.span
                          initial={{ scale: 0.8, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.8, opacity: 0 }}
                          transition={spring}
                          className="accent"
                        >
                          <IconCheck />
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </button>
                )
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Screen>
  )
}
