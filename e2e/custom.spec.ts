import type { Locator, Page } from '@playwright/test'
import { drag, expect, type Json, live, noSheet, open, saved, savedSession, screenSettled, settled, sheets, shows, step, swipe, tapIn, tapWheel, test, toAllWorkouts, topSheet, user, workoutRow } from './fixtures'

/*
 * Workouts of your own: All workouts → Add your own workout opens a new, empty one in the workout drawer, ready to
 * edit — pick its exercises (the picker stays up), name it, set their sets and reps — and it's listed under
 * "Your workouts", to start like any other. Also the picker's Push / Pull / Upper / Lower row.
 * There's no program behind one: a swap puts the alternative in the exercise's place, and nothing in it is marked
 * as a change (the last part of this file).
 */

/* ------------------------------------------------------------------ helpers */

const drawer = (page: Page) => sheets(page).filter({ has: page.getByRole('button', { name: /^(Edit|Cancel editing)$/ }) })
const picker = (page: Page) => sheets(page).filter({ hasText: /Modify exercises/ })
const nameField = (sheet: Locator) => sheet.getByRole('textbox', { name: 'Workout name' })
const rowNames = (sheet: Locator) =>
  sheet.getByRole('button', { name: /^Reorder / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!.replace(/^Reorder /, '')))
const sheetRow = (sheet: Locator, name: string) => sheet.locator('.reorder-row').filter({ has: sheet.page().getByRole('button', { name: `Reorder ${name}`, exact: true }) })
/** the workouts of your own that are saved (a draft's aren't, until its Done) */
const custom = async (page: Page) => ((await saved(page)).custom ?? []) as { id: number; title: string; exercises: string[] }[]
/** the workouts of your own the screen knows of, a draft's included */
const shownCustom = async (page: Page) => ((await live(page)).custom ?? []) as { id: number; title: string; exercises: string[] }[]

/** a workout you built, as the app saves it */
const ARMS = { id: 7, title: 'Arms Day', exercises: ['EZ BAR CURL', 'DUMBBELL SKULL CRUSHER'] }
/** four exercises a workout of your own gets at 3 sets each, with 1–2 minutes of rest */
const FOUR = [...ARMS.exercises, 'CRUNCH', 'LEG EXTENSION']
/** squats (3 sets, 3–4 minutes of rest) and leg extensions (3 sets, 1–2 minutes): 16 minutes, which reads "~15 min" */
const LEGS = { id: 7, title: 'Leg Day', exercises: ['BACK SQUAT', 'LEG EXTENSION'] }
/** its curls at 4 sets instead of the 3 they come with: kept, so simply how the workout is */
const FOUR_SETS = { 'custom|7|EZ BAR CURL': { sets: { plan: 3, value: 4 } } }

/** is something shown in a colour that marks a change: blue (a swap), violet (an addition), lime (changed numbers)? */
const marked = (l: Locator) =>
  l.evaluate((el) => {
    const probe = (v: string) => {
      const s = document.createElement('span')
      s.style.color = `var(${v})`
      document.body.appendChild(s)
      const c = getComputedStyle(s).color
      s.remove()
      return c
    }
    const c = getComputedStyle(el).color
    return c === probe('--swap') ? 'swap' : c === probe('--added') ? 'added' : c === probe('--accent') ? 'lime' : 'plain'
  })
/** a drawer row's content showing `name` (right after a swap, the old name is still rolling out of the same row) */
const rowMain = (sheet: Locator, name: string) => sheetRow(sheet, name).locator('.row-main').filter({ has: sheet.page().getByText(name, { exact: true }) })
/** its name, and the line of numbers under it */
const rowTitle = (sheet: Locator, name: string) => rowMain(sheet, name).locator('.row-title')
const rowNumbers = (sheet: Locator, name: string) => rowMain(sheet, name).locator('.row-sub')
const resetAll = (sheet: Locator) => sheet.getByRole('button', { name: 'Reset All Changes' })

/** All workouts → Arms Day's drawer → Edit */
async function editArms(page: Page, state: Json) {
  await allWorkouts(page, state)
  await workoutRow(page, 'Arms Day').click()
  const sheet = drawer(page)
  await expect(nameField(sheet)).toHaveValue('Arms Day')
  await settled(sheet)
  await tapIn(sheet, 'Edit')
  await expect(sheet.getByRole('button', { name: 'Cancel editing' })).toBeVisible()
  await settled(sheet)
  return sheet
}

/** swap a row of the drawer for one of its alternatives; resolves once the row shows it */
async function swapRow(sheet: Locator, name: string, alt: string) {
  const page = sheet.page()
  await rowAction(sheet, name, `Swap ${name} for an alternative`)
  const swap = sheets(page).filter({ hasText: `Swap ${name}` })
  await tapIn(swap, new RegExp(`^${alt}`))
  await expect(sheetRow(sheet, alt)).toBeVisible()
}

/** Home → start Arms Day → past its warm-up, on its first exercise */
async function startArms(page: Page, state: Json) {
  await open(page, state)
  await workoutRow(page, 'Arms Day').click()
  await screenSettled(page)
  await page.getByRole('button', { name: 'Skip the warm-up' }).click()
  await expect(page.getByRole('button', { name: 'Swap or skip this exercise' })).toBeVisible()
}
/** the running workout's overview drawer, opened and in edit mode */
async function editOverview(page: Page) {
  await page.getByRole('button', { name: 'Workout overview' }).click()
  const sheet = drawer(page)
  await expect(sheet.getByRole('button', { name: 'Finish Workout Now' })).toBeVisible()
  await settled(sheet)
  await tapIn(sheet, 'Edit')
  await expect(sheet.getByRole('button', { name: 'Cancel editing' })).toBeVisible()
  await settled(sheet)
  return sheet
}
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

async function allWorkouts(page: Page, state: Json = user()) {
  await open(page, state)
  await toAllWorkouts(page)
}

/** All workouts → Add your own workout: resolves to the drawer, open on the new workout */
async function addOwn(page: Page) {
  const add = page.getByRole('button', { name: 'Add your own workout' })
  await add.scrollIntoViewIfNeeded()
  await add.click()
  const sheet = drawer(page)
  await expect(nameField(sheet)).toHaveValue('My Workout')
  await settled(sheet)
  return sheet
}

