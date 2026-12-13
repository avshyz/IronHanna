import type { Locator, Page } from '@playwright/test'
import { appRecedes, cardOnGrey, centre, drag, expect, firstDone, type Json, lift, live, liveSession, LOWER_1, noSheet, open, openWorkout, pinFor, ROUTINE, running, saved, savedSession, sessionLog, settingsButton, settled, sheetBox, sheets, shows, step, swipe, tapAbove, tapIn, test, topSheet, toAllWorkouts, user, workoutRow } from './fixtures'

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
 * The workout drawer (a Silk page sheet), at rest, by its Edit / Cancel pill. (Not "the last dialog": the other
 * sheets — swap, the picker, the questions — open over it. While a question covers it, it's hidden from the
 * accessibility tree.)
 */
const drawer = (page: Page) => sheets(page).filter({ has: page.getByRole('button', { name: /^(Edit|Cancel editing)$/ }) })
/** another sheet, by something it says */
const sheetWith = (page: Page, text: string | RegExp) => sheets(page).filter({ hasText: text })

/** a swipe action under one side of a row: `trailing` shows on a left swipe, `leading` on a right one */
const swipeAction = (row: Locator, side: 'leading' | 'trailing', label: string) => row.locator(`.swipe-actions.${side}`).getByRole('button', { name: label, exact: true })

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
  // a tap, once the drawer is still (Playwright's click would scroll a sheet that's still moving away)
  await tapIn(sheet, /^Edit$/)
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

/**
 * While editing, a row's actions are behind a swipe: drag it open with the mouse, then tap the action. (`of`: the
 * row itself, when more than one shows that name.)
 */
async function rowAction(sheet: Locator, name: string, action: string, of = sheetRow(sheet, name)) {
  const page = sheet.page()
  const row = of.locator('.swipe-scroll')
  await settled(sheet)
  const box = (await row.boundingBox())!
  await drag(page, { x: box.x + box.width * 0.7, y: box.y + box.height / 2 }, { x: box.x + box.width * 0.7 - 180, y: box.y + box.height / 2 }, 12)
  const button = sheet.getByRole('button', { name: action, exact: true })
  await expect.poll(async () => (await button.boundingBox())?.x ?? -1).toBeGreaterThan(box.x)
  await tapIn(sheet, action)
}

/** swap a program exercise in the drawer for one of its alternatives */
async function swapIn(page: Page, sheet: Locator, planned: string, alt: string) {
  await rowAction(sheet, pretty(planned), `Swap ${pretty(planned)} for an alternative`)
  const swapSheet = sheetWith(page, `Swap ${pretty(planned)}`)
  await expect(swapSheet.getByText(`Swap ${pretty(planned)}`, { exact: true })).toBeVisible()
  await swapSheet.getByRole('button', { name: new RegExp(`^${pretty(alt)}`) }).click()
  await expect(sheetRow(sheet, pretty(alt))).toBeVisible()
}

/**
 * How far the picker's list is scrolled — after scrolling it to `to`, if given. It scrolls in the first element above
 * its search that scrolls (Silk's scroll view; our own sheet with ?debug=oursheet).
 */
