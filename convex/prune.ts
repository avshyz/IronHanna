import { v } from 'convex/values'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { internalAction, internalMutation, type MutationCtx } from './_generated/server'

/*
 * Deletions are kept a while, then cleaned up (crons.ts: daily). A deleted workout or lift keeps its row, and a
 * deleted setting its stamp, so that every device hears of the deletion; after PRUNE_AFTER_DAYS they go, so storage
 * doesn't grow with every deletion. A device whose place is before the latest deletion cleaned up
 * (`users.prunedSeq`) can't hear of it any more: its next pull tells it to download afresh (sync.ts `pull`:
 * `resync`), and it lets go of what the server no longer has (src/sync/engine.ts).
 * Also emptied: protocol 1's `records` (an updated app uploads afresh). By hand: `npx convex run prune:run` (the
 * deploy key can't run internal functions, so the deploy workflow doesn't).
 */

export const PRUNE_AFTER_DAYS = 90
const BATCH = 200
const stage = v.union(v.literal('workouts'), v.literal('lifts'), v.literal('content'), v.literal('legacy'))
type Stage = 'workouts' | 'lifts' | 'content' | 'legacy'
type Next = { stage: Stage; cursor: string | null } | null

/** each person's `prunedSeq` raised to the latest number cleaned up */
async function mark(ctx: MutationCtx, pruned: Map<Id<'users'>, number>) {
  for (const [userId, seq] of pruned) {
    const user = await ctx.db.get(userId)
    if (user && !((user.prunedSeq ?? 0) >= seq)) await ctx.db.patch(userId, { prunedSeq: seq })
  }
}

/** one batch of the cleanup: deletions from before `before`; where the next batch starts (null: done) */
export const batch = internalMutation({
  args: { before: v.number(), stage, cursor: v.union(v.null(), v.string()) },
  returns: v.union(v.null(), v.object({ stage, cursor: v.union(v.null(), v.string()) })),
  handler: async (ctx, { before, stage, cursor }): Promise<Next> => {
    const pruned = new Map<Id<'users'>, number>()
    const cleaned = (userId: Id<'users'>, seq: number) => pruned.set(userId, Math.max(pruned.get(userId) ?? 0, seq))

    if (stage === 'workouts' || stage === 'lifts') {
      // (each batch starts again from the oldest: the ones before it are gone)
      const rows =
        stage === 'workouts'
          ? await ctx.db
              .query('workouts')
              .withIndex('by_deleted_and_updatedAt', (q) => q.eq('deleted', true).lt('updatedAt', before))
              .take(BATCH)
          : await ctx.db
              .query('lifts')
              .withIndex('by_deleted_and_updatedAt', (q) => q.eq('deleted', true).lt('updatedAt', before))
              .take(BATCH)
      for (const r of rows) {
        cleaned(r.userId, r.seq)
        await ctx.db.delete(r._id)
      }
      await mark(ctx, pruned)
      if (rows.length === BATCH) return { stage, cursor: null }
      return { stage: stage === 'workouts' ? 'lifts' : 'content', cursor: null }
    }

    if (stage === 'legacy') {
      const rows = await ctx.db.query('records').take(BATCH)
      for (const r of rows) await ctx.db.delete(r._id)
      return rows.length === BATCH ? { stage, cursor: null } : null
    }

    // the state's deleted entries: their stamps
    const page = await ctx.db.query('userContent').paginate({ cursor, numItems: BATCH })
    for (const content of page.page) {
      let gone = false
      const stamps = Object.fromEntries(
        Object.entries(content.stamps ?? {}).map(([field, entries]) => [
          field,
          Object.fromEntries(
            Object.entries(entries ?? {}).filter(([, s]) => {
              if (!(s.gone && s.at < before)) return true
              cleaned(content.userId, s.seq)
              gone = true
              return false
            }),
          ),
        ]),
      ) as Doc<'userContent'>['stamps']
      if (gone) await ctx.db.patch(content._id, { stamps })
    }
    await mark(ctx, pruned)
    return page.isDone ? { stage: 'legacy', cursor: null } : { stage: 'content', cursor: page.continueCursor }
  },
})

/** the cleanup, batch by batch, each its own transaction (crons.ts) */
export const run = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const before = Date.now() - PRUNE_AFTER_DAYS * 86_400_000
    let at: Next = { stage: 'workouts', cursor: null }
    while (at) at = await ctx.runMutation(internal.prune.batch, { before, ...at })
    return null
  },
})
