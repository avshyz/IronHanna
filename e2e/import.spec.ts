import { expect, live, noSheet, open, openWorkout, running, saved, screenSettled, settingsButton, shows, tapIn, test, topSheet, type Json, user } from './fixtures'
import type { Page } from '@playwright/test'

/**
 * Settings → Import weights: working weights read out of a JSON file.
 *
 * Weights are one per exercise in the store, so an import reaches every path and every week — the point of the
 * feature. Nothing is kept until the last button (CLAUDE.md rule 2): the review stages the file, and leaving
 * throws it away. Sets, reps and rest are never touched by an import.
 */

/** Home → Settings → Import weights, on the file step */
async function toImport(page: Page, state: Json = user()) {
  await open(page, state)
  await settingsButton(page).click()
  await expect(topSheet(page).getByText('Settings', { exact: true })).toBeVisible()
  await tapIn(topSheet(page), /Import weights/)
  await expect(page.getByRole('button', { name: 'Review the file' })).toBeVisible()
  await screenSettled(page)
}

const field = (page: Page) => page.getByRole('textbox', { name: 'Paste the JSON' })
const primary = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
/** the screen's own back button (rows carry exercise names that read as "Back …" too) */
const back = (page: Page) => page.getByRole('button', { name: 'Back', exact: true })

/** paste a file and read it: on to the review */
async function review(page: Page, file: unknown) {
  await field(page).fill(typeof file === 'string' ? file : JSON.stringify(file))
  await primary(page, 'Review the file').click()
}

const row = (page: Page, text: string) => page.locator('.import-row').filter({ hasText: text })

