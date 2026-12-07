import { expect, open, saved, sessionLog, test, user } from './fixtures'

test.describe('onboarding', () => {
  test('a first run picks a path, a weekly goal and a week, then lands on Home', async ({ page }) => {
    await open(page, null)
    // the intro can be tapped through
    await page.mouse.click(200, 400)
    await expect(page.getByRole('heading', { name: 'Choose your path' })).toBeVisible()
    // no week yet on the path step
    await expect(page.getByText(/Week \d of 8/i)).toHaveCount(0)
    await page.getByRole('button', { name: /Upper \/ Lower/ }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    // the goal starts at the path's days
    await expect(page.getByRole('heading', { name: 'How many workouts a week?' })).toBeVisible()
    await expect(page.getByRole('button', { name: '4 a week' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '3 a week' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('heading', { name: 'Which week are you on?' })).toBeVisible()
    await page.getByRole('button', { name: 'Start week 1' }).click()

    await expect(page.getByText('Week 1 workouts')).toBeVisible()
    await expect(page.getByText('0/4')).toBeVisible()
    const s = await saved(page)
    expect(s.program).toBe('upperlower')
    expect(s.week).toBe(1)
    expect(s.weeklyGoal).toBe(3)
    // the streak counts to your goal, the week to the path's workouts
    await expect(page.getByRole('img', { name: '0 of 3 workouts this calendar week' })).toBeVisible()
  })

  test('Back goes a step back, and the goal follows the path you pick until you set it', async ({ page }) => {
    await open(page, null)
    await page.mouse.click(200, 400)
    await page.getByRole('button', { name: /Full Body/ }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('button', { name: '3 a week' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await page.getByRole('button', { name: /Body Part/ }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('button', { name: '5 a week' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('the brand rises into Home’s title at the hand-off: one brand all the way, not two', async ({ page }) => {
    await open(page, null)
    await page.mouse.click(200, 400)
    await page.getByRole('button', { name: /Upper \/ Lower/ }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    const from = (await page.locator('.brand').boundingBox())!.y
    // every frame of the hand-off: where onboarding's brand and Home's title are
    await page.evaluate(() => {
      const frames: (number | null)[][] = []
      ;(window as unknown as { frames: unknown }).frames = frames
      const top = (sel: string) => document.querySelector(sel)?.getBoundingClientRect().top ?? null
      const tick = () => {
        frames.push([top('.brand'), top('.title-lockup')])
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await page.getByRole('button', { name: 'Start week 1' }).click()
    await expect(page.locator('.brand')).toHaveCount(0)
    const frames = await page.evaluate(() => (window as unknown as { frames: (number | null)[][] }).frames)
    const both = frames.filter(([a, b]) => a != null && b != null) as number[][]
    expect(both.length).toBeGreaterThan(3)
    // (the two logos are the same size, a pixel apart at most as their boxes round)
    for (const [brand, title] of both) expect(Math.abs(brand - title)).toBeLessThan(2.5)
    // and it did move: Home's title sits higher than onboarding's brand did
    const to = (await page.locator('.title-lockup').boundingBox())!.y
    expect(from - to).toBeGreaterThan(20)
    expect(both.at(-1)![1]).toBeCloseTo(to, 0)
  })
})

test.describe('home', () => {
  test('lists the program week’s workouts with the week ring', async ({ page }) => {
    await open(page, user())
    await expect(page.getByText('Week 1', { exact: true })).toBeVisible()
    await expect(page.getByText('0/4')).toBeVisible()
    for (const w of ['Lower Body #1', 'Upper Body #1', 'Lower Body #2', 'Upper Body #2']) await expect(page.getByText(w, { exact: true }).first()).toBeVisible()
  })

  test('a workout done twice counts once: the week needs each of its four', async ({ page }) => {
    await open(page, user({ completed: { upperlower: { 1: [0, 1, 2] } }, sessions: [0, 1, 2, 0].map((d) => sessionLog('upperlower', 1, d)) }))
    await expect(page.getByText('3/4')).toBeVisible()
    await expect(page.getByText('Week 1', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start Week 2' })).toHaveCount(0)
  })

  test('the four different workouts complete the week', async ({ page }) => {
    await open(page, user({ completed: { upperlower: { 1: [0, 1, 2, 3] } }, sessions: [0, 1, 2, 3].map((d) => sessionLog('upperlower', 1, d)) }))
    await expect(page.getByText('4/4')).toBeVisible()
    await expect(page.getByText('Week 1 complete')).toBeVisible()
  })
})
