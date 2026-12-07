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

/** a record's change, as it travels: its value, or `gone` for a deletion */
export interface RecordChange {
  key: RecordKey
  value?: unknown
  gone: boolean
}

const sortByT = <T extends { t: number }>(list: T[]) => list.sort((a, b) => a.t - b.t)

/**
 * The store with these records' changes made: the patch for the slices they touch (the reverse of `sliceRecords`).
 * A change to a record the store doesn't know the kind of is skipped (a newer app's).
 */
export function applyRecords(s: State, changes: RecordChange[]): Partial<State> {
  const patch: Record<string, unknown> = {}
  /** the slice, copied once into the patch */
  const slice = <T>(name: keyof State, copy: (v: T) => T, empty: T): T => {
    if (!(name in patch)) patch[name] = copy(((s[name] as T | undefined) ?? empty) as T)
    return patch[name] as T
  }
  const map = (name: keyof State) => slice<Record<string, unknown>>(name, (v) => ({ ...v }), {})
  for (const { key, value, gone } of changes) {
    const at = key.indexOf(':')
    const kind = key.slice(0, at)
    const id = key.slice(at + 1)
    switch (kind) {
      case 'profile':
        if (!(SYNCED as readonly string[]).includes(id)) break
        patch[id] = gone ? undefined : value
        break
      case 'weight':
      case 'routine':
      case 'pin':
      case 'tweak':
      case 'cycle': {
        const m = map(({ weight: 'weights', routine: 'routines', pin: 'pins', tweak: 'tweaks', cycle: 'cycleStart' } as const)[kind])
        if (gone) delete m[id]
        else m[id] = value
        break
      }
      case 'custom': {
        const list = slice<NonNullable<State['custom']>>('custom', (v) => v.slice(), [])
        const n = Number(id)
        const i = list.findIndex((c) => c.id === n)
        if (gone) {
          if (i >= 0) list.splice(i, 1)
        } else if (i >= 0) list[i] = { id: n, ...(value as object) } as (typeof list)[number]
        else list.push({ id: n, ...(value as object) } as (typeof list)[number])
        break
      }
      case 'freeze': {
        const weeks = slice<State['freezes']>('freezes', (v) => v.slice(), [])
        const w = Number(id)
        const i = weeks.indexOf(w)
        if (gone && i >= 0) weeks.splice(i, 1)
        if (!gone && i < 0) weeks.push(w)
        weeks.sort((a, b) => a - b)
        break
      }
      case 'done': {
        const done = slice<State['completed']>('completed', (v) => ({ ...v }), {}) as Record<string, Record<number, number[]>>
        const [program, week] = id.split('|')
        const weeks = { ...(done[program] ?? {}) }
        if (gone) delete weeks[Number(week)]
        else weeks[Number(week)] = value as number[]
        done[program] = weeks
        break
      }
      case 'workout': {
        const list = slice<State['sessions']>('sessions', (v) => v.slice(), [])
        const t = Number(id)
        const i = list.findIndex((x) => x.t === t)
        if (i >= 0) list.splice(i, 1)
        if (!gone) list.push(value as (typeof list)[number])
        sortByT(list)
        break
      }
      case 'lift': {
        const list = slice<State['history']>('history', (v) => v.slice(), [])
        const bar = id.indexOf('|')
        const t = Number(id.slice(0, bar))
        const ex = id.slice(bar + 1)
        const i = list.findIndex((x) => x.t === t && x.ex === ex)
        if (i >= 0) list.splice(i, 1)
        if (!gone) list.push(value as (typeof list)[number])
        sortByT(list)
        break
      }
    }
  }
  return patch as Partial<State>
}
