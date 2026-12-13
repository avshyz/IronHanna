import type { Page } from '@playwright/test'
import { historyOf, LIFTS_KEPT } from '../convex/syncProtocol'
import { atHome, expect, lift, noSheet, open, saved, screenSettled, sessionLog, settingsButton, settled, tapIn, test, tile, toAllWorkouts, topSheet, toProgress, user, workoutRow } from './fixtures'

/*
 * Sync in the app, against the fake server (src/sync/fakeServer.ts: the Convex functions' rules, in the page,
 * kept in localStorage). It's on only where a spec switches it on: the rest of the suite runs without sync.
 * The engine's own rules are in sync-engine.spec.ts.
 */

const USER = 'user_test'
type Row = { value?: unknown; updatedAt: number; deleted: boolean; seq: number }

/** the server's shape for a person: their change number, their state's entries and their history's rows */
function person(records: Record<string, Row>) {
  const state: Record<string, Row> = {}
  const history: Record<string, Row> = {}
  for (const [key, r] of Object.entries(records)) (historyOf(key) ? history : state)[key] = r
  return { seq: Math.max(0, ...Object.values(records).map((r) => r.seq)), state, history }
}
/** switch sync on for this test, with the server holding `records` (once per test: a reload keeps what's there since) */
async function withSync(page: Page, records: Record<string, Row> = {}) {
  const db = Object.keys(records).length ? { [USER]: person(records) } : {}
  await page.addInitScript((db) => {
    if (sessionStorage.getItem('e2e-sync-seeded')) return
    localStorage.setItem('ironhanna:e2e-sync', 'on')
    localStorage.setItem('ironhanna:e2e-server', db)
    sessionStorage.setItem('e2e-sync-seeded', '1')
  }, JSON.stringify(db))
}
/** the person's records on the server, by key (state and history) */
const onServer = (page: Page): Promise<Record<string, Row>> =>
  page.evaluate((u) => {
    const me = JSON.parse(localStorage.getItem('ironhanna:e2e-server') ?? '{}')[u]
    return { ...me?.state, ...me?.history }
  }, USER)
/** another phone's change, on the server */
const fromAnotherPhone = (page: Page, key: string, value: unknown) =>
  page.evaluate(
    ({ u, key, value, history }) => {
      const db = JSON.parse(localStorage.getItem('ironhanna:e2e-server') ?? '{}')
      const me = (db[u] ??= { seq: 0, state: {}, history: {} })
      me.seq += 1
      me[history ? 'history' : 'state'][key] = { value, updatedAt: Date.now(), deleted: false, seq: me.seq }
      localStorage.setItem('ironhanna:e2e-server', JSON.stringify(db))
    },
    { u: USER, key, value, history: historyOf(key) != null },
  )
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

  test('another phone gives a workout a set more while its drawer is open: how long it takes rolls to the new number, under the title and on its row', async ({ page }) => {
    await withSync(page)
    await open(page, user({ custom: [{ id: 7, title: 'Leg Day', exercises: ['BACK SQUAT', 'LEG EXTENSION'] }] }))
    await caughtUp(page)
    await toAllWorkouts(page)
    const row = workoutRow(page, 'Leg Day')
    await row.click()
    // squats (3 sets, 3–4 minutes of rest) and leg extensions (3 sets, 1–2 minutes): 16 minutes
    const line = page.locator('.workout-sheet .workout-sheet-sub')
    await expect(line).toHaveText('Your workout · 2 exercises · ~15 min')
    await expect(row).toContainText('2 exercises · ~15 min')
    // from here on: every set of numbers each of the two shows at once
    const watch = (number: typeof line) =>
      number.evaluate((el) => {
        const shown = () => [...el.children].map((c) => c.textContent ?? '')
        const seen = [shown()]
        new MutationObserver(() => seen.push(shown())).observe(el, { childList: true, subtree: true, characterData: true })
        const w = window as unknown as { seen?: string[][][] }
        ;(w.seen ??= []).push(seen)
      })
    await watch(line.getByText('15', { exact: true }).locator('..'))
    await watch(row.getByText('15', { exact: true }).locator('..'))

    // a fourth set of squats: 20 minutes
    await fromAnotherPhone(page, 'tweak:custom|7|BACK SQUAT', { sets: { plan: 3, value: 4 } })
    await expect(line).toHaveText('Your workout · 2 exercises · ~20 min')
    await expect(row).toContainText('2 exercises · ~20 min')
    // neither was swapped for the new number: the old one was still on its way out as the new one came in
    const both = await page.evaluate(() => (window as unknown as { seen: string[][][] }).seen)
    expect(both).toHaveLength(2)
    for (const seen of both) {
      expect(seen[0]).toEqual(['15'])
      expect(seen.some((numbers) => numbers.includes('15') && numbers.includes('20'))).toBe(true)
      expect(seen.at(-1)).toEqual(['20'])
    }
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
    await fromAnotherPhone(page, 'pin:upperlower|0|BACK SQUAT', 'HACK SQUAT')
    await page.waitForTimeout(1500)
    expect((await saved(page)).pins).toEqual({})

    await drawer.getByRole('button', { name: 'Cancel editing' }).click()
    await noSheet(page)
    await expect.poll(async () => (await saved(page)).pins).toEqual({ 'upperlower|0|BACK SQUAT': 'HACK SQUAT' })
  })
})

