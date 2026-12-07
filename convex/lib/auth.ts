import { ConvexError } from 'convex/values'
import type { MutationCtx, QueryCtx } from '../_generated/server'

/** who's calling, from Clerk's token (convex/auth.config.ts) — never from an argument */
export async function caller(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity()
  if (!identity) throw new ConvexError('not signed in')
  return identity.tokenIdentifier
}

/** the caller's row, if they've pushed anything yet */
export async function userOf(ctx: QueryCtx | MutationCtx, tokenIdentifier: string) {
  return ctx.db
    .query('users')
    .withIndex('by_tokenIdentifier', (q) => q.eq('tokenIdentifier', tokenIdentifier))
    .unique()
}
