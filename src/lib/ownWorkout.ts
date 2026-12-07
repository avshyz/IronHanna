import { actions, beginDraft, customWorkout, getState, type DraftKey } from '../store'
import { sfx } from './sound'

/** `base`, or `base 2`, `base 3`… — the first that none of your workouts is called */
export function freeTitle(base: string) {
  const taken = new Set((getState().custom ?? []).map((c) => c.title))
  let title = base
  for (let n = 2; taken.has(title); n++) title = `${base} ${n}`
  return title
}

/** what an edit of a workout you built changes — and making one (rule 2: a draft until its drawer's Done) */
export const CUSTOM_DRAFT: readonly DraftKey[] = ['custom', 'pins', 'tweaks', 'weights']

/**
 * A new, empty workout of your own, to open in the workout drawer ready to edit (All workouts, Home). It's made in
 * a draft that the drawer carries on with: it exists only once the drawer's Done keeps it.
 */
export function newOwnWorkout() {
  sfx.select()
  const draft = beginDraft(CUSTOM_DRAFT)
  return { program: 'custom' as const, day: actions.createCustom(freeTitle('My Workout')), fresh: true, draft }
}

/** The drawer of a workout of your own has closed: one left with nothing in it isn't kept (once the drawer has
 *  gone, so it doesn't change under you). A new one goes with its draft anyway; this is for one saved empty. */
export function dropIfEmpty(was: { program: string; day: number } | null) {
  if (was?.program === 'custom' && !customWorkout(was.day)?.exercises.length) setTimeout(() => actions.deleteCustom(was.day), 450)
}
