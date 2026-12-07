import type { LogEntry, State } from '../store'
import { historyOf, LIFT_WINDOW_WEEKS, MAX_CHANGES, PROTOCOL, type ExerciseStats, type Refusal } from '../../convex/syncProtocol'
import { weekStart } from '../lib/streak'
import { applyRecords, sliceRecords, SYNCED, type RecordChange, type RecordKey, type Stamps } from './records'

/*
 * Sync (plans/convex-sync.md): the phone keeps everything; this settles it with the server.
 *
 * Where it is with the server is two things, kept with the data (store.ts `_sync`): `base`, for each record the
 * time of the version the server is known to have, and `cursor`, the server's change number pulled up to.
 * A record whose stamp is later than its base — or that has no base, like everything from before sync — is
 * waiting to go up. So nothing is copied and nothing waits in memory: what's waiting survives the app being killed.
 *
 * A run pushes what's waiting (MAX_CHANGES at a time), then pulls until it has caught up with the server. Pulled,
 * the later change wins (a tie goes to the server, as on the server); a local change that's later stays, and goes
 * up next. A workout's lifts wait until it's finished (Decided 4), and nothing pulled is applied while a drawer
 * holds a draft (its Done would write over it).
 *
 * The phone keeps every workout but only the lifts of the last LIFT_WINDOW_WEEKS weeks (`liftsFrom`): older ones are
 * the server's (queried when an exercise's progress needs them). A device's first download (`pullStart`) brings
 * the state, every workout and the window's lifts; once a run has caught up, lifts that have aged out of the window
 * — safely on the server — leave the phone, their weights kept as each exercise's best (`bests`, for PRs).
 */

/** where sync is with the server, for one owner's data */
export interface SyncMeta {
  /** the protocol this place was kept under: another means start again (re-upload everything, download afresh) */
  protocol?: number
  base: Record<RecordKey, number>
  cursor: number
  /** the first download (`pullStart`) is whole: from here on, only the changes after `cursor` */
  started?: boolean
  /** each exercise's heaviest lift (kg) beyond what's on the phone: those that left it, and the server's heaviest ever */
  bests?: Record<string, number>
  /** the server has been asked for the bests among lifts this phone never had (a first download brings only the
   *  window's): once, for the exercises the person does */
  olderBests?: boolean
}

/** the first day of the phone's lift window: Monday, LIFT_WINDOW_WEEKS − 1 weeks before this week's */
export function liftsFrom(now = Date.now()) {
  const d = new Date(weekStart(now))
  d.setDate(d.getDate() - 7 * (LIFT_WINDOW_WEEKS - 1))
  return d.getTime()
}

export type StartAnswer = Refusal | { state: ServerChange[]; rows: ServerChange[]; next: { kind: 'workout' | 'lift'; t: number } | null; seq: number }
/** an exercise's older lifts summed up (convex/history.ts `exerciseStats`) */
export type { ExerciseStats }

/** one record's change, as push sends it */
export interface Change {
  key: RecordKey
  value?: unknown
  updatedAt: number
  deleted: boolean
}
/** one record's change, as pull hands it back */
export interface ServerChange extends Change {
  seq: number
}

export type PullAnswer = Refusal | { changes: ServerChange[]; seq: number; more: boolean }
export type PushAnswer = Refusal | { seq: number; written: number; rejected: string[] }

/** the server, however it's reached (Convex; a fake one in the e2e suite) */
export interface Transport {
  /** the person's latest change number on the server, whenever it moves; returns a function that stops it */
  watchHead(onSeq: (seq: number) => void, onRefused: (r: Refusal) => void): () => void
  /** a first download's page: the state (first page), every workout, the lifts from `liftsFrom` on */
  pullStart(liftsFrom: number, after: { kind: 'workout' | 'lift'; t: number } | null, seq: number | null): Promise<StartAnswer>
  /** the changes after `since`, lifts before `liftsFrom` left out */
  pull(since: number, liftsFrom: number): Promise<PullAnswer>
  push(changes: Change[]): Promise<PushAnswer>
  /** an exercise's lifts before `before`, newest first (an exercise's progress) */
  liftsOf(ex: string, before: number, limit: number): Promise<{ lifts: LogEntry[]; more: boolean }>
  /** an exercise's lifts before `before`, summed up */
  exerciseStats(ex: string, before: number): Promise<ExerciseStats>
  /** whether the server can be reached, as that changes (optional: the browser's online/offline is always heard) */
  watchConnection?(onChange: (up: boolean) => void): () => void
}

