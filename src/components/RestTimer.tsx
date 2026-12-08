import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { mmss } from '../lib/format'
import { haptic } from '../lib/haptics'
import { easeInOutCSS, easeOut, easeOutCSS, moveUI, tf } from '../lib/motion'
import { sfx } from '../lib/sound'
import { Btn } from './UI'
import { IconTimer } from './Icons'

export interface RestClock {
  active: boolean
  finished: boolean
  /** track still on screen (includes the quick drain after ending early) */
  visible: boolean
  sec: number
  /** absolute end time and length of the rest — the track animates itself from these */
  endsAt: number | null
  total: number
  /** ending early: the bar is draining to the left */
  draining: boolean
  /** on pause: ms left when it was paused (the bar and the seconds hold still); null while running */
  pausedLeft: number | null
  /** end the rest early: the bar drains to the left, then the rest clears */
  stop: () => void
}

const DRAIN_MS = 320

/**
 * Drives a rest countdown from an absolute end time (survives reloads).
 * Nothing runs per frame: the seconds are checked 4×/s, and the track's bar is a single compositor
 * animation (see RestTrack). Ticks for the last 3 seconds, beeps + haptic at zero, then calls onExpire
 * after a short "Go!" beat.
 */
export function useRestClock(endsAt: number | null, total: number, onExpire: () => void, pausedLeft: number | null = null): RestClock {
  const [draining, setDraining] = useState(false)
  const paused = pausedLeft != null
  const secsLeft = () => (paused ? Math.ceil(pausedLeft / 1000) : endsAt == null ? 0 : Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)))
  const [sec, setSec] = useState(secsLeft)
  const lastSec = useRef<number | null>(null)
  const announced = useRef(endsAt != null && endsAt <= Date.now())

  useEffect(() => {
    // new rest started (or cleared): reset bookkeeping; an already-expired rest (after reload) stays silent
    announced.current = endsAt != null && !paused && endsAt <= Date.now()
    lastSec.current = null
    setSec(secsLeft())
    if (endsAt == null || paused) return
    const t = setInterval(() => setSec(secsLeft()), 250)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt, pausedLeft])

  const active = endsAt != null
  // (by the end time itself: the render that starts a countdown still has the last one's seconds, 0, until the
  // effect above catches up — and that render mustn't read as finished, chime and all)
  const finished = active && !paused && sec <= 0 && endsAt <= Date.now()

  useEffect(() => {
    if (!active) return
    if (sec !== lastSec.current) {
      if (lastSec.current != null && sec > 0 && sec <= 3) {
        sfx.tick()
        haptic('rigid')
      }
      lastSec.current = sec
    }
    if (finished && !announced.current) {
      announced.current = true
      sfx.restDone()
      haptic('success')
    }
  }, [sec, finished, active])

  // after hitting zero, show "Go!" briefly, then hand the button back
  useEffect(() => {
    if (!finished) return
    const t = setTimeout(onExpire, 2200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished])

  const stop = () => {
    if (draining) return
    setDraining(true)
    // the track plays the drain; this just clears the rest once it's done (timers, not frames, so a
    // backgrounded tab or locked phone can't leave the rest hanging)
    setTimeout(() => {
      setDraining(false)
      onExpire()
    }, DRAIN_MS + 40)
  }

  return { active: active && !draining, finished: finished && !draining, visible: active, sec, endsAt, total, draining, pausedLeft, stop }
}

