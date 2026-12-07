import { useEffect, useState, useSyncExternalStore } from 'react'
import { useAccount } from '../lib/account'
import { applyFromServer, applyTrim, forgetOwner, getOwner, kept, markGone, onKept, setSync, useOwner, useSyncMeta, type LogEntry, type SessionLog } from '../store'
import { PAGE, summed } from '../../convex/syncProtocol'
import { liftsFrom, SyncEngine, type ExerciseStats, type Local, type SyncStatus, type Transport } from './engine'
import { fakeSyncOn, fakeTransport } from './fakeServer'

/*
 * Sync runs while someone is signed in, the data on the phone is theirs (store.ts `setOwner`), and the server
 * can tell who they are. One engine at a time; another account, or signing out, stops it.
 */

const local: Local = { kept, onKept, setSync, applyFromServer, applyTrim }
let engine: SyncEngine | null = null
/** how the running engine reaches the server (for the queries the screens make) */
let server: Transport | null = null
/** sync can run in this app: Convex is built in, or (e2e) the fake server is switched on */
let available = false
let unsubscribe: (() => void) | null = null
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())

function runWith(transport: Transport | null) {
  unsubscribe?.()
  unsubscribe = null
  engine?.stop()
  engine = null
  server = transport
  if (transport) {
    engine = new SyncEngine(transport, local)
    unsubscribe = engine.subscribe(() => (track(), changed()))
    engine.start()
  }
  track()
  changed()
}

/* ---------------------------------------------------------------- what the status pill says (step 7) */

/**
 * What the pill by the logo tells (components/SyncPill.tsx): `offline` — the server out of reach for 2s;
 * `syncing` — back, and catching up; `synced` — caught up after being offline, until the pill has shown it (so
 * coming back while you're on another screen still shows on Home); `paused` — the server turned the app away.
 * Ordinary syncing, online, says nothing.
 */
export type Notice = 'offline' | 'syncing' | 'synced' | 'paused' | null
/** how long the server's out of reach before the pill says Offline (not a flash on a blip, or coming back from
 *  the background) */
const OFFLINE_AFTER_MS = 2000
let notice: Notice = null
let downTimer: ReturnType<typeof setTimeout> | null = null
function setNotice(n: Notice) {
  if (n === notice) return
  notice = n
  changed()
}
/** a run that has heard back from the server, or caught up: the server's there */
const reaching = (s: SyncStatus) => s.phase === 'idle' || (s.phase === 'syncing' && s.reached)
function track() {
  const s = engine?.status
  if (!s) {
    if (downTimer) clearTimeout(downTimer)
    downTimer = null
    return setNotice(null)
  }
  if (s.phase === 'refused') return setNotice('paused')
  if (s.phase === 'offline' || s.phase === 'error') {
    if (notice === 'offline' || downTimer) return
    downTimer = setTimeout(() => {
      downTimer = null
      // (still out of reach — a retry that hasn't heard back doesn't count as back)
      if (engine && !reaching(engine.status)) setNotice('offline')
    }, OFFLINE_AFTER_MS)
    return
  }
  if (!reaching(s)) return
  if (downTimer) clearTimeout(downTimer)
  downTimer = null
  if (notice === 'offline' && s.phase === 'syncing') return setNotice('syncing')
  if ((notice === 'offline' || notice === 'syncing') && s.phase === 'idle') return setNotice('synced')
  if (notice === 'paused') setNotice(null)
}
export function useSyncNotice(): Notice {
  return useSyncExternalStore(subscribe, () => notice)
}
/** the pill has shown Synced: it goes */
export function seenSynced() {
  if (notice === 'synced') setNotice(null)
}

/* ---------------------------------------------------------------- signing out (Decided 5) */

/** signed out with everything on the server: sync stops, and the phone's copy goes (store.ts `forgetOwner`) */
export function forgetThisPhone() {
  const owner = getOwner()
  runWith(null)
  if (owner) forgetOlder(owner)
  forgetOwner()
}

/** how long signing out waits for what's waiting to go up */
const SIGN_OUT_WAIT_MS = 6000

/**
 * Before signing out: what's waiting goes up first. Then `clear` — everything is on the server, so the phone's
 * copy can go (it comes back down on sign-in); `ask` — changes haven't gone up (offline, say), or a workout is in
 * progress (it never syncs), and signing out would lose them; `keep` — there's no sync here, so the data stays on
 * the phone, as before accounts.
 */
export async function beforeSignOut(): Promise<{ kind: 'keep' } | { kind: 'clear' } | { kind: 'ask'; waiting: number; workout: boolean }> {
  if (!engine) return { kind: 'keep' }
  const caughtUp = await engine.syncNow(SIGN_OUT_WAIT_MS)
  const waitingNow = engine?.status.waiting ?? 0
  const workout = kept().saved.session != null
  if (caughtUp && waitingNow === 0 && !workout) return { kind: 'clear' }
  return { kind: 'ask', waiting: waitingNow, workout }
}

