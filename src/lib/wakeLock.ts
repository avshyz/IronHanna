import { useEffect } from 'react'

/** Can this browser keep the screen on? (iOS 16.4+; in the home-screen app from iOS 18.4) */
export const canWakeLock = typeof navigator !== 'undefined' && 'wakeLock' in navigator

/** Keeps the screen awake while mounted (where supported). */
export function useWakeLock(active = true) {
  useEffect(() => {
    if (!active || !canWakeLock) return
    let sentinel: WakeLockSentinel | null = null
    let cancelled = false
    const request = async () => {
      try {
        sentinel = await navigator.wakeLock.request('screen')
        if (cancelled) void sentinel.release()
      } catch {
        /* denied (e.g. low battery) */
      }
    }
    const onVis = () => {
      if (document.visibilityState === 'visible') void request()
    }
    void request()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVis)
      void sentinel?.release()
    }
  }, [active])
}
