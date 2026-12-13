import { useMemo, useRef, useSyncExternalStore } from 'react'
import { toKg } from './lib/units'
import { isSynced, stampSlice, type Stamps } from './sync/records'
import type { SyncMeta } from './sync/engine'
import { PROTOCOL } from '../convex/syncProtocol'
import { PROGRAMS, TOTAL_WEEKS, estimateMinutes, metaFor, prescriptionFor, type Exercise, type ProgramId, type RoutineId, type Workout } from './data'

export type ExStatus = 'pending' | 'done' | 'skipped'
export type Unit = 'kg' | 'lb'

export interface Session {
  program: RoutineId
  week: number
  day: number
  startedAt: number
  current: number
  status: ExStatus[]
  setsDone: number[]
  /** per exercise: the substitute actually being done (one of its alternatives, data/subs.ts), or null */
  swaps?: (string | null)[]
  /** this session's own list of planned exercises (the workout with your routine edits, plus anything added
   *  or reordered during the session). Missing on sessions started before it existed: the program's list. */
  exercises?: Exercise[]
  /** per exercise: added on top of the program (in the routine, or during this session) */
  added?: boolean[]
  /** warming up before the first exercise: epoch ms when the warm-up ends (null/missing = no warm-up) */
  warmupEndsAt?: number | null
  /** length of the warm-up in seconds, including any added minutes */
  warmupTotal?: number
  /** warm-up on pause: ms that were left when it was paused (null/missing = running) */
  warmupPausedLeft?: number | null
  /** epoch ms when the running rest timer ends */
  restEndsAt: number | null
  restTotal: number
}

/** one completed exercise, used for progress graphs */
export interface LogEntry {
  t: number
  /** startedAt of the session this was logged in */
  sid?: number
  program: RoutineId
  week: number
  day: number
  ex: string
  /** kg (null: none) */
  weight: number | null
  sets: number
  reps: number
  unit: 'reps' | 'sec'
}

export interface SessionLog {
  t: number
  startedAt?: number
  program: RoutineId
  week: number
  day: number
  done: number
  skipped: number
  sets: number
  /** kg lifted (weight × reps × sets) */
  volume: number
  durationSec: number
  /** new heaviest weights hit this session */
  prs?: PR[]
  /** each exercise, in the order done: done or skipped, any swap, what was added (missing on workouts logged before it was kept) */
  exercises?: WorkoutExercise[]
}

/** one exercise of a finished workout */
export interface WorkoutExercise {
  /** the planned exercise */
  ex: string
  done: boolean
  /** the substitute done in its place */
  as?: string
  /** added on top of the program (to the workout, or that day) */
  added?: boolean
  /** sets done */
  sets?: number
}

/** kg */
export interface PR {
  ex: string
  weight: number
  prev: number
}

export interface State {
  /** how the saved data is laid out (see `migrate`): 2 — every weight in kg */
  dataVersion?: number
  /** onboarding is done (a path, or none, and a weekly goal picked). Saved data from before it was kept: set up
   *  once it has a path and a week (see `migrate`) */
  onboarded?: boolean
  /** the path (routine) you're following through its 8 weeks — null: none, just your own workouts (never picked
   *  one, or ended it) */
  program: ProgramId | null
  /** the program week you're on (with no path: the week whose workouts All workouts shows) */
  week: number | null
  /** how weights are shown — they're kept in kg (lib/units.ts) */
  unit: Unit
  sound: boolean
  /** opt-in (Settings): the screen stays on while the workout screen is open, so the rest timer can run and beep */
  keepAwake?: boolean
  /** each exercise's working weight, in kg */
  weights: Record<string, number>
  /** completed[program][week] = day indexes */
  completed: Partial<Record<ProgramId, Record<number, number[]>>>
  session: Session | null
  /** "always swap": pinKey(program, day, planned exercise) → substitute, applied when that workout starts.
   *  (A routine's workouts only: in a workout you built, a swap you keep is the exercise itself — see `settleOwnPins`.) */
  pins: Record<string, string>
  /** when you (re)started each routine's 8 weeks — older workouts don't count toward this run's checkmarks */
  cycleStart: Partial<Record<ProgramId, number>>
  history: LogEntry[]
  sessions: SessionLog[]
  /** calendar weeks (Monday 00:00 timestamps) covered by an approved streak freeze */
  freezes: number[]
  /** workouts a calendar week (Mon–Sun) that light the streak — your own goal, apart from the path: switching or
   *  ending the path leaves it as it is. Onboarding suggests the path's days (see suggestedGoal) */
  weeklyGoal?: number
  /** your edits to each workout (routineKey(program, day)), applied to every week of it */
  routines: Record<string, RoutineEdit>
  /** you've swiped a workout row open at least once — Home stops showing how */
  swipeLearned?: boolean
  /** you've swiped one of an exercise's wheels (sets, reps, rest, weight) at least once — they stop showing how */
  wheelLearned?: boolean
  /** you've used a row's swipe action in a workout's drawer at least once — its rows stop showing what's behind them */
  drawerSwipeLearned?: boolean
  /** sets and reps you've changed in a workout: pinKey(program, day, exercise as done — a swap is its own) */
  tweaks?: Record<string, Tweaks>
  /** workouts you built yourself (All workouts → Add your own workout); one is routine `custom`, day = its id */
  custom?: CustomWorkout[]
}

/** A workout you built: its name and exercises, in order (their sets, reps and rest are tweaks, like any workout's). */
export interface CustomWorkout {
  /** never reused (a deleted one's logs keep pointing at it) */
  id: number
  title: string
  exercises: string[]
}

/**
 * Sets or reps changed for an exercise in one workout (Lower Body #1, every week of it — not the exercise
 * everywhere). Each keeps the prescription it was changed from: it applies while the program still prescribes
 * that, so when a later week moves the exercise on, the program's new numbers win.
 */
export type Tweaks = Partial<Record<TweakField, { plan: number; value: number }>>
/** what can be changed: sets, reps, and rest (by its lower bound — the range keeps its width) */
export type TweakField = 'sets' | 'reps' | 'rest'

/** How you've changed one workout of a routine. Swaps are kept separately, in `pins`. */
export interface RoutineEdit {
  /** exercises added on top of the program's, in the order they come after them (as added, or as you've put them since) */
  added?: string[]
  /** your order, by planned exercise name. Exercises it doesn't mention keep their place. Kept only when it isn't
   *  the natural one (the program's exercises in their order, then the additions): see `keptEdit`. */
  order?: string[]
}

const KEY = 'ironhanna:v1'
/** where the records' change stamps are saved, next to the data, in the same write (they're not part of State) */
const STAMPS = '_stamps'
/** whose data it is (their Clerk user id), saved with it — none yet: data from before accounts, or a fresh start */
const OWNER = '_owner'
/** where sync keeps its place with the server (sync/engine.ts), next to the data it's about */
const SYNC = '_sync'
const noSync = (): SyncMeta => ({ protocol: PROTOCOL, base: {}, cursor: 0, started: false })
/** where an account's data is set aside on this device while someone else is signed in */
const asideKey = (userId: string) => `${KEY}:${userId}`

/** the saved data's layout now (State.dataVersion) */
const DATA_VERSION = 2

const initial: State = {
  dataVersion: DATA_VERSION,
  program: null,
  week: null,
  unit: 'kg',
  sound: true,
  weights: {},
  completed: {},
  session: null,
  pins: {},
  cycleStart: {},
  history: [],
  sessions: [],
  freezes: [],
  routines: {},
}

