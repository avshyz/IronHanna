// A forgiving search: every word typed has to be found in the text, but a word may be the start of one ("dumb"),
// a part of one ("down" in pulldown), two written as one ("pullup" for "Pull-Up"), or a little off — a typo, a
// plural ("dumbel", "tricpe", "curls"). `fuzzyScore` says how good a match is, so the closest can come first.

/** how many letters off a typed word may be: none for a short one, one from 4 letters, two from 8 */
const slack = (length: number) => (length < 4 ? 0 : length < 8 ? 1 : 2)
/**
 * In a short word (under 6 letters) a wrong letter isn't a near miss, only a missing, an extra or a swapped one is:
 * "sqat" is squat, but with one letter replaced it would be "seat" too, and "pull" would be "pall".
 */
const replaceCost = (length: number) => (length < 6 ? 2 : 1)

/** lower case, and everything that isn't a letter or a digit is a gap between words */
const wordsOf = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

/** edit distance: letters added, dropped, replaced (at the cost `replace`), or two neighbours swapped */
function distance(a: string, b: string, replace: number): number {
  let before: number[] = []
  let last = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1]
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : replace))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1)
    }
    before = last
    last = row
  }
  return last[b.length]
}

/** how well a typed word matches one of the text's: 0 its start, 1 inside it, 2 and up a near miss; null: it doesn't */
function wordScore(typed: string, word: string): number | null {
  if (word.startsWith(typed)) return 0
  if (word.includes(typed)) return 1
  const off = slack(typed.length)
  if (!off) return null
  // against the word's start, as long as what was typed give or take (a word needn't be typed to its end)
  let best = Infinity
  for (let n = Math.max(1, typed.length - off); n <= Math.min(word.length, typed.length + off); n++) best = Math.min(best, distance(typed, word.slice(0, n), replaceCost(typed.length)))
  return best <= off ? 1 + best : null
}

/** what a typed word is looked for in: the text's words, and each two neighbours as one ("pullup", "tbar") */
export function searchable(text: string): string[] {
  const words = wordsOf(text)
  return [...words, ...words.slice(1).map((w, i) => words[i] + w)]
}

/**
 * How well `query` matches a text (given as `searchable(text)`): 0 is best; null if a typed word isn't in it at all.
 * An empty query matches everything.
 */
export function fuzzyScore(query: string, targets: string[]): number | null {
  let total = 0
  for (const typed of wordsOf(query)) {
    let best: number | null = null
    for (const word of targets) {
      const s = wordScore(typed, word)
      if (s != null && (best == null || s < best)) best = s
      if (best === 0) break
    }
    if (best == null) return null
    total += best
  }
  return total
}
