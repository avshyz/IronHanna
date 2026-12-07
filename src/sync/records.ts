import type { State } from '../store'

/**
 * The data that syncs, as records: each slice of the store splits into one record per thing that can change on its
 * own — an exercise's working weight, a workout's edits, a pinned swap, a logged workout, a lift… A record's key
 * names it (`weight:BACK SQUAT`, `lift:1733500000000|BACK SQUAT`), from what already identifies it in the store,
 * so the same data gives the same keys on every device. Its value is what's kept.
 *
 * Every change to a record that's kept gets a stamp: when it changed, and whether it's gone (deleted). Sync (see
 * plans/convex-sync.md) settles two devices' versions of a record by its stamp — the later change wins — and
 * a deletion travels as a stamped "gone". Data from before stamps existed has none: it counts as older than any
 * change.
 *
 * Pure: no store, no storage. The store keeps the stamps (store.ts).
 */

/** a record's key: its kind, a colon, then what identifies it within that kind */
export type RecordKey = string

/** when a record last changed (epoch ms), and whether that change deleted it */
export interface Stamp {
  at: number
  gone?: true
}
export type Stamps = Record<RecordKey, Stamp>

/** settings that follow you to every device, one record each */
const PROFILE = ['program', 'week', 'unit', 'weeklyGoal', 'onboarded', 'swipeLearned', 'wheelLearned', 'drawerSwipeLearned'] as const

/**
 * The slices that sync. The others stay on the device: sound and keep-screen-on (this phone's), the workout in
 * progress (Decided 4 — its lifts sync once they're logged), the data's layout version.
 */
export const SYNCED = [...PROFILE, 'weights', 'routines', 'pins', 'tweaks', 'custom', 'cycleStart', 'freezes', 'completed', 'sessions', 'history'] as const
export type SyncedKey = (typeof SYNCED)[number]
const synced = new Set<string>(SYNCED)
export const isSynced = (k: string): k is SyncedKey => synced.has(k)

/** a slice's records, key → value */
export function sliceRecords<K extends SyncedKey>(slice: K, v: State[K]): Map<RecordKey, unknown> {
  const out = new Map<RecordKey, unknown>()
  if (v == null) return out
  const each = <T>(kind: string, rec: Record<string, T>) => Object.entries(rec).forEach(([k, x]) => out.set(`${kind}:${k}`, x))
  switch (slice) {
    case 'weights':
      each('weight', v as State['weights'])
      break
    case 'routines':
      each('routine', v as State['routines'])
      break
    case 'pins':
      each('pin', v as State['pins'])
      break
    case 'tweaks':
      each('tweak', v as NonNullable<State['tweaks']>)
      break
    case 'cycleStart':
      each('cycle', v as State['cycleStart'])
      break
    case 'custom':
      for (const { id, ...c } of v as NonNullable<State['custom']>) out.set(`custom:${id}`, c)
      break
    case 'freezes':
      for (const week of v as State['freezes']) out.set(`freeze:${week}`, true)
      break
    case 'completed':
      // the days ticked off in one program week
      for (const [program, weeks] of Object.entries(v as State['completed'])) for (const [week, days] of Object.entries(weeks ?? {})) out.set(`done:${program}|${week}`, days)
      break
    case 'sessions':
      for (const log of v as State['sessions']) out.set(`workout:${log.t}`, log)
      break
    case 'history':
      for (const lift of v as State['history']) out.set(`lift:${lift.t}|${lift.ex}`, lift)
      break
    default:
      // a setting
      out.set(`profile:${slice}`, v)
  }
  return out
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

/**
 * `stamps` with the records of `slice` that changed from `before` to `after` stamped `at`: added and changed
 * ones, and removed ones as gone. Unchanged: the same object back.
 */
export function stampSlice<K extends SyncedKey>(stamps: Stamps, slice: K, before: State[K], after: State[K], at: number): Stamps {
  if (before === after) return stamps
  const was = sliceRecords(slice, before)
  const now = sliceRecords(slice, after)
  let out = stamps
  const stamp = (k: RecordKey, s: Stamp) => {
    if (out === stamps) out = { ...stamps }
    out[k] = s
  }
  for (const [k, x] of now) if (!was.has(k) || !same(was.get(k), x)) stamp(k, { at })
  for (const k of was.keys()) if (!now.has(k)) stamp(k, { at, gone: true })
  return out
}
