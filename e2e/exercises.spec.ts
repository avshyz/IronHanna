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

/** An exercise's icon is its equipment. A substitute's is guessed from its name (`guessEquip`), and some names
 *  mislead the guess: a cable crunch reads as the floor's crunch, a machine dip as the dip bars', a sliding leg
 *  curl as the leg curl machine's, and "chest-supported row" names no equipment at all. Those say what they are
 *  done with themselves (`equip` in alternatives.ts). */
test('exercises whose name misleads the equipment guess show what they are done with', async ({ page }) => {
  await open(page, user())
  const equip: Record<string, string> = await page.evaluate(async () => {
    const data = await import(/* @vite-ignore */ '/src/data/index.ts')
    return Object.fromEntries(data.ALL_EXERCISES.map((n: string) => [n, data.metaFor(n).equip]))
  })
  const expected = {
    'CABLE CRUNCH': 'cable',
    // the seated machine, not a dip station's bars
    'MACHINE DIP': 'machine',
    // the machine with a chest pad (its cue), like the chest-supported T-bar row
    'CHEST-SUPPORTED ROW': 'machine',
    // on the floor, heels on sliders: like the Swiss ball curls
    'SLIDING LEG CURL': 'bodyweight',
    'SINGLE-LEG SLIDING LEG CURL': 'bodyweight',
  }
  expect(Object.fromEntries(Object.keys(expected).map((n) => [n, equip[n]]))).toEqual(expected)
  // the floor curls go together: a sliding one shows what the Swiss ball one beside it in the swap sheet shows
  expect(equip['SLIDING LEG CURL']).toBe(equip['SWISS BALL CURL'])
  expect(equip['SINGLE-LEG SLIDING LEG CURL']).toBe(equip['SINGLE-LEG SWISS BALL CURL'])
})