/** the phone's side: what's kept (store.ts) */
export interface Local {
  kept(): { saved: State; stamps: Stamps; sync: SyncMeta; draftsOpen: boolean }
  onKept(l: () => void): () => void
  setSync(next: SyncMeta): void
  applyFromServer(patch: Partial<State>, stamped: Stamps, next: SyncMeta): void
  /** aged-out lifts leave the phone: the new history, and the stamps and place without them */
  applyTrim(patch: Partial<State>, stamps: Stamps, next: SyncMeta): void
}

/* ---------------------------------------------------------------- the pure parts */

/** every record that's kept, key → value */
function allRecords(s: State) {
  const out = new Map<RecordKey, unknown>()
  for (const slice of SYNCED) for (const [k, v] of sliceRecords(slice, s[slice] as never)) out.set(k, v)
  return out
}

/** the changes waiting to go up: kept records later than (or without) their base, and deletions of records the
 *  server has. The lifts of the workout in progress wait for it to be finished. */
export function waiting(s: State, stamps: Stamps, base: SyncMeta['base']): Change[] {
  const out: Change[] = []
  const running = s.session?.startedAt
  for (const [key, value] of allRecords(s)) {
    if (running != null && key.startsWith('lift:') && (value as { sid?: number }).sid === running) continue
    const at = stamps[key]?.at ?? 0
    if (base[key] === undefined || at > base[key]) out.push({ key, value, updatedAt: at, deleted: false })
  }
  for (const [key, st] of Object.entries(stamps)) {
    // (one the server never had from or for us needs no deletion)
    if (st.gone && base[key] !== undefined && st.at > base[key]) out.push({ key, updatedAt: st.at, deleted: true })
  }
  return out
}

/**
 * Pulled changes merged into what's kept: the patch to the store, the stamps they bring, and the new base. Per
 * record: a local change later than the server's stays (and goes up next); otherwise the server's is taken (a tie
 * too). Either way the server's version is now known.
 */
export function merge(s: State, stamps: Stamps, base: SyncMeta['base'], changes: ServerChange[], from = -Infinity) {
  const records = allRecords(s)
  const nextBase = { ...base }
  const stamped: Stamps = {}
  const take: RecordChange[] = []
  for (const c of changes) {
    // (a lift older than the phone keeps: the server's alone)
    const h = historyOf(c.key)
    if (h?.kind === 'lift' && h.t < from) continue
    nextBase[c.key] = c.updatedAt
    const mine = stamps[c.key]
    const exists = records.has(c.key)
    // (a record kept from before stamps counts as changed at 0)
    const localAt = mine?.at ?? (exists ? 0 : -1)
    const localWaiting = (mine || exists) && (base[c.key] === undefined || localAt > base[c.key])
    if (localWaiting && localAt > c.updatedAt) continue
    stamped[c.key] = c.deleted ? { at: c.updatedAt, gone: true } : { at: c.updatedAt }
    // (the same value back — our own change, say — changes nothing on screen)
    if (c.deleted ? !exists : exists && JSON.stringify(records.get(c.key)) === JSON.stringify(c.value)) continue
    take.push({ key: c.key, value: c.value, gone: c.deleted })
  }
  return { patch: applyRecords(s, take), stamped, base: nextBase }
}

/**
 * Lifts that have aged out of the phone's window and are safely on the server (not waiting, not the workout in
 * progress's): the history without them, the stamps and base without their keys, and each exercise's best among
 * them folded into `bests`. Null: nothing to trim.
 */
export function trim(s: State, stamps: Stamps, sync: SyncMeta, from: number) {
  const running = s.session?.startedAt
  const old = s.history.filter((h) => {
    if (h.t >= from || (running != null && h.sid === running)) return false
    const key = `lift:${h.t}|${h.ex}`
    return sync.base[key] !== undefined && (stamps[key]?.at ?? 0) <= sync.base[key]
  })
  if (!old.length) return null
  const gone = new Set(old)
  const nextStamps = { ...stamps }
  const base = { ...sync.base }
  const bests = { ...sync.bests }
  for (const h of old) {
    const key = `lift:${h.t}|${h.ex}`
    delete nextStamps[key]
    delete base[key]
    if (h.weight != null && !(bests[h.ex] >= h.weight)) bests[h.ex] = h.weight
  }
  return { patch: { history: s.history.filter((h) => !gone.has(h)) }, stamps: nextStamps, sync: { ...sync, base, bests } }
}

/* ---------------------------------------------------------------- running it */

export type SyncPhase = 'idle' | 'syncing' | 'offline' | 'error' | 'refused'
export interface SyncStatus {
  phase: SyncPhase
  /** changes waiting to go up */
  waiting: number
  /** when a run last caught up with the server (epoch ms) */
  syncedAt: number | null
  /** why the server turned the app away */
  refused?: Refusal['refused']
  /** this run has heard back from the server (a run still trying hasn't) */
  reached: boolean
}

