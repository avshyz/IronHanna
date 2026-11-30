import { AnimatePresence, motion } from 'framer-motion'
import { useMemo, useState } from 'react'
import type { Nav } from '../App'
import { metaFor, prettyName, PROGRAM_IDS, PROGRAMS, TOTAL_WEEKS, type ProgramId } from '../data'
import { BarChart, Sparkline } from '../components/Charts'
import { EquipIcon, IconChevron } from '../components/Icons'
import { Btn, Screen, Sheet } from '../components/UI'
import { SwipeRow } from '../components/SwipeRow'
import { Segmented } from './Home'
import { actions, lastProgram, useStore, type SessionLog } from '../store'
import { fmtDate, fmtDuration, fmtWeight } from '../lib/format'
import { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'

const SHORT: Record<ProgramId, string> = { fullbody: 'Full Body', upperlower: 'Upper/Lower', bodypart: 'Body Part' }

export type ProgressTab = 'workouts' | 'exercises'

export function Progress({ nav, program, tab = 'workouts' }: { nav: Nav; program: ProgramId; tab?: ProgressTab }) {
  // program + tab live in the route so they survive drilling into an exercise and back
  const setProgram = (p: ProgramId) => nav.replace({ name: 'progress', program: p, tab })
  const setTab = (t: ProgressTab) => nav.replace({ name: 'progress', program, tab: t })
  const history = useStore((s) => s.history)
  const sessions = useStore((s) => s.sessions)
  const [pendingDelete, setPendingDelete] = useState<SessionLog | null>(null)
  const programSessions = useMemo(() => sessions.filter((s) => s.program === program).slice().reverse(), [sessions, program])
  const remove = (log: SessionLog) => {
    sfx.skip()
    actions.deleteSession(log)
  }
  const completed = useStore((s) => s.completed[program] ?? {})
  const unit = useStore((s) => s.unit)
  const currentWeek = useStore((s) => s.week)
  const currentProgram = useStore(lastProgram)

  const data = useMemo(() => {
    const p = PROGRAMS[program]
    const ses = sessions.filter((s) => s.program === program)
    // lifts carry across paths: a squat is a squat whichever routine it was logged in
    const hist = history
    const daysPerWeek = p.weeks[0].length
    const weeksDone = Array.from({ length: TOTAL_WEEKS }, (_, i) => (completed[i + 1]?.length ?? 0) >= daysPerWeek).filter(Boolean).length
    // exercises in order of first appearance across the program
    const names: string[] = []
    p.weeks.forEach((w) => w.forEach((d) => d.exercises.forEach((e) => !names.includes(e.name) && names.push(e.name))))
    const rows = names.map((name) => {
      const entries = hist.filter((h) => h.ex === name)
      const ws = entries.filter((e) => e.weight != null).map((e) => e.weight as number)
      return { name, entries, ws, last: ws[ws.length - 1], first: ws[0] }
    })
    rows.sort((a, b) => Number(b.entries.length > 0) - Number(a.entries.length > 0))
    return {
      daysPerWeek,
      weeksDone,
      count: ses.length,
      prs: ses.reduce((a, s) => a + (s.prs?.length ?? 0), 0),
      time: ses.reduce((a, s) => a + s.durationSec, 0),
      rows,
    }
  }, [program, history, sessions, completed])

  const tiles: [string, string][] = [
    ['Workouts', String(data.count)],
    ['Weeks complete', `${data.weeksDone}/${TOTAL_WEEKS}`],
    ['Personal records', String(data.prs)],
    ['Time trained', data.time ? fmtDuration(data.time) : '0 min'],
  ]
  const logged = data.rows.filter((r) => r.entries.length)
  const unlogged = data.rows.filter((r) => !r.entries.length)

  return (
    <Screen title="Progress" large back={{ label: 'Back', onClick: nav.back }}>
      {/* two views: what you did (workouts) and how your lifts are moving (exercises) */}
      <Segmented
        id="ptab"
        options={[
          ['workouts', 'Workouts'],
          ['exercises', 'Exercises'],
        ]}
        value={tab}
        onChange={(v) => setTab(v as ProgressTab)}
      />

      {/* controls stay put; only the data below them crossfades when you switch tab or routine */}
      {tab === 'workouts' && (
        <div style={{ marginTop: 16 }}>
          <PathTimeline sessions={sessions} path={currentProgram} />
        </div>
      )}
      <div style={{ marginTop: tab === 'workouts' ? 0 : 16 }}>
        <Segmented id="prog" options={PROGRAM_IDS.map((id) => [id, SHORT[id]] as [string, string])} value={program} onChange={(v) => setProgram(v as ProgramId)} />
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${tab}-${program}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.18, ease: [0.23, 1, 0.32, 1] } }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
        >

          {tab === 'workouts' ? (
            <>
          <div className="tile-grid" style={{ marginTop: 16 }}>
            {tiles.map(([label, v]) => (
              <div key={label} className="tile">
                <div className="tile-value">{v}</div>
                <div className="tile-label">{label}</div>
              </div>
            ))}
          </div>

          <div className="list-header">Workouts per week</div>
          <div className="card" style={{ padding: '16px 14px 10px' }}>
            <BarChart
              max={data.daysPerWeek}
              highlight={currentProgram === program && currentWeek ? currentWeek - 1 : undefined}
              bars={Array.from({ length: TOTAL_WEEKS }, (_, i) => {
                const v = completed[i + 1]?.length ?? 0
                return {
                  label: `W${i + 1}`,
                  value: v,
                  tip: (
                    <>
                      <b>
                        {v}/{data.daysPerWeek}
                      </b>{' '}
                      in week {i + 1}
                    </>
                  ),
                }
              })}
            />
          </div>
          <div className="list-footer">Out of {data.daysPerWeek} workouts each week. Tap a bar for details.</div>

          <div className="list-header">Workout history</div>
          {programSessions.length === 0 ? (
            <div className="footnote" style={{ margin: '0 16px' }}>
              No {PROGRAMS[program].name} workouts finished yet.
            </div>
          ) : (
            <>
              <div className="list">
                <AnimatePresence initial={false}>
                  {programSessions.map((log) => {
                    const w = PROGRAMS[log.program].weeks[log.week - 1][log.day]
                    return (
                      <SwipeRow key={`${log.t}-${log.day}`} onDelete={() => remove(log)} onTap={() => setPendingDelete(log)}>
                        <div className="cell">
                          <div className="grow" style={{ minWidth: 0 }}>
                            <div className="cell-title" style={{ fontSize: 16 }}>
                              {w.title}
                            </div>
                            <div className="cell-sub">
                              {fmtDate(log.t)} · Week {log.week} · {log.done}/{log.done + log.skipped} done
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
          <div className="list-header">{PROGRAMS[program].name} exercises</div>
          {logged.length === 0 ? (
            <div className="card center" style={{ padding: '28px 20px' }}>
              <div style={{ fontWeight: 600 }}>No lifts logged yet</div>
              <div className="footnote" style={{ marginTop: 6 }}>
                Finish an exercise in a {PROGRAMS[program].name} workout and its weight shows up here with a graph.
              </div>
            </div>
          ) : (
            <div className="list" style={{ ['--sep-inset' as string]: '58px' }}>
              {logged.map((r) => (
                <ExerciseCell key={r.name} r={r} unit={unit} onClick={() => nav.go({ name: 'exercise', program, exercise: r.name })} />
              ))}
            </div>
          )}

          {unlogged.length > 0 && (
            <>
              <div className="list-header">Not logged yet</div>
              <div className="list" style={{ ['--sep-inset' as string]: '58px' }}>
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
            </>
          )}
            </>
          )}
        </motion.div>
      </AnimatePresence>
      <Sheet open={pendingDelete != null} onClose={() => setPendingDelete(null)}>
        <div className="stack gap-8">
          <div className="list center" style={{ padding: 16 }}>
            <div style={{ fontSize: 17, fontWeight: 600 }}>
              Delete {pendingDelete ? PROGRAMS[pendingDelete.program].weeks[pendingDelete.week - 1][pendingDelete.day].title : ''}?
            </div>
            <div className="footnote" style={{ marginTop: 6, fontSize: 14 }}>
              {pendingDelete ? `${fmtDate(pendingDelete.t)} · Week ${pendingDelete.week}. ` : ''}Its lifts are removed from your graphs and the workout is no longer marked done. This
              can’t be undone.
            </div>
          </div>
          <Btn
            className="btn btn-danger btn-block"
            hapticKind="warning"
            onClick={() => {
              if (pendingDelete) remove(pendingDelete)
              setPendingDelete(null)
            }}
          >
            Delete Workout
          </Btn>
          <Btn className="btn btn-secondary btn-block" onClick={() => setPendingDelete(null)}>
            Cancel
          </Btn>
        </div>
      </Sheet>
    </Screen>
  )
}

/** Consecutive runs of workouts in the same routine — shows when (and at which week) you switched paths. */
function PathTimeline({ sessions, path }: { sessions: SessionLog[]; path: ProgramId | null }) {
  const stints: { program: ProgramId; from: number; to: number; count: number; start: number; end: number }[] = []
  for (const s of [...sessions].sort((a, b) => a.t - b.t)) {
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
          const current = i === stints.length - 1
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
  r: { name: string; entries: unknown[]; ws: number[]; last?: number; first?: number }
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
          {r.last != null ? `${fmtWeight(r.last)} ${unit}` : 'No weight'} · {r.entries.length} session{r.entries.length === 1 ? '' : 's'}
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