/**
 * Saved data from before a field existed: someone with a path and a week is set up, and their goal — until now
 * the path's days whenever they hadn't set one — becomes their own, so it stays put when the path changes.
 */
function migrate(s: State): State {
  if (s.onboarded == null && s.program != null && s.week != null) s = { ...s, onboarded: true, weeklyGoal: s.weeklyGoal ?? pathDays(s.program) }
  // version 1 kept weights in the unit you'd picked (switching converted them all): in pounds, they become kg, once
  if ((s.dataVersion ?? 1) < 2) s = { ...(s.unit === 'lb' ? weightsToKg(s) : s), dataVersion: 2 }
  return s
}

/** every weight kept in pounds, in kg */
function weightsToKg(s: State): State {
  const kg = (lb: number) => toKg(lb, 'lb')
  return {
    ...s,
    weights: Object.fromEntries(Object.entries(s.weights).map(([k, w]) => [k, kg(w)])),
    history: s.history.map((h) => (h.weight == null ? h : { ...h, weight: kg(h.weight) })),
    sessions: s.sessions.map((x) => ({ ...x, volume: Math.round(kg(x.volume)), ...(x.prs && { prs: x.prs.map((p) => ({ ...p, weight: kg(p.weight), prev: kg(p.prev) })) }) })),
  }
}

interface Kept {
  data: State
  stamps: Stamps
  owner: string | null
  sync: SyncMeta
}

/** saved data as it was written (null: none) */
function parse(raw: string | null): Kept {
  const none: Kept = { data: initial, stamps: {}, owner: null, sync: noSync() }
  if (!raw) return none
  try {
    const { [STAMPS]: stamps = {}, [OWNER]: owner = null, [SYNC]: sync = noSync(), ...data } = JSON.parse(raw)
    // (saved before it had a layout version: version 1)
    return { data: migrate({ ...initial, ...data, dataVersion: data.dataVersion ?? 1 }), stamps, owner, sync }
  } catch {
    return none
  }
}

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const loaded = parse(read(KEY))
/** what's kept: saved to the phone (and, later, synced) */
let saved: State = loaded.data
/** when each synced record last changed, and whether it's gone (sync/records.ts): what sync settles versions by */
let stamps: Stamps = loaded.stamps
/** whose data this is: the account it syncs with */
let owner: string | null = loaded.owner
/** where sync is with the server, for this owner's data */
let sync: SyncMeta = loaded.sync

const serialize = () => JSON.stringify({ ...saved, [STAMPS]: stamps, [OWNER]: owner, [SYNC]: sync })
function persist() {
  try {
    localStorage.setItem(KEY, serialize())
  } catch {
    /* storage full or blocked — keep in memory */
  }
  syncListeners.forEach((l) => l())
}
const syncListeners = new Set<() => void>()
/** a part of where sync is (sync/engine.ts `SyncMeta`), as it changes (`pick`: a value or a kept object) */
export function useSyncMeta<T>(pick: (m: SyncMeta) => T): T {
  return useSyncExternalStore(
    (l) => (syncListeners.add(l), () => void syncListeners.delete(l)),
    () => pick(sync),
  )
}
/**
 * Drafts (CLAUDE.md rule 2): a drawer's changes that aren't kept yet. Each is a layer over the saved state, for
 * the slices it was begun with; a write to one of those goes into the draft instead. Drafts live in memory only:
 * never saved, never synced — a reload, or the app being killed, drops them. Done commits one; any other way
 * of closing discards it.
 */
interface DraftLayer {
  keys: ReadonlySet<keyof State>
  values: Partial<State>
}
let drafts: DraftLayer[] = []
/** what everyone reads: the saved state with the open drafts over it */
let state: State = saved
const listeners = new Set<() => void>()

export function getState() {
  return state
}

const hasValues = (o: object) => Object.keys(o).length > 0

/** the saved state with the drafts over it */
function recompute() {
  let v = saved
  for (const d of drafts) if (hasValues(d.values)) v = { ...v, ...d.values }
  state = v
}

/** each key of `patch` into the topmost of the first `depth` drafts that holds it, or else into the saved state */
function route(patch: Partial<State>, depth: number) {
  const keep: Partial<State> = {}
  for (const k of Object.keys(patch) as (keyof State)[]) {
    let d: DraftLayer | undefined
    for (let i = depth - 1; i >= 0 && !d; i--) if (drafts[i].keys.has(k)) d = drafts[i]
    if (d) d.values = { ...d.values, [k]: patch[k] }
    else Object.assign(keep, { [k]: patch[k] })
  }
  if (!hasValues(keep)) return
  const next = { ...saved, ...keep }
  // the records that change get this moment's stamp (a draft's, when it's committed: that's when they're kept)
  const at = Date.now()
  for (const k of Object.keys(keep)) if (isSynced(k)) stamps = stampSlice(stamps, k, saved[k], next[k], at)
  saved = next
  persist()
  keptListeners.forEach((l) => l())
}

export function setState(update: Partial<State> | ((s: State) => Partial<State>)) {
  const patch = typeof update === 'function' ? update(state) : update
  route(patch, drafts.length)
  recompute()
  listeners.forEach((l) => l())
}

/**
 * Someone is signed in: the data shown is theirs. Data with no owner yet (from before accounts, or a fresh start)
 * becomes theirs. Another account's data is set aside on the device (whatever it is — kept or not yet synced —
 * nothing of it is merged into theirs, or lost), and theirs comes back if it was set aside here before; otherwise
 * they start afresh (onboarding). Open drafts were the other person's: they're dropped.
 */
export function setOwner(userId: string) {
  if (owner === userId) return
  if (owner == null) {
    owner = userId
    persist()
    return listeners.forEach((l) => l())
  }
  try {
    localStorage.setItem(asideKey(owner), serialize())
  } catch {
    /* storage full or blocked: the other account's data stays in KEY until it's written over */
  }
  const back = parse(read(asideKey(userId)))
  try {
    localStorage.removeItem(asideKey(userId))
  } catch {
    /* nothing to tidy */
  }
  saved = back.data
  stamps = back.stamps
  sync = back.sync
  owner = userId
  drafts = []
  settleKept()
  persist()
  recompute()
  listeners.forEach((l) => l())
}

/** whose data this is (null: nobody's yet) */
export const getOwner = () => owner
export const useOwner = () => useSyncExternalStore(subscribe, getOwner)

/* ---------------------------------------------------------------- what sync sees (sync/engine.ts) */

/** told whenever something is kept (not a draft's change, until it's committed) */
const keptListeners = new Set<() => void>()
/** what's kept, its stamps and where sync is: what sync works from. `draftsOpen`: a drawer holds a draft */
export const kept = () => ({ saved, stamps, sync, owner, draftsOpen: drafts.length > 0 })
export function onKept(l: () => void) {
  keptListeners.add(l)
  return () => keptListeners.delete(l)
}
/**
 * Signed out with everything on the server (sync/run.ts `beforeSignOut`): the phone's copy goes — it comes back
 * down when they sign in again. What's set aside for other accounts stays.
 */
export function forgetOwner() {
  saved = initial
  stamps = {}
  sync = noSync()
  owner = null
  drafts = []
  syncListeners.forEach((l) => l())
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* (nothing to remove) */
  }
  recompute()
  listeners.forEach((l) => l())
}

/**
 * The dates of the workouts (when each finished), in order: the phone's logs, and the year's from the server
 * (sync/engine.ts `days`) — the heatmap's and the streak's.
 */
