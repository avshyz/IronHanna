import type { ReactNode } from 'react'
import { movesOf, type RoutineId } from '../data'
import { getState, routineChanges, workoutAsDone, type CustomWorkout, type Session, type SessionLog, type WorkoutAsDone } from '../store'
import { IconCheck, IconChevron, IconPlay, WorkoutIcon, type BodyFocus } from './Icons'
import { RollingNumber } from './UI'

/** A workout row in an inset list (Home's "This week", the New Workout picker). */
export type WeekRowData = {
  key: string
  program: RoutineId
  day: number
  title: string
  /** routine name, shown when it isn't your path */
  routine?: string
  state: 'done' | 'todo' | 'next' | 'active'
  sub: ReactNode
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

/**
 * "7 exercises · ~50 min": how big a workout is as you'll do it (`workoutAsDone`) — how many exercises, and
 * about how long with the sets and rest you've set for them. Its row and its drawer both say it with this.
 * The minutes roll when they change while they're on screen (an edit in the drawer, a sync).
 */
export function WorkoutSize({ of: w }: { of: Pick<WorkoutAsDone, 'exercises' | 'minutes'> }) {
  const n = w.exercises.length
  return (
    <>
      {n} exercise{n === 1 ? '' : 's'} ·{' '}
      {/* (kept on one line: a rolling number is a box of its own, which a line would otherwise break before) */}
      <span className="workout-minutes">
        ~<RollingNumber value={w.minutes} /> min
      </span>
    </>
  )
}

/** "8 exercises · ~55 min", then "· Done" — or "· edited" when it isn't the program's workout that week */
export function plannedSub(program: RoutineId, week: number, day: number, done = false): ReactNode {
  const edited = !!routineChanges(program, week, day).summary
  return (
    <>
      <WorkoutSize of={workoutAsDone(program, week, day, getState())} />
      {done ? ' · Done' : edited ? ' · edited' : ''}
    </>
  )
}

/** the row of a workout you built (All workouts' "Your workouts", and after this week's workouts on Home) */
export function customWorkoutRow(c: CustomWorkout, week: number, session: Session | null): WeekRowData {
  const active = !!session && session.program === 'custom' && session.day === c.id
  return {
    key: `custom-${c.id}`,
    program: 'custom',
    day: c.id,
    title: c.title,
    state: active ? 'active' : 'todo',
    sub: active ? 'In progress' : <WorkoutSize of={workoutAsDone('custom', week, c.id, getState())} />,
    focus: customFocus(c.exercises),
  }
}

/** the figure on a workout you built: upper or lower body when all its exercises are, otherwise the whole body */
function customFocus(names: string[]): BodyFocus {
  const all = (m: 'Upper' | 'Lower') => names.every((n) => movesOf(n).includes(m))
  return all('Upper') ? 'upper' : all('Lower') ? 'lower' : 'full'
}
