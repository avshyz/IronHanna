/** Monday 00:00 (local) of the week containing t. */
export function weekStart(t: number) {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}

/** how many calendar weeks back the heatmap reaches, besides this one (a year, like GitHub's) */
export const YEAR_WEEKS_BACK = 52
/** the Monday the heatmap's year starts on (step by the date, so DST shifts don't matter) */
export function yearFrom(now = Date.now()) {
  const d = new Date(weekStart(now))
  d.setDate(d.getDate() - 7 * YEAR_WEEKS_BACK)
  return d.getTime()
}

/**
 * Weekly streak, from the workouts' dates (`days`: when each finished): calendar weeks in a row where you did at least `target` workouts (your weekly goal — any
 * routine, repeats included). This week joins the streak as soon as it hits the target; until then the streak is the run
 * that ended last week, so it doesn't reset on Monday morning. A frozen week doesn't break the run
 * (and doesn't add to it).
 */
export function weeklyStreak(days: number[], target: number, freezes: number[] = [], now = Date.now()) {
  const perWeek = new Map<number, number>()
  for (const t of days) perWeek.set(weekStart(t), (perWeek.get(weekStart(t)) ?? 0) + 1)
  const frozen = new Set(freezes)
  const thisWeek = weekStart(now)
  const doneThisWeek = perWeek.get(thisWeek) ?? 0
  const thisWeekHit = doneThisWeek >= target
  const thisWeekFrozen = frozen.has(thisWeek)
  let weeks = thisWeekHit ? 1 : 0
  // step back one calendar week at a time (via the date, so DST shifts don't matter)
  const d = new Date(thisWeek)
  for (;;) {
    d.setDate(d.getDate() - 7)
    const t = d.getTime()
    if ((perWeek.get(t) ?? 0) >= target) weeks++
    else if (!frozen.has(t)) break
  }
  // days left this week, today included (Mon = 7 … Sun = 1)
  const daysLeft = 7 - ((new Date(now).getDay() + 6) % 7)
  const needed = Math.max(0, target - doneThisWeek)
  /** a running streak that can't be kept by working out once a day for the rest of the week */
  const inDanger = weeks > 0 && !thisWeekHit && !thisWeekFrozen && needed > daysLeft
  return { weeks, thisWeekHit, thisWeekFrozen, inDanger, target, thisWeek, doneThisWeek, needed, daysLeft }
}
