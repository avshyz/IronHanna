import { AnimatePresence, motion, useIsPresent } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Nav } from '../App'
import { PROGRAM_IDS, PROGRAM_META, PROGRAMS, TOTAL_WEEKS, type ProgramId } from '../data'
import { IconCheck } from '../components/Icons'
import { LogoMark, logoIntro } from '../components/Brand'
import { Btn, Screen } from '../components/UI'
import { actions, GOAL_MAX, GOAL_MIN, getState, pathDays, weeklyGoal } from '../store'
import { sfx } from '../lib/sound'
import { haptic } from '../lib/haptics'
import { debug } from '../lib/debug'
import { easeOut, enter, moveUI, riseIn, tf } from '../lib/motion'

const RISE_MS = riseIn.duration * 1000
/** logo size in the header (px) */
const LOGO = 34
/** on-screen moves between two resting places: gentle ease-in-out */
const easeInOutSoft = [0.45, 0, 0.25, 1] as const
// The name's entrance is one move on one clock: the logo steps left to make room and its bar swings up to 45°
// on the same ease-in-out (existing things moving), the swing carrying ~7% past and settling; the name fades
// in (ease-out, it is entering) over the back half. All three land together.
const NAME_MOVE = logoIntro.nameFor + 0.1
const NAME_FADE_AT = 0.22
const nameSlide = { duration: NAME_MOVE, ease: easeInOutSoft } as const
const nameTilt = { duration: NAME_MOVE, ease: [0.45, 0, 0.25, 1.4] } as const
/** the finished lockup rests in the middle for a breath before it leaves (s) */
const HOLD = 0.45
/** ms after launch when the brand leaves the middle of the screen: logo, tilt and name landed, then the hold */
const RISE_AT = Math.round((logoIntro.nameAt + NAME_MOVE + HOLD) * 1000)

export type SetupMode = 'first' | 'week' | 'path' | 'goal' | 'welcome'
type Step = 'path' | 'goal' | 'week'
/** the first run's steps, in order */
const STEPS: Step[] = ['path', 'goal', 'week']

/**
 * First run: path → weekly goal → week. From Settings: just the week, just the path ("Switch path"), or just
 * the weekly goal. Switching path keeps your week number and your goal; past workouts stay in Progress under
 * their routine. The goal (workouts a calendar week that light the streak) starts at the path's days.
 * Just signed in, already set up ('welcome'): only the brand's intro, then `onWelcomed` (on to Home).
 * `loading`: the account is still settling after signing in — the logo spins in its tile until it has, then
 * builds as usual.
 */
/**
 * A grid of numbers with ONE pill that slides to the chosen cell — a transform string the compositor animates
 * (a layoutId animation runs in JS per frame). The week picker (8 weeks) and the weekly goal (1–7).
 */
function PickGrid({ values, value, onPick, className = '', motionProps, label }: { values: number[]; value: number; onPick: (v: number) => void; className?: string; motionProps?: object; label?: (v: number) => string }) {
  const gridRef = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const cell = gridRef.current?.querySelector<HTMLElement>(`[data-value="${value}"]`)
      if (cell) setPill({ x: cell.offsetLeft, y: cell.offsetTop, w: cell.offsetWidth, h: cell.offsetHeight })
    }
    measure()
    const grid = gridRef.current
    if (!grid) return
    const ro = new ResizeObserver(measure)
    ro.observe(grid)
    return () => ro.disconnect()
  }, [value])
  return (
    <motion.div className={`week-grid ${className}`} ref={gridRef} {...motionProps}>
      {pill && (
        <motion.div className="week-pill" aria-hidden style={{ width: pill.w, height: pill.h }} initial={false} animate={{ transform: tf(pill.x, pill.y) }} transition={moveUI} />
      )}
      {values.map((v) => (
        <button
          key={v}
          data-value={v}
          className="week-cell"
          aria-pressed={v === value}
          aria-label={label?.(v)}
          onClick={() => {
            if (v === value) return
            haptic('select')
            sfx.select()
            onPick(v)
          }}
        >
          <span className="week-num">{v}</span>
        </button>
      ))}
    </motion.div>
  )
}

