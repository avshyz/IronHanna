import { v, type Infer } from 'convex/values'

/*
 * What a finished workout and a lift hold (the app's SessionLog and LogEntry, src/store.ts), as the `workouts` and
 * `lifts` tables keep them. What an app sends is taken field by field: a missing one gets its empty value, an
 * unknown one (a newer app's) is left out — so a log is never turned away for its shape, and never lost.
 */

/** one lift: the exercise and its time are the row's own (`ex`, `t`) */
export const liftData = v.object({
  /** when the workout it was logged in started */
  sid: v.optional(v.number()),
  program: v.string(),
  week: v.number(),
  day: v.number(),
  /** kg (null: none — a bodyweight exercise) */
  weight: v.union(v.null(), v.number()),
  sets: v.number(),
  reps: v.number(),
  unit: v.union(v.literal('reps'), v.literal('sec')),
})
export type LiftData = Infer<typeof liftData>

/** one exercise of a finished workout: done or skipped, what was done instead, added that day or to the workout */
export const workoutExercise = v.object({
  /** the planned exercise */
  ex: v.string(),
  done: v.boolean(),
  /** the substitute done in its place */
  as: v.optional(v.string()),
  /** added on top of the program */
  added: v.optional(v.boolean()),
  /** sets done */
  sets: v.optional(v.number()),
})

/** one finished workout: the row's own time (`t`) is when it finished */
export const workoutData = v.object({
  startedAt: v.optional(v.number()),
  program: v.string(),
  week: v.number(),
  day: v.number(),
  done: v.number(),
  skipped: v.number(),
  sets: v.number(),
  /** kg lifted */
  volume: v.number(),
  durationSec: v.number(),
  /** records broken */
  prs: v.optional(v.array(v.object({ ex: v.string(), weight: v.number(), prev: v.number() }))),
  /** each exercise, in the order done */
  exercises: v.optional(v.array(workoutExercise)),
})
export type WorkoutData = Infer<typeof workoutData>

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const num = (x: unknown) => (isNum(x) ? x : 0)
const str = (x: unknown) => (typeof x === 'string' ? x : '')

/** a lift, as the app sent it (with or without its `t` and `ex`) */
export function liftOf(x: unknown): LiftData {
  const o = isObj(x) ? x : {}
  return {
    ...(isNum(o.sid) && { sid: o.sid }),
    program: str(o.program),
    week: num(o.week),
    day: num(o.day),
    weight: isNum(o.weight) ? o.weight : null,
    sets: num(o.sets),
    reps: num(o.reps),
    unit: o.unit === 'sec' ? 'sec' : 'reps',
  }
}

/** a finished workout, as the app sent it (with or without its `t`) */
export function workoutOf(x: unknown): WorkoutData {
  const o = isObj(x) ? x : {}
  return {
    ...(isNum(o.startedAt) && { startedAt: o.startedAt }),
    program: str(o.program),
    week: num(o.week),
    day: num(o.day),
    done: num(o.done),
    skipped: num(o.skipped),
    sets: num(o.sets),
    volume: num(o.volume),
    durationSec: num(o.durationSec),
    ...(Array.isArray(o.prs) && { prs: o.prs.filter(isObj).map((p) => ({ ex: str(p.ex), weight: num(p.weight), prev: num(p.prev) })) }),
    ...(Array.isArray(o.exercises) && {
      exercises: o.exercises.filter(isObj).map((e) => ({
        ex: str(e.ex),
        done: e.done === true,
        ...(typeof e.as === 'string' && { as: e.as }),
        ...(e.added === true && { added: true }),
        ...(isNum(e.sets) && { sets: e.sets }),
      })),
    }),
  }
}

/** why a current-state record's value can't be kept in its typed map (weights are numbers…), or null */
export function stateProblem(kind: string, value: unknown): string | null {
  switch (kind) {
    case 'weight':
    case 'cycle':
      return isNum(value) ? null : 'value'
    case 'pin':
      return typeof value === 'string' ? null : 'value'
    case 'freeze':
      return typeof value === 'boolean' ? null : 'value'
    case 'done':
      return Array.isArray(value) && value.every(isNum) ? null : 'value'
    default:
      return null
  }
}
