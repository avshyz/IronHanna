import { AnimatePresence, motion } from 'framer-motion'
import { useState } from 'react'
import type { Nav } from '../App'
import { estimateMinutes, metaFor, PROGRAMS, prettyName, TOTAL_WEEKS, type Equipment, type ProgramId, type Workout } from '../data'
import { EquipIcon, IconChart, IconCheck, IconChevron, IconClose, IconGear, IconList, IconNext, IconPlay, IconPlus } from '../components/Icons'
import { Btn, Screen, Sheet, spring, Switch } from '../components/UI'
import { actions, lastProgram, useStore, type Session, type SessionLog } from '../store'
import { fmtDay, fmtDuration } from '../lib/format'

/** minutes since the running workout started */
const elapsed = (s: Session | null) => (s ? `${Math.max(0, Math.round((Date.now() - s.startedAt) / 60000))} min` : '')
import { sfx } from '../lib/sound'
import { haptic } from '../lib/haptics'
import { easeInOut, easeOut, stagger } from '../lib/motion'
import { useStartWorkout } from '../lib/useStartWorkout'
import { SwipeRow } from '../components/SwipeRow'
import { WorkoutPreviewSheet } from '../components/WorkoutPreview'

// Home is seen every app open: one quick, staggered fade-up, nothing that loops
const item = (i: number) => ({
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.35, ease: easeOut, delay: stagger(i) },
})

