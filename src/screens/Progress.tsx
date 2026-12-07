import { AnimatePresence, motion } from 'framer-motion'
import { useMemo, useState } from 'react'
import type { Nav } from '../App'
import { metaFor, prettyName, PROGRAM_IDS, PROGRAMS, routineName, TOTAL_WEEKS, type ProgramId, type RoutineId } from '../data'
import { BarChart, Sparkline } from '../components/Charts'
import { EquipIcon, IconChevron } from '../components/Icons'
import { Collapse, Screen } from '../components/UI'
import { DeleteWorkoutSheet } from '../components/ConfirmSheet'
import { ChipTabs } from '../components/ChipTabs'
import { SwipeRow } from '../components/SwipeRow'
import { Segmented } from './Home'
import { getState, lastProgram, pathDays, pinKey, plannedWorkout, programWorkout, useStore, useSyncMeta, weekDoneCount, type SessionLog } from '../store'
import { easeOut, moveUI, tf } from '../lib/motion'
import { fmtDate, fmtDuration, fmtWeight } from '../lib/format'
import { liftWeight } from '../lib/units'
import { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'
import { useOlderStats } from '../sync/run'
import { liftsFrom } from '../sync/engine'

export type ProgressTab = 'workouts' | 'exercises'

export function Progress({ nav, program: initial, tab: tabProp = 'workouts', group: groupProp }: { nav: Nav; program: ProgramId; tab?: ProgressTab; group?: string }) {
  // local state for instant switching; mirrored into the route so it survives drilling into an exercise and back
  const [tab, setTabState] = useState<ProgressTab>(tabProp)
  const [group, setGroupState] = useState<string | undefined>(groupProp)
  const setTab = (t: ProgressTab) => {
    setTabState(t)
    nav.replace({ name: 'progress', program: initial, tab: t, group })
  }
  const setGroup = (g: string) => {
    setGroupState(g)
    nav.replace({ name: 'progress', program: initial, tab, group: g })
  }
  const [showUnlogged, setShowUnlogged] = useState(false)
  const pins = useStore((s) => s.pins ?? {})
  const history = useStore((s) => s.history)
  const sessions = useStore((s) => s.sessions)
  const completedAll = useStore((s) => s.completed)
  const unit = useStore((s) => s.unit)
  const currentWeek = useStore((s) => s.week)
  // the path you're on — none: your own workouts
  const path = useStore(lastProgram)
  const custom = useStore((s) => s.custom)
  const [pendingDelete, setPendingDelete] = useState<SessionLog | null>(null)

  // every workout logged that week counts, doing one twice included (like the week ring)
  const cycleStart = useStore((s) => s.cycleStart ?? {})
  const perWeek = Array.from({ length: TOTAL_WEEKS }, (_, i) =>
    PROGRAM_IDS.reduce((n, p) => n + weekDoneCount({ completed: completedAll, sessions, cycleStart }, p, i + 1), 0),
  )
  // one view across routines: the target per week is the routine you're on now (none: the chart's own top)
  const perWeekMax = path ? pathDays(path) : Math.max(1, ...perWeek)
  const allSessions = useMemo(() => sessions.slice().sort((a, b) => b.t - a.t), [sessions])

  // exercises grouped by this week's workouts on your path (pinned swaps shown as what you actually do);
  // anything logged that isn't in one of them lands in Misc
  const routines = useStore((st) => st.routines)
  // the exercises in this week's workouts, as you do them
  const planned = useMemo(() => {
    // this week's workouts on your path — with none, the workouts you built
    const workouts: { routine: RoutineId; day: number; title: string }[] = path
      ? PROGRAMS[path].weeks[(currentWeek ?? 1) - 1].map((d, day) => ({ routine: path, day, title: d.title }))
      : (custom ?? []).filter((c) => c.exercises.length).map((c) => ({ routine: 'custom' as const, day: c.id, title: c.title }))
    return workouts.map(({ routine, day, title }) => ({
      id: title,
      // as you do it: your additions and order, then pinned swaps
      names: plannedWorkout(routine, currentWeek ?? 1, day, getState()).exercises.map((e) => pins[pinKey(routine, day, e.name)] ?? e.name),
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, currentWeek, pins, routines, custom])
  // the phone keeps 12 weeks of lifts: older ones are summed up by the server (exercises lifted only before then
  // are known by their best)
  const bests = useSyncMeta((m) => m.bests)
  const known = useMemo(() => {
    const all = new Set(planned.flatMap((w) => w.names))
    history.forEach((h) => all.add(h.ex))
    Object.keys(bests ?? {}).forEach((ex) => all.add(ex))
    return [...all]
  }, [planned, history, bests])
  const olderStats = useOlderStats(tab === 'exercises' ? known : [])
  const groups = useMemo(() => {
    const from = liftsFrom()
    const row = (name: string) => {
      const entries = history.filter((h) => h.ex === name)
      const older = olderStats.stats[name]
      // (kept in kg: shown in your unit)
      const ws = entries.filter((e) => e.weight != null).map((e) => liftWeight(e.weight!, unit))
      const first = older?.first ? liftWeight(older.first.weight, unit) : ws[0]
      const last = ws.length ? ws[ws.length - 1] : older?.last ? liftWeight(older.last.weight, unit) : undefined
      // (lifts before the window still on the phone are the server's too: counted once)
      const count = older ? older.count + entries.filter((e) => e.t >= from).length : entries.length
      return { name, count, ws, last, first, lifted: count > 0 || bests?.[name] != null }
    }
    const inWorkouts = new Set(planned.flatMap((w) => w.names))
    const list = planned.map(({ id, names }) => ({ id, rows: names.map(row) }))
    const misc = known.filter((ex) => !inWorkouts.has(ex))
    if (misc.length) list.push({ id: 'Misc', rows: misc.map(row) })
    return list
  }, [history, planned, known, bests, olderStats.stats, unit])
  const active = groups.find((g) => g.id === group) ?? groups[0]
  const logged = active ? active.rows.filter((r) => r.lifted) : []
  const unlogged = active ? active.rows.filter((r) => !r.lifted) : []
  // offline, with some exercises' older lifts not fetched: their totals are only the phone's
  const partial = olderStats.offline && active?.rows.some((r) => !olderStats.stats[r.name])

  return (
    <Screen title="Progress" large back={{ label: 'Back', onClick: nav.back }}>
      <Segmented
        options={[
          ['workouts', 'Workouts'],
          ['exercises', 'Exercises'],
        ]}
        value={tab}
        onChange={(v) => setTab(v as ProgressTab)}
      />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.18, ease: easeOut } }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
        >
          {tab === 'workouts' ? (
            <>
              <div style={{ marginTop: 16 }}>
                <PathTimeline sessions={sessions} path={path} />
              </div>

              <div className="list-header">Workouts per week</div>
              <div className="card" style={{ padding: '16px 14px 10px' }}>
                <BarChart
                  max={perWeekMax}
                  highlight={path && currentWeek ? currentWeek - 1 : undefined}
                  bars={perWeek.map((v, i) => ({
                    label: `W${i + 1}`,
                    value: Math.min(v, perWeekMax),
                    tip: (
                      <>
                        <b>{v}</b> workout{v === 1 ? '' : 's'} in week {i + 1}
                      </>
                    ),
                  }))}
                />
              </div>
              {path && <div className="list-footer">Target: {perWeekMax} a week ({PROGRAMS[path].name}).</div>}

              <div className="list-header">Past workouts</div>
              {allSessions.length === 0 ? (
                <div className="footnote" style={{ margin: '0 16px' }}>
                  No workouts finished yet.
                </div>
              ) : (
                <>
                  <div className="list">
                    <AnimatePresence initial={false}>
                      {allSessions.map((log) => {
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
                                  {fmtDate(log.t)} · Week {log.week}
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
                </>
              )}
            </>
          ) : (
            <>
              {/* one tab per workout this week, plus Misc for lifts outside them */}
              <ChipTabs
                ids={groups.map((g) => g.id)}
                active={active?.id}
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
                        <div className="list-footer">Lifts before {fmtDate(liftsFrom())} count when you’re online.</div>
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
            </>
          )}
        </motion.div>
      </AnimatePresence>
      <DeleteWorkoutSheet log={pendingDelete} onClose={() => setPendingDelete(null)} />
    </Screen>
  )
}

/** Consecutive runs of workouts in the same routine — shows when (and at which week) you switched paths. */
function PathTimeline({ sessions, path }: { sessions: SessionLog[]; path: ProgramId | null }) {
  const stints: { program: ProgramId; from: number; to: number; count: number; start: number; end: number }[] = []
  // (workouts you built aren't a path)
  for (const s of [...sessions].sort((a, b) => a.t - b.t)) {
    if (s.program === 'custom') continue
    const last = stints[stints.length - 1]
    if (last && last.program === s.program) {
      last.from = Math.min(last.from, s.week)
      last.to = Math.max(last.to, s.week)
      last.count++
      last.end = s.t
    } else stints.push({ program: s.program, from: s.week, to: s.week, count: 1, start: s.t, end: s.t })
  }
  // the current path, even before its first workout
  if (path && stints[stints.length - 1]?.program !== path) stints.push({ program: path, from: 0, to: 0, count: 0, start: 0, end: 0 })
  if (!stints.length) return null
  return (
    <div className="card" style={{ marginBottom: 16, padding: '14px 16px' }}>
      <div className="footnote" style={{ textTransform: 'uppercase', marginBottom: 10 }}>
        Your path{stints.length > 1 ? ` · switched ${stints.length - 1}×` : ''}
      </div>
      <div className="stack">
        {stints.map((st, i) => {
          // (with no path, none is current)
          const current = !!path && i === stints.length - 1
          return (
            <div key={i} style={{ display: 'flex', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 12 }}>
                <span style={{ width: 10, height: 10, borderRadius: 99, marginTop: 5, background: current ? 'var(--accent)' : 'var(--surface-3)', boxShadow: current ? '0 0 0 4px var(--accent-soft)' : undefined }} />
                {!current && <span style={{ flex: 1, width: 2, background: 'var(--surface-3)', margin: '4px 0' }} />}
              </div>
              <div style={{ paddingBottom: current ? 0 : 12, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 16 }}>
                  {PROGRAMS[st.program].name}
                  {current && <span className="footnote accent"> · current</span>}
                </div>
                <div className="footnote">
                  {st.count === 0
                    ? 'No workouts yet'
                    : `${st.from === st.to ? `Week ${st.from}` : `Weeks ${st.from}–${st.to}`} · ${st.count} workout${st.count === 1 ? '' : 's'} · ${fmtDate(st.start)}${st.end !== st.start ? `–${fmtDate(st.end)}` : ''}`}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ExerciseCell({
  r,
  unit,
  onClick,
}: {
  r: { name: string; count: number; ws: number[]; last?: number; first?: number }
  unit: string
  onClick: () => void
}) {
  const delta = r.last != null && r.first != null ? r.last - r.first : 0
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
          {r.last != null ? `${fmtWeight(r.last)} ${unit}` : 'No weight'} · {r.count} session{r.count === 1 ? '' : 's'}
          {delta !== 0 && (
            <span className={delta > 0 ? 'delta-up' : 'delta-down'}>
              {' '}
              · {delta > 0 ? '+' : ''}
              {fmtWeight(delta)}
            </span>
          )}
        </div>
      </div>
      <Sparkline values={r.ws} />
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
