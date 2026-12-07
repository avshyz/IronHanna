import { useEffect, useState, useSyncExternalStore } from 'react'
import { useAccount } from '../lib/account'
import { applyFromServer, kept, onKept, setSync, useOwner } from '../store'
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
    unsubscribe = engine.subscribe(changed)
    engine.start()
  }
  changed()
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
