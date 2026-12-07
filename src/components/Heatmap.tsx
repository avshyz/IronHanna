import { useLayoutEffect, useMemo, useRef } from 'react'
import type { SessionLog } from '../store'
import { weekStart } from '../lib/streak'
import { haptic } from '../lib/haptics'
import { sfx } from '../lib/sound'

/** how many calendar weeks back the map reaches, besides this one (a year, like GitHub's) */
const WEEKS_BACK = 52
const DAY_LETTERS = ['M', '', 'W', '', 'F', '', '']

/** 00:00 (local) of the day containing t */
export function dayStart(t: number) {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

type Cell = { t: number; count: number; goalWeek: boolean; future: boolean; today: boolean }

/**
 * A year of workouts, GitHub-style: one column per calendar week (Mon–Sun, top to bottom), today's week on the right.
 * A day you worked out is lime; the other days of a week where you reached your weekly goal are a muted lime.
 * Days with a workout can be tapped (`onPick`) to see what you did.
 */
export function Heatmap({
  sessions,
  goal,
  selected,
  onPick,
  now = Date.now(),
}: {
  sessions: SessionLog[]
  goal: number
  selected: number | null
  onPick: (day: number | null) => void
  now?: number
}) {
  const { weeks, months, workouts, goalWeeks } = useMemo(() => {
    const perDay = new Map<number, number>()
    const perWeek = new Map<number, number>()
    for (const s of sessions) {
      perDay.set(dayStart(s.t), (perDay.get(dayStart(s.t)) ?? 0) + 1)
      perWeek.set(weekStart(s.t), (perWeek.get(weekStart(s.t)) ?? 0) + 1)
    }
    const today = dayStart(now)
    // step by the date, so DST shifts don't matter
    const d = new Date(weekStart(now))
    d.setDate(d.getDate() - 7 * WEEKS_BACK)
    const weeks: Cell[][] = []
    let workouts = 0
    let goalWeeks = 0
    for (let w = 0; w <= WEEKS_BACK; w++) {
      const monday = d.getTime()
      const goalWeek = (perWeek.get(monday) ?? 0) >= goal
      if (goalWeek) goalWeeks++
      const days: Cell[] = []
      for (let i = 0; i < 7; i++) {
        const t = d.getTime()
        const count = perDay.get(t) ?? 0
        workouts += count
        days.push({ t, count, goalWeek, future: t > today, today: t === today })
        d.setDate(d.getDate() + 1)
      }
      weeks.push(days)
    }
    // a month's name over the first week that starts in it (not crowding the one before)
    const months: { col: number; label: string }[] = []
    weeks.forEach((days, col) => {
      const m = new Date(days[0].t).getMonth()
      if (col > 0 && m === new Date(weeks[col - 1][0].t).getMonth()) return
      if (col === 0 && new Date(days[0].t).getDate() > 7) return
      if (months.length && col - months[months.length - 1].col < 3) months.pop()
      months.push({ col, label: new Date(days[0].t).toLocaleDateString(undefined, { month: 'short' }) })
    })
    return { weeks, months, workouts, goalWeeks }
  }, [sessions, goal, now])

  // start at today (the right end)
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = scroller.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [])

  return (
    <div className="card heatmap-card">
      <div className="heatmap">
        <div className="heatmap-days" aria-hidden>
          {DAY_LETTERS.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
        <div className="heatmap-scroll" ref={scroller}>
          <div className="heatmap-months" aria-hidden>
            {months.map((m) => (
              <span key={m.col} style={{ left: `calc(${m.col} * var(--hm-step))` }}>
                {m.label}
              </span>
            ))}
          </div>
          <div className="heatmap-grid" role="group" aria-label="Workout history">
            {weeks.flat().map((c) => {
              const kind = c.count ? 'done' : c.goalWeek && !c.future ? 'goal' : c.future ? 'future' : 'rest'
              const cls = `heatmap-cell ${kind}${c.today ? ' today' : ''}${selected === c.t ? ' selected' : ''}`
              if (!c.count) return <span key={c.t} className={cls} />
              const label = `${new Date(c.t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${c.count} workout${c.count === 1 ? '' : 's'}`
              return (
                <button
                  key={c.t}
                  className={cls}
                  aria-label={label}
                  aria-pressed={selected === c.t}
                  onClick={() => {
                    haptic('select')
                    sfx.select()
                    onPick(selected === c.t ? null : c.t)
                  }}
                />
              )
            })}
          </div>
        </div>
      </div>
      <div className="heatmap-foot">
        <span className="footnote">
          {workouts ? `${workouts} workout${workouts === 1 ? '' : 's'} · ${goalWeeks} week${goalWeeks === 1 ? '' : 's'} on goal` : 'No workouts yet'}
        </span>
        <span className="heatmap-legend footnote">
          <span className="heatmap-cell done" />
          <span className="heatmap-legend-text">Workout</span>
          <span className="heatmap-cell goal" />
          <span className="heatmap-legend-text">Goal week</span>
        </span>
      </div>
    </div>
  )
}
