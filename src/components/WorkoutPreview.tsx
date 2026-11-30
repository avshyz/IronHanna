import { estimateMinutes, metaFor, prettyName, PROGRAMS, youtubeUrl, type ProgramId } from '../data'
import { openExternal } from '../lib/format'
import { haptic } from '../lib/haptics'
import { EquipIcon, IconPlay, IconYouTube } from './Icons'
import { Btn, Sheet } from './UI'

/** Read-only look at a workout's exercises before starting it. */
export function WorkoutPreviewSheet({
  target,
  week,
  onClose,
  onStart,
}: {
  target: { program: ProgramId; day: number; again?: boolean } | null
  week: number
  onClose: () => void
  onStart: (program: ProgramId, day: number) => void
}) {
  const w = target ? PROGRAMS[target.program].weeks[week - 1][target.day] : null
  return (
    <Sheet open={!!target} onClose={onClose}>
      {target && w && (
        <>
          <div className="sheet-title">{w.title}</div>
          <div className="footnote" style={{ margin: '2px 4px 0' }}>
            {PROGRAMS[target.program].name} · Week {week} · {w.exercises.length} exercises · ~{estimateMinutes(w)} min
          </div>

          <div className="list" style={{ ['--sep-inset' as string]: '58px', marginTop: 16 }}>
            {w.exercises.map((ex, i) => {
              const meta = metaFor(ex.name)
              const amount = ex.unit === 'sec' ? `${ex.reps}s hold` : `${ex.reps} reps${meta.perSide ? ' / side' : ''}`
              return (
                <div key={i} className="cell" style={{ paddingRight: 12 }}>
                  <span className="cell-icon">
                    <EquipIcon type={meta.equip} size={20} />
                  </span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="cell-title" style={{ fontSize: 16 }}>
                      {prettyName(ex.name)}
                    </div>
                    <div className="cell-sub">
                      {ex.sets} × {amount} · {ex.rest[0]}–{ex.rest[1]} min rest
                    </div>
                  </div>
                  <a
                    className="yt-btn"
                    style={{ width: 36, height: 36, background: 'var(--surface-3)' }}
                    href={youtubeUrl(ex.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      haptic('tap')
                      openExternal(e, youtubeUrl(ex.name))
                    }}
                    aria-label={`Watch how to do ${prettyName(ex.name)} on YouTube`}
                  >
                    <IconYouTube size={18} />
                  </a>
                </div>
              )
            })}
          </div>

          <Btn
            className="btn btn-primary btn-block"
            style={{ marginTop: 20 }}
            onClick={() => {
              onClose()
              onStart(target.program, target.day)
            }}
          >
            <IconPlay size={14} /> {target.again ? 'Do it again' : `Start ${w.title}`}
          </Btn>
        </>
      )}
    </Sheet>
  )
}
