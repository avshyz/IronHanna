import { AnimatePresence, motion } from 'framer-motion'
import { useMemo, useRef, useState } from 'react'
import { ALL_EXERCISES, BODY_PARTS, bodyPartOf, metaFor, MOVES, movesOf, prettyName, type BodyPart, type Move } from '../data'
import { fuzzyScore, searchable } from '../lib/fuzzy'
import { haptic } from '../lib/haptics'
import { easeOut } from '../lib/motion'
import { ChipTabs } from './ChipTabs'
import { EquipIcon, IconCheck, IconClose, IconSearch } from './Icons'
import { AppSheet, scrollSheetToTop } from './SilkSheet'

const ALL = 'All'

const listVariants = {
  enter: (dir: number) => ({ opacity: 0, transform: `translate3d(${dir * 28}px, 0px, 0)` }),
  center: { opacity: 1, transform: 'translate3d(0px, 0px, 0)', transition: { duration: 0.28, ease: easeOut } },
  exit: (dir: number) => ({ opacity: 0, transform: `translate3d(${dir * -20}px, 0px, 0)`, transition: { duration: 0.12, ease: easeOut } }),
}

/** the body parts that have exercises of each kind of workout (no lower chest exercises): the others' chips go */
const PARTS_OF: Record<string, BodyPart[]> = Object.fromEntries(
  [ALL, ...MOVES].map((m) => [m, BODY_PARTS.filter((p) => ALL_EXERCISES.some((n) => bodyPartOf(n) === p && (m === ALL || movesOf(n).includes(m as Move))))]),
)

/** what a search looks in: an exercise's name and its muscles ("rear delt", "curl cable") — see lib/fuzzy */
const SEARCHABLE = new Map(ALL_EXERCISES.map((name) => [name, searchable(`${prettyName(name)} ${metaFor(name).muscles.join(' ')}`)]))

/**
 * Pick an exercise to add to a workout: every exercise the app knows (the routines' and the book's
 * substitutes), in sections by body part, with a search and two rows of filter pills on top: the kind of
 * workout it suits (Push, Pull, Upper, Lower — see movesOf) and, under it, the body part. Exercises already
 * in the workout are marked and can't be added twice.
 */
export function ExercisePicker({
  open,
  onClose,
  onPick,
  onUnpick,
  taken,
  removable,
  title = 'Modify exercises',
  subtitle,
}: {
  open: boolean
  onClose: () => void
  onPick: (name: string) => void
  /** names already in the workout */
  taken: Set<string>
  /** of those, the ones you can take out again: they show as added, and tapping one calls onUnpick (the rest
   *  are greyed out) */
  removable?: Set<string>
  onUnpick?: (name: string) => void
  title?: string
  subtitle?: string
}) {
  const [query, setQuery] = useState('')
  const [part, setPart] = useState<string>(ALL)
  const [move, setMove] = useState<string>(ALL)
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
      if (move !== ALL && !movesOf(name).includes(move as Move)) continue
      by.set(p, [...(by.get(p) ?? []), { name, score }])
    }
    // (a stable sort: equally good matches stay in alphabetical order)
    return [...BODY_PARTS, 'Other' as const].filter((p) => by.has(p)).map((p) => ({ part: p, names: by.get(p)!.sort((a, b) => a.score - b.score).map((m) => m.name) }))
  }, [query, part, move])

  /** a chip in one of the rows: the list slides toward the side of the chip you picked */
  const picker = (ids: readonly string[], now: string, set: (id: string) => void) => (id: string) => {
    if (id === now) return
    haptic('select')
    setDir(ids.indexOf(id) > ids.indexOf(now) ? 1 : -1)
    set(id)
    // back to the top of the list, under the pills
    scrollSheetToTop(head.current)
  }
  const parts = PARTS_OF[move]
  const pick = picker([ALL, ...parts], part, setPart)
  // a kind of workout leaves only the body parts it has: a chosen one that goes takes you back to All
  const pickMove = picker([ALL, ...MOVES], move, (m) => {
    setMove(m)
    if (part !== ALL && !PARTS_OF[m].includes(part as BodyPart)) setPart(ALL)
  })

  const close = () => {
    onClose()
    // start fresh next time, once the sheet is gone
    setTimeout(() => {
      setQuery('')
      setPart(ALL)
      setMove(ALL)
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
        {/* filter by the kind of workout (a smaller row), then by body part: in each, one lime pill slides to the
            chosen chip */}
        <ChipTabs ids={[ALL, ...MOVES]} active={move} onPick={pickMove} className="compact" label="Kind of workout" style={{ marginTop: 10 }} />
        <ChipTabs ids={[ALL, ...parts]} active={part} onPick={pick} label="Body part" style={{ marginTop: 8 }} />
      </div>

      {/* picking a chip slides the old list out and the new one in, from the side of the chip you picked
          (typing just filters in place) */}
      <AnimatePresence mode="wait" initial={false} custom={dir}>
      <motion.div
        key={`${move}|${part}`}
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
              const on = taken.has(name) && !!onUnpick && !!removable?.has(name)
              // in the workout and can't come out from here (a program exercise, or one you've done)
              const isTaken = taken.has(name) && !on
              return (
                <button
                  key={name}
                  className={`cell pick-row ${taken.has(name) ? 'on' : ''}`}
                  disabled={isTaken}
                  style={{ opacity: isTaken ? 0.5 : 1 }}
                  onClick={() => {
                    haptic('select')
                    if (on) onUnpick!(name)
                    else onPick(name)
                  }}
                  aria-pressed={on || undefined}
                  aria-label={isTaken ? `${prettyName(name)}, already in this workout` : on ? `Remove ${prettyName(name)}` : `Add ${prettyName(name)}`}
                >
                  {/* in the workout: its icon turns into a check on lime (like a done workout's), and back */}
                  <span className="cell-icon pick-icon">
                    <span className="pick-icon-equip">
                      <EquipIcon type={meta.equip} size={20} />
                    </span>
                    <span className="pick-icon-check" aria-hidden>
                      <IconCheck size={16} />
                    </span>
                  </span>
                  <div className="grow" style={{ minWidth: 0, textAlign: 'left' }}>
                    <div className="cell-title" style={{ fontSize: 16 }}>
                      {prettyName(name)}
                    </div>
                    {meta.muscles.length > 0 && <div className="cell-sub">{meta.muscles.join(' · ')}</div>}
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      ))}
      {sections.length === 0 && (
        <div className="footnote center" style={{ padding: '40px 16px' }}>
          {query.trim()
            ? `No ${move === ALL ? '' : `${move.toLowerCase()} `}${part === ALL ? '' : `${part.toLowerCase()} `}exercise matches “${query.trim()}”`
            : `No ${move.toLowerCase()} exercises for ${part.toLowerCase()}`}
        </div>
      )}
      </motion.div>
      </AnimatePresence>
    </AppSheet>
  )
}
