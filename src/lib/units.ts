import type { Unit } from '../store'

/**
 * Weights are kept in kg, always (the store, and later the server): the unit setting only changes what's shown.
 * A weight set in lb is converted to kg when it's kept, unrounded, so it comes back as the same number of pounds
 * however often the unit is switched; rounding happens only on screen.
 */

/** a pound in kg (exactly, by definition) */
export const KG_PER_LB = 0.45359237

/** a weight in `unit` → kg */
export const toKg = (w: number, unit: Unit) => (unit === 'kg' ? w : w * KG_PER_LB)
/** kg → a weight in `unit` (unrounded) */
export const fromKg = (kg: number, unit: Unit) => (unit === 'kg' ? kg : kg / KG_PER_LB)

/** what a working weight moves by on its wheel: a plate step */
export const plateStep = (unit: Unit) => (unit === 'kg' ? 2.5 : 5)

/**
 * A working weight (kg; missing or 0: none) as its wheel shows it in `unit`: exactly as set, when it was set in
 * that unit (it comes back a whole number of hundredths); one set in the other unit, at the nearest plate step —
 * what you'd load.
 */
export function shownWeight(kg: number | undefined, unit: Unit): number {
  if (!kg) return 0
  const w = fromKg(kg, unit)
  const exact = Math.round(w * 100) / 100
  if (Math.abs(exact - w) < 1e-6) return exact
  const step = plateStep(unit)
  return Math.round(w / step) * step
}

/** a logged weight (kg) as history shows it in `unit`: to a tenth */
export const liftWeight = (kg: number, unit: Unit) => Math.round(fromKg(kg, unit) * 10) / 10
