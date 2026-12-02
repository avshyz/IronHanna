import { expect, open, settled, swipe, test, user, workoutRow } from './fixtures'
test.use({ contextOptions: { reducedMotion: 'no-preference' } })
test('probe: Start from the drawer', async ({ page }) => {
  await open(page, user())
  const row = workoutRow(page, 'Lower Body #1').first()
  await swipe(page, row, -130)
  await row.locator('.swipe-actions.trailing').getByRole('button', { name: 'Exercises', exact: true }).click()
  const start = page.getByRole('button', { name: 'Start Lower Body #1' })
  await expect(start).toBeVisible()
  await page.waitForTimeout(900)
  const D = '/private/tmp/claude-501/-Users-avshyz-workspace-work-ironhanna/9b919dd4-aa31-4cc1-a4a5-c5eaf347e4e6/scratchpad/start'
  await start.click()
  const t0 = Date.now()
  for (let i = 0; i < 10; i++) {
    const scale = await page.locator('.app').evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a).catch(() => -1)
    const screen = await page.locator('.screen').last().evaluate((el) => el.className).catch(() => '')
    console.log(`t=${Date.now() - t0}ms app scale=${scale.toFixed(3)} ${screen}`)
    await page.screenshot({ path: `${D}/s${i}.png` })
  }
})
