import { motion } from 'framer-motion'
import { useMemo, useState } from 'react'
import { haptic } from '../lib/haptics'
import { easeOut, tf } from '../lib/motion'
import { sfx } from '../lib/sound'
import { IconFire, IconSnowflake } from './Icons'
import { around, Particles, type Particle } from './Particles'
import { AMBIENT_LAG, Flicker, GLOW_LAG, Light, SplashBackdrop, useSplashTimeline } from './SplashKit'

// The beats, in seconds.
const FIRE_AT = 0.25 // the screen has faded; the flame pops in
const NUMBER_AT = 0.8 // …then the streak it stands for
const FREEZE_AT = 2.1 // …a breather, then the cold hits
const SUB_AT = FREEZE_AT + 0.85 // "frozen this week" under it
const OUT_AT = 6.9 // …time to take it in, then fade back to the screen underneath (a tap closes it at once)
const FADE = 0.35

const ICE = ['#64d2ff', '#ffffff', '#b8ecff', '#8fdcff']

// Once frozen, the cold breathes the way the fire flickered, only slower and calmer: the snowflake swells
// first, the blue glow answers a moment later and the ambient light a moment after that — the same stagger.
const CHILL = { duration: 2.2, ease: 'easeInOut', repeat: Infinity } as const
const CHILL_GLOW = { ...CHILL, delay: 0.14 } as const
const CHILL_AMBIENT = { ...CHILL, delay: 0.3 } as const
const flakeBreath = { transform: ['scale(1)', 'scale(1.06)', 'scale(0.985)', 'scale(1.035)', 'scale(1)'] }

/**
 * The beat after a streak freeze is approved: everything fades to black, the flame and the streak appear as
 * they are — lit, orange — then the cold hits. The flame shivers and turns into a snowflake, the glow, the
 * number and the words turn ice blue, and crystals burst out and drift down. Then it fades back to the screen
 * underneath and calls `onDone`; a tap anywhere skips it. Shares the streak splash's layout (styles.css).
 * Everything is transform/opacity with cubic-bezier easings or explicit keyframes (compositor on iPhone);
 * colours change by cross-fading stacked copies. States are driven by `animate` from flags, not `initial`.
 */
