/// <reference types="vite/client" />
import { convexTest } from 'convex-test'
import { describe, expect, test } from 'vitest'
import { api, internal } from './_generated/api'
import schema from './schema'
import { MAX_CHANGES, PAGE, PROTOCOL } from './syncProtocol'

/*
 * Sync's functions (sync.ts) against convex-test's in-memory backend: who can see what, the later change winning,
 * a retried push changing nothing, deletions, paging, and the protocol version. `npm run test:convex`.
 */

const modules = import.meta.glob('./**/*.ts')
const AT = 1_765_000_000_000
const ANNA = { tokenIdentifier: 'https://clerk.example|user_anna', subject: 'user_anna' }
const BEN = { tokenIdentifier: 'https://clerk.example|user_ben', subject: 'user_ben' }

const weight = (exercise: string, kg: number, updatedAt = AT) => ({ key: `weight:${exercise}`, value: kg, updatedAt, deleted: false })
/** the answer, which must not be a refusal */
const ok = <R extends object>(r: R): Exclude<R, { refused: unknown }> => {
  if ('refused' in r) throw new Error(`refused: ${String(r.refused)}`)
  return r as Exclude<R, { refused: unknown }>
}

function setup() {
  const t = convexTest(schema, modules)
  const as = (who: typeof ANNA) => {
    const u = t.withIdentity(who)
    return {
      head: async () => ok(await u.query(api.sync.head, { protocol: PROTOCOL })).seq,
      pull: async (since = 0, liftsFrom = 0) => ok(await u.query(api.sync.pull, { protocol: PROTOCOL, since, liftsFrom })),
      start: async (liftsFrom: number, after: { kind: 'workout' | 'lift'; t: number } | null = null, seq: number | null = null) =>
        ok(await u.query(api.sync.pullStart, { protocol: PROTOCOL, liftsFrom, after, seq })),
      liftsOf: (ex: string, before: number, limit: number) => u.query(api.history.liftsOf, { ex, before, limit }),
      stats: (ex: string, before: number) => u.query(api.history.exerciseStats, { ex, before }),
      push: async (changes: { key: string; value?: unknown; updatedAt: number; deleted: boolean }[]) => ok(await u.mutation(api.sync.push, { protocol: PROTOCOL, changes })),
    }
  }
  return { t, anna: as(ANNA), ben: as(BEN) }
}

describe('who', () => {
  test('signed out, nothing answers', async () => {
    const { t } = setup()
    await expect(t.query(api.sync.head, { protocol: PROTOCOL })).rejects.toThrow(/not signed in/)
    await expect(t.query(api.sync.pull, { protocol: PROTOCOL, since: 0, liftsFrom: 0 })).rejects.toThrow(/not signed in/)
    await expect(t.mutation(api.sync.push, { protocol: PROTOCOL, changes: [weight('BACK SQUAT', 100)] })).rejects.toThrow(/not signed in/)
  })

  test('someone new has nothing yet', async () => {
    const { anna } = setup()
    expect(await anna.head()).toBe(0)
    expect(await anna.pull()).toEqual({ changes: [], seq: 0, more: false })
  })

  test('each person sees only their own records', async () => {
    const { anna, ben } = setup()
    await anna.push([weight('BACK SQUAT', 100)])
    expect(await ben.head()).toBe(0)
    expect((await ben.pull()).changes).toEqual([])
    await ben.push([weight('BACK SQUAT', 60)])
    expect((await anna.pull()).changes.map((c) => c.value)).toEqual([100])
  })
})

