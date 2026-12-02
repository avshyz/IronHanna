import { motion, type TargetAndTransition, type Transition } from 'framer-motion'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { debug } from '../lib/debug'
import { easeOut, popIn } from '../lib/motion'

// The flame never quite holds still, and its glow breathes with it: the same loop length, easing and beats,
// so the glow swells and brightens as the flame swells and dims as it shrinks…
const FLICKER = { duration: 1.7, ease: 'easeInOut', repeat: Infinity } as const
// …but not all at once: the light spreads outward. The flame moves first, the glow answers a moment later and
// the ambient light a moment after that. (A start delay on an endless loop is a constant lag.)
export const GLOW_LAG = { ...FLICKER, delay: 0.12 } as const
export const AMBIENT_LAG = { ...FLICKER, delay: 0.26 } as const
const flameFlicker = { transform: ['scale(1) rotate(0deg)', 'scale(1.05) rotate(-2.5deg)', 'scale(0.98) rotate(2deg)', 'scale(1.04) rotate(-1.5deg)', 'scale(1) rotate(0deg)'] }
/** the ambient light breathes on the same beats, big enough to reach every edge of the screen, more gently */
const ambientPulse = { transform: ['scale(2.6)', 'scale(2.76)', 'scale(2.52)', 'scale(2.7)', 'scale(2.6)'], opacity: [0.85, 1, 0.78, 0.96, 0.85] }
/** (its smallest is still a little bigger than the resting glow, so it never looks like it is closing in) */
const glowPulse = { transform: ['scale(1.44)', 'scale(1.62)', 'scale(1.37)', 'scale(1.56)', 'scale(1.44)'], opacity: [0.8, 1, 0.68, 0.95, 0.8] }

// The entrance both splashes share, timed by each splash's own beats (seconds): the flame pops in at `at` and
// the light comes up around it; later the number pops in, and the words under it follow.
/** the flame's pop: well past its size, and back */
const POP_FLAME = [0.3, 1.7, 0.5, 1] as const
export const flameIn = (at: number) => ({ duration: 0.7, ease: POP_FLAME, delay: at })
export const glowIn = (at: number) => ({ duration: 0.7, ease: easeOut, delay: at })
export const ambientIn = (at: number) => ({ duration: 0.9, ease: easeOut, delay: at })
export const numberIn = (at: number) => ({ ...popIn, delay: at })
/** the words under the number, a beat after it (`at`: when the number comes in) */
export const labelIn = (at: number) => ({ duration: 0.45, ease: easeOut, delay: at + 0.12 })

/** the number's transform: lift, plus stretch/squash (wider-shorter or thinner-taller) */
export const num = (y: number, sx = 1, sy = 1) => `translate3d(0px, ${y}px, 0) scale(${sx}, ${sy})`

/**
 * The run of a full-screen splash: `shown` turns true a frame after mounting (so everything has a hidden
 * state to animate from), each step fires at its time in seconds, and `onDone` is called once — at `doneAt`,
 * or right away when you tap (`finish`). Times stretch with ?debug=slow.
 */
export function useSplashTimeline(steps: [number, () => void][], doneAt: number, onDone: () => void) {
  const [shown, setShown] = useState(false)
  const done = useRef(false)
  const finish = () => {
    if (done.current) return
    done.current = true
    onDone()
  }
  useEffect(() => {
    const at = (s: number) => s * 1000 * debug.slow
    const r = requestAnimationFrame(() => setShown(true))
    const timers = [...steps.map(([t, fn]) => setTimeout(fn, at(t))), setTimeout(finish, at(doneAt))]
    return () => {
      cancelAnimationFrame(r)
      timers.forEach(clearTimeout)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { shown, finish }
}

/** the black the splash plays on */
export function SplashBackdrop({ on, duration = 0.35 }: { on: boolean; duration?: number }) {
  return <motion.div className="streak-splash-bg" initial={false} animate={{ opacity: on ? 1 : 0 }} transition={{ duration, ease: easeOut }} />
}

/**
 * A layer of light around the flame — the glow, or the ambient light far beyond it (warm, or `cold`). The
 * layer fades and scales as you tell it; the light inside it breathes on the flame's beat, a little behind.
 */
export function Light({ kind, cold = false, animate, transition, pulse }: { kind: 'glow' | 'ambient'; cold?: boolean; animate: TargetAndTransition; transition: Transition; pulse: Transition }) {
  return (
    <motion.div className={`streak-splash-${kind} ${cold ? 'freeze' : ''}`} initial={false} animate={animate} transition={transition}>
      <motion.div className="streak-splash-glow-pulse" animate={kind === 'glow' ? glowPulse : ambientPulse} transition={pulse} />
    </motion.div>
  )
}

/** the flame never quite holds still */
export function Flicker({ children }: { children: ReactNode }) {
  return (
    <motion.div className="streak-splash-flicker" animate={flameFlicker} transition={FLICKER}>
      {children}
    </motion.div>
  )
}
