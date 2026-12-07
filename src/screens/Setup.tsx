import { AnimatePresence, motion, useIsPresent } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Nav } from '../App'
import { PROGRAM_IDS, PROGRAM_META, PROGRAMS, TOTAL_WEEKS, type ProgramId } from '../data'
import { IconCheck } from '../components/Icons'
import { LogoMark, logoIntro } from '../components/Brand'
import { Btn, Screen } from '../components/UI'
import { actions, GOAL_MAX, GOAL_MIN, getState, pathDays, suggestedGoal, weeklyGoal } from '../store'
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
/** a path, or none: just your own workouts */
export type PathChoice = ProgramId | 'none'

/**
 * First run: path (or no routine) → weekly goal → week (with a path). From Settings: just the week, just the
 * weekly goal, or the path — switching to another keeps your week and your goal, past workouts staying in Progress
 * under their routine; switching to none ends the program; with none, picking one goes on to its week and starts
 * a new run of it. The goal (workouts a calendar week that light the streak) is suggested from the path, and
 * after that it's yours: the path never changes it.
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
  // the path you're on (Settings), or none picked yet (the first run)
  const current: PathChoice | null = firstRun ? null : (s.program ?? 'none')
  const [choice, setChoice] = useState<PathChoice | null>(current)
  const program = choice === 'none' ? null : choice
  const [goal, setGoal] = useState<number>(() => weeklyGoal(s))
  // on the first run the goal follows the path you pick, until you change it yourself
  const goalSet = useRef(!firstRun && s.weeklyGoal != null)
  /** from Settings, on a path: switch to another, or to none */
  const switching = mode === 'path' && s.program != null
  /** from Settings, with no path: pick one, then its week */
  const starting = mode === 'path' && s.program == null
  // very first launch: the logo plays big in the middle, then rises into the header and the path picker fades in
  const [intro, setIntro] = useState<'logo' | 'name' | 'rise' | 'done'>(() => (firstRun || welcome ? 'logo' : 'done'))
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
    if (!choice) return
    haptic('success')
    sfx.next()
    if (firstRun) actions.onboard(program, week, goal)
    else if (mode === 'week') actions.setWeek(week)
    else if (mode === 'goal') actions.setWeeklyGoal(goal)
    else if (!program) actions.endProgram()
    else if (starting) actions.startProgram(program, week)
    else actions.setProgram(program)
    if (!firstRun) nav.back()
  }

  const back = firstRun
    ? step === 'goal'
      ? { label: 'Back', onClick: () => setStep('path') }
      : step === 'week'
        ? { label: 'Back', onClick: () => setStep('goal') }
        : undefined
    : starting && step === 'week'
      ? { label: 'Back', onClick: () => setStep('path') }
      : { label: 'Cancel', onClick: nav.back }

  const bottom = welcome ? undefined : firstRun ? (
      <motion.div {...reveal(3)}>
        {step === 'path' ? (
          <Btn className="btn btn-primary btn-block" disabled={!choice} onClick={() => setStep('goal')}>
            Continue
          </Btn>
        ) : step === 'goal' ? (
          // with a path, on to its week; with none, that's all
          program ? (
            <Btn className="btn btn-primary btn-block" onClick={() => setStep('week')}>
              Continue
            </Btn>
          ) : (
            <Btn className="btn btn-primary btn-block" hapticKind={null} onClick={finish}>
              Let’s go
            </Btn>
          )
        ) : (
          <Btn className="btn btn-primary btn-block" hapticKind={null} onClick={finish}>
            Start week {week}
          </Btn>
        )}
      </motion.div>
    ) : step === 'week' ? (
      <Btn className="btn btn-primary btn-block" hapticKind={null} onClick={finish}>
        {starting ? `Start week ${week}` : `Switch to week ${week}`}
      </Btn>
    ) : step === 'goal' ? (
      <Btn className="btn btn-primary btn-block" hapticKind={null} disabled={goal === weeklyGoal(s)} onClick={finish}>
        {goal === weeklyGoal(s) ? 'Pick a different goal' : `Set goal to ${goal} a week`}
      </Btn>
    ) : choice === current ? (
      <Btn className="btn btn-primary btn-block" disabled>
        {starting ? 'Pick a path' : 'Pick a different path'}
      </Btn>
    ) : starting ? (
      // a path again: on to its week
      <Btn className="btn btn-primary btn-block" onClick={() => setStep('week')}>
        Continue
      </Btn>
    ) : (
      <Btn className="btn btn-primary btn-block" hapticKind={null} onClick={finish}>
        {program ? `Switch to ${PROGRAMS[program].name}` : 'End program'}
      </Btn>
    )
  const pick = (c: PathChoice) => {
    haptic('select')
    sfx.select()
    setChoice(c)
    // the goal starts at the path's days (until you set it yourself)
    if (!goalSet.current) setGoal(suggestedGoal(c === 'none' ? null : c))
  }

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
              {program
                ? `${PROGRAMS[program].name} has ${pathDays(program)} workouts a week. Your program moves on a week when its workouts are done, whatever your goal.`
                : 'Every workout counts: your own, or any routine’s from All workouts.'}
            </p>
          </motion.div>
        ) : (
          <motion.div key="path" custom={dir} variants={slide} initial="initial" animate="in" exit="out">
            <div style={{ margin: firstRun ? 0 : '8px 0 0' }}>
              <motion.h1 className="display h1" style={{ marginTop: firstRun ? 0 : 4 }} {...reveal(0)}>
                {switching ? 'Switch your path' : starting ? 'Pick a path' : 'Choose your path'}
              </motion.h1>
              <motion.p className="muted" style={{ margin: '8px 0 0', fontSize: 15 }} {...reveal(1)}>
                {switching
                  ? `Another routine continues at week ${week}; with none, Home shows just your own workouts. Workouts you've logged stay in Progress.`
                  : starting
                    ? 'Follow a routine through its 8 weeks, from the week you pick. Your weekly goal stays as it is.'
                    : 'Run one split for the full 8 weeks, then repeat it or try another. All three work equally well — pick the one you’ll stick to.'}
              </motion.p>
            </div>

            <motion.div {...reveal(2)}>
            <div className="list-header">Routines</div>
            <div className="list">
              {PROGRAM_IDS.map((id) => (
                <PathCell key={id} chip={`${PROGRAM_META[id].days} days a week`} title={PROGRAMS[id].name} selected={choice === id} current={current === id} onPick={() => pick(id)} />
              ))}
            </div>
            <div className="list" style={{ marginTop: 12 }}>
              <PathCell chip="No routine" title="Your own workouts" selected={choice === 'none'} current={current === 'none'} onPick={() => pick('none')} />
            </div>
            <p className="list-footer">Build workouts from any exercise, or copy one from a routine. Every workout counts toward your streak.</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </Screen>
  )
}

/** A path to pick (or none): what it asks of your week, its name, Current (from Settings) and a check once picked. */
function PathCell({ chip, title, selected, current, onPick }: { chip: string; title: string; selected: boolean; current: boolean; onPick: () => void }) {
  return (
    <button className="cell" style={{ minHeight: 56 }} aria-pressed={selected} onClick={onPick}>
      {/* selection is a colour change only (background + text), eased in CSS */}
      <span className={`days-chip ${selected ? 'selected' : ''}`}>{chip}</span>
      <span className="grow cell-title" style={{ fontWeight: 600 }}>
        {title}
      </span>
      {current && (
        <span className="chip" style={{ height: 22, fontSize: 12 }}>
          Current
        </span>
      )}
      <AnimatePresence>
        {selected && (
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
}
