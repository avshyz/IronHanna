import { v } from 'convex/values'
import { query } from './_generated/server'
import { caller, userOf } from './lib/auth'
import { liftData } from './lib/logs'
import { PAGE, summed } from './syncProtocol'

/*
 * The lifts the phone doesn't keep: those older than its window (syncProtocol.ts LIFT_WINDOW_WEEKS), for an
 * exercise's progress. `lifts` is indexed by exercise and date, so a query reads only that exercise's lifts, however
 * long the person has been training. Always the signed-in person's own.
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

/** an exercise's lifts before `before`, summed up (syncProtocol.ts `summed`): how many, the first and last with a weight, the heaviest */
export const exerciseStats = query({
  args: { ex: v.string(), before: v.number() },
  returns: v.object({
    count: v.number(),
    first: v.union(v.null(), v.object({ t: v.number(), weight: v.number() })),
    last: v.union(v.null(), v.object({ t: v.number(), weight: v.number() })),
    best: v.union(v.null(), v.number()),
  }),
  handler: async (ctx, { ex, before }) => {
    const user = await userOf(ctx, await caller(ctx))
    if (!user) return summed([])
    // (one exercise's lifts: a few hundred a year, so years of them stay well inside a query's reads)
    const rows = await ctx.db
      .query('lifts')
      .withIndex('by_userId_and_ex_and_t', (q) => q.eq('userId', user._id).eq('ex', ex).gte('t', 0).lt('t', before))
      .collect()
    return summed(rows.flatMap((r) => (r.data && !r.deleted ? [{ t: r.t, weight: r.data.weight }] : [])))
  },
})
