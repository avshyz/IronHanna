import type { Page } from '@playwright/test'
import { expect, noSheet, open, saved, settingsButton, settled, tapIn, test, toAllWorkouts, topSheet, user, workoutRow } from './fixtures'

/*
 * Sync in the app, against the fake server (src/sync/fakeServer.ts: the Convex functions' rules, in the page,
 * kept in localStorage). It's on only where a spec switches it on: the rest of the suite runs without sync.
 * The engine's own rules are in sync-engine.spec.ts.
 */

const USER = 'user_test'
type Row = { value?: unknown; updatedAt: number; deleted: boolean; seq: number }

/** switch sync on for this test, with the server holding `records` (once per test: a reload keeps what's there since) */
async function withSync(page: Page, records: Record<string, Row> = {}) {
  const rows = Object.values(records)
  const db = rows.length ? { [USER]: { seq: Math.max(...rows.map((r) => r.seq)), records } } : {}
  await page.addInitScript((db) => {
    if (sessionStorage.getItem('e2e-sync-seeded')) return
    localStorage.setItem('ironhanna:e2e-sync', 'on')
    localStorage.setItem('ironhanna:e2e-server', db)
    sessionStorage.setItem('e2e-sync-seeded', '1')
  }, JSON.stringify(db))
}
/** the person's records on the server, by key */
const onServer = (page: Page): Promise<Record<string, Row>> => page.evaluate((u) => JSON.parse(localStorage.getItem('ironhanna:e2e-server') ?? '{}')[u]?.records ?? {}, USER)
/** how sync is doing (null: not running) */
const status = (page: Page): Promise<{ phase: string; waiting: number; syncedAt: number | null } | null> =>
  page.evaluate(() => (window as unknown as { __ironhanna: { sync: () => never } }).__ironhanna.sync())
/** sync has caught up: a run has finished, with nothing waiting */
const caughtUp = (page: Page) =>
  expect
    .poll(async () => {
      const s = await status(page)
      return s?.phase === 'idle' && s.waiting === 0 && s.syncedAt != null
    }, { timeout: 10_000 })
    .toBe(true)
/** the server's down (or back) */
const serverDown = (page: Page, down: boolean) => page.evaluate((down) => (down ? localStorage.setItem('ironhanna:e2e-server-down', '1') : localStorage.removeItem('ironhanna:e2e-server-down')), down)

/** switch the unit in Settings (a kept change: a setting that syncs) */
async function switchUnit(page: Page, name: 'Pounds' | 'Kilograms') {
  await settingsButton(page).click()
  await settled(topSheet(page))
  await tapIn(topSheet(page), name)
  await expect(topSheet(page).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await noSheet(page)
}

test.describe('sync', () => {
  test('what’s on the phone goes up: every record reaches the server, and where sync is is kept with the data', async ({ page }) => {
    await withSync(page)
    await open(page, user({ weights: { 'BACK SQUAT': 100 } }))
    await expect.poll(async () => (await onServer(page))['weight:BACK SQUAT']?.value).toBe(100)
    expect((await onServer(page))['profile:program']).toMatchObject({ value: 'upperlower', deleted: false })
    await caughtUp(page)
    expect((await saved(page))._sync?.cursor).toBeGreaterThan(0)
  })

  test('a change goes up a moment after it’s kept', async ({ page }) => {
    await withSync(page)
    await open(page, user())
    await caughtUp(page)
    await switchUnit(page, 'Pounds')
    await expect.poll(async () => (await onServer(page))['profile:unit']?.value).toBe('lb')
  })

  test('what another phone sent comes down, and shows', async ({ page }) => {
    await withSync(page, {
      'custom:7': { value: { title: 'Arms Day', exercises: ['EZ BAR CURL', 'DUMBBELL SKULL CRUSHER'] }, updatedAt: Date.now(), deleted: false, seq: 1 },
    })
    await open(page, user())
    await expect(workoutRow(page, 'Arms Day')).toBeVisible()
    expect((await saved(page)).custom).toMatchObject([{ id: 7, title: 'Arms Day', exercises: ['EZ BAR CURL', 'DUMBBELL SKULL CRUSHER'] }])
  })

  test('with the server unreachable, a change waits on the phone — a reload loses nothing — and goes up once it’s back', async ({ page }) => {
    await withSync(page)
    await open(page, user())
    await caughtUp(page)
    await serverDown(page, true)
    await switchUnit(page, 'Pounds')
    await expect.poll(async () => (await status(page))?.phase).toBe('error')
    expect((await onServer(page))['profile:unit']?.value).toBe('kg')

    await page.reload()
    await expect.poll(async () => (await status(page))?.waiting).toBe(1)
    await serverDown(page, false)
    await expect.poll(async () => (await onServer(page))['profile:unit']?.value, { timeout: 15_000 }).toBe('lb')
    await caughtUp(page)
  })

  test('offline, sync says so; back online, what waited goes up', async ({ page }) => {
    await withSync(page)
    await open(page, user())
    await caughtUp(page)
    await page.context().setOffline(true)
    await switchUnit(page, 'Pounds')
    await expect.poll(async () => (await status(page))?.phase).toBe('offline')
    await page.context().setOffline(false)
    await expect.poll(async () => (await onServer(page))['profile:unit']?.value).toBe('lb')
  })

  test('while a drawer holds a draft, what comes down waits — its Done would write over it — and arrives once it’s closed', async ({ page }) => {
    await withSync(page)
    await open(page, user())
    await caughtUp(page)
    // a new workout of your own: a draft from the start
    await toAllWorkouts(page)
    await page.getByRole('button', { name: 'Add your own workout' }).click()
    const drawer = page.locator('.workout-sheet')
    await expect(drawer.getByRole('button', { name: 'Cancel editing' })).toBeVisible()

    // another phone pins a swap meanwhile
    await page.evaluate((u) => {
      const db = JSON.parse(localStorage.getItem('ironhanna:e2e-server')!)
      const me = db[u]
      me.seq += 1
      me.records['pin:upperlower|0|BACK SQUAT'] = { value: 'HACK SQUAT', updatedAt: Date.now(), deleted: false, seq: me.seq }
      localStorage.setItem('ironhanna:e2e-server', JSON.stringify(db))
    }, USER)
    await page.waitForTimeout(1500)
    expect((await saved(page)).pins).toEqual({})

    await drawer.getByRole('button', { name: 'Cancel editing' }).click()
    await noSheet(page)
    await expect.poll(async () => (await saved(page)).pins).toEqual({ 'upperlower|0|BACK SQUAT': 'HACK SQUAT' })
  })
})
