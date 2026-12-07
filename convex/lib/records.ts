import { v } from 'convex/values'
import { historyOf, KINDS, MAX_AHEAD_MS, MAX_KEY, MAX_VALUE } from '../syncProtocol'
import { stateProblem } from './state'

/*
 * Records as they travel between the app and the server (src/sync/records.ts): a key (`weight:BACK SQUAT`,
 * `workout:<t>`, `lift:<t>|<exercise>`), its value (none once deleted), when it changed on its device, and — coming
 * down — its change number.
 */

/** one record's change, as push takes it */
export const change = v.object({
  key: v.string(),
  /** none for a deleted record */
  value: v.optional(v.any()),
  /** when it changed on its device (epoch ms) */
  updatedAt: v.number(),
  deleted: v.boolean(),
})
export type Change = { key: string; value?: unknown; updatedAt: number; deleted: boolean }
/** …and, coming down, with its change number */
export const numbered = v.object({ key: v.string(), value: v.optional(v.any()), updatedAt: v.number(), deleted: v.boolean(), seq: v.number() })
export type Numbered = Change & { seq: number }

/** the app speaks an older or newer protocol than the server's (syncProtocol.ts `refusal`) */
export const refused = v.object({ refused: v.union(v.literal('update-app'), v.literal('server-behind')) })

/** what came of a change: kept; not (the server had the same or a later one); or no room for it */
export type Written = 'written' | 'older' | 'full'

/** a person's change numbers, as a push hands them out: each record written gets the next */
export type Counter = { next(): number; readonly last: number }
export function counter(from: number): Counter {
  let n = from
  return {
    next: () => ++n,
    get last() {
      return n
    },
  }
}

/** a device's place (a bad number from a client counts as the start: pulling everything again is harmless) */
export const cursor = (n: number) => (Number.isSafeInteger(n) && n >= 0 ? n : 0)

const kinds = new Set<string>(KINDS)

/** why a change can't be kept (a malformed one, from a broken app), or null */
export function problem(c: Change, now: number) {
  const at = c.key.indexOf(':')
  const k = c.key.slice(0, at)
  if (!kinds.has(k) || c.key.length > MAX_KEY || at === c.key.length - 1) return 'key'
  const h = historyOf(c.key)
  if (h && (!Number.isFinite(h.t) || (h.kind === 'lift' && !h.ex))) return 'key'
  if (!Number.isFinite(c.updatedAt) || c.updatedAt < 0 || c.updatedAt > now + MAX_AHEAD_MS) return 'time'
  if (c.deleted !== (c.value === undefined)) return 'value'
  if (c.deleted) return null
  if (JSON.stringify(c.value).length > MAX_VALUE) return 'size'
  if (h) return typeof c.value === 'object' && c.value !== null ? null : 'value'
  return stateProblem(k, c.value)
}
