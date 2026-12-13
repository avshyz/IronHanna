import type { Locator, Page } from '@playwright/test'
import { appRecedes, atHome, DAY, expect, firstDone, lift, LOWER_1, noSheet, open, openWorkout, pinFor, running, saved, savedSession, screenSettled, sessionLog, settled, shows, type Status, step, stubWakeLock, tapIn, tapWheel, test, topSheet, user, wake, wheel, workoutRow } from './fixtures'

/**
 * The in-workout flow: the warm-up, the exercise screen (weight, rest, next), skipping and swapping, the
 * overview drawer, finishing (and the streak splash), discarding, and a workout surviving a reload.
 * Editing the workout list (Edit in the overview) has its own spec.
 */

const N = LOWER_1.length

/** the first exercise skipped, everything else done but the last one (you're on it) */
const ONE_SKIPPED: Status[] = ['skipped', 'done', 'done', 'done', 'done', 'done', 'pending']

/** every exercise done but the one at `left` (the one you're on) */
const allDoneBut = (left: number) => ({
  current: left,
  status: LOWER_1.map((_, i): Status => (i === left ? 'pending' : 'done')),
  setsDone: LOWER_1.map((e, i) => (i === left ? 0 : e.sets)),
})

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
const segment = (page: Page, i: number, status: Status) => page.getByRole('listitem', { name: `Exercise ${i}: ${status}` })
const progress = (page: Page) => page.getByRole('list', { name: 'Workout progress' })
/** Home's lime resume card (on top of the list, where the workout's row is): it shows what you're on; its name says how far you are */
const resumeCard = (page: Page) => page.getByRole('button', { name: /^Resume Lower Body #1, \d+\/\d+ done/ })
const nextBtn = (page: Page) => page.getByRole('button', { name: 'Next', exact: true })
const finishBtn = (page: Page) => page.getByRole('button', { name: 'Finish', exact: true })
const restBtn = (page: Page) => page.getByRole('button', { name: /^(Start rest|End rest early|Rest over)/ })
/** the numbers' card: a tap on it opens the numbers into wheels (a draft: Done keeps it, Cancel doesn't); the weight's label converts it */
const doneTab = (page: Page) => page.getByRole('button', { name: 'Done', exact: true })
const cancelTab = (page: Page) => page.getByRole('button', { name: 'Cancel', exact: true })
const unitTab = (page: Page) => page.getByRole('button', { name: 'Show this weight in the other unit' })
/** it's closed: just the numbers, in their boxes */
const closed = (page: Page) => expect(doneTab(page)).toHaveCount(0)
const done = (page: Page) => doneTab(page).click()
/** open the card: a tap on one of its numbers */
const edit = async (page: Page) => {
  await tapWheel(page, 'Sets', 'value')
  await expect(doneTab(page)).toBeVisible()
}
/** the "Next up" card showing `name` (the card it replaces may still be fading out next to it) */
const nextUp = (page: Page, name: string) => page.locator('.next-up', { hasText: 'Next up' }).filter({ hasText: name })

/** seconds left on a running "m:ss" countdown, read from an accessible label */
function secondsIn(label: string | null, what: RegExp) {
  const m = what.exec(label ?? '')
  if (!m) return NaN
  return Number(m[1]) * 60 + Number(m[2])
}
const warmLeft = async (page: Page) => secondsIn(await page.getByRole('timer').getAttribute('aria-label'), /^(\d+):(\d\d) of warm-up left/)
const restLeft = async (page: Page) => secondsIn(await restBtn(page).getAttribute('aria-label'), /^End rest early, (\d+):(\d\d) left/)

/* ------------------------------------------------------------------ starting + the warm-up */

test.describe('starting a workout', () => {
  test('tapping a workout on Home starts it on the warm-up', async ({ page }) => {
    await open(page, user())
    await page.getByText('Lower Body #1', { exact: true }).first().click()

    await expect(heading(page, 'Warm up')).toBeVisible()
    await expect(page.getByText('Lower Body #1 · Week 1')).toBeVisible()
    await expect(page.getByRole('timer')).toHaveAttribute('aria-label', /^(5:00|4:5\d) of warm-up left$/)
    // what's first, so you can warm up on it
    await expect(nextUp(page, 'Back Squat')).toContainText('3 × 6 reps')
    // the per-exercise progress and the exercise toolbar wait until the warm-up is over
    await expect(progress(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Swap or skip this exercise' })).toHaveCount(0)
    for (const b of ['Add a minute to the warm-up', 'Pause the warm-up', 'Skip the warm-up']) await expect(page.getByRole('button', { name: b })).toBeVisible()

    const s = await savedSession(page)
    expect(s).toMatchObject({ program: 'upperlower', week: 1, day: 0, current: 0, warmupTotal: 300 })
    expect(s?.status).toEqual(Array(N).fill('pending'))
  })

  test('starting another workout while one is running offers to resume it', async ({ page }) => {
    await open(page, user({ session: running(firstDone()) }))
    await page.getByText('Upper Body #1', { exact: true }).first().click()

    const ask = topSheet(page)
    await expect(ask).toContainText('You have a workout in progress')
    await ask.getByRole('button', { name: 'Resume Current Workout' }).click()
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
    expect(await savedSession(page)).toMatchObject({ day: 0, current: 1 })
  })
})

test.describe('starting, with motion on', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  test('Home stays as it is — it never shrinks — while the workout slides up over it', async ({ page }) => {
    await open(page, user())
    await page.getByText('Lower Body #1', { exact: true }).first().click()
    // every screen on the page, all the way through the slide: none of them is scaled
    const smallest = () => page.evaluate(() => Math.min(...[...document.querySelectorAll('.screen')].map((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a)))
    const seen: number[] = []
    for (let i = 0; i < 10; i++) {
      seen.push(await smallest())
      await page.waitForTimeout(40)
    }
    expect(Math.min(...seen)).toBe(1)
    await expect(page.getByRole('button', { name: 'Skip the warm-up' })).toBeVisible()
  })
})

test.describe('warm-up', () => {
  test('+1 min adds a minute; Pause holds the time, +1 min still works, Resume carries on', async ({ page }) => {
    await page.clock.install()
    await open(page, user())
    await page.getByText('Lower Body #1', { exact: true }).first().click()
    await expect(page.getByRole('timer')).toHaveAttribute('aria-label', /^(5:00|4:5\d) of warm-up left$/)
    // (once the workout has finished sliding up: a tap while it's still moving can be lost in WebKit)
    await screenSettled(page)

    await page.getByRole('button', { name: 'Add a minute to the warm-up' }).click()
    await expect.poll(() => warmLeft(page)).toBeGreaterThan(330)
    expect(await warmLeft(page)).toBeLessThanOrEqual(360)
    expect(await savedSession(page)).toMatchObject({ warmupTotal: 360 })

    // a minute goes by
    await page.clock.fastForward(60_000)
    await expect.poll(() => warmLeft(page)).toBeLessThanOrEqual(300)

    await page.getByRole('button', { name: 'Pause the warm-up' }).click()
    await expect(page.getByRole('timer')).toHaveAttribute('aria-label', /, paused$/)
    const held = await warmLeft(page)
    expect(held).toBeGreaterThan(270)
    await expect(page.getByRole('button', { name: 'Resume the warm-up' })).toBeVisible()

    // paused: time passing changes nothing
    await page.clock.fastForward(90_000)
    await expect(page.getByRole('timer')).toHaveAttribute('aria-label', new RegExp(`^${Math.floor(held / 60)}:${String(held % 60).padStart(2, '0')} of warm-up left, paused$`))

    // +1 min while paused: exactly a minute more, still paused
    await page.getByRole('button', { name: 'Add a minute to the warm-up' }).click()
    await expect.poll(() => warmLeft(page)).toBe(held + 60)
    await expect(page.getByRole('timer')).toHaveAttribute('aria-label', /, paused$/)
    expect(await savedSession(page)).toMatchObject({ warmupTotal: 420 })

    // resume: it counts down again from there
    await page.getByRole('button', { name: 'Resume the warm-up' }).click()
    await expect(page.getByRole('timer')).not.toHaveAttribute('aria-label', /paused/)
    await page.clock.fastForward(30_000)
    await expect.poll(() => warmLeft(page)).toBeLessThanOrEqual(held + 60 - 29)
    expect(await warmLeft(page)).toBeGreaterThanOrEqual(held + 60 - 36)
    expect(await savedSession(page)).toMatchObject({ warmupPausedLeft: null })
  })

  test('Skip goes to the first exercise and shows the progress segments', async ({ page }) => {
    await open(page, user())
    await page.getByText('Lower Body #1', { exact: true }).first().click()
    await expect(heading(page, 'Warm up')).toBeVisible()
    // (once the workout has slid in: a tap aimed at a button still moving lands beside it)
    await screenSettled(page)

    await page.getByRole('button', { name: 'Skip the warm-up' }).click()
    await expect(heading(page, 'Back Squat')).toBeVisible()
    await expect(heading(page, 'Warm up')).toHaveCount(0)
    await expect(progress(page)).toBeVisible()
    await expect(progress(page).getByRole('listitem')).toHaveCount(N)
    await expect(page.getByRole('button', { name: 'Swap or skip this exercise' })).toBeVisible()
    await expect(nextUp(page, 'Romanian Deadlift')).toBeVisible()
    await expect.poll(async () => (await savedSession(page))?.warmupEndsAt).toBeNull()
  })

  test('when the warm-up runs out it says Go! and the first exercise comes in', async ({ page }) => {
    await page.clock.install()
    await open(page, user())
    await page.getByText('Lower Body #1', { exact: true }).first().click()
    await expect(heading(page, 'Warm up')).toBeVisible()

    await page.clock.fastForward(5 * 60_000)
    await expect(page.getByRole('timer')).toHaveAttribute('aria-label', 'Warm-up done')
    await expect(page.getByText('Go!', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pause the warm-up' })).toBeDisabled()

    // a short "Go!" beat, then the first exercise
    await page.clock.fastForward(2_500)
    await expect(heading(page, 'Back Squat')).toBeVisible()
    await expect(progress(page)).toBeVisible()
    await expect.poll(async () => (await savedSession(page))?.warmupEndsAt).toBeNull()
  })
})

/* ------------------------------------------------------------------ the exercise screen */

test.describe('exercise screen', () => {
  test('shows the sets, reps and rest of the exercise', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await expect(heading(page, 'Back Squat')).toBeVisible()
    await expect(page.getByText('Quads · Glutes')).toBeVisible()
    await shows(page, 'Sets', '3')
    await shows(page, 'Reps', '6')
    await shows(page, 'Rest', '3 min')
    await expect(segment(page, 1, 'pending')).toBeVisible()
  })

  test('the numbers sit in their boxes; a tap on the card grows each box into a wheel, Done shrinks them back', async ({ page }) => {
    await openWorkout(page, user({ session: running(), weights: { 'BACK SQUAT': 60 } }))
    const box = page.locator('.wheel').first()
    const height = async () => Math.round((await box.boundingBox())!.height)
    // reading: a box just taller than its number, nothing to move, no buttons
    expect(await height()).toBe(46)
    await expect(wheel(page, 'Reps')).toHaveAttribute('aria-readonly', 'true')
    await closed(page)
    await expect(cancelTab(page)).toHaveCount(0)

    // a tap on a number opens the card (it doesn't change the number)
    await tapWheel(page, 'Reps', 'value')
    await expect(doneTab(page)).toBeVisible()
    await expect(cancelTab(page)).toBeVisible()
    await expect.poll(height).toBe(98)
    await expect(wheel(page, 'Reps')).not.toHaveAttribute('aria-readonly', 'true')
    await shows(page, 'Reps', '6')
    await step(page, 'Reps', 1)

    await done(page)
    await closed(page)
    await expect.poll(height).toBe(46)
    await shows(page, 'Reps', '7')
    // closed, the arrow keys don't move it
    await wheel(page, 'Reps').press('ArrowUp')
    await shows(page, 'Reps', '7')
    // a changed number stays lime, but its way back is only there while editing
    await expect(page.locator('.wheel.changed')).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Reset reps to 6' })).toHaveCount(0)
    await expect(page.getByText('Kept for every Lower Body #1', { exact: true })).toHaveCount(0)

    // from the keyboard, Enter on a number opens the card
    await wheel(page, 'Reps').press('Enter')
    await expect(doneTab(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await closed(page)
  })

  test('sets, reps and rest are wheels: a step on one is kept for this workout and logged with the exercise', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await edit(page)
    await step(page, 'Reps', 2)
    await step(page, 'Sets', -1)
    await step(page, 'Rest', 1)
    await shows(page, 'Reps', '8')
    await shows(page, 'Sets', '2')
    await shows(page, 'Rest', '4 min')
    // a changed one's label is the way back, and the card says where it's kept
    await expect(page.getByRole('button', { name: 'Reset reps to 6' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reset sets to 3' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reset rest to 3 min' })).toBeVisible()
    await expect(page.getByText('Kept for every Lower Body #1', { exact: true })).toBeVisible()
    // a draft: nothing is kept until Done
    expect((await saved(page)).tweaks ?? {}).toEqual({})
    await expect(restBtn(page)).toContainText('Rest 3:00')
    await done(page)
    // kept for Lower Body #1, against the prescription it was changed from
    await expect.poll(async () => (await saved(page)).tweaks).toEqual({ [pinFor('BACK SQUAT')]: { sets: { plan: 3, value: 2 }, reps: { plan: 6, value: 8 }, rest: { plan: 3, value: 4 } } })
    // the rest timer counts the new rest
    await expect(restBtn(page)).toContainText('Rest 4:00')

    // still there after a reload, and logged with the exercise
    await page.reload()
    await workoutRow(page, 'In progress').click()
    await shows(page, 'Reps', '8')
    await nextBtn(page).click()
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
    expect((await saved(page)).history).toEqual([expect.objectContaining({ ex: 'BACK SQUAT', sets: 2, reps: 8 })])
  })

  test('a wheel scrolled by a finger rests on a value and keeps it; the arrow keys step it too', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await edit(page)
    // (Playwright's WebKit can't scroll by touch: a finger lands, leaves the wheel between two values, and lifts)
    await wheel(page, 'Reps').evaluate((el) => {
      el.dispatchEvent(new Event('touchstart'))
      el.scrollTo({ top: el.scrollTop + 2 * 38 + 10 })
      el.dispatchEvent(new Event('touchend'))
    })
    await shows(page, 'Reps', '8')

    await wheel(page, 'Reps').press('ArrowDown')
    await shows(page, 'Reps', '7')
    await wheel(page, 'Reps').press('ArrowUp')
    await wheel(page, 'Reps').press('ArrowUp')
    await shows(page, 'Reps', '9')

    // a mouse drags it: up by two values and a bit
    const box = (await wheel(page, 'Reps').boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 40, { steps: 4 })
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 2 * 38 - 8, { steps: 4 })
    // (held still, then let go: it rolls onto the nearest value)
    await page.waitForTimeout(150)
    await page.mouse.up()
    await shows(page, 'Reps', '11')

    // thrown, it coasts on past where the mouse let go
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 40, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => Number(await wheel(page, 'Reps').getAttribute('aria-valuetext'))).toBeGreaterThan(13)
  })

  test('with no weight yet, the weight wheel goes up to 100 kg', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await expect(wheel(page, 'Weight')).toHaveAttribute('aria-valuemax', '100')
  })

  test('a heavy lift’s wheel goes 20 steps above the weight, and its top moves up as the weight does', async ({ page }) => {
    await openWorkout(page, user({ session: running(), weights: { 'BACK SQUAT': 140 } }))
    await expect(wheel(page, 'Weight')).toHaveAttribute('aria-valuemax', '190')
    await edit(page)
    await step(page, 'Weight', 1)
    await shows(page, 'Weight', '142.5 kg')
    await expect(wheel(page, 'Weight')).toHaveAttribute('aria-valuemax', '192.5')
  })

  test('near its last value the weight wheel gets more of them, and stays where it was being moved to', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await edit(page)
    const w = wheel(page, 'Weight')
    await expect(w).toHaveAttribute('aria-valuemax', '100')
    // a finger moves it to 90 kg, 4 rows from its last (a touch, then the scrolling)
    await w.evaluate((el) => {
      el.dispatchEvent(new Event('touchstart'))
      el.scrollTop = 36 * 38
    })
    await expect(w).toHaveAttribute('aria-valuemax', '150')
    // (still held: the new rows didn't put it back on its value)
    expect(await w.evaluate((el) => el.scrollTop)).toBe(36 * 38)
    await w.evaluate((el) => el.dispatchEvent(new Event('touchend')))
    await shows(page, 'Weight', '90 kg')
    await expect(w).toHaveAttribute('aria-valuemax', '150')
  })

  test('a fling that coasts on for seconds is still the finger’s: where it stops is the new value', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await edit(page)
    const w = wheel(page, 'Reps')
    await shows(page, 'Reps', '6')
    // a touch, then nothing but scrolling for longer than a value may otherwise lag behind a touch
    await w.evaluate(async (el) => {
      el.dispatchEvent(new Event('touchstart'))
      el.dispatchEvent(new Event('touchend'))
      el.style.scrollSnapType = 'none'
      const from = el.scrollTop
      const t0 = performance.now()
      await new Promise<void>((done) => {
        const tick = () => {
          const t = Math.min(1, (performance.now() - t0) / 4600)
          el.scrollTop = from + t * 3 * 38
          if (t < 1) requestAnimationFrame(tick)
          else done()
        }
        requestAnimationFrame(tick)
      })
      el.style.scrollSnapType = ''
    })
    await shows(page, 'Reps', '9')
  })

  test('a weight that is one side’s says "/ side"; editing, the label’s two words come together', async ({ page }) => {
    await openWorkout(page, user({ session: running({}, ['DUMBBELL INCLINE PRESS', 'BACK SQUAT']), weights: { 'DUMBBELL INCLINE PRESS': 20, 'BACK SQUAT': 60 } }))
    const label = page.locator('.wheel-label.unit')
    await expect(label).toHaveText(/Weight\s*\/ side/i)
    await shows(page, 'Weight', '20 kg per side')
    const dx = (sel: string) => label.locator(sel).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)
    // reading: the button's pill is around the word and the unit switch's mark; "/ side" comes after it
    const pill = (await label.locator('.wheel-label-pill').boundingBox())!
    const side = (await label.locator('.wheel-label-side').boundingBox())!
    expect(side.x).toBeGreaterThanOrEqual(pill.x + pill.width + 9)
    await expect(label.locator('.wheel-unit-mark')).toHaveCSS('opacity', '1')
    expect(await dx('.wheel-label-side')).toBe(0)
    // editing: the mark is gone, and the words have closed the gap it left (transforms: nothing jumps)
    await edit(page)
    await expect(label.locator('.wheel-unit-mark')).toHaveCSS('opacity', '0')
    await expect.poll(() => dx('.wheel-label-side')).toBe(-13)
    await expect.poll(() => dx('.wheel-label-text')).toBe(13)
    await cancelTab(page).click()
    await closed(page)

    // a barbell's weight is the whole weight
    await page.getByRole('button', { name: /^Next/ }).click()
    await expect(page.locator('.wheel-label.unit')).toHaveCount(1)
    await expect(page.locator('.wheel-label.unit')).toHaveText(/^Weight$/i)
    await shows(page, 'Weight', '60 kg')
  })

  test('a one-legged move with a dumbbell in each hand counts its reps and its weight per side', async ({ page }) => {
    await openWorkout(page, user({ session: running({}, ['BULGARIAN SPLIT SQUAT']), weights: { 'BULGARIAN SPLIT SQUAT': 16 } }))
    await expect(page.locator('.wheel-label.unit')).toHaveText(/Weight\s*\/ side/i)
    await shows(page, 'Weight', '16 kg per side')
  })

  test('a long weight in the other unit fits its box, ≈ included', async ({ page }) => {
    await openWorkout(page, user({ session: running(), weights: { 'BACK SQUAT': 135 } }))
    await page.getByRole('button', { name: 'Show this weight in the other unit' }).click()
    await shows(page, 'Weight', '297.5 lb')
    const box = (await page.locator('.wheel-figure').boundingBox())!
    await expect
      .poll(async () => {
        const approx = (await page.locator('.wheel-figure-approx > span').boundingBox())!
        const unit = (await page.locator('.wheel-figure .stat-unit').boundingBox())!
        return approx.x >= box.x && unit.x + unit.width <= box.x + box.width
      })
      .toBe(true)
  })

  test('editing is a draft: Cancel or Escape throws it away; Done, or a tap off the card, keeps it', async ({ page }) => {
    await openWorkout(page, user({ session: running(), weights: { 'BACK SQUAT': 60 } }))
    await edit(page)
    await step(page, 'Reps', 2)
    await step(page, 'Weight', 1)
    await cancelTab(page).click()
    await closed(page)
    await expect(cancelTab(page)).toHaveCount(0)
    await shows(page, 'Reps', '6')
    await shows(page, 'Weight', '60 kg')

    await edit(page)
    await step(page, 'Rest', 1)
    await page.keyboard.press('Escape')
    await closed(page)
    await shows(page, 'Rest', '3 min')
    let s = await saved(page)
    expect(s.tweaks ?? {}).toEqual({})
    expect(s.weights).toEqual({ 'BACK SQUAT': 60 })

    // each edit starts from what's kept, not from what was thrown away
    await edit(page)
    await shows(page, 'Reps', '6')
    await expect(page.getByRole('button', { name: /^Reset / })).toHaveCount(0)

    // a tap anywhere off the card is Done
    await step(page, 'Sets', 1)
    await step(page, 'Weight', 1)
    await heading(page, 'Back Squat').click()
    await closed(page)
    await shows(page, 'Sets', '4')
    await shows(page, 'Weight', '62.5 kg')
    await expect.poll(async () => (await saved(page)).tweaks).toEqual({ [pinFor('BACK SQUAT')]: { sets: { plan: 3, value: 4 } } })
    s = await saved(page)
    expect(s.weights).toEqual({ 'BACK SQUAT': 62.5 })
  })

  test('a wheel that loses its place without being touched goes back to its value instead of taking a new one', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await edit(page)
    // (what a browser does to a rebuilt or hidden scroller: its scroll position is gone)
    await wheel(page, 'Reps').evaluate((el) => el.scrollTo({ top: 0 }))
    await expect.poll(() => wheel(page, 'Reps').evaluate((el) => el.scrollTop)).toBe(5 * 38)
    await shows(page, 'Reps', '6')
    expect((await saved(page)).tweaks ?? {}).toEqual({})
  })

  test('a changed wheel’s label, or stepping back to the plan, drops the change; a wheel stops at its ends', async ({ page }) => {
    const tweaks = { [pinFor('BACK SQUAT')]: { sets: { plan: 3, value: 2 }, reps: { plan: 6, value: 9 } } }
    await openWorkout(page, user({ session: running(), tweaks }))
    await shows(page, 'Reps', '9')
    await expect(page.locator('.wheel.changed')).toHaveCount(2)
    await edit(page)
    // the label puts the program's number back
    await page.getByRole('button', { name: 'Reset reps to 6' }).click()
    await shows(page, 'Reps', '6')
    await expect(page.getByRole('button', { name: 'Reset reps to 6' })).toHaveCount(0)
    // so does stepping back to it
    await step(page, 'Sets', 1)
    await expect(page.getByRole('button', { name: 'Reset sets to 3' })).toHaveCount(0)
    await expect(page.getByText('Kept for every Lower Body #1', { exact: true })).toHaveCount(0)
    await done(page)
    await expect.poll(async () => (await saved(page)).tweaks ?? {}).toEqual({})

    // one set at least: there's nothing above it to step to
    await edit(page)
    await step(page, 'Sets', -2)
    await shows(page, 'Sets', '1')
    await tapWheel(page, 'Sets', 'above')
    await shows(page, 'Sets', '1')
  })

  test('a change applies to this workout only, and only while the program still prescribes what it changed', async ({ page }) => {
    await openWorkout(
      page,
      user({
        session: running(),
        tweaks: {
          // another workout's Back Squat
          'upperlower|2|BACK SQUAT': { reps: { plan: 6, value: 12 } },
          // changed from a prescription this week no longer has (6 reps now)
          [pinFor('BACK SQUAT')]: { sets: { plan: 4, value: 5 } },
        },
      }),
    )
    await shows(page, 'Reps', '6')
    await shows(page, 'Sets', '3')
    await expect(page.locator('.wheel.changed')).toHaveCount(0)
  })

  test('the weight wheel steps by 2.5 kg and never goes below zero', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await shows(page, 'Weight', 'Not set')

    await edit(page)
    await step(page, 'Weight', 1)
    await shows(page, 'Weight', '2.5 kg')
    await step(page, 'Weight', 2)
    await shows(page, 'Weight', '7.5 kg')
    await step(page, 'Weight', -1)
    await shows(page, 'Weight', '5 kg')
    await done(page)
    await expect.poll(async () => (await saved(page)).weights).toEqual({ 'BACK SQUAT': 5 })

    await edit(page)
    await step(page, 'Weight', -2)
    await shows(page, 'Weight', 'Not set')
    // nothing above nothing
    await tapWheel(page, 'Weight', 'above')
    await shows(page, 'Weight', 'Not set')
    await done(page)
    await expect.poll(async () => (await saved(page)).weights).toEqual({ 'BACK SQUAT': 0 })
  })

  test('with no weight yet it is a pencil, which becomes a dash to swipe up from when the card opens; a weight is never typed', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await shows(page, 'Weight', 'Not set')
    // (nothing to convert yet: its label is a plain label)
    await expect(unitTab(page)).toBeDisabled()
    // reading: a pencil over the (hidden) wheel; open: the pencil is gone, and the wheel shows its dash
    const pencil = page.locator('.wheel-col.weight .wheel-figure').filter({ has: page.locator('.wheel-pencil') })
    const drum = page.locator('.wheel-col.weight .wheel-drum')
    await expect(pencil).toHaveCSS('opacity', '1')
    await expect(drum).toHaveCSS('opacity', '0')

    await tapWheel(page, 'Weight', 'value')
    await expect(doneTab(page)).toBeVisible()
    await expect(drum).toHaveCSS('opacity', '1')
    await expect(pencil).toHaveCSS('opacity', '0')
    // (it only fades, as a weight's figure does: turning it as well made the card lag on an iPhone)
    await expect(pencil.locator('.wheel-pencil')).toHaveCSS('transform', 'none')
    await expect(page.locator('.wheel-col.weight .wheel-row.on')).toHaveText('–')
    // a tap on the open weight doesn't ask for a number
    await tapWheel(page, 'Weight', 'value')
    await expect(page.getByRole('textbox')).toHaveCount(0)

    await step(page, 'Weight', 2)
    await shows(page, 'Weight', '5 kg')
    await done(page)
    await expect.poll(async () => (await saved(page)).weights).toEqual({ 'BACK SQUAT': 5 })
    await expect(unitTab(page)).toBeEnabled()
    await expect(page.locator('.wheel-figure')).toContainText('5.0')
  })

  test('while reading, the weight’s label shows it in the other unit; Edit switches that off', async ({ page }) => {
    await openWorkout(page, user({ session: running(), weights: { 'BACK SQUAT': 60 } }))
    await shows(page, 'Weight', '60 kg')
    await expect(unitTab(page)).toHaveAttribute('aria-pressed', 'false')
    const figure = page.locator('.wheel-figure')
    await expect(figure).toContainText('60.0')

    await unitTab(page).click()
    await expect(unitTab(page)).toHaveAttribute('aria-pressed', 'true')
    await shows(page, 'Weight', '132.5 lb')
    await expect(figure).toContainText('≈132.5')
    // (only how it's shown: nothing is saved in the other unit, and it isn't a way into editing)
    expect((await saved(page)).weights).toEqual({ 'BACK SQUAT': 60 })
    expect((await saved(page)).unit).toBe('kg')
    await closed(page)

    // editing is in your own unit: the conversion goes, and its button with it
    await edit(page)
    await shows(page, 'Weight', '60 kg')
    await expect(unitTab(page)).toBeDisabled()
    await step(page, 'Weight', 1)
    await shows(page, 'Weight', '62.5 kg')

    await done(page)
    await expect(unitTab(page)).toHaveAttribute('aria-pressed', 'false')
    await shows(page, 'Weight', '62.5 kg')
    await unitTab(page).click()
    await shows(page, 'Weight', '138 lb')
  })
})