/* ---------------------------------------------------------------- a new phone (step 6) */

/** start signed out, with nothing on the phone (once per test) */
const signedOutFresh = (page: Page) =>
  page.addInitScript(() => {
    if (sessionStorage.getItem('e2e-signed-out')) return
    localStorage.setItem('ironhanna:e2e-auth', 'out')
    sessionStorage.setItem('e2e-signed-out', '1')
  })
const now = Date.now()
/** what a set-up person's data looks like on the server */
const setUp: Record<string, Row> = {
  'profile:onboarded': { value: true, updatedAt: now, deleted: false, seq: 1 },
  'profile:program': { value: 'upperlower', updatedAt: now, deleted: false, seq: 2 },
  'profile:week': { value: 1, updatedAt: now, deleted: false, seq: 3 },
  'profile:weeklyGoal': { value: 4, updatedAt: now, deleted: false, seq: 4 },
  'custom:7': { value: { title: 'Arms Day', exercises: ['EZ BAR CURL'] }, updatedAt: now, deleted: false, seq: 5 },
}

test.describe('signing in on a new phone', () => {
  test('the logo keeps turning until your data has come down — then Home, with it, not onboarding', async ({ page }) => {
    await signedOutFresh(page)
    await withSync(page, setUp)
    // a slow network: the data takes a while
    await page.addInitScript(() => localStorage.setItem('ironhanna:e2e-server-delay', '1200'))
    await open(page, null)
    await page.getByRole('button', { name: 'Sign in (test)' }).click()
    // well past the logo's one turn (900ms), it's still turning: waiting for the data, not off into onboarding
    await page.waitForTimeout(1800)
    await expect(page.locator('.logo-spin')).toHaveCount(1)
    await expect(page.getByText('0/4')).toBeVisible({ timeout: 15_000 })
    await expect(workoutRow(page, 'Arms Day')).toBeVisible()
    expect(await saved(page)).toMatchObject({ onboarded: true, program: 'upperlower', weeklyGoal: 4, _owner: USER })
  })

  test('someone new — nothing on the server: onboarding', async ({ page }) => {
    await signedOutFresh(page)
    await withSync(page)
    await open(page, null)
    await page.getByRole('button', { name: 'Sign in (test)' }).click()
    await expect(page.getByRole('heading', { name: 'Choose your path' })).toBeVisible({ timeout: 10_000 })
  })

  test('the server can’t be reached: onboarding rather than waiting', async ({ page }) => {
    await signedOutFresh(page)
    await withSync(page, setUp)
    await page.addInitScript(() => localStorage.setItem('ironhanna:e2e-server-down', '1'))
    await open(page, null)
    await page.getByRole('button', { name: 'Sign in (test)' }).click()
    await expect(page.getByRole('heading', { name: 'Choose your path' })).toBeVisible({ timeout: 10_000 })
  })
})