export function workoutDates(sessions: SessionLog[], days: number[] | undefined) {
  const here = sessions.map((w) => w.t)
  // (the server's dates include the phone's own logs: those count once — each log always counts)
  const seen = new Set(here)
  return [...here, ...(days ?? []).filter((t) => !seen.has(t))].sort((a, b) => a - b)
}
export function useWorkoutDays(): number[] {
  const sessions = useStore((s) => s.sessions)
  const days = useSyncMeta((m) => m.days)
  return useMemo(() => workoutDates(sessions, days), [sessions, days])
}
/** how many workouts there have been in all: the server's count, and the phone's not on it yet (all of them, without sync) */
export function useWorkoutTotal(): number {
  const sessions = useStore((s) => s.sessions)
  const total = useSyncMeta((m) => m.total)
  const base = useSyncMeta((m) => m.base)
  return useMemo(() => (total ?? 0) + sessions.filter((w) => base[`workout:${w.t}`] === undefined).length, [sessions, total, base])
}

/** A record the phone no longer holds (a lift older than its window) is deleted: the deletion is stamped, to go up
 *  like any change (sync/run.ts `forgetOlderLift`). */
export function markGone(key: string) {
  stamps = { ...stamps, [key]: { at: Date.now(), gone: true } }
  sync = { ...sync, base: { ...sync.base, [key]: sync.base[key] ?? 0 } }
  persist()
  keptListeners.forEach((l) => l())
}

/** lifts that have aged out of the phone's window leave it (sync/engine.ts `trim`): the new history, and the stamps
 *  and sync's place without them — one write */
export function applyTrim(patch: Partial<State>, nextStamps: Stamps, next: SyncMeta) {
  saved = { ...saved, ...patch }
  stamps = nextStamps
  sync = next
  persist()
  recompute()
  listeners.forEach((l) => l())
}

/** where sync is with the server, kept with the data */
export function setSync(next: SyncMeta) {
  sync = next
  persist()
}
/**
 * Changes from the server: their records, written as they are, each with the stamp it had there (so they're not
 * new changes to send back), and where sync now is — one write. Only while no draft is open (sync waits for it).
 */
export function applyFromServer(patch: Partial<State>, stamped: Stamps, next: SyncMeta) {
  if (hasValues(patch)) saved = { ...saved, ...patch }
  stamps = { ...stamps, ...stamped }
  sync = next
  persist()
  if (!hasValues(patch)) return
  // (a swap pinned in a workout you built, by a device that still pins them: it becomes the exercise here too)
  if (patch.pins) settleKept()
  recompute()
  listeners.forEach((l) => l())
}

// e2e (the dev server only): the state as the screen shows it, drafts included — localStorage has only what's kept
if (import.meta.env.DEV && typeof window !== 'undefined') {
  const w = window as unknown as { __ironhanna?: Record<string, unknown> }
  w.__ironhanna = { ...w.__ironhanna, state: () => state }
}

/** the slices of the state a draft can hold */
export type DraftKey = 'weights' | 'routines' | 'pins' | 'tweaks' | 'custom' | 'session' | 'sessions' | 'history' | 'completed'
export interface Draft {
  /** keep what the draft holds (into the draft under it, if any, or the saved state) */
  commit(): void
  /** throw it away */
  discard(): void
}

/**
 * Start a draft of these slices: until it's committed or discarded, writes to them go into the draft — everyone
 * sees them, nothing keeps them. (Starting one changes nothing on screen, so it's safe anywhere outside a render.)
 * Ending a draft twice does nothing.
 */
export function beginDraft(keys: readonly DraftKey[]): Draft {
  const layer: DraftLayer = { keys: new Set(keys), values: {} }
  drafts.push(layer)
  const end = (keep: boolean) => {
    const at = drafts.indexOf(layer)
    if (at < 0) return
    drafts = drafts.filter((d) => d !== layer)
    if (!hasValues(layer.values)) return
    if (keep) route(layer.values, at)
    recompute()
    listeners.forEach((l) => l())
  }
  return { commit: () => end(true), discard: () => end(false) }
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Subscribe to a slice of state. Snapshots are cached per (state, selector) so selectors may return fresh objects. */
export function useStore<T>(selector: (s: State) => T): T {
  const cache = useRef<{ s: State; sel: (s: State) => T; v: T } | null>(null)
  const get = () => {
    const c = cache.current
    if (c && c.s === state && c.sel === selector) return c.v
    const v = selector(state)
    // keep the previous value if it is shallow-equal, to avoid needless re-renders
    const next = c && shallowEqual(c.v, v) ? c.v : v
    cache.current = { s: state, sel: selector, v: next }
    return next
  }
  return useSyncExternalStore(subscribe, get)
}

function shallowEqual(a: unknown, b: unknown) {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => Object.is(x, b[i]))
  return false
}

/** the routine you're running (chosen in onboarding, switchable in Settings) */
export const lastProgram = (s: State): ProgramId | null => s.program

/** a path's own workouts a week */
export function pathDays(program: ProgramId) {
  return PROGRAMS[program].weeks[0].length
}
/** the weekly goal onboarding suggests: the path's days, or three a week with no path */
export const suggestedGoal = (program: ProgramId | null) => (program ? pathDays(program) : 3)
/** workouts a calendar week that light the streak: your goal (never set: what onboarding would suggest) */
export const weeklyGoal = (s: Pick<State, 'weeklyGoal' | 'program'>) => s.weeklyGoal ?? suggestedGoal(s.program)
/** the goal's range: from one a week to every day */
export const GOAL_MIN = 1
export const GOAL_MAX = 7

/** pinned swaps are per workout (routine + day), and follow the planned exercise across weeks */
export const pinKey = (program: RoutineId, day: number, planned: string) => `${program}|${day}|${planned}`

/** the exercise name actually performed at index i of the current session (after swaps) */
export const doneAs = (ses: Session, original: string, i: number) => ses.swaps?.[i] ?? original

/** every workout starts with a warm-up of this many seconds (skip it, or add a minute) */
const WARMUP_SEC = 5 * 60

/** routine edits are per workout (routine + day), like pins, and apply to every week */
export const routineKey = (program: RoutineId, day: number) => `${program}|${day}`

/** put the exercises `order` names into that order, in the slots they occupy; the rest keep their place */
function applyOrder<T extends { name: string }>(list: T[], order?: string[]): T[] {
  if (!order?.length) return list
  const rank = new Map(order.map((n, i) => [n, i]))
  const known = list.filter((e) => rank.has(e.name)).sort((a, b) => rank.get(a.name)! - rank.get(b.name)!)
  let k = 0
  return list.map((e) => (rank.has(e.name) ? known[k++] : e))
}

/** a workout you built, by id */
export const customWorkout = (id: number, s: Pick<State, 'custom'> = state) => s.custom?.find((c) => c.id === id)

/** the program's own workout (without your edits) for a day of a week — a session's, a log's, or any. One you
 *  built is its own program: its exercises as you saved them (a deleted one keeps a name for its logs) */
export const programWorkout = (x: { program: RoutineId; week: number; day: number }, s: Pick<State, 'custom'> = state): Workout => {
  if (x.program !== 'custom') return PROGRAMS[x.program].weeks[x.week - 1][x.day]
  const c = customWorkout(x.day, s)
  return { title: c?.title ?? 'Your workout', exercises: (c?.exercises ?? []).map((n) => prescriptionFor(n, 'custom', x.week)) }
}

/** `a` with the item at `from` moved to `to` */
export const moveItem = <T,>(a: T[], from: number, to: number) => {
  const out = a.slice()
  const [x] = out.splice(from, 1)
  out.splice(to, 0, x)
  return out
}

