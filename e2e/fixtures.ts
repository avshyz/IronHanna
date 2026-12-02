import { expect, test as base, type Locator, type Page } from '@playwright/test'

/**
 * Shared setup for the e2e specs: builders for the app's saved state (its localStorage), seeding it and reading it
 * back, getting around the app, and the gestures it's built around (swipe a row, drag with the mouse).
 * Everything here talks to the app only through the browser — no app code is imported.
 */

const KEY = 'ironhanna:v1'
export const HOUR = 3_600_000
export const DAY = 24 * HOUR

export type Json = Record<string, unknown>

/* ------------------------------------------------------------------ the saved state */

export type Status = 'pending' | 'done' | 'skipped'
/** an exercise as a workout lists it */
type Prescription = { name: string; sets: number; reps: number; unit: 'reps' | 'sec'; rpe: number; rest: [number, number] }
/** a workout in progress */
type Session = {
  program: string
  week: number
  day: number
  startedAt: number
  current: number
  exercises: Prescription[]
  added: boolean[]
  status: Status[]
  setsDone: number[]
  swaps: (string | null)[]
  warmupEndsAt: number | null
  warmupTotal: number
  warmupPausedLeft?: number | null
  restEndsAt: number | null
  restTotal: number
}
/** one exercise logged (the progress history) */
type Lift = { t: number; sid: number; program: string; week: number; day: number; ex: string; weight: number | null; sets: number; reps: number; unit: 'reps' | 'sec' }
/** a finished workout */
type SessionLog = {
  startedAt: number
  t: number
  program: string
  week: number
  day: number
  done: number
  skipped: number
  sets: number
  volume: number
  durationSec: number
  prs: { ex: string; weight: number; prev: number }[]
}
/** everything the app saves */
type Saved = {
  program: string | null
  week: number | null
  unit: 'kg' | 'lb'
  sound: boolean
  weights: Record<string, number>
  /** completed[program][week] = the days done */
  completed: Record<string, Record<number, number[]>>
  session: Session | null
  pins: Record<string, string>
  cycleStart: Record<string, number>
  history: Lift[]
  sessions: SessionLog[]
  freezes: number[]
  routines: Record<string, { added?: string[]; order?: string[] }>
  swipeLearned?: boolean
}

/** A configured user on Upper / Lower, week 1, nothing done yet (sound off so tests stay quiet). */
export function user(patch: Json = {}): Json {
  return {
    program: 'upperlower',
    week: 1,
    unit: 'kg',
    sound: false,
    weights: {},
    completed: {},
    session: null,
    pins: {},
    cycleStart: {},
    history: [],
    sessions: [],
    freezes: [],
    routines: {},
    ...patch,
  }
}

/** Upper / Lower, week 1, day 0 (Lower Body #1) — the program's list, as a started workout stores it */
export const LOWER_1: Prescription[] = [
  { name: 'BACK SQUAT', sets: 3, reps: 6, unit: 'reps', rpe: 7, rest: [3, 4] },
  { name: 'ROMANIAN DEADLIFT', sets: 3, reps: 10, unit: 'reps', rpe: 7, rest: [2, 3] },
  { name: 'BARBELL HIP THRUST', sets: 3, reps: 12, unit: 'reps', rpe: 8, rest: [2, 3] },
  { name: 'LEG EXTENSION', sets: 3, reps: 12, unit: 'reps', rpe: 9, rest: [1, 2] },
  { name: 'LYING LEG CURL', sets: 3, reps: 12, unit: 'reps', rpe: 9, rest: [1, 2] },
  { name: 'MACHINE SEATED HIP ABDUCTION', sets: 3, reps: 6, unit: 'reps', rpe: 7, rest: [1, 2] },
  { name: 'CRUNCH', sets: 3, reps: 12, unit: 'reps', rpe: 7, rest: [1, 2] },
]
/** Lower Body #1's key among the routine edits */
export const ROUTINE = 'upperlower|0'
/** the key of a swap pinned in Lower Body #1, by the planned exercise */
export const pinFor = (planned: string) => `${ROUTINE}|${planned}`

/**
 * Lower Body #1 in progress (what starting it writes), past its warm-up unless patched. With `names`, those are its
 * exercises: the program's keep their prescription, anything else is an addition (with a made-up one).
 */
export function running(patch: Partial<Session> = {}, names = LOWER_1.map((e) => e.name)): Session {
  return {
    program: 'upperlower',
    week: 1,
    day: 0,
    startedAt: Date.now() - 10 * 60_000,
    current: 0,
    exercises: names.map((n) => LOWER_1.find((e) => e.name === n) ?? { name: n, sets: 3, reps: 8, unit: 'reps', rpe: 8, rest: [2, 3] }),
    added: names.map((n) => !LOWER_1.some((e) => e.name === n)),
    status: names.map(() => 'pending'),
    setsDone: names.map(() => 0),
    swaps: names.map(() => null),
    warmupEndsAt: null,
    warmupTotal: 300,
    restEndsAt: null,
    restTotal: 0,
    ...patch,
  }
}

