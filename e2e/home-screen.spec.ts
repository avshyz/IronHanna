import type { Page } from '@playwright/test'
import { expect, open, settled, sheets, swipe, test, user, workoutRow } from './fixtures'

/*
 * The app opened from its home-screen icon (index.html marks <html class="standalone">): a strip along the page's top
 * keeps iOS from blurring the page there, everything starts below it, and the body's colour — which iOS gives the
 * status bar — follows a page sheet's travel. A browser tab has none of it.
 * (Playwright can't open a home-screen app: these check the page's side of it. What iOS does with it is checked in
 * the simulator — see plans/ios-home-screen-edges.md.)
 */
const edge = (page: Page) => page.locator('.edge-top')
/** a computed colour as "r, g, b" (WebKit reports a colour-mix as `color(srgb 0.14 0.14 0.15)`) */
const rgb = (c: string) => {
  const n = c.match(/[\d.]+/g)!.slice(0, 3).map(Number)
  return (c.startsWith('color(') ? n.map((v) => Math.round(v * 255)) : n).join(', ')
}
const colourOf = (page: Page, selector: string) => page.evaluate((sel) => getComputedStyle(document.querySelector(sel)!).backgroundColor, selector).then(rgb)
const bodyColour = (page: Page) => colourOf(page, 'body')
const edgeColour = (page: Page) => colourOf(page, '.edge-top')
/** as the home-screen app: Apple's `navigator.standalone` says so */
const fromHomeScreen = (page: Page) => page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }))
const settingsTop = async (page: Page) => (await page.getByRole('button', { name: 'Settings', exact: true }).boundingBox())!.y

test('in a browser tab there is no top strip, and nothing moves down', async ({ page }) => {
  await open(page, user())
  await expect(page.locator('html')).not.toHaveClass(/standalone/)
  await expect(edge(page)).toBeHidden()
  const inTab = await settingsTop(page)

  // the home-screen app starts 12px lower, below its strip
  await fromHomeScreen(page)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/standalone/)
  expect(await settingsTop(page)).toBeCloseTo(inTab + 12, 1)
})

test('the home-screen app has an opaque strip along the top, in the body’s colour', async ({ page }) => {
  await fromHomeScreen(page)
  await open(page, user())
  const box = (await edge(page).boundingBox())!
  expect(box).toMatchObject({ x: 0, y: 0, height: 12, width: page.viewportSize()!.width })
  await expect(edge(page)).toHaveCSS('position', 'fixed')
  await expect(edge(page)).toHaveCSS('pointer-events', 'none')
  expect(await edgeColour(page)).toBe('0, 0, 0')
  expect(await bodyColour(page)).toBe('0, 0, 0')
})

test('the body and the strip turn the grey the app recedes onto while a page sheet is up, and black again after', async ({ page }) => {
  await fromHomeScreen(page)
  await open(page, user())
  const row = workoutRow(page, 'Lower Body #1').first()
  await swipe(page, row, -130)
  await row.locator('.swipe-actions.trailing').getByRole('button', { name: 'Exercises', exact: true }).click()
  const sheet = sheets(page).last()
  await expect(sheet.getByText('Lower Body #1', { exact: true })).toBeVisible()
  await settled(sheet)
  // (--behind-app)
  await expect.poll(() => bodyColour(page)).toBe('36, 36, 38')
  expect(await edgeColour(page)).toBe('36, 36, 38')
  // the receded app's card sits below the strip
  expect((await page.locator('.app').boundingBox())!.y).toBeGreaterThanOrEqual(12)

  await page.keyboard.press('Escape')
  await expect.poll(() => bodyColour(page)).toBe('0, 0, 0')
  expect(await edgeColour(page)).toBe('0, 0, 0')
})

test('a browser tab’s body stays black with a page sheet up', async ({ page }) => {
  await open(page, user())
  const row = workoutRow(page, 'Lower Body #1').first()
  await swipe(page, row, -130)
  await row.locator('.swipe-actions.trailing').getByRole('button', { name: 'Exercises', exact: true }).click()
  await settled(sheets(page).last())
  expect(await bodyColour(page)).toBe('0, 0, 0')
})

test('the "New version" toast comes in below the strip', async ({ page }) => {
  await fromHomeScreen(page)
  await open(page, user(), '/?debug=update')
  const card = page.locator('.toast-card')
  await expect(card).toBeVisible()
  await expect.poll(async () => (await card.boundingBox())!.y).toBe(12)
})
