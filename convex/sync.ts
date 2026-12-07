import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { caller, userOf } from './lib/auth'
import { liftChange, logsWriter, workoutChange } from './lib/logs'
import { change, counter, cursor, numbered, problem, refused, type Numbered, type Written } from './lib/records'
import { contentOf, stateChanges, stateWriter } from './lib/state'
import { historyOf, LIFTS_KEPT, MAX_CHANGES, PAGE, refusal } from './syncProtocol'

/*
 * Sync (plans/convex-sync.md): the app keeps its data on the phone and settles it with the server here. The app
 * speaks in records (lib/records.ts); here a record is an entry of the person's state (`userContent`, lib/state.ts),
 * a workout or a lift (lib/logs.ts).
 * - `head`: the person's latest change number. Reactive: when it moves past what a device has, the device pulls.
 * - `pullStart`: a device's first download (or after an update): the state, the workouts from a time on, and each
 *   exercise's last LIFTS_KEPT lifts — what the phone keeps — a page at a time.
 * - `pull`: the changes after a number — workouts older than the device keeps left out.
 * - `push`: a device's changes. Per record, the later change wins (by when it changed on its device); a tie keeps
 *   what the server has, so sending the same push twice changes nothing. A deleted workout takes its lifts with it.
 * Every call is the signed-in person's own: who they are comes from Clerk's token, never from an argument.
 */

/** where a first download's next page starts: among the workouts or the exercises, at Convex's page cursor (null: the first) */
const place = v.object({ kind: v.union(v.literal('workout'), v.literal('lift')), cursor: v.union(v.null(), v.string()) })
/** exercises per page of a first download (LIFTS_KEPT lifts each: well inside PAGE) */
const EXERCISES_PAGE = Math.floor(PAGE / LIFTS_KEPT)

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

/**
 * The changes after `since`, in order — workouts before `workoutsFrom` left out (the device keeps no log of them).
 * `resync`: deletions after `since` have been cleaned up (prune.ts), so the device can't hear of them — it
 * downloads afresh (`pullStart`), and lets go of what the server no longer has.
 */
export const pull = query({
  args: { protocol: v.number(), since: v.number(), workoutsFrom: v.number() },
  returns: v.union(
    refused,
    v.object({ resync: v.literal(true) }),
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
    if (from < (user.prunedSeq ?? 0)) return { resync: true as const }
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
    const seq = counter(user?.seq ?? 0)
    const state = stateWriter(ctx, userId, seq)
    const logs = logsWriter(ctx, userId, seq)
    const now = Date.now()
    let written = 0
    const rejected: string[] = []
    for (const c of changes) {
      const h = historyOf(c.key)
      const outcome: Written | 'malformed' = problem(c, now) ? 'malformed' : h ? await logs.write(h, c) : await state.write(c)
      if (outcome === 'written') written += 1
      else if (outcome !== 'older') rejected.push(c.key)
    }
    const stateSeq = await state.save()
    await logs.save()
    if (written) await ctx.db.patch(userId, { seq: seq.last, ...(stateSeq !== undefined && { stateSeq }) })
    return { seq: seq.last, written, rejected }
  },
})
