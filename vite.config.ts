import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Relative base so the build works on any GitHub Pages path (user.github.io/<repo>/)
export default defineConfig({
  base: './',
  optimizeDeps: {
    // Only the app's page. dev-tools/*.html import Vite's pre-bundled files by path, which don't exist yet on a cold
    // start: scanning them fails the whole scan, Vite then finds the dependencies as pages load and reloads every
    // open page — the e2e tests' pages in the middle of a test.
    entries: ['index.html'],
  },
  server: {
    // transform the app as the server starts, not while the first pages (and e2e tests) wait for it
    warmup: { clientFiles: ['./src/main.tsx'] },
  },
  plugins: [
    react(),
    // The app opens with no connection: a service worker keeps the built app's own files (and only those) on the
    // phone. A new version is fetched in the background and waits; the "New version" toast (UpdateToast) offers to
    // reload into it, or it takes over the next time the app starts.
    VitePWA({
      registerType: 'prompt',
      // registered from UpdateToast (virtual:pwa-register/react)
      injectRegister: false,
      // the manifest is public/manifest.webmanifest, linked from index.html
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff,woff2}'],
        navigateFallback: 'index.html',
        // nothing from other sites is cached: no runtime caching (a future backend's traffic passes straight through)
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
      },
      // not in development: the dev server (and the e2e tests on it) stay as they are
      devOptions: { enabled: false },
    }),
  ],
})