/** how long after a change it goes up (more changes meanwhile go with it) */
const SETTLE_MS = 1500
/** waiting for a draft to close before applying what's pulled */
const DRAFT_WAIT_MS = 1000
/** after a failure, the wait before trying again: doubling up to a minute */
const RETRY_MS = [2000, 4000, 8000, 16000, 32000, 60000]
/** the server behind the app (its functions not deployed yet): asked again this often, until it has caught up */
const BEHIND_RETRY_MS = 60_000

export class SyncEngine {
  private stops: (() => void)[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private running = false
  private again = false
  private failures = 0
  private stopped = false
  private listeners = new Set<() => void>()
  /** a run allowed through a refusal: asking a server that was behind whether it has caught up */
  private askAgain = false
  private behindTimer: ReturnType<typeof setTimeout> | null = null
  status: SyncStatus

  constructor(
    private transport: Transport,
    private local: Local,
    private options: { behindRetryMs?: number } = {},
  ) {
    const k = local.kept()
    this.status = { phase: 'idle', waiting: waiting(k.saved, k.stamps, k.sync.base).length, syncedAt: null, reached: false }
  }

  start() {
    this.stops.push(
      this.local.onKept(() => this.soon(SETTLE_MS)),
      this.transport.watchHead(
        // the server has changes this phone hasn't pulled: pull now
        (seq) => seq > this.local.kept().sync.cursor && this.soon(0),
        (r) => this.refuse(r),
      ),
    )
    const now = () => this.soon(0)
    // lost the connection while nothing was going on: say so (a run that fails says so itself)
    const lost = () => !this.running && this.status.phase !== 'refused' && this.set({ phase: 'offline' })
    if (this.transport.watchConnection) this.stops.push(this.transport.watchConnection((up) => (up ? now() : lost())))
    if (typeof document !== 'undefined') {
      // going to the background: what's waiting goes up now (iOS may not wake the app again soon)
      const hidden = () => document.hidden && now()
      addEventListener('online', now)
      addEventListener('offline', lost)
      document.addEventListener('visibilitychange', hidden)
      this.stops.push(
        () => removeEventListener('online', now),
        () => removeEventListener('offline', lost),
        () => document.removeEventListener('visibilitychange', hidden),
      )
    }
    now()
    return this
  }

  stop() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    if (this.behindTimer) clearTimeout(this.behindTimer)
    this.stops.forEach((s) => s())
    this.stops = []
    this.listeners.clear()
  }

  subscribe(l: () => void) {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  private set(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch }
    this.listeners.forEach((l) => l())
  }

