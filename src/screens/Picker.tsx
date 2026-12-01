import { AnimatePresence, motion } from 'framer-motion'
import { Fragment, useState } from 'react'
import type { Nav } from '../App'
import { estimateMinutes, PROGRAM_IDS, PROGRAM_META, PROGRAMS, TOTAL_WEEKS, type ProgramId } from '../data'
import { bodyFocusFor, IconBack, IconChevron, IconList, IconPencil } from '../components/Icons'
import { SwipeRow } from '../components/SwipeRow'
import { WeekRow, type WeekRowData } from '../components/WeekRow'
import { WorkoutSheet, type WorkoutTarget } from '../components/WorkoutSheet'
import { Btn, RollingNumber, Screen } from '../components/UI'
import { actions, getState, lastProgram, plannedWorkout, routineChanges, useStore } from '../store'
import { sfx } from '../lib/sound'
import { haptic } from '../lib/haptics'
import { useStartWorkout } from '../lib/useStartWorkout'
import { easeOut, enter, moveUI, tf } from '../lib/motion'

export function Picker({ nav }: { nav: Nav }) {
  const recent = useStore(lastProgram)
  const week = useStore((s) => s.week)!
  const session = useStore((s) => s.session)
  const completed = useStore((s) => s.completed)
  const [weekDir, setWeekDir] = useState(1)
  const [preview, setPreview] = useState<WorkoutTarget | null>(null)
  useStore((s) => s.routines)
  useStore((s) => s.pins)
  // other routines stay tucked away unless you're mid-workout in one of them
  const [showOthers, setShowOthers] = useState(() => !!session && session.program !== lastProgram(getState()))

  // last-used routine first, then the rest in their usual order
  const order = recent ? [recent, ...PROGRAM_IDS.filter((p) => p !== recent)] : PROGRAM_IDS
  const doneFor = (p: ProgramId) => completed[p]?.[week] ?? []
  const lastDone = recent ? doneFor(recent).length >= PROGRAMS[recent].weeks[week - 1].length : false

  const { choose, confirmSheet } = useStartWorkout(() => nav.replace({ name: 'session' }))
  const changeWeek = (d: number) => {
    const w = week + d
    if (w < 1 || w > TOTAL_WEEKS) return
    sfx.select()
    setWeekDir(d)
    actions.setWeek(w)
  }

  return (
    <Screen
      title="All Workouts"
      back={{ label: 'Home', onClick: nav.back }}
      bottom={
        week < TOTAL_WEEKS ? (
          <Btn hapticKind="heavy" className={`btn ${lastDone ? 'btn-primary' : 'btn-tinted'} btn-block`} onClick={() => changeWeek(1)}>
            {lastDone ? `Week ${week} done — start week ${week + 1}` : `Move on to week ${week + 1}`}
          </Btn>
        ) : undefined
      }
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '4px 0 6px' }}>
        <button
          className="icon-btn lg"
          aria-label="Previous week"
          disabled={week <= 1}
          style={{ opacity: week <= 1 ? 0.3 : 1 }}
          onClick={() => {
            haptic('select')
            changeWeek(-1)
          }}
        >
          <IconBack />
        </button>
        <div className="display h1 center">
          Week <RollingNumber value={week} className="accent" />
        </div>
        <button
          className="icon-btn lg"
          aria-label="Next week"
          disabled={week >= TOTAL_WEEKS}
          style={{ opacity: week >= TOTAL_WEEKS ? 0.3 : 1 }}
          onClick={() => {
            haptic('select')
            changeWeek(1)
          }}
        >
          <IconChevron />
        </button>
      </div>

      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={week}
          initial={{ opacity: 0, transform: tf(40 * weekDir, 0, 1, 0) }}
          animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}
          exit={{ opacity: 0, transform: tf(-40 * weekDir, 0, 1, 0) }}
          transition={enter}
        >
          {order.map((program, si) => {
            const days = PROGRAMS[program].weeks[week - 1]
            const done = doneFor(program)
            const visible = si === 0 || showOthers
            return (
              <Fragment key={program}>
              {si === 1 && (
                <button
                  className="disclosure"
                  aria-expanded={showOthers}
                  onClick={() => {
                    haptic('select')
                    sfx.select()
                    setShowOthers((v) => !v)
                  }}
                >
                  <span>Other routines</span>
                  <motion.span animate={{ transform: tf(0, 0, 1, showOthers ? 90 : 0) }} transition={moveUI} style={{ display: 'grid' }}>
                    <IconChevron size={16} />
                  </motion.span>
                </button>
              )}
              <AnimatePresence initial={false}>
              {visible && (
              <motion.section
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.3, ease: easeOut }}
                style={{ overflow: 'hidden', margin: '0 -4px', padding: '0 4px' }}
              >
                <div className="list-header" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                    {si === 0 ? `Your path · ${PROGRAMS[program].name}` : `${PROGRAMS[program].name} · ${PROGRAM_META[program].days} days`}
                  </span>
                  {done.length > 0 && (
                    <span className="accent" style={{ flex: 'none', marginLeft: 8 }}>
                      {done.length}/{days.length} done
                    </span>
                  )}
                </div>
                {/* same rows as Home's "This week": tap to start, swipe either way to look at the exercises */}
                <div className="list" style={{ ['--sep-inset' as string]: '58px' }}>
                  {days.map((d, i) => {
                    const isDone = done.includes(i)
                    const planned = plannedWorkout(program, week, i, getState())
                    const c = routineChanges(program, i)
                    const edited = c.added + c.swapped > 0 || c.reordered
                    const active = !!session && session.program === program && session.week === week && session.day === i
                    const next = si === 0 && !session && i === days.findIndex((_, j) => !done.includes(j))
                    const row: WeekRowData = {
                      key: `${program}-${i}`,
                      program,
                      day: i,
                      title: d.title,
                      state: isDone ? 'done' : active ? 'active' : next ? 'next' : 'todo',
                      sub: active ? 'In progress' : `${planned.exercises.length} exercises · ~${estimateMinutes(planned)} min${isDone ? ' · Done' : edited ? ' · edited' : ''}`,
                      focus: bodyFocusFor(d.title),
                    }
                    const peek = { label: 'Exercises', icon: <IconList size={18} />, tone: 'accent' as const, onPress: () => setPreview({ program, day: i, again: isDone }) }
                    const edit = { label: 'Edit', icon: <IconPencil size={18} />, tone: 'added' as const, onPress: () => setPreview({ program, day: i, again: isDone, edit: true }) }
                    return (
                      <SwipeRow
                        key={row.key}
                        onTap={() => {
                          haptic('select')
                          if (active) nav.replace({ name: 'session' })
                          else choose(program, i)
                        }}
                        leading={peek}
                        trailing={active ? peek : [peek, edit]}
                      >
                        <WeekRow row={row} />
                      </SwipeRow>
                    )
                  })}
                </div>
              </motion.section>
              )}
              </AnimatePresence>
              </Fragment>
            )
          })}
        </motion.div>
      </AnimatePresence>

      <WorkoutSheet target={preview} week={week} onClose={() => setPreview(null)} onStart={choose} />
      {confirmSheet}
    </Screen>
  )
}
