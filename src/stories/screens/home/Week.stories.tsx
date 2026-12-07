import type { Meta, StoryObj } from '@storybook/react-vite'
import { Home } from '../../../screens/Home'
import { mockNav, Phone, sampleHistory, seed } from '../../helpers'
import type { Session } from '../../../store'

const meta: Meta = { title: 'Screens/Home/Week', parameters: { layout: 'centered' } }
export default meta

const session = (patch: Partial<Session> = {}): Session => ({
  program: 'fullbody',
  week: 6,
  day: 1,
  startedAt: Date.now() - 23 * 60_000,
  current: 3,
  status: ['done', 'done', 'skipped', 'pending', 'pending', 'pending', 'pending'],
  setsDone: [3, 3, 0, 1, 0, 0, 0],
  restEndsAt: null,
  restTotal: 0,
  ...patch,
})

export const HomeSplash: StoryObj = {
  name: 'Default',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}
export const HomeThisWeekExtras: StoryObj = {
  name: 'Redo & other routine this week',
  beforeEach: () => {
    const base = sampleHistory()
    const now = Date.now()
    const extra = (program: 'upperlower' | 'fullbody' | 'bodypart', day: number, hoursAgo: number) => ({
      t: now - hoursAgo * 3_600_000,
      startedAt: now - hoursAgo * 3_600_000 - 3_000_000,
      program,
      week: 6,
      day,
      done: 7,
      skipped: 0,
      sets: 21,
      volume: 0,
      durationSec: 3000,
    })
    seed({
      sessions: [...base.sessions, { ...extra('upperlower', 2, 50), done: 5, skipped: 2 }, extra('bodypart', 0, 30), extra('upperlower', 0, 5)],
      history: base.history,
      completed: { fullbody: { 1: [0, 1, 2], 2: [0, 1, 2], 3: [0, 1] }, upperlower: { 4: [0, 1, 2, 3], 5: [0, 1, 3], 6: [0, 2] }, bodypart: { 6: [0] } },
    })
  },
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}

const fullWeek = (week: number, daysAgo = 1) =>
  [0, 1, 2, 3].map((day) => ({
    t: Date.now() - (daysAgo * 24 - day) * 3_600_000,
    startedAt: Date.now() - (daysAgo * 24 - day) * 3_600_000 - 3_000_000,
    program: 'upperlower' as const,
    week,
    day,
    done: 7,
    skipped: 0,
    sets: 21,
    volume: 0,
    durationSec: 3000,
  }))
export const HomeWeekComplete: StoryObj = {
  name: 'Week complete',
  beforeEach: () => seed({ week: 6, sessions: [...sampleHistory().sessions, ...fullWeek(6)], completed: { upperlower: { 4: [0, 1, 2, 3], 5: [0, 1, 2, 3], 6: [0, 1, 2, 3] } } }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}
export const HomeProgramComplete: StoryObj = {
  name: 'Program complete',
  beforeEach: () => seed({ week: 8, sessions: fullWeek(8), completed: { upperlower: { 8: [0, 1, 2, 3] } } }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}
export const HomeWithResume: StoryObj = {
  name: 'Resume workout',
  beforeEach: () => seed({ session: session() }),
  render: () => (
    <Phone>
      <Home nav={mockNav()} />
    </Phone>
  ),
}
