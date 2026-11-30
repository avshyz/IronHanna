export function mmss(totalSec: number) {
  const s = Math.max(0, Math.ceil(totalSec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function fmtWeight(w: number | null | undefined) {
  if (w == null) return '—'
  return Number.isInteger(w) ? String(w) : w.toFixed(1).replace(/\.0$/, '')
}

export function fmtDate(t: number) {
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function fmtDuration(sec: number) {
  const m = Math.round(sec / 60)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

/** open an external link in a new tab (Safari) / the browser (home-screen app), keeping this app where it is */
export function openExternal(e: { preventDefault: () => void }, url: string) {
  const w = window.open(url, '_blank', 'noopener,noreferrer')
  // if the browser refused the popup, let the <a target="_blank"> default handle it
  if (w !== null) e.preventDefault()
}

/** "Mon, Nov 28" */
export function fmtDay(t: number) {
  return new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}
