import { Sheet as Silk } from '@silk-hq/components'
import { useEffect, useState, type ReactNode } from 'react'
import { debug } from '../lib/debug'

/**
 * A toast on Silk's sheet, as in Silk's toast example: it comes in from the top (or the bottom: a snackbar), the
 * page behind stays usable (not inert, no backdrop, a tap outside or Escape don't close it), and swiping it away
 * dismisses it. Left alone it goes after `stay` ms, counted once it has come in, and not while a finger (or the
 * pointer) is on it. A new `id` while it's shown starts the count again (a new message in the same toast).
 * While it slides away it keeps what it last showed.
 */
export function Toast({
  shown,
  onShownChange,
  id,
  stay,
  placement = 'top',
  tone = 'accent',
  icon,
  title,
  sub,
  action,
}: {
  shown: boolean
  onShownChange: (shown: boolean) => void
  id?: unknown
  stay: number
  placement?: 'top' | 'bottom'
  tone?: 'accent' | 'danger'
  icon: ReactNode
  title: ReactNode
  sub?: ReactNode
  /** a button (`.toast-action`) */
  action?: ReactNode
}) {
  const [resting, setResting] = useState(false)
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!shown || !resting || held) return
    const t = setTimeout(() => onShownChange(false), stay * debug.slow)
    return () => clearTimeout(t)
  }, [shown, resting, held, stay, id, onShownChange])

  return (
    <Silk.Root license="non-commercial" sheetRole="" presented={shown} onPresentedChange={onShownChange}>
      <Silk.Portal>
        <div className={`toast-container toast-${placement}`} role="status" aria-live="polite">
          <Silk.View
            className="toast-view"
            contentPlacement={placement}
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
                  <span className={`toast-icon toast-icon-${tone}`} aria-hidden>
                    {icon}
                  </span>
                  <span className="toast-text">
                    <span className="toast-title">{title}</span>
                    {sub && <span className="toast-sub">{sub}</span>}
                  </span>
                  {action}
                </Silk.SpecialWrapper.Content>
              </Silk.SpecialWrapper.Root>
            </Silk.Content>
          </Silk.View>
        </div>
      </Silk.Portal>
    </Silk.Root>
  )
}
