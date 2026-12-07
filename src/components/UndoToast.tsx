import { useCallback, useState } from 'react'
import { haptic } from '../lib/haptics'
import { settleUndo, undo, usePendingUndo, type Undoable } from '../lib/undo'
import { IconTrash } from './Icons'
import { Toast } from './Toast'
import { Btn } from './UI'

/** how long it offers Undo (while nothing touches it) */
const STAY = 5000

/**
 * "Lower Body #1 deleted — Undo": a snackbar from the bottom while something just done can be taken back
 * (lib/undo.ts). Left alone, or swiped away, it goes and what was done is kept.
 */
export function UndoToast() {
  const pending = usePendingUndo()
  // (while it slides away it keeps what it said)
  const [last, setLast] = useState<(Undoable & { id: number }) | null>(pending)
  if (pending && pending !== last) setLast(pending)
  const onShownChange = useCallback((shown: boolean) => {
    if (!shown) settleUndo()
  }, [])
  return (
    <Toast
      shown={pending != null}
      onShownChange={onShownChange}
      id={pending?.id}
      stay={STAY}
      placement="bottom"
      tone="danger"
      icon={<IconTrash size={18} />}
      title={last?.title}
      action={
        <Btn
          className="btn btn-primary toast-action"
          hapticKind={null}
          onClick={() => {
            haptic('success')
            undo()
          }}
        >
          Undo
        </Btn>
      }
    />
  )
}
