import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/*
 * The dates of a person's workouts, kept as they're written (the `workoutDays` table: one row per UTC year, each
 * workout's `t`, sorted). A push gathers its workouts' changes here and writes each year's row once.
 */

const yearOf = (t: number) => new Date(t).getUTCFullYear()

export function daysBook(ctx: MutationCtx, userId: Id<'users'>) {
  const book = new Map<number, { row: Doc<'workoutDays'> | null; days: Set<number>; changed: boolean }>()
  const entry = async (t: number) => {
    const year = yearOf(t)
    let e = book.get(year)
    if (!e) {
      const row = await ctx.db
        .query('workoutDays')
        .withIndex('by_userId_and_year', (q) => q.eq('userId', userId).eq('year', year))
        .unique()
      e = { row, days: new Set(row?.days), changed: false }
      book.set(year, e)
    }
    return e
  }
  return {
    /** a workout that finished at `t` was logged */
    async add(t: number) {
      const e = await entry(t)
      if (!e.days.has(t)) (e.days.add(t), (e.changed = true))
    },
    /** …or deleted */
    async remove(t: number) {
      const e = await entry(t)
      if (e.days.delete(t)) e.changed = true
    },
    async save() {
      for (const [year, e] of book) {
        if (!e.changed) continue
        const days = [...e.days].sort((a, b) => a - b)
        if (!days.length) {
          if (e.row) await ctx.db.delete(e.row._id)
        } else if (e.row) await ctx.db.patch(e.row._id, { days })
        else await ctx.db.insert('workoutDays', { userId, year, days })
      }
    },
  }
}
