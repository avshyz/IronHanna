import { AnimatePresence, motion } from 'framer-motion'
import { useMemo, useState } from 'react'
import type { Nav } from '../App'
import { metaFor, prettyName, PROGRAMS, youtubeUrl, type ProgramId } from '../data'
import { LineChart } from '../components/Charts'
import { EquipIcon, IconYouTube } from '../components/Icons'
import { Btn, Screen, Sheet } from '../components/UI'
import { SwipeRow } from '../components/SwipeRow'
import { actions, useStore, type LogEntry } from '../store'
import { sfx } from '../lib/sound'
import { fmtDate, fmtWeight, openExternal } from '../lib/format'

export function ExerciseProgress({ nav, program, exercise }: { nav: Nav; program: ProgramId; exercise: string }) {
  const history = useStore((s) => s.history)
  const unit = useStore((s) => s.unit)
  const meta = metaFor(exercise)
  const [pendingDelete, setPendingDelete] = useState<LogEntry | null>(null)
  const removeEntry = (e: LogEntry) => {
    sfx.skip()
    actions.deleteEntry(e)
  }
  // all routines: switching path midway shouldn't reset a lift's graph
  const entries = useMemo(() => history.filter((h) => h.ex === exercise), [history, exercise])
  const multiPath = new Set(entries.map((e) => e.program)).size > 1
  const weighted = entries.filter((e) => e.weight != null)
  const ws = weighted.map((e) => e.weight as number)
  const last = ws[ws.length - 1]
  const first = ws[0]
  const best = ws.length ? Math.max(...ws) : null
  const delta = last != null && first != null ? last - first : 0
  const lowerIsBetter = meta.weightLabel === 'Assist'

  return (
    <Screen title={prettyName(exercise)} back={{ label: 'Progress', onClick: nav.back }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '6px 2px 18px' }}>
        <div style={{ width: 60, height: 60, borderRadius: 16, background: 'var(--surface)', color: 'var(--accent)', display: 'grid', placeItems: 'center', flex: 'none' }}>
          <EquipIcon type={meta.equip} size={40} />
        </div>
        <div style={{ minWidth: 0 }}>
          <h1 className="display h2">{prettyName(exercise)}</h1>
          <div className="footnote" style={{ marginTop: 2 }}>
            {multiPath ? 'All routines' : PROGRAMS[entries[0]?.program ?? program].name} · {meta.muscles.join(', ')}
          </div>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div className="footnote">{meta.weightLabel === 'Assist' ? 'Current assist' : 'Current weight'}</div>
            <motion.div className="num" style={{ fontSize: 48, lineHeight: 1.05 }} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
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
                y: e.weight as number,
                label: fmtDate(e.t),
                tip: (
                  <>
                    <b>
                      {fmtWeight(e.weight)} {unit}
                    </b>{' '}
                    · {fmtDate(e.t)} · W{e.week}{multiPath ? ` · ${PROGRAMS[e.program].name}` : ''}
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

      <div className="list-header">History</div>
      <div className="list">
        <AnimatePresence initial={false}>
          {[...entries].reverse().map((e) => (
            <SwipeRow key={`${e.t}-${e.ex}`} onDelete={() => removeEntry(e)} onTap={() => setPendingDelete(e)}>
              <div className="cell">
                <div className="grow">
                  <div className="cell-title" style={{ fontSize: 16 }}>
                    {fmtDate(e.t)} <span className="muted">· Week {e.week}{multiPath ? ` · ${PROGRAMS[e.program].name}` : ''}</span>
                  </div>
                  <div className="cell-sub">
                    {e.sets} sets × {e.reps}
                    {e.unit === 'sec' ? 's' : ' reps'}
                  </div>
                </div>
                <div className="cell-value num" style={{ color: 'var(--text)' }}>
                  {e.weight != null ? `${fmtWeight(e.weight)} ${unit}` : '—'}
                </div>
              </div>
            </SwipeRow>
          ))}
        </AnimatePresence>
      </div>
      <div className="list-footer">Swipe left (or tap) to delete a wrong entry.</div>

      <Sheet open={pendingDelete != null} onClose={() => setPendingDelete(null)}>
        <div className="stack gap-8">
          <div className="list center" style={{ padding: 16 }}>
            <div style={{ fontSize: 17, fontWeight: 600 }}>Delete this entry?</div>
            <div className="footnote" style={{ marginTop: 6, fontSize: 14 }}>
              {pendingDelete
                ? `${prettyName(pendingDelete.ex)} · ${fmtDate(pendingDelete.t)} · ${pendingDelete.weight != null ? `${fmtWeight(pendingDelete.weight)} ${unit}` : 'no weight'}. `
                : ''}
              This can’t be undone.
            </div>
          </div>
          <Btn
            className="btn btn-danger btn-block"
            hapticKind="warning"
            onClick={() => {
              if (pendingDelete) removeEntry(pendingDelete)
              setPendingDelete(null)
            }}
          >
            Delete Entry
          </Btn>
          <Btn className="btn btn-secondary btn-block" onClick={() => setPendingDelete(null)}>
            Cancel
          </Btn>
        </div>
      </Sheet>

      <a
        className="btn btn-secondary btn-block"
        style={{ marginTop: 24 }}
        href={youtubeUrl(exercise)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => openExternal(e, youtubeUrl(exercise))}
      >
        <IconYouTube /> Watch how to do it
      </a>
    </Screen>
  )
}