test.describe('a wheel still spinning', () => {
  // (with reduced motion a thrown wheel lands at once: there's no spin to interrupt)
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  test('a tap on its Reset stops it and puts the program’s number back', async ({ page }) => {
    const tweaks = { [pinFor('BACK SQUAT')]: { reps: { plan: 6, value: 9 } } }
    await openWorkout(page, user({ session: running(), tweaks }))
    await edit(page)
    await shows(page, 'Reps', '9')
    // (once the boxes have grown)
    await expect.poll(async () => Math.round((await page.locator('.wheel').first().boundingBox())!.height)).toBe(98)
    const box = (await wheel(page, 'Reps').boundingBox())!
    // thrown hard with the mouse: it coasts for a second or so
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 60, { steps: 5 })
    await page.mouse.up()
    await page.getByRole('button', { name: 'Reset reps to 6' }).click()
    await shows(page, 'Reps', '6')
    // …and it stays there: where it was heading isn't taken as a new value
    await page.waitForTimeout(1800)
    await shows(page, 'Reps', '6')
    await expect.poll(() => wheel(page, 'Reps').evaluate((el) => el.scrollTop)).toBe(5 * 38)
  })

  test('Done waits for it, and keeps the number it lands on', async ({ page }) => {
    await openWorkout(page, user({ session: running(), weights: { 'BACK SQUAT': 60 } }))
    await edit(page)
    await expect.poll(async () => Math.round((await page.locator('.wheel').first().boundingBox())!.height)).toBe(98)
    const box = (await wheel(page, 'Weight').boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 60, { steps: 5 })
    await page.mouse.up()
    // (still rolling: the card stays open until it has stopped)
    await doneTab(page).click()
    await closed(page)
    const kg = parseFloat((await wheel(page, 'Weight').getAttribute('aria-valuetext'))!)
    expect(kg).toBeGreaterThan(65)
    await expect.poll(async () => (await saved(page)).weights['BACK SQUAT']).toBe(kg)
    // …and the wheel is on that number, not somewhere it rolled to afterwards
    await page.waitForTimeout(600)
    await shows(page, 'Weight', `${kg} kg`)
  })
})

