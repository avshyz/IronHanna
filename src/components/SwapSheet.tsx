import type { ReactNode } from 'react'
import { metaFor, prettyName } from '../data'
import { alternativesFor, type Alt } from '../data/subs'
import { VideoButton } from './ExerciseBits'
import { EquipIcon, IconCheck } from './Icons'
import { AppSheet } from './SilkSheet'

/** what a choice in the list is, for its note */
type SwapChoiceInfo = { name: string; planned: boolean; backExt?: boolean }

/**
 * Swap an exercise for an alternative (or back to the planned one): the planned exercise, then what it can be
 * swapped for, each with its how-to video. Every exercise has alternatives (data/subs.ts), in up to two groups:
 * the program's own substitutes ("From the program"), then the app's suggestions ("More suggestions" — or simply
 * "Alternatives" where the program lists none, as for an exercise you added yourself). The chosen one is ticked
 * (blue, like every swap). One that's already in the workout (`taken`) can't be picked: it says so.
 */
export function SwapSheet({
  planned,
  selected,
  onPick,
  onClose,
  subtitle = 'Alternatives keep the same sets, reps and rest.',
  noteFor = (c) => (c.backExt ? 'then add back extensions' : undefined),
  footer,
  taken,
  plannedTitle = 'Planned',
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
  /** the workout's other exercises, as planned and as done: none of them can be swapped in a second time */
  taken?: ReadonlySet<string>
  /** the heading over the exercise being swapped */
  plannedTitle?: string
}) {
  const { book, more } = planned ? alternativesFor(planned) : { book: [], more: [] }
  const group = (title: string, alts: Alt[]) =>
    alts.length > 0 && (
      <>
        <div className="list-header">{title}</div>
        <div className="list" style={{ ['--sep-inset' as string]: '58px' }}>
          {alts.map((alt) => {
            const chosen = selected === alt.name
            // (the one in use stays yours to keep, wherever else it is)
            const off = !chosen && !!taken?.has(alt.name)
            return (
              <Choice
                key={alt.name}
                name={alt.name}
                note={off ? 'Already in this workout' : noteFor({ name: alt.name, planned: false, backExt: alt.backExt })}
                selected={chosen}
                disabled={off}
                onPick={() => onPick(alt.name)}
              />
            )
          })}
        </div>
      </>
    )
  return (
    // closing, the sheet keeps showing the list it had while it slides away
    <AppSheet open={planned != null} onClose={onClose}>
      {planned && (
        <>
          <div className="sheet-title">Swap {prettyName(planned)}</div>
          <div className="footnote" style={{ margin: '2px 4px 0' }}>
            {subtitle}
          </div>
          <div className="list-header">{plannedTitle}</div>
          <div className="list">
            <Choice name={planned} note={noteFor({ name: planned, planned: true })} selected={!selected} onPick={() => onPick(null)} />
          </div>
          {group('From the program', book)}
          {group(book.length ? 'More suggestions' : 'Alternatives', more)}
          {footer}
        </>
      )}
    </AppSheet>
  )
}

function Choice({ name, note, selected, disabled = false, onPick }: { name: string; note?: string; selected: boolean; disabled?: boolean; onPick: () => void }) {
  return (
    <div className="cell" style={{ padding: 0, gap: 0 }}>
      <button className="cell swap-choice" style={{ flex: 1, minWidth: 0, background: 'transparent' }} onClick={onPick} aria-pressed={selected} disabled={disabled}>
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