/** sync runs while `ready` (the server knows who's calling) and the phone's data is `userId`'s; `canRun`: it can
 *  in this app at all (a phone with nothing on it then waits for it: `useWaitForFirstSync`) */
export function useSync(transport: () => Transport, userId: string | null, ready: boolean, canRun = true) {
  const owner = useOwner()
  const on = ready && userId != null && owner === userId
  useEffect(() => {
    available = canRun
    changed()
  }, [canRun])
  useEffect(() => {
    if (!on) return
    runWith(transport())
    return () => runWith(null)
    // (a new transport only for another person: `transport` is made fresh on every render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, userId])
}

/** how sync is doing (null: it isn't running) — for the status pill (step 7) */
function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useSyncStatus(): SyncStatus | null {
  return useSyncExternalStore(subscribe, () => engine?.status ?? null)
}

/** how long a phone with nothing on it waits for its first sync before going on to onboarding */
const FIRST_SYNC_MS = 8000

/**
 * A phone with nothing on it yet (`fresh`: not set up) waits for its first sync, so someone signing in on a new
 * phone gets their own data, not onboarding (App keeps the logo turning meanwhile). It stops waiting once a sync
 * has caught up, as soon as the server can't be reached, or after FIRST_SYNC_MS — then onboarding, and anything
 * that comes down later still arrives.
 */
export function useWaitForFirstSync(fresh: boolean): boolean {
  const status = useSyncStatus()
  const canRun = useSyncExternalStore(subscribe, () => available)
  const [gaveUp, setGaveUp] = useState(false)
  const failed = status != null && (status.phase === 'offline' || status.phase === 'error' || status.phase === 'refused')
  const wait = fresh && canRun && !gaveUp && !status?.syncedAt && !failed
  useEffect(() => {
    if (!wait) return
    const t = setTimeout(() => setGaveUp(true), FIRST_SYNC_MS)
    return () => clearTimeout(t)
  }, [wait])
  return wait
}

/** e2e: sync against the fake server (sync/fakeServer.ts), when a spec switches it on */
export function FakeSync() {
  const { userId } = useAccount()
  const on = fakeSyncOn()
  useSync(() => fakeTransport(userId!), userId, on, on)
  return null
}

// e2e (the dev server only): how sync is doing
if (import.meta.env.DEV && typeof window !== 'undefined') {
  const w = window as unknown as { __ironhanna?: Record<string, unknown> }
  w.__ironhanna = { ...w.__ironhanna, sync: () => engine?.status ?? null }
}

/* ---------------------------------------------------------------- older lifts (before the phone's window) */

/**
 * The phone keeps 12 weeks of lifts (sync/engine.ts `liftsFrom`); older ones are the server's, asked for when a
 * screen needs them. What was fetched is kept, per person and per window (a new week moves the window: asked
 * again), so Progress offline still shows it.
 */
type OlderCache = { from: number; lifts: Record<string, LogEntry[]>; stats: Record<string, ExerciseStats> }
const olderKey = () => `ironhanna:older:${getOwner() ?? ''}`
let older: OlderCache | null = null
let olderOwner: string | null = null
function cache(): OlderCache {
  const from = liftsFrom()
  if (older?.from === from && olderOwner === getOwner()) return older
  olderOwner = getOwner()
  try {
    const kept = JSON.parse(localStorage.getItem(olderKey()) ?? 'null') as OlderCache | null
    older = kept?.from === from ? kept : { from, lifts: {}, stats: {} }
  } catch {
    older = { from, lifts: {}, stats: {} }
  }
  return older
}
function keep(update: (c: OlderCache) => void) {
  const was = cache()
  // (a new object: screens see the change)
  const c = (older = { from: was.from, lifts: { ...was.lifts }, stats: { ...was.stats } })
  update(c)
  try {
    localStorage.setItem(olderKey(), JSON.stringify(c))
  } catch {
    /* (storage full: kept in memory) */
  }
  changed()
}
/** forget what was fetched (signing out) */
function forgetOlder(owner: string) {
  localStorage.removeItem(`ironhanna:older:${owner}`)
  older = null
}

/** a fetched best brings the phone's PR record up to date */
function learnBests(all: [string, ExerciseStats][]) {
  const k = kept()
  const bests = { ...k.sync.bests }
  let more = false
  for (const [ex, st] of all) if (st.best != null && !(bests[ex] >= st.best)) (bests[ex] = st.best), (more = true)
  if (more) setSync({ ...k.sync, bests })
}

const useServer = () => useSyncExternalStore(subscribe, () => server)
/** the phone's lifts may not be all of them: it has synced (and so may have let old ones go, or downloaded only
 *  the window's) */
function useMayLack() {
  const canRun = useSyncExternalStore(subscribe, () => available)
  const started = useSyncMeta((m) => m.started === true)
  return canRun && started
}
const useOlder = () => useSyncExternalStore(subscribe, cache)
/** where the engine is: `up` — it reaches the server; `trying` — finding out; `down` — it can't (or isn't running) */
function useReach(): 'up' | 'trying' | 'down' {
  return useSyncExternalStore(subscribe, () => {
    const s = engine?.status
    if (!s) return 'down'
    if (reaching(s)) return 'up'
    return s.phase === 'syncing' ? 'trying' : 'down'
  })
}

/** ask the server (`ask`), again whenever it's back in reach after failing; `failed`: the last asking failed */
function useAsk(ask: ((t: Transport) => Promise<void>) | null, deps: unknown[]) {
  const transport = useServer()
  const reach = useReach()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (failed && reach === 'up') setAttempt((n) => n + 1)
  }, [failed, reach])
  useEffect(() => {
    if (!transport || !ask) return
    let gone = false
    ask(transport).then(
      () => !gone && setFailed(false),
      () => !gone && setFailed(true),
    )
    return () => {
      gone = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport, attempt, ...deps])
  // (while the engine is still finding out, it isn't offline yet)
  return (failed || !transport) && reach === 'down'
}

/**
 * An exercise's lifts from before the phone's window, oldest first: from the server, or — offline — as last fetched.
 * `lifts` null: not known (offline, never fetched). `offline`: the server can't be asked now. A phone that hasn't
 * synced has every lift: nothing older.
 */
export function useOlderLifts(ex: string): { lifts: LogEntry[] | null; offline: boolean } {
  const mayLack = useMayLack()
  const c = useOlder()
  const offline = useAsk(
    async (transport) => {
      const from = liftsFrom()
      const all: LogEntry[] = []
      for (let before = from; ; ) {
        const page = await transport.liftsOf(ex, before, PAGE)
        all.push(...page.lifts)
        if (!page.more || !page.lifts.length) break
        before = page.lifts[page.lifts.length - 1].t
      }
      all.reverse()
      const st = summed(all)
      keep((c) => ((c.lifts[ex] = all), (c.stats[ex] = st)))
      learnBests([[ex, st]])
    },
    [ex],
  )
  if (!mayLack) return { lifts: [], offline: false }
  return { lifts: c.lifts[ex] ?? null, offline }
}

/**
 * Each exercise's lifts from before the phone's window, summed up (how many, first and last weights, the heaviest):
 * as fetched this window, and those not yet fetched from the server. `offline`: some can't be fetched now.
 */
export function useOlderStats(exes: string[]): { stats: Record<string, ExerciseStats>; offline: boolean } {
  const mayLack = useMayLack()
  const c = useOlder()
  const missing = exes.filter((ex) => !c.stats[ex])
  // (asked once what's waiting has gone up: a deletion on its way would come back counted)
  const settled = useSyncExternalStore(subscribe, () => engine?.status.waiting === 0)
  const want = settled ? missing.join('\n') : ''
  const offline = useAsk(
    want
      ? async (transport) => {
          const from = liftsFrom()
          const all = await Promise.all(want.split('\n').map(async (ex) => [ex, await transport.exerciseStats(ex, from)] as [string, ExerciseStats]))
          keep((c) => all.forEach(([ex, st]) => (c.stats[ex] = st)))
          learnBests(all)
        }
      : null,
    [want],
  )
  if (!mayLack) return { stats: {}, offline: false }
  return { stats: c.stats, offline: offline && missing.length > 0 }
}

/** delete a lift the phone no longer holds: its deletion goes up like any change, and it leaves what was fetched */
export function forgetOlderLift(l: LogEntry) {
  markGone(`lift:${l.t}|${l.ex}`)
  keep((c) => {
    delete c.stats[l.ex]
    if (!c.lifts[l.ex]) return
    c.lifts[l.ex] = c.lifts[l.ex].filter((x) => x.t !== l.t)
    c.stats[l.ex] = summed(c.lifts[l.ex])
  })
}

/** a deleted workout from before the window takes its lifts with it, on the server: what was fetched forgets them */
export function olderWorkoutGone(log: SessionLog) {
  if (log.t >= liftsFrom()) return
  keep((c) => {
    for (const ex of Object.keys(c.lifts)) c.lifts[ex] = c.lifts[ex].filter((l) => l.sid == null || l.sid !== log.startedAt)
    // (which exercises it had isn't known here: totals are asked again)
    c.stats = {}
  })
}

