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
/** the most exercises one `exerciseStats` sums up */
export const MAX_STATS = 200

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
 * Current state lives in the person's `users` row, a map per kind, like the app's store: `weights: { 'BACK SQUAT': 100 }`,
 * `pins: { 'upperlower|0|BACK SQUAT': 'HACK SQUAT' }`… with each entry's stamp (when it changed, its change number,
 * or that it was deleted) in `stamps`, kind by kind. The history has two tables: `workouts` (one row per finished
 * workout) and `lifts` (one row per exercise logged: its date, weight, sets and reps).
 * The phone keeps what its screens show without asking: each exercise's last LIFTS_KEPT lifts (its recent progress),
 * the full logs of the last WORKOUT_LOG_WEEKS weeks' workouts (Home's program week: when and how long each took),
 * and the dates of a year's workouts (`workoutDays`: the heatmap, the streak). The rest is the server's, asked for
 * when a screen needs it: an exercise's older lifts, an older day's workouts.
 */
export const LIFTS_KEPT = 10
export const WORKOUT_LOG_WEEKS = 8

/** each kind of current-state record: the field of the `users` row that holds them, by what identifies each */
export const STATE_FIELDS = {
  profile: 'profile',
  weight: 'weights',
  routine: 'routines',
  pin: 'pins',
  tweak: 'tweaks',
  custom: 'custom',
  cycle: 'cycles',
  freeze: 'freezes',
  done: 'done',
} as const
export type StateKind = keyof typeof STATE_FIELDS
export type StateField = (typeof STATE_FIELDS)[StateKind]
/** the most entries one of them holds (a Convex object's limit) */
export const MAX_ENTRIES = 1024

/**
 * What identifies a record, as a key of one of those maps. Convex takes printable ASCII that doesn't start with `$`
 * or `_`: anything else is %-escaped (and `%` itself), so `BACK SQUAT` stays as it is. `idOf` turns it back.
 */
export const fieldKey = (id: string) => id.replace(/[^\x20-\x7e]|%|^[$_]/gu, (c) => (c === '_' ? '%5F' : encodeURIComponent(c)))
export const idOf = (field: string) => decodeURIComponent(field)

export type HistoryKind = 'workout' | 'lift'
/** a history record's kind, time and exercise, from its key — or null for a state record */
export function historyOf(key: string): { kind: HistoryKind; t: number; ex?: string } | null {
  if (key.startsWith('workout:')) return { kind: 'workout', t: Number(key.slice(8)) }
  if (!key.startsWith('lift:')) return null
  const rest = key.slice(5)
  const bar = rest.indexOf('|')
  return { kind: 'lift', t: Number(rest.slice(0, bar)), ex: rest.slice(bar + 1) }
}

/**
 * An exercise's lifts before the phone's window, summed up: how many, the first and last with a weight (kg) — and
 * the heaviest (the server's `exerciseStats`: ever, which records are measured against; summed by the app from
 * lifts it fetched: of those).
 */
export interface ExerciseStats {
  count: number
  first: { t: number; weight: number } | null
  last: { t: number; weight: number } | null
  best: number | null
}
/** sum up an exercise's lifts, in time order (the app, from lifts it fetched; the fake server) */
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
