import type { Meta, StoryObj } from '@storybook/react-vite'
import { Finish } from '../../../screens/Finish'
import { StreakSplash } from '../../../components/StreakSplash'
import { mockNav, Phone, seed, TapToPlay } from '../../helpers'

const meta: Meta = { title: 'Screens/Workout/Complete', parameters: { layout: 'centered' } }
export default meta

const log = (patch: object = {}) => ({ t: Date.now(), program: 'fullbody' as const, week: 6, day: 2, done: 7, skipped: 0, sets: 21, volume: 6400, durationSec: 3120, ...patch })

/** A regular workout: check + fanfare. */
export const Workout: StoryObj = {
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Finish nav={mockNav()} weekDone={false} log={log()} />
    </Phone>
  ),
}

/** The week's last workout: ring fills segment by segment, drum roll + big chord, second confetti wave. */
export const WeekComplete: StoryObj = {
  name: 'Week complete',
  beforeEach: () => seed({ week: 6 }),
  render: () => (
    <Phone>
      <Finish nav={mockNav()} weekDone log={log()} />
    </Phone>
  ),
}

/** Week 8's last workout: trophy in the ring. */
export const ProgramComplete: StoryObj = {
  name: 'Program complete',
  beforeEach: () => seed({ week: 8 }),
  render: () => (
    <Phone>
      <Finish nav={mockNav()} weekDone log={log({ week: 8 })} />
    </Phone>
  ),
}

export const WorkoutComplete: StoryObj = {
  name: 'Week complete with PRs',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Finish
        nav={mockNav()}
        weekDone
        log={{
          t: Date.now(),
          program: 'fullbody',
          week: 6,
          day: 2,
          done: 6,
          skipped: 1,
          sets: 18,
          volume: 6400,
          durationSec: 3120,
          prs: [
            { ex: 'BARBELL BENCH PRESS', weight: 80, prev: 77.5 },
            { ex: 'BACK SQUAT', weight: 100, prev: 97.5 },
          ],
        }}
      />
    </Phone>
  ),
}

/** This workout lit the week's first streak: leaving the screen (Done) plays the streak splash (0 → 1) first. */
export const StreakEarned: StoryObj = {
  name: 'Streak earned (tap Done)',
  beforeEach: () => seed({}),
  render: () => (
    <Phone>
      <Finish nav={mockNav()} weekDone={false} log={log()} streakUp={{ from: 0, to: 1 }} />
    </Phone>
  ),
}

/** The streak splash on its own, played on a tap (and again on the next: browsers only allow sound after one). */
type SplashStory = StoryObj<{ from: number; to: number }>
const splash: SplashStory = {
  argTypes: { from: { control: { type: 'number', min: 0 } }, to: { control: { type: 'number', min: 1 } } },
  render: ({ from, to }) => <TapToPlay label={`Play ${from} → ${to}`} play={(onDone) => <StreakSplash from={from} to={to} onDone={onDone} />} />,
}

/** A first streak: the unlit flame, 0, the jump — then "week streak" a beat after the 1 lands. */
export const StreakSplashFirst: SplashStory = { ...splash, name: 'Streak splash (0 → 1)', args: { from: 0, to: 1 } }

/** A streak already running: lit flame, "2 week streak" from the start, and the hit turns it into 3. */
export const StreakSplashNext: SplashStory = { ...splash, name: 'Streak splash (2 → 3)', args: { from: 2, to: 3 } }
