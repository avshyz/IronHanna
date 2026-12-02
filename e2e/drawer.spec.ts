import type { Locator, Page } from '@playwright/test'
import { appRecedes, centre, drag, expect, firstDone, type Json, LOWER_1, noSheet, open, openWorkout, pinFor, ROUTINE, running, saved, savedSession, sessionLog, swipe, test, toAllWorkouts, user, workoutRow } from './fixtures'

/*
 * The workout drawer (a page sheet): looking at a workout's exercises, editing a routine's workout from Home,
 * editing today's workout from the session overview, and Home's swipe actions that open it.
 */

/* ------------------------------------------------------------------ helpers */

/** Lower Body #1's exercises as the program has them, by name */
const PLAN = LOWER_1.map((e) => e.name)
/** the app's pretty-casing of the uppercase names, for the few used here */
const pretty = (n: string) => n.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase())

/**
 * The workout drawer (a Silk sheet), by its Edit / Cancel pill. (Not "the last dialog": a sheet that just closed is
 * still sliding away on top of it for a moment, and the app's own sheets — swap, the picker — open over it. While a
 * question in a Silk sheet covers it, it's hidden from the accessibility tree.)
 */
const drawer = (page: Page) => page.getByRole('dialog').filter({ has: page.getByRole('button', { name: /^(Edit|Cancel editing)$/ }) })
/** another sheet, by something it says */
const sheetWith = (page: Page, text: string | RegExp) => page.getByRole('dialog').filter({ hasText: text })

/** a swipe action under one side of a row: `trailing` shows on a left swipe, `leading` on a right one */
const swipeAction = (row: Locator, side: 'leading' | 'trailing', label: string) => row.locator(`.swipe-actions.${side}`).getByRole('button', { name: label, exact: true })

/**
 * Where a sheet is on screen. A Silk sheet's dialog is a full-screen view the sheet slides in; the app's own
 * sheet is the dialog itself.
 */
const sheetBox = (sheet: Locator) =>
  sheet.evaluate((el) => {
    const r = (el.matches('.sheet') ? el : el.querySelector('.sheet') ?? el).getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  })

/**
 * Wait for a sheet to come to rest: its slide-in (a Silk sheet starts a beat after the tap), and every animation
 * and transition inside it (rows morphing between view and edit) — then until it has stayed put, all of it on
 * screen, for a couple of frames.
 */
