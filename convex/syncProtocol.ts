/**
 * The sync protocol between the app and these functions (plans/convex-sync.md), shared by both sides: the app
 * imports it from here.
 *
 * An installed app keeps running its build until it reloads, while these functions deploy on their own — so every
 * call says which protocol the app speaks, and the server answers one it doesn't support with a refusal instead
 * of guessing: an app too old is told to update (it keeps its data and waits), a server too old to wait.
 */
export const PROTOCOL = 2
/** the oldest app protocol the server still syncs with (1 kept every record in one table: an app speaking it
 *  re-uploads into the new layout once it has updated) */
export const MIN_PROTOCOL = 2

/** the most changes one push carries (a long history goes up in several), well inside a mutation's ~8,000 writes */
export const MAX_CHANGES = 500
/** the most changes one pull hands back */
export const PAGE = 500

/** the kinds of record (src/sync/records.ts): a record's key is `<kind>:<what it is>` */
export const KINDS = ['profile', 'weight', 'routine', 'pin', 'tweak', 'custom', 'cycle', 'freeze', 'done', 'workout', 'lift'] as const
export type Kind = (typeof KINDS)[number]
/** a key's longest */
export const MAX_KEY = 300
/** a record's value, as JSON, at its largest (they're a few hundred bytes; a document can be 1 MiB) */
export const MAX_VALUE = 64 * 1024
/** how far ahead of the server's clock a change's time can be before it's taken as garbage */
export const MAX_AHEAD_MS = 365 * 24 * 3_600_000

/** why a call was refused: the app is older than the server supports, or newer than the server knows */
export type Refusal = { refused: 'update-app' | 'server-behind' }
export function refusal(protocol: number): Refusal | null {
  if (protocol < MIN_PROTOCOL) return { refused: 'update-app' }
  if (protocol > PROTOCOL) return { refused: 'server-behind' }
  return null
}

/* ---------------------------------------------------------------- where a record lives (protocol 2) */

/**
 * The history — finished workouts and the lifts in them — has a table of its own (`history`), queried by date and
 * by exercise; every other record is current state, kept as entries in the person's `users` row.
 * The phone keeps every workout (they're small) but only the last LIFT_WINDOW_WEEKS weeks of lifts: older lifts are
 * the server's, and the app queries them when it needs them (an exercise's progress).
 */
export const LIFT_WINDOW_WEEKS = 12

export type HistoryKind = 'workout' | 'lift'
/** a history record's kind, time and exercise, from its key — or null for a state record */
export function historyOf(key: string): { kind: HistoryKind; t: number; ex?: string } | null {
  if (key.startsWith('workout:')) return { kind: 'workout', t: Number(key.slice(8)) }
  if (!key.startsWith('lift:')) return null
  const rest = key.slice(5)
  const bar = rest.indexOf('|')
  return { kind: 'lift', t: Number(rest.slice(0, bar)), ex: rest.slice(bar + 1) }
}

/** an exercise's lifts summed up: how many, the first and last with a weight (kg), and the heaviest */
export interface ExerciseStats {
  count: number
  first: { t: number; weight: number } | null
  last: { t: number; weight: number } | null
  best: number | null
}
/** sum up an exercise's lifts, in time order (the server's `exerciseStats`; the app, from lifts it fetched) */
export function summed(lifts: { t: number; weight: number | null }[]): ExerciseStats {
  const weighted = lifts.filter((l): l is { t: number; weight: number } => l.weight != null)
  const at = (l: { t: number; weight: number } | undefined) => (l ? { t: l.t, weight: l.weight } : null)
  return {
    count: lifts.length,
    first: at(weighted[0]),
    last: at(weighted[weighted.length - 1]),
    best: weighted.length ? Math.max(...weighted.map((l) => l.weight)) : null,
  }
}
