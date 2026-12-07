/// <reference types="vite/client" />
import { convexTest } from 'convex-test'
import { describe, expect, test } from 'vitest'
import { api, internal } from './_generated/api'
import schema from './schema'
import { LIFTS_KEPT, MAX_CHANGES, PAGE, PROTOCOL } from './syncProtocol'

/*
 * Sync's functions (sync.ts) against convex-test's in-memory backend: who can see what, the later change winning,
 * a retried push changing nothing, deletions, paging, and the protocol version. `npm run test:convex`.
 */

const modules = import.meta.glob('./**/*.ts')
const AT = 1_765_000_000_000
const ANNA = { tokenIdentifier: 'https://clerk.example|user_anna', subject: 'user_anna' }
const BEN = { tokenIdentifier: 'https://clerk.example|user_ben', subject: 'user_ben' }

const weight = (exercise: string, kg: number, updatedAt = AT) => ({ key: `weight:${exercise}`, value: kg, updatedAt, deleted: false })
/** the answer, which must not be a refusal (or a call to download afresh) */
const ok = <R extends object>(r: R): Exclude<R, { refused: unknown } | { resync: true }> => {
  if ('refused' in r) throw new Error(`refused: ${String(r.refused)}`)
  if ('resync' in r) throw new Error('resync')
  return r as Exclude<R, { refused: unknown } | { resync: true }>
}

function setup() {
  const t = convexTest(schema, modules)
  const as = (who: typeof ANNA) => {
    const u = t.withIdentity(who)
    return {
      head: async () => ok(await u.query(api.sync.head, { protocol: PROTOCOL })).seq,
      pull: async (since = 0, workoutsFrom = 0) => ok(await u.query(api.sync.pull, { protocol: PROTOCOL, since, workoutsFrom })),
      pullRaw: (since: number) => u.query(api.sync.pull, { protocol: PROTOCOL, since, workoutsFrom: 0 }),
      start: async (workoutsFrom: number, after: { kind: 'workout' | 'lift'; cursor: string | null } | null = null, seq: number | null = null) =>
        ok(await u.query(api.sync.pullStart, { protocol: PROTOCOL, workoutsFrom, after, seq })),
      days: (from: number) => u.query(api.history.workoutDays, { from }),
      on: (from: number, to: number) => u.query(api.history.workoutsOn, { from, to }),
      liftsOf: (ex: string, before: number, limit: number) => u.query(api.history.liftsOf, { ex, before, limit }),
      stats: async (ex: string, before: number) => {
        const [{ ex: _, ...stats }] = await u.query(api.history.exerciseStats, { items: [{ ex, before }] })
        return stats
      },
      statsOf: (items: { ex: string; before: number }[]) => u.query(api.history.exerciseStats, { items }),
      push: async (changes: { key: string; value?: unknown; updatedAt: number; deleted: boolean }[]) => ok(await u.mutation(api.sync.push, { protocol: PROTOCOL, changes })),
    }
  }
  return { t, anna: as(ANNA), ben: as(BEN) }
}