/* ---------------------------------------------------------------- what it says (step 7) */

/** the pill by the logo, saying `label` */
const pill = (page: Page, label: string) => page.getByRole('button', { name: `Sync: ${label}` })

test.describe('the status pill by the logo', () => {
  test('all well: no pill', async ({ page }) => {
    await withSync(page)
    await open(page, user())
    await caughtUp(page)
    await expect(page.locator('.sync-pill')).toHaveCount(0)
  })

  test('offline a moment: Offline, by the logo — tap it for what that means; back online: Synced, then gone', async ({ page }) => {
    await withSync(page)
    await open(page, user())
    await caughtUp(page)
    await page.context().setOffline(true)
    await expect(pill(page, 'Offline')).toBeVisible({ timeout: 6000 })
    // right after the title, before Settings
    const title = (await page.locator('.title-lockup').boundingBox())!
    const at = (await pill(page, 'Offline').boundingBox())!
    const gear = (await settingsButton(page).boundingBox())!
    expect(at.x).toBeGreaterThan(title.x + title.width)
    expect(at.x + at.width).toBeLessThan(gear.x)

    await pill(page, 'Offline').click()
    const sheet = topSheet(page)
    await expect(sheet.getByText('You’re offline')).toBeVisible()
    await expect(sheet.getByText('Your workouts are saved on this phone, and sync when you’re back online.')).toBeVisible()
    await tapIn(sheet, 'OK')
    await noSheet(page)

    await page.context().setOffline(false)
    await expect(pill(page, 'Synced')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.sync-pill')).toHaveCount(0, { timeout: 5000 })
  })

  test('back online while on another screen: Home shows Synced once you’re back', async ({ page }) => {
    await withSync(page)
    await open(page, user())
    await caughtUp(page)
    await page.context().setOffline(true)
    await expect(pill(page, 'Offline')).toBeVisible({ timeout: 6000 })
    await toProgress(page)
    await page.context().setOffline(false)
    await caughtUp(page)
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await atHome(page)
    await expect(pill(page, 'Synced')).toBeVisible()
    await expect(page.locator('.sync-pill')).toHaveCount(0, { timeout: 5000 })
  })
})

test.describe('turned away', () => {
  test('an app the server no longer syncs with: Paused — tap it to reload into the update', async ({ page }) => {
    await withSync(page)
    await page.addInitScript(() => localStorage.setItem('ironhanna:e2e-server-refuse', 'update-app'))
    await open(page, user())
    await expect(pill(page, 'Paused')).toBeVisible()
    await pill(page, 'Paused').click()
    await expect(topSheet(page).getByText('Sync is paused')).toBeVisible()
    await expect(topSheet(page).getByRole('button', { name: 'Reload' })).toBeVisible()
  })
})

test.describe('Settings', () => {
  const openSettings = async (page: Page) => {
    await settingsButton(page).click()
    await settled(topSheet(page))
    return topSheet(page)
  }
  const syncCell = (page: Page) => topSheet(page).locator('.cell').filter({ hasText: /^Sync/ })

  test('says when sync last caught up, or what’s waiting', async ({ page }) => {
    await withSync(page)
    await open(page, user())
    await caughtUp(page)
    await openSettings(page)
    await expect(syncCell(page)).toContainText('Synced just now')
    await page.keyboard.press('Escape')
    await noSheet(page)

    await serverDown(page, true)
    await switchUnit(page, 'Pounds')
    await expect.poll(async () => (await status(page))?.phase).toBe('error')
    await openSettings(page)
    await expect(syncCell(page)).toContainText('Offline · 1 waiting')
  })

  test('signing out with everything synced clears the phone — signing in again brings it all back', async ({ page }) => {
    await withSync(page)
    await open(page, user({ weights: { 'BACK SQUAT': 100 } }))
    await caughtUp(page)
    await (await openSettings(page)).getByRole('button', { name: 'Sign Out' }).click()
    await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('ironhanna:v1'))).toBeNull()

    await page.getByRole('button', { name: 'Sign in (test)' }).click()
    await expect(page.getByText('0/4')).toBeVisible({ timeout: 15_000 })
    expect(await saved(page)).toMatchObject({ program: 'upperlower', weights: { 'BACK SQUAT': 100 }, _owner: USER })
  })

  test('signing out with changes that haven’t gone up asks first: Stay keeps everything; Sign Out loses them', async ({ page }) => {
    await withSync(page)
    await open(page, user())
    await caughtUp(page)
    await serverDown(page, true)
    await switchUnit(page, 'Pounds')

    await (await openSettings(page)).getByRole('button', { name: 'Sign Out' }).click()
    const ask = page.locator('.sheet, [role="dialog"]').filter({ hasText: 'Sign out and lose it?' }).last()
    await expect(ask.getByText('1 change hasn’t synced yet: it’s only on this phone.')).toBeVisible({ timeout: 10_000 })
    await tapIn(ask, 'Stay Signed In')
    await expect(page.getByText('Sign out and lose it?')).toHaveCount(0)
    expect((await saved(page)).unit).toBe('lb')

    await topSheet(page).getByRole('button', { name: 'Sign Out' }).click()
    await expect(ask.getByText('Sign out and lose it?')).toBeVisible({ timeout: 10_000 })
    await tapIn(ask, 'Sign Out')
    await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('ironhanna:v1'))).toBeNull()
  })
})

