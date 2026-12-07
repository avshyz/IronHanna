import { expect, test } from '@playwright/test'
import { historyOf, LIFTS_KEPT, MAX_CHANGES, PAGE, PROTOCOL } from '../convex/syncProtocol'
import { merge, SyncEngine, trim, workoutsFrom, type Change, type Local, type ServerChange, type SyncMeta, type Transport } from '../src/sync/engine'
import { waiting } from '../src/sync/engine'
import { applyRecords, isSynced, sliceRecords, stampSlice, SYNCED, type Stamps } from '../src/sync/records'
import type { State } from '../src/store'

/*
 * The sync engine (src/sync/engine.ts) without a browser: what's waiting to go up, how what comes down merges,
 * and whole runs — two phones and one server (in memory, with the server's rules: convex/sync.ts). What the
 * app does with it on screen is in sync.spec.ts.
 */

const AT = 1_765_000_000_000
const empty: State = { program: 'upperlower', week: 1, unit: 'kg', sound: false, weights: {}, completed: {}, session: null, pins: {}, cycleStart: {}, history: [], sessions: [], freezes: [], routines: {} }
const lift = (t: number, ex: string, sid = t - 1000) => ({ t, sid, program: 'upperlower' as const, week: 1, day: 0, ex, weight: 100, sets: 3, reps: 8, unit: 'reps' as const })
const keys = (cs: Change[]) => cs.map((c) => `${c.deleted ? '−' : '+'}${c.key}`)

test.describe('what’s waiting to go up', () => {
  test('everything kept from before stamps (never uploaded) is waiting; once the server has it, nothing is', () => {
    const s = { ...empty, weights: { 'BACK SQUAT': 100 }, pins: { 'upperlower|0|BACK SQUAT': 'HACK SQUAT' } }
    expect(keys(waiting(s, {}, {}))).toEqual(['+profile:program', '+profile:week', '+profile:unit', '+weight:BACK SQUAT', '+pin:upperlower|0|BACK SQUAT'])
    const base = Object.fromEntries(waiting(s, {}, {}).map((c) => [c.key, c.updatedAt]))
    expect(waiting(s, {}, base)).toEqual([])
  })

  test('a record changed since the server’s version waits, with the time it changed; a deletion waits only if the server has the record', () => {
    const s = { ...empty, weights: { 'BACK SQUAT': 102.5 } }
    const stamps: Stamps = { 'weight:BACK SQUAT': { at: AT + 5 }, 'weight:CRUNCH': { at: AT + 6, gone: true }, 'weight:PLANK': { at: AT + 7, gone: true } }
    const base = { 'profile:program': 0, 'profile:week': 0, 'profile:unit': 0, 'weight:BACK SQUAT': AT, 'weight:CRUNCH': AT }
    expect(waiting(s, stamps, base)).toEqual([
      { key: 'weight:BACK SQUAT', value: 102.5, updatedAt: AT + 5, deleted: false },
      { key: 'weight:CRUNCH', updatedAt: AT + 6, deleted: true },
    ])
  })

  test('the lifts of the workout in progress wait until it’s finished', () => {
    const running = { program: 'upperlower' as const, week: 1, day: 0, startedAt: AT, current: 0, status: [], setsDone: [], restEndsAt: null, restTotal: 0 }
    const s = { ...empty, session: running, history: [lift(AT - 86_400_000, 'BACK SQUAT'), lift(AT + 60_000, 'BACK SQUAT', AT)] }
    const ks = waiting(s, {}, {}).map((c) => c.key)
    expect(ks).toContain(`lift:${AT - 86_400_000}|BACK SQUAT`)
    expect(ks).not.toContain(`lift:${AT + 60_000}|BACK SQUAT`)
    expect(waiting({ ...s, session: null }, {}, {}).map((c) => c.key)).toContain(`lift:${AT + 60_000}|BACK SQUAT`)
  })
})

