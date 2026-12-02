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
