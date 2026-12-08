import type { Page } from '@playwright/test'
import {
  atHome,
  DAY,
  expect,
  HOUR,
  type Json,
  lift,
  noSheet,
  open,
  saved,
  savedSession,
  screenSettled,
  sessionLog,
  settingsButton,
  stubWakeLock,
  swipe,
  settled,
  tapIn,
  test,
  tile,
  toAllWorkouts,
  topSheet,
  toProgress,
  user,
  wake,
  workoutRow,
} from './fixtures'

/*
 * Everything you browse outside a running workout: All workouts (the picker), Progress and an exercise's
 * progress, Settings (and Setup when switching week or path), and the weekly streak on Home.
 * "Now" is pinned to a known weekday (in UTC) in every test, so the calendar-week streak and the dates on
 * screen don't depend on when this runs.
 */

test.use({ timezoneId: 'UTC' })

/** Monday 23 Nov 2026, 00:00 — the calendar week "now" falls in */
const MON = Date.UTC(2026, 10, 23)
/** that Wednesday, noon: the usual "now" */
const WED = MON + 2 * DAY + 12 * HOUR
/** that Saturday, noon: two days left in the week */
const SAT = MON + 5 * DAY + 12 * HOUR
/** the calendar week before, and the one before that (Mondays 00:00) */
const LAST_MON = MON - 7 * DAY
const PREV_MON = MON - 14 * DAY

const UL = ['Lower Body #1', 'Upper Body #1', 'Lower Body #2', 'Upper Body #2']

/** four Upper / Lower workouts (one full week) in the calendar week starting `monday`, logged as program `week` */
function fullWeek(monday: number, week: number) {
  return [0, 1, 2, 3].map((d) => sessionLog('upperlower', week, d, monday + d * DAY + 9 * HOUR))
}

/** `n` Upper / Lower workouts of program `week` done this calendar week, all before "now" (Mon 8:00, 14:00, 20:00, Tue 2:00) */
function thisWeek(week: number, n = 4) {
  return Array.from({ length: n }, (_, d) => sessionLog('upperlower', week, d, MON + 8 * HOUR + d * 6 * HOUR))
}

/** pin the page's clock at `now`, seed the state and open the app */
async function openAt(page: Page, now: number, state: Json | null) {
  await page.clock.setFixedTime(now)
  await open(page, state)
}

const headerBack = (page: Page, label: string) => page.getByRole('button', { name: label, exact: true })
const week = async (page: Page) => (await saved(page)).week

/* ------------------------------------------------------------------------------------------- All workouts */