  /** run in `ms` (sooner wins; a run in progress goes round again) */
  soon(ms: number) {
    if (this.stopped || (this.status.phase === 'refused' && !this.askAgain)) return
    if (this.running) {
      this.again = true
      return
    }
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.run(), ms)
  }

  /**
   * A run now, and how it ended: true once it has caught up with nothing left waiting; false if it failed, was
   * refused, or took longer than `ms` (signing out asks first then).
   */
  syncNow(ms: number): Promise<boolean> {
    if (this.status.phase === 'refused') return Promise.resolve(false)
    return new Promise((resolve) => {
      const was = this.status.syncedAt
      const finish = (ok: boolean) => {
        clearTimeout(timer)
        stop()
        resolve(ok)
      }
      const timer = setTimeout(() => finish(false), ms)
      const stop = this.subscribe(() => {
        const s = this.status
        if (s.phase === 'idle' && s.syncedAt !== was) finish(s.waiting === 0)
        else if (s.phase === 'offline' || s.phase === 'error' || s.phase === 'refused') finish(false)
      })
      this.soon(0)
    })
  }

  /**
   * Turned away: an app too old waits for its update (a reload); a server that's behind the app — its new
   * functions not deployed yet — is asked again every so often, and sync carries on once it has caught up.
   */
  private refuse(r: Refusal) {
    this.set({ phase: 'refused', refused: r.refused })
    if (r.refused !== 'server-behind' || this.behindTimer || this.stopped) return
    this.behindTimer = setTimeout(() => {
      this.behindTimer = null
      this.askAgain = true
      this.soon(0)
    }, this.options.behindRetryMs ?? BEHIND_RETRY_MS)
  }

  private async run() {
    this.timer = null
    if (this.running || this.stopped) return
    this.running = true
    this.again = false
    this.askAgain = false
    this.set({ phase: 'syncing', reached: false, refused: undefined })
    /** when to go round again (null: only if something changed meanwhile) */
    let next: number | null = null
    try {
      // kept under another protocol (an update changed the layout): start again — everything goes up afresh
      const was = this.local.kept().sync
      if (was.protocol !== PROTOCOL) this.local.setSync({ protocol: PROTOCOL, base: {}, cursor: 0, started: false, bests: was.bests })
      const outcome = (await this.pushAll()) ?? (await this.pullAll())
      if (outcome === 'draft') next = DRAFT_WAIT_MS
      if (outcome === 'done') {
        this.failures = 0
        // caught up: lifts that have aged out of the window leave the phone
        const t = this.local.kept()
        const cut = trim(t.saved, t.stamps, t.sync, liftsFrom())
        if (cut && !t.draftsOpen) this.local.applyTrim(cut.patch, cut.stamps, cut.sync)
        if (!this.local.kept().sync.olderBests) await this.askBests()
        const k = this.local.kept()
        this.set({ phase: 'idle', waiting: waiting(k.saved, k.stamps, k.sync.base).length, syncedAt: Date.now() })
      }
    } catch {
      // unreachable, or the server failed: try again later (what's waiting stays waiting, on the phone)
      next = RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]
      this.set({ phase: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error' })
    } finally {
      this.running = false
    }
    if (next != null) this.soon(next)
    else if (this.again) this.soon(0)
  }

  private heard() {
    if (!this.status.reached) this.set({ reached: true })
  }

  /** push everything waiting: undefined when it's all up, 'refused' to stop */
  private async pushAll(): Promise<'refused' | undefined> {
    for (;;) {
      const k = this.local.kept()
      const all = waiting(k.saved, k.stamps, k.sync.base)
      this.set({ waiting: all.length })
      if (!all.length) return
      const batch = all.slice(0, MAX_CHANGES)
      const answer = await this.transport.push(batch)
      this.heard()
      if ('refused' in answer) return this.refuse(answer), 'refused'
      // the server has these now (or a later version, which the pull brings down); a malformed one won't go
      // through however often it's sent, so it isn't sent again
      const now = this.local.kept().sync
      const base = { ...now.base }
      for (const c of batch) base[c.key] = c.updatedAt
      this.local.setSync({ ...now, base })
    }
  }

  /** pull until caught up: 'done', 'refused' to stop, or 'draft' — a drawer holds a draft: again shortly */
  private async pullAll(): Promise<'done' | 'refused' | 'draft'> {
    const from = liftsFrom()
    if (!this.local.kept().sync.started) {
      const started = await this.pullFirst(from)
      if (started !== 'done') return started
    }
    for (;;) {
      if (this.local.kept().draftsOpen) return 'draft'
      const answer = await this.transport.pull(this.local.kept().sync.cursor, from)
      this.heard()
      if ('refused' in answer) return this.refuse(answer), 'refused'
      const k = this.local.kept()
      // (a draft opened while the pull was on its way: it's applied once the draft has closed)
      if (k.draftsOpen) return 'draft'
      const m = merge(k.saved, k.stamps, k.sync.base, answer.changes, from)
      this.local.applyFromServer(m.patch, m.stamped, { ...k.sync, base: m.base, cursor: Math.max(k.sync.cursor, answer.seq) })
      if (!answer.more || !answer.changes.length) return 'done'
    }
  }

  /**
   * Each exercise's heaviest lift ever, from the server, so a PR is measured against all of the person's lifts —
   * not only those this phone has had. Once; if it can't be asked now, the next run tries again.
   */
  private async askBests() {
    const k = this.local.kept()
    const exes = [...new Set([...Object.keys(k.saved.weights), ...k.saved.history.map((h) => h.ex)])]
    const before = liftsFrom()
    try {
      const all = await Promise.all(exes.map(async (ex) => [ex, (await this.transport.exerciseStats(ex, before)).best] as const))
      const now = this.local.kept().sync
      const bests = { ...now.bests }
      for (const [ex, best] of all) if (best != null && !(bests[ex] >= best)) bests[ex] = best
      this.local.setSync({ ...now, bests, olderBests: true })
    } catch {
      /* (not now: the next run asks again) */
    }
  }

  /** a first download, page by page; its place (the server's number when it began) is kept only once it's whole */
  private async pullFirst(from: number): Promise<'done' | 'refused' | 'draft'> {
    let after: { kind: 'workout' | 'lift'; t: number } | null = null
    let seq: number | null = null
    for (;;) {
      if (this.local.kept().draftsOpen) return 'draft'
      const answer = await this.transport.pullStart(from, after, seq)
      this.heard()
      if ('refused' in answer) return this.refuse(answer), 'refused'
      const k = this.local.kept()
      if (k.draftsOpen) return 'draft'
      seq = answer.seq
      const m = merge(k.saved, k.stamps, k.sync.base, [...answer.state, ...answer.rows], from)
      const done = !answer.next
      this.local.applyFromServer(m.patch, m.stamped, { ...k.sync, base: m.base, ...(done && { cursor: answer.seq, started: true }) })
      if (done) return 'done'
      after = answer.next
    }
  }
}

/** the protocol this app speaks (sent with every call) */
export { PROTOCOL }
