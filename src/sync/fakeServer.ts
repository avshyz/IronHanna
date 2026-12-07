import { MAX_CHANGES, PAGE, type Refusal } from '../../convex/syncProtocol'
import type { ServerChange, Transport } from './engine'

/*
 * e2e: a stand-in for the Convex functions (convex/sync.ts), in the page — same rules: per person, every write
 * numbered, the later change wins and a tie keeps what it has. Kept in localStorage, so a spec can seed it, read
 * it, and reload. Unreachable while the browser is offline (Playwright's setOffline) or while a spec says so.
 * On only when a spec switches it on: the rest of the suite runs without sync, as before.
 */
export const FAKE_SYNC_KEY = 'ironhanna:e2e-sync'
export const FAKE_SERVER_KEY = 'ironhanna:e2e-server'
export const FAKE_SERVER_DOWN_KEY = 'ironhanna:e2e-server-down'
/** e2e: the server turns the app away ('update-app' or 'server-behind'), as Convex does an outdated one */
export const FAKE_SERVER_REFUSE_KEY = 'ironhanna:e2e-server-refuse'
/** e2e: how long each call takes, in ms (a slow network) */
export const FAKE_SERVER_DELAY_KEY = 'ironhanna:e2e-server-delay'

type Row = { value?: unknown; updatedAt: number; deleted: boolean; seq: number }
type Db = Record<string, { seq: number; records: Record<string, Row> }>

export const fakeSyncOn = () => localStorage.getItem(FAKE_SYNC_KEY) === 'on'

export function fakeTransport(user: string): Transport {
  const read = (): Db => JSON.parse(localStorage.getItem(FAKE_SERVER_KEY) ?? '{}')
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
    pull: (since) =>
      call(() => {
        const no = refused()
        if (no) return no
        const me = read()[user]
        if (!me) return { changes: [], seq: 0, more: false }
        const rows: ServerChange[] = Object.entries(me.records)
          .map(([key, r]) => ({ key, ...r }))
          .filter((r) => r.seq > since)
          .sort((a, b) => a.seq - b.seq)
        const page = rows.slice(0, PAGE)
        return { changes: page, seq: page.length ? page[page.length - 1].seq : since, more: rows.length > PAGE }
      }),
    push: (changes) =>
      call(() => {
        const no = refused()
        if (no) return no
        if (changes.length > MAX_CHANGES) throw new Error(`a push carries at most ${MAX_CHANGES} changes`)
        const db = read()
        const me = (db[user] ??= { seq: 0, records: {} })
        let written = 0
        for (const c of changes) {
          const row = me.records[c.key]
          if (row && row.updatedAt >= c.updatedAt) continue
          me.seq += 1
          me.records[c.key] = { ...(!c.deleted && { value: c.value }), updatedAt: c.updatedAt, deleted: c.deleted, seq: me.seq }
          written += 1
        }
        localStorage.setItem(FAKE_SERVER_KEY, JSON.stringify(db))
        return { seq: me.seq, written, rejected: [] }
      }),
  }
}