/* ---------------------------------------------------------------- what the phone keeps (sync v2) */

const DAY = 86_400_000
const WEEKS = 7 * DAY
/** a record as the server keeps it */
const row = (value: unknown, seq: number): Row => ({ value, updatedAt: Date.now(), deleted: false, seq })
/** 12 Back Squat workouts, a week apart, 31 to 20 weeks ago (80 kg, then 5 kg more each time) — on the server only */
function serverSquats() {
  const ts = Array.from({ length: 12 }, (_, i) => Date.now() - (31 - i) * WEEKS)
  const records: Record<string, Row> = {}
  ts.forEach((t, i) => {
    const l = lift('BACK SQUAT', t, 80 + 5 * i)
    records[`workout:${t}`] = row(sessionLog('upperlower', 1, 0, t), 2 * i + 1)
    records[`lift:${l.t}|BACK SQUAT`] = row(l, 2 * i + 2)
  })
  return { ts, records }
}
/** yesterday: a 100 kg squat, on the phone */
function recentSquat() {
  const t = Date.now() - DAY
  return user({ sessions: [sessionLog('upperlower', 1, 0, t)], history: [lift('BACK SQUAT', t, 100)] })
}
async function toBackSquat(page: Page) {
  await toProgress(page)
  await page.getByRole('button', { name: /^Back Squat/ }).click()
  await screenSettled(page)
}
/** a heatmap day's label, as the page writes it */
const dayLabel = (page: Page, t: number, n = 1) =>
  page.evaluate(([t, n]) => `${new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${n} workout${n === 1 ? '' : 's'}`, [t, n])

