import { AnimatePresence, motion } from 'framer-motion'
import { useMemo, useState } from 'react'
import type { Nav } from '../App'
import { metaFor, prettyName, PROGRAMS, routineName, type ProgramId, type RoutineId } from '../data'
import { Sparkline } from '../components/Charts'
import { dayStart, Heatmap } from '../components/Heatmap'
import { EquipIcon, IconChevron } from '../components/Icons'
import { Collapse, MorphHeight, Screen } from '../components/UI'
import { DeleteWorkoutSheet } from '../components/ConfirmSheet'
import { ChipTabs } from '../components/ChipTabs'
import { SwipeRow } from '../components/SwipeRow'
import { getState, lastProgram, pinKey, plannedWorkout, programWorkout, routineKey, useStore, useSyncMeta, useWorkoutDays, weeklyGoal, type SessionLog } from '../store'
import { easeOut, moveUI, tf } from '../lib/motion'
import { fmtDay, fmtDuration, fmtWeight } from '../lib/format'
import { liftWeight } from '../lib/units'
import { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'
import { useOlderStats, useWorkoutsOn } from '../sync/run'

export function Progress({ nav, program: initial, group: groupProp }: { nav: Nav; program: ProgramId; group?: string }) {
  // local state for instant switching; mirrored into the route so it survives drilling into an exercise and back
  const [group, setGroupState] = useState<string | undefined>(groupProp)
  const setGroup = (g: string) => {
    setGroupState(g)
    nav.replace({ name: 'progress', program: initial, group: g })
  }
  const [showUnlogged, setShowUnlogged] = useState(false)
  const pins = useStore((s) => s.pins ?? {})
  const history = useStore((s) => s.history)
  const sessions = useStore((s) => s.sessions)
  const goal = useStore(weeklyGoal)
  const unit = useStore((s) => s.unit)
  const currentWeek = useStore((s) => s.week)
  // the path you're on — none: just your own workouts
  const path = useStore(lastProgram)
  const custom = useStore((s) => s.custom)
  const [pendingDelete, setPendingDelete] = useState<SessionLog | null>(null)

  // the heatmap: the dates of a year's workouts (the phone's logs, and the server's)
  const days = useWorkoutDays()
  // the day picked on the heatmap: its workouts show under it (gone once the last of them is deleted)
  const [day, setDay] = useState<number | null>(null)
  const lit = day != null && days.some((t) => dayStart(t) === day)
  const here = useMemo(() => (day == null ? [] : sessions.filter((s) => dayStart(s.t) === day).sort((a, b) => b.t - a.t)), [sessions, day])
  // an older day's, whose logs the phone doesn't keep: from the server
  const fetched = useWorkoutsOn(day, lit && !here.length)
  const daySessions = here.length ? here : (fetched.logs ?? [])
  const showDay = lit

  // exercises grouped by workout: this week's on your path, then the ones you built (pinned swaps shown as what
  // you actually do); anything logged that isn't in one of them lands in Misc
  const routines = useStore((st) => st.routines)
  // the workouts: this week's on your path, then the ones you built — each with its exercises as you do them
  const planned = useMemo(() => {
    const workouts: { routine: RoutineId; day: number; title: string }[] = [
      ...(path ? PROGRAMS[path].weeks[(currentWeek ?? 1) - 1].map((d, day) => ({ routine: path as RoutineId, day, title: d.title })) : []),
      ...(custom ?? []).filter((c) => c.exercises.length).map((c) => ({ routine: 'custom' as const, day: c.id, title: c.title })),
    ]
    return workouts.map(({ routine, day, title }) => ({
      id: routineKey(routine, day),
      title,
      // as you do it: your additions and order, then pinned swaps
      names: plannedWorkout(routine, currentWeek ?? 1, day, getState()).exercises.map((e) => pins[pinKey(routine, day, e.name)] ?? e.name),
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, currentWeek, pins, routines, custom])
  // the phone keeps each exercise's last 10 lifts: older ones are summed up by the server (an exercise it holds none of
  // is known by its best)
  const bests = useSyncMeta((m) => m.bests)
  const known = useMemo(() => {
    const all = new Set(planned.flatMap((w) => w.names))
    history.forEach((h) => all.add(h.ex))
    Object.keys(bests ?? {}).forEach((ex) => all.add(ex))
    return [...all]
  }, [planned, history, bests])
  const olderStats = useOlderStats(known)
  const groups = useMemo(() => {
    const row = (name: string) => {
      const entries = history.filter((h) => h.ex === name)
      const older = olderStats.stats[name]
      // (kept in kg: shown in your unit)
      const ws = entries.filter((e) => e.weight != null).map((e) => liftWeight(e.weight!, unit))
      const first = older?.first ? liftWeight(older.first.weight, unit) : ws[0]
      const last = ws.length ? ws[ws.length - 1] : older?.last ? liftWeight(older.last.weight, unit) : undefined
      // (the server's are those before the phone's oldest)
      const count = (older?.count ?? 0) + entries.length
      // no weight ever set (pull-ups, crunches): its reps instead (seconds, for a hold)
      const reps = entries.map((e) => e.reps)
      const repWord = entries[entries.length - 1]?.unit === 'sec' ? 's' : 'reps'
      return { name, count, ws, last, first, reps, repWord, lifted: count > 0 || bests?.[name] != null }
    }
    const inWorkouts = new Set(planned.flatMap((w) => w.names))
    const list = planned.map(({ id, title, names }) => ({ id, title, rows: names.map(row) }))
    const misc = known.filter((ex) => !inWorkouts.has(ex))
    if (misc.length) list.push({ id: 'misc', title: 'Misc', rows: misc.map(row) })
    return list
  }, [history, planned, known, bests, olderStats.stats, unit])
  const titles = useMemo(() => Object.fromEntries(groups.map((g) => [g.id, g.title])), [groups])
  const active = groups.find((g) => g.id === group) ?? groups[0]
  const logged = active ? active.rows.filter((r) => r.lifted) : []
  const unlogged = active ? active.rows.filter((r) => !r.lifted) : []
  // offline, with some exercises' older lifts not fetched: their totals are only the phone's
  const partial = olderStats.offline && active?.rows.some((r) => !olderStats.stats[r.name])

  return (
    <Screen title="Progress" large back={{ label: 'Back', onClick: nav.back }}>
      <Heatmap days={days} goal={goal} selected={showDay ? day : null} onPick={setDay} />

      {/* the day picked: its workouts (swipe or tap one to delete a faulty log) */}
      <AnimatePresence initial={false}>
        {showDay && (
          <Collapse key="day">
            <MorphHeight>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={day}
                  // (flow-root: the header's and footer's margins stay inside, where MorphHeight measures)
                  style={{ display: 'flow-root' }}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { duration: 0.16, ease: easeOut } }}
                  exit={{ opacity: 0, transition: { duration: 0.08 } }}
                >
                  <div className="list-header">{fmtDay(day!)}</div>
                  {/* an older day's, not here yet: from the server (offline: later) */}
                  {!daySessions.length && (
                    <div className="card footnote day-pending">{fetched.offline ? 'This day’s workouts show when you’re online.' : 'Loading…'}</div>
                  )}
                  <div className="list">
                    <AnimatePresence initial={false}>
                      {daySessions.map((log) => {
                        const w = programWorkout(log)
                        return (
                          <SwipeRow key={`${log.t}-${log.day}`} onDelete={() => setPendingDelete(log)} onTap={() => setPendingDelete(log)}>
                            <div className="cell">
                              <div className="grow" style={{ minWidth: 0 }}>
                                <div className="cell-title" style={{ fontSize: 16 }}>
                                  {w.title}
                                  {log.program !== path && <span className="footnote"> · {routineName(log.program)}</span>}
                                </div>
                                <div className="cell-sub">
                                  Week {log.week}
                                  {log.skipped > 0 && <span style={{ color: 'var(--skip)' }}> · {log.skipped} skipped</span>}
                                </div>
                              </div>
                              <span className="cell-value" style={{ fontSize: 15 }}>
                                {fmtDuration(log.durationSec)}
                              </span>
                            </div>
                          </SwipeRow>
                        )
                      })}
                    </AnimatePresence>
                  </div>
                  <div className="list-footer">Swipe left (or tap) to delete a faulty log. Its lifts are removed from the graphs too.</div>
                </motion.div>
              </AnimatePresence>
            </MorphHeight>
          </Collapse>
        )}
      </AnimatePresence>

      <div className="list-header">Exercises</div>
      {/* one chip per workout: this week's on your path, then the ones you built, plus Misc for lifts outside them */}
      <ChipTabs
        ids={groups.map((g) => g.id)}
        labelOf={(id) => titles[id] ?? id}
        active={active?.id}
        style={{ marginTop: 0 }}
        label="Workout"
        onPick={(id) => {
          haptic('select')
          sfx.select()
          setGroup(id)
          setShowUnlogged(false)
        }}
      />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={active?.id ?? 'none'} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.16 } }} exit={{ opacity: 0, transition: { duration: 0.08 } }}>
          {logged.length === 0 ? (
            <div className="card center" style={{ padding: '24px 20px', marginTop: 12 }}>
              <div style={{ fontWeight: 600 }}>Nothing logged yet</div>
              <div className="footnote" style={{ marginTop: 6 }}>
                Finish an exercise with a weight set and it shows up here with a graph.
              </div>
            </div>
          ) : (
            <div className="list" style={{ ['--sep-inset' as string]: '58px', marginTop: 12 }}>
              {logged.map((r) => (
                <ExerciseCell key={r.name} r={r} unit={unit} onClick={() => nav.go({ name: 'exercise', program: path ?? initial, exercise: r.name })} />
              ))}
            </div>
          )}

          <AnimatePresence initial={false}>
            {partial && (
              <Collapse key="older-offline">
                <div className="list-footer">Older lifts count when you’re online.</div>
              </Collapse>
            )}
          </AnimatePresence>

          {unlogged.length > 0 && (
            <>
              <button
                className="disclosure"
                aria-expanded={showUnlogged}
                onClick={() => {
                  haptic('select')
                  sfx.select()
                  setShowUnlogged((v) => !v)
                }}
              >
                <span>Not logged yet · {unlogged.length}</span>
                <motion.span animate={{ transform: tf(0, 0, 1, showUnlogged ? 90 : 0) }} transition={moveUI} style={{ display: 'grid' }}>
                  <IconChevron size={16} />
                </motion.span>
              </button>
              <AnimatePresence initial={false}>
                {showUnlogged && (
                  <Collapse key="unlogged">
                    <div className="list" style={{ ['--sep-inset' as string]: '58px', marginTop: 8 }}>
                      {unlogged.map((r) => (
                        <div key={r.name} className="cell" style={{ opacity: 0.55 }}>
                          <span className="cell-icon">
                            <EquipIcon type={metaFor(r.name).equip} size={22} />
                          </span>
                          <div className="grow cell-title" style={{ fontSize: 16 }}>
                            {prettyName(r.name)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Collapse>
                )}
              </AnimatePresence>
            </>
          )}
        </motion.div>
      </AnimatePresence>
      <DeleteWorkoutSheet log={pendingDelete} onClose={() => setPendingDelete(null)} />
    </Screen>
  )
}

function ExerciseCell({
  r,
  unit,
  onClick,
}: {
  r: { name: string; count: number; ws: number[]; last?: number; first?: number; reps: number[]; repWord: string }
  unit: string
  onClick: () => void
}) {
  const byReps = r.last == null && r.reps.length > 0
  const last = byReps ? r.reps[r.reps.length - 1] : r.last
  const first = byReps ? r.reps[0] : r.first
  const delta = last != null && first != null ? last - first : 0
  // reps that never changed draw no line
  const trend = byReps ? (new Set(r.reps).size > 1 ? r.reps : []) : r.ws
  return (
    <button
      className="cell"
      onClick={() => {
        haptic('tap')
        onClick()
      }}
    >
      <span className="cell-icon">
        <EquipIcon type={metaFor(r.name).equip} size={22} />
      </span>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="cell-title" style={{ fontSize: 16, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {prettyName(r.name)}
        </div>
        <div className="cell-sub">
          {last != null ? `${fmtWeight(last)} ${byReps ? r.repWord : unit}` : 'No weight'} · {r.count} session{r.count === 1 ? '' : 's'}
          {delta !== 0 && (
            <span className={delta > 0 ? 'delta-up' : 'delta-down'}>
              {' '}
              · {delta > 0 ? '+' : ''}
              {fmtWeight(delta)}
            </span>
          )}
        </div>
      </div>
      <Sparkline values={trend} />
      <span className="cell-chevron">
        <IconChevron size={16} />
      </span>
    </button>
  )
}

/**
 * Scrollable chip tabs. One lime pill sits behind all the chips (above their backgrounds, below their
 * labels) and slides to the chosen chip: transform for the move (compositor) + a native CSS width
 * transition — no per-frame JS, unlike a layoutId animation.
 */
