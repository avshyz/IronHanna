import { defineConfig } from 'vitest/config'

// The Convex functions' tests (convex/*.test.ts), against convex-test's in-memory backend: `npm run test:convex`.
// (The app's own tests are Playwright's: e2e/.)
export default defineConfig({
  test: {
    include: ['convex/**/*.test.ts'],
    environment: 'edge-runtime',
    server: { deps: { inline: ['convex-test'] } },
  },
})
