import { v } from 'convex/values'
import { internalMutation } from './_generated/server'

/**
 * Protocol 1 kept every record in `records`; protocol 2's apps re-upload into `users`, `workouts` and `lifts`, so its
 * rows can go: `npx convex run legacy:clear` (and `--prod`), repeated until it says there are no more. Then the
 * table can come out of the schema.
 */
export const clear = internalMutation({
  args: {},
  returns: v.object({ deleted: v.number(), more: v.boolean() }),
  handler: async (ctx) => {
    const rows = await ctx.db.query('records').take(2001)
    for (const r of rows.slice(0, 2000)) await ctx.db.delete(r._id)
    return { deleted: Math.min(rows.length, 2000), more: rows.length > 2000 }
  },
})
