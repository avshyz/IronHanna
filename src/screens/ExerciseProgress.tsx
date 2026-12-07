import { AnimatePresence, motion } from 'framer-motion'
import { useMemo, useState } from 'react'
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
import { liftsFrom } from '../sync/engine'

export function ExerciseProgress({ nav, program, exercise }: { nav: Nav; program: ProgramId; exercise: string }) {
  const history = useStore((s) => s.history)
  const unit = useStore((s) => s.unit)
  const meta = metaFor(exercise)
  const [pendingDelete, setPendingDelete] = useState<LogEntry | null>(null)
  // the phone keeps 12 weeks of lifts; older ones are the server's (as last fetched, offline)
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
  const last = ws[ws.length - 1]
  const first = ws[0]
  const best = ws.length ? Math.max(...ws) : null
  const delta = last != null && first != null ? last - first : 0
  const lowerIsBetter = meta.weightLabel === 'Assist'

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
            <div className="footnote">{meta.weightLabel === 'Assist' ? 'Current assist' : 'Current weight'}</div>
            <motion.div className="num" style={{ fontSize: 48, lineHeight: 1.05 }} initial={{ opacity: 0, transform: tf(0, 8, 1, 0) }} animate={{ opacity: 1, transform: tf(0, 0, 1, 0) }}>
              {fmtWeight(last)}
              <span style={{ fontSize: 20, color: 'var(--muted)', marginLeft: 4 }}>{unit}</span>
            </motion.div>
          </div>
          <div style={{ textAlign: 'right' }}>
            {delta !== 0 && (
              <div className={(delta > 0) !== lowerIsBetter ? 'delta-up' : 'delta-down'} style={{ fontWeight: 700, fontSize: 17 }}>
                {delta > 0 ? '▲ +' : '▼ '}
                {fmtWeight(delta)} {unit}
              </div>
            )}
            <div className="footnote">{best != null && !lowerIsBetter ? `Best ${fmtWeight(best)} ${unit}` : `${entries.length} sessions`}</div>
          </div>
        </div>

        <div style={{ marginTop: 16 }}>
          {weighted.length ? (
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
                    · {fmtDate(e.t)} · W{e.week}{multiPath ? ` · ${routineName(e.program)}` : ''}
                  </>
                ),
              }))}
            />
          ) : (
            <div className="footnote center" style={{ padding: '32px 0' }}>
              No weights logged — set a weight during the workout to see a graph.
            </div>
          )}
        </div>
      </div>
      <div className="list-footer">Weight used each session. Touch and drag the graph to inspect.</div>

      <AnimatePresence initial={false}>
        {missing && (
          <Collapse key="older-offline">
            <div className="footnote older-offline">Lifts before {fmtDate(liftsFrom())} show when you’re online.</div>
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