describe('who', () => {
  test('signed out, nothing answers', async () => {
    const { t } = setup()
    await expect(t.query(api.sync.head, { protocol: PROTOCOL })).rejects.toThrow(/not signed in/)
    await expect(t.query(api.sync.pull, { protocol: PROTOCOL, since: 0, workoutsFrom: 0 })).rejects.toThrow(/not signed in/)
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
    await anna.push([workout(AT)])
    await anna.push([{ key: `workout:${AT}`, updatedAt: AT + 5, deleted: true }])
    expect((await anna.pull()).changes).toEqual([{ key: `workout:${AT}`, updatedAt: AT + 5, deleted: true, seq: 2 }])
    await anna.push([{ ...workout(AT), updatedAt: AT + 9 }])
    expect((await anna.pull()).changes).toEqual([{ key: `workout:${AT}`, value: workout(AT).value, updatedAt: AT + 9, deleted: false, seq: 3 }])
  })

  test('a deleted setting leaves its map, and stays in the stamps as gone, so the deletion reaches every device', async () => {
    const { t, anna } = setup()
    await anna.push([{ key: 'pin:upperlower|0|BACK SQUAT', value: 'HACK SQUAT', updatedAt: AT, deleted: false }])
    await anna.push([{ key: 'pin:upperlower|0|BACK SQUAT', updatedAt: AT + 1, deleted: true }])
    expect((await anna.pull()).changes).toEqual([{ key: 'pin:upperlower|0|BACK SQUAT', updatedAt: AT + 1, deleted: true, seq: 2 }])
    await t.run(async (ctx) => {
      const content = (await ctx.db.query('userContent').first())!
      expect(content.pins).toEqual({})
      expect(content.stamps?.pins).toEqual({ 'upperlower|0|BACK SQUAT': { at: AT + 1, seq: 2, gone: true } })
    })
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
      { key: 'weight:HEAVY', value: 'heavy', updatedAt: AT, deleted: false },
      { key: 'done:upperlower|1', value: [0, 'one'], updatedAt: AT, deleted: false },
      { key: 'weight:', value: 1, updatedAt: AT, deleted: false },
      { key: `lift:${AT}|`, value: {}, updatedAt: AT, deleted: false },
      { key: `workout:${AT}`, value: 7, updatedAt: AT, deleted: false },
      weight('BACK SQUAT', 100),
    ])
    expect(r).toEqual({
      seq: 1,
      written: 1,
      rejected: ['nonsense:x', 'weight:NO VALUE', 'weight:FAR FUTURE', 'custom:7', 'weight:HEAVY', 'done:upperlower|1', 'weight:', `lift:${AT}|`, `workout:${AT}`],
    })
  })
})

describe('protocol', () => {
  test('an app older than the server supports is told to update; one newer than the server, that the server is behind', async () => {
    const { t } = setup()
    const anna = t.withIdentity(ANNA)
    expect(await anna.query(api.sync.head, { protocol: 0 })).toEqual({ refused: 'update-app' })
    expect(await anna.query(api.sync.pull, { protocol: 0, since: 0, workoutsFrom: 0 })).toEqual({ refused: 'update-app' })
    expect(await anna.mutation(api.sync.push, { protocol: PROTOCOL + 1, changes: [weight('BACK SQUAT', 100)] })).toEqual({ refused: 'server-behind' })
    // nothing was written
    expect(await anna.query(api.sync.head, { protocol: PROTOCOL })).toEqual({ seq: 0 })
  })
})

/* ---------------------------------------------------------------- protocol 2: state in the user's row, history on its own */

const DAY = 86_400_000
/** a lift as the app logs it (src/store.ts LogEntry) */
const lift = (t: number, ex: string, weight: number, sid = t - 1000) => ({
  key: `lift:${t}|${ex}`,
  value: { t, sid, program: 'upperlower', week: 1, day: 0, ex, weight, sets: 3, reps: 8, unit: 'reps' },
  updatedAt: t,
  deleted: false,
})
/** a finished workout as the app logs it (src/store.ts SessionLog) */
const workout = (t: number, startedAt = t - 3_000_000) => ({
  key: `workout:${t}`,
  value: { t, startedAt, program: 'upperlower', week: 1, day: 0, done: 2, skipped: 1, sets: 6, volume: 4800, durationSec: 2400, prs: [], exercises: [
    { ex: 'BACK SQUAT', done: true, sets: 3 },
    { ex: 'LEG PRESS', done: true, as: 'HACK SQUAT', sets: 3 },
    { ex: 'LEG CURL', done: false, added: true, sets: 0 },
  ] },
  updatedAt: t,
  deleted: false,
})

