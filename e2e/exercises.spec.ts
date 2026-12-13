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

/**
 * Every exercise can be swapped for something: two to four alternatives each, the book's substitutes and the app's
 * own suggestions together (data/subs.ts). Each is an exercise the app knows, not the exercise itself, listed
 * once, of the same kind (a hold for a hold: a swap keeps the reps or the seconds), and for the same part of the
 * body. Only the routines' own exercises have substitutes from the book.
 */
test('every exercise has two to four alternatives to swap to: known exercises of its kind, for the same body part', async ({ page }) => {
  await open(page, user())
  const problems = await page.evaluate(async () => {
    const data = await import(/* @vite-ignore */ '/src/data/index.ts')
    const subs = await import(/* @vite-ignore */ '/src/data/subs.ts')
    const known = new Set<string>(data.ALL_EXERCISES)
    const inRoutines = new Set<string>()
    for (const p of data.PROGRAM_IDS) for (const week of data.PROGRAMS[p].weeks) for (const w of week) for (const e of w.exercises) inRoutines.add(e.name)
    const unit = (n: string) => data.prescriptionFor(n, 'custom', 1).unit
    const out: string[] = []
    for (const name of data.ALL_EXERCISES as string[]) {
      const { book, more } = subs.alternativesFor(name) as { book: { name: string }[]; more: { name: string }[] }
      const all = [...book, ...more].map((a) => a.name)
      if (all.length < 2 || all.length > 4) out.push(`${name}: ${all.length} alternatives`)
      if (new Set(all).size !== all.length) out.push(`${name}: one is listed twice`)
      if (book.length && !inRoutines.has(name)) out.push(`${name}: has the book’s substitutes, but is in no routine`)
      for (const alt of all) {
        if (alt === name) out.push(`${name}: lists itself`)
        else if (!known.has(alt)) out.push(`${name}: ${alt} isn’t an exercise`)
        else if (unit(alt) !== unit(name)) out.push(`${name} → ${alt}: one is held for time, the other counted in reps`)
        else if (data.bodyPartOf(alt) !== data.bodyPartOf(name) && !data.metaFor(name).muscles.some((m: string) => data.metaFor(alt).muscles.includes(m))) out.push(`${name} → ${alt}: another part of the body`)
      }
    }
    return out
  })
  expect(problems).toEqual([])
})