describe('push and pull', () => {
  test('what’s pushed comes back in order, each change with its number; head moves with them', async () => {
    const { anna } = setup()
    const r = await anna.push([weight('BACK SQUAT', 100), { key: 'pin:upperlower|0|BACK SQUAT', value: 'HACK SQUAT', updatedAt: AT, deleted: false }])
    expect(r).toEqual({ seq: 2, written: 2, rejected: [] })
    expect(await anna.head()).toBe(2)
    const page = await anna.pull()
    expect(page.changes).toEqual([
      { key: 'weight:BACK SQUAT', value: 100, updatedAt: AT, deleted: false, seq: 1 },
      { key: 'pin:upperlower|0|BACK SQUAT', value: 'HACK SQUAT', updatedAt: AT, deleted: false, seq: 2 },
    ])
    expect(page).toMatchObject({ seq: 2, more: false })
    // after what a device has, only what's new
    await anna.push([weight('LEG PRESS', 140)])
    expect((await anna.pull(2)).changes.map((c) => c.key)).toEqual(['weight:LEG PRESS'])
  })

  test('the later change wins: an older one is ignored, a newer one replaces it (and gets a new number)', async () => {
    const { anna } = setup()
    await anna.push([weight('BACK SQUAT', 100, AT)])
    expect(await anna.push([weight('BACK SQUAT', 90, AT - 1)])).toMatchObject({ written: 0, seq: 1 })
    expect(await anna.push([weight('BACK SQUAT', 102.5, AT + 1)])).toMatchObject({ written: 1, seq: 2 })
    expect((await anna.pull()).changes).toEqual([{ key: 'weight:BACK SQUAT', value: 102.5, updatedAt: AT + 1, deleted: false, seq: 2 }])
  })

  test('a tie keeps what the server has — so sending the same push again changes nothing', async () => {
    const { anna } = setup()
    const changes = [weight('BACK SQUAT', 100), weight('LEG PRESS', 140)]
    expect(await anna.push(changes)).toMatchObject({ written: 2, seq: 2 })
    expect(await anna.push(changes)).toEqual({ seq: 2, written: 0, rejected: [] })
    expect(await anna.push([weight('BACK SQUAT', 999)])).toMatchObject({ written: 0 })
    expect((await anna.pull()).changes.map((c) => c.value)).toEqual([100, 140])
  })

  test('a deletion is kept, without its value, so it reaches every device; the record can come back later', async () => {
    const { anna } = setup()
    await anna.push([{ key: `workout:${AT}`, value: { t: AT, program: 'upperlower', week: 1, day: 0 }, updatedAt: AT, deleted: false }])
    await anna.push([{ key: `workout:${AT}`, updatedAt: AT + 5, deleted: true }])
    expect((await anna.pull()).changes).toEqual([{ key: `workout:${AT}`, updatedAt: AT + 5, deleted: true, seq: 2 }])
    await anna.push([{ key: `workout:${AT}`, value: { t: AT }, updatedAt: AT + 9, deleted: false }])
    expect((await anna.pull()).changes).toEqual([{ key: `workout:${AT}`, value: { t: AT }, updatedAt: AT + 9, deleted: false, seq: 3 }])
  })

  test('a long history goes up in pushes of at most MAX_CHANGES, and comes down a page at a time', async () => {
    const { anna } = setup()
    const lifts = Array.from({ length: PAGE + 20 }, (_, i) => ({ key: `lift:${AT + i}|BACK SQUAT`, value: { t: AT + i, weight: 100 }, updatedAt: AT + i, deleted: false }))
    await expect(anna.push(lifts)).rejects.toThrow(`at most ${MAX_CHANGES}`)
    await anna.push(lifts.slice(0, MAX_CHANGES))
    await anna.push(lifts.slice(MAX_CHANGES))
    const first = await anna.pull()
    expect(first.changes).toHaveLength(PAGE)
    expect(first).toMatchObject({ seq: PAGE, more: true })
    const rest = await anna.pull(first.seq)
    expect(rest.changes).toHaveLength(20)
    expect(rest).toMatchObject({ seq: PAGE + 20, more: false })
  })

  test('a malformed change is turned away by its key, and the rest still go through', async () => {
    const { anna } = setup()
    const r = await anna.push([
      { key: 'nonsense:x', value: 1, updatedAt: AT, deleted: false },
      { key: 'weight:NO VALUE', updatedAt: AT, deleted: false },
      { key: 'weight:FAR FUTURE', value: 1, updatedAt: Date.now() + 2 * 365 * 24 * 3_600_000, deleted: false },
      { key: 'custom:7', value: { title: 'x'.repeat(70_000), exercises: [] }, updatedAt: AT, deleted: false },
      weight('BACK SQUAT', 100),
    ])
    expect(r).toEqual({ seq: 1, written: 1, rejected: ['nonsense:x', 'weight:NO VALUE', 'weight:FAR FUTURE', 'custom:7'] })
  })
})