export function Home({ nav }: { nav: Nav }) {
  const program = useStore(lastProgram)
  const week = useStore((s) => s.week)!
  const session = useStore((s) => s.session)
  const completed = useStore((s) => s.completed)
  const sessions = useStore((s) => s.sessions)
  const totalSessions = sessions.length
  const [settings, setSettings] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<SessionLog | null>(null)
  const [preview, setPreview] = useState<{ program: ProgramId; day: number; again?: boolean } | null>(null)
  const { choose, confirmSheet } = useStartWorkout(() => nav.go({ name: 'session' }))

  const days = program ? PROGRAMS[program].weeks[week - 1] : []
  const doneDays = (program && completed[program]?.[week]) || []
  const cycleStart = useStore((s) => s.cycleStart ?? {})
  // only this run of each routine counts (after "Run it again", earlier laps don't fill the list)
  const cycleSessions = sessions.filter((s) => s.t >= (cycleStart[s.program] ?? 0))
  const rows = buildWeekRows(program, week, days, doneDays, cycleSessions, session)
  const weekDone = days.length > 0 && doneDays.length >= days.length
  const programDone = weekDone && week >= TOTAL_WEEKS
  // nudge when a week has dragged on: 7+ days since its first workout and still not finished
  const firstThisWeek = cycleSessions.filter((s) => s.program === program && s.week === week).reduce((m, s) => Math.min(m, s.t), Infinity)
  const daysIn = Number.isFinite(firstThisWeek) ? Math.floor((Date.now() - firstThisWeek) / 86_400_000) : 0
  const staleDays = !weekDone && week < TOTAL_WEEKS && daysIn >= 7 ? daysIn : null
  const sw = session ? PROGRAMS[session.program].weeks[session.week - 1][session.day] : null
  const sDone = session ? session.status.filter((x) => x === 'done').length : 0
  const mins = session ? Math.round((Date.now() - session.startedAt) / 60000) : 0
  const current = session && sw ? sw.exercises[session.current] : null

  return (
    <Screen
      title="IronHanna"
      large
      titleAccessory={
        <button
          className="icon-btn"
          aria-label="Settings"
          style={{ width: 36, height: 36, flex: 'none' }}
          onClick={() => {
            haptic('tap')
            sfx.select()
            setSettings(true)
          }}
        >
          <IconGear size={19} />
        </button>
      }
    >
      {/* week card — when the week is done it becomes the way into the next one */}
      <motion.div {...item(0)} className="card" style={{ padding: 18, overflow: 'hidden' }}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={`${week}-${weekDone}`}
            initial={{ opacity: 0, transform: 'translate3d(0, 12px, 0)' }}
            animate={{ opacity: 1, transform: 'translate3d(0, 0px, 0)', transition: { duration: 0.35, ease: easeOut } }}
            exit={{ opacity: 0, transform: 'translate3d(0, -12px, 0)', transition: { duration: 0.18, ease: easeOut } }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <WeekRing done={doneDays.length} total={days.length} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="footnote" style={{ textTransform: 'uppercase' }}>
                  {program ? PROGRAMS[program].name : 'Fundamentals'}
                </div>
                <div className="display h2" style={{ marginTop: 2 }}>
                  {programDone ? 'Program complete' : weekDone ? `Week ${week} complete` : `Week ${week}`}
                </div>
                <div className="footnote" style={{ marginTop: 4 }}>
                  {programDone
                    ? 'All 8 weeks done. Run it again or try another path.'
                    : weekDone
                      ? 'Every workout this week is done 🎉'
                      : `${doneDays.length} of ${days.length} workouts done`}
                </div>
              </div>
            </div>

            {weekDone && !programDone && (
              <Btn
                className="btn btn-primary btn-block"
                style={{ marginTop: 16 }}
                hapticKind="success"
                onClick={() => {
                  sfx.next()
                  actions.setWeek(week + 1)
                }}
              >
                Start Week {week + 1} <IconNext size={18} />
              </Btn>
            )}

            {programDone && program && (
              <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
                <Btn
                  className="btn btn-primary grow"
                  hapticKind="success"
                  onClick={() => {
                    sfx.next()
                    actions.restartProgram(program)
                  }}
                >
                  Run it again
                </Btn>
                <Btn className="btn btn-secondary grow" onClick={() => nav.go({ name: 'setup', mode: 'path' })}>
                  Switch path
                </Btn>
              </div>
            )}

            {staleDays != null && (
              <button
                className="nudge"
                onClick={() => {
                  haptic('select')
                  sfx.next()
                  actions.setWeek(week + 1)
                }}
              >
                <span>
                  Week {week} started {staleDays} days ago — move on to week {week + 1}?
                </span>
                <IconChevron size={14} />
              </button>
            )}
          </motion.div>
        </AnimatePresence>
      </motion.div>

      {/* collapses smoothly on discard so everything below slides up instead of jumping */}
      <AnimatePresence initial={false}>
      {session && sw && (
        <motion.div
          key="resume"
          {...item(1)}
          exit={{ opacity: 0, height: 0, marginTop: 0, transition: { duration: 0.34, ease: easeInOut } }}
          style={{ marginTop: 12, overflow: 'hidden' }}
        >
          <Btn
            hapticKind="select"
            press={0.97}
            className="card"
            style={{ width: '100%', textAlign: 'left', padding: 18, background: 'var(--accent)', color: 'var(--accent-ink)', position: 'relative', overflow: 'hidden' }}
            onClick={() => {
              sfx.next()
              nav.go({ name: 'session' })
            }}
          >
            <motion.span
              aria-hidden
              style={{ position: 'absolute', inset: 0, background: 'linear-gradient(100deg, transparent 30%, rgba(255,255,255,.4) 50%, transparent 70%)' }}
              initial={{ x: '-100%' }}
              animate={{ x: '100%' }}
              transition={{ duration: 1.1, delay: 0.5, ease: easeInOut }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, position: 'relative' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, opacity: 0.6 }}>Resume · {mins < 1 ? 'just started' : `started ${mins} min ago`}</div>
                <div className="display h2" style={{ marginTop: 2 }}>
                  {sw.title}
                </div>
                <div style={{ fontSize: 14, fontWeight: 500, marginTop: 4, opacity: 0.75, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {sDone}/{sw.exercises.length} done{current ? ` · ${prettyName(current.name)}` : ''}
                </div>
                <div style={{ display: 'flex', gap: 3, marginTop: 12 }}>
                  {session.status.map((st, i) => (
                    <span
                      key={i}
                      style={{ flex: 1, height: 4, borderRadius: 9, background: st === 'done' ? 'var(--accent-ink)' : st === 'skipped' ? '#c56a00' : 'rgba(0,0,0,.18)' }}
                    />
                  ))}
                </div>
              </div>
              <span style={{ width: 50, height: 50, borderRadius: 99, background: 'var(--accent-ink)', color: 'var(--accent)', display: 'grid', placeItems: 'center', flex: 'none' }}>
                <IconPlay size={22} />
              </span>
            </div>
          </Btn>
          <div className="center">
            <button
              className="footnote"
              style={{ padding: '10px 12px' }}
              onClick={() => {
                haptic('tap')
                setConfirmDiscard(true)
              }}
            >
              Discard this workout
            </button>
          </div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* this week: your path's workouts in order, then anything extra you did (redos, other routines) */}
      {program && (
        <motion.div {...item(2)}>
          <div className="list-header">This week</div>
          <div className="list" style={{ ['--sep-inset' as string]: '58px' }}>
            <AnimatePresence initial={false}>
              {rows.map((r) => {
                const open = () => {
                  haptic('select')
                  if (r.state === 'active') nav.go({ name: 'session' })
                  else choose(r.program, r.day)
                }
                // done workouts: swipe left to delete a faulty log
                const peek = { label: 'Exercises', icon: <IconList size={18} />, tone: 'accent' as const, onPress: () => setPreview({ program: r.program, day: r.day, again: !!r.log }) }
                // done: swipe left for Exercises + Delete, right for Exercises
                if (r.log)
                  return (
                    <SwipeRow
                      key={r.key}
                      onTap={open}
                      leading={peek}
                      trailing={peek}
                      onDelete={() => setPendingDelete(r.log!)}
                    >
                      <WeekRow row={r} />
                    </SwipeRow>
                  )
                // not done yet: swipe either way to look at its exercises before starting
                if (r.state === 'todo' || r.state === 'next') {
                  return (
                    <SwipeRow key={r.key} onTap={open} leading={peek} trailing={peek}>
                      <WeekRow row={r} />
                    </SwipeRow>
                  )
                }
                // in progress: Exercises either way, Discard on the left swipe
                if (r.state === 'active')
                  return (
                    <SwipeRow
                      key={r.key}
                      onTap={open}
                      leading={peek}
                      trailing={[peek, { label: 'Discard', icon: <IconClose size={16} />, tone: 'danger', onPress: () => setConfirmDiscard(true) }]}
                    >
                      <WeekRow row={r} />
                    </SwipeRow>
                  )
                return <WeekRow key={r.key} row={r} onClick={open} />
              })}
            </AnimatePresence>
          </div>
        </motion.div>
      )}

      <div className="spacer" style={{ minHeight: 24 }} />

      <div className="tile-grid">
        <motion.div {...item(3)}>
          <ActionTile icon={<IconPlus size={24} />} title="New workout" sub="Any week or routine" onClick={() => nav.go({ name: 'picker' })} />
        </motion.div>
        <motion.div {...item(4)}>
          <ActionTile
            icon={<IconChart size={24} />}
            title="Progress"
            sub={`${totalSessions} workout${totalSessions === 1 ? '' : 's'} logged`}
            onClick={() => nav.go({ name: 'progress', program: program ?? 'fullbody' })}
          />
        </motion.div>
      </div>

      {confirmSheet}
      <WorkoutPreviewSheet target={preview} week={week} onClose={() => setPreview(null)} onStart={choose} />

      {/* delete a logged workout — always confirm */}
      <Sheet open={pendingDelete != null} onClose={() => setPendingDelete(null)}>
        <div className="stack gap-8">
          <div className="list center" style={{ padding: 16 }}>
            <div style={{ fontSize: 17, fontWeight: 600 }}>
              Delete {pendingDelete ? PROGRAMS[pendingDelete.program].weeks[pendingDelete.week - 1][pendingDelete.day].title : ''}?
            </div>
            <div className="footnote" style={{ marginTop: 6, fontSize: 14 }}>
              Are you sure? Its lifts are removed from your graphs and it’s no longer marked done. This can’t be undone.
            </div>
          </div>
          <Btn
            className="btn btn-danger btn-block"
            hapticKind="warning"
            onClick={() => {
              sfx.skip()
              if (pendingDelete) actions.deleteSession(pendingDelete)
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

      {/* discard confirm — iOS action sheet */}
      <Sheet open={confirmDiscard} onClose={() => setConfirmDiscard(false)}>
        <div className="stack gap-8">
          <div className="list center" style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>Discard this workout?</div>
            <div className="footnote" style={{ marginTop: 4 }}>
              Finished exercises stay in your progress history, but the workout won’t be marked done.
            </div>
          </div>
          <Btn
            className="btn btn-block btn-danger"
            hapticKind="warning"
            onClick={() => {
              sfx.skip()
              actions.discardSession()
              setConfirmDiscard(false)
            }}
          >
            Discard Workout
          </Btn>
          <Btn className="btn btn-secondary btn-block" onClick={() => setConfirmDiscard(false)}>
            Cancel
          </Btn>
        </div>
      </Sheet>

      <SettingsSheet open={settings} onClose={() => setSettings(false)} nav={nav} />
    </Screen>
  )
}

type WeekRowData = {
  key: string
  program: ProgramId
  day: number
  title: string
  /** routine name, shown when it isn't your path */
  routine?: string
  state: 'done' | 'todo' | 'next' | 'active'
  sub: string
  /** exercises left undone in that workout (swaps count as done) */
  skipped?: number
  /** the logged workout behind a done row — swipe left to delete it */
  log?: SessionLog
  equip: Equipment
}

/** Path workouts in order (✓ + date of the first time), then extra sessions this week in date order, then a running one. */
function buildWeekRows(
  program: ProgramId | null,
  week: number,
  days: Workout[],
  doneDays: number[],
  sessions: SessionLog[],
  session: Session | null,
): WeekRowData[] {
  if (!program) return []
  const thisWeek = sessions.filter((s) => s.week === week).sort((a, b) => a.t - b.t)
  const firstOf = new Map<number, SessionLog>()
  const extras: SessionLog[] = []
  for (const s of thisWeek) {
    if (s.program === program && !firstOf.has(s.day)) firstOf.set(s.day, s)
    else extras.push(s)
  }
  const activeHere = (p: ProgramId, d: number) => !!session && session.program === p && session.week === week && session.day === d
  const nextDay = session ? -1 : days.findIndex((_, i) => !doneDays.includes(i))
  const equipOf = (w: Workout) => metaFor(w.exercises[0].name).equip

  const rows: WeekRowData[] = days.map((d, i) => {
    const done = doneDays.includes(i)
    const first = firstOf.get(i)
    const active = !done && activeHere(program, i)
    return {
      key: `base-${i}`,
      program,
      day: i,
      title: d.title,
      state: done ? 'done' : active ? 'active' : i === nextDay ? 'next' : 'todo',
      sub: done ? (first ? `${fmtDay(first.t)} · ${fmtDuration(first.durationSec)}` : 'Done') : active ? `In progress · ${elapsed(session)}` : `${d.exercises.length} exercises · ~${estimateMinutes(d)} min`,
      skipped: done ? first?.skipped : undefined,
      log: done ? first : undefined,
      equip: equipOf(d),
    }
  })
  for (const s of extras) {
    const w = PROGRAMS[s.program].weeks[s.week - 1][s.day]
    rows.push({
      key: `extra-${s.t}`,
      program: s.program,
      day: s.day,
      title: w.title,
      routine: s.program !== program ? PROGRAMS[s.program].name : undefined,
      state: 'done',
      sub: `${fmtDay(s.t)} · ${fmtDuration(s.durationSec)}`,
      skipped: s.skipped,
      log: s,
      equip: equipOf(w),
    })
  }
  // a running workout that isn't already one of the path rows above (a redo, or another routine)
  if (session && session.week === week && !rows.some((r) => r.state === 'active')) {
    const w = PROGRAMS[session.program].weeks[session.week - 1][session.day]
    rows.push({
      key: 'active',
      program: session.program,
      day: session.day,
      title: w.title,
      routine: session.program !== program ? PROGRAMS[session.program].name : undefined,
      state: 'active',
      sub: `In progress · ${elapsed(session)}`,
      equip: equipOf(w),
    })
  }
  return rows
}

function WeekRow({ row, onClick }: { row: WeekRowData; onClick?: () => void }) {
  const { state } = row
  // inside a SwipeRow the row itself handles taps, so render a plain container
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className="cell" style={{ minHeight: 58 }} onClick={onClick}>
      <span
        className="cell-icon"
        style={{
          background: state === 'done' ? 'var(--accent)' : state === 'next' || state === 'active' ? 'var(--accent-soft)' : 'var(--surface-2)',
          color: state === 'done' ? 'var(--accent-ink)' : 'var(--accent)',
        }}
      >
        {state === 'done' ? <IconCheck size={16} /> : <EquipIcon type={row.equip} size={20} />}
      </span>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="cell-title" style={{ fontSize: 16, fontWeight: state === 'next' || state === 'active' ? 600 : 400 }}>
          {row.title}
          {row.routine && <span className="footnote"> · {row.routine}</span>}
        </div>
        <div className="cell-sub" style={state === 'active' ? { color: 'var(--accent)' } : undefined}>
          {row.sub}
          {!!row.skipped && <span style={{ color: 'var(--skip)' }}> · {row.skipped} skipped</span>}
        </div>
      </div>
      {state === 'next' ? (
        <span className="chip" style={{ height: 26, fontSize: 12, background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 600 }}>
          <IconPlay size={11} /> Start
        </span>
      ) : state === 'active' ? (
        <span className="chip" style={{ height: 26, fontSize: 12, background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 600 }}>
          <IconPlay size={11} /> Resume
        </span>
      ) : (
        <span className="cell-chevron">
          <IconChevron size={16} />
        </span>
      )}
    </Tag>
  )
}

function ActionTile({ icon, title, sub, primary, onClick }: { icon: React.ReactNode; title: string; sub: string; primary?: boolean; onClick: () => void }) {
  return (
    <Btn
      press={0.96}
      className="card"
      style={{
        width: '100%',
        textAlign: 'left',
        minHeight: 132,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: primary ? 'var(--accent)' : 'var(--surface)',
        color: primary ? 'var(--accent-ink)' : 'var(--text)',
      }}
      onClick={() => {
        sfx.select()
        onClick()
      }}
    >
      <span
        style={{
          width: 42,
          height: 42,
          borderRadius: 99,
          display: 'grid',
          placeItems: 'center',
          background: primary ? 'var(--accent-ink)' : 'var(--accent-soft)',
          color: 'var(--accent)',
        }}
      >
        {icon}
      </span>
      <span>
        <span style={{ display: 'block', fontSize: 19, fontWeight: 700 }}>{title}</span>
        <span style={{ display: 'block', fontSize: 13, opacity: 0.65, marginTop: 2 }}>{sub}</span>
      </span>
    </Btn>
  )
}

function WeekRing({ done, total }: { done: number; total: number }) {
  const r = 26
  const c = 2 * Math.PI * r
  const frac = total ? done / total : 0
  return (
    <div style={{ position: 'relative', width: 68, height: 68, flex: 'none' }}>
      <svg viewBox="0 0 64 64" width="68" height="68" style={{ transform: 'rotate(-90deg)' }}>
        <circle cx="32" cy="32" r={r} fill="none" stroke="var(--accent-soft)" strokeWidth="7" />
        {frac > 0 && (
          <motion.circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={c}
            initial={{ strokeDashoffset: c }}
            animate={{ strokeDashoffset: c * (1 - frac) }}
            transition={{ duration: 0.9, ease: easeInOut, delay: 0.15 }}
          />
        )}
      </svg>
      <div className="num" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 17 }}>
        {done}/{total}
      </div>
    </div>
  )
}

function SettingsSheet({ open, onClose, nav }: { open: boolean; onClose: () => void; nav: Nav }) {
  const unit = useStore((s) => s.unit)
  const sound = useStore((s) => s.sound)
  const path = useStore((s) => s.program)
  const week = useStore((s) => s.week)
  const [confirmReset, setConfirmReset] = useState(false)
  return (
    <Sheet
      open={open}
      onClose={() => {
        setConfirmReset(false)
        onClose()
      }}
    >
      <div className="sheet-title">Settings</div>

      <div className="list-header">Units</div>
      <div className="list" style={{ padding: 12 }}>
        <Segmented
          id="unit"
          options={[
            ['kg', 'Kilograms'],
            ['lb', 'Pounds'],
          ]}
          value={unit}
          onChange={(u) => actions.setUnit(u as 'kg' | 'lb')}
        />
      </div>

      <div className="list-header">General</div>
      <div className="list">
        <div className="cell">
          <div className="grow cell-title">Sound effects</div>
          <Switch checked={sound} label="Sound effects" onChange={(v) => actions.setSound(v)} />
        </div>
        <button
          className="cell"
          onClick={() => {
            haptic('tap')
            onClose()
            nav.go({ name: 'setup', mode: 'path' })
          }}
        >
          <div className="grow cell-title">Switch path</div>
          <span className="cell-value">{path ? PROGRAMS[path].name : ''}</span>
          <span className="cell-chevron">
            <IconChevron size={18} />
          </span>
        </button>
        <button
          className="cell"
          onClick={() => {
            haptic('tap')
            onClose()
            nav.go({ name: 'setup', mode: 'week' })
          }}
        >
          <div className="grow cell-title">Change week</div>
          <span className="cell-value">Week {week}</span>
          <span className="cell-chevron">
            <IconChevron size={18} />
          </span>
        </button>
      </div>

      <div className="list" style={{ marginTop: 24 }}>
        {!confirmReset ? (
          <button className="cell" style={{ justifyContent: 'center', color: 'var(--danger)' }} onClick={() => { haptic('warning'); setConfirmReset(true) }}>
            Reset All Data
          </button>
        ) : (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={spring} style={{ padding: 14 }} className="stack gap-12">
            <div className="footnote center">Deletes weights, history and progress on this device. This can’t be undone.</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Btn className="btn btn-secondary grow" onClick={() => setConfirmReset(false)}>
                Cancel
              </Btn>
              <Btn
                className="btn btn-danger grow"
                hapticKind="warning"
                onClick={() => {
                  actions.resetAll()
                  setConfirmReset(false)
                  onClose()
                }}
              >
                Delete
              </Btn>
            </div>
          </motion.div>
        )}
      </div>
    </Sheet>
  )
}

export function Segmented({ id, options, value, onChange }: { id: string; options: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="seg-control" role="group">
      {options.map(([v, label]) => (
        <button
          key={v}
          className="seg-option"
          aria-pressed={value === v}
          onClick={() => {
            if (v === value) return
            haptic('select')
            sfx.select()
            onChange(v)
          }}
        >
          {value === v && <motion.span layoutId={`seg-${id}`} className="seg-pill" transition={spring} />}
          {label}
        </button>
      ))}
    </div>
  )
}