test.describe('what comes down', () => {
  const down = (key: string, value: unknown, updatedAt: number, seq = 1): ServerChange => ({ key, value, updatedAt, deleted: false, seq })

  test('a later change from the server is taken, with its stamp; the server’s version becomes the base', () => {
    const s = { ...empty, weights: { 'BACK SQUAT': 100 } }
    const m = merge(s, { 'weight:BACK SQUAT': { at: AT } }, { 'weight:BACK SQUAT': AT }, [down('weight:BACK SQUAT', 105, AT + 1)])
    expect(m.patch).toEqual({ weights: { 'BACK SQUAT': 105 } })
    expect(m.stamped).toEqual({ 'weight:BACK SQUAT': { at: AT + 1 } })
    expect(m.base['weight:BACK SQUAT']).toBe(AT + 1)
  })

  test('a local change that’s later stays (it goes up next); a tie goes to the server', () => {
    const s = { ...empty, weights: { 'BACK SQUAT': 110 } }
    const waitingUp: Stamps = { 'weight:BACK SQUAT': { at: AT + 9 } }
    const kept = merge(s, waitingUp, { 'weight:BACK SQUAT': AT }, [down('weight:BACK SQUAT', 105, AT + 1)])
    expect(kept.patch).toEqual({})
    expect(kept.base['weight:BACK SQUAT']).toBe(AT + 1)
    expect(waiting(s, waitingUp, kept.base).map((c) => c.key)).toEqual(expect.arrayContaining(['weight:BACK SQUAT']))
    const tie = merge(s, waitingUp, { 'weight:BACK SQUAT': AT }, [down('weight:BACK SQUAT', 105, AT + 9)])
    expect(tie.patch).toEqual({ weights: { 'BACK SQUAT': 105 } })
  })

  test('data kept from before stamps loses to the server’s: another phone’s settings win where both have one', () => {
    const s = { ...empty, unit: 'lb' as const }
    expect(merge(s, {}, {}, [down('profile:unit', 'kg', 0)]).patch).toEqual({ unit: 'kg' })
  })

  test('a deletion takes the record away; our own change coming back changes nothing on screen', () => {
    const s = { ...empty, sessions: [{ t: AT, program: 'upperlower' as const, week: 1, day: 0, done: 7, skipped: 0, sets: 21, volume: 5000, durationSec: 3000 }] }
    const gone = merge(s, {}, { [`workout:${AT}`]: 0 }, [{ key: `workout:${AT}`, updatedAt: AT + 1, deleted: true, seq: 3 }])
    expect(gone.patch).toEqual({ sessions: [] })
    expect(gone.stamped[`workout:${AT}`]).toEqual({ at: AT + 1, gone: true })
    const echo = merge({ ...empty, weights: { 'BACK SQUAT': 100 } }, { 'weight:BACK SQUAT': { at: AT } }, { 'weight:BACK SQUAT': AT }, [down('weight:BACK SQUAT', 100, AT)])
    expect(echo.patch).toEqual({})
  })

  test('every slice comes back from its records as it was (workouts and lifts in time order)', () => {
    const s: State = {
      ...empty,
      weights: { A: 1 },
      routines: { 'upperlower|0': { added: ['X'] } },
      pins: { 'upperlower|0|A': 'B' },
      tweaks: { 'upperlower|0|A': { sets: { plan: 3, value: 4 } } },
      custom: [{ id: 7, title: 'Arms', exercises: ['EZ BAR CURL'] }],
      cycleStart: { upperlower: AT },
      freezes: [AT, AT + 7],
      completed: { upperlower: { 1: [0, 2] } },
      sessions: [{ t: AT + 2, program: 'upperlower', week: 1, day: 1, done: 1, skipped: 0, sets: 3, volume: 1, durationSec: 1 }, { t: AT + 1, program: 'upperlower', week: 1, day: 0, done: 1, skipped: 0, sets: 3, volume: 1, durationSec: 1 }],
      history: [lift(AT + 5, 'B'), lift(AT + 4, 'A')],
      weeklyGoal: 4,
    }
    const changes = SYNCED.flatMap((slice) => [...sliceRecords(slice, s[slice] as never)].map(([key, value]) => ({ key, value, gone: false })))
    const back = { ...empty, ...applyRecords({ ...empty, program: null, week: null }, changes) }
    for (const slice of SYNCED) {
      const sorted = (v: unknown) => (Array.isArray(v) && typeof v[0] === 'object' ? [...v].sort((a, b) => a.t - b.t) : v)
      expect(back[slice], slice).toEqual(sorted(s[slice]))
    }
  })
})