/** is this the natural order — the program's exercises in their order, then the additions? (Anything else is
 *  "your order".) */
export function isNaturalOrder(names: string[], programNames: string[]) {
  const natural = [...programNames.filter((n) => names.includes(n)), ...names.filter((n) => !programNames.includes(n))]
  return names.join('|') === natural.join('|')
}

/** the program's own exercises of a workout, by name: each list its weeks have (a routine's two halves list
 *  different ones) */
function programLists(program: RoutineId, day: number, s: Pick<State, 'custom'>) {
  const lists = new Map<string, string[]>()
  for (let week = 1; week <= TOTAL_WEEKS; week++) {
    const names = programWorkout({ program, week, day }, s).exercises.map((e) => e.name)
    lists.set(names.join('|'), names)
  }
  return [...lists.values()]
}

/**
 * A workout's edit as it's kept: an order only when it isn't the natural one (the program's exercises in their
 * order, then your additions) — and nothing at all (undefined) once nothing is left: what changes nothing isn't
 * kept, or synced.
 * An order is made on one week's list and names all of it: that's the list it's natural for, or not. (One that
 * names all of both halves' lists could be either's: it's kept.) Without the order, the additions come in their
 * own sequence, so they take the one it gave them.
 */
function keptEdit(program: RoutineId, day: number, edit: RoutineEdit, s: Pick<State, 'custom'>): RoutineEdit | undefined {
  let added = edit.added ?? []
  let order = edit.order?.length ? edit.order : undefined
  if (order) {
    const named = new Set(order)
    const madeOn = programLists(program, day, s).filter((names) => names.every((n) => named.has(n)))
    if (madeOn.length === 1 && isNaturalOrder(order, madeOn[0])) {
      const after = order.filter((n) => !madeOn[0].includes(n))
      added = applyOrder(added.map((name) => ({ name })), after).map((e) => e.name)
      order = undefined
    }
  }
  const kept: RoutineEdit = { ...edit, added, order }
  if (!added.length) delete kept.added
  if (!order) delete kept.order
  return Object.keys(kept).length ? kept : undefined
}

/** the pinned swaps of one workout — or, with `mine = false`, those of every other workout */
export const workoutPins = (pins: Record<string, string> | undefined, program: RoutineId, day: number, mine = true) => ofWorkout(pins, program, day, mine)

/**
 * A workout as you'll do it: the program's exercises for that week plus your additions, in your order.
 * `added` marks the exercises that aren't the program's. (Swaps are applied on top, when the workout starts.)
 */
export function plannedWorkout(program: RoutineId, week: number, day: number, s: State = state): Workout & { added: boolean[] } {
  const base = programWorkout({ program, week, day }, s)
  const edit = s.routines?.[routineKey(program, day)]
  const names = new Set(base.exercises.map((e) => e.name))
  const extra = (edit?.added ?? []).filter((n) => !names.has(n)).map((n) => ({ ...prescriptionFor(n, program, week), _added: true }))
  const list = applyOrder<Exercise & { _added?: boolean }>([...base.exercises, ...extra], edit?.order)
  return { title: base.title, exercises: list.map(({ _added, ...e }) => e), added: list.map((e) => !!e._added) }
}

/** one exercise of a workout as you'll do it */
export interface ExerciseAsDone {
  /** the planned exercise, with the sets, reps and rest you've set for it in this workout (name = the planned name) */
  ex: Exercise
  /** the program's prescription for it (what a change to sets, reps or rest is measured against) */
  plan: Exercise
  /** the name it's done by — the alternative when it's swapped */
  name: string
  /** not the program's: one you added */
  added: boolean
  swapped: boolean
}

/** a workout as you'll do it: its exercises, and roughly how many minutes they take */
export type WorkoutAsDone = { title: string; exercises: ExerciseAsDone[]; minutes: number }

/**
 * A workout as you'll do it, numbers included: plannedWorkout's exercises, each under the name it's done by (its
 * pinned swap, when it has one) and with the sets, reps and rest you've set for it in this workout — kept under
 * the name it's done by, so a swap has its own. `minutes` is the estimate for exactly these.
 * The one place that works this out: a workout's row (Home, All workouts) and its drawer both show what this
 * returns, so they can't disagree. (With the state everyone reads, a drawer's draft is in it.)
 */
export function workoutAsDone(program: RoutineId, week: number, day: number, s: State = state): WorkoutAsDone {
  const w = plannedWorkout(program, week, day, s)
  const exercises = w.exercises.map((plan, i) => {
    const name = s.pins?.[pinKey(program, day, plan.name)] ?? plan.name
    return { ex: tweaked(s, plan, pinKey(program, day, name)), plan, name, added: w.added[i], swapped: name !== plan.name }
  })
  return { title: w.title, exercises, minutes: estimateMinutes(exercises.map((e) => e.ex)) }
}

/** is it done with other sets, reps or rest than the program's? (What its row marks, and what "1 adjusted" counts.) */
export const isAdjusted = ({ ex, plan }: Pick<ExerciseAsDone, 'ex' | 'plan'>) => ex.sets !== plan.sets || ex.reps !== plan.reps || ex.rest[0] !== plan.rest[0]

/**
 * How many workouts you've done in a program week (this lap of the routine): every one counts, doing the same
 * workout twice included — the week ring and "Week N complete" go by this. Never less than the distinct
 * workouts ticked off (older data may have those without a log).
 */
/**
 * How many of a program week's workouts are done: each one once (doing one twice moves the program no further,
 * though it still counts toward the calendar-week streak).
 */
export function weekDoneCount(s: Pick<State, 'completed' | 'sessions' | 'cycleStart'>, program: ProgramId, week: number) {
  const since = s.cycleStart?.[program] ?? 0
  const days = new Set(s.completed[program]?.[week] ?? [])
  for (const x of s.sessions) if (x.program === program && x.week === week && x.t >= since) days.add(x.day)
  return days.size
}

/** has this program week had as many workouts as it has days? ("Week N complete") */
export function weekComplete(s: Pick<State, 'completed' | 'sessions' | 'cycleStart'>, program: RoutineId, week: number) {
  // (a workout you built isn't part of a program week)
  if (program === 'custom') return false
  return weekDoneCount(s, program, week) >= PROGRAMS[program].weeks[week - 1].length
}

/** the planned exercises of a running session (its own list, or the program's for older sessions) */
export function sessionExercises(ses: Session): Exercise[] {
  return ses.exercises ?? programWorkout(ses).exercises
}

/** one array operation (a move, a removal) applied to everything a session keeps per exercise, so they stay in step */
function eachList(ses: Session, op: <T>(a: T[]) => T[]) {
  const list = sessionExercises(ses)
  return {
    exercises: op(list),
    added: op(ses.added ?? list.map(() => false)),
    status: op(ses.status),
    setsDone: op(ses.setsDone),
    swaps: op(ses.swaps ?? list.map(() => null)),
  }
}

/** a copy of `rec` with `key` set to `value` — or removed, without one */
function putKey<T>(rec: Record<string, T> | undefined, key: string, value?: T) {
  const next = { ...(rec ?? {}) }
  if (value !== undefined) next[key] = value
  else delete next[key]
  return next
}