test.describe('rest timer', () => {
  test('Rest counts a set and counts down; tapping it ends the rest early', async ({ page }) => {
    await page.clock.install()
    await openWorkout(page, user({ session: running() }))
    await expect(restBtn(page)).toHaveAccessibleName('Start rest')
    await expect(restBtn(page)).toContainText('Rest 3:00')

    await restBtn(page).click()
    await expect(restBtn(page)).toHaveAccessibleName(/^End rest early, (3:00|2:5\d) left$/)
    await expect.poll(() => savedSession(page)).toMatchObject({ restTotal: 180, setsDone: [1, 0, 0, 0, 0, 0, 0] })

    await page.clock.fastForward(10_000)
    await expect.poll(() => restLeft(page)).toBeLessThanOrEqual(170)
    expect(await restLeft(page)).toBeGreaterThanOrEqual(164)

    // end it early: the button is back to Rest, the rest is cleared
    await restBtn(page).click()
    await expect(restBtn(page)).toHaveAccessibleName('Start rest')
    await expect.poll(async () => (await savedSession(page))?.restEndsAt).toBeNull()
    expect(await savedSession(page)).toMatchObject({ setsDone: [1, 0, 0, 0, 0, 0, 0] })
  })

  test('a hold: play starts its timer; at zero a check, the set counts and the rest starts; then play again', async ({ page }) => {
    await page.clock.install()
    const plank = { name: 'PLANK', sets: 3, reps: 20, unit: 'sec' as const, rpe: 8, rest: [1, 2] as [number, number] }
    await openWorkout(page, user({ session: running({ exercises: [plank, LOWER_1[0]] }, ['PLANK', 'BACK SQUAT']) }))
    await expect(heading(page, 'Plank')).toBeVisible()
    const start = page.getByRole('button', { name: 'Start the 20 s hold' })
    await expect(start).toBeVisible()
    await screenSettled(page)
    // in the middle of the free space, under the cue
    const [cue, b, space] = [await page.locator('.cue').boundingBox(), await start.boundingBox(), await page.locator('.hold-space').boundingBox()]
    expect(b!.y).toBeGreaterThan(cue!.y + cue!.height)
    expect(Math.abs(b!.y + b!.height / 2 - (space!.y + space!.height / 2))).toBeLessThan(2)

    // a rest running: starting the hold ends it
    await restBtn(page).click()
    await expect(restBtn(page)).toHaveAccessibleName(/^End rest early/)
    await start.click()
    const holding = page.getByRole('button', { name: /^Stop the hold, \d+ s left$/ })
    await expect(holding).toHaveAccessibleName('Stop the hold, 20 s left')
    await expect(restBtn(page)).toHaveAccessibleName('Start rest')
    expect(await savedSession(page)).toMatchObject({ setsDone: [1, 0] })

    await page.clock.fastForward(10_000)
    await expect(holding).toHaveAccessibleName(/^Stop the hold, (10|9) s left$/)

    // the time runs out: a check, the set counts, the rest starts
    await page.clock.fastForward(10_500)
    await expect(page.getByRole('button', { name: 'Hold done' })).toBeVisible()
    await expect.poll(() => savedSession(page)).toMatchObject({ setsDone: [2, 0], restTotal: 60 })
    await expect(restBtn(page)).toHaveAccessibleName(/^End rest early/)

    // a moment later, play again for the next set
    await page.clock.fastForward(2_500)
    await expect(start).toBeVisible()

    // stopped partway, it counts nothing
    await start.click()
    await page.clock.fastForward(5_000)
    await holding.click()
    await expect(start).toBeVisible()
    await page.clock.fastForward(20_000)
    await expect(start).toBeVisible()
    expect(await savedSession(page)).toMatchObject({ setsDone: [2, 0] })

    // an exercise done in reps has no hold
    await page.getByRole('button', { name: /^Next/ }).click()
    await expect(heading(page, 'Back Squat')).toBeVisible()
    // (its card, not the page: after the clock's jumps, the plank's card takes its time sliding away)
    const card = page.locator('.stack').filter({ has: heading(page, 'Back Squat') }).last()
    await expect(card.locator('.hold')).toHaveCount(0)
    await expect(card.locator('.wheel-label', { hasText: /^Reps$/i })).toHaveCount(1)
  })

  test('a rest that runs out says Go!, then hands the button back', async ({ page }) => {
    await page.clock.install()
    await openWorkout(page, user({ session: running() }))
    await restBtn(page).click()
    await expect(restBtn(page)).toHaveAccessibleName(/^End rest early/)

    await page.clock.fastForward(3 * 60_000)
    await expect(restBtn(page)).toHaveAccessibleName('Rest over')
    await expect(restBtn(page)).toContainText('Go!')

    await page.clock.fastForward(2_500)
    await expect(restBtn(page)).toHaveAccessibleName('Start rest')
    await expect.poll(async () => (await savedSession(page))?.restEndsAt).toBeNull()
  })

  test('the rest keeps running when you move on to the next exercise', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await restBtn(page).click()
    await expect(restBtn(page)).toHaveAccessibleName(/^End rest early/)
    await nextBtn(page).click()
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
    await expect(restBtn(page)).toHaveAccessibleName(/^End rest early/)
  })
})

