import { useState } from 'react'
import { PROGRAMS, type ProgramId } from '../data'
import { ConfirmSheet } from '../components/ConfirmSheet'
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
    <ConfirmSheet
      open={redo != null}
      onClose={() => setRedo(null)}
      title={`You already did ${title(redo)} this week`}
      message="Are you sure you want to do it again?"
      tone="primary"
      confirmLabel="Do It Again"
      onConfirm={() => {
        const r = redo!
        setRedo(null)
        start(r.program, r.day)
      }}
    />
    <ConfirmSheet
      open={pending != null}
      onClose={() => setPending(null)}
      title="You have a workout in progress"
      message={`${session ? PROGRAMS[session.program].weeks[session.week - 1][session.day].title : ''} isn’t finished. Starting ${title(pending)} discards it — finished exercises stay in your history.`}
      tone="primary"
      confirmLabel={`Start ${title(pending)}`}
      onConfirm={() => {
        const p = pending!
        setPending(null)
        start(p.program, p.day)
      }}
      cancelLabel="Resume Current Workout"
      onCancel={() => {
        setPending(null)
        open()
      }}
    />
    </>
  )

  return { choose, confirmSheet }
}