test.describe('what the phone keeps', () => {
  test('once synced: each exercise’s last 10 lifts and 8 weeks of workout logs — the rest is the server’s; the heaviest kept for records, the dates for the heatmap', async ({ page }) => {
    const old = Date.now() - 20 * WEEKS
    const recent = Date.now() - DAY
    // 12 squats a week apart, the oldest two the heaviest
    const squats = Array.from({ length: LIFTS_KEPT + 2 }, (_, i) => lift('BACK SQUAT', recent - (11 - i) * WEEKS, i < 2 ? 120 - i : 100))
    await withSync(page)
    await open(page, user({ sessions: [sessionLog('upperlower', 1, 0, old), sessionLog('upperlower', 1, 0, recent)], history: squats }))
    await caughtUp(page)

    await expect.poll(async () => (await saved(page)).history.length).toBe(LIFTS_KEPT)
    const s = await saved(page)
    expect(s.history.map((h) => h.t)).toEqual(squats.slice(2).map((h) => h.t))
    expect(s._sync?.bests).toEqual({ 'BACK SQUAT': 120 })
    expect(s.sessions.map((w) => w.t)).toEqual([recent])
    expect(s._sync?.days).toContain(old)
    expect((await onServer(page))[`lift:${squats[0].t}|BACK SQUAT`]).toMatchObject({ value: { weight: 120 }, deleted: false })
    // Home counts every workout; the heatmap still lights the old one
    await expect(tile(page, 'Progress')).toContainText('2 workouts logged')
    await toProgress(page)
    await expect(page.getByRole('group', { name: 'Workout history' }).getByRole('button', { name: await dayLabel(page, old) })).toBeVisible()
  })

  test('Progress counts an exercise’s older lifts, and its page shows them, from the server; deleting one deletes it there', async ({ page }) => {
    const { records } = serverSquats()
    await withSync(page, records)
    await open(page, recentSquat())
    await caughtUp(page)
    // (its last 10: yesterday's, and the 9 newest from the server)
    await expect.poll(async () => (await saved(page)).history.length).toBe(LIFTS_KEPT)
    await toProgress(page)
    await expect(page.getByRole('button', { name: /^Back Squat/ })).toContainText('100 kg · 13 sessions · +20')
    await page.getByRole('button', { name: /^Back Squat/ }).click()
    await screenSettled(page)

    await expect(page.getByText('Best 135 kg')).toBeVisible()
    await expect(page.getByText('▲ +20 kg')).toBeVisible()
    const rows = page.locator('.swipe-row')
    await expect(rows).toHaveCount(13)
    await expect(rows.nth(11)).toContainText('85 kg')
    await expect(rows.nth(12)).toContainText('80 kg')

    // the oldest was wrong: deleted, on the server too
    await rows.nth(12).click()
    await topSheet(page).getByRole('button', { name: 'Delete Entry' }).click()
    await expect(rows).toHaveCount(12)
    await expect(page.getByText('▲ +15 kg')).toBeVisible()
    const oldest = lift('BACK SQUAT', Date.now() - 31 * WEEKS, 80)
    await expect
      .poll(async () => Object.entries(await onServer(page)).find(([k]) => k.startsWith('lift:') && Math.abs(historyOf(k)!.t - oldest.t) < 60_000)?.[1].deleted)
      .toBe(true)
  })

  test('offline, an exercise’s page says its older lifts show when you’re online — and shows them once back', async ({ page }) => {
    const { records } = serverSquats()
    await withSync(page, records)
    await open(page, recentSquat())
    await caughtUp(page)
    await page.context().setOffline(true)
    await toBackSquat(page)
    await expect(page.getByText('Older lifts show when you’re online.')).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.swipe-row')).toHaveCount(LIFTS_KEPT)

    await page.context().setOffline(false)
    await expect(page.locator('.swipe-row')).toHaveCount(13, { timeout: 10_000 })
    await expect(page.getByText(/show when you’re online/)).toHaveCount(0)
  })

  test('what was fetched stays for offline: the page shows the older lifts it last had', async ({ page }) => {
    const { records } = serverSquats()
    await withSync(page, records)
    await open(page, recentSquat())
    await caughtUp(page)
    await toBackSquat(page)
    await expect(page.locator('.swipe-row')).toHaveCount(13)

    // (the dev server can't reload offline: the server's out of reach instead)
    await serverDown(page, true)
    await page.reload()
    await atHome(page)
    await toBackSquat(page)
    await expect(page.locator('.swipe-row')).toHaveCount(13)
    await expect(page.getByText(/show when you’re online/)).toHaveCount(0)
  })

  test('the heatmap lights the year’s workouts, from the server; an older day’s come from it when tapped — and one can be deleted there', async ({ page }) => {
    const { ts, records } = serverSquats()
    await withSync(page, records)
    await open(page, recentSquat())
    await caughtUp(page)
    await expect(tile(page, 'Progress')).toContainText('13 workouts logged')
    await toProgress(page)
    const day = page.getByRole('group', { name: 'Workout history' }).getByRole('button', { name: await dayLabel(page, ts[11]) })
    await day.click()
    await expect(page.locator('.swipe-row')).toHaveCount(1)
    await expect(workoutRow(page, 'Lower Body #1')).toBeVisible()

    await page.locator('.swipe-row').click()
    await topSheet(page).getByRole('button', { name: 'Delete Workout' }).click()
    await expect(day).toHaveCount(0)
    await expect.poll(async () => (await onServer(page))[`workout:${ts[11]}`]?.deleted).toBe(true)
    // its lift went with it
    await expect.poll(async () => (await onServer(page))[`lift:${ts[11] - 600_000}|BACK SQUAT`]?.deleted).toBe(true)
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(tile(page, 'Progress')).toContainText('12 workouts logged')
  })

  test('a workout the phone holds, deleted, goes up only once Undo is no longer offered — Undo puts it back, count and all', async ({ page }) => {
    const { records } = serverSquats()
    await withSync(page, records)
    await open(page, recentSquat())
    await caughtUp(page)
    const t = (await saved(page)).sessions[0].t
    await expect.poll(async () => (await onServer(page))[`workout:${t}`]?.deleted).toBe(false)
    await expect(tile(page, 'Progress')).toContainText('13 workouts logged')
    await toProgress(page)
    const day = page.getByRole('group', { name: 'Workout history' }).getByRole('button', { name: await dayLabel(page, t) })
    const deleteIt = async () => {
      await day.click()
      await page.locator('.swipe-row').click()
      await topSheet(page).getByRole('button', { name: 'Delete Workout' }).click()
      await expect(day).toHaveCount(0)
    }

    await deleteIt()
    const undo = page.locator('.toast-card').getByRole('button', { name: 'Undo' })
    await expect(undo).toBeInViewport({ ratio: 1 })
    // (a draft: nothing goes up while Undo is offered)
    expect((await onServer(page))[`workout:${t}`]?.deleted).toBe(false)
    await undo.click()
    await expect(day).toHaveCount(1)
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(tile(page, 'Progress')).toContainText('13 workouts logged')
    expect((await onServer(page))[`workout:${t}`]?.deleted).toBe(false)

    // deleted again, and kept by leaving the screen: it goes up
    await toProgress(page)
    await deleteIt()
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(tile(page, 'Progress')).toContainText('12 workouts logged')
    await expect.poll(async () => (await onServer(page))[`workout:${t}`]?.deleted).toBe(true)
  })

  test('a new phone downloads each exercise’s last 10 lifts, the recent workouts, the year’s dates — and each exercise’s best, for records', async ({ page }) => {
    const { records } = serverSquats()
    await signedOutFresh(page)
    await withSync(page, { ...records, ...Object.fromEntries(Object.entries(setUp).map(([k, r]) => [k, { ...r, seq: r.seq + 30 }])), 'weight:BACK SQUAT': row(100, 40) })
    await open(page, null)
    await page.getByRole('button', { name: 'Sign in (test)' }).click()
    await expect(page.getByRole('group', { name: /week streak/ })).toBeVisible({ timeout: 15_000 })
    await caughtUp(page)
    await expect.poll(async () => (await saved(page))._sync).toMatchObject({ olderBests: true, bests: { 'BACK SQUAT': 135 }, total: 12 })
    const s = await saved(page)
    expect(s.history.map((h) => h.weight)).toEqual([90, 95, 100, 105, 110, 115, 120, 125, 130, 135])
    // (every workout is older than the phone keeps a log of: their dates only)
    expect(s.sessions).toEqual([])
    expect(s._sync?.days).toHaveLength(12)
    await expect(tile(page, 'Progress')).toContainText('12 workouts logged')
  })
})
