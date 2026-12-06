import { AnimatePresence } from 'framer-motion'
import { useState } from 'react'
import type { Nav } from '../App'
import { prescriptionFor, PROGRAM_IDS, PROGRAM_META, PROGRAMS, type ProgramId, type RoutineId } from '../data'
import { bodyFocusFor, IconCopy, IconPlus } from '../components/Icons'
import { DeleteCustomSheet } from '../components/ConfirmSheet'
import { SwipeRow } from '../components/SwipeRow'
import { customWorkoutRow, plannedSub, WeekRow, type WeekRowData } from '../components/WeekRow'
import { useRoutineSource, WorkoutSheet, type WorkoutTarget } from '../components/WorkoutSheet'
import { Btn, Collapse, Screen } from '../components/UI'
import { actions, customWorkout, getState, lastProgram, pinKey, plannedWorkout, tweaked, useStore, type CustomWorkout } from '../store'
import { sfx } from '../lib/sound'
import { haptic } from '../lib/haptics'
import { useStartWorkout } from '../lib/useStartWorkout'

export function Picker({ nav }: { nav: Nav }) {
  const recent = useStore(lastProgram)
  const week = useStore((s) => s.week)!
  const session = useStore((s) => s.session)
  const completed = useStore((s) => s.completed)
  const [preview, setPreview] = useState<WorkoutTarget | null>(null)
  const [deleting, setDeleting] = useState<CustomWorkout | null>(null)
  // workouts you built (a new one shows up here once it has an exercise)
  const custom = useStore((s) => s.custom ?? []).filter((c) => c.exercises.length > 0)

  // your path right under your workouts, then the other routines
  const order: ProgramId[] = recent ? [recent, ...PROGRAM_IDS.filter((p) => p !== recent)] : PROGRAM_IDS
  const doneFor = (p: ProgramId) => completed[p]?.[week] ?? []

  // starting from the drawer: the workout opens first, then the drawer closes over it
  const { choose, confirmSheet } = useStartWorkout(() => {
    nav.replace({ name: 'session' })
    setPreview(null)
  })
  const previewSource = useRoutineSource(preview, week, choose)
  // a new workout of your own: it opens in the drawer, ready to edit (and goes again if you leave it empty)
  const addOwn = () => {
    sfx.select()
    setPreview({ program: 'custom', day: actions.createCustom(freeTitle('My Workout')), fresh: true })
  }
  // a workout as a new one of your own ("Copy of Upper Body #1"): its exercises as you'd do them (your additions,
  // order and swaps), with their sets, reps and rest — opened like a new one, to change before keeping
  const copy = (program: RoutineId, day: number) => {
    sfx.select()
    const s = getState()
    const w = plannedWorkout(program, week, day, s)
    const list = w.exercises.map((e) => ({ e, name: s.pins?.[pinKey(program, day, e.name)] ?? e.name })).filter((x, i, all) => all.findIndex((y) => y.name === x.name) === i)
    const id = actions.createCustom(freeTitle(`Copy of ${w.title}`), list.map((x) => x.name))
    for (const { e, name } of list) {
      const ex = tweaked(s, e, pinKey(program, day, name))
      const plan = prescriptionFor(name, 'custom', week)
      actions.tweak('custom', id, name, 'sets', plan.sets, ex.sets)
      actions.tweak('custom', id, name, 'reps', plan.reps, ex.reps)
      actions.tweak('custom', id, name, 'rest', plan.rest[0], ex.rest[0])
    }
    setPreview({ program: 'custom', day: id, fresh: true })
  }
  // a row's swipe action: make a copy of your own (a tap opens the workout's drawer, to look at it or start it)
  const copyOf = (day: number, title: string, program: RoutineId = 'custom') => ({
    label: 'Copy',
    icon: <IconCopy size={18} />,
    tone: 'swap' as const,
    ariaLabel: `Copy ${title} as a workout of your own`,
    onPress: () => copy(program, day),
  })
  const closePreview = () => {
    const was = preview
    setPreview(null)
    // a workout of your own with nothing in it isn't kept (once the drawer is gone, so it doesn't change under you)
    if (was?.program === 'custom' && !customWorkout(was.day)?.exercises.length) setTimeout(() => actions.deleteCustom(was.day), 450)
  }


  return (
    <Screen title="All Workouts" back={{ label: 'Home', onClick: nav.back }}>
      {/* workouts you built, first. Tap to start; swipe right for the exercises, left to delete */}
      <AnimatePresence initial={false}>
        {custom.length > 0 && (
          <Collapse key="mine" style={{ margin: '0 -4px', padding: '0 4px' }}>
            <div className="list-header" style={{ marginTop: 4 }}>Your workouts</div>
            <div className="list" style={{ ['--sep-inset' as string]: '58px' }}>
              <AnimatePresence initial={false}>
                {custom.map((c) => {
                  const row = customWorkoutRow(c, week, session)
                  const active = row.state === 'active'
                  return (
                    <SwipeRow
                      key={row.key}
                      onTap={() => {
                        haptic('select')
                        setPreview({ program: 'custom', day: c.id })
                      }}
                      trailing={copyOf(c.id, c.title)}
                      onDelete={active ? undefined : () => setDeleting(c)}
                    >
                      <WeekRow row={row} />
                    </SwipeRow>
                  )
                })}
              </AnimatePresence>
            </div>
            <div style={{ height: 22 }} />
          </Collapse>
        )}
      </AnimatePresence>

      <div>
          {order.map((program) => {
            const days = PROGRAMS[program].weeks[week - 1]
            const done = doneFor(program)
            const isPath = program === recent
            return (
              <section key={program}>
                {/* (what's done this week is Home's business: here every workout is just there to pick) */}
                <div className="list-header">{isPath ? `Your path · ${PROGRAMS[program].name}` : `${PROGRAMS[program].name} · ${PROGRAM_META[program].days} days`}</div>
                {/* same rows as Home's "This week": tap to start, swipe either way to look at the exercises */}
                <div className="list" style={{ ['--sep-inset' as string]: '58px' }}>
                  {/* (swipe rows collapse as they leave: in their own presence, so leaving the screen doesn't fold them) */}
                  <AnimatePresence initial={false}>
                  {days.map((d, i) => {
                    const isDone = done.includes(i)
                    const active = !!session && session.program === program && session.week === week && session.day === i
                    const row: WeekRowData = {
                      key: `${program}-${i}`,
                      program,
                      day: i,
                      title: d.title,
                      // (no "up next" here: like what's done, that's Home's)
                      state: active ? 'active' : 'todo',
                      sub: active ? 'In progress' : plannedSub(program, week, i),
                      focus: bodyFocusFor(d.title),
                    }
                    return (
                      <SwipeRow
                        key={row.key}
                        onTap={() => {
                          haptic('select')
                          setPreview({ program, day: i, again: isDone })
                        }}
                        trailing={copyOf(i, d.title, program)}
                      >
                        <WeekRow row={row} />
                      </SwipeRow>
                    )
                  })}
                  </AnimatePresence>
                </div>
              </section>
            )
          })}
      </div>

      <Btn className="btn btn-secondary btn-block add-own" onClick={addOwn}>
        <IconPlus size={18} /> Add your own workout
      </Btn>

      <WorkoutSheet open={!!preview} onClose={closePreview} source={previewSource} startInEdit={!!preview?.fresh} />
      {confirmSheet}
      <DeleteCustomSheet workout={deleting} onClose={() => setDeleting(null)} />
    </Screen>
  )
}


/** `base`, or `base 2`, `base 3`… — the first that none of your workouts is called */
function freeTitle(base: string) {
  const taken = new Set((getState().custom ?? []).map((c) => c.title))
  let title = base
  for (let n = 2; taken.has(title); n++) title = `${base} ${n}`
  return title
}
