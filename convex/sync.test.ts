/// <reference types="vite/client" />
import { convexTest } from 'convex-test'
import { describe, expect, test } from 'vitest'
import { api } from './_generated/api'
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
      pull: async (since = 0) => ok(await u.query(api.sync.pull, { protocol: PROTOCOL, since })),
      push: async (changes: { key: string; value?: unknown; updatedAt: number; deleted: boolean }[]) => ok(await u.mutation(api.sync.push, { protocol: PROTOCOL, changes })),
    }
  }
  return { t, anna: as(ANNA), ben: as(BEN) }
}

describe('who', () => {
  test('signed out, nothing answers', async () => {
    const { t } = setup()
    await expect(t.query(api.sync.head, { protocol: PROTOCOL })).rejects.toThrow(/not signed in/)
    await expect(t.query(api.sync.pull, { protocol: PROTOCOL, since: 0 })).rejects.toThrow(/not signed in/)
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
    expect(await anna.query(api.sync.pull, { protocol: 0, since: 0 })).toEqual({ refused: 'update-app' })
    expect(await anna.mutation(api.sync.push, { protocol: PROTOCOL + 1, changes: [weight('BACK SQUAT', 100)] })).toEqual({ refused: 'server-behind' })
    // nothing was written
    expect(await anna.query(api.sync.head, { protocol: PROTOCOL })).toEqual({ seq: 0 })
  })
})
