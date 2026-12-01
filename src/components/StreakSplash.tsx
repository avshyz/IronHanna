import { motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { debug } from '../lib/debug'
import { haptic } from '../lib/haptics'
import { easeOut, popIn, tf } from '../lib/motion'
import { sfx } from '../lib/sound'
import { IconFire } from './Icons'
import { RollingNumber } from './UI'

// The beats, in seconds. Each one gets room to land before the next: this is a rare reward, not UI.
const FIRE_AT = 0.3 // the screen has faded; the flame grows in
const NUMBER_AT = 1.3 // …a beat later, the streak as it was
const COUNT_AT = 2.7 // …time to read it, then it ticks over
const DONE_AT = 5.0 // …and time to enjoy the new number

const EMBER_COLORS = ['#ff9f0a', '#ffd60a', '#ff6b00', '#fff3c4']

/**
 * The beat you get when a workout lights this calendar week's streak: everything fades to black, a flame grows
 * in, the streak as it was appears, and then it ticks over — the flame flares (it catches fire if this is the
 * first week), embers fly up and the new number drops in. Plays once and calls `onDone`; a tap anywhere skips
 * it. Sits over the whole screen it is rendered in.
 * Everything is transform/opacity with cubic-bezier easings or explicit keyframes (compositor on iPhone).
 * States are driven by `animate` from flags, not `initial`: an AnimatePresence initial={false} above would
 * swallow `initial`.
 */
export function StreakSplash({ from, to, onDone }: { from: number; to: number; onDone: () => void }) {
  const [shown, setShown] = useState(false)
  const [n, setN] = useState(from)
  const counted = n !== from
  // no streak yet: the flame starts unlit (grey) and catches fire when the number ticks over
  const lit = from > 0 || counted
  const done = useRef(false)
  const finish = () => {
    if (done.current) return
    done.current = true
    onDone()
  }
  useEffect(() => {
    const at = (s: number) => s * 1000 * debug.slow
    const r = requestAnimationFrame(() => setShown(true))
    const t0 = setTimeout(() => haptic('tap'), at(FIRE_AT + 0.25))
    const t1 = setTimeout(() => {
      setN(to)
      sfx.streak()
      haptic('success')
    }, at(COUNT_AT))
    const t2 = setTimeout(finish, at(DONE_AT))
    return () => {
      cancelAnimationFrame(r)
      ;[t0, t1, t2].forEach(clearTimeout)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // embers thrown up out of the flame as it flares
  const embers = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => ({
        id: i,
        x: (Math.random() - 0.5) * 190,
        y: -(90 + Math.random() * 150),
        size: 4 + Math.random() * 5,
        color: EMBER_COLORS[i % EMBER_COLORS.length],
        delay: Math.random() * 0.18,
        dur: 0.9 + Math.random() * 0.6,
      })),
    [],
  )

  return (
    <div className="streak-splash" role="status" aria-label={`${to} week streak`} onPointerDown={finish}>
      <motion.div className="streak-splash-bg" initial={false} animate={{ opacity: shown ? 1 : 0 }} transition={{ duration: 0.35, ease: easeOut }} />

      <div className="streak-splash-flame">
        {/* glow: faint while unlit, flares out and stays bigger once the streak has counted up */}
        <motion.div
          className="streak-splash-glow"
          initial={false}
          animate={{
            opacity: !shown ? 0 : counted ? 1 : lit ? 0.6 : 0.18,
            transform: !shown ? tf(0, 0, 0.6) : counted ? [tf(0, 0, 1), tf(0, 0, 1.7), tf(0, 0, 1.3)] : tf(0, 0, 1),
          }}
          transition={!shown ? { duration: 0 } : counted ? { duration: 0.9, ease: easeOut } : { duration: 0.7, ease: easeOut, delay: FIRE_AT }}
        />
        {/* grows in; swells once as the number ticks over */}
        <motion.div
          className="streak-splash-fire"
          initial={false}
          animate={{
            opacity: shown ? 1 : 0,
            transform: !shown ? tf(0, 0, 0.5) : counted ? [tf(0, 0, 1), tf(0, 0, 1.28), tf(0, 0, 1.08)] : tf(0, 0, 1),
          }}
          transition={!shown ? { duration: 0 } : counted ? { duration: 0.7, ease: easeOut } : { ...popIn, duration: 0.65, delay: FIRE_AT }}
        >
          {/* …and never quite holds still */}
          <motion.div
            className="streak-splash-flicker"
            animate={{ transform: ['scale(1) rotate(0deg)', 'scale(1.05) rotate(-2.5deg)', 'scale(0.98) rotate(2deg)', 'scale(1.04) rotate(-1.5deg)', 'scale(1) rotate(0deg)'] }}
            transition={{ duration: 1.7, ease: 'easeInOut', repeat: Infinity }}
          >
            <span className="streak-splash-unlit">
              <IconFire size={124} />
            </span>
            <motion.span className="streak-splash-lit" initial={false} animate={{ opacity: lit ? 1 : 0 }} transition={{ duration: 0.3, ease: easeOut }}>
              <IconFire size={124} />
            </motion.span>
          </motion.div>
        </motion.div>
        {counted &&
          embers.map((e) => (
            <motion.span
              key={e.id}
              className="streak-splash-ember"
              style={{ width: e.size, height: e.size, background: e.color }}
              initial={{ opacity: 0, transform: 'translate3d(0px, 0px, 0) scale(1)' }}
              animate={{
                opacity: [0, 1, 0],
                transform: ['translate3d(0px, 0px, 0) scale(1)', `translate3d(${e.x * 0.7}px, ${e.y * 0.75}px, 0) scale(1)`, `translate3d(${e.x}px, ${e.y}px, 0) scale(0.3)`],
              }}
              transition={{ duration: e.dur, delay: e.delay, ease: 'easeOut', times: [0, 0.35, 1] }}
            />
          ))}
      </div>

      <motion.div
        className="streak-splash-num"
        initial={false}
        animate={{
          opacity: shown ? 1 : 0,
          transform: !shown ? tf(0, 14) : counted ? [tf(0, 0, 1), tf(0, 0, 1.16), tf(0, 0, 1)] : tf(0, 0),
        }}
        transition={!shown ? { duration: 0 } : counted ? { duration: 0.55, ease: easeOut } : { duration: 0.45, ease: easeOut, delay: NUMBER_AT }}
      >
        <RollingNumber value={n} travel={90} duration={0.5} />
      </motion.div>
      {/* reads with the number above it — "2 week streak" → "3 week streak" — so it arrives with the number,
          and takes the flame's colour once the streak is lit */}
      <motion.div
        className={`streak-splash-label ${lit ? 'lit' : ''}`}
        initial={false}
        animate={{ opacity: shown ? 1 : 0, transform: shown ? tf(0, 0) : tf(0, 10) }}
        transition={shown ? { duration: 0.45, ease: easeOut, delay: NUMBER_AT + 0.12 } : { duration: 0 }}
      >
        week streak
      </motion.div>
    </div>
  )
}
