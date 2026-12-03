import { expect, open, test, user } from './fixtures'

/** The exercise page shows each exercise's cue (and its muscles under its name): every one the app can show
 *  — the routines', the book's substitutes, anything addable — has its own. (Read from the app's own data
 *  module, as the dev server serves it.) */
test('every exercise has a cue and muscles, and belongs to a body part', async ({ page }) => {
  await open(page, user())
  const missing = await page.evaluate(async () => {
    const data = await import(/* @vite-ignore */ '/src/data/index.ts')
    return data.ALL_EXERCISES.filter((n: string) => !data.metaFor(n).cue || !data.metaFor(n).muscles.length || data.bodyPartOf(n) === 'Other')
  })
  expect(missing).toEqual([])
})
