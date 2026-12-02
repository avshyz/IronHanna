import { WebHaptics } from 'web-haptics'
import { debug } from './debug'

/**
 * App haptics, powered by web-haptics (https://haptics.lochie.me): Vibration API on Android, and on iOS
 * Safari a hidden native switch toggled on a timed pattern — so presets like success / warning come through
 * as distinct pulses instead of a single tick.
 */
type Kind = 'tap' | 'select' | 'success' | 'warning' | 'error' | 'heavy' | 'medium' | 'rigid' | 'soft' | 'nudge'

// our vocabulary → web-haptics presets
const PRESET: Record<Kind, string> = {
  tap: 'light',
  select: 'selection',
  success: 'success',
  warning: 'warning',
  error: 'error',
  heavy: 'heavy',
  medium: 'medium',
  rigid: 'rigid',
  soft: 'soft',
  nudge: 'nudge',
}

let engine: WebHaptics | null = null

// iOS fires the haptic from a click on a hidden native switch. A switch inserted and clicked in the same
// instant can be ignored, so create the engine (and its switch) up front and let it mount before any tap.
if (typeof window !== 'undefined' && !debug.noHaptic) {
  try {
    engine = new WebHaptics()
    // build the switch on the first touch-down, so it's already in the page when that tap's click fires
    // (ensureDOM is the library's internal, idempotent setup)
    const warm = () => {
      ;(engine as unknown as { ensureDOM?: () => void })?.ensureDOM?.()
      window.removeEventListener('pointerdown', warm, true)
    }
    window.addEventListener('pointerdown', warm, true)
  } catch {
    engine = null
  }
}

/**
 * Is this click the hidden switch's (not the user's)? Clicking its label makes WebKit click the switch itself
 * with a *trusted* click, outside whatever sheet the tap was in.
 */
export function isHapticSwitch(target: EventTarget | null) {
  const label = (engine as unknown as { hapticLabel?: HTMLElement | null } | null)?.hapticLabel
  return !!label && target instanceof Node && label.contains(target)
}

export function haptic(kind: Kind = 'tap') {
  if (debug.noHaptic) return
  try {
    // browsers reject haptics before the first real tap; skip quietly instead of logging errors
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
    if (ua && !ua.hasBeenActive) return
    engine ??= new WebHaptics()
    void engine.trigger(PRESET[kind])
  } catch {
    /* no haptics available */
  }
}

/** Stop a haptic pattern that's still playing (its later pulses). */
export function cancelHaptics() {
  try {
    engine?.cancel()
  } catch {
    /* nothing playing */
  }
}