test.describe('moving through the workout', () => {
  test('Next marks the exercise done, logs it and moves on', async ({ page }) => {
    await openWorkout(page, user({ session: running(), weights: { 'BACK SQUAT': 100 } }))
    await nextBtn(page).click()

    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
    await expect(segment(page, 1, 'done')).toBeVisible()
    await expect(nextUp(page, 'Barbell Hip Thrust')).toBeVisible()
    const s = await saved(page)
    expect(s.session).toMatchObject({ current: 1, status: ['done', ...Array(N - 1).fill('pending')] })
    expect(s.history).toEqual([expect.objectContaining({ ex: 'BACK SQUAT', weight: 100, sets: 3, reps: 6, day: 0, week: 1, program: 'upperlower' })])
  })

  test('the progress segments jump to an exercise', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await segment(page, 4, 'pending').click()
    await expect(heading(page, 'Leg Extension')).toBeVisible()
    await expect(nextUp(page, 'Lying Leg Curl')).toBeVisible()
    await expect.poll(async () => (await savedSession(page))?.current).toBe(3)

    // jumping changes nothing about what's done
    await segment(page, 1, 'pending').click()
    await expect(heading(page, 'Back Squat')).toBeVisible()
    expect(await savedSession(page)).toMatchObject({ current: 0, status: Array(N).fill('pending') })
  })

  test('a tap a little off the progress bar still lands on its segment, never on the header buttons above its ends', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    const first = segment(page, 1, 'pending')
    const last = segment(page, N, 'pending')
    const piece = async (seg: Locator) => (await seg.locator('.segment-track').boundingBox())!

    // each segment is a tall strip around its 6px piece of the bar, starting clear of the Close and Overview
    // buttons right above the bar's two ends (iOS gives a tap that misses everything to the nearest button)
    for (const [seg, button] of [
      [first, 'Close workout'],
      [last, 'Workout overview'],
    ] as const) {
      const strip = (await seg.boundingBox())!
      const above = (await page.getByRole('button', { name: button }).boundingBox())!
      expect(strip.height).toBeGreaterThanOrEqual(28)
      expect(strip.y - (above.y + above.height)).toBeGreaterThanOrEqual(8)
    }

    // under the Overview button's end: a tap well below the last piece goes to the last exercise, no drawer
    const end = await piece(last)
    await page.touchscreen.tap(end.x + end.width / 2, end.y + end.height + 10)
    await expect(heading(page, 'Crunch')).toBeVisible()
    await noSheet(page)

    // under Close: a tap just above the first piece goes back to the first, and the workout stays open
    const start = await piece(first)
    await page.touchscreen.tap(start.x + start.width / 2, start.y - 6)
    await expect(heading(page, 'Back Squat')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Close workout' })).toBeVisible()
    expect(await savedSession(page)).toMatchObject({ current: 0, status: Array(N).fill('pending') })
  })

  test('Skip for Now skips the exercise; the skipped tile brings you back to it', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    await tapIn(topSheet(page), 'Skip for Now')

    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
    await expect(segment(page, 1, 'skipped')).toBeVisible()
    expect(await savedSession(page)).toMatchObject({ current: 1, status: ['skipped', ...Array(N - 1).fill('pending')] })

    const tile = page.getByRole('button', { name: '1 skipped: Back Squat. Revisit' })
    await expect(tile).toBeVisible()
    await tile.click()
    await expect(heading(page, 'Back Squat')).toBeVisible()
    await expect(page.getByText('· skipped earlier')).toBeVisible()
    // you're on it: no tile for it
    await expect(page.getByRole('button', { name: /skipped: .*Revisit/ })).toHaveCount(0)

    // doing it now counts it as done, and carries on with what's left
    await nextBtn(page).click()
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
    await expect(segment(page, 1, 'done')).toBeVisible()
    expect(await savedSession(page)).toMatchObject({ current: 1, status: ['done', ...Array(N - 1).fill('pending')] })
  })

  test('with two skipped, the tile names both and opens the overview', async ({ page }) => {
    const status: Status[] = ['skipped', 'skipped', 'pending', 'pending', 'pending', 'pending', 'pending']
    await openWorkout(page, user({ session: running({ current: 2, status }) }))
    await expect(heading(page, 'Barbell Hip Thrust')).toBeVisible()
    await page.getByRole('button', { name: '2 skipped: Back Squat, Romanian Deadlift. Revisit' }).click()
    await expect(topSheet(page)).toContainText('0 of 7 done · Week 1')
  })

  test('once only skipped ones are left, Next up says to do the skipped one now', async ({ page }) => {
    await openWorkout(page, user({ session: running({ current: 6, status: ONE_SKIPPED }) }))
    await expect(heading(page, 'Crunch')).toBeVisible()

    const doNow = page.getByRole('button', { name: 'Do Back Squat now' })
    await expect(doNow).toContainText('Skipped earlier · do it now')
    await doNow.click()
    await expect(heading(page, 'Back Squat')).toBeVisible()
  })
})

