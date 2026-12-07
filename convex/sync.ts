import { v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { mutation, query, type MutationCtx } from './_generated/server'
import { caller, userOf } from './lib/auth'
import { historyOf, KINDS, MAX_AHEAD_MS, MAX_CHANGES, MAX_KEY, MAX_VALUE, PAGE, refusal } from './syncProtocol'

/*
 * Sync (plans/convex-sync.md): the app keeps its data on the phone and settles it with the server here. A record
 * is current state (an entry in the person's `users` row) or history (a row in `history`): syncProtocol.ts `historyOf`.
 * - `head`: the person's latest change number. Reactive: when it moves past what a device has, the device pulls.
 * - `pullStart`: a device's first download (or after an update): the state, every workout, and the lifts from a
 *   time on (the phone keeps only recent lifts), a page at a time.
 * - `pull`: the changes after a number — lifts older than the device keeps left out.
 * - `push`: a device's changes. Per record, the later change wins (by when it changed on its device); a tie keeps
 *   what the server has, so sending the same push twice changes nothing. A deleted workout takes its lifts with it.
 * Every call is the signed-in person's own: who they are comes from Clerk's token, never from an argument.
 */

const refused = v.object({ refused: v.union(v.literal('update-app'), v.literal('server-behind')) })
const kind = v.union(v.literal('workout'), v.literal('lift'))

/** one record's change, as it travels */
const change = v.object({
  key: v.string(),
  /** none for a deleted record */
  value: v.optional(v.any()),
  /** when it changed on its device (epoch ms) */
  updatedAt: v.number(),
  deleted: v.boolean(),
})
/** …and, coming down, with its change number */
const numbered = v.object({ key: v.string(), value: v.optional(v.any()), updatedAt: v.number(), deleted: v.boolean(), seq: v.number() })
type Numbered = { key: string; value?: unknown; updatedAt: number; deleted: boolean; seq: number }

const asChange = (r: Numbered): Numbered => ({ key: r.key, ...(r.value !== undefined && { value: r.value }), updatedAt: r.updatedAt, deleted: r.deleted, seq: r.seq })
/** (a bad number from a client counts as the start: pulling everything again is harmless) */
const cursor = (n: number) => (Number.isSafeInteger(n) && n >= 0 ? n : 0)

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

/**
 * A device's first download: page by page, the state (on the first page), every workout, then the lifts from
 * `liftsFrom` on, each in time order. `seq` is the person's change number when it began: the device pulls the
 * changes after it next. `next` is where the next page starts (null: done).
 */
export const pullStart = query({
  args: {
    protocol: v.number(),
    liftsFrom: v.number(),
    after: v.union(v.null(), v.object({ kind, t: v.number() })),
    seq: v.union(v.null(), v.number()),
  },
  returns: v.union(
    refused,
    v.object({ state: v.array(numbered), rows: v.array(numbered), next: v.union(v.null(), v.object({ kind, t: v.number() })), seq: v.number() }),
  ),
  handler: async (ctx, { protocol, liftsFrom, after, seq }) => {
    const no = refusal(protocol)
    if (no) return no
    const user = await userOf(ctx, await caller(ctx))
    if (!user) return { state: [], rows: [], next: null, seq: 0 }
    const k = after?.kind ?? 'workout'
    const from = after ? after.t : k === 'lift' ? liftsFrom - 1 : -1
    const rows = await ctx.db
      .query('history')
      .withIndex('by_userId_and_kind_and_t', (q) => q.eq('userId', user._id).eq('kind', k).gt('t', from).lte('t', Number.MAX_SAFE_INTEGER))
      .take(PAGE + 1)
    let page = rows.slice(0, PAGE)
    let next: { kind: 'workout' | 'lift'; t: number } | null
    if (rows.length > PAGE) {
      // (never split rows with the same time across pages: the next starts after a time)
      const last = page[page.length - 1].t
      if (rows[PAGE].t === last && page[0].t !== last) page = page.filter((r) => r.t !== last)
      next = { kind: k, t: page[page.length - 1].t }
    } else next = k === 'workout' ? { kind: 'lift', t: liftsFrom - 1 } : null
    return { state: after ? [] : (user.state ?? []).map(asChange), rows: page.map(asChange), next, seq: seq ?? user.seq }
  },
})

/** The changes after `since`, in order — lifts before `liftsFrom` left out (the device keeps none of them). */
export const pull = query({
  args: { protocol: v.number(), since: v.number(), liftsFrom: v.number() },
  returns: v.union(
    refused,
    v.object({
      changes: v.array(numbered),
      /** where the next pull starts */
      seq: v.number(),
      /** more after this page */
      more: v.boolean(),
    }),
  ),
  handler: async (ctx, { protocol, since, liftsFrom }) => {
    const no = refusal(protocol)
    if (no) return no
    const user = await userOf(ctx, await caller(ctx))
    if (!user) return { changes: [], seq: 0, more: false }
    const from = cursor(since)
    const rows = await ctx.db
      .query('history')
      .withIndex('by_userId_and_seq', (q) => q.eq('userId', user._id).gt('seq', from).lte('seq', user.seq))
      .take(PAGE + 1)
    const more = rows.length > PAGE
    const page = rows.slice(0, PAGE)
    // everything up to this number has been looked at (the state's entries are all in hand)
    const upTo = more ? page[page.length - 1].seq : user.seq
    const changes = [
      ...(user.state ?? []).filter((e) => e.seq > from && e.seq <= upTo),
      ...page.filter((r) => !(r.kind === 'lift' && r.t < liftsFrom)),
    ]
      .sort((a, b) => a.seq - b.seq)
      .map(asChange)
    return { changes, seq: upTo, more }
  },
})

const kinds = new Set<string>(KINDS)

/** why a change can't be kept (a malformed one, from a broken app), or null */
function problem(c: { key: string; value?: unknown; updatedAt: number; deleted: boolean }, now: number) {
  const k = c.key.slice(0, c.key.indexOf(':'))
  if (!kinds.has(k) || c.key.length > MAX_KEY) return 'key'
  const h = historyOf(c.key)
  if (h && (!Number.isFinite(h.t) || (h.kind === 'lift' && !h.ex))) return 'key'
  if (!Number.isFinite(c.updatedAt) || c.updatedAt < 0 || c.updatedAt > now + MAX_AHEAD_MS) return 'time'
  if (c.deleted !== (c.value === undefined)) return 'value'
  if (!c.deleted && JSON.stringify(c.value).length > MAX_VALUE) return 'size'
  return null
}

/** A workout's deletion takes its lifts with it (the phone may keep none of them): each is marked deleted, numbered on. */
async function dropLiftsOf(ctx: MutationCtx, userId: Id<'users'>, workout: Doc<'history'> | null, updatedAt: number, seq: number) {
  const log = workout?.value as { startedAt?: number; t?: number } | undefined
  if (log?.startedAt == null) return seq
  const sid = log.startedAt
  const lifts = await ctx.db
    .query('history')
    .withIndex('by_userId_and_kind_and_t', (q) => q.eq('userId', userId).eq('kind', 'lift').gte('t', sid).lte('t', workout!.t))
    .take(200)
  for (const l of lifts) {
    if (l.deleted || (l.value as { sid?: number } | undefined)?.sid !== sid || l.updatedAt >= updatedAt) continue
    seq += 1
    await ctx.db.replace(l._id, { userId, key: l.key, kind: 'lift', t: l.t, ...(l.ex !== undefined && { ex: l.ex }), updatedAt, deleted: true, seq })
  }
  return seq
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
    const userId = user?._id ?? (await ctx.db.insert('users', { tokenIdentifier, seq: 0, state: [] }))
    let seq = user?.seq ?? 0
    const state = new Map((user?.state ?? []).map((e) => [e.key, e]))
    let stateChanged = false
    const now = Date.now()
    let written = 0
    const rejected: string[] = []
    for (const c of changes) {
      if (problem(c, now)) {
        rejected.push(c.key)
        continue
      }
      const h = historyOf(c.key)
      // the later change wins; on a tie the server's stays (and every device takes it) — so a retry is a no-op
      if (!h) {
        const was = state.get(c.key)
        if (was && was.updatedAt >= c.updatedAt) continue
        seq += 1
        state.set(c.key, { key: c.key, ...(!c.deleted && { value: c.value }), updatedAt: c.updatedAt, deleted: c.deleted, seq })
        stateChanged = true
        written += 1
        continue
      }
      const row = await ctx.db
        .query('history')
        .withIndex('by_userId_and_key', (q) => q.eq('userId', userId).eq('key', c.key))
        .unique()
      if (row && row.updatedAt >= c.updatedAt) continue
      seq += 1
      const doc = { userId, key: c.key, kind: h.kind, t: h.t, ...(h.ex !== undefined && { ex: h.ex }), updatedAt: c.updatedAt, deleted: c.deleted, seq, ...(!c.deleted && { value: c.value }) }
      if (row) await ctx.db.replace(row._id, doc)
      else await ctx.db.insert('history', doc)
      written += 1
      if (h.kind === 'workout' && c.deleted) seq = await dropLiftsOf(ctx, userId, row, c.updatedAt, seq)
    }
    if (written) await ctx.db.patch(userId, { seq, ...(stateChanged && { state: [...state.values()] }) })
    return { seq, written, rejected }
  },
})
