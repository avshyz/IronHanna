import { AnimatePresence, motion } from 'framer-motion'
import { Fragment, useState } from 'react'
import type { Nav } from '../App'
import { estimateMinutes, metaFor, prettyName, PROGRAM_IDS, PROGRAM_META, PROGRAMS, TOTAL_WEEKS, type ProgramId } from '../data'
import { EquipIcon, IconBack, IconCheck, IconChevron } from '../components/Icons'
import { Btn, RollingNumber, Screen } from '../components/UI'
import { actions, getState, lastProgram, useStore } from '../store'
import { sfx } from '../lib/sound'
import { haptic } from '../lib/haptics'
import { useStartWorkout } from '../lib/useStartWorkout'
import { easeOut, enter, springUI, stagger } from '../lib/motion'

export function Picker({ nav }: { nav: Nav }) {
  const recent = useStore(lastProgram)
  const week = useStore((s) => s.week)!
  const session = useStore((s) => s.session)
  const completed = useStore((s) => s.completed)
  const [weekDir, setWeekDir] = useState(1)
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
      title="New Workout"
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
          initial={{ opacity: 0, x: 40 * weekDir }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -40 * weekDir }}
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
                  <motion.span animate={{ rotate: showOthers ? 90 : 0 }} transition={springUI} style={{ display: 'grid' }}>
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
                <div className="stack gap-8">
                  {days.map((d, i) => {
                    const isDone = done.includes(i)
                    const active = session && session.program === program && session.week === week && session.day === i
                    const names = d.exercises.map((e) => prettyName(e.name))
                    return (
                      <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: easeOut, delay: stagger(si * 4 + i, 0.03) }}>
                        <Btn
                          hapticKind="select"
                          press={0.97}
                          className="card"
                          style={{ width: '100%', textAlign: 'left', display: 'flex', gap: 14, alignItems: 'center', boxShadow: active ? 'inset 0 0 0 2px var(--accent)' : undefined }}
                          onClick={() => choose(program, i)}
                        >
                          <div
                            style={{
                              width: 48,
                              height: 48,
                              borderRadius: 13,
                              flex: 'none',
                              display: 'grid',
                              placeItems: 'center',
                              background: isDone ? 'var(--accent)' : 'var(--surface-2)',
                              color: isDone ? 'var(--accent-ink)' : 'var(--accent)',
                            }}
                          >
                            {isDone ? <IconCheck size={24} /> : <EquipIcon type={metaFor(d.exercises[0].name).equip} size={32} />}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span className="h3" style={{ fontSize: 18 }}>
                                {d.title}
                              </span>
                              {active && (
                                <span className="chip" style={{ height: 20, fontSize: 11, background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                                  In progress
                                </span>
                              )}
                            </div>
                            <div className="cell-sub">
                              {d.exercises.length} exercises · ~{estimateMinutes(d)} min{isDone ? ' · Done' : ''}
                            </div>
                            <div className="cell-sub" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--dim)' }}>
                              {names.slice(0, 3).join(' · ')}
                              {names.length > 3 ? ` +${names.length - 3}` : ''}
                            </div>
                          </div>
                          <span className="cell-chevron">
                            <IconChevron size={18} />
                          </span>
                        </Btn>
                      </motion.div>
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

      {confirmSheet}
    </Screen>
  )
}
