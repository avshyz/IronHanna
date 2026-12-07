import type { ConvexReactClient } from 'convex/react'
import { api } from '../../convex/_generated/api'
import { PROTOCOL } from '../../convex/syncProtocol'
import type { LogEntry, SessionLog } from '../store'
import type { Transport } from './engine'

/** how long a call may take before it counts as failed (the engine tries again later) */
const TIMEOUT_MS = 20_000

/**
 * The server, through the Convex client (src/lib/convex.tsx). A call is made only while the client's socket is
 * up, and never waited on for long: while it's down, Convex would hold a call in memory until it reconnects — lost
 * if iOS kills the app. What's waiting is the engine's to know (sync/engine.ts), on the phone; a push that does
 * arrive late is harmless (the server ignores a change it already has).
 */
export function convexTransport(client: ConvexReactClient): Transport {
  const call = <T>(go: () => Promise<T>) => {
    if (!client.connectionState().isWebSocketConnected) return Promise.reject(new Error('offline'))
    return Promise.race([go(), new Promise<never>((_, no) => setTimeout(() => no(new Error('timed out')), TIMEOUT_MS))])
  }
  return {
    watchHead(onSeq, onRefused) {
      const watch = client.watchQuery(api.sync.head, { protocol: PROTOCOL })
      const read = () => {
        try {
          const r = watch.localQueryResult()
          if (!r) return
          if ('refused' in r) onRefused(r)
          else onSeq(r.seq)
        } catch {
          /* the server failed (or the token isn't there yet): the next update tries again */
        }
      }
      const stop = watch.onUpdate(read)
      read()
      return stop
    },
    watchConnection(onChange) {
      let up = client.connectionState().isWebSocketConnected
      return client.subscribeToConnectionState((c) => {
        if (c.isWebSocketConnected !== up) onChange((up = c.isWebSocketConnected))
      })
    },
    pullStart: (workoutsFrom, after, seq) => call(() => client.query(api.sync.pullStart, { protocol: PROTOCOL, workoutsFrom, after, seq })),
    pull: (since, workoutsFrom) => call(() => client.query(api.sync.pull, { protocol: PROTOCOL, since, workoutsFrom })),
    push: (changes) => call(() => client.mutation(api.sync.push, { protocol: PROTOCOL, changes })),
    // (the server keeps a lift's routine as any string: it's the app's own)
    liftsOf: (ex, before, limit) => call(() => client.query(api.history.liftsOf, { ex, before, limit }) as Promise<{ lifts: LogEntry[]; more: boolean }>),
    exerciseStats: (ex, before) => call(() => client.query(api.history.exerciseStats, { ex, before })),
    workoutDays: (from) => call(() => client.query(api.history.workoutDays, { from })),
    workoutsOn: (from, to) => call(() => client.query(api.history.workoutsOn, { from, to }) as Promise<SessionLog[]>),
  }
}
