import { useEffect, useSyncExternalStore } from 'react'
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

/** sync runs while `ready` (the server knows who's calling) and the phone's data is `userId`'s */
export function useSync(transport: () => Transport, userId: string | null, ready: boolean) {
  const owner = useOwner()
  const on = ready && userId != null && owner === userId
  useEffect(() => {
    if (!on) return
    runWith(transport())
    return () => runWith(null)
    // (a new transport only for another person: `transport` is made fresh on every render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, userId])
}

/** how sync is doing (null: it isn't running) — for the status pill (step 7) */
export function useSyncStatus(): SyncStatus | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => engine?.status ?? null,
  )
}

/** e2e: sync against the fake server (sync/fakeServer.ts), when a spec switches it on */
export function FakeSync() {
  const { userId } = useAccount()
  useSync(() => fakeTransport(userId!), userId, fakeSyncOn())
  return null
}

// e2e (the dev server only): how sync is doing
if (import.meta.env.DEV && typeof window !== 'undefined') {
  const w = window as unknown as { __ironhanna?: Record<string, unknown> }
  w.__ironhanna = { ...w.__ironhanna, sync: () => engine?.status ?? null }
}
