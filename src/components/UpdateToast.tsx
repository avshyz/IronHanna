import { Sheet as Silk } from '@silk-hq/components'
import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { debug } from '../lib/debug'
import { haptic } from '../lib/haptics'
import { IconRefresh } from './Icons'
import { Btn } from './UI'

/** how long the toast stays (while nothing touches it) */
const STAY = 8000

/**
 * "New version — Reload". The app's service worker (vite.config.ts) fetches a new version in the background; when
 * one is waiting, this toast offers to reload into it. Left alone it slides away after a few seconds (or swipe it
 * up), and the new version then takes over the next time the app starts. Reloading keeps everything: the data is
 * on the phone, a workout in progress included.
 *
 * Built on Silk's sheet, as its toast example: it comes in from the top, the page behind stays usable (not inert,
 * no backdrop, a tap outside or Escape don't close it), and swiping it away dismisses it. Its timer waits while a
 * finger is on it. `?debug=update` shows it without a real update.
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

  // it goes after a while — not while it's still coming in, or a finger is on it
  const [resting, setResting] = useState(false)
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!shown || !resting || held) return
    const t = setTimeout(() => setShown(false), STAY * debug.slow)
    return () => clearTimeout(t)
  }, [shown, resting, held])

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
    <Silk.Root license="non-commercial" sheetRole="" presented={shown} onPresentedChange={setShown}>
      <Silk.Portal>
        <div className="toast-container" role="status" aria-live="polite">
          <Silk.View
            className="toast-view"
            contentPlacement="top"
            inertOutside={false}
            onPresentAutoFocus={{ focus: false }}
            onDismissAutoFocus={{ focus: false }}
            onClickOutside={{ dismiss: false, stopOverlayPropagation: false }}
            onEscapeKeyDown={{ dismiss: false, stopOverlayPropagation: false }}
            onTravelStatusChange={(s) => setResting(s === 'idleInside')}
          >
            <Silk.Content className="toast-content" asChild>
              {/* (Safari only lets a sheet with no backdrop be swiped through Silk's special wrapper) */}
              <Silk.SpecialWrapper.Root>
                <Silk.SpecialWrapper.Content className="toast-card" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
                  <span className="toast-icon" aria-hidden>
                    <IconRefresh size={18} />
                  </span>
                  <span className="toast-text">
                    <span className="toast-title">New version</span>
                    <span className="toast-sub">Reload to get it — nothing is lost</span>
                  </span>
                  <Btn className="btn btn-primary toast-action" hapticKind={null} onClick={reload}>
                    Reload
                  </Btn>
                </Silk.SpecialWrapper.Content>
              </Silk.SpecialWrapper.Root>
            </Silk.Content>
          </Silk.View>
        </div>
      </Silk.Portal>
    </Silk.Root>
  )
}
