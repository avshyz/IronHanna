import { v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { mutation, query, type MutationCtx } from './_generated/server'
import { caller, userOf } from './lib/auth'
import { liftOf, stateProblem, workoutOf } from './lib/logs'
import { totalsBook } from './lib/totals'
import {
  fieldKey,
  historyOf,
  idOf,
  KINDS,
  MAX_AHEAD_MS,
  MAX_CHANGES,
  MAX_ENTRIES,
  MAX_KEY,
  MAX_VALUE,
  PAGE,
  refusal,
  STATE_FIELDS,
  type StateField,
  type StateKind,
} from './syncProtocol'

/*
 * Sync (plans/convex-sync.md): the app keeps its data on the phone and settles it with the server here. The app
 * speaks in records (`weight:BACK SQUAT`, `workout:<t>`, `lift:<t>|<exercise>`: src/sync/records.ts); here a record
 * is an entry of the person's `users` row (current state), a row of `workouts`, or a row of `lifts`.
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
type Stamp = { at: number; seq: number; gone?: boolean }

/** (a bad number from a client counts as the start: pulling everything again is harmless) */
const cursor = (n: number) => (Number.isSafeInteger(n) && n >= 0 ? n : 0)
const LATEST = Number.MAX_SAFE_INTEGER
const stateKinds = Object.entries(STATE_FIELDS) as [StateKind, StateField][]

/** the person's current state as records, each with its stamp: those numbered after `since`, up to `upTo` */
function stateChanges(user: Doc<'users'>, since = 0, upTo = LATEST): Numbered[] {
  const out: Numbered[] = []
  for (const [k, field] of stateKinds) {
    const values = (user[field] ?? {}) as Record<string, unknown>
    for (const [f, s] of Object.entries(user.stamps?.[field] ?? {})) {
      if (s.seq <= since || s.seq > upTo) continue
      out.push({ key: `${k}:${idOf(f)}`, ...(!s.gone && { value: values[f] }), updatedAt: s.at, deleted: s.gone === true, seq: s.seq })
    }
  }
  return out.sort((a, b) => a.seq - b.seq)
}
/** a row of the history as its record (the app's SessionLog and LogEntry carry their time, and a lift its exercise) */
const workoutChange = (r: Doc<'workouts'>): Numbered => ({ key: `workout:${r.t}`, ...(r.data && { value: { t: r.t, ...r.data } }), updatedAt: r.updatedAt, deleted: r.deleted, seq: r.seq })
const liftChange = (r: Doc<'lifts'>): Numbered => ({ key: `lift:${r.t}|${r.ex}`, ...(r.data && { value: { t: r.t, ex: r.ex, ...r.data } }), updatedAt: r.updatedAt, deleted: r.deleted, seq: r.seq })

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
    const state = after ? [] : stateChanges(user)
    const at = seq ?? user.seq
    if ((after?.kind ?? 'workout') === 'workout') {
      const rows = await ctx.db
        .query('workouts')
        .withIndex('by_userId_and_t', (q) => q.eq('userId', user._id).gt('t', after?.t ?? -1).lte('t', LATEST))
        .take(PAGE + 1)
      const page = rows.slice(0, PAGE)
      const next = rows.length > PAGE ? { kind: 'workout' as const, t: page[page.length - 1].t } : { kind: 'lift' as const, t: liftsFrom - 1 }
      return { state, rows: page.map(workoutChange), next, seq: at }
    }
    const rows = await ctx.db
      .query('lifts')
      .withIndex('by_userId_and_t_and_ex', (q) => q.eq('userId', user._id).gt('t', after!.t).lte('t', LATEST))
      .take(PAGE + 1)
    let page = rows.slice(0, PAGE)
    let next: { kind: 'lift'; t: number } | null = null
    if (rows.length > PAGE) {
      // (never split lifts of the same moment across pages: the next starts after a time)
      const last = page[page.length - 1].t
      if (rows[PAGE].t === last && page[0].t !== last) page = page.filter((r) => r.t !== last)
      next = { kind: 'lift', t: page[page.length - 1].t }
    }
    return { state, rows: page.map(liftChange), next, seq: at }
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
    const [workouts, lifts] = await Promise.all([
      ctx.db
        .query('workouts')
        .withIndex('by_userId_and_seq', (q) => q.eq('userId', user._id).gt('seq', from).lte('seq', user.seq))
        .take(PAGE + 1),
      ctx.db
        .query('lifts')
        .withIndex('by_userId_and_seq', (q) => q.eq('userId', user._id).gt('seq', from).lte('seq', user.seq))
        .take(PAGE + 1),
    ])
    // the history's changes in order, a page of them (each table is read past the page, so none of either is missed)
    const rows = [
      ...workouts.map((r) => ({ change: workoutChange(r), old: false })),
      ...lifts.map((r) => ({ change: liftChange(r), old: r.t < liftsFrom })),
    ].sort((a, b) => a.change.seq - b.change.seq)
    const more = rows.length > PAGE
    const page = rows.slice(0, PAGE)
    // everything up to this number has been looked at (the state's entries are all in hand)
    const upTo = more ? page[page.length - 1].change.seq : user.seq
    const changes = [...stateChanges(user, from, upTo), ...page.filter((r) => !r.old).map((r) => r.change)].sort((a, b) => a.seq - b.seq)
    return { changes, seq: upTo, more }
  },
})

