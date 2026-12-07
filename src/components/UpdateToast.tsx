import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { debug } from '../lib/debug'
import { haptic } from '../lib/haptics'
import { IconRefresh } from './Icons'
import { Toast } from './Toast'
import { Btn } from './UI'

/** how long the toast stays (while nothing touches it) */
const STAY = 8000

/**
 * "New version — Reload". The app's service worker (vite.config.ts) fetches a new version in the background; when
 * one is waiting, this toast offers to reload into it. Left alone it slides away after a few seconds (or swipe it
 * up), and the new version then takes over the next time the app starts. Reloading keeps everything: the data is
 * on the phone, a workout in progress included.
 *
 * A Toast from the top (see Toast). `?debug=update` shows it without a real update.
 */
export function UpdateToast() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return
      // a home-screen app is rarely reloaded: look for a new version whenever it comes back to the front, and hourly
      const check = () => {
        if (!document.hidden && navigator.onLine) registration.update().catch(() => {})
      }
      document.addEventListener('visibilitychange', check)
      setInterval(check, 60 * 60 * 1000)
    },
  })
  const [shown, setShown] = useState(debug.update)
  useEffect(() => {
    if (needRefresh) setShown(true)
  }, [needRefresh])

  const reload = () => {
    haptic('success')
    setShown(false)
    if (!needRefresh) return location.reload()
    // Tell the waiting version to take over, and reload once it has. (The plugin reloads when the new worker says
    // it's in control — an event a home-screen app on iOS doesn't always pass on — so the page waits for the
    // worker to change hands itself, and reloads regardless after a moment.)
    let done = false
    const go = () => {
      if (done) return
      done = true
      location.reload()
    }
    navigator.serviceWorker?.addEventListener('controllerchange', go, { once: true })
    setTimeout(go, 1500)
    void updateServiceWorker(true)
  }

  return (
    <Toast
      shown={shown}
      onShownChange={setShown}
      stay={STAY}
      icon={<IconRefresh size={18} />}
      title="New version"
      sub="Reload to get it — nothing is lost"
      action={
        <Btn className="btn btn-primary toast-action" hapticKind={null} onClick={reload}>
          Reload
        </Btn>
      }
    />
  )
}