const listScroll = (picker: Locator, to?: number) =>
  picker.locator('.picker-head').evaluate((el, to) => {
    let p = el.parentElement
    while (p && !(p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement
    if (!p) return -1
    if (to != null) p.scrollTop = to
    return p.scrollTop
  }, to)

/** Modify Exercises → search → pick */
async function addFromPicker(page: Page, query: string, name: string) {
  await drawer(page).getByRole('button', { name: 'Modify', exact: true }).click()
  const picker = sheetWith(page, /Modify exercises/)
  await expect(picker.getByText('Modify exercises', { exact: true })).toBeVisible()
  // once it has settled: just as a sheet comes to rest, Silk can send a focus in it back where it was, and the typing
  // goes nowhere
  await settled(picker)
  await picker.getByRole('searchbox', { name: 'Search exercises' }).fill(query)
  await picker.getByRole('button', { name: `Add ${name}`, exact: true }).click()
  // the picker closes (a key pressed while it's still going belongs to it)
  await expect(picker).toHaveCount(0)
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
/** today's exercises as the screen shows them (an edit's draft included) */
const sessionNames = async (page: Page) => (await liveSession(page))!.exercises.map((e) => e.name)

/* ------------------------------------------------------------------ Home: the drawer */

test.describe('Home: a workout’s drawer', () => {
  test('the video button is a plain link: it opens YouTube in a new page, and never with window.open', async ({ page, context }) => {
    // (opened with window.open, the home-screen app's in-app browser passes the link on to the YouTube app and stays
    // behind over this app, empty and white; a plain link goes straight to the YouTube app)
    await context.route(/youtube\.com/, (route) => route.fulfill({ contentType: 'text/html', body: '<title>YouTube</title>' }))
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await page.evaluate(() => {
      const w = window as unknown as { opens: number }
      w.opens = 0
      window.open = () => (w.opens++, null)
    })

    const link = sheet.getByRole('link', { name: 'Watch how to do Back Squat on YouTube' })
    await expect(link).toHaveAttribute('target', '_blank')
    const [video] = await Promise.all([context.waitForEvent('page'), link.click()])
    expect(video.url()).toBe('https://www.youtube.com/results?search_query=Back%20Squat%20how%20to%20proper%20form')
    expect(await page.evaluate(() => (window as unknown as { opens: number }).opens)).toBe(0)
    await video.close()

    // and the tap wasn't one on the row: the drawer is as it was
    await expect(sheet.getByRole('button', { name: 'Start Lower Body #1' })).toBeVisible()
  })

  test('swiping a not-done row opens its exercises in a page sheet, and the app recedes behind it', async ({ page }) => {
    await open(page, user())
    await appRecedes(page, false)

    const sheet = await openExercises(page, 'Lower Body #1')
    await appRecedes(page)
    await cardOnGrey(page)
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

  test('Start with another workout in progress asks over the drawer: backing out keeps it, starting opens the workout and the drawer goes', async ({ page }) => {
    await open(page, user({ session: running(firstDone()) }))
    const sheet = await openExercises(page, 'Upper Body #1')
    const drawerUp = page.locator('.silk-view.page').getByText('Upper / Lower · Week 1')

    await tapIn(sheet, 'Start Upper Body #1')
    const ask = topSheet(page)
    await expect(ask).toContainText('You have a workout in progress')
    await expect(drawerUp).toBeVisible()
    // backing out of the question (a tap above it): still in the drawer
    await tapAbove(page, ask)
    await expect(page.getByRole('dialog').filter({ hasText: 'You have a workout in progress' })).toHaveCount(0)
    await expect(drawerUp).toBeVisible()

    await tapIn(drawer(page), 'Start Upper Body #1')
    await tapIn(topSheet(page), 'Start Upper Body #1')
    await expect(page.getByRole('button', { name: 'Skip the warm-up' })).toBeVisible()
    await noSheet(page)
    expect(await savedSession(page)).toMatchObject({ program: 'upperlower', day: 1 })
  })

  test('Start turns into Done while editing — the same button — with Modify Exercises beside it, and back on Cancel', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    const addExercise = sheet.getByRole('button', { name: 'Modify', exact: true })
    const start = sheet.getByRole('button', { name: 'Start Lower Body #1' })
    await expect(addExercise).toBeHidden()
    const main = await start.elementHandle()

    await startEditing(sheet)
    const done = sheet.getByRole('button', { name: 'Done', exact: true })
    expect(await done.evaluate((el, was) => el === was, main)).toBe(true)
    await expect(start).toHaveCount(0)
    await expect(addExercise).toBeVisible()
    // side by side, the same size
    const [a, d] = [(await addExercise.boundingBox())!, (await done.boundingBox())!]
    expect(Math.abs(a.width - d.width)).toBeLessThan(1)
    expect(d.x).toBeGreaterThan(a.x + a.width)

    await cancelPill(sheet).click()
    await expect(start).toBeVisible()
    expect(await start.evaluate((el, was) => el === was, main)).toBe(true)
    await expect(addExercise).toBeHidden()
  })

  test('?debug=oursheet: our own page sheet — the app recedes into a black card on grey, Edit and Escape work', async ({ page }) => {
    await open(page, user(), '/?debug=oursheet')
    const sheet = await openExercises(page, 'Lower Body #1')
    await appRecedes(page)
    await cardOnGrey(page)

    await startEditing(sheet)
    await page.keyboard.press('Escape')
    await noSheet(page)
    await appRecedes(page, false)
  })

  test('the drawer lists the sets and reps you set for this workout', async ({ page }) => {
    await open(page, user({ tweaks: { [pinFor('BACK SQUAT')]: { sets: { plan: 3, value: 4 }, reps: { plan: 6, value: 5 } } } }))
    const sheet = await openExercises(page, 'Lower Body #1')
    await expect(sheetRow(sheet, 'Back Squat')).toContainText('4 × 5 reps')
    await expect(sheetRow(sheet, 'Romanian Deadlift')).toContainText('3 × 10 reps')
  })

  test('how long it takes, on its row and under the drawer’s title, counts the sets you set — a swap’s own, while it’s swapped', async ({ page }) => {
    // Back Squat is done as Hack Squat, at 4 sets (the 7 once set for Back Squat itself aren't the swap's)
    await open(
      page,
      user({
        pins: { [pinFor('BACK SQUAT')]: 'HACK SQUAT' },
        tweaks: { [pinFor('HACK SQUAT')]: { sets: { plan: 3, value: 4 } }, [pinFor('BACK SQUAT')]: { sets: { plan: 3, value: 7 } } },
      }),
    )
    // as the program has it: 50 minutes. With a fourth set of squats, after 3–4 minutes of rest: 54, so "~55".
    // (With Back Squat's own 7 sets it would be 67.)
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('7 exercises · ~55 min')
    const sheet = await openExercises(page, 'Lower Body #1')
    await expect(sheetRow(sheet, 'Hack Squat')).toContainText('4 × 6 reps')
    await expect(subLine(sheet)).toHaveText('Upper / Lower · Week 1 · 7 exercises · ~55 min')
  })

  test('while editing, a row’s edit button opens its numbers as wheels: sets, reps and rest for every Lower Body #1, and its weight', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await rowAction(sheet, 'Back Squat', 'Change sets, reps and rest of Back Squat')
    const tweakSheet = sheetWith(page, 'Kept for every Lower Body #1.')
    // the same wheels as on the exercise's page, open already; Cancel and Done are the drawer's own buttons
    await expect(tweakSheet.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
    await shows(tweakSheet, 'Sets', '3')
    await shows(tweakSheet, 'Weight', 'Not set')
    await step(tweakSheet, 'Sets', 1)
    await step(tweakSheet, 'Weight', 2)
    // a draft: nothing is kept until Done
    expect((await saved(page)).tweaks ?? {}).toEqual({})
    await tapIn(tweakSheet, 'Done')
    await expect(tweakSheet).toHaveCount(0)
    await expect(sheetRow(sheet, 'Back Squat')).toContainText('4 × 6 reps')
    await expect(subLine(sheet)).toContainText('1 adjusted')
    // still part of the drawer's edit: kept only by the drawer's Done
    expect((await saved(page)).tweaks ?? {}).toEqual({})
    expect((await saved(page)).weights ?? {}).toEqual({})

    // Cancel takes it back with the rest of the edit — the weight too
    await cancelPill(sheet).click()
    await expect(sheetRow(sheet, 'Back Squat')).toContainText('3 × 6 reps')
    expect((await saved(page)).tweaks ?? {}).toEqual({})
    expect((await saved(page)).weights ?? {}).toEqual({})

    // the drawer's Done keeps them
    await startEditing(sheet)
    await rowAction(sheet, 'Back Squat', 'Change sets, reps and rest of Back Squat')
    await step(tweakSheet, 'Sets', 1)
    await step(tweakSheet, 'Weight', 2)
    await tapIn(tweakSheet, 'Done')
    await expect(tweakSheet).toHaveCount(0)
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    expect((await saved(page)).tweaks).toEqual({ [pinFor('BACK SQUAT')]: { sets: { plan: 3, value: 4 } } })
    expect((await saved(page)).weights).toEqual({ 'BACK SQUAT': 5 })
  })

  test('a weight set in pounds is kept in kg, and comes back as the same pounds; in kilograms it shows at the nearest plate', async ({ page }) => {
    await open(page, user({ unit: 'lb' }))
    const numbers = async () => {
      const sheet = await openExercises(page, 'Lower Body #1')
      await startEditing(sheet)
      await rowAction(sheet, 'Back Squat', 'Change sets, reps and rest of Back Squat')
      return { sheet, tweakSheet: sheetWith(page, 'Kept for every Lower Body #1.') }
    }
    /** close what's open (the numbers, then the drawer), and switch the unit in Settings */
    const unit = async (name: 'Kilograms' | 'Pounds', open: { sheet: Locator; tweakSheet?: Locator }) => {
      if (open.tweakSheet) {
        await tapIn(open.tweakSheet, 'Cancel')
        await expect(open.tweakSheet).toHaveCount(0)
        await cancelPill(open.sheet).click()
      }
      await expect(editPill(open.sheet)).toBeVisible()
      await settled(open.sheet)
      await page.keyboard.press('Escape')
      await noSheet(page)
      await settingsButton(page).click()
      await tapIn(topSheet(page), name)
      await expect(topSheet(page).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
      await page.keyboard.press('Escape')
      await noSheet(page)
    }

    const { sheet, tweakSheet } = await numbers()
    await step(tweakSheet, 'Weight', 2)
    await shows(tweakSheet, 'Weight', '10 lb')
    await tapIn(tweakSheet, 'Done')
    await expect(tweakSheet).toHaveCount(0)
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    // 10 lb, in kg, unrounded
    expect((await saved(page)).weights['BACK SQUAT']).toBeCloseTo(4.5359, 4)

    await unit('Kilograms', { sheet })
    const inKg = await numbers()
    await shows(inKg.tweakSheet, 'Weight', '5 kg')
    await unit('Pounds', inKg)
    await shows((await numbers()).tweakSheet, 'Weight', '10 lb')
    expect((await saved(page)).weights['BACK SQUAT']).toBeCloseTo(4.5359, 4)
  })

  test('the numbers drawer is a draft: Cancel, or closing it without Done, keeps nothing; a changed number’s label puts it back', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    const change = () => rowAction(sheet, 'Back Squat', 'Change sets, reps and rest of Back Squat')
    await change()
    const tweakSheet = sheetWith(page, 'Kept for every Lower Body #1.')
    await step(tweakSheet, 'Reps', 1)
    await step(tweakSheet, 'Sets', -1)
    await expect(tweakSheet.getByRole('button', { name: 'Reset reps to 6' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(tweakSheet).toHaveCount(0)
    await expect(sheetRow(sheet, 'Back Squat')).toContainText('3 × 6 reps')
    expect((await saved(page)).tweaks ?? {}).toEqual({})

    // it opens again on the exercise as it is, not on what was thrown away
    await change()
    await shows(tweakSheet, 'Reps', '6')
    await shows(tweakSheet, 'Sets', '3')
    await expect(tweakSheet.getByRole('button', { name: 'Reset reps to 6' })).toHaveCount(0)
    // a changed number's label puts the program's number back, and so does stepping back to it
    await step(tweakSheet, 'Reps', 1)
    await tapIn(tweakSheet, 'Reset reps to 6')
    await shows(tweakSheet, 'Reps', '6')
    await expect(tweakSheet.getByRole('button', { name: 'Reset reps to 6' })).toHaveCount(0)
    await step(tweakSheet, 'Sets', -1)
    await step(tweakSheet, 'Sets', 1)
    await expect(tweakSheet.getByRole('button', { name: 'Reset sets to 3' })).toHaveCount(0)

    // Cancel throws the draft away too
    await step(tweakSheet, 'Rest', 1)
    await tapIn(tweakSheet, 'Cancel')
    await expect(tweakSheet).toHaveCount(0)
    await expect(sheetRow(sheet, 'Back Squat')).toContainText('3 × 6 reps')
    expect((await saved(page)).tweaks ?? {}).toEqual({})
  })

  test('a row shows only its grip while editing; its edit and swap are behind a swipe, and only while editing', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    const edit = sheet.getByRole('button', { name: 'Change sets, reps and rest of Back Squat' })
    const swapBtn = sheet.getByRole('button', { name: 'Swap Back Squat for an alternative' })
    // viewing: nothing behind the row (and it doesn't swipe)
    await expect(edit).toHaveCount(0)
    await expect(swapBtn).toHaveCount(0)
    await startEditing(sheet)
    // editing: there, but out of sight until the row is swiped
    await expect(edit).toHaveCount(1)
    const row = (await sheetRow(sheet, 'Back Squat').boundingBox())!
    expect((await edit.boundingBox())!.x).toBeGreaterThanOrEqual(row.x + row.width - 1)
    await expect(sheetRow(sheet, 'Back Squat').getByRole('button', { name: 'Reorder Back Squat' })).toBeVisible()
    await rowAction(sheet, 'Back Squat', 'Change sets, reps and rest of Back Squat')
    await expect(sheetWith(page, 'Kept for every Lower Body #1.')).toBeVisible()
  })

  test.describe('going into edit mode', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } })
    test('the rows slide open and closed again, one after the other down the list', async ({ page }) => {
      await open(page, user())
      const sheet = await openExercises(page, 'Lower Body #1')
      await settled(sheet)
      await editPill(sheet).click()
      // each row's content is moved by its own animation, starting a beat after the row above
      await expect.poll(() => sheet.evaluate((el) => el.querySelectorAll('.sheet-swipe .swipe-content').length && [...el.querySelectorAll('.sheet-swipe .swipe-content')].every((c) => c.getAnimations().length > 0))).toBe(true)
      // (its turn is held at the start of its keyframes, not a delay: the later the row, the longer the hold)
      const waves = await sheet.evaluate((el) =>
        [...el.querySelectorAll('.sheet-swipe .swipe-content')].map((c) => {
          const a = c.getAnimations()[0]
          if (!a) return null
          const timing = (a.effect as KeyframeEffect).getTiming()
          if (Number(timing.delay)) return -1
          return Number(timing.duration)
        }),
      )
      expect(waves.length).toBe(PLAN.length)
      expect(waves.every((d) => d != null)).toBe(true)
      for (let i = 1; i < waves.length; i++) expect(waves[i]!).toBeGreaterThan(waves[i - 1]!)
      // …and when it's over, every row is closed and still swipes
      await settled(sheet)
      await expect.poll(() => sheet.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length), { timeout: 4000 }).toBe(0)
      await rowAction(sheet, 'Back Squat', 'Change sets, reps and rest of Back Squat')
      await expect(sheetWith(page, 'Kept for every Lower Body #1.')).toBeVisible()
      // having used one of the actions, the rows stop showing them off
      await expect.poll(async () => (await saved(page)).drawerSwipeLearned).toBe(true)
    })

    test('once a row’s action has been used, the rows don’t open by themselves any more', async ({ page }) => {
      await open(page, user({ drawerSwipeLearned: true }))
      const sheet = await openExercises(page, 'Lower Body #1')
      await settled(sheet)
      await editPill(sheet).click()
      await expect(cancelPill(sheet)).toBeVisible()
      await page.waitForTimeout(300)
      expect(await sheet.evaluate((el) => [...el.querySelectorAll('.sheet-swipe .swipe-content')].filter((c) => c.getAnimations().length).length)).toBe(0)
    })

    test('the wave opens a row only a little', async ({ page }) => {
      await open(page, user())
      const sheet = await openExercises(page, 'Lower Body #1')
      await settled(sheet)
      await editPill(sheet).click()
      await expect.poll(() => sheet.evaluate((el) => el.querySelector('.sheet-swipe .swipe-content')?.getAnimations().length ?? 0)).toBeGreaterThan(0)
      const furthest = await sheet.evaluate((el) => {
        const a = el.querySelector('.sheet-swipe .swipe-content')!.getAnimations()[0]
        const frames = (a.effect as KeyframeEffect).getKeyframes()
        return Math.min(...frames.map((f) => Number(/translate3d\((-?[\d.]+)px/.exec(String(f.transform))?.[1] ?? 0)))
      })
      expect(furthest).toBe(-56)
    })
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
    // a draft until Done (rule 2)
    expect((await saved(page)).routines).toEqual({})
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

  test('a row dragged away and back is the program’s order again: no “your order”, nothing to reset, nothing kept', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    await expect.poll(() => rowNames(sheet)).toEqual(['Romanian Deadlift', 'Back Squat', ...PLAN.slice(2).map(pretty)])
    await expect(subLine(sheet)).toHaveText('Drag to reorder · your order')

    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)
    expect((await live(page)).routines).toEqual({})

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    expect((await saved(page)).routines).toEqual({})
    await page.keyboard.press('Escape')
    await expect(workoutRow(page, 'Lower Body #1')).not.toContainText('edited')
  })

  test('an order you had, dragged back to the program’s with your addition still last: “your order” goes, the addition stays', async ({ page }) => {
    const before = { [ROUTINE]: { added: ['CABLE CURL'], order: ['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2), 'CABLE CURL'] } }
    await open(page, user({ routines: before }))
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · your order')

    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    await expect.poll(() => rowNames(sheet)).toEqual([...PLAN.map(pretty), 'Cable Curl'])
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added')
    // a draft until Done (rule 2)
    expect((await saved(page)).routines).toEqual(before)

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    expect((await saved(page)).routines).toEqual({ [ROUTINE]: { added: ['CABLE CURL'] } })
  })

  test('swapping an exercise pins the alternative (blue)', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await swapIn(page, sheet, 'BACK SQUAT', 'HACK SQUAT')

    await expect.poll(async () => (await rowNames(sheet))[0]).toBe('Hack Squat')
    expect((await saved(page)).pins).toEqual({})
    expect(await tint(sheet, 'Hack Squat')).toBe('swap')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 swapped')

    // the swap sheet ticks the alternative in use
    await rowAction(sheet, 'Hack Squat', 'Swap Back Squat for an alternative')
    const swapSheet = sheetWith(page, 'Swap Back Squat')
    await expect(swapSheet.getByRole('button', { name: /^Hack Squat/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(swapSheet.getByRole('button', { name: /^Back Squat/ })).toHaveAttribute('aria-pressed', 'false')
    await settled(swapSheet)
    await page.keyboard.press('Escape')
    await expect(page.getByText('Swap Back Squat', { exact: true })).toHaveCount(0)

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    expect((await saved(page)).pins).toEqual({ [pinFor('BACK SQUAT')]: 'HACK SQUAT' })
    await page.keyboard.press('Escape')
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('· edited')
  })

  test('Escape closes only the sheet on top', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await rowAction(sheet, 'Back Squat', 'Swap Back Squat for an alternative')
    await expect(sheetWith(page, 'Swap Back Squat')).toBeVisible()
    // (once it has arrived: Escape while it's still sliding in is lost)
    await settled(sheetWith(page, 'Swap Back Squat'))
    await page.keyboard.press('Escape')
    await expect(page.getByText('Swap Back Squat', { exact: true })).toHaveCount(0)
    await expect(cancelPill(sheet)).toBeVisible()
  })

  test('the Roman chair back extension can be added (it’s in no routine): it’s under Back', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await sheet.getByRole('button', { name: 'Modify', exact: true }).click()
    const picker = sheetWith(page, /Modify exercises/)
    await expect.poll(async () => (await sheetBox(picker)).y).toBeLessThan(200)
    await settled(picker)
    const tall = await sheetBox(picker)
    await picker.getByRole('tab', { name: 'Back' }).click()
    await expect(picker.getByRole('button', { name: 'Add Roman Chair Back Extension', exact: true })).toBeVisible()
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('roman chair')
    // a short list doesn't make the picker shrink
    await expect(picker.getByRole('button', { name: /^Add / })).toHaveCount(1)
    await settled(picker)
    expect((await sheetBox(picker)).height).toBeCloseTo(tall.height, 0)
    expect((await sheetBox(picker)).y).toBeCloseTo(tall.y, 0)
    await picker.getByRole('button', { name: 'Add Roman Chair Back Extension', exact: true }).click()
    await expect.poll(async () => (await rowNames(sheet)).at(-1)).toBe('Roman Chair Back Extension')
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect.poll(async () => (await saved(page)).routines[ROUTINE]?.added).toEqual(['ROMAN CHAIR BACK EXTENSION'])
  })

  test('the picker’s search takes a near miss: a typo, a plural, two words written as one — the closest first', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await sheet.getByRole('button', { name: 'Modify', exact: true }).click()
    const picker = sheetWith(page, /Modify exercises/)
    const search = picker.getByRole('searchbox', { name: 'Search exercises' })
    const offers = (name: string) => picker.getByRole('button', { name: `Add ${name}`, exact: true })
    const listed = () => picker.locator('.cell-title').allTextContents()
    // (once it has settled: typing just as it comes to rest can go nowhere — see addFromPicker)
    await settled(picker)

    // a letter missing in one word, the other not typed to its end
    await search.fill('dumbel pres')
    await expect(offers('Dumbbell Bench Press')).toBeVisible()
    await expect(offers('Barbell Bench Press')).toHaveCount(0)
    // two words as one, and a plural
    await search.fill('pullup')
    await expect(offers('Pull-Up')).toBeVisible()
    await expect(offers('Assisted Pull-Up')).toBeVisible()
    await search.fill('curls')
    await expect(offers('Cable Curl')).toBeVisible()
    // two letters swapped — in a muscle's name
    await search.fill('tricpe')
    await expect(offers('V-Bar Pressdown')).toBeVisible()
    // a short word a letter short is still that word, not any word a letter away ("sqat" isn't "seated")
    await search.fill('sqat')
    await expect(offers('Hack Squat')).toBeVisible()
    await expect(offers('Cable Seated Row')).toHaveCount(0)
    // (two parts of words: both found as typed)
    await search.fill('lat pul')
    expect((await listed())[0]).toMatch(/Pull|Pulldown/)
    // and nonsense is still nothing
    await search.fill('zzzz')
    await expect(picker.getByText('No exercise matches “zzzz”')).toBeVisible()
  })

  test('a pulldown can be swapped for an assisted pull-up or an assisted chin-up', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Upper Body #1')
    await startEditing(sheet)
    await rowAction(sheet, 'Lat Pulldown', 'Swap Lat Pulldown for an alternative')
    const swapSheet = sheetWith(page, 'Swap Lat Pulldown')
    for (const alt of ['Pull-Up', 'Assisted Pull-Up', 'Assisted Chin-Up', 'Reverse-Grip Lat Pulldown']) await expect(swapSheet.getByRole('button', { name: new RegExp(`^${alt}`) })).toBeVisible()
    await swapSheet.getByRole('button', { name: /^Assisted Pull-Up/ }).click()
    await expect(sheetRow(sheet, 'Assisted Pull-Up')).toBeVisible()
  })

  test('Modify Exercises: search and body-part chips, added at the end (violet), and it can be removed', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await sheet.getByRole('button', { name: 'Modify', exact: true }).click()

    const picker = sheetWith(page, /Modify exercises/)
    await expect(picker.getByText('Modify exercises', { exact: true })).toBeVisible()
    await expect(picker.getByText('Added to the end of every Lower Body #1. Drag it into place after.')).toBeVisible()
    // the list scrolls under the search and the chips; a body-part chip narrows it to that part, from its top
    expect(await listScroll(picker, 1500)).toBeGreaterThan(0)
    await picker.getByRole('tab', { name: 'Arms' }).click()
    await expect(picker.getByRole('tab', { name: 'Arms' })).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => listScroll(picker)).toBe(0)
    await expect(picker.getByRole('button', { name: 'Add Cable Curl', exact: true })).toBeVisible()
    await expect(picker.getByRole('button', { name: 'Add Back Squat', exact: true })).toHaveCount(0)
    // back to everything, then search: exercises already in the workout can't be added twice
    await picker.getByRole('tablist', { name: 'Body part' }).getByRole('tab', { name: 'All' }).click()
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('leg curl')
    await expect(picker.getByRole('button', { name: 'Lying Leg Curl, already in this workout' })).toBeDisabled()
    await expect(picker.getByRole('button', { name: 'Add Seated Leg Curl', exact: true })).toBeVisible()
    await expect(picker.getByRole('button', { name: 'Add Cable Curl', exact: true })).toHaveCount(0)
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('zzzz')
    await expect(picker.getByText('No exercise matches “zzzz”')).toBeVisible()
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('cable curl')
    await picker.getByRole('button', { name: 'Add Cable Curl', exact: true }).click()

    await expect.poll(() => rowNames(sheet)).toEqual([...PLAN.map(pretty), 'Cable Curl'])
    expect((await saved(page)).routines).toEqual({})
    expect(await tint(sheet, 'Cable Curl')).toBe('added')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added')
    // an addition can be swapped like any exercise — and, at the edge of its swipe, taken out again
    await expect(sheetRow(sheet, 'Cable Curl').locator('.swipe-actions.trailing').getByRole('button')).toHaveText(['Edit', 'Swap', 'Remove'])
    await expect(sheetRow(sheet, 'Back Squat').locator('.swipe-actions.trailing').getByRole('button')).toHaveText(['Edit', 'Swap'])

    await rowAction(sheet, 'Cable Curl', 'Remove Cable Curl')
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    expect((await saved(page)).routines[ROUTINE]?.added ?? []).toEqual([])
  })

  test('the swap sheet: the book’s substitutes are “From the program”, the app’s own “More suggestions”', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    // the Romanian deadlift: three from the book, and one more of the app's
    await rowAction(sheet, 'Romanian Deadlift', 'Swap Romanian Deadlift for an alternative')
    const swapSheet = sheetWith(page, 'Swap Romanian Deadlift')
    await expect(swapSheet.locator('.list-header')).toHaveText(['Planned', 'From the program', 'More suggestions'])
    const lists = swapSheet.locator('.list')
    await expect(lists.nth(1).locator('.cell-title')).toHaveText(['Glute Ham Raise', 'Barbell Hip Thrust', 'Cable Pull-Through'])
    await expect(lists.nth(2).locator('.cell-title')).toHaveText(['Dumbbell 45° Hyperextension'])
    // one that's in the workout already (the hip thrust is next in it) can't be picked: no exercise twice
    const taken = swapSheet.getByRole('button', { name: /^Barbell Hip Thrust/ })
    await expect(taken).toBeDisabled()
    await expect(taken).toContainText('Already in this workout')
    await expect(swapSheet.getByRole('button', { name: /^Glute Ham Raise/ })).toBeEnabled()
    // a suggestion is a swap like the book's
    await swapSheet.getByRole('button', { name: /^Dumbbell 45° Hyperextension/ }).click()
    await expect(sheetRow(sheet, 'Dumbbell 45° Hyperextension')).toBeVisible()
    expect(await tint(sheet, 'Dumbbell 45° Hyperextension')).toBe('swap')
    expect((await live(page)).pins).toEqual({ [pinFor('ROMANIAN DEADLIFT')]: 'DUMBBELL 45° HYPEREXTENSION' })
  })

  test('an exercise you added has alternatives too (the book lists none: simply “Alternatives”); taking it out drops its swap', async ({ page }) => {
    // (the addition first in the list, where its row is well clear of the drawer's buttons)
    await open(page, user({ routines: { [ROUTINE]: { added: ['CABLE CURL'], order: ['CABLE CURL', ...PLAN] } } }))
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await rowAction(sheet, 'Cable Curl', 'Swap Cable Curl for an alternative')
    const swapSheet = sheetWith(page, 'Swap Cable Curl')
    await expect(swapSheet.locator('.list-header')).toHaveText(['Planned', 'Alternatives'])
    await expect(swapSheet.locator('.list').nth(1).locator('.cell-title')).toHaveText(['EZ Bar Curl', 'Dumbbell Supinated Curl', 'Barbell Curl'])
    await swapSheet.getByRole('button', { name: /^Barbell Curl/ }).click()
    await expect(sheetRow(sheet, 'Barbell Curl')).toBeVisible()
    // (a swapped addition reads as a swap)
    expect(await tint(sheet, 'Barbell Curl')).toBe('swap')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 1 swapped · your order')
    expect((await live(page)).pins).toEqual({ [pinFor('CABLE CURL')]: 'BARBELL CURL' })

    // out it goes, and its pinned swap with it
    await rowAction(sheet, 'Barbell Curl', 'Remove Barbell Curl')
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    // (no addition, no swap, and the order left is the program's own: nothing to name any more)
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    const s = await saved(page)
    expect(s.pins).toEqual({})
    expect(s.routines).toEqual({})
  })

  test('picking the exercise that’s already there changes nothing: Done has nothing to keep', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await rowAction(sheet, 'Back Squat', 'Swap Back Squat for an alternative')
    const swapSheet = sheetWith(page, 'Swap Back Squat')
    await tapIn(swapSheet, /^Back Squat/)
    await expect(swapSheet).toHaveCount(0)
    // (nothing was changed, so closing the drawer doesn't ask whether to keep anything)
    await settled(sheet)
    await page.keyboard.press('Escape')
    await noSheet(page)
    expect((await saved(page)).pins).toEqual({})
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
    await expect(ask.getByText('You’re going to revert changes made to this program.')).toBeVisible()
    await ask.getByRole('button', { name: 'Keep My Changes' }).click()
    await expect(ask).toHaveCount(0)
    expect((await saved(page)).routines[ROUTINE]).toEqual({ added: ['CABLE CURL'], order })

    await sheet.getByRole('button', { name: 'Reset All Changes' }).click()
    await ask.getByRole('button', { name: 'Reset All Changes' }).click()
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)
    // part of the edit, like any change: Done keeps it
    expect((await saved(page)).routines[ROUTINE]).toEqual({ added: ['CABLE CURL'], order })

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect.poll(async () => (await saved(page)).routines).toEqual({})
    // only this workout's pins go
    expect((await saved(page)).pins).toEqual(otherPin)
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
    // nothing kept mid-edit
    expect((await saved(page)).pins).toEqual(before)

    await cancelPill(sheet).click()
    await expect(editPill(sheet)).toBeVisible()
    await expect(page.getByText('Keep these changes?')).toHaveCount(0)
    const s = await saved(page)
    expect(s.routines).toEqual({})
    expect(s.pins).toEqual(before)
    await expect.poll(() => rowNames(sheet)).toEqual(original)
  })

  /** Lower Body #1 with Cable Curl added, put first, and its sets changed — and the same exercise's sets in another workout */
  const tweakedAddition = () => {
    const routines = { [ROUTINE]: { added: ['CABLE CURL'], order: ['CABLE CURL', ...PLAN] } }
    const elsewhere = { 'upperlower|1|CABLE CURL': { sets: { plan: 3, value: 4 } } }
    const tweaks = { [pinFor('CABLE CURL')]: { sets: { plan: 3, value: 5 } }, ...elsewhere }
    return { routines, tweaks, elsewhere }
  }

  test('taking out an addition takes its numbers and its place with it: nothing differs from the program, so nothing says so', async ({ page }) => {
    const { routines, tweaks, elsewhere } = tweakedAddition()
    await open(page, user({ routines, tweaks }))
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('· edited')
    const sheet = await openExercises(page, 'Lower Body #1')
    await expect(sheetRow(sheet, 'Cable Curl')).toContainText('5 × 10 reps')
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 1 adjusted · your order')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toBeVisible()

    await rowAction(sheet, 'Cable Curl', 'Remove Cable Curl')
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    // the list is the program's again: no changes to name, none to reset
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)
    // a draft until Done (rule 2)
    expect((await saved(page)).routines).toEqual(routines)
    expect((await saved(page)).tweaks).toEqual(tweaks)

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    const kept = await saved(page)
    expect(kept.routines).toEqual({})
    // only this workout's numbers for it go
    expect(kept.tweaks).toEqual(elsewhere)
    // (and what went is stamped gone, for sync)
    expect(kept._stamps?.[`routine:${ROUTINE}`]).toMatchObject({ gone: true })
    expect(kept._stamps?.[`tweak:${pinFor('CABLE CURL')}`]).toMatchObject({ gone: true })
    expect(kept._stamps?.['tweak:upperlower|1|CABLE CURL']).toBeUndefined()
    await page.keyboard.press('Escape')
    await expect(workoutRow(page, 'Lower Body #1')).not.toContainText('edited')
  })

  test('Cancel after taking out an addition puts it back as it was: its place, its numbers', async ({ page }) => {
    const { routines, tweaks } = tweakedAddition()
    await open(page, user({ routines, tweaks }))
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await rowAction(sheet, 'Cable Curl', 'Remove Cable Curl')
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    await expect(subLine(sheet)).toHaveText('Drag to reorder')

    await cancelPill(sheet).click()
    await expect(editPill(sheet)).toBeVisible()
    await expect.poll(() => rowNames(sheet)).toEqual(['Cable Curl', ...PLAN.map(pretty)])
    await expect(sheetRow(sheet, 'Cable Curl')).toContainText('5 × 10 reps')
    expect((await saved(page)).routines).toEqual(routines)
    expect((await saved(page)).tweaks).toEqual(tweaks)
    await page.keyboard.press('Escape')
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('· edited')
  })

  test('taking out an addition that had a swap pinned: the swap goes too, with the numbers set for it', async ({ page }) => {
    const otherPin = { 'upperlower|1|LAT PULLDOWN': 'PULL-UP' }
    const tweaks = { [pinFor('CABLE CURL')]: { sets: { plan: 3, value: 5 } }, [pinFor('BARBELL CURL')]: { reps: { plan: 10, value: 8 } } }
    // (the addition first in the list: the last row sits too close to the drawer's buttons to swipe)
    const routines = { [ROUTINE]: { added: ['CABLE CURL'], order: ['CABLE CURL', ...PLAN] } }
    await open(page, user({ routines, pins: { [pinFor('CABLE CURL')]: 'BARBELL CURL', ...otherPin }, tweaks }))
    const sheet = await openExercises(page, 'Lower Body #1')
    await expect(sheetRow(sheet, 'Barbell Curl')).toContainText('3 × 8 reps')
    await startEditing(sheet)
    // (one row has other numbers than the program's: the swap's reps. Cable Curl's own five sets aren't done while
    // it's swapped, so they aren't a change in this list)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 1 swapped · 1 adjusted · your order')

    await rowAction(sheet, 'Barbell Curl', 'Remove Barbell Curl')
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    const kept = await saved(page)
    expect(kept.routines).toEqual({})
    expect(kept.pins).toEqual(otherPin)
    expect(kept.tweaks).toEqual({})
  })

  test('numbers an exercise still in the workout is done with stay: an addition taken out while another exercise is swapped for the same one', async ({ page }) => {
    const pins = { [pinFor('LEG EXTENSION')]: 'GOBLET SQUAT' }
    const tweaks = { [pinFor('GOBLET SQUAT')]: { sets: { plan: 3, value: 4 } } }
    await open(page, user({ routines: { [ROUTINE]: { added: ['GOBLET SQUAT'], order: ['GOBLET SQUAT', ...PLAN] } }, pins, tweaks }))
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    // (both rows are done as Goblet Squat, so both have its four sets: the line counts rows)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 1 swapped · 2 adjusted · your order')

    // (two rows show Goblet Squat: the addition, first, and the swap)
    await rowAction(sheet, 'Goblet Squat', 'Remove Goblet Squat', sheetRow(sheet, 'Goblet Squat').first())
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map((n) => pretty(n === 'LEG EXTENSION' ? 'GOBLET SQUAT' : n)))
    await expect(sheetRow(sheet, 'Goblet Squat')).toContainText('4 × 12 reps')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 swapped · 1 adjusted')

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    const kept = await saved(page)
    expect(kept.routines).toEqual({})
    expect(kept.pins).toEqual(pins)
    expect(kept.tweaks).toEqual(tweaks)
  })

  test('with the order gone, your additions keep the sequence it gave them', async ({ page }) => {
    // three additions: one on top, the other two last — the other way round from how they were added
    const added = ['CABLE CURL', 'SEATED LEG CURL', 'HAMMER CURL']
    await open(page, user({ routines: { [ROUTINE]: { added, order: ['HAMMER CURL', ...PLAN, 'SEATED LEG CURL', 'CABLE CURL'] } } }))
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 3 added · your order')

    await rowAction(sheet, 'Hammer Curl', 'Remove Hammer Curl')
    // the program's, then the additions: no order of yours any more — and the two left don't trade places
    await expect.poll(() => rowNames(sheet)).toEqual([...PLAN.map(pretty), 'Seated Leg Curl', 'Cable Curl'])
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 2 added')

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    expect((await saved(page)).routines).toEqual({ [ROUTINE]: { added: ['SEATED LEG CURL', 'CABLE CURL'] } })
    expect(await rowNames(sheet)).toEqual([...PLAN.map(pretty), 'Seated Leg Curl', 'Cable Curl'])
  })

  /* A routine's weeks 5–8 list other exercises than its weeks 1–4 (Lower Body #1 keeps only Lying Leg Curl), and an
     order is made on one of the two lists: that's the list it's natural for, or not. */
  const LATER = ['Deadlift', 'Goblet Squat', 'Dumbbell Single-Leg Hip Thrust', 'Leg Press', 'Lying Leg Curl', 'Standing Calf Raise', 'Bicycle Crunch']

  test('in week 6, taking out an addition clears an order left from the earlier weeks’ list, now that it’s that list’s own', async ({ page }) => {
    const { routines, tweaks, elsewhere } = tweakedAddition()
    await open(page, user({ week: 6, routines, tweaks }))
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 1 adjusted · your order')

    await rowAction(sheet, 'Cable Curl', 'Remove Cable Curl')
    await expect.poll(() => rowNames(sheet)).toEqual(LATER)
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    expect((await saved(page)).routines).toEqual({})
    expect((await saved(page)).tweaks).toEqual(elsewhere)
  })

  test('in week 6, an order of yours for the earlier weeks’ list is kept, though it changes nothing among this week’s exercises', async ({ page }) => {
    // Cable Curl, then Lying Leg Curl, on top. Without Cable Curl, Lying Leg Curl first moves nothing among week 6's
    // own exercises (it's the only one of them the order names) — but in weeks 1–4 it's your order
    const order = ['CABLE CURL', 'LYING LEG CURL', ...PLAN.filter((n) => n !== 'LYING LEG CURL')]
    await open(page, user({ week: 6, routines: { [ROUTINE]: { added: ['CABLE CURL'], order } } }))
    const sheet = await openExercises(page, 'Lower Body #1')
    // (the two the order names trade places: the addition takes Lying Leg Curl's, fifth)
    expect(await rowNames(sheet)).toEqual([...LATER.slice(0, 4), 'Cable Curl', ...LATER.slice(5), 'Lying Leg Curl'])
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · your order')

    await rowAction(sheet, 'Cable Curl', 'Remove Cable Curl')
    await expect.poll(() => rowNames(sheet)).toEqual(LATER)
    // (this week's list is the program's again: the order that's kept isn't one here, and there's nothing to reset)
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    expect((await saved(page)).routines).toEqual({ [ROUTINE]: { order: order.slice(1) } })
    await page.keyboard.press('Escape')
    await expect(workoutRow(page, 'Lower Body #1')).not.toContainText('edited')
  })

  /* What the line under the title names, and "edited" on the workout's row, is counted off the list as it's shown:
     what's kept for an exercise that isn't in it (this week) changes nothing in it — and is still kept. */

  test('a swap put back: the numbers set for the alternative are kept, but the list is the program’s again and nothing says otherwise', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await swapIn(page, sheet, 'LEG EXTENSION', 'GOBLET SQUAT')
    await rowAction(sheet, 'Goblet Squat', 'Change sets, reps and rest of Goblet Squat')
    const tweakSheet = sheetWith(page, 'Kept for every Lower Body #1.')
    await step(tweakSheet, 'Sets', 2)
    await tapIn(tweakSheet, 'Done')
    await expect(tweakSheet).toHaveCount(0)
    await expect(sheetRow(sheet, 'Goblet Squat')).toContainText('5 × 12 reps')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 swapped · 1 adjusted')

    // back to Leg Extension
    await rowAction(sheet, 'Goblet Squat', 'Swap Leg Extension for an alternative')
    await tapIn(sheetWith(page, 'Swap Leg Extension'), /^Leg Extension/)
    await expect.poll(() => rowNames(sheet)).toEqual(PLAN.map(pretty))
    await expect(sheetRow(sheet, 'Leg Extension')).toContainText('3 × 12 reps')
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    const kept = await saved(page)
    expect(kept.pins).toEqual({})
    // (Goblet Squat's five sets are still kept, for when it's swapped in again)
    expect(kept.tweaks).toEqual({ [pinFor('GOBLET SQUAT')]: { sets: { plan: 3, value: 5 } } })
    await page.keyboard.press('Escape')
    await expect(workoutRow(page, 'Lower Body #1')).not.toContainText('edited')
  })

  test('numbers kept for exercises that aren’t in the workout don’t count: not “edited”, nothing to reset — until one is back in it', async ({ page }) => {
    // left by a swap put back (Goblet Squat for Leg Extension), and by an addition taken out during a workout
    const tweaks = { [pinFor('GOBLET SQUAT')]: { sets: { plan: 3, value: 5 } }, [pinFor('CABLE CURL')]: { sets: { plan: 3, value: 5 } } }
    await open(page, user({ tweaks }))
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('7 exercises · ~')
    await expect(workoutRow(page, 'Lower Body #1')).not.toContainText('edited')
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)

    // Goblet Squat swapped in again comes with its sets: a change now, like the swap
    await swapIn(page, sheet, 'LEG EXTENSION', 'GOBLET SQUAT')
    await expect(sheetRow(sheet, 'Goblet Squat')).toContainText('5 × 12 reps')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 swapped · 1 adjusted')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toBeVisible()
  })

  /** what you changed in weeks 1–4: two rows traded places, a swap, sets and reps — and an addition that weeks 5–8
   *  list themselves */
  const earlierEdits = () => ({
    routines: { [ROUTINE]: { added: ['GOBLET SQUAT'], order: ['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2)] } },
    pins: { [pinFor('ROMANIAN DEADLIFT')]: 'GLUTE HAM RAISE' },
    tweaks: { [pinFor('BACK SQUAT')]: { sets: { plan: 3, value: 5 } }, [pinFor('LYING LEG CURL')]: { reps: { plan: 12, value: 20 } } },
  })

  test('what you changed in weeks 1–4 counts there: the row says edited, and the line names each change', async ({ page }) => {
    await open(page, user(earlierEdits()))
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('8 exercises · ~')
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('· edited')
    const sheet = await openExercises(page, 'Lower Body #1')
    expect(await rowNames(sheet)).toEqual(['Glute Ham Raise', 'Back Squat', ...PLAN.slice(2).map(pretty), 'Goblet Squat'])
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 1 swapped · 2 adjusted · your order')
    await page.keyboard.press('Escape')
    await noSheet(page)
    // All workouts says it the same way
    await toAllWorkouts(page)
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('· edited')
  })

  test('in week 6 none of that is in the workout: its list is the program’s, so the row isn’t “edited” and there’s nothing to reset — all of it still kept', async ({ page }) => {
    const edits = earlierEdits()
    await open(page, user({ week: 6, ...edits }))
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('7 exercises · ~')
    await expect(workoutRow(page, 'Lower Body #1')).not.toContainText('edited')
    const sheet = await openExercises(page, 'Lower Body #1')
    // (Goblet Squat is the program's own here, where it has it)
    expect(await rowNames(sheet)).toEqual(LATER)
    // (Lying Leg Curl is in both lists, with 15 reps here: the 20 were set in place of weeks 1–4's 12)
    await expect(sheetRow(sheet, 'Lying Leg Curl')).toContainText('3 × 15 reps')
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder')
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await noSheet(page)
    // nothing was thrown away: back in weeks 1–4, it's all there
    const kept = await saved(page)
    expect([kept.routines, kept.pins, kept.tweaks]).toEqual([edits.routines, edits.pins, edits.tweaks])
    // All workouts says it the same way
    await toAllWorkouts(page)
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('7 exercises · ~')
    await expect(workoutRow(page, 'Lower Body #1')).not.toContainText('edited')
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
    await expect(page.getByText('0/4')).toBeVisible()
    // the row is a workout to do again
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('7 exercises')
    // a snackbar offers to take it back: until it goes, the deletion is a draft — shown, not kept
    const snack = page.locator('.toast-card').filter({ hasText: 'Lower Body #1 deleted' })
    await expect(snack.getByRole('button', { name: 'Undo' })).toBeVisible()
    expect((await live(page)).sessions).toEqual([])
    expect((await saved(page)).sessions).toHaveLength(1)
    // left alone, it goes, and the deletion is kept
    await expect(snack).toBeHidden({ timeout: 10_000 })
    await expect.poll(async () => (await saved(page)).sessions).toEqual([])
    expect((await saved(page)).completed).toEqual({ upperlower: { 1: [] } })
  })

  test('a deleted workout comes back with Undo', async ({ page }) => {
    await open(page, user({ completed: { upperlower: { 1: [0] } }, sessions: [sessionLog('upperlower', 1, 0)] }))
    const row = workoutRow(page, 'Lower Body #1')
    await swipe(page, row, -130)
    await swipeAction(row, 'trailing', 'Delete').click()
    await sheetWith(page, 'Delete Lower Body #1?').getByRole('button', { name: 'Delete Workout' }).click()
    await expect(page.getByText('0/4')).toBeVisible()

    const undo = page.locator('.toast-card').getByRole('button', { name: 'Undo' })
    // (once it's come in)
    await expect(undo).toBeInViewport({ ratio: 1 })
    await undo.click()
    await expect(page.getByText('1/4')).toBeVisible()
    await expect(page.locator('.toast-card')).toBeHidden()
    expect((await live(page)).sessions).toHaveLength(1)
    expect((await live(page)).completed).toEqual({ upperlower: { 1: [0] } })
    // nothing was kept, nothing to keep
    const s = await saved(page)
    expect(s.sessions).toHaveLength(1)
    expect(s.completed).toEqual({ upperlower: { 1: [0] } })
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

  // On a phone the row is scrolled by the finger (native scrolling, which Playwright can't perform: `swipe` drags
  // with a mouse). What native scrolling does to the row is scroll it — so scroll it, and see the row follow.
  test('a row scrolled open (as a finger scrolls it) snaps to its actions, counts as opened, and a tap on it closes it', async ({ page }) => {
    await open(page, user())
    const row = workoutRow(page, 'Upper Body #1')
    const scroller = row.locator('.swipe-scroll')
    const at = () => scroller.evaluate((el) => el.scrollLeft)
    // closed: just past its leading action (84px wide)
    expect(await at()).toBe(84)
    await expect(scroller).toHaveCSS('scroll-snap-type', 'x mandatory')

    // to the left: the trailing action
    await scroller.evaluate((el) => el.scrollTo({ left: 168 }))
    await expect.poll(async () => (await saved(page)).swipeLearned).toBe(true)
    await expect(swipeAction(row, 'trailing', 'Exercises')).toBeInViewport({ ratio: 1 })
    // a tap on the open row closes it, and doesn't start the workout
    await row.getByText('Upper Body #1', { exact: true }).click()
    await expect.poll(at).toBe(84)
    await expect(swipeAction(row, 'trailing', 'Exercises')).not.toBeInViewport()
    expect(await savedSession(page)).toBeNull()

    // to the right: the leading action; its button works and the row closes behind it
    await scroller.evaluate((el) => el.scrollTo({ left: 0 }))
    await expect(swipeAction(row, 'leading', 'Exercises')).toBeInViewport({ ratio: 1 })
    await swipeAction(row, 'leading', 'Exercises').click()
    await expect(drawer(page).getByText('Upper / Lower · Week 1')).toBeVisible()
    await expect.poll(at).toBe(84)
  })

  test('one row is open at a time; a tap elsewhere closes it, and a tap on another row only closes it', async ({ page }) => {
    await open(page, user())
    const first = workoutRow(page, 'Upper Body #1')
    const second = workoutRow(page, 'Lower Body #2')
    const at = (row: Locator) => row.locator('.swipe-scroll').evaluate((el) => el.scrollLeft)
    await first.locator('.swipe-scroll').evaluate((el) => {
      el.dispatchEvent(new Event('touchstart'))
      el.scrollTo({ left: 168 })
    })
    await expect.poll(() => at(first)).toBe(168)
    await expect(swipeAction(first, 'trailing', 'Exercises')).toBeInViewport({ ratio: 1 })

    // opening another closes the first
    await second.locator('.swipe-scroll').evaluate((el) => {
      el.dispatchEvent(new Event('touchstart'))
      el.scrollTo({ left: 168 })
    })
    await expect.poll(() => at(second)).toBe(168)
    await expect.poll(() => at(first)).toBe(84)

    // a tap on another row closes the open one, and doesn't start that row's workout
    await first.getByText('Upper Body #1', { exact: true }).click()
    await expect.poll(() => at(second)).toBe(84)
    expect(await savedSession(page)).toBeNull()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // a tap anywhere else closes it too
    await second.locator('.swipe-scroll').evaluate((el) => el.scrollTo({ left: 168 }))
    await expect.poll(() => at(second)).toBe(168)
    await page.getByText('Week 1 workouts').click()
    await expect.poll(() => at(second)).toBe(84)
  })

  test('a row dragged halfway by a mouse and let go goes the rest of the way, and snaps again once there', async ({ page }) => {
    await open(page, user())
    const row = workoutRow(page, 'Upper Body #1')
    const scroller = row.locator('.swipe-scroll')
    const c = await centre(row)
    await drag(page, c, { x: c.x - 60, y: c.y }, 8)
    // (Playwright's WebKit scrolls `smooth` at once, so the slide itself can't be seen here: it gets there, and
    // snapping is back on once it has)
    await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBe(168)
    await expect.poll(() => scroller.evaluate((el) => el.style.scrollSnapType)).toBe('')
  })
})

/* ------------------------------------------------------------------ Home: the swipe hint */

/** how far a row has slid (negative: to the left, showing its trailing actions), and how much of those actions is on screen */
const peekState = (row: Locator) =>
  row.evaluate((el) => {
    const content = el.querySelector('.swipe-content')!.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    const action = el.querySelector('.swipe-actions.trailing')!.getBoundingClientRect()
    return { x: Math.round(content.left - box.left), shown: Math.round(Math.max(0, box.right - Math.max(action.left, box.left))) }
  })

async function expectPeek(page: Page, title: string, still: string, learned = false) {
  const row = workoutRow(page, title)
  const other = workoutRow(page, still)
  // it slides left on its own far enough to show its action…
  await expect
    .poll(
      async () => {
        const [p, o] = [await peekState(row), await peekState(other)]
        return p.x < -60 && p.shown > 60 && o.x === 0
      },
      { intervals: [40], timeout: 6_000 },
    )
    .toBe(true)
  // …and comes back
  await expect.poll(async () => (await peekState(row)).x, { intervals: [100], timeout: 4_000 }).toBe(0)
  expect((await peekState(row)).shown).toBe(0)
  // (the row opening by itself doesn't count as the swipe being learned)
  expect((await saved(page)).swipeLearned ?? false).toBe(learned)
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
    await expectPeek(page, 'Lower Body #1', 'Upper Body #1', true)
  })
})