const kinds = new Set<string>(KINDS)

/** why a change can't be kept (a malformed one, from a broken app), or null */
function problem(c: { key: string; value?: unknown; updatedAt: number; deleted: boolean }, now: number) {
  const at = c.key.indexOf(':')
  const k = c.key.slice(0, at)
  if (!kinds.has(k) || c.key.length > MAX_KEY || at === c.key.length - 1) return 'key'
  const h = historyOf(c.key)
  if (h && (!Number.isFinite(h.t) || (h.kind === 'lift' && !h.ex))) return 'key'
  if (!Number.isFinite(c.updatedAt) || c.updatedAt < 0 || c.updatedAt > now + MAX_AHEAD_MS) return 'time'
  if (c.deleted !== (c.value === undefined)) return 'value'
  if (c.deleted) return null
  if (JSON.stringify(c.value).length > MAX_VALUE) return 'size'
  if (h) return typeof c.value === 'object' && c.value !== null ? null : 'value'
  return stateProblem(k, c.value)
}

/** A workout's deletion takes its lifts with it (the phone may keep none of them): each is marked deleted, numbered on. */
async function dropLiftsOf(
  ctx: MutationCtx,
  userId: Id<'users'>,
  totals: ReturnType<typeof totalsBook>,
  workout: Doc<'workouts'> | null,
  updatedAt: number,
  seq: number,
) {
  const sid = workout?.data?.startedAt
  if (sid == null) return seq
  const lifts = await ctx.db
    .query('lifts')
    .withIndex('by_userId_and_t_and_ex', (q) => q.eq('userId', userId).gte('t', sid).lte('t', workout!.t))
    .take(200)
  for (const l of lifts) {
    if (l.deleted || l.data?.sid !== sid || l.updatedAt >= updatedAt) continue
    seq += 1
    await ctx.db.replace(l._id, { userId, t: l.t, ex: l.ex, updatedAt, deleted: true, seq })
    await totals.remove(l.ex, l.t, l.data.weight)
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
    const userId = user?._id ?? (await ctx.db.insert('users', { tokenIdentifier, seq: 0 }))
    let seq = user?.seq ?? 0
    // the state's maps and their stamps, each copied once it changes
    const maps: Partial<Record<StateField, Record<string, unknown>>> = {}
    const stamped: Partial<Record<StateField, Record<string, Stamp>>> = {}
    // each exercise's totals, as its lifts change
    const totals = totalsBook(ctx, userId)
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
        const at = c.key.indexOf(':')
        const field = STATE_FIELDS[c.key.slice(0, at) as StateKind]
        const id = fieldKey(c.key.slice(at + 1))
        const stamps = (stamped[field] ??= { ...user?.stamps?.[field] })
        const was = stamps[id]
        if (was && was.at >= c.updatedAt) continue
        // (a Convex object holds at most MAX_ENTRIES)
        if (!was && Object.keys(stamps).length >= MAX_ENTRIES) {
          rejected.push(c.key)
          continue
        }
        seq += 1
        const values = (maps[field] ??= { ...(user?.[field] as Record<string, unknown> | undefined) })
        if (c.deleted) delete values[id]
        else values[id] = c.value
        stamps[id] = { at: c.updatedAt, seq, ...(c.deleted && { gone: true }) }
        written += 1
        continue
      }
      if (h.kind === 'workout') {
        const row = await ctx.db
          .query('workouts')
          .withIndex('by_userId_and_t', (q) => q.eq('userId', userId).eq('t', h.t))
          .unique()
        if (row && row.updatedAt >= c.updatedAt) continue
        seq += 1
        const doc = { userId, t: h.t, ...(!c.deleted && { data: workoutOf(c.value) }), updatedAt: c.updatedAt, deleted: c.deleted, seq }
        if (row) await ctx.db.replace(row._id, doc)
        else await ctx.db.insert('workouts', doc)
        written += 1
        if (c.deleted) seq = await dropLiftsOf(ctx, userId, totals, row, c.updatedAt, seq)
        continue
      }
      const ex = h.ex!
      const row = await ctx.db
        .query('lifts')
        .withIndex('by_userId_and_t_and_ex', (q) => q.eq('userId', userId).eq('t', h.t).eq('ex', ex))
        .unique()
      if (row && row.updatedAt >= c.updatedAt) continue
      seq += 1
      const data = c.deleted ? undefined : liftOf(c.value)
      const doc = { userId, t: h.t, ex, ...(data && { data }), updatedAt: c.updatedAt, deleted: c.deleted, seq }
      if (row) await ctx.db.replace(row._id, doc)
      else await ctx.db.insert('lifts', doc)
      if (row?.data && !row.deleted) await totals.remove(ex, row.t, row.data.weight)
      if (data) await totals.add(ex, h.t, data.weight)
      written += 1
    }
    await totals.save()
    if (written) {
      const stamps = Object.keys(stamped).length ? { stamps: { ...user?.stamps, ...stamped } } : {}
      // (each value was checked against its map's type: `problem`)
      await ctx.db.patch(userId, { seq, ...(maps as Partial<Doc<'users'>>), ...stamps })
    }
    return { seq, written, rejected }
  },
})
