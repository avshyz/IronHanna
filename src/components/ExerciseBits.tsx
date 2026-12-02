import type { CSSProperties } from 'react'
import { prettyName, youtubeUrl, type Equipment } from '../data'
import { openExternal } from '../lib/format'
import { haptic } from '../lib/haptics'
import type { ExStatus } from '../store'
import { EquipIcon, IconCheck, IconPlus, IconSkip, IconSwap, IconYouTube } from './Icons'

/** "How do I do this?" — opens a YouTube search for the exercise. Never counts as a tap on what it sits in. */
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
        openExternal(e, url)
      }}
      aria-label={`Watch how to do ${prettyName(name)} on YouTube`}
    >
      <IconYouTube size={iconSize} />
    </a>
  )
}

// cell: a list row's icon · next: the Next up card · hero: the exercise screen's header
const SIZES = {
  cell: { icon: 20, badge: 16, inset: -5, check: 10, skip: 8, swap: 9, plus: 10 },
  next: { icon: 26, badge: 18, inset: -4, check: 10, skip: 8, swap: 10, plus: 10 },
  hero: { icon: 34, badge: 20, inset: -4, check: 11, skip: 9, swap: 11, plus: 12 },
} as const

/**
 * An exercise's equipment icon with what's going on with it: done ✓ / skipped (during a workout), swapped (blue)
 * or added (violet), and an outline on the one you're on.
 */
export function ExIcon({
  equip,
  variant = 'cell',
  status,
  swapped = false,
  added = false,
  current = false,
  draw = false,
}: {
  equip: Equipment
  variant?: keyof typeof SIZES
  status?: ExStatus
  swapped?: boolean
  added?: boolean
  current?: boolean
  draw?: boolean
}) {
  const z = SIZES[variant]
  const tint = swapped ? 'var(--swap)' : added ? 'var(--added)' : undefined
  const badge = { width: z.badge, height: z.badge, right: z.inset, bottom: z.inset }
  const progress = status === 'done' || status === 'skipped'
  return (
    <span
      className={variant === 'cell' ? 'cell-icon' : `ex-icon ${variant === 'next' ? 'ex-icon-next' : ''} ${swapped ? 'is-swapped' : added ? 'is-added' : ''}`}
      style={
        variant === 'cell'
          ? {
              position: 'relative',
              background: status === 'done' ? 'var(--accent-soft)' : status === 'skipped' ? 'var(--skip-soft)' : undefined,
              color: tint ?? (status === 'done' ? 'var(--accent)' : status === 'skipped' ? 'var(--skip)' : undefined),
              boxShadow: current ? 'inset 0 0 0 1.5px var(--text)' : undefined,
            }
          : undefined
      }
    >
      <EquipIcon type={equip} size={z.icon} draw={draw} />
      {progress ? (
        <span className="ex-badge" style={{ ...badge, background: status === 'done' ? 'var(--accent)' : 'var(--skip)', color: '#000' }}>
          {status === 'done' ? <IconCheck size={z.check} /> : <IconSkip size={z.skip} />}
        </span>
      ) : swapped || added ? (
        <span className={`ex-badge ${swapped ? '' : 'added'}`} style={badge}>
          {swapped ? <IconSwap size={z.swap} /> : <IconPlus size={z.plus} />}
        </span>
      ) : null}
    </span>
  )
}
