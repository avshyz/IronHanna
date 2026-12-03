import { expect, open, saved, sessionLog, test, user } from './fixtures'

test.describe('onboarding', () => {
  test('a first run picks a week and a path, then lands on Home', async ({ page }) => {
    await open(page, null)
    // the intro can be tapped through
    await page.mouse.click(200, 400)
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: /Upper \/ Lower/ }).click()
    await page.getByRole('button', { name: 'Start week 1' }).click()

    await expect(page.getByText('This week', { exact: false }).first()).toBeVisible()
    await expect(page.getByText('0/4')).toBeVisible()
    const s = await saved(page)
    expect(s.program).toBe('upperlower')
    expect(s.week).toBe(1)
  })

  test('the brand rises into Home’s title at the hand-off: one brand all the way, not two', async ({ page }) => {
    await open(page, null)
    await page.mouse.click(200, 400)
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: /Upper \/ Lower/ }).click()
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
  test('lists this week’s workouts with the week ring', async ({ page }) => {
    await open(page, user())
    await expect(page.getByText('Week 1', { exact: true })).toBeVisible()
    await expect(page.getByText('0/4')).toBeVisible()
    for (const w of ['Lower Body #1', 'Upper Body #1', 'Lower Body #2', 'Upper Body #2']) await expect(page.getByText(w, { exact: true }).first()).toBeVisible()
  })

  test('four workouts complete the week', async ({ page }) => {
    await open(page, user({ completed: { upperlower: { 1: [0, 1, 2] } }, sessions: [0, 1, 2, 0].map((d) => sessionLog('upperlower', 1, d)) }))
    await expect(page.getByText('4/4')).toBeVisible()
    await expect(page.getByText('Week 1 complete')).toBeVisible()
  })
})