test.describe('all workouts', () => {
  async function openPicker(page: Page, state: Json) {
    await openAt(page, WED, state)
    await toAllWorkouts(page)
  }

  test('opens from Home with every routine showing: your path first, then the others, then Add your own workout', async ({ page }) => {
    await openPicker(page, user())
    await expect(page.getByText('All Workouts', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Other routines' })).toHaveCount(0)
    for (const w of [...UL, 'Full Body #1', 'Chest & Triceps']) await expect(page.getByText(w, { exact: true })).toBeAttached()
    // section by section, top to bottom
    const headers = await page.locator('.list-header').allInnerTexts()
    expect(headers.map((h) => h.split('\n')[0].toLowerCase())).toEqual(['your path · upper / lower', 'full body · 3 days', 'body part split · 5 days'])
    // no workouts of your own yet: just the button, at the bottom
    await expect(page.getByText('Your workouts', { exact: true })).toHaveCount(0)
    const add = page.getByRole('button', { name: 'Add your own workout' })
    await add.scrollIntoViewIfNeeded()
    await expect(add).toBeVisible()
    expect((await add.boundingBox())!.y).toBeGreaterThan((await page.getByText('Upper Body #2', { exact: true }).boundingBox())!.y)
  })

  test('just the workouts to pick: no week stepper, and nothing about what’s done', async ({ page }) => {
    await openPicker(
      page,
      user({
        completed: { upperlower: { 1: [0, 1] }, fullbody: { 1: [2] } },
        sessions: [sessionLog('upperlower', 1, 0, MON + 9 * HOUR), sessionLog('upperlower', 1, 1, MON + DAY + 9 * HOUR), sessionLog('fullbody', 1, 2, WED - HOUR)],
      }),
    )
    await expect(page.getByRole('button', { name: /^(Next|Previous) week$/ })).toHaveCount(0)
    await expect(page.getByText(/\d\/\d done/)).toHaveCount(0)
    await expect(workoutRow(page, 'Lower Body #1')).not.toContainText('Done')
    await expect(workoutRow(page, 'Lower Body #1').locator('.cell-icon svg')).toHaveCount(1)
    // no "up next" either: the next one on your path (Lower Body #2) looks like the rest
    await expect(workoutRow(page, 'Lower Body #2').first().locator('.cell-title')).toHaveCSS('font-weight', '400')
    // (the week's still Home's: done ones are ticked off there, and the next one stands out)
  })

  test('going back, the screen slides away whole — its rows don’t fold up as it goes', async ({ page }) => {
    await openPicker(page, user())
    const heights = await page.evaluate(async () => {
      const screen = [...document.querySelectorAll('.screen')].find((el) => el.textContent?.includes('All Workouts'))!
      const rows = () => [...screen.querySelectorAll<HTMLElement>('.swipe-row')].map((r) => r.getBoundingClientRect().height)
      const before = Math.min(...rows())
      ;[...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === 'Home')!.click()
      await new Promise((r) => setTimeout(r, 200))
      return { before, during: Math.min(...rows()) }
    })
    expect(heights.during).toBeCloseTo(heights.before, 0)
  })

  /** tap a workout: its drawer opens (it doesn't start); its main button starts it */
  async function startFromDrawer(page: Page, title: string, main: string | RegExp = `Start ${title}`) {
    await page.getByText(title, { exact: true }).click()
    const sheet = topSheet(page)
    await expect(sheet.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
    expect(await savedSession(page)).toBeNull()
    await tapIn(sheet, main)
  }

  test('tapping a workout opens its drawer; Start starts it, and closing it lands on Home', async ({ page }) => {
    await openPicker(page, user())
    await startFromDrawer(page, 'Upper Body #1')
    await expect(page.getByText('Upper Body #1 · Week 1')).toBeVisible()
    await expect.poll(() => savedSession(page)).toMatchObject({ program: 'upperlower', week: 1, day: 1 })

    await page.getByRole('button', { name: 'Close workout' }).click()
    await atHome(page)
    await expect(page.getByRole('button', { name: /^Resume Upper Body #1, 0\/\d+ done/ })).toBeVisible()
    await expect(page.locator('.resume-clock')).toHaveText(/^0:0\d$/)
  })

  test('swiping a workout shows Copy, and nothing to look at its exercises (a tap does that)', async ({ page }) => {
    await openPicker(page, user())
    const row = workoutRow(page, 'Upper Body #1').first()
    await swipe(page, row, -130)
    await expect(row.locator('.swipe-actions.trailing').getByRole('button')).toHaveText(['Copy'])
    await expect(row.locator('.swipe-actions.leading').getByRole('button')).toHaveCount(0)
  })

  test('a workout from another routine starts without changing your path', async ({ page }) => {
    await openPicker(page, user())
    await startFromDrawer(page, 'Full Body #1')
    await expect(page.getByText('Full Body #1 · Week 1')).toBeVisible()
    const s = await saved(page)
    expect(s.session).toMatchObject({ program: 'fullbody', week: 1, day: 0 })
    expect(s.program).toBe('upperlower')
  })

  test('a workout already done this week offers Do it again in its drawer', async ({ page }) => {
    await openPicker(page, user({ completed: { upperlower: { 1: [0] } }, sessions: [sessionLog('upperlower', 1, 0, MON + 9 * HOUR)] }))
    await startFromDrawer(page, 'Lower Body #1', 'Do it again')
    await expect(page.getByText('Lower Body #1 · Week 1')).toBeVisible()
    await expect.poll(() => savedSession(page)).toMatchObject({ program: 'upperlower', week: 1, day: 0 })
  })

  test('back returns Home — the header button and the browser’s back', async ({ page }) => {
    await openPicker(page, user())
    await headerBack(page, 'Home').click()
    await atHome(page)

    await toAllWorkouts(page)
    await page.goBack()
    await atHome(page)
  })
})

/* ----------------------------------------------------------------------------------------------- Progress */

test.describe('progress', () => {
  // three Upper / Lower workouts in week 1: last Wednesday, this Monday, this morning
  const A = LAST_MON + 2 * DAY + 10 * HOUR // Lower Body #1, 50 min
  const B = MON + 18 * HOUR // Upper Body #1, 45 min
  const C = WED - 3 * HOUR // Lower Body #2, 55 min
  const logged = () =>
    user({
      completed: { upperlower: { 1: [0, 1, 2] } },
      sessions: [sessionLog('upperlower', 1, 0, A), sessionLog('upperlower', 1, 1, B, { durationSec: 2700 }), sessionLog('upperlower', 1, 2, C, { durationSec: 3300 })],
      history: [
        lift('BACK SQUAT', A, 90),
        lift('ROMANIAN DEADLIFT', A, 60),
        lift('BARBELL BENCH PRESS', B, 50, { day: 1 }),
        lift('DEADLIFT', C, 120, { day: 2 }),
        // added to that workout: not in any of this week's workouts on the path
        lift('DUMBBELL SKULL CRUSHER', C, 12, { day: 2 }),
      ],
    })

  async function openProgress(page: Page, state: Json) {
    await openAt(page, WED, state)
    await toProgress(page)
  }

  const cell = (page: Page, label: string) => page.getByRole('group', { name: 'Workout history' }).getByRole('button', { name: label })

  test('opens from Home on a year of workouts: each day you trained lights up, and tapping one shows its workouts', async ({ page }) => {
    await openAt(page, WED, logged())
    await expect(tile(page, 'Progress')).toContainText('3 workouts logged')
    await toProgress(page)

    const map = page.getByRole('group', { name: 'Workout history' })
    // only the days with a workout can be tapped
    await expect(map.getByRole('button')).toHaveCount(3)
    await expect(cell(page, 'Wed, Nov 18: 1 workout')).toHaveClass(/done/)
    await expect(cell(page, 'Mon, Nov 23: 1 workout')).toBeVisible()
    await expect(cell(page, 'Wed, Nov 25: 1 workout')).toHaveClass(/today/)
    // no week reached the goal of 4
    await expect(map.locator('.heatmap-cell.goal')).toHaveCount(0)
    await expect(page.getByText('3 workouts · 0 weeks on goal')).toBeVisible()

    // a day's workouts show under the map; another day swaps them, tapping it again hides them
    await cell(page, 'Wed, Nov 25: 1 workout').click()
    await expect(cell(page, 'Wed, Nov 25: 1 workout')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.swipe-row')).toHaveCount(1)
    await expect(workoutRow(page, 'Lower Body #2')).toContainText('55 min')
    await cell(page, 'Mon, Nov 23: 1 workout').click()
    await expect(page.locator('.swipe-row')).toHaveCount(1)
    await expect(workoutRow(page, 'Upper Body #1')).toContainText('45 min')
    await cell(page, 'Mon, Nov 23: 1 workout').click()
    await expect(page.locator('.swipe-row')).toHaveCount(0)
  })

  test('a week that reached the goal tints its other days', async ({ page }) => {
    await openAt(page, WED, user({ completed: { upperlower: { 1: [0, 1, 2, 3] } }, sessions: fullWeek(LAST_MON, 1) }))
    await toProgress(page)
    const map = page.getByRole('group', { name: 'Workout history' })
    // last week: Mon–Thu trained, Fri–Sun on goal
    await expect(map.locator('.heatmap-cell.done')).toHaveCount(4)
    await expect(map.locator('.heatmap-cell.goal')).toHaveCount(3)
    await expect(page.getByText('4 workouts · 1 week on goal')).toBeVisible()
  })

  test('with nothing logged it says so', async ({ page }) => {
    await openAt(page, WED, user())
    await expect(tile(page, 'Progress')).toContainText('0 workouts logged')
    await toProgress(page)
    await expect(page.getByText('No workouts yet')).toBeVisible()
    await expect(page.getByText('Nothing logged yet')).toBeVisible()
  })

  test('deleting a logged workout asks first, then removes it, its lifts and its tick on Home', async ({ page }) => {
    await openAt(page, WED, logged())
    // on Home: done this week (its date and length), and the ring counts it
    await expect(page.getByText('3/4')).toBeVisible()
    await expect(page.getByText('Wed, Nov 25 · 55 min')).toBeVisible()
    await toProgress(page)
    await cell(page, 'Wed, Nov 25: 1 workout').click()

    const row = workoutRow(page, 'Lower Body #2')
    // Cancel keeps it
    await row.click()
    await expect(topSheet(page).getByText('Delete Lower Body #2?')).toBeVisible()
    await tapIn(topSheet(page), 'Cancel')
    await noSheet(page)
    await expect(row).toHaveCount(1)

    await row.click()
    const sheet = topSheet(page)
    await expect(sheet.getByText('Nov 25 · Week 1.', { exact: false })).toBeVisible()
    await sheet.getByRole('button', { name: 'Delete Workout' }).click()
    await expect(row).toHaveCount(0)
    // its day goes dark (and nothing is left to show under the map)
    await expect(cell(page, 'Wed, Nov 25: 1 workout')).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'Workout history' }).getByRole('button')).toHaveCount(2)

    await expect(page.locator('.toast-card').getByRole('button', { name: 'Undo' })).toBeVisible()

    // going to another screen keeps it (no Undo any more)
    await headerBack(page, 'Back').click()
    await atHome(page)
    await expect(page.locator('.toast-card')).toBeHidden()
    const s = await saved(page)
    expect(s.sessions).toHaveLength(2)
    expect(s.completed.upperlower).toEqual({ 1: [0, 1] })
    expect(s.history.map((h) => h.ex)).toEqual(['BACK SQUAT', 'ROMANIAN DEADLIFT', 'BARBELL BENCH PRESS'])
    await expect(page.getByText('2/4')).toBeVisible()
    await expect(page.getByText('Wed, Nov 25 · 55 min')).toHaveCount(0)
    // still on the list, no longer done
    await expect(page.getByText('Lower Body #2', { exact: true })).toBeVisible()
    await expect(page.getByText('Mon, Nov 23 · 45 min')).toBeVisible()
    await expect(tile(page, 'Progress')).toContainText('2 workouts logged')
  })

  test('exercises are grouped by this week’s workouts, with Misc for the rest', async ({ page }) => {
    await openProgress(page, logged())

    const tabs = page.getByRole('tab')
    await expect(tabs).toHaveText([...UL, 'Misc'])
    await expect(page.getByRole('tab', { name: 'Lower Body #1' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('button', { name: /^Back Squat/ })).toContainText('90 kg · 1 session')
    await expect(page.getByRole('button', { name: /^Romanian Deadlift/ })).toContainText('60 kg · 1 session')

    // the rest of the workout is tucked under a disclosure
    const notYet = page.getByRole('button', { name: 'Not logged yet · 5' })
    await expect(notYet).toHaveAttribute('aria-expanded', 'false')
    await notYet.click()
    await expect(page.getByText('Barbell Hip Thrust', { exact: true })).toBeVisible()

    await page.getByRole('tab', { name: 'Upper Body #1' }).click()
    await expect(page.getByRole('button', { name: /^Barbell Bench Press/ })).toBeVisible()
    await page.getByRole('tab', { name: 'Upper Body #2' }).click()
    await expect(page.getByText('Nothing logged yet')).toBeVisible()
    await page.getByRole('tab', { name: 'Misc' }).click()
    await expect(page.getByRole('button', { name: /^Dumbbell Skull Crusher/ })).toContainText('12 kg · 1 session')
  })

  test('the exercise chips are the path’s workouts, then the ones you built', async ({ page }) => {
    await openProgress(
      page,
      user({
        custom: [{ id: 1, title: 'Arms', exercises: ['BARBELL CURL'] }],
        sessions: [sessionLog('custom', 1, 1, MON + 10 * HOUR)],
        history: [lift('BARBELL CURL', MON + 10 * HOUR, 30, { program: 'custom', day: 1 })],
      }),
    )
    await expect(page.getByRole('tab')).toHaveText([...UL, 'Arms'])
    await page.getByRole('tab', { name: 'Arms' }).click()
    await expect(page.getByRole('button', { name: /^Barbell Curl/ })).toContainText('30 kg · 1 session')
  })

  // Back Squat over three weeks: 80 → 90 → 100 kg
  const squats = () => {
    const ts = [PREV_MON + 10 * HOUR, LAST_MON + 10 * HOUR, MON + 10 * HOUR]
    return user({
      week: 3,
      completed: { upperlower: { 1: [0], 2: [0], 3: [0] } },
      sessions: ts.map((t, i) => sessionLog('upperlower', i + 1, 0, t)),
      history: ts.map((t, i) => lift('BACK SQUAT', t, 80 + 10 * i, { week: i + 1 })),
    })
  }

  test('an exercise opens its progress — weight, best, chart and history — and an entry can be deleted', async ({ page }) => {
    await openProgress(page, squats())
    await expect(page.getByRole('button', { name: /^Back Squat/ })).toContainText('100 kg · 3 sessions · +20')
    await page.getByRole('button', { name: /^Back Squat/ }).click()
    await screenSettled(page)

    await expect(page.getByRole('heading', { name: 'Back Squat' })).toBeVisible()
    await expect(page.getByText('Upper / Lower · Quads, Glutes')).toBeVisible()
    await expect(page.getByText('Current weight')).toBeVisible()
    await expect(page.getByText('▲ +20 kg')).toBeVisible()
    await expect(page.getByText('Best 100 kg')).toBeVisible()
    await expect(page.getByRole('img', { name: 'Line chart, 3 points in kg' })).toBeVisible()

    const rows = page.locator('.swipe-row')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toContainText('Nov 23 · Week 3')
    await expect(rows.nth(0)).toContainText('100 kg')
    await expect(rows.nth(2)).toContainText('Nov 9 · Week 1')
    await expect(rows.nth(2)).toContainText('80 kg')

    // delete the latest entry: asks first
    await rows.nth(0).click()
    const sheet = topSheet(page)
    await expect(sheet.getByText('Delete this entry?')).toBeVisible()
    await expect(sheet.getByText('Back Squat · Nov 23 · 100 kg.', { exact: false })).toBeVisible()
    await sheet.getByRole('button', { name: 'Delete Entry' }).click()

    await expect(rows).toHaveCount(2)
    await expect(page.getByRole('img', { name: 'Line chart, 2 points in kg' })).toBeVisible()
    await expect(page.getByText('▲ +10 kg')).toBeVisible()
    await expect(page.getByText('Best 90 kg')).toBeVisible()
    const s = await saved(page)
    expect(s.history.map((h) => h.weight)).toEqual([80, 90])
    // only the lift: the workout it was logged in stays
    expect(s.sessions).toHaveLength(3)
  })

  // Pull-ups (a swap, so under Misc) over three weeks, with no weight: 6 → 8 → 10 reps
  const pullUps = (weights: (number | null)[] = [null, null, null], reps = [6, 8, 10]) => {
    const ts = [PREV_MON + 10 * HOUR, LAST_MON + 10 * HOUR, MON + 10 * HOUR]
    return user({
      week: 3,
      completed: { upperlower: { 1: [0], 2: [0], 3: [0] } },
      sessions: ts.map((t, i) => sessionLog('upperlower', i + 1, 0, t)),
      history: ts.map((t, i) => lift('PULL-UP', t, weights[i], { week: i + 1, reps: reps[i] })),
    })
  }
  const openPullUps = async (page: Page, state: Json) => {
    await openProgress(page, state)
    await page.getByRole('tab', { name: 'Misc' }).click()
    await page.getByRole('button', { name: /^Pull-Up/ }).click()
    await screenSettled(page)
  }

  test('an exercise without weight tracks its reps: a reps graph while they change, none once they stop', async ({ page }) => {
    await openProgress(page, pullUps())
    await page.getByRole('tab', { name: 'Misc' }).click()
    await expect(page.getByRole('button', { name: /^Pull-Up/ })).toContainText('10 reps · 3 sessions · +4')
    await page.getByRole('button', { name: /^Pull-Up/ }).click()
    await screenSettled(page)

    await expect(page.getByText('Current reps')).toBeVisible()
    await expect(page.getByText('▲ +4 reps')).toBeVisible()
    await expect(page.getByText('Best 10 reps')).toBeVisible()
    // reps only: no weight was ever set
    await expect(page.getByRole('img', { name: 'Line chart, 3 points in reps' })).toBeVisible()
    await expect(page.getByRole('img', { name: /in kg$/ })).toHaveCount(0)

    // delete the first entry: 8 and 10 still differ; then the latest: one session left, nothing to graph
    const rows = page.locator('.swipe-row')
    for (const i of [2, 0]) {
      await rows.nth(i).click()
      await topSheet(page).getByRole('button', { name: 'Delete Entry' }).click()
      await noSheet(page)
    }
    await expect(rows).toHaveCount(1)
    await expect(page.getByRole('img', { name: /^Line chart/ })).toHaveCount(0)
    await expect(page.getByText('One session so far', { exact: false })).toBeVisible()
  })

  test('an exercise with a weight and changing reps shows a graph of each', async ({ page }) => {
    // added weight in the last two sessions only: the weight graph has their two points
    await openPullUps(page, pullUps([null, 5, 10]))
    await expect(page.getByText('Current weight')).toBeVisible()
    await expect(page.getByText('▲ +5 kg')).toBeVisible()
    await expect(page.getByRole('img', { name: 'Line chart, 2 points in kg' })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Line chart, 3 points in reps' })).toBeVisible()
  })

  test('an exercise without weight and the same reps every session has no graph, and says why', async ({ page }) => {
    await openPullUps(page, pullUps([null, null, null], [8, 8, 8]))
    await expect(page.getByText('Current reps')).toBeVisible()
    await expect(page.getByRole('img', { name: /^Line chart/ })).toHaveCount(0)
    await expect(page.getByText('Same reps every session.', { exact: false })).toBeVisible()
  })

  test('an exercise with a weight and the same reps every session shows only the weight graph', async ({ page }) => {
    await openPullUps(page, pullUps([5, 7.5, 10], [8, 8, 8]))
    await expect(page.getByRole('img', { name: 'Line chart, 3 points in kg' })).toBeVisible()
    await expect(page.getByRole('img', { name: /in reps$/ })).toHaveCount(0)
  })

  test('back from an exercise returns to Progress on the Exercises tab, then Home', async ({ page }) => {
    await openProgress(page, squats())
    await page.getByRole('button', { name: /^Back Squat/ }).click()
    await screenSettled(page)
    await expect(page.getByRole('heading', { name: 'Back Squat' })).toBeVisible()

    await headerBack(page, 'Progress').click()
    await screenSettled(page)
    await expect(page.getByRole('button', { name: /^Back Squat/ })).toBeVisible()
    await headerBack(page, 'Back').click()
    await atHome(page)

    // the same with the browser's back
    await toProgress(page)
    await page.getByRole('button', { name: /^Back Squat/ }).click()
    await screenSettled(page)
    await expect(page.getByRole('heading', { name: 'Back Squat' })).toBeVisible()
    await page.goBack()
    await screenSettled(page)
    await expect(page.getByRole('button', { name: /^Back Squat/ })).toBeVisible()
    await page.goBack()
    await atHome(page)
  })
})

/* ----------------------------------------------------------------------------------------------- Settings */

test.describe('settings', () => {
  async function openSettings(page: Page, state: Json) {
    await openAt(page, WED, state)
    await settingsButton(page).click()
    await expect(topSheet(page).getByText('Settings', { exact: true })).toBeVisible()
    await settled(topSheet(page))
    return topSheet(page)
  }

  test('the gear opens Settings: unit, sound, path, week and weekly goal', async ({ page }) => {
    const sheet = await openSettings(page, user({ week: 3 }))
    await expect(sheet.getByRole('button', { name: 'Kilograms' })).toHaveAttribute('aria-pressed', 'true')
    await expect(sheet.getByRole('button', { name: 'Pounds' })).toHaveAttribute('aria-pressed', 'false')
    await expect(sheet.getByRole('switch', { name: 'Sound effects' })).toHaveAttribute('aria-checked', 'false')
    // keeping the screen on is opt-in
    await expect(sheet.getByRole('switch', { name: 'Keep screen on' })).toHaveAttribute('aria-checked', 'false')
    await expect(sheet.getByRole('button', { name: /Switch path/ })).toContainText('Upper / Lower')
    await expect(sheet.getByRole('button', { name: /Change week/ })).toContainText('Week 3')
    await expect(sheet.getByRole('button', { name: /Weekly goal/ })).toContainText('4 workouts')
  })

  test('with no path, Settings says None and has no week to change', async ({ page }) => {
    const sheet = await openSettings(page, user({ program: null, onboarded: true, weeklyGoal: 3 }))
    await expect(sheet.getByRole('button', { name: /Pick a path/ })).toContainText('None')
    await expect(sheet.getByRole('button', { name: /Change week/ })).toHaveCount(0)
    await expect(sheet.getByRole('button', { name: /Weekly goal/ })).toContainText('3 workouts')
    await expect(sheet.getByText('No program running: Home shows your own workouts.')).toBeVisible()
  })

  test('Pick a path (having none): the path, then its week, starts a new run of it; the goal stays', async ({ page }) => {
    // Full Body done long ago, up to week 2: a new run doesn't count those
    const sheet = await openSettings(
      page,
      user({ program: null, onboarded: true, weeklyGoal: 2, week: 5, completed: { fullbody: { 1: [0, 1, 2], 2: [0, 1, 2] } }, sessions: [sessionLog('fullbody', 2, 0, PREV_MON)] }),
    )
    await sheet.getByRole('button', { name: /Pick a path/ }).click()
    await screenSettled(page)
    await expect(page.getByRole('heading', { name: 'Pick a path' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Your own workouts/ })).toContainText('Current')
    await expect(page.getByRole('button', { name: 'Pick a path', exact: true })).toBeDisabled()
    await page.getByRole('button', { name: /Full Body/ }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByText('Which week are you on?')).toBeVisible()
    // Back goes to the paths; Cancel would leave it all as it was
    await headerBack(page, 'Back').click()
    await expect(page.getByRole('heading', { name: 'Pick a path' })).toBeVisible()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: '1', exact: true }).click()
    await page.getByRole('button', { name: 'Start week 1' }).click()
    await atHome(page)
    await expect(page.getByText('Week 1 workouts')).toBeVisible()
    await expect(page.getByText('0/3')).toBeVisible()
    const s = await saved(page)
    expect(s.program).toBe('fullbody')
    expect(s.week).toBe(1)
    expect(s.completed.fullbody).toEqual({})
    expect(s.cycleStart.fullbody).toBe(WED)
    expect(s.weeklyGoal).toBe(2)
    await expect(page.getByRole('img', { name: '0 of 2 workouts this calendar week' })).toBeVisible()
  })

  test('Switch path to no routine ends the program: Home shows your own workouts, the goal stays', async ({ page }) => {
    const sheet = await openSettings(page, user({ week: 3, weeklyGoal: 2, custom: [{ id: 7, title: 'Arms Day', exercises: ['EZ BAR CURL', 'HAMMER CURL'] }] }))
    await sheet.getByRole('button', { name: /Switch path/ }).click()
    await screenSettled(page)
    await page.getByRole('button', { name: /Your own workouts/ }).click()
    await page.getByRole('button', { name: 'End program' }).click()
    await atHome(page)
    await expect(page.getByText('Your workouts', { exact: true })).toBeVisible()
    await expect(workoutRow(page, 'Arms Day')).toBeVisible()
    await expect(page.getByText('Week 3 workouts')).toHaveCount(0)
    const s = await saved(page)
    expect(s.program).toBeNull()
    expect(s.weeklyGoal).toBe(2)
    // the streak goes on, on its own
    await expect(page.getByRole('group', { name: /week streak/ })).toBeVisible()
    await expect(page.getByRole('img', { name: '0 of 2 workouts this calendar week' })).toBeVisible()
  })

  test('the weekly goal is apart from the path: switching path keeps it', async ({ page }) => {
    // saved before the goal was its own (never set: it went with the path's 4)
    const sheet = await openSettings(page, user())
    await sheet.getByRole('button', { name: /Switch path/ }).click()
    await screenSettled(page)
    await page.getByRole('button', { name: /^5 days a week/ }).click()
    await page.getByRole('button', { name: 'Switch to Body Part Split' }).click()
    await atHome(page)
    await expect(page.getByText('0/5')).toBeVisible()
    expect((await saved(page)).weeklyGoal).toBe(4)
    await expect(page.getByRole('img', { name: '0 of 4 workouts this calendar week' })).toBeVisible()
  })

  test('kg ⇄ lb changes only what’s shown: weights are kept in kg', async ({ page }) => {
    const sheet = await openSettings(
      page,
      user({
        weights: { 'BACK SQUAT': 100, 'LEG EXTENSION': 42.5 },
        sessions: [sessionLog('upperlower', 1, 0, MON + 10 * HOUR)],
        completed: { upperlower: { 1: [0] } },
        history: [lift('BACK SQUAT', MON + 10 * HOUR, 100)],
      }),
    )
    await sheet.getByRole('button', { name: 'Pounds' }).click()
    await expect(sheet.getByRole('button', { name: 'Pounds' })).toHaveAttribute('aria-pressed', 'true')
    let s = await saved(page)
    expect(s.unit).toBe('lb')
    // nothing kept changes: only the setting itself is stamped for sync
    expect(s.weights).toEqual({ 'BACK SQUAT': 100, 'LEG EXTENSION': 42.5 })
    expect(s.history[0].weight).toBe(100)
    expect(s.sessions[0].volume).toBe(5000)
    expect(s._stamps).toEqual({ 'profile:unit': { at: expect.any(Number) } })

    // Progress shows pounds, to a tenth
    await page.keyboard.press('Escape')
    await noSheet(page)
    await toProgress(page)
    await expect(page.getByRole('button', { name: /^Back Squat/ })).toContainText('220.5 lb')
    await headerBack(page, 'Back').click()
    await atHome(page)

    // and back: kilograms, exactly as before
    await settingsButton(page).click()
    await tapIn(topSheet(page), 'Kilograms')
    await expect(topSheet(page).getByRole('button', { name: 'Kilograms' })).toHaveAttribute('aria-pressed', 'true')
    s = await saved(page)
    expect(s.unit).toBe('kg')
    expect(s.weights).toEqual({ 'BACK SQUAT': 100, 'LEG EXTENSION': 42.5 })
    expect(s.history[0].weight).toBe(100)
  })

  test('saved data from before, in pounds: its weights become kg once, and still show as the same pounds', async ({ page }) => {
    const sheet = await openSettings(
      page,
      user({
        unit: 'lb',
        weights: { 'BACK SQUAT': 225 },
        sessions: [sessionLog('upperlower', 1, 0, MON + 10 * HOUR, { volume: 5400, prs: [{ ex: 'BACK SQUAT', weight: 225, prev: 215 }] })],
        completed: { upperlower: { 1: [0] } },
        history: [lift('BACK SQUAT', MON + 10 * HOUR, 225)],
      }),
    )
    // the first thing kept writes the data in its new layout
    await sheet.getByRole('switch', { name: 'Sound effects' }).click()
    const s = await saved(page)
    expect(s.dataVersion).toBe(2)
    expect(s.weights['BACK SQUAT']).toBeCloseTo(102.0583, 4)
    expect(s.history[0].weight).toBeCloseTo(102.0583, 4)
    expect(s.sessions[0].volume).toBe(2449)
    expect(s.sessions[0].prs[0].weight).toBeCloseTo(102.0583, 4)
    expect(s.sessions[0].prs[0].prev).toBeCloseTo(97.5224, 4)

    // shown in pounds as it was — and a reload doesn't convert it again
    await page.reload()
    expect((await saved(page)).weights['BACK SQUAT']).toBeCloseTo(102.0583, 4)
    await toProgress(page)
    await expect(page.getByRole('button', { name: /^Back Squat/ })).toContainText('225 lb')
  })

  test('the sound switch turns sound effects on and off', async ({ page }) => {
    const sheet = await openSettings(page, user())
    const sound = sheet.getByRole('switch', { name: 'Sound effects' })
    await sound.click()
    await expect(sound).toHaveAttribute('aria-checked', 'true')
    expect((await saved(page)).sound).toBe(true)
    await sound.click()
    await expect(sound).toHaveAttribute('aria-checked', 'false')
    expect((await saved(page)).sound).toBe(false)
    // this phone's setting: not synced, so not stamped
    expect((await saved(page))._stamps).toEqual({})
  })

  test('the Keep screen on switch turns it on and off', async ({ page }) => {
    await stubWakeLock(page)
    const sheet = await openSettings(page, user())
    const keep = sheet.getByRole('switch', { name: 'Keep screen on' })
    await keep.click()
    await expect(keep).toHaveAttribute('aria-checked', 'true')
    expect((await saved(page)).keepAwake).toBe(true)
    await keep.click()
    await expect(keep).toHaveAttribute('aria-checked', 'false')
    expect((await saved(page)).keepAwake).toBe(false)
    // Settings alone holds no lock: only the workout screen does
    expect((await wake(page)).requests).toBe(0)
  })

  test('Weekly goal sets the streak’s workouts a week, apart from the path', async ({ page }) => {
    const sheet = await openSettings(page, user())
    // never set: the path's (Upper / Lower: 4)
    await expect(sheet.getByRole('button', { name: /Weekly goal/ })).toContainText('4 workouts')
    await sheet.getByRole('button', { name: /Weekly goal/ }).click()
    await screenSettled(page)
    await expect(page.getByRole('button', { name: '4 a week' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: 'Pick a different goal' })).toBeDisabled()
    await page.getByRole('button', { name: '2 a week' }).click()
    await page.getByRole('button', { name: 'Set goal to 2 a week' }).click()
    await atHome(page)
    expect((await saved(page)).weeklyGoal).toBe(2)
    // the streak's ring counts to 2; the week's still to the path's 4
    await expect(page.getByRole('img', { name: '0 of 2 workouts this calendar week' })).toBeVisible()
    await expect(page.getByText('0/4')).toBeVisible()
    expect((await saved(page)).program).toBe('upperlower')
  })

  test('Change week switches to the week you pick', async ({ page }) => {
    const sheet = await openSettings(page, user())
    await sheet.getByRole('button', { name: /Change week/ }).click()
    await screenSettled(page)
    await expect(page.getByText('Which week are you on?')).toBeVisible()
    await expect(page.getByRole('button', { name: '1', exact: true })).toHaveAttribute('aria-pressed', 'true')

    await page.getByRole('button', { name: '3', exact: true }).click()
    await expect(page.getByRole('button', { name: '3', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Switch to week 3' }).click()
    await atHome(page)
    await expect(page.getByText('Week 3', { exact: true })).toBeVisible()
    expect(await week(page)).toBe(3)
  })

  test('Cancel (or the browser’s back) leaves the week as it was', async ({ page }) => {
    const sheet = await openSettings(page, user())
    await sheet.getByRole('button', { name: /Change week/ }).click()
    await screenSettled(page)
    await page.getByRole('button', { name: '5', exact: true }).click()
    await headerBack(page, 'Cancel').click()
    await atHome(page)
    await expect(page.getByText('Week 1', { exact: true })).toBeVisible()

    await settingsButton(page).click()
    await tapIn(topSheet(page), /Change week/)
    await screenSettled(page)
    await page.getByRole('button', { name: '6', exact: true }).click()
    await page.goBack()
    await atHome(page)
    await expect(page.getByText('Week 1', { exact: true })).toBeVisible()
    expect(await week(page)).toBe(1)
  })

  test('Switch path switches the routine and keeps your week', async ({ page }) => {
    const sheet = await openSettings(page, user({ week: 3 }))
    await sheet.getByRole('button', { name: /Switch path/ }).click()
    await screenSettled(page)
    await expect(page.getByText('Switch your path')).toBeVisible()
    await expect(page.getByText('continues at week 3', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: /Upper \/ Lower/ })).toContainText('Current')
    await expect(page.getByRole('button', { name: 'Pick a different path' })).toBeDisabled()

    await page.getByRole('button', { name: /^3 days a week/ }).click()
    await page.getByRole('button', { name: 'Switch to Full Body' }).click()
    await atHome(page)
    await expect(page.getByText('Week 3', { exact: true })).toBeVisible()
    await expect(page.getByText('0/3')).toBeVisible()
    for (const w of ['Full Body #1', 'Full Body #2', 'Full Body #3']) await expect(page.getByText(w, { exact: true })).toBeVisible()
    const s = await saved(page)
    expect(s.program).toBe('fullbody')
    expect(s.week).toBe(3)
  })

  test('Cancel leaves the path as it was', async ({ page }) => {
    const sheet = await openSettings(page, user())
    await sheet.getByRole('button', { name: /Switch path/ }).click()
    await screenSettled(page)
    await page.getByRole('button', { name: /^5 days a week/ }).click()
    await expect(page.getByRole('button', { name: 'Switch to Body Part Split' })).toBeEnabled()
    await headerBack(page, 'Cancel').click()
    await atHome(page)
    await expect(page.getByText('Lower Body #1', { exact: true })).toBeVisible()
    expect((await saved(page)).program).toBe('upperlower')
  })

})

/* ------------------------------------------------------------------------------------------ Streak (Home) */

test.describe('streak on home', () => {
  // the streak's own card beside the week's: its label says the streak's weeks and where this calendar week stands
  const streakCard = (page: Page) => page.getByRole('group', { name: /week streak/ })

  test('with nothing done yet, the line says how many workouts light the streak', async ({ page }) => {
    await openAt(page, WED, user())
    await expect(streakCard(page)).toHaveAttribute('aria-label', '0 week streak, 4 more before Monday')
  })

  test('one workout short, it says one more', async ({ page }) => {
    await openAt(page, WED, user({ completed: { upperlower: { 1: [0, 1, 2] } }, sessions: thisWeek(1, 3) }))
    await expect(streakCard(page)).toHaveAttribute('aria-label', '0 week streak, 1 more before Monday')
  })

  test('full calendar weeks in a row make a streak; mid-week it isn’t in danger yet', async ({ page }) => {
    await openAt(page, WED, user({ week: 3, completed: { upperlower: { 1: [0, 1, 2, 3], 2: [0, 1, 2, 3] } }, sessions: [...fullWeek(PREV_MON, 1), ...fullWeek(LAST_MON, 2)] }))
    await expect(streakCard(page)).toHaveAttribute('aria-label', '2 week streak, 4 more before Monday')
    // four to do with five days left: still doable
    await expect(page.getByText('Streak in danger')).toHaveCount(0)
  })

  test('the streak goes by calendar weeks: a program week that started on the weekend counts there', async ({ page }) => {
    // week 3 done Sat, Sun (last calendar week), Mon, Tue (this one): the week is complete, this calendar week isn't
    const week3 = [-2, -1, 0, 1].map((d, i) => sessionLog('upperlower', 3, i, MON + d * DAY + 9 * HOUR))
    await openAt(page, WED, user({ week: 3, completed: { upperlower: { 1: [0, 1, 2, 3], 2: [0, 1, 2, 3], 3: [0, 1, 2, 3] } }, sessions: [...fullWeek(PREV_MON, 1), ...fullWeek(LAST_MON, 2), ...week3] }))
    await expect(page.getByText('Week 3 complete')).toBeVisible()
    await expect(streakCard(page)).toHaveAttribute('aria-label', '2 week streak, 2 more before Monday')
  })

  test('a full week now adds to a running streak', async ({ page }) => {
    await openAt(page, WED, user({ week: 3, completed: { upperlower: { 1: [0, 1, 2, 3], 2: [0, 1, 2, 3], 3: [0, 1, 2, 3] } }, sessions: [...fullWeek(PREV_MON, 1), ...fullWeek(LAST_MON, 2), ...thisWeek(3)] }))
    await expect(streakCard(page)).toHaveAttribute('aria-label', '3 week streak, lit this week')
  })

  test('a frozen week doesn’t break the streak', async ({ page }) => {
    // full the week before last, nothing last week — but it was frozen
    await openAt(page, WED, user({ week: 2, completed: { upperlower: { 1: [0, 1, 2, 3] } }, sessions: fullWeek(PREV_MON, 1), freezes: [LAST_MON] }))
    await expect(streakCard(page)).toHaveAttribute('aria-label', '1 week streak, 4 more before Monday')
  })

  // two full weeks, then nothing this week, on Saturday: four to do in two days can't be done
  const inDanger = (patch: Json = {}) =>
    user({ week: 3, completed: { upperlower: { 1: [0, 1, 2, 3], 2: [0, 1, 2, 3] } }, sessions: [...fullWeek(PREV_MON, 1), ...fullWeek(LAST_MON, 2)], ...patch })

  test('a streak that can’t be kept this week shows the danger nudge', async ({ page }) => {
    await openAt(page, SAT, inDanger())
    await expect(page.getByText('Streak in danger')).toBeVisible()
    // Saturday noon → Monday 00:00
    await expect(page.getByText('36:00:00 to complete 4 workouts')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Freeze it' })).toBeVisible()
  })

  test('two workouts in two days can still be done: no danger', async ({ page }) => {
    const twoDone = [sessionLog('upperlower', 3, 0, MON + 9 * HOUR), sessionLog('upperlower', 3, 1, MON + DAY + 9 * HOUR)]
    await openAt(page, SAT, inDanger({ sessions: [...fullWeek(PREV_MON, 1), ...fullWeek(LAST_MON, 2), ...twoDone], completed: { upperlower: { 1: [0, 1, 2, 3], 2: [0, 1, 2, 3], 3: [0, 1] } } }))
    await expect(streakCard(page)).toHaveAttribute('aria-label', '2 week streak, 2 more before Monday')
    await expect(page.getByText('Streak in danger')).toHaveCount(0)
  })

  test('freezing the week: the steps, “He approved”, the freeze splash, and the freeze is kept', async ({ page }) => {
    await openAt(page, SAT, inDanger())
    await page.getByRole('button', { name: 'Freeze it' }).click()
    const sheet = topSheet(page)
    await expect(sheet.getByText('To use a streak freeze:')).toBeVisible()
    // the steps tick off (and back)
    const call = sheet.getByRole('button', { name: /Call Avishay/ })
    await tapIn(sheet, /Call Avishay/)
    await expect(call).toHaveAttribute('aria-pressed', 'true')
    await tapIn(sheet, /Call Avishay/)
    await expect(call).toHaveAttribute('aria-pressed', 'false')
    for (const step of [/Call Avishay/, /I fucking love/, /Can I use a streak freeze/]) await tapIn(sheet, step)

    await tapIn(sheet, 'He approved')
    const splash = page.getByRole('status', { name: '2 week streak, frozen this week' })
    await expect(splash).toBeVisible()
    expect((await saved(page)).freezes).toEqual([MON])
    // a tap skips it
    await splash.click()
    await expect(splash).toHaveCount(0)

    await expect(streakCard(page)).toHaveAttribute('aria-label', '2 week streak, frozen this week')
    await expect(page.getByText('Streak in danger')).toHaveCount(0)

    // kept across a relaunch
    await page.reload()
    await expect(streakCard(page)).toHaveAttribute('aria-label', '2 week streak, frozen this week')
    await expect(page.getByText('Streak in danger')).toHaveCount(0)
  })

  test('“I’ll do that later” keeps the nudge and freezes nothing', async ({ page }) => {
    await openAt(page, SAT, inDanger())
    await page.getByRole('button', { name: 'Freeze it' }).click()
    await tapIn(topSheet(page), /do that later/)
    await noSheet(page)
    await expect(page.getByText('Streak in danger')).toBeVisible()
    expect((await saved(page)).freezes).toEqual([])
  })

  test('a redo counts for the streak but not for the program week', async ({ page }) => {
    // Lower Body #1 three times and Upper Body #1 once, all this calendar week
    const done = [0, 0, 1, 0].map((d, i) => sessionLog('upperlower', 1, d, MON + 8 * HOUR + i * 6 * HOUR))
    await openAt(page, WED, user({ completed: { upperlower: { 1: [0, 1] } }, sessions: done }))
    await expect(page.getByText('2/4')).toBeVisible()
    await expect(page.getByText('Week 1', { exact: true })).toBeVisible()
    await expect(streakCard(page)).toHaveAttribute('aria-label', '1 week streak, lit this week')
  })

  test('the week’s list is the program week: what was done last calendar week is still on it, ticked', async ({ page }) => {
    // week 2: Lower Body #1 done last Friday, Upper Body #1 this Monday
    const done = [sessionLog('upperlower', 2, 0, MON - 3 * DAY + 9 * HOUR), sessionLog('upperlower', 2, 1, MON + 9 * HOUR)]
    await openAt(page, WED, user({ week: 2, completed: { upperlower: { 2: [0, 1] } }, sessions: done }))
    await expect(page.getByText('Week 2 workouts')).toBeVisible()
    await expect(page.getByText('2/4')).toBeVisible()
    await expect(page.locator('.swipe-row')).toHaveCount(4)
    await expect(page.getByText('Fri, Nov 20', { exact: false })).toBeVisible()
    await expect(page.getByText('Mon, Nov 23', { exact: false })).toBeVisible()
    // the streak only counts this calendar week's one
    await expect(streakCard(page)).toHaveAttribute('aria-label', '0 week streak, 3 more before Monday')
  })

  test('no nudge to move on: a week ends when its workouts are done, however long it takes', async ({ page }) => {
    // the first workout of week 1 was 8 days ago, and the week isn't finished
    await openAt(page, WED, user({ completed: { upperlower: { 1: [0] } }, sessions: [sessionLog('upperlower', 1, 0, LAST_MON + DAY + 10 * HOUR)] }))
    await expect(page.getByText('1/4')).toBeVisible()
    await expect(page.getByText(/days on week/)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Week 2', exact: true })).toHaveCount(0)
  })

  test('a complete week offers “Start Week 2”', async ({ page }) => {
    await openAt(page, WED, user({ completed: { upperlower: { 1: [0, 1, 2, 3] } }, sessions: thisWeek(1) }))
    await expect(page.getByText('Week 1 complete')).toBeVisible()
    await expect(page.getByText('4/4')).toBeVisible()
    await expect(streakCard(page)).toHaveAttribute('aria-label', '1 week streak, lit this week')

    await page.getByRole('button', { name: 'Start Week 2' }).click()
    await expect(page.getByText('Week 2', { exact: true })).toBeVisible()
    await expect(page.getByText('0/4')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start Week 2' })).toHaveCount(0)
    expect(await week(page)).toBe(2)
  })

  // week 8 done: four workouts this week
  const lastWeekDone = () => user({ week: 8, completed: { upperlower: { 8: [0, 1, 2, 3] } }, sessions: thisWeek(8) })

  test('the last week complete: Program complete, and Repeat week 8 starts week 8 over', async ({ page }) => {
    await openAt(page, WED, lastWeekDone())
    await expect(page.getByText('Program complete')).toBeVisible()
    await expect(page.getByRole('button', { name: /Start Week/ })).toHaveCount(0)

    await page.getByRole('button', { name: 'Repeat week 8' }).click()
    await expect(page.getByText('Week 8', { exact: true })).toBeVisible()
    await expect(page.getByText('0/4')).toBeVisible()
    const s = await saved(page)
    expect(s.week).toBe(8)
    expect(s.completed.upperlower).toEqual({ 8: [] })
    expect(s.cycleStart.upperlower).toBe(WED)
    // the history stays
    expect(s.sessions).toHaveLength(4)
  })

  test('the last week complete: End program asks first, then Home has no path — just your own workouts', async ({ page }) => {
    await openAt(page, WED, user({ ...lastWeekDone(), weeklyGoal: 3 }))
    await page.getByRole('button', { name: 'End program' }).click()
    const ask = topSheet(page)
    await expect(ask.getByText('End Upper / Lower?')).toBeVisible()
    // Cancel: still on it
    await tapIn(ask, 'Cancel')
    await noSheet(page)
    await expect(page.getByText('Program complete')).toBeVisible()
    expect((await saved(page)).program).toBe('upperlower')

    await page.getByRole('button', { name: 'End program' }).click()
    await tapIn(topSheet(page), 'End Program')
    await noSheet(page)
    await expect(page.getByText('Program complete')).toHaveCount(0)
    await expect(page.getByText('Week 8 workouts')).toHaveCount(0)
    // nothing built yet: how to make one
    await expect(page.getByText('Create your own workouts')).toBeVisible()
    // this week's four still light the streak, at the goal of 3
    await expect(page.getByRole('group', { name: /week streak/ })).toHaveAttribute('aria-label', '1 week streak, lit this week')
    // the week lit: the ring has made way for the flame by the number
    await expect(page.locator('.streak-title')).toHaveText('Week Streak')
    await expect(page.locator('.streak-badge-flame')).toHaveCSS('opacity', '1')
    await expect(page.locator('.streak-badge-ring')).toHaveCount(0)
    const s = await saved(page)
    expect(s.program).toBeNull()
    expect(s.weeklyGoal).toBe(3)
    // the history stays
    expect(s.sessions).toHaveLength(4)

    // Settings says so
    await settingsButton(page).click()
    await expect(topSheet(page).getByRole('button', { name: /Pick a path/ })).toContainText('None')
  })
})
