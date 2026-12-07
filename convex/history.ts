import { v } from 'convex/values'
import { query } from './_generated/server'
import { caller, userOf } from './lib/auth'
import { liftData, workoutData } from './lib/logs'
import { MAX_STATS, PAGE } from './syncProtocol'

/*
 * What the phone doesn't keep (syncProtocol.ts LIFTS_KEPT, WORKOUT_LOG_WEEKS), asked for when a screen needs it: an
 * exercise's older lifts and their totals, the dates of a year's workouts, an older day's workouts. Each reads
 * through an index only what it answers, however long the person has been training. Always the signed-in person's own.
 */

/** a lift as the app keeps it (src/store.ts LogEntry) */
const liftEntry = v.object({ t: v.number(), ex: v.string(), ...liftData.fields })

/** an exercise's lifts before `before`, newest first, a page at a time (`before` of the next page: the last one's `t`) */
export const liftsOf = query({
  args: { ex: v.string(), before: v.number(), limit: v.number() },
  returns: v.object({ lifts: v.array(liftEntry), more: v.boolean() }),
  handler: async (ctx, { ex, before, limit }) => {
    const user = await userOf(ctx, await caller(ctx))
    if (!user) return { lifts: [], more: false }
    const n = Number.isSafeInteger(limit) ? Math.min(Math.max(limit, 1), PAGE) : PAGE
    const rows = await ctx.db
      .query('lifts')
      .withIndex('by_userId_and_ex_and_t', (q) => q.eq('userId', user._id).eq('ex', ex).gte('t', 0).lt('t', before))
      .order('desc')
      .take(n + 1)
    const lifts = rows.slice(0, n).flatMap((r) => (r.data && !r.deleted ? [{ t: r.t, ex: r.ex, ...r.data }] : []))
    return { lifts, more: rows.length > n }
  },
})

/**
 * Exercises' lifts before a time each (`before`: the oldest the phone holds of it), summed up: how many, the first
 * and last with a weight — and the heaviest ever, which records are measured against. In one call for a screen's
 * exercises: each from its running totals (lib/totals.ts) and its few lifts from `before` on, so it reads a handful
 * of rows per exercise however long the person has trained.
 */
export const exerciseStats = query({
  args: { items: v.array(v.object({ ex: v.string(), before: v.number() })) },
  returns: v.array(
    v.object({
      ex: v.string(),
      count: v.number(),
      first: v.union(v.null(), v.object({ t: v.number(), weight: v.number() })),
      last: v.union(v.null(), v.object({ t: v.number(), weight: v.number() })),
      best: v.union(v.null(), v.number()),
    }),
  ),
  handler: async (ctx, { items }) => {
    if (items.length > MAX_STATS) throw new Error(`at most ${MAX_STATS} exercises at a time`)
    const user = await userOf(ctx, await caller(ctx))
    return Promise.all(
      items.map(async ({ ex, before }) => {
        const none = { ex, count: 0, first: null, last: null, best: null }
        if (!user) return none
        const totals = await ctx.db
          .query('exerciseTotals')
          .withIndex('by_userId_and_ex', (q) => q.eq('userId', user._id).eq('ex', ex))
          .unique()
        if (!totals) return none
        // the lifts from `before` on (the phone has them): left out of the count
        const recent = await ctx.db
          .query('lifts')
          .withIndex('by_userId_and_ex_and_t', (q) => q.eq('userId', user._id).eq('ex', ex).gte('t', before))
          .collect()
        const count = totals.count - recent.filter((r) => !r.deleted && r.data).length
        const first = totals.first && totals.first.t < before ? totals.first : null
        let last = totals.last && totals.last.t < before ? totals.last : null
        if (first && !last) {
          // the last with a weight is among the phone's: the one before them, newest first (usually the first row read)
          for await (const r of ctx.db
            .query('lifts')
            .withIndex('by_userId_and_ex_and_t', (q) => q.eq('userId', user._id).eq('ex', ex).lt('t', before))
            .order('desc')) {
            if (!r.deleted && r.data?.weight != null) {
              last = { t: r.t, weight: r.data.weight }
              break
            }
          }
        }
        return { ex, count, first, last, best: totals.best?.weight ?? null }
      }),
    )
  },
})

/**
 * The dates of the workouts from `from` on (each one's finishing time, in order) — the heatmap's and the streak's —
 * and how many workouts there have been in all. A row per year: a few small rows.
 */
export const workoutDays = query({
  args: { from: v.number() },
  returns: v.object({ days: v.array(v.number()), total: v.number() }),
  handler: async (ctx, { from }) => {
    const user = await userOf(ctx, await caller(ctx))
    if (!user) return { days: [], total: 0 }
    const years = await ctx.db
      .query('workoutDays')
      .withIndex('by_userId_and_year', (q) => q.eq('userId', user._id))
      .collect()
    return { days: years.flatMap((y) => y.days.filter((t) => t >= from)), total: years.reduce((n, y) => n + y.days.length, 0) }
  },
})

/** the workouts that finished between `from` and `to` (a day the phone keeps no log of: the heatmap's) */
export const workoutsOn = query({
  args: { from: v.number(), to: v.number() },
  returns: v.array(v.object({ t: v.number(), ...workoutData.fields })),
  handler: async (ctx, { from, to }) => {
    const user = await userOf(ctx, await caller(ctx))
    if (!user) return []
    const rows = await ctx.db
      .query('workouts')
      .withIndex('by_userId_and_t', (q) => q.eq('userId', user._id).gte('t', from).lt('t', to))
      .take(50)
    return rows.flatMap((r) => (r.data && !r.deleted ? [{ t: r.t, ...r.data }] : []))
  },
})

