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
 * Every exercise can be swapped for something: two to five alternatives each, the book's substitutes and the app's
 * own suggestions together (data/subs.ts). Each is an exercise the app knows, not the exercise itself, listed
 * once, of the same kind (a hold for a hold: a swap keeps the reps or the seconds), and for the same part of the
 * body. Only the routines' own exercises have substitutes from the book.
 */
test('every exercise has two to five alternatives to swap to: known exercises of its kind, for the same body part', async ({ page }) => {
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
      if (all.length < 2 || all.length > 5) out.push(`${name}: ${all.length} alternatives`)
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

/** The dumbbell seated shoulder press can also be done on a Smith machine: the app's own suggestion, after the
 *  book's three. It's an exercise of its own (addable, with a cue), and takes the dumbbell press's sets and reps. */
test('the dumbbell seated shoulder press can be swapped for the Smith machine shoulder press', async ({ page }) => {
  await open(page, user())
  const got = await page.evaluate(async () => {
    const data = await import(/* @vite-ignore */ '/src/data/index.ts')
    const subs = await import(/* @vite-ignore */ '/src/data/subs.ts')
    const { book, more } = subs.alternativesFor('DUMBBELL SEATED SHOULDER PRESS') as { book: { name: string }[]; more: { name: string }[] }
    const rx = (n: string) => { const { sets, reps, unit } = data.prescriptionFor(n, 'custom', 1); return { sets, reps, unit } }
    return {
      book: book.map((a) => a.name),
      more: more.map((a) => a.name),
      known: data.ALL_EXERCISES.includes('SMITH MACHINE SHOULDER PRESS'),
      equip: data.metaFor('SMITH MACHINE SHOULDER PRESS').equip,
      back: subs.alternativesFor('SMITH MACHINE SHOULDER PRESS').more.map((a: { name: string }) => a.name),
      others: ['MACHINE SEATED SHOULDER PRESS', 'SEATED BARBELL SHOULDER PRESS'].map((n) => { const m = subs.alternativesFor(n).more.map((a: { name: string }) => a.name); return m.includes('SMITH MACHINE SHOULDER PRESS') ? m.length : -1 }),
      same: JSON.stringify(rx('SMITH MACHINE SHOULDER PRESS')) === JSON.stringify(rx('DUMBBELL SEATED SHOULDER PRESS')),
    }
  })
  expect(got.book).toEqual(['ARNOLD PRESS', 'MACHINE SEATED SHOULDER PRESS', 'SEATED BARBELL SHOULDER PRESS'])
  expect(got.more).toEqual(['SMITH MACHINE SHOULDER PRESS'])
  expect(got.known).toBe(true)
  expect(got.equip).toBe('machine')
  expect(got.back).toContain('DUMBBELL SEATED SHOULDER PRESS')
  // the machine and seated barbell presses offer it too (five alternatives each)
  expect(got.others).toEqual([5, 5])
  expect(got.same).toBe(true)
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