/** A patch for `running`: the first `k` exercises done (all their sets), and you're on the next. `names` as for `running`. */
export function firstDone(names = LOWER_1.map((e) => e.name), k = 1): Partial<Session> {
  return {
    current: k,
    status: names.map((_, i) => (i < k ? 'done' : 'pending')),
    setsDone: names.map((_, i) => (i < k ? 3 : 0)),
  }
}

/** A logged workout (what finishing one writes), finished at `t`. */
export function sessionLog(program: string, week: number, day: number, t = Date.now(), patch: Partial<SessionLog> = {}): SessionLog {
  return { startedAt: t - 3_000_000, t, program, week, day, done: 7, skipped: 0, sets: 21, volume: 5000, durationSec: 3000, prs: [], ...patch }
}

/** One exercise logged in the Upper / Lower workout (Lower Body #1 unless patched) that finished at `sessionT`. */
export function lift(ex: string, sessionT: number, weight: number | null, patch: Partial<Lift> = {}): Lift {
  return { t: sessionT - 600_000, sid: sessionT - 3_000_000, program: 'upperlower', week: 1, day: 0, ex, weight, sets: 3, reps: 8, unit: 'reps', ...patch }
}

/**
 * Seed localStorage before the app loads. It's written once per test (a reload keeps whatever the app saved
 * since), so a spec can check that state survives a reload.
 */
async function seed(page: Page, state: Json) {
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem('e2e-seeded')) return
      localStorage.setItem(key, value)
      sessionStorage.setItem('e2e-seeded', '1')
    },
    [KEY, JSON.stringify(state)] as const,
  )
}

/** The app's saved state, as it is right now. */
export async function saved(page: Page): Promise<Saved> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}'), KEY)
}

/** The workout in progress, as saved right now (null: there's none). */
export async function savedSession(page: Page): Promise<Session | null> {
  return (await saved(page)).session
}

/* ------------------------------------------------------------------ getting around */

/** Seed a state and open the app at `path` (default: Home). */
export async function open(page: Page, state: Json | null, path = '/') {
  if (state) await seed(page, state)
  await page.goto(path)
}

/** a screen change has finished: only one screen is left (the old one has slid away) */
export async function screenSettled(page: Page) {
  await expect(page.locator('.screen')).toHaveCount(1)
}

export const settingsButton = (page: Page) => page.getByRole('button', { name: 'Settings', exact: true })
/** one of Home's two big tiles ("All workouts", "Progress") */
export const tile = (page: Page, title: string) => page.getByRole('button', { name: new RegExp(`^${title}\\b`) })
/** a workout row (Home, All workouts, Progress's past workouts), by its title or anything else it shows */
export const workoutRow = (page: Page, text: string) => page.locator('.swipe-row').filter({ hasText: text })

/** on Home, and the screen it came from has gone */
export async function atHome(page: Page) {
  await expect(settingsButton(page)).toBeVisible()
  await screenSettled(page)
}

/** Home → All workouts */
export async function toAllWorkouts(page: Page) {
  await tile(page, 'All workouts').click()
  await expect(page.getByRole('button', { name: 'Next week' })).toBeVisible()
  await screenSettled(page)
}

/** Home → Progress */
export async function toProgress(page: Page) {
  await tile(page, 'Progress').click()
  await expect(page.getByRole('button', { name: 'Workouts', exact: true })).toBeVisible()
  await screenSettled(page)
}

/** open Home with `state` (holding a workout in progress) and go into that workout */
export async function openWorkout(page: Page, state: Json) {
  await open(page, state)
  await workoutRow(page, 'In progress').click()
  await expect(page.getByRole('button', { name: 'Workout overview' })).toBeVisible()
}

/**
 * The sheet (drawer) on top, by its role. Both kinds of sheet are dialogs: the app's own, and Silk's (the workout
 * drawer and its questions). A closed Silk sheet stays in the page for a few seconds, but hidden from the
 * accessibility tree, so it isn't one of these.
 */
export const topSheet = (page: Page) => page.getByRole('dialog').last()
/** No sheet is open (the last one has finished closing). */
export const noSheet = (page: Page) => expect(page.getByRole('dialog')).toHaveCount(0)

/**
 * While a page sheet (the workout drawer) is up, the app behind it recedes: it scales back into a card. Once the
 * sheet is gone it's full size again. (`false`: it isn't receded.)
 */
export async function appRecedes(page: Page, receded = true) {
  const scale = () => page.locator('.app').evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a)
  if (receded) await expect.poll(scale).toBeLessThan(0.95)
  else await expect.poll(scale).toBe(1)
}

/* ------------------------------------------------------------------ gestures */

/**
 * Drag with the mouse (pointer events) in small steps, so drag gestures see a real movement. `beforeUp` runs while
 * still holding at `to` (say, to wait for something to happen there) before letting go.
 */
export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12, beforeUp?: () => Promise<unknown>) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps)
  }
  await beforeUp?.()
  await page.mouse.up()
}

/** the middle of an element, on the page */
export async function centre(l: Locator) {
  const b = await l.boundingBox()
  if (!b) throw new Error('element is not visible')
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** Swipe a row sideways by `dx` px (negative: to the left, showing its trailing actions). */
export async function swipe(page: Page, row: Locator, dx: number) {
  const c = await centre(row)
  await drag(page, c, { x: c.x + dx, y: c.y })
}

export const test = base
export { expect }