/* ------------------------------------------------------------------ swapping */

test.describe('swap sheet', () => {
  test('lists the planned exercise and the alternatives', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    const sheet = topSheet(page)
    await expect(sheet).toContainText('Swap Back Squat')
    await expect(sheet.getByRole('button', { name: /^Back Squat/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(sheet.getByRole('button', { name: /^Back Squat/ })).toContainText('Doing this now')
    for (const alt of ['Hack Squat', 'Smith Machine Squat', 'Leg Press']) await expect(sheet.getByRole('button', { name: new RegExp(`^${alt}`) })).toHaveAttribute('aria-pressed', 'false')
    await expect(sheet.getByRole('button', { name: /^Leg Press/ })).toContainText('then add 3 × 15 back extensions')
    // (the book's substitutes are all the back squat has)
    await expect(sheet.locator('.list-header')).toHaveText(['Planned', 'From the program'])
  })

  test('the app’s own suggestions come after the book’s; an alternative that’s in today’s workout already can’t be picked', async ({ page }) => {
    await openWorkout(page, user({ session: running({ current: 1 }) }))
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    const sheet = topSheet(page)
    await expect(sheet.locator('.list-header')).toHaveText(['Planned', 'From the program', 'More suggestions'])
    await expect(sheet.locator('.list').nth(1).locator('.cell-title')).toHaveText(['Glute Ham Raise', 'Barbell Hip Thrust', 'Cable Pull-Through'])
    await expect(sheet.locator('.list').nth(2).locator('.cell-title')).toHaveText(['Dumbbell 45° Hyperextension'])
    // the hip thrust is the next exercise today: not a second time
    const taken = sheet.getByRole('button', { name: /^Barbell Hip Thrust/ })
    await expect(taken).toBeDisabled()
    await expect(taken).toContainText('Already in this workout')
    // a suggestion swaps in like any alternative, with the planned exercise's numbers
    await tapIn(sheet, /^Dumbbell 45° Hyperextension/)
    await expect(heading(page, 'Dumbbell 45° Hyperextension')).toBeVisible()
    await expect(heading(page, 'Romanian Deadlift')).toHaveCount(0)
    await shows(page, 'Reps', '10')
    await expect.poll(() => savedSession(page)).toMatchObject({ swaps: [null, 'DUMBBELL 45° HYPEREXTENSION', null, null, null, null, null] })
  })

  test('an exercise added to the workout can be swapped too: its alternatives are the app’s', async ({ page }) => {
    const names = [...LOWER_1.map((e) => e.name), 'CABLE CURL']
    await openWorkout(page, user({ session: running({ current: 7 }, names) }))
    await expect(heading(page, 'Cable Curl')).toBeVisible()
    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    const sheet = topSheet(page)
    await expect(sheet.locator('.list-header')).toHaveText(['Planned', 'Alternatives'])
    await tapIn(sheet, /^EZ Bar Curl/)
    await expect(heading(page, 'EZ Bar Curl')).toBeVisible()
    await expect.poll(async () => (await savedSession(page))!.swaps[7]).toBe('EZ BAR CURL')
    // it's only in today's workout: there's no "every time" to ask about
    await expect(page.locator('.swap-note')).toHaveCount(0)
  })

  test('picking an alternative swaps it in; Always pins it for this workout', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    await tapIn(topSheet(page), /^Hack Squat/)

    await expect(heading(page, 'Hack Squat')).toBeVisible()
    await expect(heading(page, 'Back Squat')).toHaveCount(0)
    // same sets / reps / rest as the planned one
    await shows(page, 'Reps', '6')
    const note = page.locator('.swap-note')
    await expect(note).toContainText('Exercise swapped')
    await expect(note).toContainText('Use it every time?')
    await expect.poll(() => savedSession(page)).toMatchObject({ swaps: ['HACK SQUAT', null, null, null, null, null, null] })
    expect((await saved(page)).pins).toEqual({})

    // pinning it says so for a moment, then the note closes itself
    await note.getByRole('button', { name: 'Always' }).click()
    await expect(note).toContainText('Always used in this workout')
    await expect(note.getByRole('button', { name: 'Pinned' })).toBeVisible()
    expect((await saved(page)).pins).toEqual({ [pinFor('BACK SQUAT')]: 'HACK SQUAT' })
    await expect(note).toHaveCount(0)

    // the sheet knows it's pinned
    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    await expect(topSheet(page).getByRole('button', { name: /^Hack Squat/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(topSheet(page).getByRole('button', { name: /^Hack Squat/ })).toContainText('Doing this now · Always swapped here')
  })

  test('a swapped exercise is logged as what you did', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    await tapIn(topSheet(page), /^Smith Machine Squat/)
    await expect(heading(page, 'Smith Machine Squat')).toBeVisible()
    await nextBtn(page).click()
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
    expect((await saved(page)).history).toEqual([expect.objectContaining({ ex: 'SMITH MACHINE SQUAT', sets: 3 })])
  })

  test('tapping the planned exercise switches back to it', async ({ page }) => {
    await openWorkout(page, user({ session: running({ swaps: ['HACK SQUAT', null, null, null, null, null, null] }) }))
    await expect(heading(page, 'Hack Squat')).toBeVisible()

    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    const planned = topSheet(page).getByRole('button', { name: /^Back Squat/ })
    await expect(planned).toContainText('Tap to switch back')
    await planned.click()
    await expect(heading(page, 'Back Squat')).toBeVisible()
    await expect(heading(page, 'Hack Squat')).toHaveCount(0)
    await expect.poll(() => savedSession(page)).toMatchObject({ swaps: Array(N).fill(null) })
  })

  test('going back to the planned one while a swap is pinned offers to drop the pin', async ({ page }) => {
    const pins = { [pinFor('BACK SQUAT')]: 'HACK SQUAT' }
    await openWorkout(page, user({ pins, session: running({ swaps: ['HACK SQUAT', null, null, null, null, null, null] }) }))
    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    await tapIn(topSheet(page), /^Back Squat/)
    await expect(heading(page, 'Back Squat')).toBeVisible()

    // today only: the pin stays until you say otherwise
    const note = page.locator('.swap-note')
    await expect(note).toContainText('Use it every time?')
    // (the note sits under the exercise's cue — once Hack Squat's has faded out)
    await expect(page.locator('.cue')).toHaveCount(1)
    expect((await note.boundingBox())!.y).toBeGreaterThan((await page.locator('.cue').boundingBox())!.y)
    expect((await saved(page)).pins).toEqual(pins)
    await note.getByRole('button', { name: 'Always' }).click()
    await expect.poll(async () => (await saved(page)).pins).toEqual({})
    // nothing left to ask: it closes
    await expect(note).toHaveCount(0)
  })
})

/* ------------------------------------------------------------------ the overview drawer */

test.describe('workout overview', () => {
  test('lists the exercises with where you are; tapping one jumps to it', async ({ page }) => {
    await openWorkout(page, user({ session: running(firstDone()) }))
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()

    await page.getByRole('button', { name: 'Workout overview' }).click()
    const sheet = topSheet(page)
    await appRecedes(page)
    await expect(sheet).toContainText('Lower Body #1')
    await expect(sheet).toContainText('1 of 7 done · Week 1')
    const rows = sheet.locator('.reorder-row')
    await expect(rows).toHaveCount(N)
    // where you are: that row is tinted (no badge, so the name keeps its room), and says so to assistive tech
    const current = rows.filter({ hasText: 'Romanian Deadlift' })
    await expect(current.locator('.row-current')).toHaveClass(/\bon\b/)
    await expect(current.locator('[aria-current="step"]')).toHaveCount(1)
    // its icon is lime too, in a lime box
    const boxTint = (row: typeof current) => row.locator('.row-icon').evaluate((el) => getComputedStyle(el, '::before').opacity)
    await expect(current.locator('.row-icon')).toHaveCSS('color', 'rgb(212, 255, 58)')
    await expect.poll(() => boxTint(current)).toBe('1')
    await expect.poll(() => boxTint(rows.filter({ hasText: 'Back Squat' }))).toBe('0')
    await expect(rows.filter({ hasText: 'Back Squat' }).locator('.row-current')).not.toHaveClass(/\bon\b/)
    await expect(sheet.getByText('Current', { exact: true })).toHaveCount(0)
    await expect(sheet.getByRole('button', { name: /^Leg Extension/ })).toContainText('3 × 12 reps · 1 min rest')

    await sheet.getByRole('button', { name: /^Leg Extension/ }).click()
    await noSheet(page)
    await expect(heading(page, 'Leg Extension')).toBeVisible()
    await expect.poll(async () => (await savedSession(page))?.current).toBe(3)
  })

  test('rows only jump while viewing, not while editing', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await page.getByRole('button', { name: 'Workout overview' }).click()
    const sheet = topSheet(page)
    await expect(sheet.getByRole('button', { name: /^Leg Extension/ })).toBeVisible()
    const current = sheet.locator('.reorder-row').filter({ hasText: 'Back Squat' })
    const tint = () => current.locator('.row-current').evaluate((el) => getComputedStyle(el).opacity)
    const boxTint = () => current.locator('.row-icon').evaluate((el) => getComputedStyle(el, '::before').opacity)
    await expect.poll(tint).toBe('1')

    // (real taps, once the sheet is still: Playwright's click scrolls into view, which can swipe a sheet away)
    await tapIn(sheet, 'Edit')
    await expect(sheet.getByRole('button', { name: /^Leg Extension/ })).toHaveCount(0)
    // editing, where you are doesn't matter: the row's tint and its icon's lime box fade away
    await expect.poll(tint).toBe('0')
    await expect.poll(boxTint).toBe('0')
    await settled(sheet)
    const row = (await sheet.getByText('Leg Extension', { exact: true }).boundingBox())!
    await page.mouse.click(row.x + row.width / 2, row.y + row.height / 2)
    await expect(sheet).toBeVisible()
    await tapIn(sheet, 'Cancel editing')
    await expect(sheet.getByRole('button', { name: /^Leg Extension/ })).toBeVisible()
    expect(await savedSession(page)).toMatchObject({ current: 0 })
    await expect.poll(tint).toBe('1')
  })
})

/* ------------------------------------------------------------------ finishing */

test.describe('a sheet sliding away', () => {
  // (with reduced motion a sheet is gone at once: there's no slide to tap during)
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  test('lets a tap through to the screen it uncovers, before it is all the way down', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await page.getByRole('button', { name: 'Swap or skip this exercise' }).click()
    await settled(topSheet(page))
    // (measured now that the screen has finished sliding in; the sheet hides it from getByRole)
    const overview = (await page.locator('[aria-label="Workout overview"]').boundingBox())!
    // where the closing sheet is when the tap lands
    const sheetTopAtTap = page.evaluate(
      () =>
        new Promise<number>((done) =>
          addEventListener('pointerdown', () => done(document.querySelector('.silk-view .silk-content')?.getBoundingClientRect().top ?? NaN), { capture: true, once: true }),
        ),
    )
    await page.keyboard.press('Escape')
    await page.mouse.click(overview.x + overview.width / 2, overview.y + overview.height / 2)
    // the sheet was still on screen…
    expect(await sheetTopAtTap).toBeLessThan(page.viewportSize()!.height)
    // …and the tap opened the overview behind it
    await expect(topSheet(page)).toContainText('Finish Workout Now')
  })
})

test.describe('back on Home after finishing', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  test('the week ring holds the old count for a beat, then fills to the new one', async ({ page }) => {
    await open(page, user({ session: running(allDoneBut(0)) }))
    await resumeCard(page).click()
    await finishBtn(page).click()
    await topSheet(page).getByRole('button', { name: 'Finish Workout' }).click()
    await expect(page.getByRole('heading', { name: 'Workout complete' })).toBeVisible()
    await page.getByRole('button', { name: 'Done', exact: true }).click()

    const ring = page.getByRole('img', { name: '1 of 4 workouts done this week' })
    // the streak card's ring: this calendar week's workouts toward the streak
    const streakRing = page.getByRole('img', { name: '1 of 4 workouts this calendar week' })
    // where a ring's fill ends, in degrees clockwise from the top: the far edge of its round end (0 while hidden)
    const fillEnd = (r: typeof ring) => () =>
      r.evaluate((el) => {
        const capRotor = el.querySelector<HTMLElement>('[data-part="cap"]')!
        if (Number(getComputedStyle(capRotor.parentElement!).opacity) === 0) return 0
        const box = el.getBoundingClientRect()
        const dot = capRotor.querySelector('circle')!.getBoundingClientRect()
        const dx = dot.left + dot.width / 2 - (box.left + box.width / 2)
        const dy = dot.top + dot.height / 2 - (box.top + box.height / 2)
        // the cap's radius: half the stroke (7 of the 64-unit viewBox); a turned dot's box is bigger than it
        const r = (box.width * 3.5) / 64
        const tip = Math.atan2(dx, -dy) + r / Math.hypot(dx, dy)
        return Math.round(((tip * 180) / Math.PI + 360) % 360)
      })
    // first the count it showed before the workout, nothing filled yet — in both rings
    await expect(ring).toHaveText('0/4')
    expect(await fillEnd(ring)()).toBe(0)
    expect(await fillEnd(streakRing)()).toBe(0)
    // then each fills a quarter of the way round (the week's first) and the count rolls on
    await expect.poll(fillEnd(ring)).toBe(90)
    await expect(ring).toHaveText('1/4')
    await expect.poll(fillEnd(streakRing)).toBe(90)
    await expect(page.getByRole('group', { name: /week streak/ })).toHaveAttribute('aria-label', '0 week streak, 3 more before Monday')
  })
})

