import { expect, test, type Page } from '@playwright/test'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkoutPort } from '../dev-tools/port.mjs'

/*
 * The installable app, on the BUILT app (the dev server has no service worker): it opens with no connection, and
 * when a new version is deployed the "New version" toast offers it. Run with `npm run test:pwa`.
 * The build is served from a folder of its own, so a "new deploy" is a changed copy of it.
 */
const PORT = checkoutPort('pwa')
const ROOT = mkdtempSync(join(tmpdir(), 'ironhanna-pwa-'))
let server: ChildProcess | null = null
/** stop the server: npx's whole process group (killing npx alone can leave its http-server running) */
const stop = (p: ChildProcess | null) => {
  try {
    if (p?.pid) process.kill(-p.pid)
  } catch {
    /* already gone */
  }
}

/**
 * serve the built app — or take it down (no connection: Playwright's offline switch breaks WebKit's reload).
 * `maxAge`: how long browsers may keep a file without asking again (GitHub Pages: 600 s, on every file)
 */
async function serve(on: boolean, maxAge = -1) {
  stop(server)
  server = null
  if (!on) {
    for (let i = 0; i < 50; i++) {
      try {
        await fetch(`http://localhost:${PORT}/`)
      } catch {
        return
      }
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error('the built app is still served')
  }
  server = spawn('npx', ['--yes', 'http-server', join(ROOT, 'site'), '-p', String(PORT), `-c${maxAge}`, '-s'], { stdio: 'ignore', detached: true })
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://localhost:${PORT}/`)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error('the built app was not served')
}

test.beforeAll(async () => {
  // (no Clerk: offline it couldn't load anyway, and the stand-in account keeps the run off the network)
  execFileSync('npx', ['vite', 'build', '--outDir', join(ROOT, 'dist'), '--emptyOutDir'], { stdio: 'ignore', env: { ...process.env, VITE_FAKE_AUTH: '1' } })
})
test.beforeEach(async () => {
  rmSync(join(ROOT, 'site'), { recursive: true, force: true })
  cpSync(join(ROOT, 'dist'), join(ROOT, 'site'), { recursive: true })
  await serve(true)
})
test.afterAll(async () => {
  await serve(false)
  rmSync(ROOT, { recursive: true, force: true })
})

const url = `http://localhost:${PORT}/`
/** open the app, let its service worker install, and come back: the worker is now in charge of the page */
async function installed(page: Page) {
  await page.goto(url)
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active), { timeout: 15_000 }).toBe(true)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true)
}

test('the built app opens with no connection, once it has been opened once', async ({ page }) => {
  await installed(page)

  // the connection's gone (the site is down): the app still opens, from the phone
  await serve(false)
  await page.reload()
  await expect(page.getByText('IronHanna').first()).toBeVisible()
  // the home-screen icon is a PNG (iOS doesn't use an SVG one), and it's there offline too
  const icon = await page.evaluate(async () => {
    const href = document.querySelector('link[rel="apple-touch-icon"]')!.getAttribute('href')!
    const r = await fetch(href)
    return { href, ok: r.ok, type: r.headers.get('content-type') }
  })
  expect(icon).toMatchObject({ href: './icon-180.png', ok: true, type: expect.stringContaining('image/png') })
})

test('a new deploy shows the "New version" toast; Reload switches to it', async ({ page }) => {
  await installed(page)
  await expect(page.getByText('New version')).toHaveCount(0)

  // deploy a new version: a changed build (new files, new precache list)
  const index = join(ROOT, 'site', 'index.html')
  writeFileSync(index, readFileSync(index, 'utf8').replace('</body>', '<!-- v2 --></body>'))
  const sw = join(ROOT, 'site', 'sw.js')
  writeFileSync(sw, readFileSync(sw, 'utf8').replace(/url:"index\.html",revision:"[^"]+"/, 'url:"index.html",revision:"v2"'))

  // the app comes back to the front: it looks for a new version, and offers it
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('New version', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.documentElement.outerHTML.includes('<!-- v2 -->')), { timeout: 15_000 }).toBe(true)
  await expect(page.getByText('New version')).toHaveCount(0)
})

test("the Storybook deployed beside the app (<site>/storybook/) isn't answered with the app", async ({ page }) => {
  // (a stand-in for the Storybook the deploy puts there)
  mkdirSync(join(ROOT, 'site', 'storybook'))
  writeFileSync(join(ROOT, 'site', 'storybook', 'index.html'), '<!doctype html><title>Storybook</title><p>the stories</p>')
  await installed(page)

  // the app's worker is in charge of the site, and still Storybook's pages come from the site, not the app's copy
  await page.goto(`${url}storybook/`)
  await expect(page.getByText('the stories')).toBeVisible()
  await expect(page.getByText('IronHanna')).toHaveCount(0)
})

test("a new deploy's Storybook shows at once, though the site lets browsers keep its files 10 minutes", async ({ page }) => {
  // (a stand-in for the Storybook the deploy puts there: its pages and story list keep their names from build to build)
  const storybook = join(ROOT, 'site', 'storybook')
  const deploy = (v: string) => {
    writeFileSync(
      join(storybook, 'index.html'),
      `<!doctype html><title>Storybook</title><p id="list"></p><iframe src="iframe.html?id=a"></iframe>
       <script>fetch('./index.json').then((r) => r.json()).then((j) => (document.getElementById('list').textContent = j.list))</script>`,
    )
    writeFileSync(join(storybook, 'iframe.html'), `<!doctype html><p>story ${v}</p>`)
    writeFileSync(join(storybook, 'index.json'), JSON.stringify({ list: `list ${v}` }))
  }
  mkdirSync(storybook)
  deploy('v1')
  await serve(true, 600)
  await installed(page)

  await page.goto(`${url}storybook/`)
  await expect(page.getByText('list v1')).toBeVisible()
  await expect(page.frameLocator('iframe').getByText('story v1')).toBeVisible()

  // a new deploy, a minute later: the browser still holds the old files, and may keep them unasked
  deploy('v2')
  await page.goto(url)
  await page.goto(`${url}storybook/`)
  await expect(page.getByText('list v2')).toBeVisible()
  await expect(page.frameLocator('iframe').getByText('story v2')).toBeVisible()
})
