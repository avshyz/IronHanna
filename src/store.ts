import { useRef, useSyncExternalStore } from 'react'
import { PROGRAMS, TOTAL_WEEKS, metaFor, type ProgramId } from './data'

export type ExStatus = 'pending' | 'done' | 'skipped'
export type Unit = 'kg' | 'lb'

export interface Session {
  program: ProgramId
  week: number
  day: number
  startedAt: number
  current: number
  status: ExStatus[]
  setsDone: number[]
  /** per exercise: the substitute actually being done (book's alternatives), or null */
  swaps?: (string | null)[]
  /** epoch ms when the running rest timer ends */
  restEndsAt: number | null
  restTotal: number
}

/** one completed exercise, used for progress graphs */
export interface LogEntry {
  t: number
  /** startedAt of the session this was logged in */
  sid?: number
  program: ProgramId
  week: number
  day: number
  ex: string
  weight: number | null
  sets: number
  reps: number
  unit: 'reps' | 'sec'
}

export interface SessionLog {
  t: number
  startedAt?: number
  program: ProgramId
  week: number
  day: number
  done: number
  skipped: number
  sets: number
  volume: number
  durationSec: number
  /** new heaviest weights hit this session */
  prs?: PR[]
}

export interface PR {
  ex: string
  weight: number
  prev: number
}

export interface State {
  /** the chosen path (routine) for the 8 weeks */
  program: ProgramId | null
  week: number | null
  unit: Unit
  sound: boolean
  weights: Record<string, number>
  /** completed[program][week] = day indexes */
  completed: Partial<Record<ProgramId, Record<number, number[]>>>
  session: Session | null
  /** "always swap": pinKey(program, day, planned exercise) → substitute, applied when that workout starts */
  pins: Record<string, string>
  /** when you (re)started each routine's 8 weeks — older workouts don't count toward this run's checkmarks */
  cycleStart: Partial<Record<ProgramId, number>>
  history: LogEntry[]
  sessions: SessionLog[]
  /** calendar weeks (Monday 00:00 timestamps) covered by an approved streak freeze */
  freezes: number[]
}

const KEY = 'ironhanna:v1'

const initial: State = {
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
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return initial
    return { ...initial, ...JSON.parse(raw) }
  } catch {
    return initial
  }
}

let state: State = load()
const listeners = new Set<() => void>()

export function getState() {
  return state
}

export function setState(update: Partial<State> | ((s: State) => Partial<State>)) {
  const patch = typeof update === 'function' ? update(state) : update
  state = { ...state, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* storage full or blocked — keep in memory */
  }
  listeners.forEach((l) => l())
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

/** pinned swaps are per workout (routine + day), and follow the planned exercise across weeks */
export const pinKey = (program: ProgramId, day: number, planned: string) => `${program}|${day}|${planned}`

/** the exercise name actually performed at index i of the current session (after swaps) */
export const doneAs = (ses: Session, original: string, i: number) => ses.swaps?.[i] ?? original

/* ---------------------------------------------------------------- actions */

export const actions = {
  setProgram(program: ProgramId) {
    setState({ program })
  },
  setWeek(week: number) {
    setState({ week: Math.min(TOTAL_WEEKS, Math.max(1, week)) })
  },
  setSound(sound: boolean) {
    setState({ sound })
  },
  setWeight(name: string, w: number) {
    setState((s) => ({ weights: { ...s.weights, [name]: Math.max(0, Math.round(w * 100) / 100) } }))
  },
  setUnit(unit: Unit) {
    setState((s) => {
      if (s.unit === unit) return {}
      const f = unit === 'lb' ? 2.20462 : 1 / 2.20462
      const step = unit === 'lb' ? 5 : 2.5
      const conv = (w: number) => Math.round((w * f) / step) * step
      const weights = Object.fromEntries(Object.entries(s.weights).map(([k, v]) => [k, conv(v)]))
      const history = s.history.map((h) => (h.weight == null ? h : { ...h, weight: Math.round(h.weight * f * 10) / 10 }))
      const sessions = s.sessions.map((x) => ({ ...x, volume: Math.round(x.volume * f) }))
      return { unit, weights, history, sessions }
    })
  },

  /** starts a workout from any routine (your path stays as chosen) */
  startSession(program: ProgramId, day: number) {
    const s = getState()
    if (!s.week) return
    const w = PROGRAMS[program].weeks[s.week - 1][day]
    setState({
      session: {
        program,
        week: s.week,
        day,
        startedAt: Date.now(),
        current: 0,
        status: w.exercises.map(() => 'pending'),
        // pinned swaps kick in automatically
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
      const planned = PROGRAMS[ses.program].weeks[ses.week - 1][ses.day].exercises[idx]
      // log under the exercise actually performed (a swap keeps sets/reps/rest)
      const ex = { ...planned, name: doneAs(ses, planned.name, idx) }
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
      const prev = before.filter((b) => b.ex === h.ex && b.weight != null).map((b) => b.weight as number)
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
  setPin(program: ProgramId, day: number, planned: string, alt: string | null) {
    setState((s) => {
      const pins = { ...(s.pins ?? {}) }
      const k = pinKey(program, day, planned)
      if (alt) pins[k] = alt
      else delete pins[k]
      return { pins }
    })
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

  /** swap exercise idx for a substitute (null = back to the planned exercise) */
  swapExercise(idx: number, name: string | null) {
    setState((s) => {
      if (!s.session) return {}
      const swaps = s.session.swaps?.slice() ?? s.session.status.map(() => null)
      swaps[idx] = name
      return { session: { ...s.session, swaps } }
    })
  },

  /** remove a logged workout, its lifts, and its "done" mark */
  deleteSession(log: SessionLog) {
    setState((s) => {
      const start = log.startedAt ?? log.t - log.durationSec * 1000 - 60_000
      const belongs = (h: LogEntry) =>
        h.sid != null && log.startedAt != null ? h.sid === log.startedAt : h.program === log.program && h.day === log.day && h.t >= start && h.t <= log.t
      const sessions = s.sessions.filter((x) => !(x.t === log.t && x.program === log.program && x.day === log.day))
      const stillDone = sessions.some((x) => x.program === log.program && x.week === log.week && x.day === log.day)
      const prog = { ...(s.completed[log.program] ?? {}) }
      if (!stillDone && prog[log.week]) prog[log.week] = prog[log.week].filter((d) => d !== log.day)
      return { sessions, history: s.history.filter((h) => !belongs(h)), completed: { ...s.completed, [log.program]: prog } }
    })
  },

  /** remove a single logged lift */
  deleteEntry(e: LogEntry) {
    setState((s) => ({ history: s.history.filter((h) => !(h.t === e.t && h.ex === e.ex && h.program === e.program)) }))
  },

  resetAll() {
    setState({ ...initial })
  },
}
