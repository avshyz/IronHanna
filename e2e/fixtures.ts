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
  exercises?: { ex: string; done: boolean; as?: string; added?: boolean; sets?: number }[]
}
/** everything the app saves */
type Saved = {
  /** where sync is with the server (src/sync/engine.ts): each record's server version, and the change number pulled up to */
  _sync?: { protocol?: number; base: Record<string, number>; cursor: number; started?: boolean; bests?: Record<string, number>; olderBests?: boolean; days?: number[]; total?: number }
  /** whose data it is (the Clerk user id that claimed it; the e2e stand-in is 'user_test') */
  _owner?: string
  /** when each synced record last changed, and whether it's gone (src/sync/records.ts) — saved next to the data */
  _stamps?: Record<string, { at: number; gone?: true }>
  /** the data's layout: 2 — every weight in kg (missing: an older save, in the unit it had) */
  dataVersion?: number
  /** onboarding is done (older saves with a path and a week count as done) */
  onboarded?: boolean
  program: string | null
  week: number | null
  unit: 'kg' | 'lb'
  sound: boolean
  keepAwake?: boolean
  weights: Record<string, number>
  /** completed[program][week] = the days done */
  completed: Record<string, Record<number, number[]>>
  session: Session | null
  pins: Record<string, string>
  cycleStart: Record<string, number>
  history: Lift[]
  sessions: SessionLog[]
  freezes: number[]
  /** workouts a calendar week that light the streak */
  weeklyGoal?: number
  routines: Record<string, { added?: string[]; order?: string[] }>
  swipeLearned?: boolean
  /** workouts you built */
  custom?: { id: number; title: string; exercises: string[] }[]
  /** sets / reps / rest changed in a workout, by pinKey: each with the prescription it was changed from */
  tweaks?: Record<string, Partial<Record<'sets' | 'reps' | 'rest', { plan: number; value: number }>>>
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

/**
 * The app's state as the screen shows it right now: an open drawer's draft included, which `saved` leaves out
 * until its Done keeps it (CLAUDE.md rule 2). Read from the dev server's `window.__ironhanna` (store.ts).
 */
export async function live(page: Page): Promise<Saved> {
  return page.evaluate(() => (window as unknown as { __ironhanna: { state: () => Saved } }).__ironhanna.state())
}

/** The workout in progress as the screen shows it, a draft included. */
export async function liveSession(page: Page): Promise<Session | null> {
  return (await live(page)).session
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

/**
 * Put a counting stand-in where the browser's screen wake lock is (before the app loads): `wake(page)` then says
 * how many locks the app asked for and how many it still holds.
 */
export async function stubWakeLock(page: Page) {
  await page.addInitScript(() => {
    const log = { requests: 0, held: 0 }
    ;(window as unknown as { __wake: typeof log }).__wake = log
    const request = async () => {
      log.requests++
      log.held++
      let released = false
      return {
        get released() {
          return released
        },
        release: async () => {
          if (!released) log.held--
          released = true
        },
        addEventListener() {},
        removeEventListener() {},
      }
    }
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
  })
}
export const wake = (page: Page) => page.evaluate(() => (window as unknown as { __wake: { requests: number; held: number } }).__wake)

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
  await expect(page.getByText('All Workouts', { exact: true })).toBeVisible()
  await screenSettled(page)
}

/** Home → Progress */
export async function toProgress(page: Page) {
  await tile(page, 'Progress').click()
  await expect(page.getByRole('group', { name: 'Workout history' })).toBeVisible()
  await screenSettled(page)
}

/** open Home with `state` (holding a workout in progress) and go into that workout */
export async function openWorkout(page: Page, state: Json) {
  await open(page, state)
  await workoutRow(page, 'In progress').click()
  await expect(page.getByRole('button', { name: 'Workout overview' })).toBeVisible()
  // and has finished sliding in: a tap aimed at a button that's still moving can land beside it (on the header)
  await screenSettled(page)
}

/**
 * The open sheets, by their role: every sheet is a dialog (Silk's, and our own with ?debug=oursheet) — each once it
 * has come to rest. A Silk sheet is presented a beat after the tap and then slides in; until it rests, its view says
 * it's travelling, and a tap aimed into it then would make Playwright scroll it "into view" — which scrolls Silk's
 * sheet away. A closed Silk sheet stays in the page for a few seconds, but hidden from the accessibility tree, so it
 * isn't one of these.
 */
export const sheets = (page: Page) => page.getByRole('dialog').and(page.locator(':not([data-travelling])'))
/** The sheet (drawer) on top, once it's at rest. */
export const topSheet = (page: Page) => sheets(page).last()
/** No sheet is open (the last one has finished closing). */
export const noSheet = (page: Page) => expect(page.getByRole('dialog')).toHaveCount(0)

/**
 * Where a sheet is on screen. A Silk sheet's dialog is a full-screen view the sheet slides in; our own sheet
 * (?debug=oursheet) is the dialog itself.
 */
export const sheetBox = (sheet: Locator) =>
  sheet.evaluate((el) => {
    const r = (el.matches('.sheet') ? el : el.querySelector('.sheet') ?? el).getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  })

/**
 * Wait for a sheet to come to rest: its slide-in (a Silk sheet starts a beat after the tap), and every animation
 * and transition inside it (rows morphing between view and edit) — then until it has stayed put, all of it on
 * screen, for a couple of frames. Do this before tapping into a sheet that has just opened or changed size: a
 * Silk sheet's place on screen is a scroll position, so Playwright scrolling a button "into view" while the
 * sheet is still moving would move the sheet itself.
 */
export async function settled(l: Locator) {
  await l.evaluate(async (el) => {
    const sheet = el.matches('.sheet') ? el : el.querySelector('.sheet') ?? el
    let last = ''
    for (let same = 0, i = 0; same < 2 && i < 240; i++) {
      await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null)))
      await new Promise(requestAnimationFrame)
      const r = sheet.getBoundingClientRect()
      const at = `${r.x},${r.y},${r.width},${r.height}`
      same = at === last && r.top >= 0 && r.bottom <= innerHeight + 1 ? same + 1 : 0
      last = at
    }
  })
}

