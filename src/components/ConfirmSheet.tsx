import type { ReactNode } from 'react'
import { fmtDate } from '../lib/format'
import type { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'
import { actions, programWorkout, type CustomWorkout, type SessionLog } from '../store'
import { AppSheet } from './SilkSheet'
import { olderWorkoutGone } from '../sync/run'
import { Btn } from './UI'

/**
 * An iOS-style question in a sheet: a title and a line of explanation, the main button, and a second one
 * (Cancel unless you say otherwise). `small` is the quieter action-sheet header (Discard). `alt` adds a third
 * choice between the two; `cancelTone="danger"` makes the last one destructive (Discard Changes).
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
  alt,
  cancelTone = 'secondary',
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
  alt?: { label: ReactNode; onClick: () => void }
  cancelTone?: 'secondary' | 'danger'
}) {
  return (
    <AppSheet open={open} onClose={onClose}>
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
        {alt && (
          <Btn className="btn btn-secondary btn-block" onClick={alt.onClick}>
            {alt.label}
          </Btn>
        )}
        <Btn className={`btn btn-${cancelTone} btn-block`} hapticKind={cancelTone === 'danger' ? 'warning' : undefined} onClick={onCancel ?? onClose}>
          {cancelLabel}
        </Btn>
      </div>
    </AppSheet>
  )
}

/** "Delete this workout?" — the same question wherever you delete a logged workout (Home, Progress). */
export function DeleteWorkoutSheet({ log, onClose }: { log: SessionLog | null; onClose: () => void }) {
  // (while it slides away, the sheet keeps showing the text it had)
  return (
    <ConfirmSheet
      open={log != null}
      onClose={onClose}
      title={`Delete ${log ? programWorkout(log).title : ''}?`}
      message={`${log ? `${fmtDate(log.t)} · Week ${log.week}. ` : ''}Its lifts are removed from your graphs and it’s no longer marked done. This can’t be undone.`}
      confirmLabel="Delete Workout"
      onConfirm={() => {
        sfx.skip()
        if (log) {
          actions.deleteSession(log)
          olderWorkoutGone(log)
        }
        onClose()
      }}
    />
  )
}

/** "Delete Arms Day?" — the same question wherever you delete a workout you built (Home, All workouts). */
export function DeleteCustomSheet({ workout, onClose }: { workout: CustomWorkout | null; onClose: () => void }) {
  return (
    <ConfirmSheet
      open={workout != null}
      onClose={onClose}
      title={`Delete ${workout?.title ?? ''}?`}
      message="The workouts you've done with it stay in your history."
      confirmLabel="Delete Workout"
      onConfirm={() => {
        sfx.skip()
        if (workout) actions.deleteCustom(workout.id)
        onClose()
      }}
    />
  )
}
