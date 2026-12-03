import type { StorybookConfig } from '@storybook/react-vite'

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  framework: { name: '@storybook/react-vite', options: {} },
  // Storybook builds with the app's Vite config. The app's service worker isn't Storybook's: building one for it
  // fails (its own files are over the precache limit). So that step of the PWA plugin is left out; the rest stays,
  // for the app code that imports the plugin's `virtual:pwa-register`.
  viteFinal: (config) => ({
    ...config,
    plugins: config.plugins?.flat(Infinity).filter((p) => !(p && typeof p === 'object' && 'name' in p && p.name === 'vite-plugin-pwa:build')),
  }),
}
export default config
