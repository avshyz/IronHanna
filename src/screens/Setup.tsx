import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Nav } from '../App'
import { PROGRAM_IDS, PROGRAM_META, PROGRAMS, TOTAL_WEEKS, type ProgramId } from '../data'
import { IconCheck } from '../components/Icons'
import { LogoMark } from '../components/Brand'
import { Btn, Screen } from '../components/UI'
import { actions, getState } from '../store'
import { sfx } from '../lib/sound'
import { haptic } from '../lib/haptics'
import { debug } from '../lib/debug'
import { easeOut, enter, moveUI, riseIn, tf } from '../lib/motion'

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
  // very first launch: the logo plays big in the middle, then rises into the header and the week picker fades in
  const [intro, setIntro] = useState<'logo' | 'rise' | 'done'>(() => (firstRun && s.week == null && step === 'week' ? 'logo' : 'done'))
  const headRef = useRef<HTMLDivElement>(null)
  // the week pill sits in the grid and is moved (transform) onto the selected cell
  const gridRef = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const cell = gridRef.current?.querySelector<HTMLElement>(`[data-week="${week}"]`)
      if (cell) setPill({ x: cell.offsetLeft, y: cell.offsetTop, w: cell.offsetWidth, h: cell.offsetHeight })
    }
    measure()
    const grid = gridRef.current
    if (!grid) return
    const ro = new ResizeObserver(measure)
    ro.observe(grid)
    return () => ro.disconnect()
  }, [week, step])
  const [lift, setLift] = useState({ x: 0, y: 0 })
  useLayoutEffect(() => {
    if (intro !== 'logo' || !headRef.current) return
    // how far the header sits above the middle of the screen — the logo starts there
    const el = headRef.current
    const r = el.getBoundingClientRect()
    const parentW = el.parentElement?.clientWidth ?? r.width
    // centre it horizontally at 1.6× (scaling from its left edge) and vertically a bit above the middle
    setLift({ x: (parentW - el.offsetWidth * 1.6) / 2, y: window.innerHeight / 2 - (r.top + r.height / 2) - 40 })
    // both phases scheduled once, up front (keying this effect on `intro` cancelled the second timer)
    // the logo finishes loading its plates at ~0.93s; hold a beat, then rise
    const t1 = setTimeout(() => setIntro('rise'), 1250 * debug.slow)
    // the spring has settled by ~0.7s; the rest of the screen comes in after that
    const t2 = setTimeout(() => setIntro('done'), (1250 + 700) * debug.slow)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // the rest of the screen waits until the brand has finished rising into place
  const revealed = intro === 'done'
  // flips one frame after mount so the logo has a hidden state to animate from
  const [started, setStarted] = useState(intro === 'done')
  useEffect(() => {
    if (started) return
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setStarted(true)))
    return () => cancelAnimationFrame(r)
  }, [started])
  // staggered fade-up for what appears once the logo has risen. Driven by `animate` only: the step switcher's
  // AnimatePresence initial={false} switches off every child's `initial`.
  const reveal = (i: number) => ({
    initial: false as const,
    // clear the filter once shown: even blur(0px) makes a stacking context, which traps the week pill
    // inside its cell so it slides *under* the neighbouring cells
    // opacity + transform only: blurring eight big cells at once is what made this stutter on iPhone
    animate: revealed
      ? { opacity: 1, transform: 'translate3d(0, 0px, 0)', transitionEnd: { transform: 'none' } }
      : { opacity: 0, transform: 'translate3d(0, 12px, 0)' },
    transition: revealed ? { duration: 0.35, ease: easeOut, delay: Math.min(i * 0.04, 0.3) } : { duration: 0 },
  })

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
      ? { label: 'Back', onClick: () => setStep('week') }
      : !firstRun
        ? { label: 'Cancel', onClick: nav.back }
        : undefined

  const bottom =
    step === 'week' && firstRun ? (
      <motion.div {...reveal(3)}>
        <Btn className="btn btn-primary btn-block" onClick={() => setStep('path')}>
          Continue
        </Btn>
      </motion.div>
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
    // onboarding carries the brand instead of a nav title; from Settings the bar still says what you're changing
    <Screen title={firstRun ? '' : step === 'week' ? 'Week' : 'Path'} back={back} bottom={bottom}>
      {/* the brand stays put above every onboarding step, until Home (which carries it in its title) */}
      {firstRun && (
        <div style={{ margin: '2px 0 18px' }}>
        {/* 2px top: same offset as Home's large-title row, so the brand doesn't jump on the hand-off */}
        {/* starts big in the middle of the screen, then rises into place */}
        <motion.div
          ref={headRef}
          className="brand"
          initial={false}
          // one transform string + a cubic-bezier with overshoot → runs on the compositor on iPhone
          animate={{ transform: intro === 'logo' ? tf(lift.x, lift.y, 1.6) : tf(0, 0, 1) }}
          // placed in the middle instantly; only the rise is animated: a clear but single overshoot, then it settles
          transition={intro === 'logo' ? { duration: 0 } : riseIn}
          style={{ originX: 0, originY: 0.5 }}
        >
          {/* same size, type and position as Home's title, so the hand-off to Home needs no animation at all */}
          <motion.span className="title-lockup large-title" style={{ margin: 0 }}>
            <LogoMark size={34} shown={started} />
            <motion.span
              initial={false}
              animate={started ? { opacity: 1, transform: tf(0) } : { opacity: 0, transform: tf(-8) }}
              // the name is the next beat after the last plate (0.36 + 4 × 0.075s): staggered start, and it lands
              // together with the finished logo (~0.95s) instead of competing with the plates
              transition={started ? { duration: 0.3, ease: easeOut, delay: 0.66 } : { duration: 0 }}
            >
              IronHanna
            </motion.span>
          </motion.span>
        </motion.div>
        </div>
      )}
      <AnimatePresence mode="wait" initial={false}>
        {step === 'week' ? (
          <motion.div key="week" initial={{ opacity: 0, transform: tf(-20) }} animate={{ opacity: 1, transform: tf(0), transition: enter }} exit={{ opacity: 0, transform: tf(-20), transition: { duration: 0.15 } }}>
            <div style={{ margin: firstRun ? '0 0 20px' : '8px 0 20px' }}>
              <motion.h1 className="display h1" style={{ marginTop: firstRun ? 0 : 4 }} {...reveal(0)}>
                Which week are you on?
              </motion.h1>
            </div>
            {/* the grid fades in as one piece; the selection is ONE pill that slides to the chosen cell —
                a transform string the compositor animates (a layoutId animation runs in JS per frame) */}
            <motion.div className="week-grid" ref={gridRef} {...reveal(1)}>
              {pill && (
                <motion.div
                  className="week-pill"
                  aria-hidden
                  style={{ width: pill.w, height: pill.h }}
                  initial={false}
                  animate={{ transform: tf(pill.x, pill.y) }}
                  transition={moveUI}
                />
              )}
              {Array.from({ length: TOTAL_WEEKS }, (_, i) => i + 1).map((w) => (
                <button
                  key={w}
                  data-week={w}
                  className="week-cell"
                  aria-pressed={w === week}
                  onClick={() => {
                    if (w === week) return
                    haptic('select')
                    sfx.select()
                    setWeek(w)
                  }}
                >
                  <span className="week-num">{w}</span>
                </button>
              ))}
            </motion.div>
            <motion.p className="list-footer" style={{ marginTop: 14 }} {...reveal(2)}>
              Weeks 1–4 build a strength base; weeks 5–8 switch to new exercise variations.
            </motion.p>
          </motion.div>
        ) : (
          <motion.div key="path" initial={{ opacity: 0, transform: tf(20) }} animate={{ opacity: 1, transform: tf(0), transition: enter }} exit={{ opacity: 0, transform: tf(20), transition: { duration: 0.15 } }}>
            <div style={{ margin: firstRun ? 0 : '8px 0 0' }}>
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
                          initial={{ transform: 'scale(0.8)', opacity: 0 }}
                          animate={{ transform: 'scale(1)', opacity: 1 }}
                          exit={{ transform: 'scale(0.8)', opacity: 0 }}
                          transition={moveUI}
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
