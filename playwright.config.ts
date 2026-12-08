import { defineConfig, devices } from '@playwright/test'
import { checkoutPort } from './dev-tools/port.mjs'

/**
 * End-to-end tests: every user flow, in WebKit on an iPhone-sized touch screen (the engine the app ships to);
 * e2e/desktop.spec.ts runs in a desktop-sized WebKit window with a mouse instead.
 * Run with `npm run test:e2e`. A Vite dev server on PORT is started for the run (or reused if one is up).
 * Reduced motion is on (it skips the app's Motion springs and the swipe hint), but sheets and screens still
 * slide — they animate transform strings, which Motion plays either way — so specs wait for what they need
 * through expect's polling. Specs about an animation opt back in with
 * `test.use({ contextOptions: { reducedMotion: 'no-preference' } })`.
 */
// this checkout's own (another worktree's server on a shared port would be reused, and its code tested)
const PORT = Number(process.env.E2E_PORT ?? checkoutPort('e2e'))

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // (Playwright has no top-level reducedMotion option: it goes through contextOptions)
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'iphone-webkit', use: devices['iPhone 14'], testIgnore: /desktop\.spec/ },
    // the desktop layout (src/lib/desktop.ts): a wide window with a mouse — only its own spec
    { name: 'desktop-webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } }, testMatch: /desktop\.spec/ },
  ],
  webServer: {
    // --bypass-lock: a dev server you already have open for this project may be running alongside
    command: `npx vite --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    // no Clerk in the suite: a stand-in account, signed in unless a spec says otherwise (src/lib/account.ts)
    // (and no Convex: a checkout's .env.local may name a dev deployment — sync runs against a fake server, when
    // a spec switches it on: src/sync/fakeServer.ts)
    env: { VITE_FAKE_AUTH: '1', VITE_CONVEX_URL: '' },
    timeout: 60_000,
  },
})