/* ---------------------------------------------------------------- whole runs: two phones, one server */

/** the server's rules (convex/sync.ts), in memory; `down` makes it unreachable */
function server() {
  let seq = 0
  const rows = new Map<string, Omit<ServerChange, 'key'>>()
  const s = { down: false, pushes: 0, prunedSeq: 0 }
  const reach = async () => {
    await Promise.resolve()
    if (s.down) throw new Error('offline')
  }
  const heads = new Set<(seq: number) => void>()
  const transport: Transport = {
    watchHead(onSeq) {
      heads.add(onSeq)
      onSeq(seq)
      return () => heads.delete(onSeq)
    },
    async pullStart(from, _after, at) {
      await reach()
      const all = [...rows].map(([key, r]) => ({ key, ...r }))
      const logs = all.filter((r) => historyOf(r.key)?.kind === 'workout' && historyOf(r.key)!.t >= from)
      // each exercise's last lifts
      const lifts = all.filter((r) => historyOf(r.key)?.kind === 'lift' && !r.deleted).sort((a, b) => historyOf(b.key)!.t - historyOf(a.key)!.t)
      const seen = new Map<string, number>()
      const last = lifts.filter((r) => {
        const ex = historyOf(r.key)!.ex!
        seen.set(ex, (seen.get(ex) ?? 0) + 1)
        return seen.get(ex)! <= LIFTS_KEPT
      })
      return { state: all.filter((r) => !historyOf(r.key)), rows: [...logs, ...last], next: null, seq: at ?? seq }
    },
    async pull(since, from) {
      await reach()
      if (since < s.prunedSeq) return { resync: true }
      const all = [...rows]
        .map(([key, r]) => ({ key, ...r }))
        .filter((r) => r.seq > since && !(historyOf(r.key)?.kind === 'workout' && historyOf(r.key)!.t < from))
        .sort((a, b) => a.seq - b.seq)
      const page = all.slice(0, PAGE)
      return { changes: page, seq: all.length > PAGE ? page[page.length - 1].seq : seq, more: all.length > PAGE }
    },
    async liftsOf() {
      return { lifts: [], more: false }
    },
    async exerciseStats(items) {
      return items.map(({ ex }) => ({ ex, count: 0, first: null, last: null, best: null }))
    },
    async workoutDays(from) {
      await reach()
      const ts = [...rows].filter(([key, r]) => historyOf(key)?.kind === 'workout' && !r.deleted).map(([key]) => historyOf(key)!.t)
      return { days: ts.filter((t) => t >= from).sort((a, b) => a - b), total: ts.length }
    },
    async workoutsOn() {
      return []
    },
    async push(changes) {
      await reach()
      s.pushes += 1
      expect(changes.length).toBeLessThanOrEqual(MAX_CHANGES)
      let written = 0
      for (const c of changes) {
        const r = rows.get(c.key)
        if (r && r.updatedAt >= c.updatedAt) continue
        rows.set(c.key, { ...(!c.deleted && { value: c.value }), updatedAt: c.updatedAt, deleted: c.deleted, seq: ++seq })
        written += 1
      }
      heads.forEach((h) => h(seq))
      return { seq, written, rejected: [] }
    },
  }
  /** the deletions cleaned up (convex/prune.ts) */
  const prune = () => {
    for (const [key, r] of rows)
      if (r.deleted) {
        rows.delete(key)
        s.prunedSeq = Math.max(s.prunedSeq, r.seq)
      }
  }
  return Object.assign(s, { transport, rows, prune })
}

/** a phone: its store as the engine sees it (store.ts's `kept`, `setSync`, `applyFromServer`), and a way to change it */
function phone(state: State = empty) {
  let saved = state
  let stamps: Stamps = {}
  let sync: SyncMeta = { protocol: PROTOCOL, base: {}, cursor: 0 }
  let clock = AT
  const kept = new Set<() => void>()
  const local: Local = {
    kept: () => ({ saved, stamps, sync, draftsOpen: false }),
    onKept: (l) => (kept.add(l), () => kept.delete(l)),
    setSync: (next) => void (sync = next),
    applyFromServer: (patch, stamped, next) => {
      saved = { ...saved, ...patch }
      stamps = { ...stamps, ...stamped }
      sync = next
    },
    applyTrim: (patch, nextStamps, next) => {
      saved = { ...saved, ...patch }
      stamps = nextStamps
      sync = next
    },
  }
  return {
    local,
    get: () => saved,
    sync: () => sync,
    /** a change kept on this phone, stamped as the store stamps it */
    change(patch: Partial<State>) {
      clock += 1000
      for (const k of Object.keys(patch)) if (isSynced(k)) stamps = stampSlice(stamps, k, saved[k], patch[k as keyof State] as never, clock)
      saved = { ...saved, ...patch }
      kept.forEach((l) => l())
    },
    /** this phone's clock, for a change made "later" than another phone's */
    setClock: (t: number) => void (clock = t),
  }
}

