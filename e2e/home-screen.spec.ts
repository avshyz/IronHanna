import type { Page } from '@playwright/test'
import { expect, open, screenSettled, settingsButton, settled, sheets, swipe, test, tile, user, workoutRow } from './fixtures'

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
  const n = c
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number)
  return (c.startsWith('color(') ? n.map((v) => Math.round(v * 255)) : n).join(', ')
}
const colourOf = (page: Page, selector: string) => page.evaluate((sel) => getComputedStyle(document.querySelector(sel)!).backgroundColor, selector).then(rgb)
const bodyColour = (page: Page) => colourOf(page, 'body')
const edgeColour = (page: Page) => colourOf(page, '.edge-top')
/** as the home-screen app: Apple's `navigator.standalone` says so */
const fromHomeScreen = (page: Page) => page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }))
/** where the Settings button sits, once the page has stopped moving (its web fonts in, its layout still) */
const settingsTop = async (page: Page) => {
  await page.evaluate(() => document.fonts.ready)
  const y = async () => (await settingsButton(page).boundingBox())!.y
  let last = await y()
  await expect.poll(async () => last === (last = await y()), { intervals: [100] }).toBe(true)
  return last
}
const backTop = async (page: Page) => {
  await tile(page, 'All workouts').click()
  await screenSettled(page)
  return (await page.getByRole('button', { name: 'Home', exact: true }).boundingBox())!.y
}

test('in a browser tab there is no top strip, and nothing moves down', async ({ page }) => {
  await open(page, user())
  await expect(page.locator('html')).not.toHaveClass(/standalone/)
  await expect(edge(page)).toBeHidden()
  const home = await settingsTop(page)
  const pushed = await backTop(page)

  // the home-screen app: a nav bar sits 12px lower, below the strip; Home's title already starts below it
  await fromHomeScreen(page)
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/standalone/)
  expect(await settingsTop(page)).toBeCloseTo(home, 1)
  expect(await settingsTop(page)).toBeGreaterThanOrEqual(12)
  expect(await backTop(page)).toBeCloseTo(pushed + 12, 1)
})

test('the home-screen app has an opaque strip along the top, in the body’s colour', async ({ page }) => {
  await fromHomeScreen(page)
  await open(page, user())
  const box = (await edge(page).boundingBox())!
  expect(box).toMatchObject({
    x: 0,
    y: 0,
    height: 12,
    width: page.viewportSize()!.width,
  })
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

test('the home-screen app puts its page back when iOS has moved it (turning the phone); a tab is left alone', async ({ page }) => {
  // (iOS moves a page that can't scroll; here the document is made taller, so that it can be moved at all)
  const moved = async () => {
    await page.evaluate(() => {
      const tall = document.createElement('div')
      tall.style.height = '200vh'
      document.documentElement.append(tall)
      window.scrollTo(0, 62)
    })
    await page.waitForTimeout(200)
    return page.evaluate(() => window.scrollY)
  }
  await open(page, user())
  expect(await moved()).toBe(62)

  await fromHomeScreen(page)
  await page.goto('/')
  expect(await moved()).toBe(0)
  // and after a turn, wherever the page was left
  await page.evaluate(() => {
    window.scrollTo(0, 62)
    window.dispatchEvent(new Event('orientationchange'))
  })
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
})

test.describe('with motion on', () => {
  // (the suite runs with reduced motion, where a sheet is up at once: this one is about the way there)
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  test('in a browser tab, the strip that colours Safari’s toolbar area is there while a sheet moves, not only at rest', async ({ page }) => {
    await open(page, user())
    // every frame: is the strip in, and is the page sheet on its way?
    await page.evaluate(() => {
      const frames: boolean[][] = []
      ;(window as unknown as { frames: unknown }).frames = frames
      const tick = () => {
        const strip = document.querySelector<HTMLElement>('.silk-toolbar-tint')
        const view = document.querySelector('.silk-view.page')
        if (view) frames.push([!!strip && !strip.hidden, view.hasAttribute('data-travelling')])
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const frames = () => page.evaluate(() => (window as unknown as { frames: boolean[][] }).frames.splice(0))
    const strip = page.locator('.silk-toolbar-tint')
    const row = workoutRow(page, 'Lower Body #1').first()
    await swipe(page, row, -130)
    await row.locator('.swipe-actions.trailing').getByRole('button', { name: 'Exercises', exact: true }).click()
    await settled(sheets(page).last())
    // at rest it's there, along the bottom edge — and it was already on the way up
    await expect(strip).toBeVisible()
    expect((await strip.boundingBox())!.y + 16).toBe(page.viewportSize()!.height)
    const up = (await frames()).filter(([, travelling]) => travelling)
    expect(up.filter(([shown]) => shown).length).toBeGreaterThan(3)

    // and on the way down; gone once the sheet is
    await page.keyboard.press('Escape')
    await expect(strip).toBeHidden()
    const down = (await frames()).filter(([, travelling]) => travelling)
    expect(down.filter(([shown]) => shown).length).toBeGreaterThan(3)
  })
})
