// Field-debug switches for hunting jank on a real phone, e.g. ?debug=nohaptic,nosound,nomotion
// Only read from the address — never remembered — so a normal visit is always the real app.
const read = () => {
  try {
    sessionStorage.removeItem('ironhanna:debug') // clean up the old sticky version
    const q = new URLSearchParams(location.search).get('debug') ?? ''
    return q.split(',').map((s) => s.trim()).filter(Boolean)
  } catch {
    return []
  }
}
const flags = new Set(typeof window === 'undefined' ? [] : read())
export const debug = {
  noHaptic: flags.has('nohaptic'),
  noSound: flags.has('nosound'),
  noMotion: flags.has('nomotion'),
  any: flags.size > 0,
  list: [...flags],
}
