import { useState } from 'react'
import { PROGRAMS, type ProgramId } from '../data'
import { Btn, Sheet } from '../components/UI'
import { actions, getState, useStore } from '../store'
import { sfx } from './sound'

/**
 * Start (or resume) a workout, asking first if a different one is in progress.
 * `open` shows the session screen (push from Home, replace from the picker).
 */
export function useStartWorkout(open: () => void) {
  const session = useStore((s) => s.session)
  const [pending, setPending] = useState<{ program: ProgramId; day: number } | null>(null)
  // already finished this week → ask before doing it again
  const [redo, setRedo] = useState<{ program: ProgramId; day: number } | null>(null)

  const start = (program: ProgramId, day: number) => {
    sfx.next()
    actions.startSession(program, day)
    open()
  }

  /** `confirmed`: the user already chose to redo (e.g. "Do it again" in the preview) — don't ask twice */
  const choose = (program: ProgramId, day: number, confirmed = false) => {
    const s = getState().session
    if (s && s.program === program && s.day === day && s.week === getState().week) open()
    else if (s) setPending({ program, day })
    else if (!confirmed && getState().completed[program]?.[getState().week ?? 1]?.includes(day)) setRedo({ program, day })
    else start(program, day)
  }

  const week = getState().week ?? 1
  const title = (p: { program: ProgramId; day: number } | null) => (p ? PROGRAMS[p.program].weeks[week - 1][p.day].title : '')

  const confirmSheet = (
    <>
    <Sheet open={redo != null} onClose={() => setRedo(null)}>
      <div className="stack gap-8">
        <div className="list center" style={{ padding: 16 }}>
          <div style={{ fontSize: 17, fontWeight: 600 }}>You already did {title(redo)} this week</div>
          <div className="footnote" style={{ marginTop: 6, fontSize: 14 }}>
            Are you sure you want to do it again?
          </div>
        </div>
        <Btn
          className="btn btn-primary btn-block"
          onClick={() => {
            const r = redo!
            setRedo(null)
            start(r.program, r.day)
          }}
        >
          Do It Again
        </Btn>
        <Btn className="btn btn-secondary btn-block" onClick={() => setRedo(null)}>
          Cancel
        </Btn>
      </div>
    </Sheet>
    <Sheet open={pending != null} onClose={() => setPending(null)}>
      <div className="stack gap-8">
        <div className="list center" style={{ padding: 16 }}>
          <div style={{ fontSize: 17, fontWeight: 600 }}>You have a workout in progress</div>
          <div className="footnote" style={{ marginTop: 6, fontSize: 14 }}>
            {session ? PROGRAMS[session.program].weeks[session.week - 1][session.day].title : ''} isn’t finished. Starting {title(pending)} discards it — finished
            exercises stay in your history.
          </div>
        </div>
        <Btn
          className="btn btn-primary btn-block"
          onClick={() => {
            const p = pending!
            setPending(null)
            start(p.program, p.day)
          }}
        >
          Start {title(pending)}
        </Btn>
        <Btn
          className="btn btn-secondary btn-block"
          onClick={() => {
            setPending(null)
            open()
          }}
        >
          Resume Current Workout
        </Btn>
      </div>
    </Sheet>
    </>
  )

  return { choose, confirmSheet }
}
