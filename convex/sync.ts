import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { caller, userOf } from './lib/auth'
import { KINDS, MAX_AHEAD_MS, MAX_CHANGES, MAX_KEY, MAX_VALUE, PAGE, refusal } from './syncProtocol'

/*
 * Sync (plans/convex-sync.md): the app keeps everything on the phone and settles it with the server here.
 * - `head`: the person's latest change number. A reactive query: when it moves past what a device has, the device
 *   pulls.
 * - `pull`: the changes after a number, a page at a time.
 * - `push`: a device's changes. Per record, the later change wins (by when it changed on its device); a tie keeps
 *   what the server has. Sending the same push twice changes nothing.
 * Every call is the signed-in person's own: who they are comes from Clerk's token, never from an argument.
 */

const refused = v.object({ refused: v.union(v.literal('update-app'), v.literal('server-behind')) })

/** one record's change, either way */
const change = v.object({
  key: v.string(),
  /** none for a deleted record */
  value: v.optional(v.any()),
  /** when it changed on its device (epoch ms) */
  updatedAt: v.number(),
  deleted: v.boolean(),
})

export const head = query({
  args: { protocol: v.number() },
  returns: v.union(refused, v.object({ seq: v.number() })),
  handler: async (ctx, { protocol }) => {
    const no = refusal(protocol)
    if (no) return no
    const user = await userOf(ctx, await caller(ctx))
    return { seq: user?.seq ?? 0 }
  },
})

export const pull = query({
  args: { protocol: v.number(), since: v.number() },
  returns: v.union(
    refused,
    v.object({
      changes: v.array(v.object({ key: v.string(), value: v.optional(v.any()), updatedAt: v.number(), deleted: v.boolean(), seq: v.number() })),
      /** where the next pull starts: the last change number in this page (or `since`, with none) */
      seq: v.number(),
      /** more after this page */
      more: v.boolean(),
    }),
  ),
  handler: async (ctx, { protocol, since }) => {
    const no = refusal(protocol)
    if (no) return no
    const user = await userOf(ctx, await caller(ctx))
    if (!user) return { changes: [], seq: 0, more: false }
    // (a bad cursor starts from the beginning rather than failing: pulling everything again is harmless)
    const from = Number.isSafeInteger(since) && since >= 0 ? since : 0
    const rows = await ctx.db
      .query('records')
      .withIndex('by_userId_and_seq', (q) => q.eq('userId', user._id).gt('seq', from).lte('seq', user.seq))
      .take(PAGE + 1)
    const page = rows.slice(0, PAGE)
    return {
      changes: page.map((r) => ({ key: r.key, ...(r.value !== undefined && { value: r.value }), updatedAt: r.updatedAt, deleted: r.deleted, seq: r.seq })),
      seq: page.length ? page[page.length - 1].seq : from,
      more: rows.length > PAGE,
    }
  },
})

const kinds = new Set<string>(KINDS)

/** why a change can't be kept (a malformed one, from a broken app), or null */
function problem(c: { key: string; value?: unknown; updatedAt: number; deleted: boolean }, now: number) {
  const kind = c.key.slice(0, c.key.indexOf(':'))
  if (!kinds.has(kind) || c.key.length > MAX_KEY) return 'key'
  if (!Number.isFinite(c.updatedAt) || c.updatedAt < 0 || c.updatedAt > now + MAX_AHEAD_MS) return 'time'
  if (c.deleted !== (c.value === undefined)) return 'value'
  if (!c.deleted && JSON.stringify(c.value).length > MAX_VALUE) return 'size'
  return null
}

export const push = mutation({
  args: { protocol: v.number(), changes: v.array(change) },
  returns: v.union(
    refused,
    v.object({
      /** the person's latest change number after this push */
      seq: v.number(),
      /** how many changes were kept (the others: the server had the same or a later one) */
      written: v.number(),
      /** keys of changes that can't be kept, malformed: sending them again won't help */
      rejected: v.array(v.string()),
    }),
  ),
  handler: async (ctx, { protocol, changes }) => {
    const no = refusal(protocol)
    if (no) return no
    if (changes.length > MAX_CHANGES) throw new Error(`a push carries at most ${MAX_CHANGES} changes`)
    const tokenIdentifier = await caller(ctx)
    const user = await userOf(ctx, tokenIdentifier)
    const userId = user?._id ?? (await ctx.db.insert('users', { tokenIdentifier, seq: 0 }))
    let seq = user?.seq ?? 0
    const now = Date.now()
    let written = 0
    const rejected: string[] = []
    for (const c of changes) {
      if (problem(c, now)) {
        rejected.push(c.key)
        continue
      }
      const row = await ctx.db
        .query('records')
        .withIndex('by_userId_and_key', (q) => q.eq('userId', userId).eq('key', c.key))
        .unique()
      // the later change wins; on a tie the server's stays (and every device takes it) — so a retry is a no-op
      if (row && row.updatedAt >= c.updatedAt) continue
      seq += 1
      const doc = { userId, key: c.key, updatedAt: c.updatedAt, deleted: c.deleted, seq, ...(!c.deleted && { value: c.value }) }
      if (row) await ctx.db.replace(row._id, doc)
      else await ctx.db.insert('records', doc)
      written += 1
    }
    if (written) await ctx.db.patch(userId, { seq })
    return { seq, written, rejected }
  },
})