/* ------------------------------------------------------------------ during a workout: the overview */

test.describe('during a workout: the overview drawer', () => {
  test('Safari’s bars: the strip behind the status bar takes the grey behind the app (dimmed under the picker); a long list fades out above the toolbar', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running() }))
    // the strip Safari colours the status bar from: how much of the grey behind the app it shows
    const grey = () => page.locator('.silk-status-tint').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--grey'))
    await expect.poll(grey).toBe('100%')
    // a short sheet has nothing below to fade into
    await expect(sheet.locator('.silk-fade')).toHaveCount(0)

    await startEditing(sheet)
    await sheet.getByRole('button', { name: 'Modify', exact: true }).click()
    const picker = sheetWith(page, /Modify exercises/)
    await settled(picker)
    // under the picker's backdrop the strip dims with the rest
    await expect.poll(grey).toBe('50%')
    // the picker's list runs on below the screen: its last rows fade into the sheet…
    const fade = picker.locator('.silk-fade')
    await expect(fade).toHaveCSS('opacity', '1')
    // …until its end is in view
    await listScroll(picker, 1e6)
    await expect(fade).toHaveCSS('opacity', '0')

    await page.keyboard.press('Escape')
    await expect(picker).toHaveCount(0)
    await expect.poll(grey).toBe('100%')
    // and with the drawer gone, so is the strip (the status bar is the app's black again)
    await sheet.getByRole('button', { name: 'Cancel' }).click()
    await page.keyboard.press('Escape')
    await noSheet(page)
    await expect(page.locator('.silk-status-tint')).toHaveCount(0)
  })

  test('reordering keeps the exercise you’re on current', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running(firstDone()) }))
    await startEditing(sheet)

    // the current one moves down two places
    await moveRow(sheet, 'Romanian Deadlift', 'Leg Extension')
    await expect.poll(() => sessionNames(page)).toEqual(['BACK SQUAT', 'BARBELL HIP THRUST', 'LEG EXTENSION', 'ROMANIAN DEADLIFT', ...PLAN.slice(4)])
    let s = (await liveSession(page))!
    expect(s.current).toBe(3)
    expect(s.status[0]).toBe('done')

    // another one jumps over it, from below to the top
    await moveRow(sheet, 'Crunch', 'Back Squat')
    await expect.poll(async () => (await sessionNames(page))[0]).toBe('CRUNCH')
    s = (await liveSession(page))!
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
    // today's workout is kept as it now is
    expect((await savedSession(page))!.exercises[(await savedSession(page))!.current].name).toBe('ROMANIAN DEADLIFT')
    await expect(sheetRow(sheet, 'Romanian Deadlift').locator('.row-current')).toHaveClass(/\bon\b/)
  })

  test('swap, add and reorder, then Done → Every Time keeps them for every Lower Body #1', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running() }))
    await startEditing(sheet)
    await swapIn(page, sheet, 'ROMANIAN DEADLIFT', 'GLUTE HAM RAISE')
    await expect.poll(async () => (await liveSession(page))?.swaps[1]).toBe('GLUTE HAM RAISE')
    expect(await tint(sheet, 'Glute Ham Raise')).toBe('swap')

    await moveRow(sheet, 'Back Squat', 'Glute Ham Raise')
    await expect.poll(() => sessionNames(page)).toEqual(['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2)])

    await addFromPicker(page, 'cable curl', 'Cable Curl')
    const today = ['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2), 'CABLE CURL']
    await expect.poll(() => sessionNames(page)).toEqual(today)
    expect((await liveSession(page))?.added.at(-1)).toBe(true)
    expect(await tint(sheet, 'Cable Curl')).toBe('added')
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 1 swapped · new order')
    // nothing is kept yet — not for good, and not today's workout either
    expect((await saved(page)).routines).toEqual({})
    expect((await saved(page)).pins).toEqual({})
    expect((await savedSession(page))!.exercises.map((e) => e.name)).toEqual(PLAN)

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
    expect(s.session!.exercises.map((e) => e.name)).toEqual(today)
  })

  test('Done → Just Today keeps the changes for today only', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running() }))
    await startEditing(sheet)
    await swapIn(page, sheet, 'ROMANIAN DEADLIFT', 'GLUTE HAM RAISE')
    await addFromPicker(page, 'cable curl', 'Cable Curl')
    await expect.poll(() => sessionNames(page)).toEqual([...PLAN, 'CABLE CURL'])

    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await tapIn(sheetWith(page, 'Keep these changes?'), 'Just Today')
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
    await expect(sheetRow(sheet, 'Romanian Deadlift').locator('.row-current')).toHaveClass(/\bon\b/)
  })

  test('reading, the list is quiet: a done exercise is greyed with a check, icons have no colour, no swap or addition marks; editing brings them in', async ({ page }) => {
    // Back Squat done as Hack Squat, an addition (Cable Curl) still to do, Romanian Deadlift swapped
    const names = ['BACK SQUAT', 'ROMANIAN DEADLIFT', 'CABLE CURL', 'BARBELL HIP THRUST']
    const ses = running({ ...firstDone(names, 1), swaps: ['HACK SQUAT', 'GLUTE HAM RAISE', null, null] }, names)
    const sheet = await openOverview(page, user({ session: ses }))
    const css = (row: Locator, sel: string, prop: string) => row.locator(sel).evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop)
    const done = sheetRow(sheet, 'Hack Squat')
    const swapped = sheetRow(sheet, 'Glute Ham Raise')
    const added = sheetRow(sheet, 'Cable Curl')
    const plain = sheetRow(sheet, 'Barbell Hip Thrust')

    // reading: the done one shows its check in place of its equipment; nothing is tinted, no badge shows
    await expect(done.locator('.row-icon-mark')).toHaveAttribute('data-status', 'done')
    expect(await css(done, '.row-icon-mark', 'opacity')).toBe('1')
    expect(await css(done, '.row-icon-equip', 'opacity')).toBe('0')
    await expect(plain.locator('.row-icon-mark')).toHaveCount(0)
    for (const row of [done, swapped, added]) expect(await css(row, '.row-badge', 'opacity')).toBe('0')
    expect(await tint(sheet, 'Glute Ham Raise')).toBe('plain')
    expect(await tint(sheet, 'Cable Curl')).toBe('plain')
    const grey = await css(plain, '.row-icon', 'color')
    expect(await css(added, '.row-icon', 'color')).toBe(grey)
    // (the swapped one is the exercise you're on: its icon is the current row's lime, not a swap colour)
    expect(await css(swapped, '.row-icon', 'color')).toBe('rgb(212, 255, 58)')
    // only the done one's name is greyed: the rest are white
    const white = await css(plain, '.row-title', 'color')
    expect(white).toBe('rgb(255, 255, 255)')
    for (const row of [swapped, added]) expect(await css(row, '.row-title', 'color')).toBe(white)
    expect(await tint(sheet, 'Hack Squat')).toBe('plain')
    expect(await css(done, '.row-title', 'color')).not.toBe(white)
    expect(await css(done, '.row-icon', 'color')).not.toBe(grey)
    // and it's struck through, across its name (the others aren't)
    const struck = (row: Locator) => row.locator('.row-strike').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)
    const line = (await done.locator('.row-strike').boundingBox())!
    const word = (await done.getByText('Hack Squat', { exact: true }).boundingBox())!
    expect(Math.abs(line.width - word.width)).toBeLessThan(2)
    expect(line.y).toBeGreaterThan(word.y)
    expect(line.y).toBeLessThan(word.y + word.height)
    expect(await struck(done)).toBe(1)
    for (const row of [swapped, added, plain]) await expect(row.locator('.row-strike')).toHaveCount(0)

    // editing: the equipment is back, the names are white or tinted, the badges are in
    await startEditing(sheet)
    await expect.poll(() => css(done, '.row-icon-equip', 'opacity')).toBe('1')
    expect(await struck(done)).toBe(0)
    expect(await css(done, '.row-icon-mark', 'opacity')).toBe('0')
    for (const row of [done, swapped, added]) await expect.poll(() => css(row, '.row-badge', 'opacity')).toBe('1')
    await expect.poll(() => tint(sheet, 'Glute Ham Raise')).toBe('swap')
    await expect.poll(() => tint(sheet, 'Cable Curl')).toBe('added')
    // (the done one's name too: it was swapped, so blue)
    await expect.poll(() => tint(sheet, 'Hack Squat')).toBe('swap')
    expect(await css(plain, '.row-title', 'color')).toBe(white)
    await expect.poll(() => css(plain, '.row-icon', 'color')).not.toBe(grey)

    // and back
    await cancelPill(sheet).click()
    await expect.poll(() => css(done, '.row-icon-mark', 'opacity')).toBe('1')
    await expect.poll(() => tint(sheet, 'Glute Ham Raise')).toBe('plain')
    expect(await struck(done)).toBe(1)
    await expect.poll(() => css(swapped, '.row-title', 'color')).toBe(white)
    for (const row of [done, swapped, added]) expect(await css(row, '.row-badge', 'opacity')).toBe('0')
  })

  test.describe('with motion on', () => {
    // (the suite runs with reduced motion, where the states just flip)
    test.use({ contextOptions: { reducedMotion: 'no-preference' } })

    test('a done exercise’s strikethrough is wiped away going into edit mode, and drawn again coming out', async ({ page }) => {
      const names = ['BACK SQUAT', 'ROMANIAN DEADLIFT']
      const sheet = await openOverview(page, user({ session: running(firstDone(names, 1), names) }))
      const row = sheetRow(sheet, 'Back Squat')
      await expect(row.locator('.row-strike')).toHaveCount(1)
      // every frame: how long the line is (of its full length), and where its left end is
      const watch = () =>
        row.locator('.row-strike').evaluate((el) => {
          const seen: number[][] = []
          ;(window as unknown as { seen: unknown }).seen = seen
          const full = (el as HTMLElement).offsetWidth
          const x0 = el.parentElement!.getBoundingClientRect().left + (el as HTMLElement).offsetLeft
          const tick = () => {
            const r = el.getBoundingClientRect()
            seen.push([r.width / full, r.left - x0])
            requestAnimationFrame(tick)
          }
          requestAnimationFrame(tick)
        })
      const seen = () => page.evaluate(() => (window as unknown as { seen: number[][] }).seen.splice(0))
      const partial = (f: number[][]) => f.filter(([w]) => w > 0.05 && w < 0.95)

      await watch()
      await editPill(sheet).click()
      await expect.poll(async () => (await row.locator('.row-strike').boundingBox())!.width).toBeLessThan(1)
      // on its way out it got shorter from the left: its left end moved right
      const out = partial(await seen())
      expect(out.length).toBeGreaterThan(1)
      for (const [, left] of out) expect(left).toBeGreaterThan(1)

      await cancelPill(sheet).click()
      await expect.poll(async () => (await row.locator('.row-strike').boundingBox())!.width).toBeGreaterThan(50)
      // on its way in it grew from the left: its left end stayed put
      const back = partial(await seen())
      expect(back.length).toBeGreaterThan(1)
      for (const [, left] of back) expect(Math.abs(left)).toBeLessThan(1)
    })
  })

  test('Reset All Changes puts the program back: swaps undone (a done one too), additions undone, done exercises stay done', async ({ page }) => {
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
    // the done exercise's swap counts too
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 2 swapped · new order')

    await sheet.getByRole('button', { name: 'Reset All Changes' }).click()
    const ask = sheetWith(page, 'Are you sure?')
    await expect(ask).toBeVisible()
    await expect(ask.getByText('You’re going to revert changes made to this program.')).toBeVisible()
    await ask.getByRole('button', { name: 'Reset All Changes' }).click()

    await expect.poll(() => sessionNames(page)).toEqual([...PLAN, 'CABLE CURL'])
    const s = (await liveSession(page))!
    expect(s.status).toEqual(['done', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending', 'done'])
    expect(s.swaps).toEqual([null, null, null, null, null, null, null, null])
    expect(s.added).toEqual([false, false, false, false, false, false, false, true])
    expect(s.exercises[s.current].name).toBe('LEG EXTENSION')
    await expect.poll(() => rowNames(sheet)).toEqual([...PLAN.map(pretty), 'Cable Curl'])
    await expect(sheet.getByRole('button', { name: 'Reset All Changes' })).toHaveCount(0)

    // today is the routine again: nothing to keep, so Done doesn't ask
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    await expect(page.getByText('Keep these changes?')).toHaveCount(0)
    expect((await saved(page)).routines).toEqual({})
    expect((await savedSession(page))!.exercises.map((e) => e.name)).toEqual([...PLAN, 'CABLE CURL'])
  })

  test('a swap on an exercise already done still counts: Reset is there, and puts the program’s exercise back', async ({ page }) => {
    const sheet = await openOverview(page, user({ session: running({ ...firstDone(), swaps: ['HACK SQUAT', null, null, null, null, null, null] }) }))
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 swapped')
    await sheet.getByRole('button', { name: 'Reset All Changes' }).click()
    await sheetWith(page, 'Are you sure?').getByRole('button', { name: 'Reset All Changes' }).click()
    await expect.poll(async () => (await liveSession(page))!.swaps[0]).toBeNull()
    expect((await liveSession(page))!.status[0]).toBe('done')
    await expect.poll(async () => (await rowNames(sheet))[0]).toBe('Back Squat')
  })

  test('the line counts the rows whose sets, reps or rest aren’t the program’s — not the numbers kept for an exercise taken out of today’s workout', async ({ page }) => {
    // the routine's addition (Cable Curl, on top) is done with five sets, Back Squat with four
    const names = ['CABLE CURL', ...PLAN]
    const tweaks = { [pinFor('CABLE CURL')]: { sets: { plan: 3, value: 5 } }, [pinFor('BACK SQUAT')]: { sets: { plan: 3, value: 4 } } }
    const sheet = await openOverview(page, user({ routines: { [ROUTINE]: { added: ['CABLE CURL'], order: names } }, tweaks, session: running({}, names) }))
    await startEditing(sheet)
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 added · 2 adjusted · new order')

    await rowAction(sheet, 'Cable Curl', 'Remove Cable Curl')
    await expect.poll(() => sessionNames(page)).toEqual(PLAN)
    // its five sets are still kept (for every Lower Body #1), but no row has them: only Back Squat's are a change
    await expect(subLine(sheet)).toHaveText('Drag to reorder · 1 adjusted')
    expect((await live(page)).tweaks).toEqual(tweaks)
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
    await expect.poll(async () => (await liveSession(page))?.swaps[1]).toBe('GLUTE HAM RAISE')

    await sheet.getByRole('button', { name: 'Reset All Changes' }).click()
    await tapIn(sheetWith(page, 'Are you sure?'), 'Reset All Changes')
    await expect.poll(async () => (await liveSession(page))?.swaps[1]).toBeNull()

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
    const s = (await liveSession(page))!
    expect(s.current).toBe(names.length - 1)
    await expect.poll(async () => (await rowNames(sheet)).at(-1)).toBe('Back Squat')
  })
})

