import { useEffect, useRef, useState } from 'react'
import { haptic } from '../lib/haptics'
import { reducedMotion } from '../lib/motion'
import { sfx, unlockAudio } from '../lib/sound'
import { IconCheck, IconPlay } from './Icons'
import { useRestClock } from './RestTimer'
import { Btn } from './UI'
import { DROP_MS, WeekRing } from './WeekRing'

/** the button's size, ring included (px) */
const SIZE = 168

/**
 * The timer of an exercise held for time (a plank), in the middle of the exercise screen. One button, three faces
 * that morph into each other (rule 5): play → the seconds left → a check → play again. (The seconds just change,
 * as a clock's do: no roll.)
 *
 * Play starts the hold: the ring fills at an even pace while the seconds run down — ticks for the last three and a
 * chime at zero, as the rest does (`useRestClock`). At zero the set is done: `onDone` logs it (and starts the
 * rest), the seconds turn into a check, and a couple of seconds later the check turns back into play, for the next
 * set. A tap while holding stops it, and nothing is counted.
 */
export function HoldButton({ seconds, onStart, onDone }: { seconds: number; onStart?: () => void; onDone: () => void }) {
  const [endsAt, setEndsAt] = useState<number | null>(null)
  // (once it's done, the clock gives it its "Go!" beat — the check — then hands the button back)
  const clock = useRestClock(endsAt, seconds, () => setEndsAt(null))
  const state = endsAt == null ? 'idle' : clock.finished ? 'done' : 'holding'
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    if (state === 'done') done.current()
  }, [state])

  // handed back after a check: the ring drops away (WeekRing's `drop`), and as it lands the disc gives a bounce
  // — one WAAPI animation, the wait held at the start of its keyframes (transform only: rule 7)
  const disc = useRef<HTMLSpanElement>(null)
  const was = useRef(state)
  useEffect(() => {
    const from = was.current
    was.current = state
    if (from !== 'done' || state !== 'idle' || reducedMotion()) return
    const up = 110
    const down = 280
    const total = DROP_MS + up + down
    const anim = disc.current?.animate(
      [
        { transform: 'scale(1)', offset: 0 },
        { transform: 'scale(1)', offset: DROP_MS / total, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        { transform: 'scale(1.08)', offset: (DROP_MS + up) / total, easing: 'cubic-bezier(0.45, 0, 0.55, 1)' },
        { transform: 'scale(1)', offset: 1 },
      ],
      { duration: total, easing: 'linear' },
    )
    return () => anim?.cancel()
  }, [state])

  return (
    <Btn
      className={`hold ${state}`}
      hapticKind={null}
      press={0.96}
      style={{ width: SIZE, height: SIZE }}
      aria-label={state === 'idle' ? `Start the ${seconds} s hold` : state === 'holding' ? `Stop the hold, ${clock.sec || seconds} s left` : 'Hold done'}
      onClick={() => {
        if (state === 'done') return
        if (state === 'holding') {
          haptic('tap')
          sfx.tap()
          return setEndsAt(null)
        }
        unlockAudio()
        haptic('medium')
        sfx.select()
        onStart?.()
        setEndsAt(Date.now() + seconds * 1000)
      }}
    >
      {/* the ring fills over the hold, stays full on the check, and drops away as play comes in */}
      <span className="hold-ring" aria-hidden>
        <WeekRing done={state === 'idle' ? 0 : 1} total={1} fillMs={state === 'holding' ? seconds * 1000 : undefined} drop size={SIZE} label="" center={() => null} />
      </span>
      <span ref={disc} className="hold-disc" aria-hidden>
        <span className={`hold-face hold-play ${state === 'idle' ? 'on' : ''}`}>
          <IconPlay size={46} />
        </span>
        {/* (the seconds read 0 for the one render that starts the hold, before the clock catches up: the whole hold) */}
        <span className={`hold-face hold-sec ${state === 'holding' ? 'on' : ''}`}>
          {(state === 'holding' && clock.sec) || seconds}
          <span className="hold-unit">s</span>
        </span>
        <span className={`hold-face ${state === 'done' ? 'on' : ''}`}>
          <IconCheck size={46} />
        </span>
      </span>
    </Btn>
  )
}
