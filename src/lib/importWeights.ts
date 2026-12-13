import { ALL_EXERCISES, prettyName } from '../data'
import { fuzzyScore, searchable } from './fuzzy'
import { toKg } from './units'
import type { Unit } from '../store'

/**
 * Reading a file of working weights (Settings → Import weights).
 *
 * Only weights: one number per exercise, which is what the store keeps globally (`State.weights`, in kg), so an
 * import reaches every program and every week at once. Sets, reps and rest are NOT imported — those live per
 * workout, as `tweaks` keyed by the prescription they were changed from (see store.ts), so a number written
 * across every workout would quietly flatten the program's progression. A file may still carry a `note` per
 * exercise ("10 × 35 kg, 65 at the other gym"): the review shows it, nothing more.
 *
 * The file is written by hand or by another app, so reading it is forgiving about shape and about names: a name
 * is matched to the app's exercises exactly, then loosely (lib/fuzzy — a typo, a plural, "pullup"), and anything
 * still unmatched comes back as `none` for the review screen to ask about. Pure: no store, no storage, no React.
 */

/** one exercise in the file */
export interface WeightEntry {
  /** the exercise, as the file writes it: an app name ("LAT PULLDOWN"), a pretty one ("Lat Pulldown"), or close */
  ex: string
  /** the working weight, in the file's unit */
  weight: number
  /** anything worth seeing in the review: the reps it was hit for, another gym's number */
  note?: string
}

/** the file: `{ "unit": "kg", "exercises": [...] }` — see `parseWeights` for the shapes it also takes */
export interface WeightsFile {
  /** marks the file as this app's; not required */
  ironhanna?: 'weights'
  version?: number
  /** what the weights are in (default kg) */
  unit?: Unit
  exercises?: WeightEntry[]
  /** same thing under its store name, as an array or a name → weight map */
  weights?: WeightEntry[] | Record<string, number>
}

/** what a file's name came to: one of the app's exercises, surely or loosely, or nothing */
export type Match = { kind: 'exact' | 'close'; ex: string } | { kind: 'none' }

/** one row of the review: what the file said, and what it would set */
export interface ImportRow {
  /** the exercise name as the file writes it */
  raw: string
  /** the weight as the file writes it, in the file's unit */
  weight: number
  /** that weight in kg — what would be kept */
  kg: number
  note?: string
  match: Match
}

export type Parsed = { ok: true; unit: Unit; rows: ImportRow[] } | { ok: false; error: string }

/** upper case, and everything that isn't a letter or a digit a single gap: how two names are compared for equality */
const norm = (s: string) =>
  s
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()

/** every exercise by its normalised name, and by its normalised pretty name (they differ in punctuation only) */
const BY_NAME = new Map<string, string>()
for (const ex of ALL_EXERCISES) {
  BY_NAME.set(norm(ex), ex)
  BY_NAME.set(norm(prettyName(ex)), ex)
}

/** what a loose match searches: each exercise's words, and its neighbours written as one ("pullup", "tbar") */
const SEARCHABLE = ALL_EXERCISES.map((ex) => ({ ex, words: searchable(prettyName(ex)) }))

/**
 * How far off a loose match may be (`fuzzyScore`: 0 is every word at the start of one of the exercise's, and each
 * word inside one or a letter out adds about 1). Beyond this the guess stops being worth showing.
 */
const CLOSE_ENOUGH = 3

/** The app exercise a file's name means: itself, or the closest — `none` when nothing is near. */
export function matchExercise(raw: string): Match {
  const hit = BY_NAME.get(norm(raw))
  if (hit) return { kind: 'exact', ex: hit }
  let best: { ex: string; score: number } | null = null
  for (const { ex, words } of SEARCHABLE) {
    const score = fuzzyScore(raw, words)
    if (score == null || score > CLOSE_ENOUGH) continue
    // the closest wins; equally close, the one whose name is shortest (fewest words left unaccounted for)
    if (!best || score < best.score || (score === best.score && ex.length < best.ex.length)) best = { ex, score }
  }
  return best ? { kind: 'close', ex: best.ex } : { kind: 'none' }
}

/** a number the file may have written as a string ("77", "7.5 kg"); null when there's no number in it */
function numberOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  const m = /-?\d+(\.\d+)?/.exec(v.replace(',', '.'))
  return m ? Number(m[0]) : null
}