async function settled(l: Locator) {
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

/** a real tap outside a sheet: halfway between the top of the screen and the sheet's top edge */
async function tapAbove(page: Page, sheet: Locator) {
  const b = await sheetBox(sheet)
  await page.mouse.click(b.x + b.width / 2, b.y / 2)
}

/** swipe a workout row open (by default the one showing `title`) and tap its Exercises action; resolves to the drawer */
async function openExercises(page: Page, title: string, side: 'leading' | 'trailing' = 'trailing', row = workoutRow(page, title).first()) {
  await swipe(page, row, side === 'trailing' ? -130 : 130)
  await swipeAction(row, side, 'Exercises').click()
  const sheet = drawer(page)
  await expect(sheet.getByText(title, { exact: true })).toBeVisible()
  await settled(sheet)
  return sheet
}

/** the drawer's rows, top to bottom, by the name each shows (read off the drag grips) */
const rowNames = (sheet: Locator) =>
  sheet.getByRole('button', { name: /^Reorder / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!.replace(/^Reorder /, '')))

/** one row of the drawer, by the name it shows */
const sheetRow = (sheet: Locator, name: string) => sheet.locator('.reorder-row').filter({ has: sheet.page().getByRole('button', { name: `Reorder ${name}`, exact: true }) })

/** the colour of a drawer row's name: violet for an addition, blue for a swap */
const tint = (sheet: Locator, name: string) =>
  // (by its text: right after a swap the old name is still rolling out of the same row)
  sheetRow(sheet, name).getByText(name, { exact: true }).evaluate((el) => {
    const probe = (v: string) => {
      const s = document.createElement('span')
      s.style.color = `var(${v})`
      document.body.appendChild(s)
      const c = getComputedStyle(s).color
      s.remove()
      return c
    }
    const c = getComputedStyle(el).color
    return c === probe('--added') ? 'added' : c === probe('--swap') ? 'swap' : 'plain'
  })

const editPill = (sheet: Locator) => sheet.getByRole('button', { name: 'Edit', exact: true })
const cancelPill = (sheet: Locator) => sheet.getByRole('button', { name: 'Cancel editing' })
const subLine = (sheet: Locator) => sheet.locator('.workout-sheet-sub')

async function startEditing(sheet: Locator) {
  await editPill(sheet).click()
  await expect(cancelPill(sheet)).toBeVisible()
  // the grips, swap and remove buttons grow in (and long names re-wrap) — measure rows once that's done
  await settled(sheet)
}

/** drag the row showing `name` by its grip until it sits where `onto` is now, then let go */
async function moveRow(sheet: Locator, name: string, onto: string) {
  const page = sheet.page()
  await settled(sheet)
  const from = await centre(sheet.getByRole('button', { name: `Reorder ${name}`, exact: true }))
  const to = await centre(sheet.getByRole('button', { name: `Reorder ${onto}`, exact: true }))
  // just past the middle of the row it goes to
  await drag(page, from, { x: from.x, y: to.y + Math.sign(to.y - from.y) * 10 }, 20)
  // the drop settles, then the list commits the new order
  await page.waitForTimeout(400)
}

/** swap a program exercise in the drawer for one of its alternatives */
async function swapIn(page: Page, sheet: Locator, planned: string, alt: string) {
  await sheet.getByRole('button', { name: `Swap ${pretty(planned)} for an alternative` }).click()
  const swapSheet = sheetWith(page, `Swap ${pretty(planned)}`)
  await expect(swapSheet.getByText(`Swap ${pretty(planned)}`, { exact: true })).toBeVisible()
  await swapSheet.getByRole('button', { name: new RegExp(`^${pretty(alt)}`) }).click()
  await expect(sheetRow(sheet, pretty(alt))).toBeVisible()
}

/** Add Exercise → search → pick */
async function addFromPicker(page: Page, query: string, name: string) {
  await drawer(page).getByRole('button', { name: 'Add Exercise' }).click()
  const picker = sheetWith(page, /Add exercise/)
  await expect(picker.getByText('Add exercise', { exact: true })).toBeVisible()
  await picker.getByRole('searchbox', { name: 'Search exercises' }).fill(query)
  await picker.getByRole('button', { name: `Add ${name}`, exact: true }).click()
}

/** open the app with this workout running, go into it and open its overview; resolves to the drawer */
async function openOverview(page: Page, state: Json) {
  await openWorkout(page, state)
  await page.getByRole('button', { name: 'Workout overview' }).click()
  const sheet = drawer(page)
  await expect(sheet.getByRole('button', { name: 'Finish Workout Now' })).toBeVisible()
  await settled(sheet)
  return sheet
}

/** the exercises of the workout in progress, as saved */
const sessionNames = async (page: Page) => (await savedSession(page))!.exercises.map((e) => e.name)

/* ------------------------------------------------------------------ Home: the drawer */

test.describe('Home: a workout’s drawer', () => {
  test('swiping a not-done row opens its exercises in a page sheet, and the app recedes behind it', async ({ page }) => {
    await open(page, user())
    await appRecedes(page, false)

    const sheet = await openExercises(page, 'Lower Body #1')
    await appRecedes(page)
    await expect(subLine(sheet)).toContainText('Week 1 · 7 exercises')
    expect(await rowNames(sheet)).toEqual(PLAN.map(pretty))
    await expect(sheet.getByRole('link', { name: 'Watch how to do Back Squat on YouTube' })).toBeVisible()
    await expect(editPill(sheet)).toBeVisible()

    // Start starts it
    await sheet.getByRole('button', { name: 'Start Lower Body #1' }).click()
    await expect(page.getByRole('button', { name: 'Skip the warm-up' })).toBeVisible()
    await appRecedes(page, false)
    const s = (await savedSession(page))!
    expect([s.program, s.week, s.day]).toEqual(['upperlower', 1, 0])
  })

  test('?debug=oursheet: our own page sheet — the app recedes into a grey-washed card, Edit and Escape work', async ({ page }) => {
    await open(page, user(), '/?debug=oursheet')
    const sheet = await openExercises(page, 'Lower Body #1')
    await appRecedes(page)
    // the receded card is washed grey (so it shows on black), with a hairline edge
    const wash = () => page.locator('.app').evaluate((el) => {
      const cs = getComputedStyle(el, '::after')
      return { position: cs.position, opacity: cs.opacity, background: cs.backgroundColor }
    })
    await expect.poll(async () => (await wash()).opacity).toBe('1')
    expect(await wash()).toMatchObject({ position: 'absolute', background: 'rgba(58, 58, 62, 0.8)' })

    await startEditing(sheet)
    await page.keyboard.press('Escape')
    await noSheet(page)
    await appRecedes(page, false)
  })

  test('a not-done row has Exercises on both sides, and nothing else', async ({ page }) => {
    await open(page, user())
    const row = workoutRow(page, 'Upper Body #1')
    await expect(row.locator('.swipe-actions.trailing').getByRole('button')).toHaveCount(1)
    await expect(row.locator('.swipe-actions.leading').getByRole('button')).toHaveCount(1)

    // right swipe → the leading one
    const sheet = await openExercises(page, 'Upper Body #1', 'leading')
    await expect(sheet.getByRole('button', { name: 'Start Upper Body #1' })).toBeVisible()
    await page.keyboard.press('Escape')
    await appRecedes(page, false)
    await noSheet(page)

    // left swipe → the trailing one
    await openExercises(page, 'Upper Body #1', 'trailing')
    await appRecedes(page)
  })
})

/* ------------------------------------------------------------------ Home: editing a routine's workout */

test.describe('Home: editing a workout (kept for every week, no question)', () => {
  test('Edit turns the pill into Cancel; dragging a row saves the order; Done leaves without asking; the row says edited', async ({ page }) => {
    await open(page, user())
    await expect(workoutRow(page, 'Lower Body #1')).not.toContainText('edited')
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await expect(editPill(sheet)).toHaveCount(0)
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    // nothing changed yet: no way to reset
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)

    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    const moved = ['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2)]
    await expect.poll(() => rowNames(sheet)).toEqual(moved.map(pretty))
    expect((await saved(page)).routines).toEqual({ [ROUTINE]: { order: moved } })
    await expect(subLine(sheet)).toHaveText('Drag to reorder · your order')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toBeVisible()

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    await expect(page.getByText('Keep these changes?')).toHaveCount(0)
    await expect(subLine(sheet)).toContainText('7 exercises')
    expect((await saved(page)).routines).toEqual({ [ROUTINE]: { order: moved } })

    await page.keyboard.press('Escape')
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('7 exercises · ~')
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('· edited')
    await expect(workoutRow(page, 'Upper Body #1')).not.toContainText('edited')

    // the drawer opens in the new order next time
    const again = await openExercises(page, 'Lower Body #1')
    expect(await rowNames(again)).toEqual(moved.map(pretty))
  })

  test('swapping an exercise pins the alternative (blue)', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await swapIn(page, sheet, 'BACK SQUAT', 'HACK SQUAT')

    await expect.poll(async () => (await saved(page)).pins).toEqual({ [pinFor('BACK SQUAT')]: 'HACK SQUAT' })
    expect((await rowNames(sheet))[0]).toBe('Hack Squat')
    expect(await tint(sheet, 'Hack Squat')).toBe('swap')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 swapped')

    // the swap sheet ticks the alternative in use
    await sheet.getByRole('button', { name: 'Swap Back Squat for an alternative' }).click()
    const swapSheet = sheetWith(page, 'Swap Back Squat')
    await expect(swapSheet.getByRole('button', { name: /^Hack Squat/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(swapSheet.getByRole('button', { name: /^Back Squat/ })).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('Escape')
    await expect(page.getByText('Swap Back Squat', { exact: true })).toHaveCount(0)

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await page.keyboard.press('Escape')
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('· edited')
  })

  test('Escape closes only the sheet on top', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await sheet.getByRole('button', { name: 'Swap Back Squat for an alternative' }).click()
    await expect(sheetWith(page, 'Swap Back Squat')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByText('Swap Back Squat', { exact: true })).toHaveCount(0)
    await expect(cancelPill(sheet)).toBeVisible()
  })

  test('the Roman chair back extension can be added (it’s in no routine): it’s under Back', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await sheet.getByRole('button', { name: 'Add Exercise' }).click()
    const picker = sheetWith(page, /Add exercise/)
    await expect.poll(async () => (await picker.boundingBox())?.y).toBeLessThan(200)
    const tall = (await picker.boundingBox())!
    await picker.getByRole('tab', { name: 'Back' }).click()
    await expect(picker.getByRole('button', { name: 'Add Roman Chair Back Extension', exact: true })).toBeVisible()
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('roman chair')
    // a short list doesn't make the picker shrink
    await expect(picker.getByRole('button', { name: /^Add / })).toHaveCount(1)
    expect((await picker.boundingBox())!.height).toBeCloseTo(tall.height, 0)
    await picker.getByRole('button', { name: 'Add Roman Chair Back Extension', exact: true }).click()
    await expect.poll(async () => (await saved(page)).routines[ROUTINE]?.added).toEqual(['ROMAN CHAIR BACK EXTENSION'])
    await expect.poll(async () => (await rowNames(sheet)).at(-1)).toBe('Roman Chair Back Extension')
  })

  test('Add Exercise: search and body-part chips, added at the end (violet), and it can be removed', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await sheet.getByRole('button', { name: 'Add Exercise' }).click()

    const picker = sheetWith(page, /Add exercise/)
    await expect(picker.getByText('Add exercise', { exact: true })).toBeVisible()
    await expect(picker.getByText('Added to the end of every Lower Body #1. Drag it into place after.')).toBeVisible()
    // a body-part chip narrows the list to that part
    await picker.getByRole('tab', { name: 'Arms' }).click()
    await expect(picker.getByRole('tab', { name: 'Arms' })).toHaveAttribute('aria-selected', 'true')
    await expect(picker.getByRole('button', { name: 'Add Cable Curl', exact: true })).toBeVisible()
    await expect(picker.getByRole('button', { name: 'Add Back Squat', exact: true })).toHaveCount(0)
    // back to everything, then search: exercises already in the workout can't be added twice
    await picker.getByRole('tab', { name: 'All' }).click()
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('leg curl')
    await expect(picker.getByRole('button', { name: 'Lying Leg Curl, already in this workout' })).toBeDisabled()
    await expect(picker.getByRole('button', { name: 'Add Seated Leg Curl', exact: true })).toBeVisible()
    await expect(picker.getByRole('button', { name: 'Add Cable Curl', exact: true })).toHaveCount(0)
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('zzzz')
    await expect(picker.getByText('No exercise matches “zzzz”')).toBeVisible()
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('cable curl')
    await picker.getByRole('button', { name: 'Add Cable Curl', exact: true }).click()

    await expect.poll(() => rowNames(sheet)).toEqual([...PLAN.map(pretty), 'Cable Curl'])
    expect((await saved(page)).routines[ROUTINE]).toMatchObject({ added: ['CABLE CURL'] })
    expect(await tint(sheet, 'Cable Curl')).toBe('added')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added')
    // additions have no swap — they're removed instead
    await expect(sheet.getByRole('button', { name: 'Swap Cable Curl for an alternative' })).toHaveCount(0)

    await sheet.getByRole('button', { name: 'Remove Cable Curl' }).click()
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    expect((await saved(page)).routines[ROUTINE]).toMatchObject({ added: [] })
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
  })

  test('Reset All Changes asks first, then clears the routine and its pins', async ({ page }) => {
    const order = ['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2), 'CABLE CURL']
    const otherPin = { 'upperlower|1|LAT PULLDOWN': 'PULL-UP' }
    await open(page, user({ routines: { [ROUTINE]: { added: ['CABLE CURL'], order } }, pins: { [pinFor('BACK SQUAT')]: 'HACK SQUAT', ...otherPin } }))
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('8 exercises · ~')
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('· edited')

    const sheet = await openExercises(page, 'Lower Body #1')
    expect(await rowNames(sheet)).toEqual(['Romanian Deadlift', 'Hack Squat', ...PLAN.slice(2).map(pretty), 'Cable Curl'])
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 1 swapped · your order')

    // "Keep My Changes" keeps them
    await sheet.getByRole('button', { name: 'Reset All Changes' }).click()
    const ask = sheetWith(page, 'Are you sure?')
    await expect(ask.getByText('Are you sure?')).toBeVisible()
    await expect(ask.getByText('Lower Body #1 goes back to the program: 1 added · 1 swapped · the program’s order undone.')).toBeVisible()
    await ask.getByRole('button', { name: 'Keep My Changes' }).click()
    await expect(ask).toHaveCount(0)
    expect((await saved(page)).routines[ROUTINE]).toEqual({ added: ['CABLE CURL'], order })

    await sheet.getByRole('button', { name: 'Reset All Changes' }).click()
    await ask.getByRole('button', { name: 'Reset All Changes' }).click()
    await expect.poll(async () => (await saved(page)).routines).toEqual({})
    // only this workout's pins go
    expect((await saved(page)).pins).toEqual(otherPin)
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await page.keyboard.press('Escape')
    await expect(workoutRow(page, 'Lower Body #1')).not.toContainText('edited')
  })

  test('Cancel puts back everything changed in this edit (and only that)', async ({ page }) => {
    const before = { [pinFor('CRUNCH')]: 'CABLE CRUNCH' }
    await open(page, user({ pins: before }))
    const sheet = await openExercises(page, 'Lower Body #1')
    const original = await rowNames(sheet)
    expect(original.at(-1)).toBe('Cable Crunch')
    await startEditing(sheet)

    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    await swapIn(page, sheet, 'LEG EXTENSION', 'GOBLET SQUAT')
    await addFromPicker(page, 'cable curl', 'Cable Curl')
    await expect.poll(() => rowNames(sheet)).toContain('Cable Curl')
    await expect.poll(async () => Object.keys((await saved(page)).pins).length).toBe(2)

    await cancelPill(sheet).click()
    await expect(editPill(sheet)).toBeVisible()
    await expect(page.getByText('Keep these changes?')).toHaveCount(0)
    const s = await saved(page)
    expect(s.routines).toEqual({})
    expect(s.pins).toEqual(before)
    await expect.poll(() => rowNames(sheet)).toEqual(original)
  })
})

/* ------------------------------------------------------------------ Home: swipe actions */

test.describe('Home: swipe actions', () => {
  test('a done row: Exercises on both sides, Delete asks and then removes the log', async ({ page }) => {
    await open(page, user({ completed: { upperlower: { 1: [0] } }, sessions: [sessionLog('upperlower', 1, 0)] }))
    await expect(page.getByText('1/4')).toBeVisible()
    const row = workoutRow(page, 'Lower Body #1')
    await expect(row.locator('.swipe-actions.trailing').getByRole('button')).toHaveText(['Exercises', 'Delete'])

    // right: Exercises (a done workout's drawer offers to do it again)
    let sheet = await openExercises(page, 'Lower Body #1', 'leading')
    await expect(sheet.getByRole('button', { name: 'Do it again' })).toBeVisible()
    await page.keyboard.press('Escape')
    await noSheet(page)

    // left: Exercises too
    sheet = await openExercises(page, 'Lower Body #1', 'trailing')
    await expect(sheet.getByRole('button', { name: 'Do it again' })).toBeVisible()
    await page.keyboard.press('Escape')
    await noSheet(page)

    // left: Delete — asks first
    await swipe(page, row, -130)
    await swipeAction(row, 'trailing', 'Delete').click()
    const ask = sheetWith(page, 'Delete Lower Body #1?')
    await expect(ask.getByText('Delete Lower Body #1?')).toBeVisible()
    await ask.getByRole('button', { name: 'Delete Workout' }).click()
    await expect.poll(async () => (await saved(page)).sessions).toEqual([])
    expect((await saved(page)).completed).toEqual({ upperlower: { 1: [] } })
    await expect(page.getByText('0/4')).toBeVisible()
    // the row is a workout to do again
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('7 exercises')
  })

  test('the in-progress row: Exercises on both sides, Discard asks and then drops the workout', async ({ page }) => {
    await open(page, user({ session: running() }))
    const row = workoutRow(page, 'In progress')
    await expect(row).toContainText('Lower Body #1')
    await expect(row.locator('.swipe-actions.trailing').getByRole('button')).toHaveText(['Exercises', 'Discard'])
    await expect(row.locator('.swipe-actions.leading').getByRole('button')).toHaveText(['Exercises'])

    // right: Exercises
    await openExercises(page, 'Lower Body #1', 'leading', row)
    await page.keyboard.press('Escape')
    await noSheet(page)

    // left: Exercises
    await openExercises(page, 'Lower Body #1', 'trailing', row)
    await page.keyboard.press('Escape')
    await noSheet(page)

    // left: Discard — asks first
    await swipe(page, row, -130)
    await swipeAction(row, 'trailing', 'Discard').click()
    const ask = sheetWith(page, 'Discard this workout?')
    await expect(ask.getByText('Discard this workout?')).toBeVisible()
    await ask.getByRole('button', { name: 'Discard Workout' }).click()
    await expect.poll(() => savedSession(page)).toBeNull()
    await expect(workoutRow(page, 'In progress')).toHaveCount(0)
  })

  test('swiping a row yourself means the swipe is learned', async ({ page }) => {
    await open(page, user())
    await swipe(page, workoutRow(page, 'Upper Body #1'), -130)
    await expect.poll(async () => (await saved(page)).swipeLearned).toBe(true)
  })
})

/* ------------------------------------------------------------------ Home: the swipe hint */

/** where a row's content sits, and how visible its trailing actions are */
const peekState = (row: Locator) =>
  row.evaluate((el) => {
    const content = el.querySelector('.swipe-content')!
    const strip = el.querySelector('.swipe-actions.trailing')!
    return { x: new DOMMatrixReadOnly(getComputedStyle(content).transform).m41, opacity: Number(getComputedStyle(strip).opacity) }
  })

async function expectPeek(page: Page, title: string, still: string) {
  const row = workoutRow(page, title)
  const other = workoutRow(page, still)
  // it slides left on its own far enough to show its action…
  await expect
    .poll(
      async () => {
        const [p, o] = [await peekState(row), await peekState(other)]
        return p.x < -60 && p.opacity > 0.9 && o.x === 0
      },
      { intervals: [40], timeout: 6_000 },
    )
    .toBe(true)
  // …and comes back
  await expect.poll(async () => (await peekState(row)).x, { intervals: [100], timeout: 4_000 }).toBe(0)
  expect((await peekState(row)).opacity).toBe(0)
}

test.describe('Home: the swipe hint', () => {
  // the hint is a motion: it doesn't play when motion is reduced
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  test('until the swipe is learned, the first not-done row peeks open by itself and comes back', async ({ page }) => {
    await open(page, user())
    await expectPeek(page, 'Lower Body #1', 'Upper Body #1')
  })

  test('the hint skips done rows', async ({ page }) => {
    await open(page, user({ completed: { upperlower: { 1: [0] } }, sessions: [sessionLog('upperlower', 1, 0)] }))
    await expectPeek(page, 'Upper Body #1', 'Lower Body #1')
  })

  test('?debug=peek plays it even after the swipe is learned', async ({ page }) => {
    await open(page, user({ swipeLearned: true }), '/?debug=peek')
    await expectPeek(page, 'Lower Body #1', 'Upper Body #1')
  })
})

/* ------------------------------------------------------------------ during a workout: the overview */

test.describe('during a workout: the overview drawer', () => {
  test('reordering keeps the exercise you’re on current', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running(firstDone()) }))
    await startEditing(sheet)

    // the current one moves down two places
    await moveRow(sheet, 'Romanian Deadlift', 'Leg Extension')
    await expect.poll(() => sessionNames(page)).toEqual(['BACK SQUAT', 'BARBELL HIP THRUST', 'LEG EXTENSION', 'ROMANIAN DEADLIFT', ...PLAN.slice(4)])
    let s = (await savedSession(page))!
    expect(s.current).toBe(3)
    expect(s.status[0]).toBe('done')

    // another one jumps over it, from below to the top
    await moveRow(sheet, 'Crunch', 'Back Squat')
    await expect.poll(async () => (await sessionNames(page))[0]).toBe('CRUNCH')
    s = (await savedSession(page))!
    expect(s.exercises[s.current].name).toBe('ROMANIAN DEADLIFT')
    expect(s.current).toBe(4)
    // the done exercise's progress moved with it
    expect(s.status[1]).toBe('done')
    expect(s.setsDone[1]).toBe(3)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · new order')

    // today only
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    const ask = sheetWith(page, 'Keep these changes?')
    await expect(ask).toBeVisible()
    await ask.getByRole('button', { name: 'Just Today' }).click()
    await expect(editPill(sheet)).toBeVisible()
    expect((await saved(page)).routines).toEqual({})
    await expect(sheetRow(sheet, 'Romanian Deadlift').getByText('Current')).toBeVisible()
  })

  test('swap, add and reorder, then Done → Every Time keeps them for every Lower Body #1', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running() }))
    await startEditing(sheet)
    await swapIn(page, sheet, 'ROMANIAN DEADLIFT', 'GLUTE HAM RAISE')
    await expect.poll(async () => (await savedSession(page))?.swaps[1]).toBe('GLUTE HAM RAISE')
    expect(await tint(sheet, 'Glute Ham Raise')).toBe('swap')

    await moveRow(sheet, 'Back Squat', 'Glute Ham Raise')
    await expect.poll(() => sessionNames(page)).toEqual(['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2)])

    await addFromPicker(page, 'cable curl', 'Cable Curl')
    const today = ['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2), 'CABLE CURL']
    await expect.poll(() => sessionNames(page)).toEqual(today)
    expect((await savedSession(page))?.added.at(-1)).toBe(true)
    expect(await tint(sheet, 'Cable Curl')).toBe('added')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 1 swapped · new order')
    // nothing is kept for good yet
    expect((await saved(page)).routines).toEqual({})
    expect((await saved(page)).pins).toEqual({})

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    const ask = sheetWith(page, 'Keep these changes?')
    await expect(ask).toBeVisible()
    await expect(ask.getByText('Use them every time you do Lower Body #1, or just today.')).toBeVisible()
    await ask.getByRole('button', { name: 'Every Time' }).click()
    await expect(editPill(sheet)).toBeVisible()
    const s = await saved(page)
    expect(s.routines).toEqual({ [ROUTINE]: { added: ['CABLE CURL'], order: today } })
    expect(s.pins).toEqual({ [pinFor('ROMANIAN DEADLIFT')]: 'GLUTE HAM RAISE' })
    // today's workout is untouched by saving it
    expect(await sessionNames(page)).toEqual(today)
  })

  test('Done → Just Today keeps the changes for today only', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running() }))
    await startEditing(sheet)
    await swapIn(page, sheet, 'ROMANIAN DEADLIFT', 'GLUTE HAM RAISE')
    await addFromPicker(page, 'cable curl', 'Cable Curl')
    await expect.poll(() => sessionNames(page)).toEqual([...PLAN, 'CABLE CURL'])

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await sheetWith(page, 'Keep these changes?').getByRole('button', { name: 'Just Today' }).click()
    await expect(editPill(sheet)).toBeVisible()
    const s = await saved(page)
    expect(s.routines).toEqual({})
    expect(s.pins).toEqual({})
    const ses = (await savedSession(page))!
    expect(ses.swaps[1]).toBe('GLUTE HAM RAISE')
    expect(ses.exercises.at(-1)!.name).toBe('CABLE CURL')
  })

  test('Cancel puts today’s workout back as it was before Edit', async ({ page }) => {
    const before = running(firstDone())
    const sheet = await openOverview(page, user({ session: before }))
    await startEditing(sheet)
    await moveRow(sheet, 'Romanian Deadlift', 'Back Squat')
    await swapIn(page, sheet, 'LEG EXTENSION', 'GOBLET SQUAT')
    await addFromPicker(page, 'cable curl', 'Cable Curl')
    await expect.poll(() => sessionNames(page)).toEqual(['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2), 'CABLE CURL'])

    await cancelPill(sheet).click()
    await expect(editPill(sheet)).toBeVisible()
    await expect(page.getByText('Keep these changes?')).toHaveCount(0)
    const s = await saved(page)
    expect(s.session).toEqual(before)
    expect(s.routines).toEqual({})
    expect(s.pins).toEqual({})
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    await expect(sheetRow(sheet, 'Romanian Deadlift').getByText('Current')).toBeVisible()
  })

  test('Reset All Changes puts the program back: swaps and additions undone, done exercises stay', async ({ page }) => {
    // today: Back Squat done as Hack Squat, an addition done, Leg Extension moved up (and current),
    // Romanian Deadlift swapped, and an addition still to do
    const names = ['BACK SQUAT', 'CABLE CURL', 'LEG EXTENSION', 'ROMANIAN DEADLIFT', 'BARBELL HIP THRUST', 'LYING LEG CURL', 'MACHINE SEATED HIP ABDUCTION', 'CRUNCH', 'PLANK']
    const ses = running(
      {
        ...firstDone(names, 2),
        swaps: names.map((n) => (n === 'BACK SQUAT' ? 'HACK SQUAT' : n === 'ROMANIAN DEADLIFT' ? 'GLUTE HAM RAISE' : null)),
      },
      names,
    )
    const sheet = await openOverview(page, user({ session: ses }))
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 1 swapped · new order')

    await sheet.getByRole('button', { name: 'Reset All Changes' }).click()
    const ask = sheetWith(page, 'Are you sure?')
    await expect(ask).toBeVisible()
    await expect(ask.getByText('Today’s Lower Body #1 goes back to the program: 1 added · 1 swapped · the order undone. Exercises you’ve done stay.')).toBeVisible()
    await ask.getByRole('button', { name: 'Reset All Changes' }).click()

    await expect.poll(() => sessionNames(page)).toEqual([...PLAN, 'CABLE CURL'])
    const s = (await savedSession(page))!
    expect(s.status).toEqual(['done', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending', 'done'])
    expect(s.swaps).toEqual(['HACK SQUAT', null, null, null, null, null, null, null])
    expect(s.added).toEqual([false, false, false, false, false, false, false, true])
    expect(s.exercises[s.current].name).toBe('LEG EXTENSION')
    await expect.poll(() => rowNames(sheet)).toEqual(['Hack Squat', ...PLAN.slice(1).map(pretty), 'Cable Curl'])
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)

    // today is the routine again: nothing to keep, so Done doesn't ask
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    await expect(page.getByText('Keep these changes?')).toHaveCount(0)
    expect((await saved(page)).routines).toEqual({})
  })

  test('Done doesn’t ask when a reorder is put back', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running() }))
    await startEditing(sheet)
    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    await expect.poll(async () => (await sessionNames(page))[1]).toBe('BACK SQUAT')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · new order')
    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    await expect.poll(() => sessionNames(page)).toEqual(PLAN)
    await expect(subLine(sheet)).toHaveText('Drag to reorder')

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    await expect(page.getByText('Keep these changes?')).toHaveCount(0)
  })

  test('Done doesn’t ask after a swap is undone by Reset All Changes', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running() }))
    await startEditing(sheet)
    await swapIn(page, sheet, 'ROMANIAN DEADLIFT', 'GLUTE HAM RAISE')
    await expect.poll(async () => (await savedSession(page))?.swaps[1]).toBe('GLUTE HAM RAISE')

    await sheet.getByRole('button', { name: 'Reset All Changes' }).click()
    await sheetWith(page, 'Are you sure?').getByRole('button', { name: 'Reset All Changes' }).click()
    await expect.poll(async () => (await savedSession(page))?.swaps[1]).toBeNull()

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    await expect(page.getByText('Keep these changes?')).toHaveCount(0)
    expect((await saved(page)).pins).toEqual({})
  })

  test('Done doesn’t ask when today already is the routine (a routine edit, used as is)', async ({ page }) => {
    // the routine has Cable Curl added; today's workout was started with it
    const sheet = await openOverview(page, user({ routines: { [ROUTINE]: { added: ['CABLE CURL'] } }, session: running({}, [...PLAN, 'CABLE CURL']) }))
    await startEditing(sheet)
    await moveRow(sheet, 'Romanian Deadlift', 'Back Squat')
    await expect.poll(async () => (await sessionNames(page))[0]).toBe('ROMANIAN DEADLIFT')
    // (the summary is against the program, so the routine's addition shows too)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · new order')
    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    await expect.poll(() => sessionNames(page)).toEqual([...PLAN, 'CABLE CURL'])
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added')

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    await expect(page.getByText('Keep these changes?')).toHaveCount(0)
  })

  test('a long list scrolls inside the drawer; dragging a row to the bottom edge scrolls it and the row lands last', async ({ page }) => {
    const extra = ['CABLE CURL', 'HAMMER CURL', 'PLANK', 'DEADLIFT', 'STANDING CALF RAISE']
    const names = [...PLAN, ...extra]
    const sheet = await openOverview(page, user({ session: running({}, names) }))
    const scroller = sheet.locator('.sheet-scroll')

    // the list is taller than its box: it scrolls, the sheet doesn't
    const box = await scroller.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }))
    expect(box.scroll).toBeGreaterThan(box.client + 100)
    // bring the last row into view: only the list moves — the title above and the button below stay put
    const title = sheet.getByText('Lower Body #1', { exact: true })
    const footer = sheet.getByRole('button', { name: 'Finish Workout Now' })
    const [t0, f0, s0] = [(await title.boundingBox())!.y, (await footer.boundingBox())!.y, (await sheetBox(sheet)).y]
    await sheetRow(sheet, 'Standing Calf Raise').scrollIntoViewIfNeeded()
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(100)
    expect(await sheet.evaluate((el) => (el.matches('.sheet') ? el : el.querySelector('.sheet')!).scrollTop)).toBe(0)
    expect((await sheetBox(sheet)).y).toBe(s0)
    expect((await title.boundingBox())!.y).toBe(t0)
    expect((await footer.boundingBox())!.y).toBe(f0)
    await scroller.evaluate((el) => (el.scrollTop = 0))

    await startEditing(sheet)
    // hold Back Squat (the current one) at the bottom edge of the list until it has scrolled to the end
    const from = await centre(sheet.getByRole('button', { name: 'Reorder Back Squat', exact: true }))
    const area = (await scroller.boundingBox())!
    const atEnd = () => scroller.evaluate((el) => Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight)
    await drag(page, from, { x: from.x, y: area.y + area.height - 12 }, 20, () => expect.poll(atEnd, { intervals: [50] }).toBe(true))

    await expect.poll(() => sessionNames(page)).toEqual([...PLAN.slice(1), ...extra, 'BACK SQUAT'])
    const s = (await savedSession(page))!
    expect(s.current).toBe(names.length - 1)
    await expect.poll(async () => (await rowNames(sheet)).at(-1)).toBe('Back Squat')
  })
})

