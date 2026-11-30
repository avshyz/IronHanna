import { motion, type Transition } from 'framer-motion'
import type { Equipment } from '../data'

// line-draw is on-screen movement → ease-in-out, kept short since icons appear often
const draw = (delay = 0): Transition => ({ pathLength: { duration: 0.45, ease: [0.77, 0, 0.175, 1], delay: delay * 0.6 }, opacity: { duration: 0.12, delay: delay * 0.6 } })
const P = motion.path
const R = motion.rect
const C = motion.circle
const L = motion.line
const animOn = (d = 0) => ({ initial: { pathLength: 0, opacity: 0 }, animate: { pathLength: 1, opacity: 1 }, transition: draw(d) })
const animOff = () => ({ initial: false as const })

/** Line-art equipment glyphs that draw themselves in. */
/** `draw` animates the strokes in — only use it where one icon appears at a time (the exercise header), not in lists. */
export function EquipIcon({ type, size = 96, draw: drawIn = false }: { type: Equipment; size?: number; draw?: boolean }) {
  const anim = drawIn ? animOn : animOff
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 64 64',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  switch (type) {
    case 'barbell':
      return (
        <svg {...common}>
          <L x1="4" y1="32" x2="60" y2="32" {...anim(0)} />
          <R x="11" y="18" width="6" height="28" rx="2" {...anim(0.15)} />
          <R x="18" y="23" width="4" height="18" rx="1.5" {...anim(0.25)} />
          <R x="47" y="18" width="6" height="28" rx="2" {...anim(0.15)} />
          <R x="42" y="23" width="4" height="18" rx="1.5" {...anim(0.25)} />
        </svg>
      )
    case 'dumbbell':
      return (
        <svg {...common}>
          <g transform="rotate(-30 32 32)">
            <L x1="22" y1="32" x2="42" y2="32" {...anim(0)} />
            <R x="12" y="22" width="7" height="20" rx="2.5" {...anim(0.15)} />
            <R x="19" y="25" width="3.5" height="14" rx="1.5" {...anim(0.25)} />
            <R x="45" y="22" width="7" height="20" rx="2.5" {...anim(0.15)} />
            <R x="41.5" y="25" width="3.5" height="14" rx="1.5" {...anim(0.25)} />
          </g>
        </svg>
      )
    case 'cable':
      return (
        <svg {...common}>
          <P d="M10 58 V8 H40" {...anim(0)} />
          <C cx="40" cy="14" r="5" {...anim(0.2)} />
          <P d="M45 14 V40" {...anim(0.35)} />
          <P d="M38 40 H52 L49 50 H41 Z" {...anim(0.5)} />
          <P d="M6 58 H22" {...anim(0.1)} />
        </svg>
      )
    case 'machine':
      return (
        <svg {...common}>
          <L x1="20" y1="6" x2="20" y2="58" {...anim(0)} />
          <L x1="44" y1="6" x2="44" y2="58" {...anim(0)} />
          {[26, 33, 40, 47].map((y, i) => (
            <R key={y} x="15" y={y} width="34" height="5.5" rx="1.5" {...anim(0.15 + i * 0.08)} />
          ))}
          <L x1="32" y1="6" x2="32" y2="26" {...anim(0.45)} />
          <P d="M49 42.5 H56" {...anim(0.6)} />
          <C cx="57.5" cy="42.5" r="1.5" {...anim(0.6)} />
        </svg>
      )
    case 'ezbar':
      return (
        <svg {...common}>
          <P d="M4 32 H18 L24 27 L32 37 L40 27 L46 32 H60" {...anim(0)} />
          <R x="11" y="20" width="6" height="24" rx="2" {...anim(0.15)} />
          <R x="47" y="20" width="6" height="24" rx="2" {...anim(0.15)} />
        </svg>
      )
    case 'band':
      return (
        <svg {...common}>
          <P d="M14 46 C14 20 22 12 32 12 C42 12 50 20 50 46" {...anim(0)} />
          <R x="8" y="46" width="12" height="7" rx="3" {...anim(0.2)} />
          <R x="44" y="46" width="12" height="7" rx="3" {...anim(0.2)} />
        </svg>
      )
    case 'plate':
      return (
        <svg {...common}>
          <C cx="32" cy="32" r="22" {...anim(0)} />
          <C cx="32" cy="32" r="13" {...anim(0.15)} />
          <C cx="32" cy="32" r="4" {...anim(0.3)} />
        </svg>
      )
    case 'bodyweight':
      return (
        <svg {...common}>
          <C cx="32" cy="11" r="5" {...anim(0)} />
          <P d="M32 17 V37" {...anim(0.15)} />
          <P d="M18 12 L32 22 L46 12" {...anim(0.3)} />
          <P d="M22 56 L32 37 L42 56" {...anim(0.45)} />
        </svg>
      )
  }
}

