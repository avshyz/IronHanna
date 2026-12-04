import { AnimatePresence, motion } from 'framer-motion'
import { useMemo, useRef, useState } from 'react'
import { ALL_EXERCISES, BODY_PARTS, bodyPartOf, metaFor, prettyName, type BodyPart } from '../data'
import { fuzzyScore, searchable } from '../lib/fuzzy'
import { haptic } from '../lib/haptics'
import { easeOut } from '../lib/motion'
import { ChipTabs } from './ChipTabs'
import { EquipIcon, IconCheck, IconClose, IconPlus, IconSearch } from './Icons'
import { AppSheet, scrollSheetToTop } from './SilkSheet'

const ALL = 'All'

const listVariants = {
  enter: (dir: number) => ({ opacity: 0, transform: `translate3d(${dir * 28}px, 0px, 0)` }),
  center: { opacity: 1, transform: 'translate3d(0px, 0px, 0)', transition: { duration: 0.28, ease: easeOut } },
  exit: (dir: number) => ({ opacity: 0, transform: `translate3d(${dir * -20}px, 0px, 0)`, transition: { duration: 0.12, ease: easeOut } }),
}

/** what a search looks in: an exercise's name and its muscles ("rear delt", "curl cable") — see lib/fuzzy */
const SEARCHABLE = new Map(ALL_EXERCISES.map((name) => [name, searchable(`${prettyName(name)} ${metaFor(name).muscles.join(' ')}`)]))

/**
 * Pick an exercise to add to a workout: every exercise the app knows (the routines' and the book's
 * substitutes), in sections by body part, with a search and body-part filter pills on top. Exercises already
 * in the workout are marked and can't be added twice.
 */
export function ExercisePicker({
  open,
  onClose,
  onPick,
  taken,
  title = 'Add exercise',
  subtitle,
}: {
  open: boolean
  onClose: () => void
  onPick: (name: string) => void
  /** names already in the workout */
  taken: Set<string>
  title?: string
  subtitle?: string
}) {
  const [query, setQuery] = useState('')
  const [part, setPart] = useState<string>(ALL)
  // which way the list moves when you change the filter: toward the side of the chip you picked
  const [dir, setDir] = useState(1)
  const head = useRef<HTMLDivElement>(null)
  const sections = useMemo(() => {
    // every word typed has to be found, but close is enough (a typo, a plural, "pullup"): the closest come first
    const by = new Map<BodyPart, { name: string; score: number }[]>()
    for (const name of ALL_EXERCISES) {
      const score = fuzzyScore(query, SEARCHABLE.get(name)!)
      if (score == null) continue
      const p = bodyPartOf(name)
      if (part !== ALL && p !== part) continue
      by.set(p, [...(by.get(p) ?? []), { name, score }])
    }
    // (a stable sort: equally good matches stay in alphabetical order)
    return [...BODY_PARTS, 'Other' as const].filter((p) => by.has(p)).map((p) => ({ part: p, names: by.get(p)!.sort((a, b) => a.score - b.score).map((m) => m.name) }))
  }, [query, part])

  const pick = (id: string) => {
    if (id === part) return
    haptic('select')
    const ids = [ALL, ...BODY_PARTS] as string[]
    setDir(ids.indexOf(id) > ids.indexOf(part) ? 1 : -1)
    setPart(id)
    // back to the top of the list, under the pills
    scrollSheetToTop(head.current)
  }

  const close = () => {
    onClose()
    // start fresh next time, once the sheet is gone
    setTimeout(() => {
      setQuery('')
      setPart(ALL)
    }, 300)
  }

  return (
    <AppSheet open={open} onClose={close} tall>
      <div className="picker-head" ref={head}>
        <div className="sheet-title" style={{ marginTop: 0 }}>
          {title}
        </div>
        {subtitle && (
          <div className="footnote" style={{ margin: '0 4px 10px' }}>
            {subtitle}
          </div>
        )}
        <label className="search-field">
          <IconSearch size={17} />
          <input
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Search exercises or muscles"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search exercises"
          />
          {query && (
            <button className="search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
              <IconClose size={10} />
            </button>
          )}
        </label>
        {/* filter by body part: one lime pill slides to the chosen chip */}
        <ChipTabs ids={[ALL, ...BODY_PARTS]} active={part} onPick={pick} style={{ marginTop: 10 }} />
      </div>

      {/* picking a chip slides the old list out and the new one in, from the side of the chip you picked
          (typing just filters in place) */}
      <AnimatePresence mode="wait" initial={false} custom={dir}>
      <motion.div
        key={part}
        custom={dir}
        variants={listVariants}
        initial="enter"
        animate="center"
        exit="exit"
      >

      {sections.map(({ part, names }) => (
        <section key={part}>
          <div className="list-header">{part}</div>
          <div className="list" style={{ ['--sep-inset' as string]: '58px' }}>
            {names.map((name) => {
              const meta = metaFor(name)
              const isTaken = taken.has(name)
              return (
                <button
                  key={name}
                  className="cell"
                  disabled={isTaken}
                  style={{ opacity: isTaken ? 0.5 : 1 }}
                  onClick={() => {
                    haptic('select')
                    onPick(name)
                  }}
                  aria-label={isTaken ? `${prettyName(name)}, already in this workout` : `Add ${prettyName(name)}`}
                >
                  <span className="cell-icon">
                    <EquipIcon type={meta.equip} size={20} />
                  </span>
                  <div className="grow" style={{ minWidth: 0, textAlign: 'left' }}>
                    <div className="cell-title" style={{ fontSize: 16 }}>
                      {prettyName(name)}
                    </div>
                    {meta.muscles.length > 0 && <div className="cell-sub">{meta.muscles.join(' · ')}</div>}
                  </div>
                  <span className="row-action" style={{ color: isTaken ? 'var(--muted)' : 'var(--added)' }}>
                    {isTaken ? <IconCheck size={16} /> : <IconPlus size={20} />}
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      ))}
      {sections.length === 0 && (
        <div className="footnote center" style={{ padding: '40px 16px' }}>
          {query.trim() ? `No ${part === ALL ? '' : `${part.toLowerCase()} `}exercise matches “${query.trim()}”` : 'Nothing here'}
        </div>
      )}
      </motion.div>
      </AnimatePresence>
    </AppSheet>
  )
}
