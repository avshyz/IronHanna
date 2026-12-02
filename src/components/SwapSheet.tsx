import type { ReactNode } from 'react'
import { metaFor, prettyName } from '../data'
import { SUBS, type Alt } from '../data/subs'
import { useLastDefined } from '../lib/useLastDefined'
import { VideoButton } from './ExerciseBits'
import { EquipIcon, IconCheck } from './Icons'
import { Sheet } from './UI'

/** what a choice in the list is, for its note */
export type SwapChoiceInfo = { name: string; planned: boolean; backExt?: boolean }

/**
 * Swap an exercise for one of the book's alternatives (or back to the planned one): the planned exercise, then
 * its alternatives, each with its how-to video. The chosen one is ticked (blue, like every swap).
 */
export function SwapSheet({
  planned,
  selected,
  onPick,
  onClose,
  subtitle = 'Alternatives keep the same sets, reps and rest.',
  noteFor = (c) => (c.backExt ? 'then add back extensions' : undefined),
  footer,
}: {
  /** the planned exercise to swap (null = closed) */
  planned: string | null
  /** the alternative in use (null = the planned one) */
  selected: string | null
  onPick: (alt: string | null) => void
  onClose: () => void
  subtitle?: string
  noteFor?: (choice: SwapChoiceInfo) => string | undefined
  footer?: ReactNode
}) {
  // keep the list while the sheet slides away
  const shown = useLastDefined(planned)
  return (
    <Sheet open={planned != null} onClose={onClose}>
      {shown && (
        <>
          <div className="sheet-title">Swap {prettyName(shown)}</div>
          <div className="footnote" style={{ margin: '2px 4px 0' }}>
            {subtitle}
          </div>
          <div className="list-header">Planned</div>
          <div className="list">
            <Choice name={shown} note={noteFor({ name: shown, planned: true })} selected={!selected} onPick={() => onPick(null)} />
          </div>
          <div className="list-header">Alternatives</div>
          <div className="list" style={{ ['--sep-inset' as string]: '58px' }}>
            {(SUBS[shown] ?? []).map((alt: Alt) => (
              <Choice key={alt.name} name={alt.name} note={noteFor({ name: alt.name, planned: false, backExt: alt.backExt })} selected={selected === alt.name} onPick={() => onPick(alt.name)} />
            ))}
          </div>
          {footer}
        </>
      )}
    </Sheet>
  )
}

function Choice({ name, note, selected, onPick }: { name: string; note?: string; selected: boolean; onPick: () => void }) {
  return (
    <div className="cell" style={{ padding: 0, gap: 0 }}>
      <button className="cell" style={{ flex: 1, minWidth: 0, background: 'transparent' }} onClick={onPick} aria-pressed={selected}>
        <span className="cell-icon" style={selected ? { background: 'var(--swap)', color: '#001826' } : undefined}>
          {selected ? <IconCheck size={16} /> : <EquipIcon type={metaFor(name).equip} size={20} />}
        </span>
        <div className="grow" style={{ minWidth: 0, textAlign: 'left' }}>
          <div className="cell-title" style={{ fontSize: 16, fontWeight: selected ? 600 : 400 }}>
            {prettyName(name)}
          </div>
          {note && <div className="cell-sub">{note}</div>}
        </div>
      </button>
      <VideoButton name={name} iconSize={20} style={{ width: 36, height: 36, marginRight: 12, background: 'var(--surface-3)', flex: 'none' }} />
    </div>
  )
}
