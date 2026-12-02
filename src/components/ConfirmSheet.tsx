import type { ReactNode } from 'react'
import { PROGRAMS } from '../data'
import { fmtDate } from '../lib/format'
import type { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'
import { useLastDefined } from '../lib/useLastDefined'
import { actions, type SessionLog } from '../store'
import { Btn, Sheet } from './UI'

/**
 * An iOS-style question in a sheet: a title and a line of explanation, the main button, and a second one
 * (Cancel unless you say otherwise). `small` is the quieter action-sheet header (Discard).
 */
export function ConfirmSheet({
  open,
  onClose,
  title,
  message,
  confirmLabel,
  onConfirm,
  tone = 'danger',
  confirmHaptic,
  cancelLabel = 'Cancel',
  onCancel,
  small = false,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  message?: ReactNode
  confirmLabel: ReactNode
  onConfirm: () => void
  tone?: 'danger' | 'primary'
  confirmHaptic?: Parameters<typeof haptic>[0] | null
  cancelLabel?: ReactNode
  onCancel?: () => void
  small?: boolean
}) {
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="stack gap-8">
        <div className="list center" style={{ padding: small ? '14px 16px' : 16 }}>
          <div style={small ? { fontSize: 13, fontWeight: 600, color: 'var(--muted)' } : { fontSize: 17, fontWeight: 600 }}>{title}</div>
          {message && (
            <div className="footnote" style={small ? { marginTop: 4 } : { marginTop: 6, fontSize: 14 }}>
              {message}
            </div>
          )}
        </div>
        <Btn className={`btn btn-${tone} btn-block`} hapticKind={confirmHaptic !== undefined ? confirmHaptic : tone === 'danger' ? 'warning' : 'tap'} onClick={onConfirm}>
          {confirmLabel}
        </Btn>
        <Btn className="btn btn-secondary btn-block" onClick={onCancel ?? onClose}>
          {cancelLabel}
        </Btn>
      </div>
    </Sheet>
  )
}

/** "Delete this workout?" — the same question wherever you delete a logged workout (Home, Progress). */
export function DeleteWorkoutSheet({ log, onClose }: { log: SessionLog | null; onClose: () => void }) {
  // keep the text while the sheet slides away
  const shown = useLastDefined(log)
  const title = shown ? PROGRAMS[shown.program].weeks[shown.week - 1][shown.day].title : ''
  return (
    <ConfirmSheet
      open={log != null}
      onClose={onClose}
      title={`Delete ${title}?`}
      message={`${shown ? `${fmtDate(shown.t)} · Week ${shown.week}. ` : ''}Its lifts are removed from your graphs and it’s no longer marked done. This can’t be undone.`}
      confirmLabel="Delete Workout"
      onConfirm={() => {
        sfx.skip()
        if (log) actions.deleteSession(log)
        onClose()
      }}
    />
  )
}