/** Thin progress track along the top edge of the bottom bar (Spotify mini-player style). */
export function RestTrack({ clock }: { clock: RestClock }) {
  const fill = useRef<HTMLDivElement>(null)
  const { endsAt, total, visible, draining, pausedLeft } = clock
  // where the bar was when the countdown last changed (+1 min, pause, resume): the next one sweeps from there
  const from = useRef('scaleX(0)')

  // the whole countdown is one Web Animation on the compositor: sweep in (350ms), then drain linearly to
  // zero exactly when the rest ends — no JS per frame for the 1–3 minutes it runs. On pause it holds still.
  useEffect(() => {
    const el = fill.current
    if (endsAt == null) from.current = 'scaleX(0)'
    if (!el || endsAt == null) return
    const totalMs = Math.max(1, total * 1000)
    if (pausedLeft != null) {
      el.style.transform = `scaleX(${Math.min(1, pausedLeft / totalMs)})`
      return () => {
        from.current = el.style.transform
      }
    }
    const remMs = Math.max(0, endsAt - Date.now())
    if (remMs <= 0) {
      el.style.transform = 'scaleX(0)'
      return
    }
    const sweep = Math.min(350, remMs)
    const atSweepEnd = Math.max(0, remMs - sweep) / totalMs
    const anim = el.animate(
      [
        { transform: from.current, easing: easeOutCSS },
        { transform: `scaleX(${atSweepEnd})`, offset: sweep / remMs, easing: 'linear' },
        { transform: 'scaleX(0)' },
      ],
      { duration: remMs, fill: 'forwards' },
    )
    return () => {
      const now = getComputedStyle(el).transform
      from.current = now === 'none' ? 'scaleX(0)' : now
      anim.cancel()
    }
  }, [endsAt, total, visible, pausedLeft])

  // ending early: from wherever the bar is right now, drain quickly to the left
  useEffect(() => {
    const el = fill.current
    if (!el || !draining) return
    const from = getComputedStyle(el).transform
    el.getAnimations().forEach((a) => a.cancel())
    el.animate([{ transform: from === 'none' ? 'scaleX(1)' : from }, { transform: 'scaleX(0)' }], {
      duration: DRAIN_MS,
      easing: easeInOutCSS,
      fill: 'forwards',
    })
  }, [draining])

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="track"
          className="rest-track"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.18, ease: easeOut } }}
          transition={{ duration: 0.25, ease: easeOut }}
          aria-hidden
        >
          <div ref={fill} className="rest-track-fill" style={{ transform: 'scaleX(0)' }} />
          {clock.finished && (
            <motion.div
              className="rest-track-fill"
              style={{ transformOrigin: 'left' }}
              initial={{ opacity: 0.9 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.8, ease: easeOut }}
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** The Rest button: idle → "Rest"; resting → time left (tap to end early); done → "Go!". */
export function RestButton({
  clock,
  onStart,
  seconds,
  primary = false,
}: {
  clock: RestClock
  onStart: () => void
  /** default rest length, shown on the idle button so you know what you'll get */
  seconds?: number
  /** lead button while there are sets left (you tap Rest more than Next) */
  primary?: boolean
}) {
  const state = !clock.active ? 'idle' : clock.finished ? 'done' : 'running'
  const urgent = state === 'running' && clock.sec <= 3
  return (
    <Btn
      className={`btn ${state === 'done' ? 'btn-primary' : state === 'running' ? 'btn-tinted' : primary ? 'btn-primary' : 'btn-secondary'}`}
      hapticKind={null}
      onClick={() => {
        if (state === 'idle') onStart()
        else {
          haptic('tap')
          sfx.tap()
          clock.stop()
        }
      }}
      aria-label={state === 'running' ? `End rest early, ${mmss(clock.sec)} left` : state === 'done' ? 'Rest over' : 'Start rest'}
      style={{ position: 'relative', overflow: 'hidden' }}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={state}
          initial={{ opacity: 0, transform: tf(0, 10, 1, 0) }}
          animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}
          exit={{ opacity: 0, transform: tf(0, -10, 1, 0), transition: { duration: 0.14, ease: easeOut } }}
          transition={state === 'done' ? moveUI : { duration: 0.22, ease: easeOut }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          {state === 'idle' &&
            (seconds ? (
              <>
                Rest <span className="rounded" style={{ fontWeight: 700 }}>{mmss(seconds)}</span>
              </>
            ) : (
              <>
                <IconTimer size={19} /> Rest
              </>
            ))}
          {state === 'running' && (
            <motion.span
              key={urgent ? clock.sec : 'calm'}
              className="rounded"
              style={{ fontWeight: 700, fontSize: 19 }}
              animate={urgent ? { transform: [tf(0, 0, 1, 0), tf(0, 0, 1.12, 0), tf(0, 0, 1, 0)] } : { transform: tf(0, 0, 1, 0) }}
              transition={{ duration: 0.3, ease: easeOut }}
            >
              {mmss(clock.sec)}
            </motion.span>
          )}
          {state === 'done' && <span style={{ fontWeight: 800 }}>Go!</span>}
        </motion.span>
      </AnimatePresence>
    </Btn>
  )
}
