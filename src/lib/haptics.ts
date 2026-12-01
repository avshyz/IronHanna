import { debug } from './debug'
// Android/Chrome: Vibration API. iOS Safari (18+): toggling a hidden <input switch>
// produces a native haptic tick when triggered from a user gesture.
type Kind = 'tap' | 'select' | 'success' | 'warning' | 'heavy'

const patterns: Record<Kind, number | number[]> = {
  tap: 8,
  select: 14,
  heavy: 28,
  warning: [20, 60, 20],
  success: [12, 50, 12, 50, 40],
}

let iosLabel: HTMLLabelElement | null = null
function iosTick() {
  if (!iosLabel) {
    iosLabel = document.createElement('label')
    iosLabel.ariaHidden = 'true'
    iosLabel.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0'
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.setAttribute('switch', '')
    input.tabIndex = -1
    iosLabel.appendChild(input)
    document.body.appendChild(iosLabel)
  }
  iosLabel.click()
}

export function haptic(kind: Kind = 'tap') {
  if (debug.noHaptic) return
  try {
    // browsers reject haptics before the first real tap; skip quietly instead of logging errors
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
    if (ua && !ua.hasBeenActive) return
    if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
      navigator.vibrate(patterns[kind])
      return
    }
    iosTick()
    if (kind === 'success' || kind === 'warning') setTimeout(iosTick, 90)
  } catch {
    /* no haptics available */
  }
}