/* ------------------------------------------------------------------ closing mid-edit */

test.describe('closing the drawer mid-edit', () => {
  /** the question that closing with changes asks */
  const closeQuestion = (page: Page) => sheetWith(page, 'Keep your changes?')

  test('with nothing changed, it just closes', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await page.keyboard.press('Escape')
    await noSheet(page)
  })

  test('from Home: Save Changes or Discard Changes; tapping away goes back to editing', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    const moved = ['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2)]
    await expect.poll(async () => (await saved(page)).routines).toEqual({ [ROUTINE]: { order: moved } })

    await page.keyboard.press('Escape')
    const q = closeQuestion(page)
    await expect(q.getByText('Save what you changed in Lower Body #1, or discard it.')).toBeVisible()
    // edits from Home are the routine's already: no "just today"
    await expect(q.getByRole('button')).toHaveText(['Save Changes', 'Discard Changes'])
    await settled(q)

    // tapping away from the question goes back to editing, nothing lost
    await tapAbove(page, q)
    await expect(closeQuestion(page)).toHaveCount(0)
    await expect(cancelPill(sheet)).toBeVisible()
    expect((await saved(page)).routines).toEqual({ [ROUTINE]: { order: moved } })

    await page.keyboard.press('Escape')
    await closeQuestion(page).getByRole('button', { name: 'Save Changes' }).click()
    await noSheet(page)
    expect((await saved(page)).routines).toEqual({ [ROUTINE]: { order: moved } })
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('· edited')
  })

  test('from Home: Discard Changes puts the workout back as it was before Edit', async ({ page }) => {
    await open(page, user({ pins: { [pinFor('LEG PRESS')]: 'WALKING LUNGE' } }))
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await swapIn(page, sheet, 'BACK SQUAT', 'HACK SQUAT')
    await expect.poll(async () => Object.keys((await saved(page)).pins).length).toBe(2)

    await page.keyboard.press('Escape')
    await closeQuestion(page).getByRole('button', { name: 'Discard Changes' }).click()
    await noSheet(page)
    const s = await saved(page)
    expect(s.pins).toEqual({ [pinFor('LEG PRESS')]: 'WALKING LUNGE' })
    expect(s.routines).toEqual({})
  })

  // (Swiping a Silk sheet down is native scrolling, which Playwright can't drive in mobile WebKit — it has no touch
  // moves and no mouse wheel there — so this covers the other way out: a tap outside the drawer.)
  test('tapping outside the drawer mid-edit asks too, and the drawer stays up', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    const at = await sheetBox(sheet)
    await tapAbove(page, sheet)

    await expect(closeQuestion(page)).toBeVisible()
    await appRecedes(page)
    await page.keyboard.press('Escape')
    // still open, where it was, still editing
    await expect(closeQuestion(page)).toHaveCount(0)
    await expect(cancelPill(sheet)).toBeVisible()
    expect((await sheetBox(sheet)).y).toBe(at.y)
    await appRecedes(page)
  })

  test('during a workout: Every Time keeps the changes for every Lower Body #1, and closes', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running() }))
    await startEditing(sheet)
    await swapIn(page, sheet, 'BACK SQUAT', 'HACK SQUAT')

    await page.keyboard.press('Escape')
    const q = closeQuestion(page)
    await expect(q.getByRole('button', { name: 'Just Today' })).toBeVisible()
    await q.getByRole('button', { name: 'Every Time' }).click()
    await noSheet(page)
    expect((await saved(page)).pins).toEqual({ [pinFor('BACK SQUAT')]: 'HACK SQUAT' })
    expect((await savedSession(page))!.swaps[0]).toBe('HACK SQUAT')
  })

  test('during a workout: Just Today keeps them for today only, and closes', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running() }))
    await startEditing(sheet)
    await swapIn(page, sheet, 'BACK SQUAT', 'HACK SQUAT')

    await page.keyboard.press('Escape')
    await closeQuestion(page).getByRole('button', { name: 'Just Today' }).click()
    await noSheet(page)
    expect((await saved(page)).pins).toEqual({})
    expect((await savedSession(page))!.swaps[0]).toBe('HACK SQUAT')
  })

  test('during a workout: Discard Changes puts today’s workout back, and closes', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running() }))
    const before = await savedSession(page)
    await startEditing(sheet)
    await swapIn(page, sheet, 'BACK SQUAT', 'HACK SQUAT')
    await addFromPicker(page, 'cable curl', 'Cable Curl')
    await expect.poll(() => sessionNames(page)).toEqual([...PLAN, 'CABLE CURL'])

    await page.keyboard.press('Escape')
    await closeQuestion(page).getByRole('button', { name: 'Discard Changes' }).click()
    await noSheet(page)
    expect(await savedSession(page)).toEqual(before)
    expect((await saved(page)).pins).toEqual({})
  })
})

/* ------------------------------------------------------------------ All workouts */

test.describe('All workouts', () => {
  test('a workout’s drawer opens from its row, and Start starts it', async ({ page }) => {
    await open(page, user())
    await toAllWorkouts(page)

    const sheet = await openExercises(page, 'Upper Body #1')
    await appRecedes(page)
    await expect(subLine(sheet)).toContainText('Week 1 · 7 exercises')
    expect((await rowNames(sheet))[0]).toBe('Barbell Bench Press')
    await sheet.getByRole('button', { name: 'Start Upper Body #1' }).click()

    await expect(page.getByRole('button', { name: 'Skip the warm-up' })).toBeVisible()
    await expect(page.getByText('Upper Body #1 · Week 1')).toBeVisible()
    const s = (await savedSession(page))!
    expect([s.program, s.week, s.day]).toEqual(['upperlower', 1, 1])
  })
})