export function FreezeSplash({ weeks, onDone }: { weeks: number; onDone: () => void }) {
  const [frozen, setFrozen] = useState(false)
  const [sub, setSub] = useState(false)
  const [out, setOut] = useState(false)
  const { shown, finish } = useSplashTimeline(
    [
      [FIRE_AT + 0.25, () => haptic('tap')],
      [
        FREEZE_AT,
        () => {
          setFrozen(true)
          sfx.freeze()
          haptic('rigid')
        },
      ],
      [FREEZE_AT + 0.45, () => haptic('success')],
      [SUB_AT, () => setSub(true)],
      [OUT_AT, () => setOut(true)],
    ],
    OUT_AT + FADE,
    onDone,
  )

  // ice crystals: thrown out every way from the icon, then they hang and drift down like snow
  const crystals = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i): Particle => {
        const a = around(28, i, 0.5)
        const d = 70 + Math.random() * 150
        const size = 4 + Math.random() * 5
        const spin = Math.random() * 180 - 90
        const [x, y] = [Math.cos(a) * (34 + d), Math.sin(a) * (34 + d)]
        return {
          key: i,
          className: 'freeze-crystal',
          style: { width: size, height: size, background: ICE[i % ICE.length] },
          path: [
            [Math.cos(a) * 34, Math.sin(a) * 34, 45, 1],
            [x, y, 45 + spin, 1],
            [x, y + 45 + Math.random() * 70, 45 + spin * 2, 0.4],
          ],
          opacity: [1, 1, 0],
          times: [0, 0.3, 1],
          duration: 1.4 + Math.random() * 0.8,
          delay: 0.22 + Math.random() * 0.12,
          ease: ['easeOut', 'easeIn'],
        }
      }),
    [],
  )

  const visible = shown && !out
  return (
    <div className="streak-splash" role="status" aria-label={`${weeks} week streak, frozen this week`} onPointerDown={finish}>
      <SplashBackdrop on={visible} duration={FADE} />
      {/* the cold hits: a pale flash over the whole screen */}
      {frozen && <motion.div className="streak-splash-flash freeze" animate={{ opacity: [0.55, 0] }} transition={{ duration: 0.6, ease: easeOut, delay: 0.2 }} />}

      <motion.div className="streak-splash-stage" initial={false} animate={{ opacity: out ? 0 : 1 }} transition={{ duration: FADE, ease: easeOut }}>
        <div className="streak-splash-flame">
          {/* ambient light far beyond the glow: warm, then cold */}
          <Light
            kind="ambient"
            animate={{ opacity: !shown ? 0 : frozen ? 0 : 0.55 }}
            transition={!shown ? { duration: 0 } : frozen ? { duration: 0.5, ease: easeOut } : { duration: 0.9, ease: easeOut, delay: FIRE_AT }}
            pulse={AMBIENT_LAG}
          />
          <Light kind="ambient" cold animate={{ opacity: frozen ? 1 : 0 }} transition={frozen ? { duration: 0.9, ease: easeOut, delay: 0.2 } : { duration: 0 }} pulse={CHILL_AMBIENT} />
          {/* the warm glow dies as the cold one flares up in its place */}
          <Light
            kind="glow"
            animate={{ opacity: !shown ? 0 : frozen ? 0 : 0.6, transform: shown ? tf(0, 0, 1) : tf(0, 0, 0.5) }}
            transition={!shown ? { duration: 0 } : frozen ? { duration: 0.45, ease: easeOut } : { duration: 0.7, ease: easeOut, delay: FIRE_AT }}
            pulse={GLOW_LAG}
          />
          <Light
            kind="glow"
            cold
            animate={{ opacity: frozen ? 1 : 0, transform: frozen ? [tf(0, 0, 0.8), tf(0, 0, 1.9), tf(0, 0, 1.35)] : tf(0, 0, 0.8) }}
            transition={frozen ? { duration: 1, ease: easeOut, delay: 0.2 } : { duration: 0 }}
            pulse={CHILL_GLOW}
          />
          {/* the flame pops in; when the cold hits it shivers, then shrinks away as it turns */}
          <motion.div
            className="streak-splash-fire"
            initial={false}
            animate={{
              opacity: !shown ? 0 : frozen ? [1, 1, 1, 1, 0] : 1,
              transform: !shown ? tf(0, 0, 0.3) : frozen ? [tf(0, 0, 1, 0), tf(-5, 0, 1.03, -5), tf(5, 0, 1.03, 5), tf(-3, 0, 1, -3), tf(0, 0, 0.5, -40)] : tf(0, 0, 1),
            }}
            transition={!shown ? { duration: 0 } : frozen ? { duration: 0.55, ease: 'easeOut', times: [0, 0.14, 0.28, 0.42, 1] } : { duration: 0.7, ease: [0.3, 1.7, 0.5, 1], delay: FIRE_AT }}
          >
            <Flicker>
              <span className="streak-splash-lit">
                <IconFire size={124} />
              </span>
            </Flicker>
          </motion.div>
          {/* …into a snowflake, which spins into place, a little too big, and settles */}
          <motion.div
            className="freeze-flake"
            initial={false}
            animate={{
              opacity: frozen ? 1 : 0,
              transform: frozen ? ['scale(0.4) rotate(-140deg)', 'scale(1.22) rotate(10deg)', 'scale(1) rotate(0deg)'] : 'scale(0.4) rotate(-140deg)',
            }}
            // opacity gets its own plain transition: sharing the transform's three `times` with a two-step
            // fade made it fade in, sag back out until the end, and then snap to full
            transition={
              frozen
                ? { transform: { duration: 0.75, ease: 'easeOut', times: [0, 0.62, 1], delay: 0.22 }, opacity: { duration: 0.3, ease: easeOut, delay: 0.22 } }
                : { duration: 0 }
            }
          >
            {/* …then it breathes (the glow and the ambient light follow it, a beat behind) and turns, very slowly */}
            <motion.div className="freeze-flake-turn" animate={flakeBreath} transition={CHILL}>
              <motion.div className="freeze-flake-turn" animate={{ transform: ['rotate(0deg)', 'rotate(360deg)'] }} transition={{ duration: 28, ease: 'linear', repeat: Infinity }}>
                <IconSnowflake size={124} />
              </motion.div>
            </motion.div>
          </motion.div>
          {frozen && (
            <>
              <motion.span className="streak-splash-ring freeze" animate={{ opacity: [0.9, 0], transform: ['scale(0.2)', 'scale(3.6)'] }} transition={{ duration: 0.75, ease: easeOut, delay: 0.22 }} />
              <Particles items={crystals} />
            </>
          )}
        </div>

        {/* the number: orange, then the same number in ice blue fades in over it, with a small jump */}
        <motion.div
          className="streak-splash-num"
          initial={false}
          animate={{
            opacity: shown ? 1 : 0,
            transform: !shown ? 'translate3d(0px, 18px, 0) scale(0.7)' : frozen ? ['translate3d(0px, 0px, 0) scale(1)', 'translate3d(0px, 0px, 0) scale(1.14)', 'translate3d(0px, 0px, 0) scale(1)'] : 'translate3d(0px, 0px, 0) scale(1)',
          }}
          transition={!shown ? { duration: 0 } : frozen ? { duration: 0.55, ease: easeOut, delay: 0.3 } : { duration: 0.5, ease: [0.3, 1.5, 0.5, 1], delay: NUMBER_AT }}
        >
          <span className="streak-splash-digits">
            <motion.span style={{ color: 'var(--fire)' }} initial={false} animate={{ opacity: frozen ? 0 : 1 }} transition={{ duration: 0.5, ease: easeOut, delay: frozen ? 0.25 : 0 }}>
              {weeks}
            </motion.span>
            <motion.span aria-hidden style={{ color: 'var(--swap)' }} initial={false} animate={{ opacity: frozen ? 1 : 0 }} transition={{ duration: 0.5, ease: easeOut, delay: frozen ? 0.25 : 0 }}>
              {weeks}
            </motion.span>
          </span>
        </motion.div>
        <motion.div
          className={`streak-splash-label lit ${frozen ? 'frozen' : ''}`}
          initial={false}
          animate={{ opacity: shown ? 1 : 0, transform: shown ? tf(0, 0) : tf(0, 10) }}
          transition={shown ? { duration: 0.45, ease: easeOut, delay: NUMBER_AT + 0.12 } : { duration: 0 }}
        >
          week streak
        </motion.div>
        <motion.div
          className="freeze-sub"
          initial={false}
          animate={{ opacity: sub ? 1 : 0, transform: sub ? tf(0, 0, 1) : tf(0, 10, 0.9) }}
          transition={sub ? { duration: 0.5, ease: [0.3, 1.5, 0.5, 1] } : { duration: 0 }}
        >
          frozen this week
        </motion.div>
      </motion.div>
    </div>
  )
}
