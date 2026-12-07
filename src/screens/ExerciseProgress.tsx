import { AnimatePresence, motion } from 'framer-motion'
import { useMemo, useState, type ReactNode } from 'react'
import type { Nav } from '../App'
import { metaFor, prettyName, routineName, type ProgramId } from '../data'
import { LineChart } from '../components/Charts'
import { EquipIcon } from '../components/Icons'
import { Collapse, Screen } from '../components/UI'
import { ConfirmSheet } from '../components/ConfirmSheet'
import { SwipeRow } from '../components/SwipeRow'
import { actions, useStore, type LogEntry } from '../store'
import { sfx } from '../lib/sound'
import { fmtDate, fmtWeight } from '../lib/format'
import { liftWeight } from '../lib/units'
import { tf } from '../lib/motion'
import { forgetOlderLift, useOlderLifts } from '../sync/run'

export function ExerciseProgress({ nav, program, exercise }: { nav: Nav; program: ProgramId; exercise: string }) {
  const history = useStore((s) => s.history)
  const unit = useStore((s) => s.unit)
  const meta = metaFor(exercise)
  const [pendingDelete, setPendingDelete] = useState<LogEntry | null>(null)
  // the phone keeps each exercise's last 10 lifts; older ones are the server's (as last fetched, offline)
  const older = useOlderLifts(exercise)
  // all routines: switching path midway shouldn't reset a lift's graph
  const mine = useMemo(() => history.filter((h) => h.ex === exercise), [history, exercise])
  const entries = useMemo(() => {
    const here = new Set(mine.map((h) => h.t))
    return [...(older.lifts ?? []).filter((l) => !here.has(l.t)), ...mine].sort((a, b) => a.t - b.t)
  }, [mine, older.lifts])
  const removeEntry = (e: LogEntry) => {
    sfx.skip()
    if (mine.includes(e)) actions.deleteEntry(e)
    else forgetOlderLift(e)
  }
  // offline, with nothing fetched: the lifts from before the window can't be shown
  const missing = older.offline && older.lifts == null
  const multiPath = new Set(entries.map((e) => e.program)).size > 1
  // (kept in kg: shown in your unit)
  const shown = (e: LogEntry) => (e.weight == null ? null : liftWeight(e.weight, unit))
  const weighted = entries.filter((e) => e.weight != null)
  const ws = weighted.map((e) => shown(e)!)
  // reps (or seconds, for a hold): a graph of their own when they've changed, and the headline when there's no weight
  const repWord = entries[entries.length - 1]?.unit === 'sec' ? 's' : 'reps'
  const reps = entries.map((e) => e.reps)
  const showWeight = weighted.length > 0
  const showReps = new Set(reps).size > 1
  const values = showWeight ? ws : reps
  const last = values[values.length - 1]
  const first = values[0]
  const best = values.length ? Math.max(...values) : null
  const delta = last != null && first != null ? last - first : 0
  const lowerIsBetter = showWeight && meta.weightLabel === 'Assist'
  const headUnit = showWeight ? unit : repWord
  const sessionInfo = (e: LogEntry) => `${fmtDate(e.t)} · W${e.week}${multiPath ? ` · ${routineName(e.program)}` : ''}`
  const amount = (e: LogEntry) => `${e.sets} × ${e.reps}${e.unit === 'sec' ? 's' : ''}`

  return (
    <Screen title={prettyName(exercise)} back={{ label: 'Progress', onClick: nav.back }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '2px 0 18px' }}>
        <div style={{ width: 60, height: 60, borderRadius: 16, background: 'var(--surface)', color: 'var(--accent)', display: 'grid', placeItems: 'center', flex: 'none' }}>
          <EquipIcon type={meta.equip} size={40} />
        </div>
        <div style={{ minWidth: 0 }}>
          <h1 className="display h2">{prettyName(exercise)}</h1>
          <div className="footnote" style={{ marginTop: 2 }}>
            {multiPath ? 'All routines' : routineName(entries[0]?.program ?? program)} · {meta.muscles.join(', ')}
          </div>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div className="footnote">{!showWeight ? (repWord === 's' ? 'Current hold' : 'Current reps') : meta.weightLabel === 'Assist' ? 'Current assist' : 'Current weight'}</div>
            <motion.div className="num" style={{ fontSize: 48, lineHeight: 1.05 }} initial={{ opacity: 0, transform: tf(0, 8, 1, 0) }} animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}>
              {fmtWeight(last)}
              <span style={{ fontSize: 20, color: 'var(--muted)', marginLeft: 4 }}>{headUnit}</span>
            </motion.div>
          </div>
          <div style={{ textAlign: 'right' }}>
            {delta !== 0 && (
              <div className={(delta > 0) !== lowerIsBetter ? 'delta-up' : 'delta-down'} style={{ fontWeight: 700, fontSize: 17 }}>
                {delta > 0 ? '▲ +' : '▼ '}
                {fmtWeight(delta)} {headUnit}
              </div>
            )}
            <div className="footnote">{best != null && !lowerIsBetter ? `Best ${fmtWeight(best)} ${headUnit}` : `${entries.length} session${entries.length === 1 ? '' : 's'}`}</div>
          </div>
        </div>

        {/* a graph for each measure that tells you something: weight when one's been set, reps when they've changed */}
        <AnimatePresence initial={false}>
          {showWeight && (
            <Collapse key="weight">
              <ChartBlock title={meta.weightLabel === 'Assist' ? 'Assist' : 'Weight'}>
                <LineChart
                  unit={unit}
                  points={weighted.map((e) => ({
                    y: shown(e)!,
                    label: fmtDate(e.t),
                    tip: (
                      <>
                        <b>
                          {fmtWeight(shown(e))} {unit}
                        </b>{' '}
                        · {sessionInfo(e)}
                      </>
                    ),
                  }))}
                />
              </ChartBlock>
            </Collapse>
          )}
          {showReps && (
            <Collapse key="reps">
              <ChartBlock title={repWord === 's' ? 'Hold' : 'Reps'}>
                <LineChart
                  unit={repWord}
                  points={entries.map((e) => ({
                    y: e.reps,
                    label: fmtDate(e.t),
                    tip: (
                      <>
                        <b>{amount(e)}</b> · {sessionInfo(e)}
                      </>
                    ),
                  }))}
                />
              </ChartBlock>
            </Collapse>
          )}
          {!showWeight && !showReps && (
            <Collapse key="none">
              <div className="footnote center" style={{ padding: '32px 0 16px' }}>
                {entries.length > 1
                  ? 'Same reps every session. Set a weight or change the reps to see a graph.'
                  : entries.length
                    ? 'One session so far: the graph starts with your next one.'
                    : 'Nothing logged yet.'}
              </div>
            </Collapse>
          )}
        </AnimatePresence>
      </div>
      <div className="list-footer">Each session's {showWeight && showReps ? 'weight and reps' : showWeight ? 'weight' : 'reps'}. Touch and drag a graph to inspect.</div>

      <AnimatePresence initial={false}>
        {missing && (
          <Collapse key="older-offline">
            <div className="footnote older-offline">Older lifts show when you’re online.</div>
          </Collapse>
        )}
      </AnimatePresence>
      <div className="list-header">History</div>
      <div className="list">
        <AnimatePresence initial={false}>
          {[...entries].reverse().map((e) => (
            <SwipeRow key={`${e.t}-${e.ex}`} onDelete={() => setPendingDelete(e)} onTap={() => setPendingDelete(e)}>
              <div className="cell">
                <div className="grow">
                  <div className="cell-title" style={{ fontSize: 16 }}>
                    {fmtDate(e.t)} <span className="muted">· Week {e.week}{multiPath ? ` · ${routineName(e.program)}` : ''}</span>
                  </div>
                  <div className="cell-sub">
                    {e.sets} sets × {e.reps}
                    {e.unit === 'sec' ? 's' : ' reps'}
                  </div>
                </div>
                <div className="cell-value num" style={{ color: 'var(--text)' }}>
                  {e.weight != null ? `${fmtWeight(shown(e))} ${unit}` : '—'}
                </div>
              </div>
            </SwipeRow>
          ))}
        </AnimatePresence>
      </div>
      <div className="list-footer">Swipe left (or tap) to delete a wrong entry.</div>

      <ConfirmSheet
        open={pendingDelete != null}
        onClose={() => setPendingDelete(null)}
        title="Delete this entry?"
        message={`${
          pendingDelete ? `${prettyName(pendingDelete.ex)} · ${fmtDate(pendingDelete.t)} · ${pendingDelete.weight != null ? `${fmtWeight(shown(pendingDelete))} ${unit}` : 'no weight'}. ` : ''
        }This can’t be undone.`}
        confirmLabel="Delete Entry"
        onConfirm={() => {
          if (pendingDelete) removeEntry(pendingDelete)
          setPendingDelete(null)
        }}
      />

    </Screen>
  )
}

/** one of the exercise's graphs, under a small title */
function ChartBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ paddingTop: 16 }}>
      <div className="footnote" style={{ marginBottom: 4 }}>{title}</div>
      {children}
    </div>
  )
}
