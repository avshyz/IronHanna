import { historyOf, LIFTS_KEPT, MAX_CHANGES, PAGE, summed, type Refusal } from '../../convex/syncProtocol'
import type { LogEntry, SessionLog } from '../store'
import type { ExerciseStats, ServerChange, Transport } from './engine'

/*
 * e2e: a stand-in for the Convex functions (convex/sync.ts, convex/history.ts), in the page — same rules (not the
 * same layout: records by key): per person, every write numbered, the later change wins and a tie keeps what it
 * has; a deleted workout takes its lifts; a first download brings the recent workouts and each exercise's last
 * lifts; workouts older than a device keeps a log of left out of its pulls.
 * Kept in localStorage, so a spec can seed it, read it, and reload. Unreachable while the browser is offline
 * (Playwright's setOffline) or while a spec says so. On only when a spec switches it on: the rest of the suite
 * runs without sync, as before.
 */
export const FAKE_SYNC_KEY = 'ironhanna:e2e-sync'
export const FAKE_SERVER_KEY = 'ironhanna:e2e-server'
export const FAKE_SERVER_DOWN_KEY = 'ironhanna:e2e-server-down'
/** e2e: the server turns the app away ('update-app' or 'server-behind'), as Convex does an outdated one */
export const FAKE_SERVER_REFUSE_KEY = 'ironhanna:e2e-server-refuse'
/** e2e: how long each call takes, in ms (a slow network) */
export const FAKE_SERVER_DELAY_KEY = 'ironhanna:e2e-server-delay'

type Row = { value?: unknown; updatedAt: number; deleted: boolean; seq: number }
/** a person: their change number, their state's entries and their history's rows, by key */
type Person = { seq: number; state: Record<string, Row>; history: Record<string, Row> }
type Db = Record<string, Person>

export const fakeSyncOn = () => localStorage.getItem(FAKE_SYNC_KEY) === 'on'