describe('protocol', () => {
  test('an app older than the server supports is told to update; one newer than the server, that the server is behind', async () => {
    const { t } = setup()
    const anna = t.withIdentity(ANNA)
    expect(await anna.query(api.sync.head, { protocol: 0 })).toEqual({ refused: 'update-app' })
    expect(await anna.query(api.sync.pull, { protocol: 0, since: 0, liftsFrom: 0 })).toEqual({ refused: 'update-app' })
    expect(await anna.mutation(api.sync.push, { protocol: PROTOCOL + 1, changes: [weight('BACK SQUAT', 100)] })).toEqual({ refused: 'server-behind' })
    // nothing was written
    expect(await anna.query(api.sync.head, { protocol: PROTOCOL })).toEqual({ seq: 0 })
  })
})

/* ---------------------------------------------------------------- protocol 2: state in the user's row, history on its own */

const DAY = 86_400_000
const lift = (t: number, ex: string, weight: number, sid = t - 1000) => ({ key: `lift:${t}|${ex}`, value: { t, sid, ex, weight, sets: 3, reps: 8 }, updatedAt: t, deleted: false })
const workout = (t: number, startedAt = t - 3_000_000) => ({ key: `workout:${t}`, value: { t, startedAt, program: 'upperlower', week: 1, day: 0 }, updatedAt: t, deleted: false })

describe('where records live', () => {
  test('current state is entries in the person’s row; workouts and lifts are rows of the history, by kind, time and exercise', async () => {
    const { t, anna } = setup()
    await anna.push([weight('BACK SQUAT', 100), workout(AT), lift(AT - 600_000, 'BACK SQUAT', 100)])
    await t.run(async (ctx) => {
      const user = (await ctx.db.query('users').first())!
      expect(user.state).toEqual([{ key: 'weight:BACK SQUAT', value: 100, updatedAt: AT, deleted: false, seq: 1 }])
      const rows = await ctx.db.query('history').collect()
      expect(rows.map((r) => [r.key, r.kind, r.t, r.ex ?? null])).toEqual([
        [`workout:${AT}`, 'workout', AT, null],
        [`lift:${AT - 600_000}|BACK SQUAT`, 'lift', AT - 600_000, 'BACK SQUAT'],
      ])
    })
  })

  test('two phones changing different state both keep their change; the same entry: the later one', async () => {
    const { anna } = setup()
    await anna.push([{ key: 'pin:upperlower|0|BACK SQUAT', value: 'HACK SQUAT', updatedAt: AT + 1, deleted: false }])
    await anna.push([{ key: 'profile:week', value: 4, updatedAt: AT, deleted: false }])
    await anna.push([{ key: 'profile:week', value: 3, updatedAt: AT - 1, deleted: false }])
    const values = Object.fromEntries((await anna.pull()).changes.map((c) => [c.key, c.value]))
    expect(values).toEqual({ 'pin:upperlower|0|BACK SQUAT': 'HACK SQUAT', 'profile:week': 4 })
  })
})

describe('downloading', () => {
  test('a first download: the state, every workout, and only the lifts from the window on — and where to pull from next', async () => {
    const { anna } = setup()
    const from = AT - 84 * DAY
    await anna.push([weight('BACK SQUAT', 100), workout(AT - 400 * DAY), workout(AT), lift(AT - 400 * DAY, 'BACK SQUAT', 80), lift(AT - 1000, 'BACK SQUAT', 100)])
    const keys: string[] = []
    let page = await anna.start(from)
    expect(page.state.map((c) => c.key)).toEqual(['weight:BACK SQUAT'])
    const seq = page.seq
    for (;;) {
      keys.push(...page.rows.map((r) => r.key))
      if (!page.next) break
      page = await anna.start(from, page.next, seq)
      expect(page.state).toEqual([])
    }
    expect(keys).toEqual([`workout:${AT - 400 * DAY}`, `workout:${AT}`, `lift:${AT - 1000}|BACK SQUAT`])
    expect(seq).toBe(await anna.head())
  })

  test('a long window comes down in pages, never splitting one moment across two', async () => {
    const { anna } = setup()
    const lifts = Array.from({ length: PAGE + 20 }, (_, i) => lift(AT + i, 'BACK SQUAT', 100))
    await anna.push(lifts.slice(0, MAX_CHANGES))
    await anna.push(lifts.slice(MAX_CHANGES))
    let page = await anna.start(0)
    const seen: string[] = []
    for (;;) {
      seen.push(...page.rows.map((r) => r.key))
      if (!page.next) break
      page = await anna.start(0, page.next, page.seq)
    }
    expect(seen).toHaveLength(PAGE + 20)
    expect(new Set(seen).size).toBe(PAGE + 20)
  })

  test('later pulls leave out lifts older than the phone keeps (workouts and state always come)', async () => {
    const { anna } = setup()
    const from = AT - 84 * DAY
    await anna.push([lift(AT - 400 * DAY, 'BACK SQUAT', 80), workout(AT - 400 * DAY), weight('BACK SQUAT', 100), lift(AT, 'BACK SQUAT', 100)])
    const page = await anna.pull(0, from)
    expect(page.changes.map((c) => c.key)).toEqual([`workout:${AT - 400 * DAY}`, 'weight:BACK SQUAT', `lift:${AT}|BACK SQUAT`])
    expect(page).toMatchObject({ seq: 4, more: false })
  })
})