/** the entries out of whichever shape the file is in, or a message saying what's missing */
function entriesOf(data: unknown): WeightEntry[] | string {
  if (Array.isArray(data)) return listOf(data)
  if (!data || typeof data !== 'object') return 'That isn’t a JSON object: the file should hold { "exercises": [ … ] }.'
  const o = data as WeightsFile & Record<string, unknown>
  const held = o.exercises ?? o.weights
  if (held === undefined) {
    // a bare map of names to weights: { "LAT PULLDOWN": 35 }
    const pairs = Object.entries(o).filter(([, v]) => numberOf(v) != null)
    if (pairs.length) return pairs.map(([ex, v]) => ({ ex, weight: numberOf(v)! }))
    return 'No exercises in the file: it should hold { "exercises": [ { "ex": …, "weight": … } ] }.'
  }
  if (Array.isArray(held)) return listOf(held)
  if (held && typeof held === 'object') return Object.entries(held).map(([ex, v]) => ({ ex, weight: numberOf(v) ?? 0 }))
  return '“exercises” should be a list, or a map of exercise names to weights.'
}

/** a list of entries, each `{ ex, weight }` — or `["LAT PULLDOWN", 35]` pairs, or a message */
function listOf(list: unknown[]): WeightEntry[] | string {
  const out: WeightEntry[] = []
  for (const [i, item] of list.entries()) {
    if (Array.isArray(item) && typeof item[0] === 'string') {
      const w = numberOf(item[1])
      if (w == null) return `Entry ${i + 1} (${item[0]}) has no weight.`
      out.push({ ex: item[0], weight: w })
      continue
    }
    if (!item || typeof item !== 'object') return `Entry ${i + 1} isn’t an exercise: it should be { "ex": …, "weight": … }.`
    const o = item as Record<string, unknown>
    const ex = o.ex ?? o.exercise ?? o.name
    if (typeof ex !== 'string' || !ex.trim()) return `Entry ${i + 1} has no exercise name.`
    const weight = numberOf(o.weight ?? o.kg ?? o.lb ?? o.w)
    if (weight == null) return `“${ex}” has no weight. Give it one, or leave the exercise out.`
    out.push({ ex: ex.trim(), weight, note: typeof o.note === 'string' ? o.note : undefined })
  }
  return out
}

/**
 * Read a file of working weights. Takes the documented shape and the near misses another app or a person
 * writing it by hand would produce:
 *
 *   { "unit": "kg", "exercises": [{ "ex": "LAT PULLDOWN", "weight": 35, "note": "10 reps" }] }
 *   { "weights": [{ "ex": "Lat Pulldown", "kg": 35 }] }
 *   { "weights": { "LAT PULLDOWN": 35 } }
 *   [{ "ex": "LAT PULLDOWN", "weight": 35 }]
 *   { "LAT PULLDOWN": 35 }
 *
 * `unit` says what the numbers are in (kg unless it says lb); every row also comes back converted to kg, which
 * is what the store keeps. A row's weight may be 0: that's "just the bar", and it's kept as 0.
 */
export function parseWeights(text: string): Parsed {
  const trimmed = text.trim()
  if (!trimmed) return { ok: false, error: 'Nothing to read yet: choose a file, or paste the JSON.' }
  let data: unknown
  try {
    data = JSON.parse(trimmed)
  } catch {
    return { ok: false, error: 'That isn’t valid JSON. Check for a missing comma or bracket.' }
  }
  const entries = entriesOf(data)
  if (typeof entries === 'string') return { ok: false, error: entries }
  if (!entries.length) return { ok: false, error: 'The file lists no exercises.' }
  const declared = (data as WeightsFile | null)?.unit
  const unit: Unit = declared === 'lb' ? 'lb' : 'kg'
  const rows = entries.map(
    (e): ImportRow => ({
      raw: e.ex,
      weight: e.weight,
      kg: toKg(Math.max(0, e.weight), unit),
      note: e.note,
      match: matchExercise(e.ex),
    }),
  )
  return { ok: true, unit, rows }
}

/**
 * The exercise each row would set, as the review has it: the match it came with, one chosen by hand, or null —
 * skipped, or nothing matched. Parallel to the rows.
 */
export type Choices = (string | null)[]

/** what a parse starts the review with: a sure or close match, and nothing for a row that matched nothing */
export const firstChoices = (rows: ImportRow[]): Choices => rows.map((r) => (r.match.kind === 'none' ? null : r.match.ex))

/**
 * A row is superseded when a later row sets the same exercise: the file mentions it twice (two gyms, a repeat),
 * and the last word wins — so the earlier row is shown as replaced and isn't applied.
 */
export function supersededAt(choices: Choices): boolean[] {
  return choices.map((ex, i) => ex != null && choices.some((other, j) => j > i && other === ex))
}

/** what the import would keep: one weight per exercise, in kg, ready for `actions.importWeights` */
export function weightsToSet(rows: ImportRow[], choices: Choices): { ex: string; kg: number }[] {
  const dead = supersededAt(choices)
  const out: { ex: string; kg: number }[] = []
  for (const [i, ex] of choices.entries()) if (ex != null && !dead[i]) out.push({ ex, kg: rows[i].kg })
  return out
}
