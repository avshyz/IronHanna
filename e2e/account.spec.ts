import type { Page } from '@playwright/test'
import { expect, open, saved, screenSettled, settingsButton, settled, test, topSheet, user } from './fixtures'

/**
 * Signing in is required: it's the first screen, before onboarding, and anyone signed out (including people
 * who onboarded before accounts existed) gets it before Home. The suite runs without Clerk: a stand-in account (VITE_FAKE_AUTH, see
 * src/lib/account.ts) is signed in unless a spec writes 'out' here, and its sign-in screen has one test button.
 */
const FAKE_KEY = 'ironhanna:e2e-auth'
/** who the stand-in account is (src/lib/account.ts; 'user_test' unless a spec says otherwise) */
const FAKE_USER_KEY = 'ironhanna:e2e-user'

/** start signed out (once per test: what the app writes afterwards survives a reload) */
const signedOut = (page: Page) =>
  page.addInitScript((key) => {
    if (sessionStorage.getItem('e2e-signed-out')) return
    localStorage.setItem(key, 'out')
    sessionStorage.setItem('e2e-signed-out', '1')
  }, FAKE_KEY)

const signInHeading = (page: Page) => page.getByRole('heading', { name: 'Sign in to continue' })

test.describe('account', () => {
  test('a first run signs in first; the logo spins while it logs in, then onboarding, then Home', async ({ page }) => {
    await signedOut(page)
    await open(page, null)
    await expect(signInHeading(page)).toBeVisible()
    await page.getByRole('button', { name: 'Sign in (test)' }).click()

    // logging in: the empty tile with the short handle turning in it…
    await expect(page.locator('.logo-spin')).toHaveCount(1)
    // …which finishes its turn and becomes the logo's handle; the intro plays on into the week picker
    await expect(page.locator('.logo-spin')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Choose your path' })).toBeVisible()
    await page.mouse.click(200, 400)
    await page.getByRole('button', { name: /Upper \/ Lower/ }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Start week 1' }).click()
    await expect(page.getByText('0/4')).toBeVisible()
    expect((await saved(page)).program).toBe('upperlower')
  })

  test('someone already set up signs in, sees the logo intro, then Home, with their data kept', async ({ page }) => {
    await signedOut(page)
    await open(page, user({ week: 3 }))
    await expect(signInHeading(page)).toBeVisible()
    await page.getByRole('button', { name: 'Sign in (test)' }).click()
    await expect(page.locator('.logo-spin')).toHaveCount(1)
    await expect(page.getByText('Week 3', { exact: true })).toBeVisible({ timeout: 8_000 })
    await screenSettled(page)
    // no onboarding for them
    await expect(page.getByRole('heading', { name: 'Choose your path' })).toHaveCount(0)
    expect((await saved(page)).week).toBe(3)
  })

  test('a tap skips the welcome intro straight to Home', async ({ page }) => {
    await signedOut(page)
    await open(page, user())
    await page.getByRole('button', { name: 'Sign in (test)' }).click()
    await expect(page.locator('.logo-spin')).toHaveCount(1)
    await screenSettled(page)
    await page.mouse.click(200, 400)
    // well before the intro would have finished on its own (~3s)
    await expect(page.getByText('0/4')).toBeVisible({ timeout: 1_500 })
  })

  test('signed in already: no sign-in screen and no intro, straight to Home', async ({ page }) => {
    await open(page, user())
    await expect(page.getByText('0/4')).toBeVisible()
    await expect(signInHeading(page)).toHaveCount(0)
    await expect(page.locator('.logo-spin')).toHaveCount(0)
  })

  test.describe('back from Google or Apple', () => {
    /** the provider sends the browser back here (a fresh page load); 'fail': Clerk then needs another step */
    const backFromProvider = async (page: Page, state: Parameters<typeof open>[1], outcome: 'ok' | 'fail' = 'ok') => {
      await signedOut(page)
      if (outcome === 'fail') await page.addInitScript(() => localStorage.setItem('ironhanna:e2e-sso', 'fail'))
      await open(page, state, '/#/sso-callback')
    }

    test('a new user lands on the spinning logo, not an empty sign-in screen, then onboarding', async ({ page }) => {
      await backFromProvider(page, null)
      await expect(page.locator('.logo-spin')).toHaveCount(1)
      await expect(signInHeading(page)).toHaveCount(0)
      await expect(page.getByRole('heading', { name: 'Choose your path' })).toBeVisible()
      // the address is the app's again
      expect(new URL(page.url()).hash).toBe('')
    })

    test('someone already set up goes from the spinning logo to Home', async ({ page }) => {
      await backFromProvider(page, user({ week: 3 }))
      await expect(page.locator('.logo-spin')).toHaveCount(1)
      await expect(page.getByText('Week 3', { exact: true })).toBeVisible({ timeout: 8_000 })
      await expect(signInHeading(page)).toHaveCount(0)
    })

    test('Clerk loading the app again to finish keeps the spinner, not the sign-in screen', async ({ page }) => {
      await signedOut(page)
      // (the first load, on #/sso-callback, has marked the tab; this is the second, at '/')
      await page.addInitScript(() => sessionStorage.setItem('ironhanna:sso-return', '1'))
      await open(page, user(), '/')
      await expect(page.locator('.logo-spin')).toHaveCount(1)
      await expect(signInHeading(page)).toHaveCount(0)
      await expect(page.getByText('0/4')).toBeVisible({ timeout: 8_000 })
    })

    test('Clerk’s handshake return (its development instance) lands on the spinning logo too', async ({ page }) => {
      await signedOut(page)
      await open(page, user(), '/?__clerk_handshake=x')
      await expect(page.locator('.logo-spin')).toHaveCount(1)
      await expect(signInHeading(page)).toHaveCount(0)
      await expect(page.getByText('0/4')).toBeVisible({ timeout: 8_000 })
    })

    test('if Clerk needs another step, the sign-in screen takes over', async ({ page }) => {
      await backFromProvider(page, null, 'fail')
      await expect(signInHeading(page)).toBeVisible()
    })
  })

  test('Sign up switches the screen to creating an account, and Sign in back', async ({ page }) => {
    await signedOut(page)
    await open(page, null)
    await expect(signInHeading(page)).toBeVisible()
    await page.getByRole('button', { name: 'Sign up', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign up (test)' })).toBeVisible()
    expect(new URL(page.url()).search).toBe('?sign-up')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(signInHeading(page)).toBeVisible()
    expect(new URL(page.url()).search).toBe('')
  })

  test('the first account to sign in claims the data already on the phone (from before accounts)', async ({ page }) => {
    await signedOut(page)
    await open(page, user())
    await expect(signInHeading(page)).toBeVisible()
    await page.getByRole('button', { name: 'Sign in (test)' }).click()
    await expect(page.getByText('0/4')).toBeVisible({ timeout: 10_000 })
    const s = await saved(page)
    expect(s._owner).toBe('user_test')
    expect(s.program).toBe('upperlower')
  })

  test('another account gets its own start; the first one’s data is set aside, and comes back when they sign in again', async ({ page }) => {
    const aside = (id: string) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), `ironhanna:v1:${id}`)
    await open(page, user({ _owner: 'user_test' }))
    await expect(page.getByText('0/4')).toBeVisible()
    await settingsButton(page).click()
    await settled(topSheet(page))
    await topSheet(page).getByRole('button', { name: 'Sign Out' }).click()
    await expect(signInHeading(page)).toBeVisible()

    // someone else signs in on this phone: a fresh start, nothing of the first person's
    await page.evaluate((key) => localStorage.setItem(key, 'user_other'), FAKE_USER_KEY)
    await page.getByRole('button', { name: 'Sign in (test)' }).click()
    await expect(page.getByRole('heading', { name: 'Choose your path' })).toBeVisible({ timeout: 10_000 })
    let s = await saved(page)
    expect(s._owner).toBe('user_other')
    expect(s.program).toBeNull()
    expect((await aside('user_test')).program).toBe('upperlower')

    // the first person again: their data is back, and the other's is set aside in turn
    await page.evaluate((key) => localStorage.setItem(key, 'user_test'), FAKE_USER_KEY)
    await page.reload()
    await expect(page.getByText('0/4')).toBeVisible({ timeout: 10_000 })
    s = await saved(page)
    expect(s._owner).toBe('user_test')
    expect(s.program).toBe('upperlower')
    expect(await aside('user_test')).toBeNull()
    expect((await aside('user_other'))._owner).toBe('user_other')
  })

  test('Settings shows the account and signs out to the sign-in screen', async ({ page }) => {
    await open(page, user())
    await settingsButton(page).click()
    const sheet = topSheet(page)
    await settled(sheet)
    await expect(sheet.getByText('test@example.com')).toBeVisible()
    await sheet.getByRole('button', { name: 'Sign Out' }).click()

    await expect(signInHeading(page)).toBeVisible()
    // the workouts stay on the phone
    expect((await saved(page)).program).toBe('upperlower')
    // and a reload still asks
    await page.reload()
    await expect(signInHeading(page)).toBeVisible()
  })
})