/** the exercise with the sets and reps you've changed for it in this workout (`key`: its pinKey, as done) */
export function tweaked<E extends Exercise>(s: Pick<State, 'tweaks'>, ex: E, key: string): E {
  const t = s.tweaks?.[key]
  if (!t) return ex
  const pick = (k: TweakField, plan: number) => (t[k] && t[k]!.plan === plan ? t[k]!.value : plan)
  const rest = pick('rest', ex.rest[0])
  return { ...ex, sets: pick('sets', ex.sets), reps: pick('reps', ex.reps), rest: [rest, rest + ex.rest[1] - ex.rest[0]] }
}

/** a workout's entries in a record keyed by pinKey (its pinned swaps, its tweaks) — or, with `mine` false, the others */
export function ofWorkout<T>(rec: Record<string, T> | undefined, program: RoutineId, day: number, mine = true): Record<string, T> {
  const prefix = pinKey(program, day, '')
  return Object.fromEntries(Object.entries(rec ?? {}).filter(([k]) => k.startsWith(prefix) === mine))
}

/** "2 added · 1 swapped · your order" — what's been changed, for the line under a workout's title */
export function changeSummary(c: { added: number; swapped: number; reordered: boolean; adjusted?: number }, orderLabel = 'your order') {
  return [c.added ? `${c.added} added` : '', c.swapped ? `${c.swapped} swapped` : '', c.adjusted ? `${c.adjusted} adjusted` : '', c.reordered ? orderLabel : '']
    .filter(Boolean)
    .join(' · ')
}

/**
 * How a workout differs from the program's in a week: counted off the workout as you'll do it (`workoutAsDone`), so
 * the line under its title and "edited" on its row say what its rows show — exercises you added, swaps, sets, reps
 * or rest that aren't the program's, and an order that isn't the natural one. What's kept but changes nothing in
 * that week's list doesn't count (it's for an exercise of the routine's other weeks, an addition taken out, the
 * alternative of a swap put back): it stays kept, and counts again once that exercise is back.
 */
export function routineChanges(program: RoutineId, week: number, day: number, s: State = state) {
  const { exercises } = workoutAsDone(program, week, day, s)
  const names = exercises.map((e) => e.plan.name)
  const c = {
    added: exercises.filter((e) => e.added).length,
    reordered: !isNaturalOrder(names, programWorkout({ program, week, day }, s).exercises.map((e) => e.name)),
    swapped: exercises.filter((e) => e.swapped).length,
    adjusted: exercises.filter(isAdjusted).length,
  }
  return { ...c, summary: changeSummary(c) }
}

/* ---------------------------------------------------------------- a workout you built: swaps, and what's kept */

/*
 * A workout you built has no program behind it: what's kept is the workout, and nothing in it is a "change".
 * So a swap there isn't pinned over a planned exercise (as in a routine's workout): the exercise you swap to takes
 * the other's place, with its sets, reps and rest — in the drawer, and when a swap made during a workout is kept
 * ("Always", "Every Time"). Only what isn't kept yet can be reset: an edit still in its draft, today's changes.
 */

/** the tweak that makes `plan` read as `numbers` (sets, reps, rest) — none where they're the same */
function tweakFor(plan: Exercise, numbers: Pick<Exercise, 'sets' | 'reps' | 'rest'>): Tweaks | undefined {
  const t: Tweaks = {}
  if (numbers.sets !== plan.sets) t.sets = { plan: plan.sets, value: numbers.sets }
  if (numbers.reps !== plan.reps) t.reps = { plan: plan.reps, value: numbers.reps }
  if (numbers.rest[0] !== plan.rest[0]) t.rest = { plan: plan.rest[0], value: numbers.rest[0] }
  return hasValues(t) ? t : undefined
}

/**
 * In the workout you built, `to` in `from`'s place, with `numbers` (the sets, reps and rest `from` was done with)
 * as its own; `from`'s leave with it. (`from` not in the workout — an exercise only in today's: just the numbers.
 * `to` already in it: nothing — there's no place to take, and it keeps its own numbers.)
 */
function ownSwapped(s: Pick<State, 'custom' | 'tweaks'>, id: number, from: string, to: string, numbers: Exercise, week: number): Pick<State, 'custom' | 'tweaks'> {
  const w = customWorkout(id, s)
  if (!w || w.exercises.includes(to)) return { custom: s.custom, tweaks: s.tweaks }
  const tweaks = putKey(putKey(s.tweaks, pinKey('custom', id, from)), pinKey('custom', id, to), tweakFor(prescriptionFor(to, 'custom', week), numbers))
  return { custom: s.custom!.map((c) => (c.id === id ? { ...c, exercises: c.exercises.map((n) => (n === from ? to : n)) } : c)), tweaks }
}

/**
 * During a workout you built: today's swaps become its exercises — all of them, or just the one at `only` — in
 * the workout and in today's list alike (the slot is that exercise now, no longer a swap of another). (A swap for
 * an exercise that's in today's workout a second time stays today's: the workout has each exercise once.)
 */
function ownSwapsKept(s: State, only?: number): Partial<State> {
  const ses = s.session
  if (!ses || ses.program !== 'custom') return {}
  const exercises = sessionExercises(ses).slice()
  const swaps = (ses.swaps ?? exercises.map(() => null)).slice()
  let next: Pick<State, 'custom' | 'tweaks'> = { custom: s.custom, tweaks: s.tweaks }
  exercises.forEach((planned, i) => {
    const alt = swaps[i]
    if (!alt || (only != null && i !== only) || exercises.some((e, j) => j !== i && e.name === alt)) return
    // as it's done today: the planned exercise's numbers, with the changes made to the swap
    const numbers = tweaked(next, { ...planned, name: alt }, pinKey('custom', ses.day, alt))
    next = ownSwapped(next, ses.day, planned.name, alt, numbers, ses.week)
    exercises[i] = prescriptionFor(alt, 'custom', ses.week)
    swaps[i] = null
  })
  return { ...next, session: { ...ses, exercises, swaps } }
}

/**
 * A workout you built keeps no pinned swaps. Ones from before that (saved here, or made by a device that still
 * pins them) are settled: the substitute takes the planned exercise's place in the workout, with the numbers it
 * was done with, and the pin goes. Null: none to settle.
 */
function settleOwnPins(s: State): Partial<State> | null {
  const own = Object.entries(s.pins ?? {}).filter(([k]) => k.startsWith('custom|'))
  if (!own.length) return null
  const week = s.week ?? 1
  const pins = { ...s.pins }
  let next: Pick<State, 'custom' | 'tweaks'> = { custom: s.custom, tweaks: s.tweaks }
  let session = s.session
  for (const [key, alt] of own) {
    delete pins[key]
    const [, day, planned] = key.split('|')
    const id = Number(day)
    if (!customWorkout(id, next)?.exercises.includes(planned)) continue
    const numbers = tweaked(next, { ...prescriptionFor(planned, 'custom', week), name: alt }, pinKey('custom', id, alt))
    next = ownSwapped(next, id, planned, alt, numbers, week)
    // (a workout of it that's running: the slot it was swapped in is that exercise now)
    if (session?.program === 'custom' && session.day === id) {
      const list = sessionExercises(session)
      const i = list.findIndex((e, j) => e.name === planned && session!.swaps?.[j] === alt)
      if (i >= 0) session = { ...session, exercises: list.map((e, j) => (j === i ? prescriptionFor(alt, 'custom', session!.week) : e)), swaps: session.swaps!.map((x, j) => (j === i ? null : x)) }
    }
  }
  return { pins, ...next, ...(session !== s.session && { session }) }
}

/** what's kept is settled (see settleOwnPins): a kept change like any other, so it's stamped and reaches the other devices */
function settleKept() {
  const fix = settleOwnPins(saved)
  if (fix) route(fix, 0)
}

