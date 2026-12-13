import { AnimatePresence, motion } from 'framer-motion'
import type { CSSProperties } from 'react'
import { prettyName, youtubeUrl, type Equipment } from '../data'
import { haptic } from '../lib/haptics'
import { easeOut } from '../lib/motion'
import { EquipIcon, IconPlus, IconSwap, IconYouTube } from './Icons'

/**
 * "How do I do this?" — opens a YouTube search for the exercise. Never counts as a tap on what it sits in.
 * A plain link, and nothing else: iOS hands it to the YouTube app, or opens it in a new tab (Safari) / its in-app
 * browser (the home-screen app). Opened with `window.open` as well, the home-screen app's in-app browser comes up,
 * passes the link on to the YouTube app, and stays behind over this app, empty and white.
 */
export function VideoButton({ name, iconSize = 18, className = '', style, hidden = false }: { name: string; iconSize?: number; className?: string; style?: CSSProperties; hidden?: boolean }) {
  const url = youtubeUrl(name)
  return (
    <a
      className={`yt-btn ${className}`}
      style={style}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={hidden ? -1 : undefined}
      aria-hidden={hidden || undefined}
      onClick={(e) => {
        e.stopPropagation()
        haptic('tap')
      }}
      aria-label={`Watch how to do ${prettyName(name)} on YouTube`}
    >
      <IconYouTube size={iconSize} />
    </a>
  )
}

// next: the Next up card · hero: the exercise screen's header
const SIZES = {
  next: { icon: 26, badge: 18, inset: -4, swap: 10, plus: 10 },
  hero: { icon: 34, badge: 20, inset: -4, swap: 11, plus: 12 },
} as const

/**
 * An exercise's equipment icon, and whether it was swapped in (blue) or added (violet). The mark can go while the
 * icon stays (a swap kept for good in a workout you built is no swap any more): the ring's colour fades and the
 * badge shrinks away; one that comes while the icon is there grows in.
 */
export function ExIcon({ equip, variant, swapped = false, added = false, draw = false }: { equip: Equipment; variant: keyof typeof SIZES; swapped?: boolean; added?: boolean; draw?: boolean }) {
  const z = SIZES[variant]
  return (
    <span className={`ex-icon ${variant === 'next' ? 'ex-icon-next' : ''} ${swapped ? 'is-swapped' : added ? 'is-added' : ''}`}>
      <EquipIcon type={equip} size={z.icon} draw={draw} />
      <AnimatePresence initial={false}>
        {(swapped || added) && (
          <motion.span
            key="badge"
            className={`ex-badge ${swapped ? '' : 'added'}`}
            style={{ width: z.badge, height: z.badge, right: z.inset, bottom: z.inset }}
            initial={{ opacity: 0, transform: 'scale(0.3)' }}
            animate={{ opacity: 1, transform: 'scale(1)', transition: { duration: 0.25, ease: easeOut } }}
            exit={{ opacity: 0, transform: 'scale(0.3)', transition: { duration: 0.2, ease: easeOut } }}
          >
            {swapped ? <IconSwap size={z.swap} /> : <IconPlus size={z.plus} />}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}