/* small UI icons */
type IP = { size?: number }
const s = (size = 22) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
})

export const IconClose = ({ size }: IP) => (
  <svg {...s(size)}><path d="M6 6l12 12M18 6L6 18" /></svg>
)
export const IconBack = ({ size }: IP) => (
  <svg {...s(size)}><path d="M15 5l-7 7 7 7" /></svg>
)
export const IconNext = ({ size }: IP) => (
  <svg {...s(size)}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
)
export const IconChevron = ({ size }: IP) => (
  <svg {...s(size)}><path d="M9 6l6 6-6 6" /></svg>
)
export const IconSkip = ({ size }: IP) => (
  <svg {...s(size)}><path d="M5 5l9 7-9 7V5zM18 5v14" /></svg>
)
export const IconSwap = ({ size }: IP) => (
  <svg {...s(size)}><path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" /></svg>
)
export const IconPencil = ({ size }: IP) => (
  <svg {...s(size)}><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>
)
export const IconPin = ({ size }: IP) => (
  <svg {...s(size)}><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5zM12 14v6" /></svg>
)
export const IconTrash = ({ size }: IP) => (
  <svg {...s(size)}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
)
/** Which part of the body a workout trains — a small figure with that region lit. */
export type BodyFocus = 'full' | 'upper' | 'lower' | 'chest' | 'back' | 'legsAbs' | 'shoulders'

export function bodyFocusFor(title: string): BodyFocus {
  const t = title.toLowerCase()
  if (t.startsWith('full')) return 'full'
  if (t.startsWith('upper')) return 'upper'
  if (t.startsWith('lower')) return 'lower'
  if (t.startsWith('chest')) return 'chest'
  if (t.startsWith('back')) return 'back'
  if (t.startsWith('legs')) return 'legsAbs'
  if (t.startsWith('shoulders')) return 'shoulders'
  return 'full'
}

export function WorkoutIcon({ focus, size = 24 }: { focus: BodyFocus; size?: number }) {
  const on = 'currentColor'
  const off = 'rgba(235,235,245,0.22)'
  const lit = {
    head: focus === 'full',
    torso: ['full', 'upper', 'chest', 'back'].includes(focus),
    arms: ['full', 'upper', 'chest', 'back', 'shoulders'].includes(focus),
    shoulders: ['full', 'upper', 'shoulders'].includes(focus),
    legs: ['full', 'lower', 'legsAbs'].includes(focus),
    abs: ['full', 'legsAbs'].includes(focus),
  }
  const c = (k: keyof typeof lit) => (lit[k] ? on : off)
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="16" cy="5" r="3" stroke={c('head')} />
      <path d="M11.5 10 H20.5 L19.5 19 H12.5 Z" stroke={c('torso')} />
      {focus === 'chest' && <path d="M13 12.5 H19" stroke={on} />}
      {focus === 'back' && <path d="M13 11.5 L16 16 L19 11.5" stroke={on} />}
      <path d="M16 14.5 V18" stroke={c('abs')} />
      <path d="M11.5 10 L7.5 18.5 M20.5 10 L24.5 18.5" stroke={c('arms')} />
      <path d="M10.5 10.5 h0.01 M21.5 10.5 h0.01" stroke={c('shoulders')} strokeWidth="3.6" />
      <path d="M13.5 19 L12.5 29.5 M18.5 19 L19.5 29.5" stroke={c('legs')} />
    </svg>
  )
}

export const IconTimer = ({ size }: IP) => (
  <svg {...s(size)}><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" /></svg>
)
export const IconRewind = ({ size }: IP) => (
  <svg {...s(size)}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
)
export const IconList = ({ size }: IP) => (
  <svg {...s(size)}><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></svg>
)
export const IconCheck = ({ size }: IP) => (
  <svg {...s(size)}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
)
export const IconGear = ({ size }: IP) => (
  <svg {...s(size)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
)
export const IconPlay = ({ size }: IP) => (
  <svg {...s(size)} fill="currentColor" stroke="none"><path d="M8 5.5v13l11-6.5z" /></svg>
)
export const IconChart = ({ size }: IP) => (
  <svg {...s(size)}><path d="M4 19h16M7 15l4-4 3 3 5-6" /></svg>
)
export const IconPlus = ({ size }: IP) => (
  <svg {...s(size)}><path d="M12 5v14M5 12h14" /></svg>
)
/** monochrome outline "play" mark for YouTube links — follows currentColor */
export const IconYouTube = ({ size = 20 }: IP) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
    <rect x="2.5" y="5" width="19" height="14" rx="4.5" />
    <path d="M10 9.2v5.6l4.8-2.8z" />
  </svg>
)
