import { defineConfig, devices } from '@playwright/test'

/** The installable app's checks (e2e-pwa/): they build the app and serve it themselves. `npm run test:pwa`. */
export default defineConfig({
  testDir: 'e2e-pwa',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { contextOptions: { reducedMotion: 'reduce' } },
  projects: [{ name: 'iphone-webkit', use: devices['iPhone 14'] }],
})
