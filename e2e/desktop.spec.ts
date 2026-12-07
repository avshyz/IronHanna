import type { Locator, Page } from '@playwright/test'
import { appRecedes, expect, firstDone, noSheet, open, running, sheets, test, topSheet, user, workoutRow } from './fixtures'

/** a modal sits in the middle of the window, with room all round (a bottom sheet would sit on the bottom edge) */
async function centred(page: Page, sheet: Locator) {
  const box = (await sheet.locator('.silk-content').boundingBox())!
  const vp = page.viewportSize()!
  expect(Math.abs(box.x + box.width / 2 - vp.width / 2)).toBeLessThan(2)
  expect(Math.abs(box.y + box.height / 2 - vp.height / 2)).toBeLessThan(2)
  expect(box.y + box.height).toBeLessThan(vp.height - 16)
  await expect(sheet.locator('.silk-grabber')).toHaveCount(0)
}

/*
 * The desktop layout (src/lib/desktop.ts): a wide window with a mouse. The column is wider, a row's swipe actions
 * are buttons that show while the mouse is over it, and drawers are modals in the middle of the window.
 * (Every other spec runs on the phone, where none of this applies.)
 */

test('the app column is wider than on a phone', async ({ page }) => {
  await open(page, user())
  await expect(workoutRow(page, 'Lower Body #1')).toBeVisible()
  expect(await page.locator('.app').evaluate((el) => el.getBoundingClientRect().width)).toBe(720)
})

test("a row's actions show on hover, and nothing swipes", async ({ page }) => {
  await open(page, user())
  const row = workoutRow(page, 'Lower Body #1').first()
  const action = row.getByRole('button', { name: 'Exercises', exact: true })
  // (one Exercises button, though the phone has it on both sides)
  await expect(action).toHaveCount(1)
  await expect(row.locator('.swipe-actions')).toHaveCount(0)
  await expect(row.locator('.hover-actions')).toHaveCSS('opacity', '0')
  await row.hover()
  await expect(row.locator('.hover-actions')).toHaveCSS('opacity', '1')
})

test('a drawer is a modal in the middle of the window: no grabber, Escape or a click beside it closes it', async ({ page }) => {
  await open(page, user())
  const row = workoutRow(page, 'Lower Body #1').first()
  await row.hover()
  await row.getByRole('button', { name: 'Exercises', exact: true }).click()
  const modal = sheets(page).filter({ has: page.getByRole('button', { name: 'Edit', exact: true }) })
  await expect(modal).toBeVisible()
  await centred(page, modal)
  // the app doesn't recede behind it, as it does behind a phone's page sheet
  await appRecedes(page, false)
  await page.keyboard.press('Escape')
  await noSheet(page)
  // and a click beside it closes it too
  await row.hover()
  await row.getByRole('button', { name: 'Exercises', exact: true }).click()
  await expect(modal).toBeVisible()
  await page.mouse.click(20, 20)
  await noSheet(page)
})

test('a short drawer is a modal too: starting another workout asks in the middle, over the workout drawer', async ({ page }) => {
  await open(page, user({ session: running(firstDone()) }))
  const row = workoutRow(page, 'Upper Body #1').first()
  await row.hover()
  await row.getByRole('button', { name: 'Exercises', exact: true }).click()
  await topSheet(page).getByRole('button', { name: 'Start Upper Body #1' }).click()
  const ask = topSheet(page)
  await expect(ask).toContainText('You have a workout in progress')
  await centred(page, ask)
  // a click outside it backs out of the question, and the drawer is still there
  await page.mouse.click(20, 20)
  await expect(page.getByRole('dialog').filter({ hasText: 'You have a workout in progress' })).toHaveCount(0)
  await expect(topSheet(page)).toContainText('Upper Body #1')
})
