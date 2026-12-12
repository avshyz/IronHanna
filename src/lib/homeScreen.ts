/** The app was opened from its home-screen icon (set on <html> by the script in index.html), not in a browser tab. */
export const homeScreen = typeof document !== 'undefined' && document.documentElement.classList.contains('standalone')

/**
 * The home-screen app's page stays where it belongs. The page never scrolls (html and body are overflow: hidden),
 * but iOS moves it all the same: turn the phone and back, and the page is left one status bar too high — the nav bar
 * under the status bar, a band of the body's colour below the toolbar. (The manifest's `orientation: portrait` is
 * ignored on iOS.) So whenever the page is found moved, or the screen has turned or the app has come back, put it back.
 */
export function keepPageInPlace() {
  if (!homeScreen) return
  // (typing: iOS moves the page itself, to keep the field above the keyboard)
  const typing = () => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement
  const back = () => !typing() && window.scrollTo(0, 0)
  // a turn settles over some frames, and iOS moves the page at the end of it
  const settle = () => [0, 100, 400, 800].forEach((ms) => setTimeout(back, ms))
  window.addEventListener('scroll', () => (window.scrollX || window.scrollY) && back(), { passive: true })
  window.addEventListener('resize', settle)
  window.addEventListener('orientationchange', settle)
  window.visualViewport?.addEventListener('resize', settle)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && settle())
  document.addEventListener('focusout', settle)
}
