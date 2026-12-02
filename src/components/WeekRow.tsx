import { estimateMinutes, type ProgramId, type Workout } from '../data'
import { getState, plannedWorkout, routineChanges, type SessionLog } from '../store'
import { IconCheck, IconChevron, IconPlay, WorkoutIcon, type BodyFocus } from './Icons'

/** A workout row in an inset list (Home's "This week", the New Workout picker). */
export type WeekRowData = {
  key: string
  program: ProgramId
  day: number
  title: string
  /** routine name, shown when it isn't your path */
  routine?: string
  state: 'done' | 'todo' | 'next' | 'active'
  sub: string
  /** exercises left undone in that workout (swaps count as done) */
  skipped?: number
  /** the logged workout behind a done row — swipe left to delete it */
  log?: SessionLog
  focus: BodyFocus
}

/** The row's content; the SwipeRow around it handles taps. */
export function WeekRow({ row }: { row: WeekRowData }) {
  const { state } = row
  return (
    <div className="cell" style={{ minHeight: 58 }}>
      <span
        className="cell-icon"
        style={{
          background: state === 'done' ? 'var(--accent)' : state === 'next' || state === 'active' ? 'var(--accent-soft)' : 'var(--surface-2)',
          color: state === 'done' ? 'var(--accent-ink)' : 'var(--accent)',
        }}
      >
        {state === 'done' ? <IconCheck size={16} /> : <WorkoutIcon focus={row.focus} size={24} />}
      </span>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="cell-title" style={{ fontSize: 16, fontWeight: state === 'next' || state === 'active' ? 600 : 400 }}>
          {row.title}
          {row.routine && <span className="footnote"> · {row.routine}</span>}
        </div>
        <div className="cell-sub" style={state === 'active' ? { color: 'var(--accent)' } : undefined}>
          {row.sub}
          {!!row.skipped && <span style={{ color: 'var(--skip)' }}> · {row.skipped} skipped</span>}
        </div>
      </div>
      {state === 'active' ? (
        <span className="chip" style={{ height: 26, fontSize: 12, background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 600 }}>
          <IconPlay size={11} /> Resume
        </span>
      ) : (
        /* tinted so the row reads as tappable (it opens the workout); a bit stronger on the one that's up next */
        <span className="cell-chevron" style={{ color: 'var(--accent)', opacity: state === 'next' ? 1 : 0.7 }}>
          <IconChevron size={16} />
        </span>
      )}
    </div>
  )
}

/** "7 exercises · ~50 min" */
export const workoutSize = (w: Workout) => `${w.exercises.length} exercises · ~${estimateMinutes(w)} min`

/** "8 exercises · ~55 min", then "· Done" — or "· edited" when you've changed this workout */
export function plannedSub(program: ProgramId, week: number, day: number, done = false) {
  const w = plannedWorkout(program, week, day, getState())
  const edited = !!routineChanges(program, day).summary
  return `${workoutSize(w)}${done ? ' · Done' : edited ? ' · edited' : ''}`
}
