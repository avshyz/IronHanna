import { v, type Infer } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import type { HistoryKind } from '../syncProtocol'
import { daysBook } from './days'
import type { Change, Counter, Numbered, Written } from './records'
import { totalsBook } from './totals'

/*
 * The history: finished workouts (the `workouts` table) and lifts (`lifts`) — what each holds (the app's SessionLog
 * and LogEntry, src/store.ts), how a row travels as a record, and how a push writes one. What an app sends is taken
 * field by field: a missing one gets its empty value, an unknown one (a newer app's) is left out — so a log is
 * never turned away for its shape, and never lost.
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

/* ---------------------------------------------------------------- as records */

/** a row as its record (the app's SessionLog and LogEntry carry their time, and a lift its exercise) */
export const workoutChange = (r: Doc<'workouts'>): Numbered => ({
  key: `workout:${r.t}`,
  ...(r.data && { value: { t: r.t, ...r.data } }),
  updatedAt: r.updatedAt,
  deleted: r.deleted,
  seq: r.seq,
})
export const liftChange = (r: Doc<'lifts'>): Numbered => ({
  key: `lift:${r.t}|${r.ex}`,
  ...(r.data && { value: { t: r.t, ex: r.ex, ...r.data } }),
  updatedAt: r.updatedAt,
  deleted: r.deleted,
  seq: r.seq,
})

/* ---------------------------------------------------------------- written by a push */

/**
 * A push's writes to the history: each change to a workout or a lift (the later one wins; a tie keeps the
 * server's), with what follows from it — a deleted workout's lifts deleted too, each exercise's totals, the
 * workouts' dates — gathered, and written once by `save`.
 */
export function logsWriter(ctx: MutationCtx, userId: Id<'users'>, seq: Counter) {
  const totals = totalsBook(ctx, userId)
  const days = daysBook(ctx, userId)

  /** a workout's deletion takes its lifts with it (the phone may keep none of them): each marked deleted, numbered on */
  async function dropLiftsOf(workout: Doc<'workouts'> | null, updatedAt: number) {
    const sid = workout?.data?.startedAt
    if (sid == null) return
    const lifts = await ctx.db
      .query('lifts')
      .withIndex('by_userId_and_t_and_ex', (q) => q.eq('userId', userId).gte('t', sid).lte('t', workout!.t))
      .take(200)
    for (const l of lifts) {
      if (l.deleted || l.data?.sid !== sid || l.updatedAt >= updatedAt) continue
      await ctx.db.replace(l._id, { userId, t: l.t, ex: l.ex, updatedAt, deleted: true, seq: seq.next() })
      await totals.remove(l.ex, l.t, l.data.weight)
    }
  }

  return {
    async write(h: { kind: HistoryKind; t: number; ex?: string }, c: Change): Promise<Written> {
      if (h.kind === 'workout') {
        const row = await ctx.db
          .query('workouts')
          .withIndex('by_userId_and_t', (q) => q.eq('userId', userId).eq('t', h.t))
          .unique()
        if (row && row.updatedAt >= c.updatedAt) return 'older'
        const doc = { userId, t: h.t, ...(!c.deleted && { data: workoutOf(c.value) }), updatedAt: c.updatedAt, deleted: c.deleted, seq: seq.next() }
        if (row) await ctx.db.replace(row._id, doc)
        else await ctx.db.insert('workouts', doc)
        if (c.deleted) {
          await days.remove(h.t)
          await dropLiftsOf(row, c.updatedAt)
        } else await days.add(h.t)
        return 'written'
      }
      const ex = h.ex!
      const row = await ctx.db
        .query('lifts')
        .withIndex('by_userId_and_t_and_ex', (q) => q.eq('userId', userId).eq('t', h.t).eq('ex', ex))
        .unique()
      if (row && row.updatedAt >= c.updatedAt) return 'older'
      const data = c.deleted ? undefined : liftOf(c.value)
      const doc = { userId, t: h.t, ex, ...(data && { data }), updatedAt: c.updatedAt, deleted: c.deleted, seq: seq.next() }
      if (row) await ctx.db.replace(row._id, doc)
      else await ctx.db.insert('lifts', doc)
      if (row?.data && !row.deleted) await totals.remove(ex, row.t, row.data.weight)
      if (data) await totals.add(ex, h.t, data.weight)
      return 'written'
    },
    async save() {
      await totals.save()
      await days.save()
    },
  }
}
