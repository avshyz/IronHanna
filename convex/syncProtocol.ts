/**
 * The sync protocol between the app and these functions (plans/convex-sync.md), shared by both sides: the app
 * imports it from here.
 *
 * An installed app keeps running its build until it reloads, while these functions deploy on their own — so every
 * call says which protocol the app speaks, and the server answers one it doesn't support with a refusal instead
 * of guessing: an app too old is told to update (it keeps its data and waits), a server too old to wait.
 */
export const PROTOCOL = 1
/** the oldest app protocol the server still syncs with */
export const MIN_PROTOCOL = 1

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
