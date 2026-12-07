import { useSyncExternalStore } from 'react'

/**
 * Something just done that can still be taken back: the undo snackbar (components/UndoToast.tsx) offers it. Until
 * it's settled it's held as a draft (store.ts `beginDraft`): everyone sees it done, nothing keeps it yet. When the
 * snackbar goes — left alone, swiped away, another one comes, the screen changes, or the app goes to the
 * background — it's kept (`keep`); Undo takes it back instead (`undo`).
 *
 * (Settling when the screen changes also keeps the draft short: a later write to the slices it holds — a workout
 * logged, say — would otherwise land in it, and go if Undo were tapped.)
 */
export interface Undoable {
  /** what was done, e.g. "Lower Body #1 deleted" */
  title: string
  keep: () => void
  undo: () => void
}

let pending: (Undoable & { id: number }) | null = null
let n = 0
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())

/** offer to take this back (what was on offer before is kept) */
export function offerUndo(u: Undoable) {
  settleUndo()
  pending = { ...u, id: ++n }
  tell()
}

/** keep what's on offer, if anything */
export function settleUndo() {
  const p = pending
  if (!p) return
  pending = null
  p.keep()
  tell()
}

/** take back what's on offer */
export function undo() {
  const p = pending
  if (!p) return
  pending = null
  p.undo()
  tell()
}

export function usePendingUndo() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => pending,
  )
}

// the app may not come back from the background: what's done is kept
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.hidden && settleUndo())
