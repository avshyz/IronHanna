import { motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { debug } from '../lib/debug'
import { haptic } from '../lib/haptics'
import { easeOut, tf } from '../lib/motion'
import { sfx } from '../lib/sound'
import { IconFire } from './Icons'

// The beats, in seconds. Each one gets room to land before the next: this is a rare reward, not UI.
const FIRE_AT = 0.3 // the screen has faded; the flame pops in
const NUMBER_AT = 1.3 // …a beat later, the streak as it was
const JUMP_AT = 2.65 // …a short breather, then the number goes for the flame
const DONE_AT = 5.4 // time to enjoy the new number
/** a first streak has no "week streak" under the 0 — the words arrive this long after the 1 has landed */
const LABEL_AFTER = 0.4

// The number's move is ONE animation — crouch, shoot up, squash on the flame, drop past its spot, rebound,
// settle — so nothing waits on a timer between the jump and the hit. The timers below only cue what reacts
// to it (the flame, sparks, sound), at the moment the keyframes reach the flame.
const CROUCH = 0.16
const RISE = 0.09
const SQUASH = 0.05
const FALL = 0.19
const REBOUND = 0.13
const SETTLE = 0.16
const MOVE = CROUCH + RISE + SQUASH + FALL + REBOUND + SETTLE
const IMPACT = CROUCH + RISE
const moveTimes = [0, CROUCH, IMPACT, IMPACT + SQUASH, IMPACT + SQUASH + FALL, MOVE - SETTLE, MOVE].map((t) => t / MOVE)

/** how far the number jumps to touch the underside of the flame (px) */
const JUMP_PX = 35
const HOT = ['#ff9f0a', '#ffd60a', '#ff6b00', '#fff3c4']
/** the deeper orange a running streak's number dips to on the hit */
const DEEP = '#d9480f'
// The flame never quite holds still, and its glow breathes with it: the same loop length, easing and beats,
// so the glow swells and brightens as the flame swells and dims as it shrinks…
export const FLICKER = { duration: 1.7, ease: 'easeInOut', repeat: Infinity } as const
// …but not all at once: the light spreads outward. The flame moves first, the glow answers a moment later and
// the ambient light a moment after that. (A start delay on an endless loop is a constant lag.)
export const GLOW_LAG = { ...FLICKER, delay: 0.12 } as const
export const AMBIENT_LAG = { ...FLICKER, delay: 0.26 } as const
export const flameFlicker = { transform: ['scale(1) rotate(0deg)', 'scale(1.05) rotate(-2.5deg)', 'scale(0.98) rotate(2deg)', 'scale(1.04) rotate(-1.5deg)', 'scale(1) rotate(0deg)'] }
// (its smallest is still a little bigger than the resting glow, so it never looks like it is closing in)
/** the ambient light breathes on the same beats, big enough to reach every edge of the screen, more gently */
export const ambientPulse = { transform: ['scale(2.6)', 'scale(2.76)', 'scale(2.52)', 'scale(2.7)', 'scale(2.6)'], opacity: [0.85, 1, 0.78, 0.96, 0.85] }
export const glowPulse = { transform: ['scale(1.44)', 'scale(1.62)', 'scale(1.37)', 'scale(1.56)', 'scale(1.44)'], opacity: [0.8, 1, 0.68, 0.95, 0.8] }

/** the number's transform: lift, plus stretch/squash (wider-shorter or thinner-taller) */
const num = (y: number, sx = 1, sy = 1) => `translate3d(0px, ${y}px, 0) scale(${sx}, ${sy})`

/**
 * The beat you get when a workout lights this calendar week's streak. Everything fades to black, a flame pops
 * in, the streak as it was appears — then, like Mario under a brick, the number crouches, jumps and hits the
 * flame: sparks burst from where they meet and fly off the flame in every direction, the flame is knocked up and staggers (and catches fire, if this is
 * the first week), the screen jolts, and the number drops back down as the new one. Plays once and calls
 * `onDone`; a tap anywhere skips it. Sits over the whole screen it is rendered in.
 * Everything is transform/opacity with cubic-bezier easings or explicit keyframes (compositor on iPhone).
 * States are driven by `animate` from flags, not `initial`: an AnimatePresence initial={false} above would
 * swallow `initial`.
 */
export function StreakSplash({ from, to, onDone }: { from: number; to: number; onDone: () => void }) {
  const [shown, setShown] = useState(false)
  const [moving, setMoving] = useState(false)
  const [hit, setHit] = useState(false)
  // "week streak": with a streak already running it is there with the number ("2 week streak" → "3 week
  // streak"); for a first streak it only arrives once the 1 has landed, after a breather
  const [landed, setLanded] = useState(false)
  const labelIn = from > 0 ? shown : landed
  // no streak yet: the flame starts unlit (grey) and catches fire when it is hit
  const lit = from > 0 || hit
  const done = useRef(false)
  const finish = () => {
    if (done.current) return
    done.current = true
    onDone()
  }
  useEffect(() => {
    const at = (s: number) => s * 1000 * debug.slow
    const r = requestAnimationFrame(() => setShown(true))
    const timers = [
      setTimeout(() => haptic('tap'), at(FIRE_AT + 0.25)),
      setTimeout(() => setMoving(true), at(JUMP_AT)),
      setTimeout(() => sfx.hop(), at(JUMP_AT + CROUCH)),
      setTimeout(() => {
        setHit(true)
        sfx.streak()
        haptic('heavy')
      }, at(JUMP_AT + IMPACT)),
      setTimeout(() => haptic('success'), at(JUMP_AT + IMPACT + 0.32)),
      setTimeout(() => setLanded(true), at(JUMP_AT + MOVE + LABEL_AFTER)),
      setTimeout(finish, at(DONE_AT)),
    ]
    return () => {
      cancelAnimationFrame(r)
      timers.forEach(clearTimeout)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Sparks: short streaks flying every way, from two places at once — the point of impact (where the number
  // meets the flame) and the flame itself (off its outline, all the way round). They droop a little as they
  // die. (ox, oy: where a spark starts, relative to the bottom centre of the flame's box; r0: how far out
  // from there it first appears.)
  const sparks = useMemo(() => {
    const spark = (i: number, ox: number, oy: number, r0: number, a: number, d: number) => ({
      id: i,
      ox,
      oy,
      x0: Math.cos(a) * r0,
      y0: Math.sin(a) * r0,
      x: Math.cos(a) * (r0 + d),
      y: Math.sin(a) * (r0 + d),
      droop: 8 + Math.random() * 22,
      deg: (a * 180) / Math.PI + 90,
      len: 8 + Math.random() * 8,
      color: HOT[i % HOT.length],
      dur: 0.45 + Math.random() * 0.4,
    })
    const around = (n: number, i: number) => (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.45
    const impact = Array.from({ length: 14 }, (_, i) => spark(i, 0, -8, 0, around(14, i), 50 + Math.random() * 90))
    const flame = Array.from({ length: 18 }, (_, i) => spark(100 + i, 0, -62, 44, around(18, i), 55 + Math.random() * 105))
    return [...impact, ...flame]
  }, [])
  // embers: glowing dots thrown off the flame in every direction, slower and further than the sparks
  const embers = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => {
        const a = (Math.PI * 2 * i) / 22 + (Math.random() - 0.5) * 0.5
        const d = 80 + Math.random() * 150
        return {
          id: i,
          x0: Math.cos(a) * 36,
          y0: Math.sin(a) * 36,
          x: Math.cos(a) * (36 + d),
          y: Math.sin(a) * (36 + d) + 10 + Math.random() * 30,
          size: 4 + Math.random() * 5,
          color: HOT[i % HOT.length],
          delay: Math.random() * 0.1,
          dur: 0.9 + Math.random() * 0.7,
        }
      }),
    [],
  )

  return (
    <div className="streak-splash" role="status" aria-label={`${to} week streak`} onPointerDown={finish}>
      <motion.div className="streak-splash-bg" initial={false} animate={{ opacity: shown ? 1 : 0 }} transition={{ duration: 0.35, ease: easeOut }} />
      {/* the hit lights the whole screen for an instant */}
      {hit && <motion.div className="streak-splash-flash" animate={{ opacity: [0.6, 0] }} transition={{ duration: 0.45, ease: easeOut }} />}

      {/* …and jolts it */}
      <motion.div
        className="streak-splash-stage"
        initial={false}
        animate={{ transform: hit ? [tf(0, 0), tf(0, -10), tf(0, 7), tf(0, -4), tf(0, 0)] : tf(0, 0) }}
        transition={hit ? { duration: 0.38, ease: 'easeOut' } : { duration: 0 }}
      >
        <div className="streak-splash-flame">
          {/* ambient light, far beyond the glow: none while the flame is unlit (an unlit flame gives no light),
            fills the screen once the streak is lit */}
          <motion.div
            className="streak-splash-ambient"
            initial={false}
            animate={{ opacity: !shown ? 0 : hit ? 1 : lit ? 0.55 : 0 }}
            transition={!shown ? { duration: 0 } : hit ? { duration: 0.9, ease: easeOut } : { duration: 0.9, ease: easeOut, delay: FIRE_AT }}
          >
            <motion.div className="streak-splash-glow-pulse" animate={ambientPulse} transition={AMBIENT_LAG} />
          </motion.div>
        {/* glow: none while unlit, flares out on the hit and stays bigger */}
          <motion.div
            className="streak-splash-glow"
            initial={false}
            animate={{
              opacity: !shown ? 0 : hit ? 1 : lit ? 0.6 : 0,
              transform: !shown ? tf(0, 0, 0.5) : hit ? [tf(0, 0, 1), tf(0, 0, 2.1), tf(0, 0, 1.45)] : tf(0, 0, 1),
            }}
            transition={!shown ? { duration: 0 } : hit ? { duration: 0.9, ease: easeOut } : { duration: 0.7, ease: easeOut, delay: FIRE_AT }}
          >
            {/* …and pulses in step with the flame's flicker */}
            <motion.div className="streak-splash-glow-pulse" animate={glowPulse} transition={GLOW_LAG} />
          </motion.div>
          {/* pops in; the hit knocks it up hard and it staggers back into place, bigger than before */}
          <motion.div
            className="streak-splash-fire"
            initial={false}
            animate={{
              opacity: shown ? 1 : 0,
              transform: !shown
                ? tf(0, 0, 0.3)
                : hit
                  ? [tf(0, 0, 1, 0), tf(0, -38, 1.34, -11), tf(0, 8, 0.98, 8), tf(0, -10, 1.17, -5), tf(0, 3, 1.09, 3), tf(0, 0, 1.12, 0)]
                  : tf(0, 0, 1),
            }}
            transition={
              !shown
                ? { duration: 0 }
                : hit
                  ? { duration: 1, ease: 'easeOut', times: [0, 0.15, 0.42, 0.64, 0.83, 1] }
                  : { duration: 0.7, ease: [0.3, 1.7, 0.5, 1], delay: FIRE_AT }
            }
          >
            {/* …and it never quite holds still */}
            <motion.div
              className="streak-splash-flicker"
              animate={flameFlicker}
              transition={FLICKER}
            >
              <span className="streak-splash-unlit">
                <IconFire size={124} />
              </span>
              <motion.span className="streak-splash-lit" initial={false} animate={{ opacity: lit ? 1 : 0 }} transition={{ duration: 0.12, ease: easeOut }}>
                <IconFire size={124} />
              </motion.span>
              {/* the hit makes it burn hotter: a brighter, whiter amber fades in over the orange */}
              <motion.span className="streak-splash-hot" initial={false} animate={{ opacity: hit ? 1 : 0 }} transition={{ duration: 0.4, ease: easeOut }}>
                <IconFire size={124} />
              </motion.span>
            </motion.div>
          </motion.div>
          {hit && (
            <>
              {/* a ring of force from the point of contact */}
              <motion.span
                className="streak-splash-ring"
                animate={{ opacity: [0.9, 0], transform: ['scale(0.2)', 'scale(3.4)'] }}
                transition={{ duration: 0.6, ease: easeOut }}
              />
              {sparks.map((s) => (
                <motion.span
                  key={`s${s.id}`}
                  className="streak-splash-spark"
                  style={{ left: `calc(50% + ${s.ox}px)`, top: `calc(100% + ${s.oy}px)`, height: s.len, marginTop: -s.len / 2, background: s.color }}
                  animate={{
                    opacity: [1, 1, 0],
                    transform: [
                      `translate3d(${s.x0}px, ${s.y0}px, 0) rotate(${s.deg}deg) scale(1)`,
                      `translate3d(${s.x0 + (s.x - s.x0) * 0.8}px, ${s.y0 + (s.y - s.y0) * 0.8}px, 0) rotate(${s.deg}deg) scale(1)`,
                      `translate3d(${s.x}px, ${s.y + s.droop}px, 0) rotate(${s.deg}deg) scale(0.3)`,
                    ],
                  }}
                  transition={{ duration: s.dur, ease: 'easeOut', times: [0, 0.5, 1] }}
                />
              ))}
              {embers.map((e) => (
                <motion.span
                  key={`e${e.id}`}
                  className="streak-splash-ember"
                  style={{ width: e.size, height: e.size, background: e.color }}
                  animate={{
                    opacity: [1, 1, 0],
                    transform: [
                      `translate3d(${e.x0}px, ${e.y0}px, 0) scale(1)`,
                      `translate3d(${e.x0 + (e.x - e.x0) * 0.75}px, ${e.y0 + (e.y - e.y0) * 0.75}px, 0) scale(1)`,
                      `translate3d(${e.x}px, ${e.y}px, 0) scale(0.3)`,
                    ],
                  }}
                  transition={{ duration: e.dur, delay: e.delay, ease: 'easeOut', times: [0, 0.35, 1] }}
                />
              ))}
            </>
          )}
        </div>

        {/* crouches (feet planted), shoots up stretched thin, squashes flat on the flame, drops past its spot,
            rebounds big, settles — and is the new number from the moment it hits */}
        <motion.div
          className="streak-splash-num"
          initial={false}
          animate={{
            opacity: shown ? 1 : 0,
            transform: !shown
              ? num(18, 0.7, 0.7)
              : moving
                ? [num(0), num(15, 1.16, 0.8), num(-JUMP_PX, 0.9, 1.14), num(-JUMP_PX + 2, 1.2, 0.78), num(12, 0.94, 1.08), num(-6, 1.15, 1.15), num(0)]
                : num(0),
          }}
          transition={
            !shown
              ? { duration: 0 }
              : moving
                ? { duration: MOVE, times: moveTimes, ease: ['easeOut', 'linear', 'linear', 'easeIn', 'easeOut', 'easeInOut'] }
                : { duration: 0.5, ease: [0.3, 1.5, 0.5, 1], delay: NUMBER_AT }
          }
        >
          {/* The number wears the flame's colour, and like the flame it comes out of the hit hotter (a brighter
              amber). A first streak's 0 is white, and the 1 it becomes cools from white into that amber. A
              running streak is orange already: the hit shows as a dip to a deeper orange, and it comes back
              brighter than it went in. (Stacked copies cross-fading — opacity only.) */}
          <span className="streak-splash-digits">
            <span style={{ opacity: hit ? 0 : 1, color: from > 0 ? 'var(--fire)' : undefined }}>{from}</span>
            <span style={{ opacity: hit ? 1 : 0, color: 'var(--fire-hot)' }}>{to}</span>
            {hit && (
              <motion.span
                aria-hidden
                style={{ color: from > 0 ? DEEP : 'var(--text)' }}
                animate={{ opacity: from > 0 ? [0, 1, 0] : [1, 0] }}
                transition={from > 0 ? { duration: 0.6, ease: easeOut, times: [0, 0.25, 1] } : { duration: 0.45, ease: easeOut }}
              >
                {to}
              </motion.span>
            )}
          </span>
        </motion.div>
        {/* reads with the number above it. Already there: it pops on the hit. First streak: it pops in late. */}
        <motion.div
          className={`streak-splash-label ${lit ? 'lit' : ''} ${hit ? 'hot' : ''}`}
          initial={false}
          animate={{
            opacity: labelIn ? 1 : 0,
            transform: !labelIn ? tf(0, 12, 0.85) : from > 0 && hit ? [tf(0, 0, 1), tf(0, 0, 1.18), tf(0, 0, 1)] : tf(0, 0, 1),
          }}
          transition={
            !labelIn
              ? { duration: 0 }
              : from === 0
                ? { duration: 0.5, ease: [0.3, 1.5, 0.5, 1] }
                : hit
                  ? { duration: 0.45, ease: easeOut, delay: 0.12 }
                  : { duration: 0.45, ease: easeOut, delay: NUMBER_AT + 0.12 }
          }
        >
          week streak
        </motion.div>
      </motion.div>
    </div>
  )
}