test.describe('import weights', () => {
  test('a pasted file sets every weight it names, and only once Set is tapped', async ({ page }) => {
    await toImport(page)
    await review(page, {
      unit: 'kg',
      exercises: [
        { ex: 'Back Squat', weight: 60 },
        { ex: 'LAT PULLDOWN', weight: 35, note: '10 reps' },
      ],
    })

    // both names matched, so both are ready — and the file's note is what the row says about it
    await expect(page.getByText('2 ready', { exact: true })).toBeVisible()
    await expect(row(page, 'Back Squat')).toContainText('60 kg')
    await expect(row(page, 'Lat Pulldown')).toContainText('10 reps')

    // a staging ground (rule 2): nothing is kept, and nothing is on screen anywhere else, until Set
    expect((await saved(page)).weights).toEqual({})
    expect((await live(page)).weights).toEqual({})

    await primary(page, 'Set 2 weights').click()
    await expect(settingsButton(page)).toBeVisible()
    expect((await saved(page)).weights).toEqual({ 'BACK SQUAT': 60, 'LAT PULLDOWN': 35 })
  })

  test('one import reaches all three paths: a Full Body workout reads a weight the file set', async ({ page }) => {
    // on Full Body, in a workout of it — the file below is just a list of exercises, with no path in it at all
    const names = ['BACK SQUAT', 'BARBELL BENCH PRESS', 'LAT PULLDOWN']
    const state = user({ program: 'fullbody', session: running({ program: 'fullbody', day: 0 }, names), weeklyGoal: 3 })
    await toImport(page, state)
    await review(page, { exercises: [{ ex: 'Back Squat', weight: 57.5 }] })
    await primary(page, 'Set 1 weight').click()
    await expect(settingsButton(page)).toBeVisible()

    // the workout in progress is Full Body #1: its Back Squat now carries the imported weight
    await openWorkout(page, state)
    await shows(page, 'Weight', '57.5 kg')
  })

  test('pounds in the file are kept as kilograms', async ({ page }) => {
    await toImport(page)
    await review(page, { unit: 'lb', exercises: [{ ex: 'Back Squat', weight: 100 }] })
    // shown at the nearest plate step, as any weight set in the other unit is (lib/units.ts shownWeight)
    await expect(row(page, 'Back Squat')).toContainText('45 kg')
    await primary(page, 'Set 1 weight').click()
    await expect(settingsButton(page)).toBeVisible()
    expect((await saved(page)).weights['BACK SQUAT']).toBeCloseTo(45.359237, 6)
  })

  test('a name the app doesn’t know waits for an exercise, and is skipped if none is chosen', async ({ page }) => {
    await toImport(page)
    await review(page, {
      exercises: [
        { ex: 'Beinbeuger', weight: 22.5, note: '12 reps' },
        { ex: 'Back Squat', weight: 60 },
      ],
    })

    // one matched, one didn't: only the matched one would be set
    await expect(page.getByText('1 ready · 1 to check', { exact: true })).toBeVisible()
    await expect(row(page, 'Beinbeuger')).toContainText('Not in the app')
    await expect(primary(page, 'Set 1 weight')).toBeVisible()

    // say which exercise it is: the row settles and joins the ready ones
    await row(page, 'Beinbeuger').getByRole('button', { name: /choose an exercise/ }).click()
    const picker = topSheet(page)
    await expect(picker.getByText('“Beinbeuger” in the file — 12 reps')).toBeVisible()
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('lying leg curl')
    await tapIn(picker, 'Add Lying Leg Curl')
    await expect(page.getByText('2 ready', { exact: true })).toBeVisible()

    await primary(page, 'Set 2 weights').click()
    await expect(settingsButton(page)).toBeVisible()
    expect((await saved(page)).weights).toEqual({ 'BACK SQUAT': 60, 'LYING LEG CURL': 22.5 })
  })

  test('an unmatched name can be left out: it stops asking, and leaving no longer asks either', async ({ page }) => {
    await toImport(page)
    await review(page, { exercises: [{ ex: 'Beinbeuger', weight: 22.5 }, { ex: 'Back Squat', weight: 60 }] })
    await expect(page.getByText('1 ready · 1 to check', { exact: true })).toBeVisible()

    await row(page, 'Beinbeuger').getByRole('button', { name: 'Skip Beinbeuger' }).click()
    // settled: it leaves the rows to check and eases down into its own section (so wait for the leaving copy)
    await expect(page.getByText('1 ready · 1 left out', { exact: true })).toBeVisible()
    await expect(row(page, 'Beinbeuger')).toHaveCount(1)
    await expect(row(page, 'Beinbeuger')).toContainText('Left out')

    // settled, so Back just leaves: no question about a name left over
    await expect(primary(page, 'Set 1 weight')).toBeVisible()
    await back(page).click()
    await expect(settingsButton(page)).toBeVisible()
    await noSheet(page)
    expect((await saved(page)).weights).toEqual({})
  })

  test('a row can be skipped and put back; a skipped one is never kept', async ({ page }) => {
    await toImport(page)
    await review(page, {
      exercises: [
        { ex: 'Back Squat', weight: 60 },
        { ex: 'Leg Press', weight: 100 },
      ],
    })
    await row(page, 'Leg Press').getByRole('button', { name: 'Skip Leg Press' }).click()
    await expect(primary(page, 'Set 1 weight')).toBeVisible()
    await row(page, 'Leg Press').getByRole('button', { name: 'Put Leg Press back' }).click()
    await expect(primary(page, 'Set 2 weights')).toBeVisible()

    await row(page, 'Leg Press').getByRole('button', { name: 'Skip Leg Press' }).click()
    await primary(page, 'Set 1 weight').click()
    await expect(settingsButton(page)).toBeVisible()
    expect((await saved(page)).weights).toEqual({ 'BACK SQUAT': 60 })
  })

  test('an exercise the file names twice keeps the last of them', async ({ page }) => {
    await toImport(page)
    await review(page, {
      exercises: [
        { ex: 'Single-Arm Pulldown', weight: 85 },
        { ex: 'Single-Arm Pulldown', weight: 35 },
      ],
    })
    await expect(page.getByText('Mentioned twice', { exact: true })).toBeVisible()
    await primary(page, 'Set 1 weight').click()
    await expect(settingsButton(page)).toBeVisible()
    expect((await saved(page)).weights).toEqual({ 'SINGLE-ARM PULLDOWN': 35 })
  })

  test('an import never touches sets, reps or rest', async ({ page }) => {
    await toImport(page, user({ tweaks: { 'upperlower|0|BACK SQUAT': { sets: { plan: 3, value: 4 } } } }))
    await review(page, { exercises: [{ ex: 'Back Squat', weight: 60 }] })
    await primary(page, 'Set 1 weight').click()
    await expect(settingsButton(page)).toBeVisible()
    const s = await saved(page)
    expect(s.weights).toEqual({ 'BACK SQUAT': 60 })
    // the one tweak that was there is exactly as it was, and no others were written
    expect(s.tweaks).toEqual({ 'upperlower|0|BACK SQUAT': { sets: { plan: 3, value: 4 } } })
    expect(s.routines).toEqual({})
  })

  test('a file that isn’t JSON says so, and reads nothing', async ({ page }) => {
    await toImport(page)
    await review(page, '{ "exercises": [ { "ex": "Back Squat" ')
    await expect(page.getByRole('alert')).toContainText('isn’t valid JSON')
    // still on the file step, nothing staged
    await expect(primary(page, 'Review the file')).toBeVisible()

    // an entry with no weight is named, so it can be fixed
    await review(page, { exercises: [{ ex: 'Back Squat' }] })
    await expect(page.getByRole('alert')).toContainText('“Back Squat” has no weight')
  })

  test('leaving with a name still unmatched asks first, and keeps nothing', async ({ page }) => {
    await toImport(page)
    await review(page, { exercises: [{ ex: 'Beinbeuger', weight: 22.5 }, { ex: 'Back Squat', weight: 60 }] })
    await back(page).click()

    const ask = topSheet(page)
    await expect(ask.getByText('Leave the import?')).toBeVisible()
    await tapIn(ask, 'Keep Going')
    // still on the review, as it was
    await expect(primary(page, 'Set 1 weight')).toBeVisible()

    await back(page).click()
    await tapIn(topSheet(page), 'Discard')
    await expect(settingsButton(page)).toBeVisible()
    expect((await saved(page)).weights).toEqual({})
  })

  test('with every name matched, Back just leaves — and keeps nothing', async ({ page }) => {
    await toImport(page)
    await review(page, { exercises: [{ ex: 'Back Squat', weight: 60 }] })
    await back(page).click()
    await expect(settingsButton(page)).toBeVisible()
    expect((await saved(page)).weights).toEqual({})
  })

  test('a map of names to weights is read too, and a 0 means just the bar', async ({ page }) => {
    await toImport(page)
    await review(page, { weights: { 'BARBELL BENT OVER ROW': 0, 'LEG PRESS': 109 } })
    await expect(row(page, 'Barbell Bent Over Row')).toContainText('Bar only')
    await primary(page, 'Set 2 weights').click()
    await expect(settingsButton(page)).toBeVisible()
    expect((await saved(page)).weights).toEqual({ 'BARBELL BENT OVER ROW': 0, 'LEG PRESS': 109 })
  })

  test('a weight already set is shown as what it would replace', async ({ page }) => {
    await toImport(page, user({ weights: { 'BACK SQUAT': 50 } }))
    await review(page, { exercises: [{ ex: 'Back Squat', weight: 60 }] })
    await expect(row(page, 'Back Squat')).toContainText('Was 50 kg')
    await primary(page, 'Set 1 weight').click()
    await expect(settingsButton(page)).toBeVisible()
    expect((await saved(page)).weights).toEqual({ 'BACK SQUAT': 60 })
  })
})