/**
 * Tap a button in a sheet once the sheet is still (once it has slid in, and after a tap that changed it: a stepper's
 * undo popping in), as a finger would: a tap on its middle. Not Playwright's click, which first scrolls the button
 * "into view" — and a Silk sheet's place on screen is a scroll, so that scroll now and then swipes the sheet away
 * (see `settled`). A button that isn't on screen still gets Playwright's click.
 */
export async function tapIn(sheet: Locator, name: string | RegExp) {
  await settled(sheet)
  const button = sheet.getByRole('button', { name })
  await expect(button).toBeVisible()
  const b = (await button.boundingBox())!
  const view = sheet.page().viewportSize()!
  if (b.y < 0 || b.y + b.height > view.height) return button.click()
  await sheet.page().mouse.click(b.x + b.width / 2, b.y + b.height / 2)
}

/** a real tap outside a sheet: halfway between the top of the screen and the sheet's top edge */
export async function tapAbove(page: Page, sheet: Locator) {
  const b = await sheetBox(sheet)
  await page.mouse.click(b.x + b.width / 2, b.y / 2)
}

/**
 * While a page sheet (the workout drawer) is up, the app behind it recedes: it scales back into a card. Once the
 * sheet is gone it's full size again. (`false`: it isn't receded.)
 */
export async function appRecedes(page: Page, receded = true) {
  const scale = () => page.locator('.app').evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a)
  if (receded) await expect.poll(scale).toBeLessThan(0.95)
  else await expect.poll(scale).toBe(1)
}

/** the receded app is a black card, nothing laid over it, on the grey behind the app */
export async function cardOnGrey(page: Page) {
  const look = () =>
    page.locator('.app').evaluate((el) => ({
      card: getComputedStyle(el).backgroundColor,
      over: getComputedStyle(el, '::after').content,
      behind: getComputedStyle(document.getElementById('root')!).backgroundColor,
      washes: document.querySelectorAll('.silk-wash').length,
    }))
  expect(await look()).toEqual({ card: 'rgb(0, 0, 0)', over: 'none', behind: 'rgb(36, 36, 38)', washes: 0 })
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

/* ------------------------------------------------------------------ an exercise's wheels */

/** where a wheel is: on the page (the exercise's card), or in one sheet (the edit drawer) */
type Scope = Page | Locator
/** one of an exercise's wheels: Sets, Reps, Rest, Weight */
export const wheel = (scope: Scope, name: string) => scope.getByRole('spinbutton', { name, exact: true })
export const shows = (scope: Scope, name: string, text: string) => expect(wheel(scope, name)).toHaveAttribute('aria-valuetext', text)
/** a real tap on a wheel: on the value below it (one step up), above it (one step down), or on the value itself */
export async function tapWheel(scope: Scope, name: string, where: 'below' | 'above' | 'value') {
  const card = scope.locator('.wheel-card')
  // Once it's where it will be: the exercise's card slides in (and a sheet slides up — which a locator's own
  // click would scroll, see tapIn), and the card grows or shrinks a moment after a wheel stops, when the line
  // under the numbers comes or goes.
  if ('page' in scope) await settled(scope)
  else await card.click({ trial: true })
  for (let last = ''; ; ) {
    const box = JSON.stringify(await card.boundingBox())
    if (box === last) break
    last = box
    // (longer than the card waits after a wheel stops before it resizes)
    await card.page().waitForTimeout(450)
  }
  // (the drum's own box: its full height even while only its value shows)
  const box = (await wheel(scope, name).boundingBox())!
  await card.page().mouse.click(box.x + box.width / 2, where === 'below' ? box.y + box.height - 12 : where === 'above' ? box.y + 12 : box.y + box.height / 2)
}
/** step a wheel up (or, negative, down) that many values, one tap each */
export async function step(scope: Scope, name: string, by: number) {
  for (let i = 0; i < Math.abs(by); i++) {
    const before = (await wheel(scope, name).getAttribute('aria-valuetext'))!
    await tapWheel(scope, name, by > 0 ? 'below' : 'above')
    await expect(wheel(scope, name)).not.toHaveAttribute('aria-valuetext', before)
  }
}

export const test = base
export { expect }