/** in the open picker: search, and tap the exercise */
async function pick(page: Page, query: string, name: string) {
  const p = picker(page)
  // once it has settled: just as a sheet comes to rest, Silk sends a focus in it back to the text field focused before
  // (the drawer's name), so typing then would rename the workout
  await settled(p)
  await p.getByRole('searchbox', { name: 'Search exercises' }).fill(query)
  await p.getByRole('button', { name: `Add ${name}`, exact: true }).click()
  // it shows as added, and stays tappable (to take it out again)
  await expect(p.getByRole('button', { name: `Remove ${name}`, exact: true })).toHaveAttribute('aria-pressed', 'true')
}

/** While editing, a row's actions are behind a swipe: drag it open with the mouse, then tap the action. */
async function rowAction(sheet: Locator, name: string, action: string) {
  const page = sheet.page()
  const row = sheetRow(sheet, name).locator('.swipe-scroll')
  await settled(sheet)
  const box = (await row.boundingBox())!
  await drag(page, { x: box.x + box.width * 0.7, y: box.y + box.height / 2 }, { x: box.x + box.width * 0.7 - 180, y: box.y + box.height / 2 }, 12)
  const button = sheet.getByRole('button', { name: action, exact: true })
  await expect.poll(async () => (await button.boundingBox())?.x ?? -1).toBeGreaterThan(box.x)
  await tapIn(sheet, action)
}

/* ------------------------------------------------------------------ the picker's kinds of workout */