/** a run to the end: the engine's next idle after `go` */
async function synced(engine: SyncEngine, go: () => void = () => engine.soon(0)) {
  await new Promise<void>((done, fail) => {
    const was = engine.status.syncedAt
    const stop = engine.subscribe(() => {
      if (engine.status.phase === 'idle' && engine.status.syncedAt !== was) stop(), done()
      if (engine.status.phase === 'refused') stop(), fail(new Error('refused'))
    })
    go()
  })
}

test.describe('whole runs', () => {
  test('a change on one phone reaches the other; a deletion too', async () => {
    const srv = server()
    const a = phone({ ...empty, weights: { 'BACK SQUAT': 100 } })
    const b = phone({ ...empty, program: null, week: null })
    const ea = new SyncEngine(srv.transport, a.local)
    const eb = new SyncEngine(srv.transport, b.local)
    await synced(ea, () => ea.start())
    await synced(eb, () => eb.start())
    expect(b.get().weights).toEqual({ 'BACK SQUAT': 100 })

    a.change({ weights: { 'BACK SQUAT': 105, 'LEG PRESS': 140 } })
    await synced(ea)
    await synced(eb)
    expect(b.get().weights).toEqual({ 'BACK SQUAT': 105, 'LEG PRESS': 140 })

    // (later than A's change: B has seen it)
    b.setClock(AT + 60_000)
    b.change({ weights: { 'BACK SQUAT': 105 } })
    await synced(eb)
    await synced(ea)
    expect(a.get().weights).toEqual({ 'BACK SQUAT': 105 })
    ea.stop()
    eb.stop()
  })

  test('both phones change the same record offline: the later change wins on both', async () => {
    const srv = server()
    const a = phone()
    const b = phone()
    const ea = new SyncEngine(srv.transport, a.local)
    const eb = new SyncEngine(srv.transport, b.local)
    await synced(ea, () => ea.start())
    await synced(eb, () => eb.start())
    srv.down = true
    a.setClock(AT + 10_000)
    a.change({ weights: { 'BACK SQUAT': 110 } })
    b.setClock(AT + 20_000)
    b.change({ weights: { 'BACK SQUAT': 95 } })
    srv.down = false
    // the earlier change goes up second: the server keeps the later one, and both phones end with it
    await synced(eb)
    await synced(ea)
    await synced(eb)
    expect(a.get().weights).toEqual({ 'BACK SQUAT': 95 })
    expect(b.get().weights).toEqual({ 'BACK SQUAT': 95 })
    ea.stop()
    eb.stop()
  })

  test('offline, nothing is lost: what’s waiting goes up once the server can be reached', async () => {
    const srv = server()
    srv.down = true
    const a = phone()
    const ea = new SyncEngine(srv.transport, a.local).start()
    a.change({ weights: { 'BACK SQUAT': 100 } })
    await expect.poll(() => ea.status.phase).toMatch(/offline|error/)
    expect(ea.status.waiting).toBeGreaterThan(0)
    srv.down = false
    await synced(ea)
    expect(srv.rows.get('weight:BACK SQUAT')).toMatchObject({ value: 100 })
    expect(ea.status.waiting).toBe(0)
    ea.stop()
  })

  test('a long history goes up in pushes of at most MAX_CHANGES, and comes down whole', async () => {
    const srv = server()
    // (all kept on a phone: the last LIFTS_KEPT of each of many exercises)
    const recent = Date.now() - 3_600_000
    const history = Array.from({ length: MAX_CHANGES + 30 }, (_, i) => lift(recent + i, `EXERCISE ${Math.floor(i / LIFTS_KEPT)}`, recent - 5000))
    const a = phone({ ...empty, history })
    const ea = new SyncEngine(srv.transport, a.local)
    await synced(ea, () => ea.start())
    expect(srv.pushes).toBe(2)
    const b = phone({ ...empty, program: null, week: null })
    const eb = new SyncEngine(srv.transport, b.local)
    await synced(eb, () => eb.start())
    expect(b.get().history).toHaveLength(MAX_CHANGES + 30)
    ea.stop()
    eb.stop()
  })

  test('turned away by a server that’s behind the app: asked again later, and sync carries on once it has caught up', async () => {
    const srv = server()
    let behind = true
    const transport: Transport = {
      ...srv.transport,
      pull: async (since) => (behind ? { refused: 'server-behind' } : srv.transport.pull(since)),
      push: async (changes) => (behind ? { refused: 'server-behind' } : srv.transport.push(changes)),
    }
    const a = phone({ ...empty, weights: { 'BACK SQUAT': 100 } })
    const ea = new SyncEngine(transport, a.local, { behindRetryMs: 50 }).start()
    await expect.poll(() => ea.status.phase).toBe('refused')
    expect(ea.status.refused).toBe('server-behind')
    behind = false
    await expect.poll(() => ea.status.phase).toBe('idle')
    expect(srv.rows.get('weight:BACK SQUAT')).toMatchObject({ value: 100 })
    ea.stop()
  })

  test('an app too old stays paused: it waits for its update', async () => {
    const srv = server()
    const transport: Transport = { ...srv.transport, push: async () => ({ refused: 'update-app' }), pull: async () => ({ refused: 'update-app' }) }
    const a = phone({ ...empty, weights: { 'BACK SQUAT': 100 } })
    const ea = new SyncEngine(transport, a.local, { behindRetryMs: 50 }).start()
    await expect.poll(() => ea.status.phase).toBe('refused')
    await new Promise((r) => setTimeout(r, 300))
    expect(ea.status.phase).toBe('refused')
    expect(ea.status.refused).toBe('update-app')
    ea.stop()
  })

  test('an app updated to a new protocol starts again: everything goes up afresh', async () => {
    const srv = server()
    const a = phone({ ...empty, weights: { 'BACK SQUAT': 100 } })
    // (as kept under protocol 1: the server had it all)
    a.local.setSync({ protocol: 1, base: { 'weight:BACK SQUAT': 0, 'profile:program': 0, 'profile:week': 0, 'profile:unit': 0 }, cursor: 9 })
    const ea = new SyncEngine(srv.transport, a.local)
    await synced(ea, () => ea.start())
    expect(srv.rows.get('weight:BACK SQUAT')).toMatchObject({ value: 100 })
    expect(a.sync()).toMatchObject({ protocol: PROTOCOL, started: true })
    ea.stop()
  })
})

