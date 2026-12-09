import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Relative base so the build works on any GitHub Pages path (user.github.io/<repo>/)
export default defineConfig({
  base: './',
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
        // the Storybook deployed beside the app (<site>/storybook/) isn't the app: its pages go to the network
        navigateFallbackDenylist: [/\/storybook\//],
        // nothing is cached at runtime: other sites' traffic (the backend's) passes straight through
        runtimeCaching: [
          {
            // The Storybook beside the app: GitHub Pages lets browsers keep any file 10 minutes without asking, and
            // Storybook's pages, story list and manager scripts keep their names from build to build, so after a
            // deploy the old stories would stay. They're asked of the site every time (an unchanged file costs a
            // "not modified" answer); its hashed files (assets/) keep the browser's cache. With no connection, it
            // falls back to whatever the browser holds, as without the worker.
            // A RegExp, not a function: it's tested on every request the app makes and can't throw, and Workbox only
            // takes a match on another site at the URL's start, which this can't be. The app's own files and pages
            // are answered by the routes before this one.
            urlPattern: /\/storybook\/(?!assets\/)/,
            handler: ({ request }) => fetch(request, { cache: 'no-cache' }).catch(() => fetch(request)),
          },
        ],
        cleanupOutdatedCaches: true,
      },
      // not in development: the dev server (and the e2e tests on it) stay as they are
      devOptions: { enabled: false },
    }),
  ],
})
