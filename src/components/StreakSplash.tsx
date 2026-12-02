import { motion } from 'framer-motion'
import { useMemo, useState } from 'react'
import { haptic } from '../lib/haptics'
import { easeOut, tf } from '../lib/motion'
import { sfx } from '../lib/sound'
import { IconFire } from './Icons'
import { around, Particles, type Particle } from './Particles'
import { AMBIENT_LAG, Flicker, GLOW_LAG, Light, SplashBackdrop, useSplashTimeline } from './SplashKit'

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
  const [moving, setMoving] = useState(false)
  const [hit, setHit] = useState(false)
  // "week streak": with a streak already running it is there with the number ("2 week streak" → "3 week
  // streak"); for a first streak it only arrives once the 1 has landed, after a breather
  const [landed, setLanded] = useState(false)
  const { shown, finish } = useSplashTimeline(
    [
      [FIRE_AT + 0.25, () => haptic('tap')],
      [JUMP_AT, () => setMoving(true)],
      [JUMP_AT + CROUCH, () => sfx.hop()],
      [
        JUMP_AT + IMPACT,
        () => {
          setHit(true)
          sfx.streak()
          haptic('heavy')
        },
      ],
      [JUMP_AT + IMPACT + 0.32, () => haptic('success')],
      [JUMP_AT + MOVE + LABEL_AFTER, () => setLanded(true)],
    ],
    DONE_AT,
    onDone,
  )
  const labelIn = from > 0 ? shown : landed
  // no streak yet: the flame starts unlit (grey) and catches fire when it is hit
  const lit = from > 0 || hit

  // Sparks: short streaks flying every way, from two places at once — the point of impact (where the number
  // meets the flame) and the flame itself (off its outline, all the way round). They droop a little as they
  // die. (ox, oy: where a spark starts, relative to the bottom centre of the flame's box; r0: how far out
  // from there it first appears.)
  const burst = useMemo((): Particle[] => {
    const spark = (i: number, oy: number, r0: number, a: number, d: number): Particle => {
      const len = 8 + Math.random() * 8
      const deg = (a * 180) / Math.PI + 90
      const [cx, cy] = [Math.cos(a), Math.sin(a)]
      return {
        key: `s${i}`,
        className: 'streak-splash-spark',
        style: { left: '50%', top: `calc(100% + ${oy}px)`, height: len, marginTop: -len / 2, background: HOT[i % HOT.length] },
        path: [
          [cx * r0, cy * r0, deg, 1],
          [cx * (r0 + d * 0.8), cy * (r0 + d * 0.8), deg, 1],
          [cx * (r0 + d), cy * (r0 + d) + 8 + Math.random() * 22, deg, 0.3],
        ],
        opacity: [1, 1, 0],
        times: [0, 0.5, 1],
        duration: 0.45 + Math.random() * 0.4,
      }
    }
    const impact = Array.from({ length: 14 }, (_, i) => spark(i, -8, 0, around(14, i), 50 + Math.random() * 90))
    const fromFlame = Array.from({ length: 18 }, (_, i) => spark(100 + i, -62, 44, around(18, i), 55 + Math.random() * 105))
    // embers: glowing dots thrown off the flame in every direction, slower and further than the sparks
    const embers = Array.from({ length: 22 }, (_, i): Particle => {
      const a = around(22, i, 0.5)
      const d = 80 + Math.random() * 150
      const size = 4 + Math.random() * 5
      const [cx, cy] = [Math.cos(a), Math.sin(a)]
      const drift = 10 + Math.random() * 30
      return {
        key: `e${i}`,
        className: 'streak-splash-ember',
        style: { width: size, height: size, background: HOT[i % HOT.length] },
        path: [
          [cx * 36, cy * 36, 0, 1],
          [cx * (36 + d * 0.75), cy * (36 + d * 0.75) + drift * 0.75, 0, 1],
          [cx * (36 + d), cy * (36 + d) + drift, 0, 0.3],
        ],
        opacity: [1, 1, 0],
        times: [0, 0.35, 1],
        duration: 0.9 + Math.random() * 0.7,
        delay: Math.random() * 0.1,
      }
    })
    return [...impact, ...fromFlame, ...embers]
  }, [])

  return (
    <div className="streak-splash" role="status" aria-label={`${to} week streak`} onPointerDown={finish}>
      <SplashBackdrop on={shown} />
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
          <Light
            kind="ambient"
            animate={{ opacity: !shown ? 0 : hit ? 1 : lit ? 0.55 : 0 }}
            transition={!shown ? { duration: 0 } : hit ? { duration: 0.9, ease: easeOut } : { duration: 0.9, ease: easeOut, delay: FIRE_AT }}
            pulse={AMBIENT_LAG}
          />
        {/* glow: none while unlit, flares out on the hit and stays bigger */}
          <Light
            kind="glow"
            animate={{
              opacity: !shown ? 0 : hit ? 1 : lit ? 0.6 : 0,
              transform: !shown ? tf(0, 0, 0.5) : hit ? [tf(0, 0, 1), tf(0, 0, 2.1), tf(0, 0, 1.45)] : tf(0, 0, 1),
            }}
            transition={!shown ? { duration: 0 } : hit ? { duration: 0.9, ease: easeOut } : { duration: 0.7, ease: easeOut, delay: FIRE_AT }}
            pulse={GLOW_LAG}
          />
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
            <Flicker>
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
            </Flicker>
          </motion.div>
          {hit && (
            <>
              {/* a ring of force from the point of contact */}
              <motion.span
                className="streak-splash-ring"
                animate={{ opacity: [0.9, 0], transform: ['scale(0.2)', 'scale(3.4)'] }}
                transition={{ duration: 0.6, ease: easeOut }}
              />
              <Particles items={burst} />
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