test.describe('the exercise picker', () => {
  test('a row of Push / Pull / Upper / Lower over the body parts narrows the list, and the two combine', async ({ page }) => {
    await allWorkouts(page)
    const sheet = await addOwn(page)
    await sheet.locator('.workout-empty').getByRole('button', { name: 'Add Exercises' }).click()
    const p = picker(page)
    const kind = p.getByRole('tablist', { name: 'Kind of workout' })
    const part = p.getByRole('tablist', { name: 'Body part' })
    await expect(kind.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true')
    const shown = (name: string) => p.getByRole('button', { name: `Add ${name}`, exact: true })

    await kind.getByRole('tab', { name: 'Push' }).click()
    await expect(shown('Barbell Bench Press')).toBeVisible()
    await expect(shown('Lat Pulldown')).toHaveCount(0)
    await kind.getByRole('tab', { name: 'Pull' }).click()
    await expect(shown('Lat Pulldown')).toBeVisible()
    await expect(shown('Barbell Bench Press')).toHaveCount(0)
    // an exercise is both: a squat is push and lower
    await kind.getByRole('tab', { name: 'Lower' }).click()
    await expect(shown('Back Squat')).toBeVisible()
    await expect(shown('Lat Pulldown')).toHaveCount(0)
    await kind.getByRole('tab', { name: 'Push' }).click()
    await expect(shown('Back Squat')).toBeVisible()
    // the body parts with nothing of that kind leave the row below (no lower chest exercises) …
    const parts = () => part.getByRole('tab').allInnerTexts()
    await kind.getByRole('tab', { name: 'Lower' }).click()
    await expect.poll(parts).toEqual(['All', 'Back', 'Legs'])
    await expect(part.locator('.chip-tab.leaving')).toHaveCount(0)
    // … and come back with a kind that has them
    await kind.getByRole('tab', { name: 'Upper' }).click()
    await expect.poll(parts).toEqual(['All', 'Chest', 'Back', 'Shoulders', 'Arms'])
    await kind.getByRole('tab', { name: 'All' }).click()
    await expect.poll(parts).toEqual(['All', 'Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'])

    // the body part you'd chosen going away takes you back to All
    await part.getByRole('tab', { name: 'Chest' }).click()
    await expect(shown('Lat Pulldown')).toHaveCount(0)
    await kind.getByRole('tab', { name: 'Lower' }).click()
    await expect(part.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true')
    await expect(shown('Back Squat')).toBeVisible()
  })
})

/* ------------------------------------------------------------------ building one */

test.describe('your own workout', () => {
  test('All workouts ends with Add your own workout: an empty workout opens in the drawer, ready to edit', async ({ page }) => {
    await allWorkouts(page)
    const sheet = await addOwn(page)
    await expect(sheet.getByRole('button', { name: 'Cancel editing' })).toBeVisible()
    await expect(sheet.getByText('No exercises yet')).toBeVisible()
    await expect(sheet.locator('.workout-sheet-sub')).toHaveText('')
    // nothing to modify or keep yet: no Modify / Done (they come with the first exercise)
    await expect(sheet.getByRole('button', { name: 'Modify', exact: true })).toHaveCount(0)
    await expect(sheet.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0)
    // a new workout is a draft: nothing is kept until its Done
    expect(await custom(page)).toEqual([])

    // Cancel: there's nothing to go back to — the drawer goes, and so does the empty workout (once it has gone)
    await sheet.getByRole('button', { name: 'Cancel editing' }).click()
    await noSheet(page)
    await expect.poll(() => shownCustom(page)).toEqual([])
    expect(await custom(page)).toEqual([])
    await expect(page.getByText('Your workouts', { exact: true })).toHaveCount(0)

    // closing it some other way doesn't keep it either
    await addOwn(page)
    await page.keyboard.press('Escape')
    await noSheet(page)
    await expect.poll(() => shownCustom(page)).toEqual([])
    expect(await custom(page)).toEqual([])
  })

  test('pick several exercises (the picker stays up), name it, Done — and it’s listed under Your workouts', async ({ page }) => {
    await allWorkouts(page)
    const sheet = await addOwn(page)
    await sheet.locator('.workout-empty').getByRole('button', { name: 'Add Exercises' }).click()
    await expect(picker(page).getByText('Tap each one you want. Drag them into place after.')).toBeVisible()
    await pick(page, 'bench press', 'Barbell Bench Press')
    await pick(page, 'lat pulldown', 'Lat Pulldown')
    // tapping one that's in takes it out again
    await pick(page, 'hammer', 'Hammer Curl')
    const names = async () => (await shownCustom(page))[0]?.exercises
    await expect.poll(names).toEqual(['BARBELL BENCH PRESS', 'LAT PULLDOWN', 'HAMMER CURL'])
    await picker(page).getByRole('button', { name: 'Remove Hammer Curl', exact: true }).click()
    await expect(picker(page).getByRole('button', { name: 'Add Hammer Curl', exact: true })).toBeEnabled()
    await expect.poll(names).toEqual(['BARBELL BENCH PRESS', 'LAT PULLDOWN'])
    // still a draft: nothing kept yet
    expect(await custom(page)).toEqual([])
    await page.keyboard.press('Escape')
    await expect(picker(page)).toHaveCount(0)
    await expect.poll(() => rowNames(sheet)).toEqual(['Barbell Bench Press', 'Lat Pulldown'])
    await expect(sheet.getByText('No exercises yet')).toHaveCount(0)

    await nameField(sheet).fill('Push Pull')
    await tapIn(sheet, 'Done')
    await expect(nameField(sheet)).toHaveAttribute('readonly', '')
    await expect(sheet.getByRole('button', { name: 'Start Workout' })).toBeEnabled()
    await expect(sheet.getByText('Your workout · 2 exercises · ~')).toBeVisible()
    expect(await custom(page)).toMatchObject([{ title: 'Push Pull', exercises: ['BARBELL BENCH PRESS', 'LAT PULLDOWN'] }])

    await page.keyboard.press('Escape')
    await noSheet(page)
    await expect(page.getByText('Your workouts', { exact: true })).toBeVisible()
    await expect(workoutRow(page, 'Push Pull')).toContainText('2 exercises · ~')
  })

  test('closing a new workout with something in it asks first; Discard throws it away', async ({ page }) => {
    await allWorkouts(page)
    const sheet = await addOwn(page)
    await sheet.locator('.workout-empty').getByRole('button', { name: 'Add Exercises' }).click()
    await pick(page, 'hammer', 'Hammer Curl')
    await page.keyboard.press('Escape')
    await expect.poll(() => rowNames(sheet)).toEqual(['Hammer Curl'])

    await page.keyboard.press('Escape')
    const ask = sheets(page).filter({ hasText: 'Keep your changes?' })
    await expect(ask.getByText('Save what you changed in My Workout, or discard it.')).toBeVisible()
    await tapIn(ask, 'Discard Changes')
    await noSheet(page)
    await expect.poll(() => custom(page)).toEqual([])
  })
})

test.describe('a new workout is a draft', () => {
  test('a reload while making one keeps nothing', async ({ page }) => {
    await allWorkouts(page)
    const sheet = await addOwn(page)
    await sheet.locator('.workout-empty').getByRole('button', { name: 'Add Exercises' }).click()
    await pick(page, 'hammer', 'Hammer Curl')
    await page.keyboard.press('Escape')
    await expect.poll(() => rowNames(sheet)).toEqual(['Hammer Curl'])
    await nameField(sheet).fill('Arms')

    await page.reload()
    expect(await custom(page)).toEqual([])
    await expect(page.getByText('Your workouts', { exact: true })).toHaveCount(0)
  })

  test('a copy is kept only once its drawer keeps it: a reload before that keeps nothing', async ({ page }) => {
    await allWorkouts(page)
    const row = workoutRow(page, 'Upper Body #1').first()
    await swipe(page, row, -130)
    await row.getByRole('button', { name: 'Copy Upper Body #1 as a workout of your own' }).click()
    await expect(nameField(drawer(page))).toHaveValue('Copy of Upper Body #1')
    expect(await custom(page)).toEqual([])
    expect((await saved(page)).tweaks ?? {}).toEqual({})

    await page.reload()
    expect(await custom(page)).toEqual([])
    expect((await saved(page)).tweaks ?? {}).toEqual({})
  })
})

/* ------------------------------------------------------------------ copying a routine's workout */

test.describe('copying a workout', () => {
  test('swipe a routine’s workout for Copy: a new workout of your own, “Copy of …”, with its exercises as you do them', async ({ page }) => {
    // Lower Body #1 with an addition and a pinned swap, and its back squat at 4 sets
    await allWorkouts(
      page,
      user({ routines: { 'upperlower|0': { added: ['CABLE CURL'] } }, pins: { 'upperlower|0|BACK SQUAT': 'HACK SQUAT' }, tweaks: { 'upperlower|0|HACK SQUAT': { sets: { plan: 3, value: 4 } } } }),
    )
    const row = workoutRow(page, 'Lower Body #1').first()
    await swipe(page, row, -130)
    await row.getByRole('button', { name: 'Copy Lower Body #1 as a workout of your own' }).click()
    const sheet = drawer(page)
    await expect(nameField(sheet)).toHaveValue('Copy of Lower Body #1')
    await expect(sheet.getByRole('button', { name: 'Cancel editing' })).toBeVisible()
    await expect.poll(() => rowNames(sheet)).toEqual(['Hack Squat', 'Romanian Deadlift', 'Barbell Hip Thrust', 'Leg Extension', 'Lying Leg Curl', 'Machine Seated Hip Abduction', 'Crunch', 'Cable Curl'])
    await expect(sheetRow(sheet, 'Hack Squat')).toContainText('4 × ')
    // the routine's own workout isn't touched
    expect((await saved(page)).routines['upperlower|0']).toEqual({ added: ['CABLE CURL'] })

    // a draft like any new workout: closing asks, and Save keeps it
    await page.keyboard.press('Escape')
    const ask = sheets(page).filter({ hasText: 'Keep your changes?' })
    await tapIn(ask, 'Save Changes')
    await noSheet(page)
    expect(await custom(page)).toMatchObject([{ title: 'Copy of Lower Body #1' }])
    await expect(workoutRow(page, 'Copy of Lower Body #1')).toContainText('8 exercises')
  })

  test('Cancel throws the copy away', async ({ page }) => {
    await allWorkouts(page)
    const row = workoutRow(page, 'Upper Body #1').first()
    await swipe(page, row, -130)
    await row.getByRole('button', { name: 'Copy Upper Body #1 as a workout of your own' }).click()
    const sheet = drawer(page)
    await expect(nameField(sheet)).toHaveValue('Copy of Upper Body #1')
    await sheet.getByRole('button', { name: 'Cancel editing' }).click()
    await noSheet(page)
    await expect.poll(() => custom(page)).toEqual([])
  })
})

/* ------------------------------------------------------------------ using one */

test.describe('a workout of your own', () => {
  test('Your workouts come first in All workouts, above the week and the routines', async ({ page }) => {
    await allWorkouts(page, user({ custom: [ARMS] }))
    const headers = await page.locator('.list-header').allInnerTexts()
    expect(headers[0].toLowerCase()).toBe('your workouts')
    expect(headers[1].toLowerCase()).toBe('your path · upper / lower')
  })

  test('Home lists it after this week’s workouts, to start from there too', async ({ page }) => {
    await open(page, user({ custom: [ARMS] }))
    const titles = await page.locator('.list .cell-title').allInnerTexts()
    expect(titles).toEqual(['Lower Body #1', 'Upper Body #1', 'Lower Body #2', 'Upper Body #2', 'Arms Day'])
    await expect(workoutRow(page, 'Arms Day')).toContainText('2 exercises · ~')
    await workoutRow(page, 'Arms Day').click()
    await screenSettled(page)
    await expect.poll(() => savedSession(page)).toMatchObject({ program: 'custom', day: 7 })
  })

  test('on Home it has no Delete — only its exercises (deleting is All workouts’)', async ({ page }) => {
    await open(page, user({ custom: [ARMS] }))
    const row = workoutRow(page, 'Arms Day')
    await swipe(page, row, -130)
    await expect(row.locator('.swipe-actions.trailing').getByRole('button')).toHaveText(['Exercises'])
  })

  test('tapping it opens its drawer; Start Workout starts it: its exercises, under its own name, with no week', async ({ page }) => {
    await allWorkouts(page, user({ custom: [ARMS] }))
    await workoutRow(page, 'Arms Day').click()
    await tapIn(drawer(page), 'Start Workout')
    await screenSettled(page)
    await expect(page.getByText('Arms Day', { exact: true })).toBeVisible()
    await expect.poll(() => savedSession(page)).toMatchObject({
      program: 'custom',
      day: 7,
      exercises: [{ name: 'EZ BAR CURL' }, { name: 'DUMBBELL SKULL CRUSHER' }],
      added: [false, false],
    })
  })

  test('its exercises are edited in the drawer: sets and reps, taking one out — and Cancel puts them back', async ({ page }) => {
    await allWorkouts(page, user({ custom: [ARMS] }))
    await workoutRow(page, 'Arms Day').click()
    const sheet = drawer(page)
    await expect(nameField(sheet)).toHaveValue('Arms Day')
    await settled(sheet)
    await tapIn(sheet, 'Edit')

    await rowAction(sheet, 'EZ Bar Curl', 'Change sets, reps and rest of EZ Bar Curl')
    const tweak = sheets(page).filter({ hasText: 'Kept for every Arms Day.' })
    await step(tweak, 'Sets', 1)
    await tapIn(tweak, 'Done')
    await expect(tweak).toHaveCount(0)
    await expect(sheetRow(sheet, 'EZ Bar Curl')).toContainText('4 × ')

    // every exercise of your own workout can come out — or be swapped for an alternative
    await expect(sheet.getByRole('button', { name: 'Swap Dumbbell Skull Crusher for an alternative' })).toHaveCount(1)
    await rowAction(sheet, 'Dumbbell Skull Crusher', 'Remove Dumbbell Skull Crusher')
    await expect.poll(() => rowNames(sheet)).toEqual(['EZ Bar Curl'])
    // the edit is a draft: what's saved stays as it was until Done
    expect(await custom(page)).toMatchObject([{ exercises: ARMS.exercises }])
    expect((await saved(page)).tweaks ?? {}).toEqual({})

    await sheet.getByRole('button', { name: 'Cancel editing' }).click()
    await expect.poll(() => rowNames(sheet)).toEqual(['EZ Bar Curl', 'Dumbbell Skull Crusher'])
    expect(await custom(page)).toMatchObject([{ exercises: ARMS.exercises }])
    expect((await saved(page)).tweaks ?? {}).toEqual({})
    // (an existing one stays open after Cancel)
    await expect(drawer(page)).toHaveCount(1)
  })

  /*
   * How long it takes ("~25 min"): 40 s a set, the rest between sets (the middle of its range) and a minute per
   * exercise, to the nearest 5 minutes — of the sets and rest you've set for it. Every workout in these tests is
   * more than a minute away from where the rounding tips over (…, 17.5, 22.5, …).
   */
  test('its length counts the sets and rest you’ve set for it: on its row (Home, All workouts) and in its drawer', async ({ page }) => {
    // the same four exercises three times. As they come (3 sets, 1–2 minutes of rest): 24 minutes. Long Day does
    // 6 sets of each: 50 minutes. Slow Day rests 3–4 minutes: 40.
    const each = (id: number, tweak: Json) => Object.fromEntries(FOUR.map((name) => [`custom|${id}|${name}`, tweak]))
    const state = user({
      custom: [
        { id: 7, title: 'Light Day', exercises: FOUR },
        { id: 8, title: 'Long Day', exercises: FOUR },
        { id: 9, title: 'Slow Day', exercises: FOUR },
      ],
      tweaks: { ...each(8, { sets: { plan: 3, value: 6 } }), ...each(9, { rest: { plan: 1, value: 3 } }) },
    })
    const sizes = Object.entries({ 'Light Day': '4 exercises · ~25 min', 'Long Day': '4 exercises · ~50 min', 'Slow Day': '4 exercises · ~40 min' })

    await open(page, state)
    for (const [title, size] of sizes) await expect(workoutRow(page, title)).toContainText(size)
    await toAllWorkouts(page)
    for (const [title, size] of sizes) await expect(workoutRow(page, title)).toContainText(size)
    // its drawer counts the same exercises as its row
    for (const [title, size] of sizes) {
      await workoutRow(page, title).click()
      const sheet = drawer(page)
      await expect(nameField(sheet)).toHaveValue(title)
      await expect(sheet.locator('.workout-sheet-sub')).toHaveText(`Your workout · ${size}`)
      await expect(sheetRow(sheet, 'EZ Bar Curl')).toContainText(title === 'Long Day' ? '6 × 12 reps · 1 min rest' : title === 'Slow Day' ? '3 × 12 reps · 3 min rest' : '3 × 12 reps · 1 min rest')
      // (Escape closes it once it has come to rest)
      await settled(sheet)
      await page.keyboard.press('Escape')
      await noSheet(page)
    }
  })

  /** in Leg Day's drawer: Edit, and a fourth set of squats — 20 minutes */
  async function fourthSet(page: Page, sheet: Locator) {
    await tapIn(sheet, 'Edit')
    await rowAction(sheet, 'Back Squat', 'Change sets, reps and rest of Back Squat')
    const tweak = sheets(page).filter({ hasText: 'Kept for every Leg Day.' })
    await step(tweak, 'Sets', 1)
    await tapIn(tweak, 'Done')
    await expect(tweak).toHaveCount(0)
    await expect(sheetRow(sheet, 'Back Squat')).toContainText('4 × ')
  }

  test('a set more in its drawer makes it longer, in the drawer and on its row, once Done keeps it', async ({ page }) => {
    await allWorkouts(page, user({ custom: [LEGS] }))
    const row = workoutRow(page, 'Leg Day')
    await expect(row).toContainText('2 exercises · ~15 min')
    await row.click()
    const sheet = drawer(page)
    const line = sheet.locator('.workout-sheet-sub')
    await expect(line).toHaveText('Your workout · 2 exercises · ~15 min')

    await fourthSet(page, sheet)
    await tapIn(sheet, 'Done')
    await expect(line).toHaveText('Your workout · 2 exercises · ~20 min')
    expect((await saved(page)).tweaks).toEqual({ 'custom|7|BACK SQUAT': { sets: { plan: 3, value: 4 } } })

    await page.keyboard.press('Escape')
    await noSheet(page)
    await expect(row).toContainText('2 exercises · ~20 min')
  })

  test('while the set more is only the drawer’s draft, its row counts it too; Cancel leaves both as long as they were', async ({ page }) => {
    await allWorkouts(page, user({ custom: [LEGS] }))
    const row = workoutRow(page, 'Leg Day')
    await row.click()
    const sheet = drawer(page)
    const line = sheet.locator('.workout-sheet-sub')
    await expect(line).toHaveText('Your workout · 2 exercises · ~15 min')

    await fourthSet(page, sheet)
    // everyone sees a draft: the row behind the drawer counts the sets the drawer shows, though nothing is kept yet
    await expect(row).toContainText('2 exercises · ~20 min')
    expect((await saved(page)).tweaks ?? {}).toEqual({})

    await sheet.getByRole('button', { name: 'Cancel editing' }).click()
    await expect(line).toHaveText('Your workout · 2 exercises · ~15 min')
    await expect(row).toContainText('2 exercises · ~15 min')
    expect((await saved(page)).tweaks ?? {}).toEqual({})
  })

  test('swipe left for a copy, or to delete it', async ({ page }) => {
    await allWorkouts(page, user({ custom: [ARMS] }))
    const row = workoutRow(page, 'Arms Day')
    await swipe(page, row, -130)
    const behind = row.locator('.swipe-actions.trailing').getByRole('button')
    await expect(behind).toHaveText(['Copy', 'Delete'])
    await row.getByRole('button', { name: 'Copy Arms Day as a workout of your own' }).click()
    const sheet = drawer(page)
    await expect(nameField(sheet)).toHaveValue('Copy of Arms Day')
    await expect.poll(() => rowNames(sheet)).toEqual(['EZ Bar Curl', 'Dumbbell Skull Crusher'])
  })

  test('swipe left to delete it, after asking', async ({ page }) => {
    await allWorkouts(page, user({ custom: [ARMS] }))
    const row = workoutRow(page, 'Arms Day')
    await swipe(page, row, -130)
    await row.locator('.swipe-actions.trailing').getByRole('button', { name: 'Delete', exact: true }).click()
    const ask = sheets(page).filter({ hasText: 'Delete Arms Day?' })
    await tapIn(ask, 'Delete Workout')
    await expect.poll(() => custom(page)).toEqual([])
    await expect(page.getByText('Your workouts', { exact: true })).toHaveCount(0)
  })
})

/* ------------------------------------------------------------------ no program behind it */

test.describe('a workout of your own: swapping an exercise', () => {
  test('a row holds Edit, Swap and Remove; its swap sheet lists the exercise, then its alternatives', async ({ page }) => {
    const sheet = await editArms(page, user({ custom: [ARMS] }))
    await rowAction(sheet, 'EZ Bar Curl', 'Swap EZ Bar Curl for an alternative')
    await expect(sheetRow(sheet, 'EZ Bar Curl').locator('.swipe-actions.trailing').getByRole('button')).toHaveText(['Edit', 'Swap', 'Remove'])
    const swap = sheets(page).filter({ hasText: 'Swap EZ Bar Curl' })
    // (nothing is "planned" here: the first one is simply the exercise that's there)
    await expect(swap.locator('.list-header')).toHaveText(['In your workout', 'From the program'])
    await expect(swap.getByRole('button', { name: /^EZ Bar Curl/ })).toHaveAttribute('aria-pressed', 'true')
    for (const alt of ['Dumbbell Supinated Curl', 'Cable Curl', 'Barbell Curl']) await expect(swap.getByRole('button', { name: new RegExp(`^${alt}`) })).toBeEnabled()

    // picking the one that's there changes nothing: there's nothing to keep, so closing doesn't ask
    await tapIn(swap, /^EZ Bar Curl/)
    await expect(swap).toHaveCount(0)
    await expect.poll(() => rowNames(sheet)).toEqual(['EZ Bar Curl', 'Dumbbell Skull Crusher'])
    await page.keyboard.press('Escape')
    await noSheet(page)
    expect(await custom(page)).toEqual([ARMS])
  })

  test('the alternative takes the exercise’s place, with its sets, reps and rest; a draft until Done', async ({ page }) => {
    const sheet = await editArms(page, user({ custom: [ARMS], tweaks: FOUR_SETS }))
    await swapRow(sheet, 'EZ Bar Curl', 'Cable Curl')
    await expect.poll(() => rowNames(sheet)).toEqual(['Cable Curl', 'Dumbbell Skull Crusher'])
    // the curl's numbers came along: your 4 sets, and its 12 reps (a cable curl comes with 10)
    await expect(rowNumbers(sheet, 'Cable Curl')).toContainText('4 × 12 reps')
    // it's simply the workout's exercise now: not a swap (no blue, no badge), and nothing "changed"
    expect(await marked(rowTitle(sheet, 'Cable Curl'))).toBe('plain')
    expect(await marked(rowNumbers(sheet, 'Cable Curl'))).toBe('plain')
    await expect(sheet.locator('.row-badge')).toHaveCount(0)
    await expect(sheet.locator('.workout-sheet-sub')).toHaveText('Drag to reorder')
    expect(await shownCustom(page)).toMatchObject([{ exercises: ['CABLE CURL', 'DUMBBELL SKULL CRUSHER'] }])
    // nothing is kept before Done
    expect(await custom(page)).toEqual([ARMS])
    expect((await saved(page)).tweaks).toEqual(FOUR_SETS)

    await tapIn(sheet, 'Done')
    await expect(sheet.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
    const s = await saved(page)
    expect(s.custom).toMatchObject([{ id: 7, exercises: ['CABLE CURL', 'DUMBBELL SKULL CRUSHER'] }])
    // no pin over a "planned" exercise: the numbers are the cable curl's own, in this workout
    expect(s.pins).toEqual({})
    expect(s.tweaks).toEqual({ 'custom|7|CABLE CURL': { sets: { plan: 3, value: 4 }, reps: { plan: 10, value: 12 } } })
    await expect(rowNumbers(sheet, 'Cable Curl')).toContainText('4 × 12 reps')
  })

  test('Cancel puts the exercise back', async ({ page }) => {
    const sheet = await editArms(page, user({ custom: [ARMS], tweaks: FOUR_SETS }))
    await swapRow(sheet, 'EZ Bar Curl', 'Barbell Curl')
    await sheet.getByRole('button', { name: 'Cancel editing' }).click()
    await expect.poll(() => rowNames(sheet)).toEqual(['EZ Bar Curl', 'Dumbbell Skull Crusher'])
    await expect(rowNumbers(sheet, 'EZ Bar Curl')).toContainText('4 × 12 reps')
    expect(await custom(page)).toEqual([ARMS])
    expect((await saved(page)).tweaks).toEqual(FOUR_SETS)
  })

  test('an alternative that’s in the workout already can’t be picked', async ({ page }) => {
    const sheet = await editArms(page, user({ custom: [{ ...ARMS, exercises: ['EZ BAR CURL', 'CABLE CURL'] }] }))
    await rowAction(sheet, 'EZ Bar Curl', 'Swap EZ Bar Curl for an alternative')
    const swap = sheets(page).filter({ hasText: 'Swap EZ Bar Curl' })
    const taken = swap.getByRole('button', { name: /^Cable Curl/ })
    await expect(taken).toBeDisabled()
    await expect(taken).toContainText('Already in this workout')
    await expect(swap.getByRole('button', { name: /^Barbell Curl/ })).toBeEnabled()
  })

  test('a swap pinned in one before (when it was kept over the exercise) has become the exercise itself', async ({ page }) => {
    // as an older version saved it: the curls always done as cable curls, at 5 sets — and a routine's pin beside it
    const routinePin = { 'upperlower|0|BACK SQUAT': 'HACK SQUAT' }
    await allWorkouts(page, user({ custom: [ARMS], pins: { 'custom|7|EZ BAR CURL': 'CABLE CURL', ...routinePin }, tweaks: { 'custom|7|CABLE CURL': { sets: { plan: 3, value: 5 } } } }))
    await expect.poll(() => custom(page)).toMatchObject([{ exercises: ['CABLE CURL', 'DUMBBELL SKULL CRUSHER'] }])
    const s = await saved(page)
    expect(s.pins).toEqual(routinePin)
    // (it was done with the curl's 12 reps: they're the cable curl's own now)
    expect(s.tweaks).toEqual({ 'custom|7|CABLE CURL': { sets: { plan: 3, value: 5 }, reps: { plan: 10, value: 12 } } })
    // a kept change like any other: stamped, so it reaches the other devices
    expect(s._stamps).toMatchObject({
      'custom:7': { at: expect.any(Number) },
      'pin:custom|7|EZ BAR CURL': { at: expect.any(Number), gone: true },
      'tweak:custom|7|CABLE CURL': { at: expect.any(Number) },
    })
    expect(s._stamps).not.toHaveProperty('pin:upperlower|0|BACK SQUAT')

    await workoutRow(page, 'Arms Day').click()
    const sheet = drawer(page)
    await expect.poll(() => rowNames(sheet)).toEqual(['Cable Curl', 'Dumbbell Skull Crusher'])
    await expect(rowNumbers(sheet, 'Cable Curl')).toContainText('5 × 12 reps')
  })
})

test.describe('a workout of your own: nothing in it is a change', () => {
  test('its numbers aren’t lime, and Reset All Changes is there only while this edit has changed something', async ({ page }) => {
    const sheet = await editArms(page, user({ custom: [ARMS], tweaks: FOUR_SETS }))
    await expect(rowNumbers(sheet, 'EZ Bar Curl')).toContainText('4 × 12 reps')
    expect(await marked(rowNumbers(sheet, 'EZ Bar Curl'))).toBe('plain')
    await expect(sheet.locator('.workout-sheet-sub')).toHaveText('Drag to reorder')
    await expect(resetAll(sheet)).toHaveCount(0)

    // its numbers: 4 sets is where the wheel is, not a change — no lime, no way "back" to 3
    await rowAction(sheet, 'EZ Bar Curl', 'Change sets, reps and rest of EZ Bar Curl')
    const tweak = sheets(page).filter({ hasText: 'Kept for every Arms Day.' })
    await shows(tweak, 'Sets', '4')
    await expect(tweak.locator('.wheel-label.changed')).toHaveCount(0)
    // moved in this draft, it's a change: its label takes it back to where it was (4, not the book's 3)
    await step(tweak, 'Sets', 2)
    await shows(tweak, 'Sets', '6')
    await expect(tweak.locator('.wheel-label.changed')).toHaveCount(1)
    await tweak.getByRole('button', { name: 'Reset sets to 4' }).click()
    await shows(tweak, 'Sets', '4')
    await expect(tweak.locator('.wheel-label.changed')).toHaveCount(0)
    await step(tweak, 'Sets', 1)
    await tapIn(tweak, 'Done')
    await expect(tweak).toHaveCount(0)
    await expect(rowNumbers(sheet, 'EZ Bar Curl')).toContainText('5 × 12 reps')
    expect(await marked(rowNumbers(sheet, 'EZ Bar Curl'))).toBe('plain')

    // the edit has changed something: Reset All Changes puts the workout back as it was kept (after asking)
    await expect(resetAll(sheet)).toBeVisible()
    await settled(sheet)
    await rowAction(sheet, 'Dumbbell Skull Crusher', 'Remove Dumbbell Skull Crusher')
    await expect.poll(() => rowNames(sheet)).toEqual(['EZ Bar Curl'])
    await tapIn(sheet, 'Reset All Changes')
    const ask = sheets(page).filter({ hasText: 'Are you sure?' })
    await expect(ask).toContainText('This puts Arms Day back as it was before you started editing.')
    await tapIn(ask, 'Reset All Changes')
    await expect.poll(() => rowNames(sheet)).toEqual(['EZ Bar Curl', 'Dumbbell Skull Crusher'])
    await expect(rowNumbers(sheet, 'EZ Bar Curl')).toContainText('4 × 12 reps')
    // nothing left to undo: the link goes — and what's kept was never touched
    await expect(resetAll(sheet)).toHaveCount(0)
    expect(await custom(page)).toEqual([ARMS])
    expect((await saved(page)).tweaks).toEqual(FOUR_SETS)
  })

  test('once Done has kept an edit there’s nothing to reset — until something is changed again', async ({ page }) => {
    const sheet = await editArms(page, user({ custom: [ARMS] }))
    await rowAction(sheet, 'EZ Bar Curl', 'Change sets, reps and rest of EZ Bar Curl')
    const tweak = sheets(page).filter({ hasText: 'Kept for every Arms Day.' })
    await step(tweak, 'Sets', 1)
    await tapIn(tweak, 'Done')
    await expect(tweak).toHaveCount(0)
    await expect(resetAll(sheet)).toBeVisible()
    await tapIn(sheet, 'Done')
    await expect(sheet.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
    expect((await saved(page)).tweaks).toEqual(FOUR_SETS)

    // editing again: the workout as it's kept is the workout — 4 sets, unmarked, nothing to reset
    await tapIn(sheet, 'Edit')
    await expect(sheet.getByRole('button', { name: 'Cancel editing' })).toBeVisible()
    await settled(sheet)
    await expect(rowNumbers(sheet, 'EZ Bar Curl')).toContainText('4 × 12 reps')
    expect(await marked(rowNumbers(sheet, 'EZ Bar Curl'))).toBe('plain')
    await expect(resetAll(sheet)).toHaveCount(0)
    // a change brings it back, and undoing the change by hand takes it away again
    await swapRow(sheet, 'EZ Bar Curl', 'Cable Curl')
    await expect(resetAll(sheet)).toBeVisible()
    await settled(sheet)
    await swapRow(sheet, 'Cable Curl', 'EZ Bar Curl')
    await expect(resetAll(sheet)).toHaveCount(0)
    await expect(rowNumbers(sheet, 'EZ Bar Curl')).toContainText('4 × 12 reps')
  })

  test('a new one has nothing to go back to: no Reset All Changes while building it', async ({ page }) => {
    await allWorkouts(page)
    const sheet = await addOwn(page)
    await sheet.getByRole('button', { name: 'Add Exercises' }).click()
    await pick(page, 'ez bar curl', 'EZ Bar Curl')
    await page.keyboard.press('Escape')
    await expect(picker(page)).toHaveCount(0)
    await expect.poll(() => rowNames(sheet)).toEqual(['EZ Bar Curl'])
    await expect(resetAll(sheet)).toHaveCount(0)
  })
})

test.describe('doing a workout of your own', () => {
  test('its sets and reps are its own on the card too: not lime, with nothing to reset until a wheel is moved', async ({ page }) => {
    await startArms(page, user({ custom: [ARMS], tweaks: FOUR_SETS }))
    await shows(page, 'Sets', '4')
    const sets = page.locator('.wheel-col').filter({ has: page.getByRole('spinbutton', { name: 'Sets', exact: true }) })
    expect(await marked(sets.locator('.wheel-label'))).toBe('plain')
    await expect(page.locator('.wheel-label.changed')).toHaveCount(0)
    // open the card and step it: now it's a change, back to 4 from its label
    await tapWheel(page, 'Sets', 'value')
    await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible()
    await expect(page.locator('.wheel-label.changed')).toHaveCount(0)
    await step(page, 'Sets', 1)
    await expect(page.getByRole('button', { name: 'Reset sets to 4' })).toBeVisible()
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0)
    // kept: 5 sets is simply the number now
    await shows(page, 'Sets', '5')
    await expect(page.locator('.wheel-label.changed')).toHaveCount(0)
    expect((await saved(page)).tweaks).toEqual({ 'custom|7|EZ BAR CURL': { sets: { plan: 3, value: 5 } } })
  })

  test('a swap is today’s, with the exercise’s numbers; Always makes it the workout’s exercise', async ({ page }) => {
    await startArms(page, user({ custom: [ARMS], tweaks: FOUR_SETS }))
    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    const swap = topSheet(page)
    await expect(swap.locator('.list-header')).toHaveText(['Planned', 'From the program'])
    // (the workout's other exercise isn't among the curl's alternatives: all of them can be picked)
    await tapIn(swap, /^Cable Curl/)
    await expect(heading(page, 'Cable Curl')).toBeVisible()
    await expect(heading(page, 'EZ Bar Curl')).toHaveCount(0)
    // your 4 sets, the curl's 12 reps
    await shows(page, 'Sets', '4')
    await shows(page, 'Reps', '12')
    await expect(page.locator('.wheel-label.changed')).toHaveCount(0)
    // today's: the workout is as it was
    await expect.poll(() => savedSession(page)).toMatchObject({ exercises: [{ name: 'EZ BAR CURL' }, { name: 'DUMBBELL SKULL CRUSHER' }], swaps: ['CABLE CURL', null] })
    expect(await custom(page)).toEqual([ARMS])
    expect(await marked(heading(page, 'Cable Curl'))).toBe('swap')

    const note = page.locator('.swap-note')
    await expect(note).toContainText('Use it every time?')
    await note.getByRole('button', { name: 'Always' }).click()
    await expect(note).toContainText('Always used in this workout')
    await expect(note.getByRole('button', { name: 'Saved' })).toBeVisible()
    // it's the workout's exercise now — in the workout, and in today's (no swap of anything any more)
    const s = await saved(page)
    expect(s.custom).toMatchObject([{ exercises: ['CABLE CURL', 'DUMBBELL SKULL CRUSHER'] }])
    expect(s.pins).toEqual({})
    expect(s.tweaks).toEqual({ 'custom|7|CABLE CURL': { sets: { plan: 3, value: 4 }, reps: { plan: 10, value: 12 } } })
    expect(s.session).toMatchObject({ exercises: [{ name: 'CABLE CURL', sets: 3, reps: 10 }, { name: 'DUMBBELL SKULL CRUSHER' }], swaps: [null, null] })
    // the note closes itself, and the blue goes with it
    await expect(note).toHaveCount(0)
    await expect(heading(page, 'Cable Curl')).toBeVisible()
    await expect.poll(() => marked(heading(page, 'Cable Curl'))).toBe('plain')
    await expect(page.locator('.ex-icon.is-swapped')).toHaveCount(0)
    await expect(page.locator('.ex-icon .ex-badge')).toHaveCount(0)
    await shows(page, 'Sets', '4')
    await shows(page, 'Reps', '12')
  })

  test('the overview: Done → Every Time makes today’s swaps and additions the workout itself, unmarked', async ({ page }) => {
    await startArms(page, user({ custom: [ARMS], tweaks: FOUR_SETS }))
    const sheet = await editOverview(page)
    await swapRow(sheet, 'EZ Bar Curl', 'Cable Curl')
    // today's change: marked, and counted
    expect(await marked(rowTitle(sheet, 'Cable Curl'))).toBe('swap')
    await expect(sheet.locator('.workout-sheet-sub')).toHaveText('Drag to reorder · 1 swapped')
    // (its numbers are the workout's own: never "adjusted")
    await expect(rowNumbers(sheet, 'Cable Curl')).toContainText('4 × 12 reps')
    expect(await marked(rowNumbers(sheet, 'Cable Curl'))).toBe('plain')

    await tapIn(sheet, 'Done')
    const ask = sheets(page).filter({ hasText: 'Keep these changes?' })
    await tapIn(ask, 'Every Time')
    await expect(sheet.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
    const s = await saved(page)
    expect(s.custom).toMatchObject([{ exercises: ['CABLE CURL', 'DUMBBELL SKULL CRUSHER'] }])
    expect(s.pins).toEqual({})
    expect(s.tweaks).toEqual({ 'custom|7|CABLE CURL': { sets: { plan: 3, value: 4 }, reps: { plan: 10, value: 12 } } })
    expect(s.session).toMatchObject({ exercises: [{ name: 'CABLE CURL' }, { name: 'DUMBBELL SKULL CRUSHER' }], swaps: [null, null], added: [false, false] })

    // editing again: nothing differs from the workout, so nothing is marked and there's nothing to reset
    await tapIn(sheet, 'Edit')
    await expect(sheet.getByRole('button', { name: 'Cancel editing' })).toBeVisible()
    await settled(sheet)
    await expect.poll(() => marked(rowTitle(sheet, 'Cable Curl'))).toBe('plain')
    await expect(sheet.locator('.row-badge')).toHaveCount(0)
    await expect(sheet.locator('.workout-sheet-sub')).toHaveText('Drag to reorder')
    await expect(resetAll(sheet)).toHaveCount(0)
  })

  test('the overview’s Reset All Changes puts today’s workout back as it’s saved — its own sets and reps stay', async ({ page }) => {
    await startArms(page, user({ custom: [ARMS], tweaks: FOUR_SETS }))
    const sheet = await editOverview(page)
    await expect(resetAll(sheet)).toHaveCount(0)
    await swapRow(sheet, 'Dumbbell Skull Crusher', 'JM Press')
    // numbers changed in this edit can be reset too: they aren't kept yet
    await rowAction(sheet, 'EZ Bar Curl', 'Change sets, reps and rest of EZ Bar Curl')
    const tweak = sheets(page).filter({ hasText: 'Kept for every Arms Day.' })
    await step(tweak, 'Sets', 1)
    await tapIn(tweak, 'Done')
    await expect(tweak).toHaveCount(0)
    await expect(rowNumbers(sheet, 'EZ Bar Curl')).toContainText('5 × 12 reps')

    await tapIn(sheet, 'Reset All Changes')
    const ask = sheets(page).filter({ hasText: 'Are you sure?' })
    await expect(ask).toContainText('This puts today’s workout back to Arms Day as you saved it.')
    await tapIn(ask, 'Reset All Changes')
    await expect.poll(() => rowNames(sheet)).toEqual(['EZ Bar Curl', 'Dumbbell Skull Crusher'])
    // back to the 4 sets it's kept with — not to the 3 the exercise comes with
    await expect(rowNumbers(sheet, 'EZ Bar Curl')).toContainText('4 × 12 reps')
    await expect(sheet.locator('.workout-sheet-sub')).toHaveText('Drag to reorder')
    await expect(resetAll(sheet)).toHaveCount(0)
    expect((await live(page)).tweaks).toMatchObject(FOUR_SETS)
    expect((await live(page)).session).toMatchObject({ swaps: [null, null] })
  })
})
