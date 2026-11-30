import { animate, AnimatePresence, motion, useAnimationFrame, useMotionValue, type MotionValue } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { mmss } from '../lib/format'
import { haptic } from '../lib/haptics'
import { easeInOut, easeOut, springUI } from '../lib/motion'
import { sfx } from '../lib/sound'
import { Btn } from './UI'
import { IconTimer } from './Icons'

export interface RestClock {
  active: boolean
  finished: boolean
  /** track still on screen (includes the quick drain after ending early) */
  visible: boolean
  sec: number
  /** 1 → 0 as the rest runs out; updated every frame without re-rendering */
  progress: MotionValue<number>
  /** end the rest early: the bar drains to the left, then the rest clears */
  stop: () => void
}

/**
 * Drives a rest countdown from an absolute end time (survives reloads).
 * React re-renders once per second; the progress motion value updates every frame.
 * Ticks for the last 3 seconds, beeps + haptic at zero, then calls onExpire after a short "Go!" beat.
 */
export function useRestClock(endsAt: number | null, total: number, onExpire: () => void): RestClock {
  const progress = useMotionValue(1)
  // while a fill-in / drain animation owns the bar, the frame loop keeps its hands off
  const scripted = useRef(false)
  const [draining, setDraining] = useState(false)
  const secsLeft = () => (endsAt == null ? 0 : Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)))
  const [sec, setSec] = useState(secsLeft)
  const lastSec = useRef<number | null>(null)
  const announced = useRef(endsAt != null && endsAt <= Date.now())

  useAnimationFrame(() => {
    if (endsAt == null) return
    const rem = Math.max(0, (endsAt - Date.now()) / 1000)
    if (!scripted.current) progress.set(total > 0 ? rem / total : 0)
    const s = Math.ceil(rem)
    if (s !== sec) setSec(s)
  })

  useEffect(() => {
    // new rest started (or cleared): reset bookkeeping; an already-expired rest (after reload) stays silent
    announced.current = endsAt != null && endsAt <= Date.now()
    lastSec.current = null
    setSec(secsLeft())
    if (endsAt != null && endsAt > Date.now()) {
      // new rest: the bar sweeps in from the left, then hands over to the clock
      scripted.current = true
      progress.set(0)
      const target = () => (total > 0 ? Math.max(0, (endsAt - Date.now()) / 1000) / total : 0)
      const c = animate(progress, target(), { duration: 0.35, ease: easeOut, onComplete: () => (scripted.current = false) })
      return () => {
        c.stop()
        scripted.current = false
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt])

  const active = endsAt != null
  const finished = active && sec <= 0

  useEffect(() => {
    if (!active) return
    if (sec !== lastSec.current) {
      if (lastSec.current != null && sec > 0 && sec <= 3) {
        sfx.tick()
        haptic('tap')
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
    scripted.current = true
    setDraining(true)
    let done = false
    const finishDrain = () => {
      if (done) return
      done = true
      scripted.current = false
      setDraining(false)
      onExpire()
    }
    // time "drains" out of the bar to the left, quickly
    animate(progress, 0, { duration: 0.32, ease: easeInOut, onComplete: finishDrain })
    // frames can stall (backgrounded tab / locked phone) — never leave the rest hanging
    setTimeout(finishDrain, 380)
  }

  return { active: active && !draining, finished: finished && !draining, visible: active, sec, progress, stop }
}

/** Thin progress track along the top edge of the bottom bar (Spotify mini-player style). */
export function RestTrack({ clock }: { clock: RestClock }) {
  return (
    <AnimatePresence>
      {clock.visible && (
        <motion.div
          key="track"
          className="rest-track"
          initial={{ opacity: 0, scaleY: 0 }}
          animate={{ opacity: 1, scaleY: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.3, ease: easeOut } }}
          transition={{ duration: 0.25, ease: easeOut }}
          aria-hidden
        >
          <motion.div className="rest-track-fill" style={{ scaleX: clock.progress }} />
          {clock.finished && (
            <motion.div
              className="rest-track-fill"
              style={{ transformOrigin: 'left' }}
              initial={{ opacity: 0.9, scaleX: 1 }}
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
          initial={{ opacity: 0, y: 10, filter: 'blur(2px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -10, filter: 'blur(2px)', transition: { duration: 0.14, ease: easeOut } }}
          transition={state === 'done' ? springUI : { duration: 0.22, ease: easeOut }}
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
              animate={urgent ? { scale: [1, 1.12, 1] } : { scale: 1 }}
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
