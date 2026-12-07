import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/*
 * Each exercise's lifts summed up, kept as they're written (the `exerciseTotals` table): how many, the first and
 * last with a weight, the heaviest. So a person's totals are one row per exercise, however long they've trained.
 * A push gathers its lifts' changes here and writes each exercise's row once. Taking a lift away that was the
 * first, the last or the heaviest re-reads that exercise's lifts (only then: what replaces it isn't known).
 */

type Point = { t: number; weight: number }
type Totals = { count: number; first?: Point; last?: Point; best?: Point }
type Entry = { row: Doc<'exerciseTotals'> | null; totals: Totals; stale: boolean; changed: boolean }

export function totalsBook(ctx: MutationCtx, userId: Id<'users'>) {
  const book = new Map<string, Entry>()
  const entry = async (ex: string) => {
    let e = book.get(ex)
    if (!e) {
      const row = await ctx.db
        .query('exerciseTotals')
        .withIndex('by_userId_and_ex', (q) => q.eq('userId', userId).eq('ex', ex))
        .unique()
      const { count = 0, first, last, best } = row ?? {}
      e = { row, totals: { count, first, last, best }, stale: false, changed: false }
      book.set(ex, e)
    }
    return e
  }
  return {
    /** a lift of `ex` at `t` was written */
    async add(ex: string, t: number, weight: number | null) {
      const e = await entry(ex)
      const s = e.totals
      s.count += 1
      if (weight != null) {
        if (!s.first || t < s.first.t) s.first = { t, weight }
        if (!s.last || t > s.last.t) s.last = { t, weight }
        if (!s.best || weight > s.best.weight) s.best = { t, weight }
      }
      e.changed = true
    },
    /** a lift of `ex` at `t` was taken away (deleted, or replaced by another version) */
    async remove(ex: string, t: number, weight: number | null) {
      const e = await entry(ex)
      e.totals.count -= 1
      if (weight != null && (e.totals.first?.t === t || e.totals.last?.t === t || e.totals.best?.t === t)) e.stale = true
      e.changed = true
    },
    /** write each exercise's totals once, re-reading the lifts of those that lost their first, last or heaviest */
    async save() {
      for (const [ex, e] of book) {
        if (!e.changed) continue
        if (e.stale) e.totals = await recount(ctx, userId, ex)
        const { count, first, last, best } = e.totals
        if (count <= 0) {
          if (e.row) await ctx.db.delete(e.row._id)
          continue
        }
        const doc = { userId, ex, count, ...(first && { first }), ...(last && { last }), ...(best && { best }) }
        if (e.row) await ctx.db.replace(e.row._id, doc)
        else await ctx.db.insert('exerciseTotals', doc)
      }
    },
  }
}

/** an exercise's totals from its lifts (in time order; the earlier of two equal heaviest) */
async function recount(ctx: MutationCtx, userId: Id<'users'>, ex: string): Promise<Totals> {
  const rows = await ctx.db
    .query('lifts')
    .withIndex('by_userId_and_ex_and_t', (q) => q.eq('userId', userId).eq('ex', ex))
    .collect()
  const s: Totals = { count: 0 }
  for (const r of rows) {
    if (r.deleted || !r.data) continue
    s.count += 1
    const weight = r.data.weight
    if (weight == null) continue
    const p = { t: r.t, weight }
    s.first ??= p
    s.last = p
    if (!s.best || weight > s.best.weight) s.best = p
  }
  return s
}