describe('where records live', () => {
  test('current state is the person’s row, a map per kind, with each entry’s stamp; workouts and lifts are rows of their own', async () => {
    const { t, anna } = setup()
    await anna.push([weight('BACK SQUAT', 100), { key: 'profile:unit', value: 'lb', updatedAt: AT, deleted: false }, workout(AT), lift(AT - 600_000, 'BACK SQUAT', 100)])
    await t.run(async (ctx) => {
      // who they are and where their changes are: small; their state beside it
      const user = (await ctx.db.query('users').first())!
      expect(Object.keys(user).sort()).toEqual(['_creationTime', '_id', 'seq', 'stateSeq', 'tokenIdentifier'])
      expect(user).toMatchObject({ seq: 4, stateSeq: 2 })
      const content = (await ctx.db.query('userContent').first())!
      expect(content).toMatchObject({ userId: user._id, weights: { 'BACK SQUAT': 100 }, profile: { unit: 'lb' } })
      expect(content.stamps).toEqual({ weights: { 'BACK SQUAT': { at: AT, seq: 1 } }, profile: { unit: { at: AT, seq: 2 } } })
      const [w] = await ctx.db.query('workouts').collect()
      expect(w).toMatchObject({ t: AT, data: { program: 'upperlower', done: 2, skipped: 1, exercises: [{ ex: 'BACK SQUAT' }, { ex: 'LEG PRESS', as: 'HACK SQUAT' }, { ex: 'LEG CURL', done: false, added: true }] } })
      const [l] = await ctx.db.query('lifts').collect()
      expect(l).toMatchObject({ t: AT - 600_000, ex: 'BACK SQUAT', data: { weight: 100, sets: 3, reps: 8, unit: 'reps' } })
    })
    // and come back down as the app sent them
    expect(Object.fromEntries((await anna.pull()).changes.map((c) => [c.key, c.value]))).toEqual({
      'weight:BACK SQUAT': 100,
      'profile:unit': 'lb',
      [`workout:${AT}`]: workout(AT).value,
      [`lift:${AT - 600_000}|BACK SQUAT`]: lift(AT - 600_000, 'BACK SQUAT', 100).value,
    })
  })

  test('what Convex can’t take as a key (not ASCII, a leading $ or _, a %) is escaped, and comes back as it was', async () => {
    const { t, anna } = setup()
    const names = ['KNIEBEUGE MIT GEWICHTSWESTE ÜBER KOPF', '_UNDERSCORE', '$DOLLAR', '100% EFFORT', 'מתח']
    await anna.push(names.map((n, i) => weight(n, i + 1)))
    await t.run(async (ctx) => {
      const content = (await ctx.db.query('userContent').first())!
      expect(Object.keys(content.weights!).sort()).toEqual(['KNIEBEUGE MIT GEWICHTSWESTE %C3%9CBER KOPF', '%5FUNDERSCORE', '%24DOLLAR', '100%25 EFFORT', '%D7%9E%D7%AA%D7%97'].sort())
    })
    expect((await anna.pull()).changes.map((c) => c.key)).toEqual(names.map((n) => `weight:${n}`))
  })

  test('a log is taken field by field: a missing one gets its empty value, a newer app’s extra one is left out', async () => {
    const { anna } = setup()
    await anna.push([
      { key: `lift:${AT}|PLANK`, value: { t: AT, ex: 'PLANK', unit: 'sec', sets: 3, reps: 45, weight: null, glow: 'new' }, updatedAt: AT, deleted: false },
      { key: `workout:${AT}`, value: { t: AT, program: 'custom', week: 2, day: 7, future: true }, updatedAt: AT, deleted: false },
    ])
    const values = Object.fromEntries((await anna.pull()).changes.map((c) => [c.key, c.value]))
    expect(values[`lift:${AT}|PLANK`]).toEqual({ t: AT, ex: 'PLANK', program: '', week: 0, day: 0, weight: null, sets: 3, reps: 45, unit: 'sec' })
    expect(values[`workout:${AT}`]).toEqual({ t: AT, program: 'custom', week: 2, day: 7, done: 0, skipped: 0, sets: 0, volume: 0, durationSec: 0 })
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
  /** a whole first download: the state, and every page's rows */
  async function download(who: ReturnType<typeof setup>['anna'], from: number) {
    let page = await who.start(from)
    const state = page.state.map((c) => c.key)
    const seq = page.seq
    const rows: string[] = []
    for (;;) {
      rows.push(...page.rows.map((r) => r.key))
      if (!page.next) break
      page = await who.start(from, page.next, seq)
      expect(page.state).toEqual([])
    }
    return { state, rows, seq }
  }

  test('a first download: the state, the workouts from a time on, and each exercise’s last lifts — and where to pull from next', async () => {
    const { anna } = setup()
    const from = AT - 56 * DAY
    const squats = Array.from({ length: LIFTS_KEPT + 2 }, (_, i) => lift(AT - (20 - i) * DAY, 'BACK SQUAT', 80 + i))
    await anna.push([weight('BACK SQUAT', 100), workout(AT - 400 * DAY), workout(AT), ...squats, lift(AT - 400 * DAY, 'LEG PRESS', 140)])
    // (a deleted lift is passed over)
    await anna.push([{ key: squats[LIFTS_KEPT + 1].key, updatedAt: AT + 1, deleted: true }])
    const { state, rows, seq } = await download(anna, from)
    expect(state).toEqual(['weight:BACK SQUAT'])
    expect(rows).toEqual([
      `workout:${AT}`,
      // each exercise's newest, newest first: the squats' 10 before the deleted one; the one leg press, however old
      ...squats.slice(1, LIFTS_KEPT + 1).reverse().map((l) => l.key),
      `lift:${AT - 400 * DAY}|LEG PRESS`,
    ])
    expect(seq).toBe(await anna.head())
  })

  test('many exercises come down in pages, none missed', async () => {
    const { anna } = setup()
    const lifts = Array.from({ length: 120 }, (_, i) => lift(AT + i, `EXERCISE ${String(i).padStart(3, '0')}`, 100))
    await anna.push(lifts)
    const { rows } = await download(anna, 0)
    expect(rows.sort()).toEqual(lifts.map((l) => l.key).sort())
  })

  test('later pulls leave out workouts older than the phone keeps a log of (lifts and state always come)', async () => {
    const { anna } = setup()
    const from = AT - 56 * DAY
    await anna.push([lift(AT - 400 * DAY, 'BACK SQUAT', 80), workout(AT - 400 * DAY), weight('BACK SQUAT', 100), workout(AT)])
    const page = await anna.pull(0, from)
    expect(page.changes.map((c) => c.key)).toEqual([`lift:${AT - 400 * DAY}|BACK SQUAT`, 'weight:BACK SQUAT', `workout:${AT}`])
    expect(page).toMatchObject({ seq: 4, more: false })
  })
})

describe('the state, read only when it changed', () => {
  test('a push of workouts and lifts leaves the state as it is; a pull brings the state only if it changed since', async () => {
    const { t, anna } = setup()
    await anna.push([weight('BACK SQUAT', 100)])
    const before = await t.run(async (ctx) => (await ctx.db.query('userContent').first())!._creationTime)
    await anna.push([workout(AT), lift(AT - 1000, 'BACK SQUAT', 100)])
    await t.run(async (ctx) => {
      expect(await ctx.db.query('userContent').collect()).toHaveLength(1)
      expect((await ctx.db.query('users').first())!).toMatchObject({ seq: 3, stateSeq: 1 })
      expect((await ctx.db.query('userContent').first())!._creationTime).toBe(before)
    })
    // after the state's last change: workouts and lifts only
    expect((await anna.pull(1)).changes.map((c) => c.key)).toEqual([`workout:${AT}`, `lift:${AT - 1000}|BACK SQUAT`])
    expect((await anna.pull(0)).changes.map((c) => c.key)).toEqual(['weight:BACK SQUAT', `workout:${AT}`, `lift:${AT - 1000}|BACK SQUAT`])
  })
})

describe('workout dates (the heatmap, the streak)', () => {
  test('kept as workouts are logged and deleted, a row per year: a year of them asked for, with the total', async () => {
    const { t, anna, ben } = setup()
    const ts = [AT - 500 * DAY, AT - 300 * DAY, AT - 10 * DAY, AT]
    await anna.push(ts.map((x) => workout(x)))
    await ben.push([workout(AT - DAY)])
    expect(await anna.days(AT - 365 * DAY)).toEqual({ days: [AT - 300 * DAY, AT - 10 * DAY, AT], total: 4 })
    await anna.push([{ key: `workout:${AT - 10 * DAY}`, updatedAt: AT + 1, deleted: true }])
    expect(await anna.days(AT - 365 * DAY)).toEqual({ days: [AT - 300 * DAY, AT], total: 3 })
    // (the same workout again changes nothing)
    await anna.push([{ ...workout(AT), updatedAt: AT + 5 }])
    expect(await anna.days(0)).toEqual({ days: [AT - 500 * DAY, AT - 300 * DAY, AT], total: 3 })
    await t.run(async (ctx) => {
      expect((await ctx.db.query('workoutDays').collect()).length).toBeLessThanOrEqual(4)
    })
  })

  test('an older day’s workouts, from the server', async () => {
    const { anna } = setup()
    await anna.push([workout(AT - 400 * DAY), workout(AT - 400 * DAY + 3_600_000), workout(AT - 399 * DAY)])
    const day = await anna.on(AT - 400 * DAY - 1000, AT - 400 * DAY + DAY / 2)
    expect(day.map((w) => w.t)).toEqual([AT - 400 * DAY, AT - 400 * DAY + 3_600_000])
    expect(day[0]).toEqual(workout(AT - 400 * DAY).value)
  })
})

describe('pulling', () => {
  test('workouts and lifts changed in between come down in order, a page at a time, none missed', async () => {
    const { anna } = setup()
    const all = Array.from({ length: PAGE + 100 }, (_, i) => (i % 3 ? lift(AT + i, 'BACK SQUAT', 100) : workout(AT + i)))
    await anna.push(all.slice(0, MAX_CHANGES))
    await anna.push(all.slice(MAX_CHANGES))
    const seen: number[] = []
    let since = 0
    for (;;) {
      const page = await anna.pull(since)
      seen.push(...page.changes.map((c) => c.seq))
      since = page.seq
      if (!page.more) break
    }
    expect(seen).toEqual(Array.from({ length: PAGE + 100 }, (_, i) => i + 1))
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
    expect(first.lifts.map((l) => l.weight)).toEqual([97.5, 95])
    expect(first.more).toBe(true)
    const rest = await anna.liftsOf('BACK SQUAT', AT - 2 * DAY, 2)
    expect(rest).toEqual({ lifts: [expect.objectContaining({ weight: 90 })], more: false })
  })

  test('an exercise’s older lifts summed up: how many, the first and last with a weight — and the heaviest ever, for records', async () => {
    const { anna } = setup()
    await anna.push([lift(AT - 3 * DAY, 'BACK SQUAT', 90), lift(AT - 2 * DAY, 'BACK SQUAT', 105), lift(AT - DAY, 'BACK SQUAT', 100), lift(AT, 'BACK SQUAT', 120)])
    expect(await anna.stats('BACK SQUAT', AT)).toEqual({ count: 3, first: { t: AT - 3 * DAY, weight: 90 }, last: { t: AT - DAY, weight: 100 }, best: 120 })
    expect(await anna.stats('BACK SQUAT', AT - 3 * DAY)).toEqual({ count: 0, first: null, last: null, best: 120 })
    expect(await anna.stats('PLANK', AT)).toEqual({ count: 0, first: null, last: null, best: null })
  })

  test('many exercises’ totals in one call, each before its own time', async () => {
    const { anna } = setup()
    await anna.push([lift(AT - 3 * DAY, 'BACK SQUAT', 90), lift(AT - DAY, 'BACK SQUAT', 100), lift(AT - 2 * DAY, 'LEG PRESS', 140), lift(AT, 'LEG PRESS', 150)])
    expect(await anna.statsOf([{ ex: 'BACK SQUAT', before: AT - DAY }, { ex: 'LEG PRESS', before: AT + 1 }, { ex: 'PLANK', before: AT }])).toEqual([
      { ex: 'BACK SQUAT', count: 1, first: { t: AT - 3 * DAY, weight: 90 }, last: { t: AT - 3 * DAY, weight: 90 }, best: 100 },
      { ex: 'LEG PRESS', count: 2, first: { t: AT - 2 * DAY, weight: 140 }, last: { t: AT, weight: 150 }, best: 150 },
      { ex: 'PLANK', count: 0, first: null, last: null, best: null },
    ])
  })

  test('each exercise’s totals are kept as its lifts are written — added, changed, deleted, a workout’s taken with it', async () => {
    const { t, anna } = setup()
    const totals = (ex: string) =>
      t.run(async (ctx) => {
        const r = await ctx.db.query('exerciseTotals').filter((q) => q.eq(q.field('ex'), ex)).unique()
        return r && { count: r.count, first: r.first ?? null, last: r.last ?? null, best: r.best ?? null }
      })
    const at = (d: number, weight: number) => ({ t: AT - d * DAY, weight })
    await anna.push([lift(AT - 3 * DAY, 'BACK SQUAT', 90), lift(AT - 2 * DAY, 'BACK SQUAT', 105), lift(AT - DAY, 'BACK SQUAT', 100)])
    expect(await totals('BACK SQUAT')).toEqual({ count: 3, first: at(3, 90), last: at(1, 100), best: at(2, 105) })

    // the last one changed: a new heaviest
    await anna.push([{ ...lift(AT - DAY, 'BACK SQUAT', 110), updatedAt: AT }])
    expect(await totals('BACK SQUAT')).toEqual({ count: 3, first: at(3, 90), last: at(1, 110), best: at(1, 110) })

    // …then deleted: the last and the heaviest are found again among the rest
    await anna.push([{ key: `lift:${AT - DAY}|BACK SQUAT`, updatedAt: AT + 1, deleted: true }])
    expect(await totals('BACK SQUAT')).toEqual({ count: 2, first: at(3, 90), last: at(2, 105), best: at(2, 105) })

    // a bodyweight exercise counts, without weights
    await anna.push([{ ...lift(AT, 'PULL UP', 0), value: { ...lift(AT, 'PULL UP', 0).value, weight: null } }])
    expect(await totals('PULL UP')).toEqual({ count: 1, first: null, last: null, best: null })

    // a deleted workout takes its lifts, and they leave the totals; none left: no row
    const w = AT + 10 * DAY
    const sid = w - 3_000_000
    await anna.push([workout(w, sid), lift(sid + 60_000, 'LEG PRESS', 140, sid), lift(sid + 120_000, 'LEG PRESS', 150, sid)])
    expect(await totals('LEG PRESS')).toMatchObject({ count: 2, best: { weight: 150 } })
    await anna.push([{ key: `workout:${w}`, updatedAt: w + 1, deleted: true }])
    expect(await totals('LEG PRESS')).toBeNull()
  })
})

describe('cleaning up old deletions (prune.ts)', () => {
  /** the whole cleanup, batch by batch, of deletions from before `before` */
  async function prune(t: ReturnType<typeof setup>['t'], before: number) {
    let at: { stage: 'workouts' | 'lifts' | 'content' | 'legacy'; cursor: string | null } | null = { stage: 'workouts', cursor: null }
    while (at) at = await t.mutation(internal.prune.batch, { before, ...at })
  }

  test('deleted rows and stamps from before the cutoff go, later ones stay; a device whose place is before them downloads afresh', async () => {
    const { t, anna } = setup()
    const sid = AT - 3_000_000
    await anna.push([workout(AT, sid), lift(sid + 1000, 'BACK SQUAT', 100, sid), { key: 'pin:upperlower|0|BACK SQUAT', value: 'HACK SQUAT', updatedAt: AT, deleted: false }, weight('LEG PRESS', 140)])
    // deleted long ago: the workout (its lift with it) and the pin; just now: the weight
    await anna.push([
      { key: `workout:${AT}`, updatedAt: AT + 1, deleted: true },
      { key: 'pin:upperlower|0|BACK SQUAT', updatedAt: AT + 2, deleted: true },
    ])
    await anna.push([{ key: 'weight:LEG PRESS', updatedAt: AT + 100 * DAY, deleted: true }])
    const head = await anna.head()
    await prune(t, AT + 10 * DAY)
    await t.run(async (ctx) => {
      expect(await ctx.db.query('workouts').collect()).toEqual([])
      expect(await ctx.db.query('lifts').collect()).toEqual([])
      const content = (await ctx.db.query('userContent').first())!
      expect(content.stamps?.pins).toEqual({})
      expect(content.stamps?.weights).toMatchObject({ 'LEG PRESS': { gone: true } })
      expect((await ctx.db.query('users').first())!.prunedSeq).toBe(head - 1)
    })
    // a device from before them: download afresh; one that had heard of them: as usual
    expect(await anna.pullRaw(0)).toEqual({ resync: true })
    expect(await anna.pullRaw(head - 2)).toEqual({ resync: true })
    expect(await anna.pullRaw(head - 1)).toMatchObject({ changes: [{ key: 'weight:LEG PRESS', deleted: true }] })
  })

  test('protocol 1’s rows are emptied', async () => {
    const { t } = setup()
    await t.run(async (ctx) => {
      const userId = await ctx.db.insert('users', { tokenIdentifier: ANNA.tokenIdentifier, seq: 2 })
      await ctx.db.insert('records', { userId, key: 'weight:A', value: 1, updatedAt: AT, deleted: false, seq: 1 })
      await ctx.db.insert('records', { userId, key: 'weight:B', value: 2, updatedAt: AT, deleted: false, seq: 2 })
    })
    await prune(t, AT)
    await t.run(async (ctx) => {
      expect(await ctx.db.query('records').collect()).toEqual([])
    })
  })
})
