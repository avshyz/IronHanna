import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { easeOut } from '../lib/motion'
import { haptic } from '../lib/haptics'
import { seenSynced, useSyncNotice, useSyncStatus, type Notice } from '../sync/run'
import { IconCloudAlert, IconCloudDone, IconCloudOff, IconCloudUp } from './Icons'
import { AppSheet } from './SilkSheet'
import { Btn } from './UI'

type Shown = Exclude<Notice, null>

const FACES: Record<Shown, { icon: ReactNode; label: string }> = {
  offline: { icon: <IconCloudOff size={15} />, label: 'Offline' },
  syncing: { icon: <IconCloudUp size={15} />, label: 'Syncing' },
  synced: { icon: <IconCloudDone size={15} />, label: 'Synced' },
  paused: { icon: <IconCloudAlert size={15} />, label: 'Paused' },
}
/** Syncing stays at least this long, so it's read, not a flash */
const SYNCING_MIN_MS = 600
/** Synced stays this long, then the pill goes */
const SYNCED_MS = 1200

/**
 * Sync's status, next to the logo on Home (plans/convex-sync.md, Decided 6): Offline while the server's out of
 * reach — tap it for what that means; then Syncing as it catches up, Synced, and gone. Paused when the server has
 * turned the app away (an update fixes it). Ordinary syncing, online, shows nothing (sync/run.ts `Notice`).
 *
 * One pill whose states cross-fade (rule 5): each has its own icon, word and colours, faded and scaled into the
 * next — transform and opacity only (rule 7). It's a fixed size, so a state's longer word never moves anything,
 * and it comes and goes with a scale and fade where it sits.
 */
export function SyncPill() {
  const notice = useSyncNotice()
  const [shown, setShown] = useState<Notice>(notice)
  const since = useRef(0)
  // follow the notice — except that Syncing, once up, is held long enough to be read
  useEffect(() => {
    if (notice === shown) return
    const hold = shown === 'syncing' ? Math.max(0, SYNCING_MIN_MS - (Date.now() - since.current)) : 0
    const t = setTimeout(() => {
      since.current = Date.now()
      setShown(notice)
    }, hold)
    return () => clearTimeout(t)
  }, [notice, shown])
  // Synced, a moment, then gone (and seen: it isn't shown again)
  useEffect(() => {
    if (shown !== 'synced') return
    const t = setTimeout(seenSynced, SYNCED_MS)
    return () => clearTimeout(t)
  }, [shown])
  const [explain, setExplain] = useState(false)

  return (
    <>
      <AnimatePresence initial={false}>
        {shown && (
          <motion.button
            key="sync-pill"
            className="sync-pill"
            data-state={shown}
            aria-label={`Sync: ${FACES[shown].label}`}
            initial={{ opacity: 0, transform: 'scale(0.8)' }}
            animate={{ opacity: 1, transform: 'scale(1)' }}
            exit={{ opacity: 0, transform: 'scale(0.8)' }}
            transition={{ duration: 0.24, ease: easeOut }}
            onClick={() => {
              if (shown !== 'offline' && shown !== 'paused') return
              haptic('tap')
              setExplain(true)
            }}
          >
            {(Object.keys(FACES) as Shown[]).map((face) => (
              <span key={face} className={`sync-face ${face === shown ? '' : 'out'}`} data-face={face} aria-hidden>
                <span className="sync-face-icon">{FACES[face].icon}</span>
                <span className="sync-face-text">{FACES[face].label}</span>
              </span>
            ))}
          </motion.button>
        )}
      </AnimatePresence>
      <SyncExplained open={explain} onClose={() => setExplain(false)} />
    </>
  )
}

/** what Offline (or Paused) means: the workouts are safe on the phone */
function SyncExplained({ open, onClose }: { open: boolean; onClose: () => void }) {
  const status = useSyncStatus()
  const waiting = status?.waiting ?? 0
  const changes = `${waiting} change${waiting === 1 ? '' : 's'}`
  const update = status?.refused === 'update-app'
  const paused = status?.phase === 'refused'
  return (
    <AppSheet open={open} onClose={onClose}>
      <div className="stack gap-8">
        <div className="list center" style={{ padding: 16 }}>
          <div style={{ fontSize: 17, fontWeight: 600 }}>{paused ? 'Sync is paused' : 'You’re offline'}</div>
          <div className="footnote" style={{ marginTop: 6, fontSize: 14 }}>
            {paused
              ? update
                ? 'This version of IronHanna is too old to sync. Your workouts are saved on this phone: reload to update, and they’ll sync.'
                : 'The server is being updated. Your workouts are saved on this phone, and sync once it’s done.'
              : waiting
                ? `Your workouts are saved on this phone. ${changes} will sync when you’re back online.`
                : 'Your workouts are saved on this phone, and sync when you’re back online.'}
          </div>
        </div>
        {paused && update ? (
          <Btn className="btn btn-primary btn-block" onClick={() => location.reload()}>
            Reload
          </Btn>
        ) : (
          <Btn className="btn btn-secondary btn-block" onClick={onClose}>
            OK
          </Btn>
        )}
      </div>
    </AppSheet>
  )
}