test.describe('away while deletions were cleaned up', () => {
  test('a phone whose place is before them downloads afresh, and lets go of what was deleted — keeping its own changes', async () => {
    const srv = server()
    const recent = Date.now() - 86_400_000
    const log = { t: recent, startedAt: recent - 3_000_000, program: 'upperlower' as const, week: 1, day: 0, done: 7, skipped: 0, sets: 21, volume: 1, durationSec: 1 }
    const a = phone({ ...empty, weights: { 'BACK SQUAT': 100 }, pins: { 'upperlower|0|BACK SQUAT': 'HACK SQUAT' }, sessions: [log] })
    const ea = new SyncEngine(srv.transport, a.local)
    await synced(ea, () => ea.start())
    ea.stop()
    // another phone deletes the pin and the workout; months later, the deletions are cleaned up
    const b = phone({ ...empty, program: null, week: null })
    const eb = new SyncEngine(srv.transport, b.local)
    await synced(eb, () => eb.start())
    b.setClock(Date.now())
    b.change({ pins: {}, sessions: [] })
    await synced(eb)
    eb.stop()
    srv.prune()
    expect(srv.rows.has(`workout:${recent}`)).toBe(false)

    // the first phone comes back, with a change of its own meanwhile
    a.setClock(Date.now() + 1000)
    a.change({ weights: { 'BACK SQUAT': 105 } })
    const back = new SyncEngine(srv.transport, a.local)
    await synced(back, () => back.start())
    expect(a.get().pins).toEqual({})
    expect(a.get().sessions).toEqual([])
    expect(a.get().weights).toEqual({ 'BACK SQUAT': 105 })
    expect(srv.rows.get('weight:BACK SQUAT')).toMatchObject({ value: 105 })
    expect(a.sync().cursor).toBeGreaterThanOrEqual(srv.prunedSeq)
    back.stop()
  })
})