/** the same plain data, whatever order its keys were set in */
function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  const keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && sameData(x[k], y[k]))
}

/**
 * Has an edit changed the workout you built since it was last kept — its name, its exercises or their order,
 * their sets, reps or rest? (What a drawer's Reset All Changes would put back.) A new one that isn't kept yet has
 * nothing to go back to: false.
 */
export function customEdited(id: number): boolean {
  const was = customWorkout(id, saved)
  const now = customWorkout(id, state)
  if (!was || !now) return false
  return !sameData(was, now) || !sameData(ofWorkout(saved.tweaks, 'custom', id), ofWorkout(state.tweaks, 'custom', id))
}
/** `customEdited`, as it changes: with every edit, and when one is kept (`id` null: not a workout you built) */
export function useCustomEdited(id: number | null): boolean {
  return useSyncExternalStore(
    (l) => {
      const off = [subscribe(l), onKept(l)]
      return () => off.forEach((f) => f())
    },
    () => id != null && customEdited(id),
  )
}

/* ---------------------------------------------------------------- actions */

export const actions = {
  /** onboarding's last step: your path (or none), its week, and your weekly goal */
  onboard(program: ProgramId | null, week: number, goal: number) {
    if (program) actions.startProgram(program, week)
    else setState({ program: null, week: 1 })
    actions.setWeeklyGoal(goal)
    setState({ onboarded: true })
  },
  /** switch to another path, keeping your week (past workouts stay in Progress under their routine) */
  setProgram(program: ProgramId) {
    setState({ program })
  },
  /**
   * Follow a path again, from the week you pick (having had none): a new run of it — earlier runs' checkmarks
   * don't count (history and graphs keep them).
   */
  startProgram(program: ProgramId, week: number) {
    setState((s) => ({
      program,
      week: Math.min(TOTAL_WEEKS, Math.max(1, week)),
      completed: { ...s.completed, [program]: {} },
      cycleStart: { ...s.cycleStart, [program]: Date.now() },
    }))
  },
  /** stop following a path: Home shows your own workouts (your week, goal, streak and history stay) */
  endProgram() {
    setState({ program: null })
  },
  setWeek(week: number) {
    setState({ week: Math.min(TOTAL_WEEKS, Math.max(1, week)) })
  },
  setWeeklyGoal(goal: number) {
    setState({ weeklyGoal: Math.min(GOAL_MAX, Math.max(GOAL_MIN, Math.round(goal))) })
  },
  setSound(sound: boolean) {
    setState({ sound })
  },
  setKeepAwake(keepAwake: boolean) {
    setState({ keepAwake })
  },
  learnSwipe() {
    if (!getState().swipeLearned) setState({ swipeLearned: true })
  },
  learnWheel() {
    if (!getState().wheelLearned) setState({ wheelLearned: true })
  },
  learnDrawerSwipe() {
    if (!getState().drawerSwipeLearned) setState({ drawerSwipeLearned: true })
  },
  /** change an exercise's sets or reps in a workout from the program's `plan` (back to `plan` drops the change) */
  tweak(program: RoutineId, day: number, name: string, field: TweakField, plan: number, value: number) {
    setState((s) => {
      const key = pinKey(program, day, name)
      const t: Tweaks = { ...s.tweaks?.[key], [field]: value === plan ? undefined : { plan, value } }
      for (const k of Object.keys(t) as TweakField[]) if (!t[k]) delete t[k]
      return { tweaks: putKey(s.tweaks, key, Object.keys(t).length ? t : undefined) }
    })
  },
  /** an exercise's working weight, as set on screen (in your unit): kept in kg, unrounded */
  setWeight(name: string, w: number) {
    setState((s) => ({ weights: { ...s.weights, [name]: toKg(Math.max(0, w), s.unit) } }))
  },
  /**
   * Working weights read from a file (Settings → Import weights), in kg. Every exercise named gets its weight,
   * the rest stay as they are. Weights are one per exercise, not per program, so this reaches every program and
   * every week at once. One write, so each weight that changed is stamped for sync just as a single one is
   * (sync/records.ts), and the whole import is one undo-sized change rather than dozens.
   */
  importWeights(entries: { ex: string; kg: number }[]) {
    if (!entries.length) return
    setState((s) => {
      const weights = { ...s.weights }
      for (const { ex, kg } of entries) weights[ex] = Math.max(0, kg)
      return { weights }
    })
  },
  /** how weights are shown: nothing kept changes (they're in kg) */
  setUnit(unit: Unit) {
    setState({ unit })
  },

  /** starts a workout from any routine (your path stays as chosen) */
  startSession(program: RoutineId, day: number) {
    const s = getState()
    if (!s.week) return
    // the workout with your edits (additions, order); pinned swaps kick in automatically
    const w = plannedWorkout(program, s.week, day, s)
    setState({
      session: {
        program,
        week: s.week,
        day,
        startedAt: Date.now(),
        current: 0,
        exercises: w.exercises,
        added: w.added,
        status: w.exercises.map(() => 'pending'),
        warmupEndsAt: Date.now() + WARMUP_SEC * 1000,
        warmupTotal: WARMUP_SEC,
        swaps: w.exercises.map((e) => s.pins?.[pinKey(program, day, e.name)] ?? null),
        setsDone: w.exercises.map(() => 0),
        restEndsAt: null,
        restTotal: 0,
      },
    })
  },
  discardSession() {
    setState({ session: null })
  },
  patchSession(patch: Partial<Session>) {
    setState((s) => (s.session ? { session: { ...s.session, ...patch } } : {}))
  },

  /** marks an exercise done and logs it for the progress graphs */
  completeExercise(idx: number) {
    setState((s) => {
      const ses = s.session
      if (!ses) return {}
      const planned = sessionExercises(ses)[idx]
      // log under the exercise actually performed (a swap keeps sets/reps/rest), with your sets and reps
      const name = doneAs(ses, planned.name, idx)
      const ex = tweaked(s, { ...planned, name }, pinKey(ses.program, ses.day, name))
      const status = ses.status.slice()
      const wasDone = status[idx] === 'done'
      status[idx] = 'done'
      const setsDone = ses.setsDone.slice()
      if (setsDone[idx] === 0) setsDone[idx] = ex.sets
      const entry: LogEntry = {
        t: Date.now(),
        sid: ses.startedAt,
        program: ses.program,
        week: ses.week,
        day: ses.day,
        ex: ex.name,
        // 0 means "not set" — don't log a 0 kg lift
        weight: s.weights[ex.name] || null,
        sets: setsDone[idx],
        reps: ex.reps,
        unit: ex.unit,
      }
      // replace an entry already logged for this exercise in this session
      const history = wasDone
        ? s.history.filter((h) => !(h.t >= ses.startedAt && h.ex === ex.name && h.day === ses.day))
        : s.history
      return { session: { ...ses, status, setsDone }, history: [...history, entry] }
    })
  },

  finishSession(): SessionLog | null {
    const s = getState()
    const ses = s.session
    if (!ses) return null
    const logged = s.history.filter((h) => h.t >= ses.startedAt && h.program === ses.program && h.day === ses.day)
    const before = s.history.filter((h) => h.t < ses.startedAt)
    const prs: PR[] = []
    for (const h of logged) {
      if (h.weight == null || metaFor(h.ex).weightLabel !== undefined) continue // skip bodyweight / assisted
      // (lifts older than the phone keeps count through their best: sync/engine.ts `trim`)
      const older = sync.bests?.[h.ex]
      const prev = [...before.filter((b) => b.ex === h.ex && b.weight != null).map((b) => b.weight as number), ...(older != null ? [older] : [])]
      if (prev.length && h.weight > Math.max(...prev)) prs.push({ ex: h.ex, weight: h.weight, prev: Math.max(...prev) })
    }
    const log: SessionLog = {
      startedAt: ses.startedAt,
      prs,
      t: Date.now(),
      program: ses.program,
      week: ses.week,
      day: ses.day,
      done: ses.status.filter((x) => x === 'done').length,
      skipped: ses.status.filter((x) => x !== 'done').length,
      sets: logged.reduce((a, h) => a + h.sets, 0),
      volume: Math.round(logged.reduce((a, h) => a + (h.unit === 'reps' && h.weight ? h.weight * h.reps * h.sets : 0), 0)),
      durationSec: Math.round((Date.now() - ses.startedAt) / 1000),
      exercises: sessionExercises(ses).map((e, i) => ({
        ex: e.name,
        done: ses.status[i] === 'done',
        ...(ses.swaps?.[i] && { as: ses.swaps[i]! }),
        ...(ses.added?.[i] && { added: true }),
        sets: ses.setsDone[i] ?? 0,
      })),
    }
    // a workout you built is logged (history, streak) but isn't ticked off in a program week
    if (ses.program === 'custom') {
      setState({ session: null, sessions: [...s.sessions, log] })
      return log
    }
    const prog = s.completed[ses.program] ?? {}
    const days = new Set(prog[ses.week] ?? [])
    days.add(ses.day)
    setState({
      session: null,
      sessions: [...s.sessions, log],
      completed: { ...s.completed, [ses.program]: { ...prog, [ses.week]: [...days].sort() } },
    })
    return log
  },

  /** keep the streak alive through the calendar week starting at `weekStart` */
  freezeWeek(weekStart: number) {
    setState((s) => ({ freezes: [...new Set([...(s.freezes ?? []), weekStart])] }))
  },

  /** always do `alt` instead of `planned` in this workout (null = stop) */
  setPin(program: RoutineId, day: number, planned: string, alt: string | null) {
    setState((s) => ({ pins: putKey(s.pins, pinKey(program, day, planned), alt ?? undefined) }))
  },

  /**
   * Program finished, keep going: stay on the last week and do its workouts again, lap after lap, with fresh
   * checkmarks for that week (history, graphs and the earlier weeks' checkmarks are kept).
   */
  keepTraining(program: ProgramId) {
    setState((s) => ({
      program,
      week: TOTAL_WEEKS,
      completed: { ...s.completed, [program]: { ...(s.completed[program] ?? {}), [TOTAL_WEEKS]: [] } },
      cycleStart: { ...s.cycleStart, [program]: Date.now() },
    }))
  },

  /** add an exercise to the end of the running workout (this session only — see setRoutineAdded) */
  addToSession(name: string) {
    setState((s) => {
      const ses = s.session
      if (!ses) return {}
      const list = sessionExercises(ses)
      if (list.some((e) => e.name === name)) return {}
      const n = list.length
      return {
        session: {
          ...ses,
          exercises: [...list, prescriptionFor(name, ses.program, ses.week)],
          added: [...(ses.added ?? list.map(() => false)), true],
          status: [...ses.status, 'pending'],
          setsDone: [...ses.setsDone, 0],
          swaps: [...(ses.swaps ?? Array(n).fill(null)), null],
        },
      }
    })
  },

  /** move the running workout's exercise at `from` to `to`; everything about it (status, sets, swap) moves too */
  reorderSession(from: number, to: number) {
    setState((s) => {
      const ses = s.session
      if (!ses || from === to) return {}
      const order = moveItem(sessionExercises(ses).map((_, i) => i), from, to)
      return {
        session: {
          ...ses,
          ...eachList(ses, (a) => moveItem(a, from, to)),
          // the exercise you're on stays the one you're on
          current: order.indexOf(ses.current),
        },
      }
    })
  },

  /** take an added exercise out of the running workout (one you haven't done yet) */
  removeFromSession(idx: number) {
    setState((s) => {
      const ses = s.session
      if (!ses || ses.status[idx] === 'done') return {}
      const list = sessionExercises(ses)
      const current = idx < ses.current ? ses.current - 1 : Math.min(ses.current, list.length - 2)
      return {
        session: {
          ...ses,
          ...eachList(ses, (a) => a.filter((_, i) => i !== idx)),
          current: Math.max(0, current),
        },
      }
    })
  },

  /**
   * Today's workout back to the program: its own exercises in its order, no swaps (done ones included), no additions
   * and the program's sets, reps and rest (for this workout) — except additions you've already done, which stay
   * (at the end). Done exercises stay done, and progress on each exercise moves with it; the history keeps what
   * you actually did. (The routine isn't touched; Done then asks whether this is for every workout or just today's.)
   * A workout you built goes back to itself as it's kept: its sets, reps and rest are its own, not changes to
   * undo — only those this edit hasn't kept yet go.
   */
  resetSession() {
    setState((s) => {
      const ses = s.session
      if (!ses) return {}
      const list = sessionExercises(ses)
      const at = new Map(list.map((e, i) => [e.name, i]))
      const base = programWorkout(ses).exercises
      const keep = [...base.map((e) => ({ e, added: false, i: at.get(e.name) })), ...list.map((e, i) => ({ e, added: true, i })).filter(({ e, i }) => !base.some((p) => p.name === e.name) && ses.status[i] === 'done')]
      const curName = list[ses.current]?.name
      const current = Math.max(0, keep.findIndex((k) => k.e.name === curName))
      const own = ses.program === 'custom'
      return {
        // the program's sets, reps and rest too (a workout you built: the ones it's kept with)
        tweaks: { ...ofWorkout(s.tweaks, ses.program, ses.day, false), ...(own && ofWorkout(saved.tweaks, ses.program, ses.day)) },
        session: {
          ...ses,
          exercises: keep.map((k) => (k.i != null ? list[k.i] : k.e)),
          added: keep.map((k) => k.added),
          status: keep.map((k) => (k.i != null ? ses.status[k.i] : 'pending')),
          setsDone: keep.map((k) => (k.i != null ? ses.setsDone[k.i] : 0)),
          swaps: keep.map(() => null),
          current,
        },
      }
    })
  },

  /** keep today's workout for good: its additions, order and swaps become this workout's from now on */
  saveSessionToRoutine() {
    setState((s) => {
      const ses = s.session
      if (!ses) return {}
      // a workout you built: today's list is simply its list from now on, a swap being the exercise itself —
      // so nothing in today's is an addition any more either
      if (ses.program === 'custom') {
        const kept = ownSwapsKept(s)
        const names = sessionExercises(kept.session!).map((e) => e.name)
        return {
          ...kept,
          custom: (kept.custom ?? []).map((c) => (c.id === ses.day ? { ...c, exercises: names } : c)),
          session: { ...kept.session!, added: names.map(() => false) },
        }
      }
      const list = sessionExercises(ses)
      const base = programWorkout(ses).exercises.map((e) => e.name)
      const pins = workoutPins(s.pins, ses.program, ses.day, false)
      list.forEach((e, i) => {
        const alt = ses.swaps?.[i]
        if (alt) pins[pinKey(ses.program, ses.day, e.name)] = alt
      })
      const names = list.map((e) => e.name)
      const added = names.filter((n) => !base.includes(n))
      // an order only when it isn't the natural one (the program's, then the additions), so "your order" means it
      const order = isNaturalOrder(names, base) ? undefined : names
      const routines = putKey(s.routines, routineKey(ses.program, ses.day), added.length || order ? { added, order } : undefined)
      return { routines, pins }
    })
  },

  /**
   * Always add `name` to this workout (on) — or stop adding it (off). Taken out, what was kept for it here goes
   * with it: its place in your order, a swap pinned for it, and the sets, reps and rest set for it (as itself and
   * as its swap), so nothing of it is left to count as a change.
   */
  setRoutineAdded(program: RoutineId, day: number, name: string, on: boolean) {
    setState((s) => {
      const k = routineKey(program, day)
      const edit = s.routines?.[k] ?? {}
      const added = (edit.added ?? []).filter((n) => n !== name)
      if (on) added.push(name)
      const order = on ? edit.order : edit.order?.filter((n) => n !== name)
      const routines = putKey(s.routines, k, keptEdit(program, day, { ...edit, added, order }, s))
      if (on) return { routines }
      const pin = pinKey(program, day, name)
      const alt = s.pins?.[pin]
      const pins = alt ? putKey(s.pins, pin) : s.pins
      // (numbers an exercise still in the workout is done with are that one's too: they stay)
      const left = plannedWorkout(program, s.week ?? 1, day, { ...s, routines }).exercises
      const stillDone = new Set(left.map((e) => pins?.[pinKey(program, day, e.name)] ?? e.name))
      let tweaks = s.tweaks
      for (const n of alt ? [name, alt] : [name]) {
        const key = pinKey(program, day, n)
        if (tweaks?.[key] && !stillDone.has(n)) tweaks = putKey(tweaks, key)
      }
      return { routines, ...(pins !== s.pins && { pins }), ...(tweaks !== s.tweaks && { tweaks }) }
    })
  },

  /** this workout's order from now on, by planned exercise name (null = the program's order; the natural one isn't
   *  kept either: see `keptEdit`) */
  setRoutineOrder(program: RoutineId, day: number, order: string[] | null) {
    setState((s) => {
      const k = routineKey(program, day)
      return { routines: putKey(s.routines, k, keptEdit(program, day, { ...s.routines?.[k], order: order ?? undefined }, s)) }
    })
  },

  /** back to the program: no additions, the book's order, no pinned swaps or changed sets/reps/rest in this workout */
  resetRoutine(program: RoutineId, day: number) {
    setState((s) => ({
      routines: putKey(s.routines, routineKey(program, day)),
      pins: workoutPins(s.pins, program, day, false),
      tweaks: ofWorkout(s.tweaks, program, day, false),
    }))
  },

  /**
   * Swap exercise idx for a substitute (null = back to the planned exercise). In a workout you built, the
   * substitute starts with the sets, reps and rest you do the planned one with (they're the workout's, not the
   * program's) — unless it has its own there already.
   */
  swapExercise(idx: number, name: string | null) {
    setState((s) => {
      const ses = s.session
      if (!ses) return {}
      const swaps = ses.swaps?.slice() ?? ses.status.map(() => null)
      swaps[idx] = name
      const patch: Partial<State> = { session: { ...ses, swaps } }
      if (ses.program === 'custom' && name) {
        const mine = s.tweaks?.[pinKey('custom', ses.day, sessionExercises(ses)[idx].name)]
        const its = pinKey('custom', ses.day, name)
        if (mine && !s.tweaks?.[its]) patch.tweaks = { ...s.tweaks, [its]: mine }
      }
      return patch
    })
  },

  /** during a workout you built: the swap at `idx` is the workout's exercise from now on ("Always") */
  keepOwnSwap(idx: number) {
    setState((s) => ownSwapsKept(s, idx))
  },

  /**
   * In a workout you built, do `to` instead of `from` from now on: it takes its place, with its sets, reps and
   * rest (`week`: the program week their prescriptions are read for).
   */
  swapInCustom(id: number, from: string, to: string, week: number) {
    setState((s) => ownSwapped(s, id, from, to, tweaked(s, prescriptionFor(from, 'custom', week), pinKey('custom', id, from)), week))
  },

  /** a workout you built, back as it's kept: what an edit has changed in it since (see `customEdited`) is undone */
  revertCustom(id: number) {
    setState((s) => {
      const was = customWorkout(id, saved)
      if (!was) return {}
      return {
        custom: (s.custom ?? []).map((c) => (c.id === id ? was : c)),
        tweaks: { ...ofWorkout(s.tweaks, 'custom', id, false), ...ofWorkout(saved.tweaks, 'custom', id) },
      }
    })
  },

  /** remove a logged workout, its lifts, and its "done" mark */
  deleteSession(log: SessionLog) {
    const key = `workout:${log.t}`
    const held = getState().sessions.some((x) => x.t === log.t)
    const onServer = !held || sync.base[key] !== undefined
    setState((s) => {
      const start = log.startedAt ?? log.t - log.durationSec * 1000 - 60_000
      const belongs = (h: LogEntry) =>
        h.sid != null && log.startedAt != null ? h.sid === log.startedAt : h.program === log.program && h.day === log.day && h.t >= start && h.t <= log.t
      const sessions = s.sessions.filter((x) => !(x.t === log.t && x.program === log.program && x.day === log.day))
      const stillDone = sessions.some((x) => x.program === log.program && x.week === log.week && x.day === log.day)
      if (log.program === 'custom') return { sessions, history: s.history.filter((h) => !belongs(h)) }
      const prog = { ...(s.completed[log.program] ?? {}) }
      if (!stillDone && prog[log.week]) prog[log.week] = prog[log.week].filter((d) => d !== log.day)
      return { sessions, history: s.history.filter((h) => !belongs(h)), completed: { ...s.completed, [log.program]: prog } }
    })
    // the phone keeps no log of it (an older day's, from the server): its deletion is stamped, to go up
    if (!held) markGone(key)
    // (its date leaves the heatmap, and the total drops, now — not once the server's are asked again)
    if (sync.days?.includes(log.t) || (onServer && sync.total != null))
      setSync({ ...sync, days: (sync.days ?? []).filter((t) => t !== log.t), ...(onServer && sync.total != null && { total: sync.total - 1 }) })
  },

  /** a new workout of your own named `title` (empty, or with `exercises`); returns its id */
  createCustom(title: string, exercises: string[] = []): number {
    const s = getState()
    const id = Math.max(Date.now(), ...(s.custom ?? []).map((c) => c.id + 1))
    setState({ custom: [...(s.custom ?? []), { id, title, exercises }] })
    return id
  },
  /** change a workout you built (its name, its exercises and their order) */
  updateCustom(id: number, patch: Partial<Omit<CustomWorkout, 'id'>>) {
    setState((s) => ({ custom: (s.custom ?? []).map((c) => (c.id === id ? { ...c, ...patch } : c)) }))
  },
  /** delete a workout you built, with its sets, reps and swaps (its logs stay in your history) */
  deleteCustom(id: number) {
    setState((s) => ({
      custom: (s.custom ?? []).filter((c) => c.id !== id),
      tweaks: ofWorkout(s.tweaks, 'custom', id, false),
      pins: workoutPins(s.pins, 'custom', id, false),
    }))
  },

  /** remove a single logged lift */
  deleteEntry(e: LogEntry) {
    setState((s) => ({ history: s.history.filter((h) => !(h.t === e.t && h.ex === e.ex && h.program === e.program)) }))
  },

}

// what was saved before swaps in a workout you built replaced the exercise (once everything above exists)
settleKept()
recompute()
