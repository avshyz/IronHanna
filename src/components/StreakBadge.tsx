import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { debug } from '../lib/debug'
import { easeOut, popIn, reducedMotion, tf } from '../lib/motion'
import { IconFire } from './Icons'
import { RollingNumber } from './UI'
import { WeekRing } from './WeekRing'

/** the ring's landing pulse (WeekRing's) plays this long after the fill arrives; the ring leaves once it's done */
const PULSE_MS = 360
/** the ring shrinking away */
const ringOut = { duration: 0.26, ease: [0.4, 0, 1, 1] } as const
/** the flame (and the number making room for it) start this far into the ring leaving */
const FLAME_AT = 0.12

/**
 * Whether the streak card shows its flame yet: a week lit before it got here (a launch, lit earlier) has it from
 * the start; one lit just now (`from`, the count shown before, was short of `target`) gets it once the ring's fill
 * has landed and pulsed; one that isn't lit any more (a workout deleted) loses it. Hand `landed` to the badge (it calls `onLanded` on); with the flame from the start there's no fill to wait
 * for, so `onLanded` comes after `delay` seconds instead.
 */
export function useStreakFlame({ done, target, from, delay = 0, onLanded }: { done: number; target: number; from?: number; delay?: number; onLanded?: () => void }) {
  const lit = done >= target
  const [fire, setFire] = useState(() => lit && (from == null || from >= target))
  // (render-time, so it never shows the wrong one)
  if (fire && !lit) setFire(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const fireAtStart = useRef(fire)
  useEffect(() => {
    if (!fireAtStart.current || from == null) return
    const t = setTimeout(() => onLanded?.(), reducedMotion() ? 0 : delay * 1000 * debug.slow)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const landed = () => {
    onLanded?.()
    if (!lit || fire) return
    // the fill has arrived: its pulse plays, then the ring makes way for the flame
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setFire(true), reducedMotion() ? 0 : PULSE_MS * debug.slow)
  }
  return { fire, landed }
}

/**
 * The streak card's badge: this calendar week's workouts toward your weekly goal as a ring, with the streak's
 * weeks in the middle. Once the week is lit (the goal reached) the ring has done its job and goes: it fills,
 * pulses, shrinks away, and the flame pops in beside the number — 🔥 3 — the number sliding over to make room.
 * `fire` and `onLanded` come from useStreakFlame.
 *
 * `from`: the count it showed before (back on Home after a workout): the ring holds that, then fills after `delay`
 * seconds. `weeks` is the streak as it should read right now (the caller moves it on when the fill lands, so it
 * rolls up as the ring pulses).
 */
export function StreakBadge({
  done,
  target,
  weeks,
  fire,
  from,
  delay = 0,
  onLanded,
  size = 56,
  color,
  track,
  label,
}: {
  done: number
  target: number
  weeks: number
  fire: boolean
  from?: number
  delay?: number
  onLanded: () => void
  size?: number
  color: string
  track: string
  label: string
}) {
  // the number: half the badge, the flame as tall as its capitals — both inside the badge's box, so the card keeps
  // its size. In the ring it's a little smaller (two digits keep clear of the ring); it grows as the flame comes in.
  const num = Math.round(size * 0.5)
  const inRing = 0.86
  const icon = Math.round(size * 0.41)
  const gap = 2
  // ring: the number alone in the middle (the row shifted back by half the flame's room); lit: flame + number, centred together
  const shift = (icon + gap) / 2
  const flameIn = { ...popIn, delay: FLAME_AT }
  const slide = fire ? { duration: 0.4, ease: easeOut, delay: FLAME_AT } : { duration: 0.2, ease: easeOut }
  return (
    <div role="img" aria-label={label} className="streak-badge" style={{ width: size, height: size }}>
      <AnimatePresence initial={false}>
        {!fire && (
          <motion.div
            key="ring"
            aria-hidden
            className="streak-badge-ring"
            initial={{ opacity: 0, transform: 'scale(0.6)' }}
            animate={{ opacity: 1, transform: 'scale(1)', transition: { duration: 0.3, ease: easeOut } }}
            exit={{ opacity: 0, transform: 'scale(0.6)', transition: ringOut }}
          >
            <WeekRing done={done} total={target} from={from} delay={delay} onLanded={onLanded} size={size} color={color} track={track} label={label} center={() => null} />
          </motion.div>
        )}
      </AnimatePresence>
      <motion.div
        className="streak-badge-num"
        initial={false}
        animate={{ transform: tf(fire ? 0 : -shift) }}
        transition={slide}
        style={{ gap }}
      >
        <motion.span
          aria-hidden
          className="streak-badge-flame"
          initial={false}
          animate={fire ? { opacity: 1, transform: 'scale(1)' } : { opacity: 0, transform: 'scale(0.4)' }}
          transition={fire ? flameIn : { duration: 0.15, ease: easeOut }}
          style={{ color, width: icon, height: icon }}
        >
          <IconFire size={icon} />
        </motion.span>
        {/* (scaled about its middle, so in the ring it stays centred) */}
        <motion.span
          className="num ring-num streak-weeks"
          initial={false}
          animate={{ transform: `scale(${fire ? 1 : inRing})` }}
          transition={slide}
          style={{ fontSize: num, color: weeks > 0 ? color : undefined }}
        >
          <RollingNumber value={weeks} />
        </motion.span>
      </motion.div>
    </div>
  )
}