test.describe('what the phone keeps', () => {
  const now = Date.now()
  const DAY = 86_400_000
  const old = workoutsFrom(now) - DAY
  const recent = now - DAY
  const log = (t: number) => ({ t, startedAt: t - 3_000_000, program: 'upperlower' as const, week: 1, day: 0, done: 7, skipped: 0, sets: 21, volume: 1, durationSec: 1 })
  /** an exercise's lifts, a day apart, the last one `recent` */
  const lifts = (n: number, ex = 'BACK SQUAT') => Array.from({ length: n }, (_, i) => ({ ...lift(recent - (n - 1 - i) * DAY, ex), weight: 80 + i }))

  test('once the server has them: each exercise’s last lifts stay, the older ones leave — their weights kept as its best', async () => {
    const srv = server()
    const squats = lifts(LIFTS_KEPT + 2)
    // (the oldest two were the heaviest)
    squats[0].weight = 150
    const a = phone({ ...empty, history: [...squats, ...lifts(3, 'LEG PRESS')] })
    const ea = new SyncEngine(srv.transport, a.local)
    await synced(ea, () => ea.start())
    expect(a.get().history.filter((h) => h.ex === 'BACK SQUAT').map((h) => h.t)).toEqual(squats.slice(2).map((h) => h.t))
    expect(a.get().history.filter((h) => h.ex === 'LEG PRESS')).toHaveLength(3)
    expect(a.sync().bests).toEqual({ 'BACK SQUAT': 150 })
    // the server has them all, and they don't come back down
    expect([...srv.rows.keys()].filter((k) => k.startsWith('lift:'))).toHaveLength(LIFTS_KEPT + 5)
    await synced(ea)
    expect(a.get().history).toHaveLength(LIFTS_KEPT + 3)
    ea.stop()
  })

  test('workout logs older than the phone keeps leave it, once the server has them — their dates stay for the heatmap and the streak', async () => {
    const srv = server()
    const a = phone({ ...empty, sessions: [log(old - 7 * DAY), log(old), log(recent)] })
    const ea = new SyncEngine(srv.transport, a.local)
    await synced(ea, () => ea.start())
    expect(a.get().sessions.map((w) => w.t)).toEqual([recent])
    expect(a.sync()).toMatchObject({ days: [old - 7 * DAY, old, recent], total: 3 })
    ea.stop()
  })

  test('what isn’t on the server yet stays until it is; the workout in progress keeps its lifts', () => {
    const running = { program: 'upperlower' as const, week: 1, day: 0, startedAt: recent - 10_000, current: 0, status: [], setsDone: [], restEndsAt: null, restTotal: 0 }
    const squats = lifts(LIFTS_KEPT + 1)
    const s = { ...empty, session: running, history: [...squats, lift(recent, 'LEG PRESS', running.startedAt)], sessions: [log(old)] }
    // (nothing has gone up)
    expect(trim(s, {}, { base: {}, cursor: 1 }, now)).toBeNull()
  })

  test('a first download brings the recent workouts and each exercise’s last lifts; the dates of the year’s workouts come after', async () => {
    const srv = server()
    const a = phone({ ...empty, history: lifts(LIFTS_KEPT + 3), sessions: [log(old), log(recent)] })
    const ea = new SyncEngine(srv.transport, a.local)
    await synced(ea, () => ea.start())
    ea.stop()
    const b = phone({ ...empty, program: null, week: null })
    const eb = new SyncEngine(srv.transport, b.local)
    await synced(eb, () => eb.start())
    expect(b.get().sessions.map((w) => w.t)).toEqual([recent])
    expect(b.get().history).toHaveLength(LIFTS_KEPT)
    expect(b.sync()).toMatchObject({ days: [old, recent], total: 2 })
    eb.stop()
  })
})
