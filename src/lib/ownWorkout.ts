import { actions, customWorkout, getState } from '../store'
import { sfx } from './sound'

/** `base`, or `base 2`, `base 3`… — the first that none of your workouts is called */
export function freeTitle(base: string) {
  const taken = new Set((getState().custom ?? []).map((c) => c.title))
  let title = base
  for (let n = 2; taken.has(title); n++) title = `${base} ${n}`
  return title
}

/** A new, empty workout of your own, to open in the workout drawer ready to edit (All workouts, Home). */
export function newOwnWorkout() {
  sfx.select()
  return { program: 'custom' as const, day: actions.createCustom(freeTitle('My Workout')), fresh: true }
}

/** The drawer of a workout of your own has closed: one left with nothing in it isn't kept (once the drawer has
 *  gone, so it doesn't change under you). */
export function dropIfEmpty(was: { program: string; day: number } | null) {
  if (was?.program === 'custom' && !customWorkout(was.day)?.exercises.length) setTimeout(() => actions.deleteCustom(was.day), 450)
}