describe('deleting', () => {
  test('a deleted workout takes its lifts with it — the phone may not hold them any more', async () => {
    const { anna } = setup()
    const t = AT - 400 * DAY
    const sid = t - 3_000_000
    await anna.push([workout(t, sid), lift(sid + 60_000, 'BACK SQUAT', 80, sid), lift(sid + 120_000, 'LEG PRESS', 140, sid), lift(sid + 90_000, 'CRUNCH', 0, sid - 1)])
    await anna.push([{ key: `workout:${t}`, updatedAt: AT, deleted: true }])
    const byKey = Object.fromEntries((await anna.pull()).changes.map((c) => [c.key, c.deleted]))
    expect(byKey).toEqual({
      [`workout:${t}`]: true,
      [`lift:${sid + 60_000}|BACK SQUAT`]: true,
      [`lift:${sid + 120_000}|LEG PRESS`]: true,
      // (another workout's lift, though it happened in between)
      [`lift:${sid + 90_000}|CRUNCH`]: false,
    })
  })
})

describe('older lifts (an exercise’s progress)', () => {
  test('an exercise’s lifts before a time, newest first, a page at a time — only that exercise’s, only the person’s own', async () => {
    const { anna, ben } = setup()
    await anna.push([lift(AT - 3 * DAY, 'BACK SQUAT', 90), lift(AT - 2 * DAY, 'BACK SQUAT', 95), lift(AT - DAY, 'BACK SQUAT', 97.5), lift(AT - DAY, 'LEG PRESS', 140), lift(AT, 'BACK SQUAT', 100)])
    await ben.push([lift(AT - DAY, 'BACK SQUAT', 60)])
    const first = await anna.liftsOf('BACK SQUAT', AT, 2)
    expect(first.lifts.map((l: { weight: number }) => l.weight)).toEqual([97.5, 95])
    expect(first.more).toBe(true)
    const rest = await anna.liftsOf('BACK SQUAT', AT - 2 * DAY, 2)
    expect(rest).toEqual({ lifts: [expect.objectContaining({ weight: 90 })], more: false })
  })

  test('an exercise’s older lifts summed up: how many, the first and last, the heaviest', async () => {
    const { anna } = setup()
    await anna.push([lift(AT - 3 * DAY, 'BACK SQUAT', 90), lift(AT - 2 * DAY, 'BACK SQUAT', 105), lift(AT - DAY, 'BACK SQUAT', 100), lift(AT, 'BACK SQUAT', 120)])
    expect(await anna.stats('BACK SQUAT', AT)).toEqual({ count: 3, first: { t: AT - 3 * DAY, weight: 90 }, last: { t: AT - DAY, weight: 100 }, best: 105 })
    expect(await anna.stats('PLANK', AT)).toEqual({ count: 0, first: null, last: null, best: null })
  })
})

describe('protocol 1’s rows', () => {
  test('legacy:clear empties the old records table', async () => {
    const { t } = setup()
    await t.run(async (ctx) => {
      const userId = await ctx.db.insert('users', { tokenIdentifier: ANNA.tokenIdentifier, seq: 2 })
      await ctx.db.insert('records', { userId, key: 'weight:A', value: 1, updatedAt: AT, deleted: false, seq: 1 })
      await ctx.db.insert('records', { userId, key: 'weight:B', value: 2, updatedAt: AT, deleted: false, seq: 2 })
    })
    expect(await t.mutation(internal.legacy.clear, {})).toEqual({ deleted: 2, more: false })
    await t.run(async (ctx) => {
      expect(await ctx.db.query('records').collect()).toEqual([])
    })
  })
})