/* ------------------------------------------------------------------ drafts (CLAUDE.md rule 2) */

test.describe('an edit is a draft until Done', () => {
  test('a reload in the middle of an edit keeps nothing: the workout is as it was', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    await swapIn(page, sheet, 'LEG EXTENSION', 'GOBLET SQUAT')
    await expect.poll(() => rowNames(sheet)).toEqual(['Romanian Deadlift', 'Back Squat', 'Barbell Hip Thrust', 'Goblet Squat', ...PLAN.slice(4).map(pretty)])

    await page.reload()
    const s = await saved(page)
    expect(s.routines).toEqual({})
    expect(s.pins).toEqual({})
    const again = await openExercises(page, 'Lower Body #1')
    expect(await rowNames(again)).toEqual(PLAN.map(pretty))
  })

  test('during a workout, a reload mid-edit leaves today’s workout as it was before Edit', async ({ page }) => {
    const before = running(firstDone())
    const sheet = await openOverview(page, user({ session: before }))
    await startEditing(sheet)
    await moveRow(sheet, 'Romanian Deadlift', 'Back Squat')
    await addFromPicker(page, 'cable curl', 'Cable Curl')
    await expect.poll(() => sessionNames(page)).toEqual(['ROMANIAN DEADLIFT', 'BACK SQUAT', ...PLAN.slice(2), 'CABLE CURL'])

    await page.reload()
    expect(await savedSession(page)).toEqual(before)
    expect((await saved(page)).routines).toEqual({})
  })
})

