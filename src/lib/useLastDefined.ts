import { useRef } from 'react'

/**
 * The value, or the last one that wasn't null — so something that's closing (a sheet sliding away, a screen
 * animating out) keeps showing what it showed instead of going blank for its last frames.
 */
export function useLastDefined<T>(value: T | null | undefined): T | null {
  const last = useRef<T | null>(value ?? null)
  if (value != null) last.current = value
  return value ?? last.current
}
