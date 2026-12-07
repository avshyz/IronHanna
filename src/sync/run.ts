import { useEffect, useState, useSyncExternalStore } from 'react'
import { useAccount } from '../lib/account'
import { applyFromServer, forgetOwner, kept, onKept, setSync, useOwner } from '../store'
import { SyncEngine, type Local, type SyncStatus, type Transport } from './engine'
import { fakeSyncOn, fakeTransport } from './fakeServer'

/*
 * Sync runs while someone is signed in, the data on the phone is theirs (store.ts `setOwner`), and the server
 * can tell who they are. One engine at a time; another account, or signing out, stops it.
 */

const local: Local = { kept, onKept, setSync, applyFromServer }
let engine: SyncEngine | null = null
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
  runWith(null)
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