test.describe('finishing', () => {
  test('finishing every exercise: confirm, the Finish screen (with a record), Done → ticked off on Home', async ({ page }) => {
    await openWorkout(
      page,
      user({ session: running(allDoneBut(0)), weights: { 'BACK SQUAT': 70 }, history: [lift('BACK SQUAT', Date.now() - 2 * DAY, 60)] }),
    )
    await expect(heading(page, 'Back Squat')).toBeVisible()

    // the last one: Next reads Finish, and asks once more
    await finishBtn(page).click()
    let ask = topSheet(page)
    await expect(ask).toContainText('Finish workout?')
    await expect(ask).toContainText('All 7 exercises done.')
    await ask.getByRole('button', { name: 'Not Yet' }).click()
    await noSheet(page)
    expect(await savedSession(page)).not.toBeNull()

    await finishBtn(page).click()
    ask = topSheet(page)
    await ask.getByRole('button', { name: 'Finish Workout' }).click()

    await expect(page.getByRole('heading', { name: 'Workout complete' })).toBeVisible()
    await expect(page.getByText('Lower Body #1', { exact: true })).toBeVisible()
    await expect(page.getByText('You broke a record!')).toBeVisible()
    await expect(page.getByText(/Back Squat —\s*70kg!/)).toBeVisible()

    const s = await saved(page)
    expect(s.session).toBeNull()
    expect(s.sessions).toEqual([expect.objectContaining({ program: 'upperlower', week: 1, day: 0, done: 7, skipped: 0, prs: [{ ex: 'BACK SQUAT', weight: 70, prev: 60 }] })])
    // each exercise, in order, as done
    expect(s.sessions[0].exercises).toHaveLength(7)
    expect(s.sessions[0].exercises![0]).toEqual({ ex: 'BACK SQUAT', done: true, sets: expect.any(Number) })
    expect(s.sessions[0].exercises!.every((e) => e.done)).toBe(true)
    expect(s.completed).toEqual({ upperlower: { 1: [0] } })

    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(page.getByText('1/4')).toBeVisible()
    await expect(workoutRow(page, 'In progress')).toHaveCount(0)
    // no streak yet (one workout of four this week): straight back, no splash
    await expect(page.getByRole('status', { name: /week streak/ })).toHaveCount(0)
  })

  test('a record is measured against lifts the phone no longer has too (their best, kept when they left it)', async ({ page }) => {
    await openWorkout(
      page,
      user({
        session: running(allDoneBut(0)),
        weights: { 'BACK SQUAT': 70 },
        history: [lift('BACK SQUAT', Date.now() - 2 * DAY, 60)],
        // (an 80 kg squat months ago: on the server, not on the phone)
        _sync: { protocol: 2, base: {}, cursor: 0, bests: { 'BACK SQUAT': 80 } },
      }),
    )
    await finishBtn(page).click()
    await topSheet(page).getByRole('button', { name: 'Finish Workout' }).click()
    await expect(page.getByRole('heading', { name: 'Workout complete' })).toBeVisible()
    await expect(page.getByText('You broke a record!')).toHaveCount(0)
    expect((await saved(page)).sessions).toEqual([expect.objectContaining({ prs: [] })])
  })

  test('Finish Workout Now with exercises left asks first; Finish Anyway logs what was done', async ({ page }) => {
    await openWorkout(page, user({ session: running(firstDone()) }))
    await page.getByRole('button', { name: 'Workout overview' }).click()
    await tapIn(topSheet(page), 'Finish Workout Now')

    const ask = topSheet(page)
    await expect(ask).toContainText('Are you sure?')
    await expect(ask).toContainText('You still have exercises left. They won’t count for this workout.')
    await tapIn(ask, 'Cancel')
    await noSheet(page)
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()

    await page.getByRole('button', { name: 'Workout overview' }).click()
    await tapIn(topSheet(page), 'Finish Workout Now')
    await tapIn(topSheet(page), 'Finish Anyway')
    await expect(page.getByRole('heading', { name: 'Workout complete' })).toBeVisible()
    const s = await saved(page)
    expect(s.session).toBeNull()
    expect(s.sessions).toEqual([expect.objectContaining({ day: 0, done: 1, skipped: 6 })])
    // which were done and which weren't
    expect(s.sessions[0].exercises!.map((e) => e.done)).toEqual([true, false, false, false, false, false, false])
  })

  test('through everything with one skipped: Done for today? offers to go to the skipped one', async ({ page }) => {
    await openWorkout(page, user({ session: running({ current: 6, status: ONE_SKIPPED }) }))
    await expect(heading(page, 'Crunch')).toBeVisible()
    // something is still skipped, so it's Next, not Finish
    await nextBtn(page).click()

    const sheet = topSheet(page)
    await expect(sheet).toContainText('Done for today?')
    await expect(sheet).toContainText('You’ve been through everything, but skipped 1 exercise.')
    await expect(sheet.locator('.chip-skip')).toHaveText('Back Squat')
    await sheet.getByRole('button', { name: 'Go to Skipped' }).click()
    await expect(heading(page, 'Back Squat')).toBeVisible()
    await noSheet(page)
    expect(await savedSession(page)).toMatchObject({ current: 0, status: ['skipped', 'done', 'done', 'done', 'done', 'done', 'done'] })
  })

  test('Done for today? → Finish Workout asks first (Cancel comes back to it); Finish Anyway logs it', async ({ page }) => {
    await openWorkout(page, user({ session: running({ current: 6, status: ONE_SKIPPED }) }))
    await nextBtn(page).click()
    await tapIn(topSheet(page), 'Finish Workout')
    const ask = topSheet(page)
    await expect(ask).toContainText('Are you sure?')
    await expect(ask).toContainText('You still have 1 skipped exercise. They won’t count for this workout.')
    // Cancel goes back to the "Done for today?" question
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await expect(topSheet(page)).toContainText('Done for today?')
    await tapIn(topSheet(page), 'Finish Workout')
    await tapIn(topSheet(page), 'Finish Anyway')

    await expect(page.getByRole('heading', { name: 'Workout complete' })).toBeVisible()
    expect((await saved(page)).sessions).toEqual([expect.objectContaining({ done: 6, skipped: 1 })])
  })

  test('Cancel on Finish Workout Now (one skipped, the rest not started) goes back to the workout', async ({ page }) => {
    const status: Status[] = ['skipped', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending']
    await openWorkout(page, user({ session: running({ current: 1, status }) }))
    await page.getByRole('button', { name: 'Workout overview' }).click()
    await tapIn(topSheet(page), 'Finish Workout Now')
    const ask = topSheet(page)
    await expect(ask).toContainText('You still have 1 skipped exercise and 6 not started')
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByText('Done for today?')).toHaveCount(0)
    await noSheet(page)
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
  })

  test('the workout that lights a first weekly streak plays the streak splash; a tap closes it', async ({ page }) => {
    // three workouts already this calendar week (another routine, so this program week isn't completed)
    const others = [0, 1, 2].map((d) => sessionLog('fullbody', 1, d))
    await openWorkout(page, user({ sessions: others, session: running(allDoneBut(6)) }))
    await finishBtn(page).click()
    await tapIn(topSheet(page), 'Finish Workout')
    await expect(page.getByRole('heading', { name: 'Workout complete' })).toBeVisible()

    await page.getByRole('button', { name: 'Done', exact: true }).click()
    const splash = page.getByRole('status', { name: '1 week streak' })
    await expect(splash).toBeVisible()
    await splash.click()
    await expect(splash).toHaveCount(0, { timeout: 1_500 })
    await atHome(page)
    await expect(page.getByText('1/4')).toBeVisible()
  })

  test('the workout that completes the week: just Done here (no next week, no View progress), the next week is started from Home', async ({ page }) => {
    await openWorkout(page, user({ completed: { upperlower: { 1: [1, 2, 3] } }, session: running(allDoneBut(6)) }))
    await finishBtn(page).click()
    await tapIn(topSheet(page), 'Finish Workout')
    await expect(page.getByText('All 4 workouts done!')).toBeVisible()
    await expect(page.getByRole('button', { name: /Start week/i })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Not now' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'View progress' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await atHome(page)
    expect((await saved(page)).week).toBe(1)
    await expect(page.getByText('Week 1 complete')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start Week 2' })).toBeVisible()
  })
})

/* ------------------------------------------------------------------ leaving, discarding, reloading */

test.describe('keeping the screen on', () => {
  test('off (the default): a workout asks for no wake lock', async ({ page }) => {
    await stubWakeLock(page)
    await openWorkout(page, user({ session: running() }))
    await expect(heading(page, 'Back Squat')).toBeVisible()
    expect(await wake(page)).toEqual({ requests: 0, held: 0 })
  })

  test('on (Settings): the workout screen holds the screen on, and lets go when you leave it', async ({ page }) => {
    await stubWakeLock(page)
    await open(page, user({ keepAwake: true, session: running() }))
    // Home, with a workout running, doesn't hold it
    await expect(workoutRow(page, 'In progress')).toBeVisible()
    expect((await wake(page)).requests).toBe(0)

    await workoutRow(page, 'In progress').click()
    await expect(heading(page, 'Back Squat')).toBeVisible()
    await expect.poll(async () => (await wake(page)).held).toBe(1)

    await page.getByRole('button', { name: 'Close workout' }).click()
    await expect(workoutRow(page, 'In progress')).toBeVisible()
    await expect.poll(async () => (await wake(page)).held).toBe(0)
  })
})

test.describe('leaving a workout', () => {
  test('X goes back to Home with the workout still running; Discard this workout ends it', async ({ page }) => {
    await openWorkout(page, user({ session: running() }))
    await nextBtn(page).click()
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()

    await page.getByRole('button', { name: 'Close workout' }).click()
    await expect(workoutRow(page, 'In progress')).toBeVisible()
    await expect(resumeCard(page)).toHaveAccessibleName(/1\/7 done, on Romanian Deadlift/)
    await expect(resumeCard(page)).toContainText('Romanian Deadlift')
    expect(await savedSession(page)).not.toBeNull()

    await page.getByRole('button', { name: 'Discard this workout' }).click()
    const ask = topSheet(page)
    await expect(ask).toContainText('Discard this workout?')
    await ask.getByRole('button', { name: 'Discard Workout' }).click()

    await expect(workoutRow(page, 'In progress')).toHaveCount(0)
    await expect(page.getByText('0/4')).toBeVisible()
    const s = await saved(page)
    expect(s.session).toBeNull()
    expect(s.sessions).toEqual([])
    expect(s.completed).toEqual({})
    // the finished exercise stays in the progress history
    expect(s.history).toEqual([expect.objectContaining({ ex: 'BACK SQUAT' })])
  })

  test('Home’s resume card names the exercise you’re on as you’re doing it (the swap)', async ({ page }) => {
    await open(page, user({ session: running({ swaps: ['HACK SQUAT', null, null, null, null, null, null] }) }))
    await expect(resumeCard(page)).toHaveAccessibleName(/0\/7 done, on Hack Squat/)
    await expect(resumeCard(page)).toContainText(/Hack Squat · \d+ × \d+/)
    // the workout's name on top, and its clock ticking beside it
    await expect(resumeCard(page).locator('.resume-name')).toHaveText('Lower Body #1')
    const clock = resumeCard(page).locator('.resume-clock')
    const first = await clock.textContent()
    await expect(clock).not.toHaveText(first!, { timeout: 3000 })
  })

  test('Cancel on the discard question keeps the workout', async ({ page }) => {
    await open(page, user({ session: running() }))
    await page.getByRole('button', { name: 'Discard this workout' }).click()
    await tapIn(topSheet(page), 'Cancel')
    await expect(workoutRow(page, 'In progress')).toBeVisible()
    expect(await savedSession(page)).not.toBeNull()
  })

  test('a running workout survives a reload: Home offers to resume it where you were, rest included', async ({ page }) => {
    await open(page, user())
    await page.getByText('Lower Body #1', { exact: true }).first().click()
    // (once the workout has slid in: a tap aimed at a button still moving lands beside it)
    await expect(heading(page, 'Warm up')).toBeVisible()
    await screenSettled(page)
    await page.getByRole('button', { name: 'Skip the warm-up' }).click()
    await expect(heading(page, 'Back Squat')).toBeVisible()
    await edit(page)
    await step(page, 'Weight', 1)
    await done(page)
    await nextBtn(page).click()
    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
    await restBtn(page).click()
    await expect(restBtn(page)).toHaveAccessibleName(/^End rest early/)

    await page.reload()
    await expect(resumeCard(page)).toHaveAccessibleName(/1\/7 done, on Romanian Deadlift/)
    await expect(resumeCard(page)).toContainText('Romanian Deadlift')
    await workoutRow(page, 'In progress').click()

    await expect(heading(page, 'Romanian Deadlift')).toBeVisible()
    await expect(segment(page, 1, 'done')).toBeVisible()
    await expect(restBtn(page)).toHaveAccessibleName(/^End rest early, (2:00|1:\d\d) left$/)
    expect((await saved(page)).history).toEqual([expect.objectContaining({ ex: 'BACK SQUAT', weight: 2.5 })])
  })

  test('a warm-up survives a reload too, still counting down', async ({ page }) => {
    await page.clock.install()
    await open(page, user())
    await page.getByText('Lower Body #1', { exact: true }).first().click()
    await expect(heading(page, 'Warm up')).toBeVisible()
    await page.clock.fastForward(60_000)

    await page.reload()
    await workoutRow(page, 'In progress').click()
    await expect(heading(page, 'Warm up')).toBeVisible()
    await expect.poll(() => warmLeft(page)).toBeLessThanOrEqual(240)
    expect(await warmLeft(page)).toBeGreaterThan(200)
  })
})
