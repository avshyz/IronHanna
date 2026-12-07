import { useSyncExternalStore } from 'react'

/*
 * The desktop layout: a wide window with a mouse (or trackpad). Everything desktop-only hangs off this one test,
 * so a phone (or a tablet, which has no hover) is never touched by it. The CSS side is the same query, in
 * `@media (min-width: 900px) and (hover: hover) and (pointer: fine)` in src/styles.css — keep the two in step.
 *
 * On desktop: the app column is wider (DESKTOP_W), swipe actions are buttons that show on hover, and drawers are
 * modals in the middle of the window instead of sheets from the bottom.
 */
export const DESKTOP_QUERY = '(min-width: 900px) and (hover: hover) and (pointer: fine)'
/** the app column's width on desktop (on a phone: 520, see #root) */
export const DESKTOP_W = 720

const mq = typeof window === 'undefined' || !window.matchMedia ? null : window.matchMedia(DESKTOP_QUERY)

export const isDesktop = () => !!mq?.matches

const subscribe = (cb: () => void) => {
  mq?.addEventListener('change', cb)
  return () => mq?.removeEventListener('change', cb)
}

/** desktop layout, live (a window resized across the line switches) */
export function useDesktop() {
  return useSyncExternalStore(subscribe, isDesktop, () => false)
}