export function Setup({ nav, mode, loading = false, onWelcomed }: { nav: Nav; mode: SetupMode; loading?: boolean; onWelcomed?: () => void }) {
  const s = getState()
  const welcome = mode === 'welcome'
  const firstRun = mode === 'first'
  /** the brand heads the screen (instead of a nav title) */
  const branded = firstRun || welcome
  const present = useIsPresent()
  const [step, setStepState] = useState<Step>(mode === 'week' ? 'week' : mode === 'goal' ? 'goal' : 'path')
  // which way the steps slide: forward (on to the next) comes in from the right
  const [dir, setDir] = useState(1)
  const setStep = (next: Step) => {
    setDir(STEPS.indexOf(next) >= STEPS.indexOf(step) ? 1 : -1)
    setStepState(next)
  }
  const [week, setWeek] = useState<number>(s.week ?? 1)
  const [program, setProgram] = useState<ProgramId | null>(s.program)
  const [goal, setGoal] = useState<number>(() => weeklyGoal(s))
  // on the first run the goal follows the path you pick, until you change it yourself
  const goalSet = useRef(s.weeklyGoal != null)
  const switching = mode === 'path' && s.program != null
  // very first launch: the logo plays big in the middle, then rises into the header and the path picker fades in
  const [intro, setIntro] = useState<'logo' | 'name' | 'rise' | 'done'>(() => ((firstRun && s.week == null) || welcome ? 'logo' : 'done'))
  // the logo builds once signing in has settled (and its spinner has finished the turn it was on)
  const [loaded, setLoaded] = useState(() => !loading || intro !== 'logo')
  const headRef = useRef<HTMLDivElement>(null)
  // where the brand sits while it plays in the middle: `xLogo` centres the logo on its own (while it builds),
  // `x` centres logo + name together (once the name is there)
  const [lift, setLift] = useState({ x: 0, xLogo: 0, y: 0 })
  // the intro is a one-time flourish, never a wait: a tap anywhere jumps straight to the finished screen
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const [skipped, setSkipped] = useState(false)
  const skip = () => {
    timers.current.forEach(clearTimeout)
    setSkipped(true)
    setStarted(true)
    setLoaded(true)
    setIntro('done')
  }
  useLayoutEffect(() => {
    if (intro !== 'logo' || !headRef.current) return
    // how far the header sits above the middle of the screen — the logo starts there
    const el = headRef.current
    const r = el.getBoundingClientRect()
    const parentW = el.parentElement?.clientWidth ?? r.width
    // centre it horizontally at 1.6× (scaling from its left edge) and vertically a bit above the middle
    setLift({
      x: (parentW - el.offsetWidth * 1.6) / 2,
      xLogo: (parentW - LOGO * 1.6) / 2,
      y: window.innerHeight / 2 - (r.top + r.height / 2) - 40,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (intro !== 'logo' || !loaded) return
    // both phases scheduled once, up front (keying this effect on `intro` cancelled the second timer):
    // the logo + name finish building, a short hold, the brand rises, then the rest of the screen comes in
    const t0 = setTimeout(() => setIntro('name'), logoIntro.nameAt * 1000 * debug.slow)
    const t1 = setTimeout(() => setIntro('rise'), RISE_AT * debug.slow)
    const t2 = setTimeout(() => setIntro('done'), (RISE_AT + RISE_MS) * debug.slow)
    timers.current = [t0, t1, t2]
    return () => timers.current.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded])
  // welcoming back: once the brand is in place, on to Home
  const welcomed = useRef(onWelcomed)
  welcomed.current = onWelcomed
  useEffect(() => {
    if (welcome && intro === 'done') welcomed.current?.()
  }, [welcome, intro])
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
    transition: revealed ? { duration: 0.45, ease: easeOut, delay: i * 0.09 } : { duration: 0 },
  })

  const finish = () => {
    if (!program) return
    haptic('success')
    sfx.next()
    if (firstRun || mode === 'week') actions.setWeek(week)
    if (firstRun || mode === 'path') actions.setProgram(program)
    if (firstRun || mode === 'goal') actions.setWeeklyGoal(goal)
    if (!firstRun) nav.back()
  }

  const back = firstRun
    ? step === 'goal'
      ? { label: 'Back', onClick: () => setStep('path') }
      : step === 'week'
        ? { label: 'Back', onClick: () => setStep('goal') }
        : undefined
    : { label: 'Cancel', onClick: nav.back }

  const bottom = welcome ? undefined : firstRun ? (
      <motion.div {...reveal(3)}>
        {step === 'path' ? (
          <Btn className="btn btn-primary btn-block" disabled={!program} onClick={() => setStep('goal')}>
            Continue
          </Btn>
        ) : step === 'goal' ? (
          <Btn className="btn btn-primary btn-block" onClick={() => setStep('week')}>
            Continue
          </Btn>
        ) : (
          <Btn className="btn btn-primary btn-block" hapticKind={null} onClick={finish}>
            Start week {week}
          </Btn>
        )}
      </motion.div>
    ) : step === 'week' ? (
      <Btn className="btn btn-primary btn-block" hapticKind={null} onClick={finish}>
        Switch to week {week}
      </Btn>
    ) : step === 'goal' ? (
      <Btn className="btn btn-primary btn-block" hapticKind={null} disabled={goal === weeklyGoal(s)} onClick={finish}>
        {goal === weeklyGoal(s) ? 'Pick a different goal' : `Set goal to ${goal} a week`}
      </Btn>
    ) : (
      <Btn className="btn btn-primary btn-block" hapticKind={null} disabled={!program || (switching && program === s.program)} onClick={finish}>
        {program === s.program ? 'Pick a different path' : `Switch to ${program ? PROGRAMS[program].name : ''}`}
      </Btn>
    )
  // each step slides in from the side it's on (the next from the right), and out the other way
  const slide = {
    initial: (d: number) => ({ opacity: 0, transform: tf(20 * d) }),
    in: { opacity: 1, transform: tf(0), transition: enter },
    out: (d: number) => ({ opacity: 0, transform: tf(-20 * d), transition: { duration: 0.15 } }),
  }

  return (
    // onboarding carries the brand instead of a nav title; from Settings the bar still says what you're changing
    <Screen title={branded ? '' : step === 'week' ? 'Week' : step === 'goal' ? 'Weekly goal' : 'Path'} back={welcome ? undefined : back} bottom={bottom}>
      {intro !== 'done' && <div aria-hidden onPointerDown={skip} style={{ position: 'fixed', inset: 0, zIndex: 50 }} />}
      {/* the brand stays put above every onboarding step, until Home (which carries it in its title) */}
      {branded && (
        // (leaving for Home, it rises to where Home's title sits as it fades: see .hand-off-out)
        <div className={`hand-off-out ${present ? '' : 'leaving'}`} style={{ margin: '2px 0 18px' }}>
        {/* 2px top: same offset as Home's large-title row, so the brand doesn't jump on the hand-off */}
        {/* starts big in the middle of the screen, then rises into place */}
        <motion.div
          ref={headRef}
          className="brand"
          initial={false}
          // one transform string + a cubic-bezier with overshoot → runs on the compositor on iPhone
          // logo alone in the middle → slides left to make room as the name fades in → rises into the header
          animate={{ transform: intro === 'logo' ? tf(lift.xLogo, lift.y, 1.6) : intro === 'name' ? tf(lift.x, lift.y, 1.6) : tf(0, 0, 1) }}
          transition={intro === 'logo' ? { duration: 0 } : intro === 'name' ? nameSlide : riseIn}
          style={{ originX: 0, originY: 0.5 }}
        >
          {/* same size, type and position as Home's title, so the hand-off to Home needs no animation at all */}
          <motion.span key={skipped ? 'final' : 'intro'} className="title-lockup large-title" style={{ margin: 0 }}>
            <LogoMark
              size={LOGO}
              shown={started && loaded}
              tilted={intro !== 'logo'}
              tiltTransition={nameTilt}
              loading={loading && !loaded}
              onLoaded={() => setLoaded(true)}
            />
            <motion.span
              initial={false}
              // order: plates load → the logo slides left and tilts as the name fades in beside it → the brand
              // rises → the page content comes in
              animate={{ opacity: intro === 'logo' ? 0 : 1 }}
              // fades in over the second half of the slide — by then the whole word is on screen — and lands
              // with the slide and the tilt
              transition={intro === 'logo' ? { duration: 0 } : { duration: NAME_MOVE - NAME_FADE_AT, ease: easeOut, delay: NAME_FADE_AT }}
            >
              IronHanna
            </motion.span>
          </motion.span>
        </motion.div>
        </div>
      )}
      <AnimatePresence mode="wait" initial={false} custom={dir}>
        {welcome ? null : step === 'week' ? (
          <motion.div key="week" custom={dir} variants={slide} initial="initial" animate="in" exit="out">
            <div style={{ margin: firstRun ? '0 0 20px' : '8px 0 20px' }}>
              <h1 className="display h1" style={{ marginTop: firstRun ? 0 : 4 }}>
                Which week are you on?
              </h1>
            </div>
            <PickGrid values={Array.from({ length: TOTAL_WEEKS }, (_, i) => i + 1)} value={week} onPick={setWeek} />
            <p className="list-footer" style={{ marginTop: 14 }}>
              Weeks 1–4 build a strength base; weeks 5–8 switch to new exercise variations.
            </p>
          </motion.div>
        ) : step === 'goal' ? (
          <motion.div key="goal" custom={dir} variants={slide} initial="initial" animate="in" exit="out">
            <div style={{ margin: firstRun ? '0 0 20px' : '8px 0 20px' }}>
              <h1 className="display h1" style={{ marginTop: firstRun ? 0 : 4 }}>
                How many workouts a week?
              </h1>
              <p className="muted" style={{ margin: '8px 0 0', fontSize: 15 }}>
                Your weekly goal: hit it in a calendar week (Mon–Sun), any routine, and your streak grows.
              </p>
            </div>
            <PickGrid
              className="goal-grid"
              values={Array.from({ length: GOAL_MAX - GOAL_MIN + 1 }, (_, i) => GOAL_MIN + i)}
              value={goal}
              onPick={(g) => {
                goalSet.current = true
                setGoal(g)
              }}
              label={(g) => `${g} a week`}
            />
            <p className="list-footer" style={{ marginTop: 14 }}>
              {program ? `${PROGRAMS[program].name} has ${pathDays(program)} workouts a week.` : ''} Your program moves on a week when its workouts are done, whatever your goal.
            </p>
          </motion.div>
        ) : (
          <motion.div key="path" custom={dir} variants={slide} initial="initial" animate="in" exit="out">
            <div style={{ margin: firstRun ? 0 : '8px 0 0' }}>
              <motion.h1 className="display h1" style={{ marginTop: firstRun ? 0 : 4 }} {...reveal(0)}>
                {switching ? 'Switch your path' : 'Choose your path'}
              </motion.h1>
              <motion.p className="muted" style={{ margin: '8px 0 0', fontSize: 15 }} {...reveal(1)}>
                {switching
                  ? `You'll continue at week ${week}. Workouts you've logged stay in Progress under their routine.`
                  : 'Run one split for the full 8 weeks, then repeat it or try another. All three work equally well — pick the one you’ll stick to.'}
              </motion.p>
            </div>

            <motion.div {...reveal(2)}>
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
                      // the goal starts at the path's days (until you set it yourself)
                      if (!goalSet.current) setGoal(pathDays(id))
                    }}
                  >
                    {/* selection is a colour change only (background + text), eased in CSS */}
                    <span className={`days-chip ${sel ? 'selected' : ''}`}>{PROGRAM_META[id].days} days a week</span>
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
          </motion.div>
        )}
      </AnimatePresence>
    </Screen>
  )
}