export function fakeTransport(user: string): Transport {
  const read = (): Db => JSON.parse(localStorage.getItem(FAKE_SERVER_KEY) ?? '{}')
  const me = (db: Db) => (db[user] ??= { seq: 0, state: {}, history: {} })
  const reachable = () => navigator.onLine && localStorage.getItem(FAKE_SERVER_DOWN_KEY) !== '1'
  const refused = (): Refusal | null => {
    const r = localStorage.getItem(FAKE_SERVER_REFUSE_KEY)
    return r === 'update-app' || r === 'server-behind' ? { refused: r } : null
  }
  const call = async <T>(answer: () => T) => {
    // (a network's worth of waiting, so a spec can see the syncing — or a slow one's)
    await new Promise((r) => setTimeout(r, Number(localStorage.getItem(FAKE_SERVER_DELAY_KEY) ?? 150)))
    if (!reachable()) throw new Error('offline')
    return answer()
  }
  const rows = (rec: Record<string, Row>): ServerChange[] => Object.entries(rec).map(([key, r]) => ({ key, ...r }))
  const lifts = (p: Person, ex: string, before: number) =>
    rows(p.history)
      .filter((r) => !r.deleted && historyOf(r.key)?.ex === ex && historyOf(r.key)!.t < before)
      .map((r) => r.value as LogEntry)
      .sort((a, b) => a.t - b.t)
  const workouts = (p: Person | undefined) =>
    p ? rows(p.history).filter((r) => !r.deleted && historyOf(r.key)!.kind === 'workout').map((r) => r.value as SessionLog) : []
  return {
    watchHead(onSeq, onRefused) {
      let last = -1
      const tick = () => {
        if (!reachable()) return
        const no = refused()
        if (no) return onRefused(no)
        const seq = read()[user]?.seq ?? 0
        if (seq !== last) onSeq((last = seq))
      }
      tick()
      const timer = setInterval(tick, 300)
      return () => clearInterval(timer)
    },
    // (one page: the suite's histories are short)
    pullStart: (workoutsFrom, _after, seq) =>
      call(() => {
        const no = refused()
        if (no) return no
        const p = read()[user]
        if (!p) return { state: [], rows: [], next: null, seq: 0 }
        const history = rows(p.history)
        const logs = history.filter((r) => historyOf(r.key)!.kind === 'workout' && historyOf(r.key)!.t >= workoutsFrom)
        // each exercise's last lifts
        const byEx = new Map<string, ServerChange[]>()
        for (const r of history) {
          const h = historyOf(r.key)!
          if (h.kind === 'lift' && !r.deleted) byEx.set(h.ex!, [...(byEx.get(h.ex!) ?? []), r])
        }
        const last = [...byEx.values()].flatMap((list) => list.sort((a, b) => historyOf(b.key)!.t - historyOf(a.key)!.t).slice(0, LIFTS_KEPT))
        return { state: rows(p.state), rows: [...logs, ...last], next: null, seq: seq ?? p.seq }
      }),
    pull: (since, workoutsFrom) =>
      call(() => {
        const no = refused()
        if (no) return no
        const p = read()[user]
        if (!p) return { changes: [], seq: 0, more: false }
        const after = [...rows(p.state), ...rows(p.history).filter((r) => !(historyOf(r.key)!.kind === 'workout' && historyOf(r.key)!.t < workoutsFrom))]
          .filter((r) => r.seq > since)
          .sort((a, b) => a.seq - b.seq)
        const page = after.slice(0, PAGE)
        return { changes: page, seq: after.length > PAGE ? page[page.length - 1].seq : p.seq, more: after.length > PAGE }
      }),
    push: (changes) =>
      call(() => {
        const no = refused()
        if (no) return no
        if (changes.length > MAX_CHANGES) throw new Error(`a push carries at most ${MAX_CHANGES} changes`)
        const db = read()
        const p = me(db)
        let written = 0
        for (const c of changes) {
          const h = historyOf(c.key)
          const table = h ? p.history : p.state
          const was = table[c.key]
          if (was && was.updatedAt >= c.updatedAt) continue
          p.seq += 1
          table[c.key] = { ...(!c.deleted && { value: c.value }), updatedAt: c.updatedAt, deleted: c.deleted, seq: p.seq }
          written += 1
          // a deleted workout takes its lifts with it
          const sid = (was?.value as { startedAt?: number } | undefined)?.startedAt
          if (h?.kind === 'workout' && c.deleted && sid != null)
            for (const [key, r] of Object.entries(p.history))
              if (!r.deleted && historyOf(key)?.kind === 'lift' && (r.value as { sid?: number }).sid === sid) {
                p.seq += 1
                p.history[key] = { updatedAt: c.updatedAt, deleted: true, seq: p.seq }
              }
        }
        localStorage.setItem(FAKE_SERVER_KEY, JSON.stringify(db))
        return { seq: p.seq, written, rejected: [] }
      }),
    liftsOf: (ex, before, limit) =>
      call(() => {
        const p = read()[user]
        const all = p ? lifts(p, ex, before).reverse() : []
        return { lifts: all.slice(0, limit), more: all.length > limit }
      }),
    exerciseStats: (items) =>
      call(() => {
        const p = read()[user]
        // (the heaviest ever, like the server's)
        return items.map(({ ex, before }): ExerciseStats & { ex: string } => ({
          ex,
          ...summed(p ? lifts(p, ex, before) : []),
          best: summed(p ? lifts(p, ex, Infinity) : []).best,
        }))
      }),
    workoutDays: (from) =>
      call(() => {
        const all = workouts(read()[user]).map((w) => w.t)
        return { days: all.filter((t) => t >= from).sort((a, b) => a - b), total: all.length }
      }),
    workoutsOn: (from, to) => call(() => workouts(read()[user]).filter((w) => w.t >= from && w.t < to)),
  }
}
