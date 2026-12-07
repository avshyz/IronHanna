import { v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import { caller, userOf } from './lib/auth'
import { liftOf, stateProblem, workoutOf } from './lib/logs'
import { daysBook } from './lib/days'
import { totalsBook } from './lib/totals'
import {
  fieldKey,
  historyOf,
  idOf,
  KINDS,
  LIFTS_KEPT,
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
 * is an entry of the person's `userContent` row (current state), a row of `workouts`, or a row of `lifts`.
 * - `head`: the person's latest change number. Reactive: when it moves past what a device has, the device pulls.
 * - `pullStart`: a device's first download (or after an update): the state, the workouts from a time on, and each
 *   exercise's last LIFTS_KEPT lifts — what the phone keeps — a page at a time.
 * - `pull`: the changes after a number — workouts older than the device keeps left out.
 * - `push`: a device's changes. Per record, the later change wins (by when it changed on its device); a tie keeps
 *   what the server has, so sending the same push twice changes nothing. A deleted workout takes its lifts with it.
 * Every call is the signed-in person's own: who they are comes from Clerk's token, never from an argument.
 */

const refused = v.object({ refused: v.union(v.literal('update-app'), v.literal('server-behind')) })
/** where a first download's next page starts: among the workouts or the exercises, at Convex's page cursor (null: the first) */
const place = v.object({ kind: v.union(v.literal('workout'), v.literal('lift')), cursor: v.union(v.null(), v.string()) })
/** exercises per page of a first download (LIFTS_KEPT lifts each: well inside PAGE) */
const EXERCISES_PAGE = Math.floor(PAGE / LIFTS_KEPT)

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

/** the person's current state (none until their first change to it) */
const contentOf = (ctx: QueryCtx, userId: Id<'users'>) =>
  ctx.db
    .query('userContent')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .unique()

/** the person's current state as records, each with its stamp: those numbered after `since`, up to `upTo` */
function stateChanges(content: Doc<'userContent'> | null, since = 0, upTo = LATEST): Numbered[] {
  const out: Numbered[] = []
  if (!content) return out
  for (const [k, field] of stateKinds) {
    const values = (content[field] ?? {}) as Record<string, unknown>
    for (const [f, s] of Object.entries(content.stamps?.[field] ?? {})) {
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
 * A device's first download: page by page, the state (on the first page), the workouts from `workoutsFrom` on (in
 * time order), then each exercise's last LIFTS_KEPT lifts (exercise by exercise, from its running totals). `seq` is
 * the person's change number when it began: the device pulls the changes after it next. `next` is where the next
 * page starts (null: done).
 */
export const pullStart = query({
  args: { protocol: v.number(), workoutsFrom: v.number(), after: v.union(v.null(), place), seq: v.union(v.null(), v.number()) },
  returns: v.union(refused, v.object({ state: v.array(numbered), rows: v.array(numbered), next: v.union(v.null(), place), seq: v.number() })),
  handler: async (ctx, { protocol, workoutsFrom, after, seq }) => {
    const no = refusal(protocol)
    if (no) return no
    const user = await userOf(ctx, await caller(ctx))
    if (!user) return { state: [], rows: [], next: null, seq: 0 }
    const state = after ? [] : stateChanges(await contentOf(ctx, user._id))
    const at = seq ?? user.seq
    if (!after || after.kind === 'workout') {
      const page = await ctx.db
        .query('workouts')
        .withIndex('by_userId_and_t', (q) => q.eq('userId', user._id).gte('t', workoutsFrom))
        .paginate({ cursor: after?.cursor ?? null, numItems: PAGE })
      const next = page.isDone ? { kind: 'lift' as const, cursor: null } : { kind: 'workout' as const, cursor: page.continueCursor }
      return { state, rows: page.page.map(workoutChange), next, seq: at }
    }
    const exercises = await ctx.db
      .query('exerciseTotals')
      .withIndex('by_userId_and_ex', (q) => q.eq('userId', user._id))
      .paginate({ cursor: after.cursor, numItems: EXERCISES_PAGE })
    const rows: Numbered[] = []
    for (const { ex } of exercises.page) {
      // its newest lifts (a deleted one, already gone from every phone, is passed over)
      let n = 0
      for await (const r of ctx.db
        .query('lifts')
        .withIndex('by_userId_and_ex_and_t', (q) => q.eq('userId', user._id).eq('ex', ex))
        .order('desc')) {
        if (r.deleted) continue
        rows.push(liftChange(r))
        if (++n === LIFTS_KEPT) break
      }
    }
    return { state, rows, next: exercises.isDone ? null : { kind: 'lift' as const, cursor: exercises.continueCursor }, seq: at }
  },
})

/** The changes after `since`, in order — workouts before `workoutsFrom` left out (the device keeps no log of them). */
export const pull = query({
  args: { protocol: v.number(), since: v.number(), workoutsFrom: v.number() },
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
  handler: async (ctx, { protocol, since, workoutsFrom }) => {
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
      ...workouts.map((r) => ({ change: workoutChange(r), old: r.t < workoutsFrom })),
      ...lifts.map((r) => ({ change: liftChange(r), old: false })),
    ].sort((a, b) => a.change.seq - b.change.seq)
    const more = rows.length > PAGE
    const page = rows.slice(0, PAGE)
    // everything up to this number has been looked at (the state's entries are all in hand)
    const upTo = more ? page[page.length - 1].change.seq : user.seq
    // (the state only if it changed since: most pulls bring workouts and lifts alone)
    const content = (user.stateSeq ?? 0) > from ? await contentOf(ctx, user._id) : null
    const changes = [...stateChanges(content, from, upTo), ...page.filter((r) => !r.old).map((r) => r.change)].sort((a, b) => a.seq - b.seq)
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
    // the state, read only for a change to it; its maps and their stamps, each copied once it changes
    let content: Doc<'userContent'> | null | undefined
    let stateSeq: number | undefined
    const maps: Partial<Record<StateField, Record<string, unknown>>> = {}
    const stamped: Partial<Record<StateField, Record<string, Stamp>>> = {}
    // each exercise's totals, as its lifts change; the workouts' dates
    const totals = totalsBook(ctx, userId)
    const days = daysBook(ctx, userId)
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
        if (content === undefined) content = await contentOf(ctx, userId)
        const stamps = (stamped[field] ??= { ...content?.stamps?.[field] })
        const was = stamps[id]
        if (was && was.at >= c.updatedAt) continue
        // (a Convex object holds at most MAX_ENTRIES)
        if (!was && Object.keys(stamps).length >= MAX_ENTRIES) {
          rejected.push(c.key)
          continue
        }
        seq += 1
        const values = (maps[field] ??= { ...(content?.[field] as Record<string, unknown> | undefined) })
        if (c.deleted) delete values[id]
        else values[id] = c.value
        stamps[id] = { at: c.updatedAt, seq, ...(c.deleted && { gone: true }) }
        stateSeq = seq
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
        if (c.deleted) await days.remove(h.t)
        else await days.add(h.t)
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
    await days.save()
    if (stateSeq !== undefined) {
      // (each value was checked against its map's type: `problem`)
      const state = { ...(maps as Partial<Doc<'userContent'>>), stamps: { ...content?.stamps, ...stamped } }
      if (content) await ctx.db.patch(content._id, state)
      else await ctx.db.insert('userContent', { userId, ...state })
    }
    if (written) await ctx.db.patch(userId, { seq, ...(stateSeq !== undefined && { stateSeq }) })
    return { seq, written, rejected }
  },
})
