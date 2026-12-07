import { v } from 'convex/values'
import { query } from './_generated/server'
import { caller, userOf } from './lib/auth'
import { PAGE, summed } from './syncProtocol'

/*
 * The history the phone doesn't keep: lifts older than its window (syncProtocol.ts LIFT_WINDOW_WEEKS), for an
 * exercise's progress. Indexed by exercise and date, so a query reads only that exercise's lifts, however long the
 * person has been training. Always the signed-in person's own.
 */

/** an exercise's lifts before `before`, newest first, a page at a time (`before` of the next page: the last one's `t`) */
export const liftsOf = query({
  args: { ex: v.string(), before: v.number(), limit: v.number() },
  returns: v.object({ lifts: v.array(v.any()), more: v.boolean() }),
  handler: async (ctx, { ex, before, limit }) => {
    const user = await userOf(ctx, await caller(ctx))
    if (!user) return { lifts: [], more: false }
    const n = Number.isSafeInteger(limit) ? Math.min(Math.max(limit, 1), PAGE) : PAGE
    const rows = await ctx.db
      .query('history')
      .withIndex('by_userId_and_ex_and_t', (q) => q.eq('userId', user._id).eq('ex', ex).gte('t', 0).lt('t', before))
      .order('desc')
      .take(n + 1)
    return { lifts: rows.slice(0, n).filter((r) => !r.deleted).map((r) => r.value), more: rows.length > n }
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
      .query('history')
      .withIndex('by_userId_and_ex_and_t', (q) => q.eq('userId', user._id).eq('ex', ex).gte('t', 0).lt('t', before))
      .collect()
    return summed(rows.filter((r) => !r.deleted).map((r) => r.value as { t: number; weight: number | null }))
  },
})
