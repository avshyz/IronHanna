import { expect, test } from '@playwright/test'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkoutPort } from '../dev-tools/port.mjs'

/*
 * The built Storybook, as the deploy serves it: beside the app, on the app's own site, so it shares the app's
 * localStorage. Its stories seed the store; they must leave someone's saved workouts alone
 * (.storybook/preview-head.html keeps Storybook's storage in memory). Run with `npm run test:pwa`.
 */
const PORT = checkoutPort('storybook')
const ROOT = mkdtempSync(join(tmpdir(), 'ironhanna-storybook-'))
const url = `http://localhost:${PORT}/`
let server: ChildProcess | null = null
/** stop the server: npx's whole process group (killing npx alone can leave its http-server running) */
const stop = (p: ChildProcess | null) => {
  try {
    if (p?.pid) process.kill(-p.pid)
  } catch {
    /* already gone */
  }
}

test.beforeAll(async () => {
  execFileSync('npx', ['storybook', 'build', '--output-dir', join(ROOT, 'storybook'), '--quiet'], {
    stdio: 'ignore',
    env: { ...process.env, STORYBOOK_DISABLE_TELEMETRY: '1' },
  })
  server = spawn('npx', ['--yes', 'http-server', ROOT, '-p', String(PORT), '-c-1', '-s'], { stdio: 'ignore', detached: true })
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${url}storybook/`)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error('Storybook was not served')
})
test.afterAll(() => {
  stop(server)
  rmSync(ROOT, { recursive: true, force: true })
})

test("a story that seeds the store leaves the app's saved data alone", async ({ page }) => {
  // someone's workouts, saved on this site by the app
  const mine = JSON.stringify({ week: 9, sessions: [] })
  await page.goto(url)
  await page.evaluate((v) => localStorage.setItem('ironhanna:v1', v), mine)

  // a screen story: it seeds the store with its sample data, and shows it
  await page.goto(`${url}storybook/iframe.html?id=screens-home-week--home-week-complete&viewMode=story`)
  await expect(page.getByText('Week 6 complete')).toBeVisible({ timeout: 15_000 })

  // back on the site: the saved data is still theirs
  await page.goto(url)
  expect(await page.evaluate(() => localStorage.getItem('ironhanna:v1'))).toBe(mine)
})