/* ------------------------------------------------------------------ change stamps (sync) */

test.describe('what’s kept is stamped for sync', () => {
  // (opening a drawer with a swipe also stamps a hint learned, `profile:swipeLearned`: these tests leave settings aside)
  const stamps = async (page: Page) => Object.fromEntries(Object.entries((await saved(page))._stamps ?? {}).filter(([k]) => !k.startsWith('profile:')))

  test('a drawer’s Done stamps just the records it changed — nothing mid-edit, nothing on Cancel', async ({ page }) => {
    await open(page, user())
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await moveRow(sheet, 'Back Squat', 'Romanian Deadlift')
    await expect.poll(async () => (await rowNames(sheet))[0]).toBe('Romanian Deadlift')
    expect(await stamps(page)).toEqual({})

    const before = Date.now()
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(editPill(sheet)).toBeVisible()
    const kept = await stamps(page)
    expect(Object.keys(kept)).toEqual([`routine:${ROUTINE}`])
    expect(kept[`routine:${ROUTINE}`].at).toBeGreaterThanOrEqual(before)
    expect(kept[`routine:${ROUTINE}`].gone).toBeUndefined()

    // an edit that's cancelled leaves the stamps as they were
    await startEditing(sheet)
    await moveRow(sheet, 'Romanian Deadlift', 'Back Squat')
    await cancelPill(sheet).click()
    await expect(editPill(sheet)).toBeVisible()
    expect(await stamps(page)).toEqual(kept)
  })

  test('deleting a logged workout stamps it and its lifts gone, and its week’s ticks changed', async ({ page }) => {
    const t = Date.now() - 3_600_000
    const lifts = [lift('BACK SQUAT', t, 100), lift('ROMANIAN DEADLIFT', t, 80, { t: t - 300_000 })]
    await open(page, user({ completed: { upperlower: { 1: [0] } }, sessions: [sessionLog('upperlower', 1, 0, t)], history: lifts }))
    const row = workoutRow(page, 'Lower Body #1')
    await swipe(page, row, -130)
    await swipeAction(row, 'trailing', 'Delete').click()
    await sheetWith(page, 'Delete Lower Body #1?').getByRole('button', { name: 'Delete Workout' }).click()
    // (kept once the undo snackbar goes)
    await expect.poll(async () => (await saved(page)).sessions, { timeout: 10_000 }).toEqual([])

    const s = await stamps(page)
    expect(s[`workout:${t}`]).toMatchObject({ gone: true })
    for (const l of lifts) expect(s[`lift:${l.t}|${l.ex}`]).toMatchObject({ gone: true })
    expect(s['done:upperlower|1']).toEqual({ at: expect.any(Number) })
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
    await expect.poll(() => rowNames(sheet)).toEqual(moved.map(pretty))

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
    expect(await rowNames(sheet)).toEqual(moved.map(pretty))
    expect((await saved(page)).routines).toEqual({})

    await page.keyboard.press('Escape')
    await tapIn(closeQuestion(page), 'Save Changes')
    await noSheet(page)
    expect((await saved(page)).routines).toEqual({ [ROUTINE]: { order: moved } })
    await expect(workoutRow(page, 'Lower Body #1')).toContainText('· edited')
  })

  test('from Home: Discard Changes puts the workout back as it was before Edit', async ({ page }) => {
    await open(page, user({ pins: { [pinFor('LEG PRESS')]: 'WALKING LUNGE' } }))
    const sheet = await openExercises(page, 'Lower Body #1')
    await startEditing(sheet)
    await swapIn(page, sheet, 'BACK SQUAT', 'HACK SQUAT')
    await expect.poll(async () => (await rowNames(sheet))[0]).toBe('Hack Squat')

    await page.keyboard.press('Escape')
    await tapIn(closeQuestion(page), 'Discard Changes')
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
    // (once it has come to rest: an Escape just as it arrives is lost)
    await settled(closeQuestion(page))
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
    await tapIn(closeQuestion(page), 'Just Today')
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
    await tapIn(closeQuestion(page), 'Discard Changes')
    await noSheet(page)
    expect(await savedSession(page)).toEqual(before)
    expect((await saved(page)).pins).toEqual({})
  })
})

/* ------------------------------------------------------------------ All workouts */

test.describe('All workouts', () => {
  test('a workout’s drawer opens when you tap its row, and Start starts it', async ({ page }) => {
    await open(page, user())
    await toAllWorkouts(page)

    await workoutRow(page, 'Upper Body #1').first().click()
    const sheet = drawer(page)
    await expect(sheet.getByText('Upper Body #1', { exact: true })).toBeVisible()
    await settled(sheet)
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
