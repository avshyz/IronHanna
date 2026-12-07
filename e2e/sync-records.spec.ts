import { expect, test } from '@playwright/test'
import { KINDS } from '../convex/syncProtocol'
import { sliceRecords, stampSlice, SYNCED, type Stamps } from '../src/sync/records'

/*
 * The synced data as records, and their change stamps (src/sync/records.ts). Pure functions: these run in Node,
 * without a browser. (What the app stamps as you use it: drawer.spec.ts and browse.spec.ts, “stamped for sync”.)
 */

const AT = 1_765_000_000_000
const keys = (m: Map<string, unknown>) => [...m.keys()]

test.describe('records', () => {
  test('each slice splits into one record per thing that changes on its own', () => {
    expect(keys(sliceRecords('weights', { 'BACK SQUAT': 100, 'LEG PRESS': 140 }))).toEqual(['weight:BACK SQUAT', 'weight:LEG PRESS'])
    expect(sliceRecords('pins', { 'upperlower|0|BACK SQUAT': 'HACK SQUAT' }).get('pin:upperlower|0|BACK SQUAT')).toBe('HACK SQUAT')
    expect(keys(sliceRecords('routines', { 'upperlower|0': { added: ['CABLE CURL'] } }))).toEqual(['routine:upperlower|0'])
    expect(keys(sliceRecords('tweaks', { 'upperlower|0|BACK SQUAT': { sets: { plan: 3, value: 4 } } }))).toEqual(['tweak:upperlower|0|BACK SQUAT'])
    // a workout you built: keyed by its id, which isn't repeated in the value
    expect(sliceRecords('custom', [{ id: 7, title: 'Arms Day', exercises: ['EZ BAR CURL'] }]).get('custom:7')).toEqual({ title: 'Arms Day', exercises: ['EZ BAR CURL'] })
    expect(keys(sliceRecords('cycleStart', { upperlower: AT }))).toEqual(['cycle:upperlower'])
    expect(keys(sliceRecords('freezes', [AT, AT + 7 * 86_400_000]))).toEqual([`freeze:${AT}`, `freeze:${AT + 7 * 86_400_000}`])
    expect(sliceRecords('completed', { upperlower: { 1: [0, 2], 2: [1] } })).toEqual(
      new Map<string, unknown>([
        ['done:upperlower|1', [0, 2]],
        ['done:upperlower|2', [1]],
      ]),
    )
    // logged workouts and lifts: by when they were logged (and a lift by its exercise too)
    const log = { t: AT, startedAt: AT - 3_000_000, program: 'upperlower' as const, week: 1, day: 0, done: 7, skipped: 0, sets: 21, volume: 5000, durationSec: 3000 }
    expect(keys(sliceRecords('sessions', [log]))).toEqual([`workout:${AT}`])
    const lift = { t: AT - 600_000, sid: AT - 3_000_000, program: 'upperlower' as const, week: 1, day: 0, ex: 'BACK SQUAT', weight: 100, sets: 3, reps: 8, unit: 'reps' as const }
    expect(keys(sliceRecords('history', [lift]))).toEqual([`lift:${AT - 600_000}|BACK SQUAT`])
    // a setting is one record; one never set is none
    expect(sliceRecords('unit', 'lb').get('profile:unit')).toBe('lb')
    expect(sliceRecords('weeklyGoal', undefined).size).toBe(0)
  })

  test('every kind of record the app makes is one the server takes (convex/syncProtocol.ts)', () => {
    const sample: Record<string, unknown> = {
      program: 'upperlower', week: 1, unit: 'kg', weeklyGoal: 3, onboarded: true, swipeLearned: true, wheelLearned: true, drawerSwipeLearned: true,
      weights: { A: 1 }, routines: { 'upperlower|0': {} }, pins: { k: 'X' }, tweaks: { k: {} }, custom: [{ id: 1, title: 't', exercises: [] }],
      cycleStart: { upperlower: AT }, freezes: [AT], completed: { upperlower: { 1: [0] } },
      sessions: [{ t: AT }], history: [{ t: AT, ex: 'A' }],
    }
    const kinds = new Set<string>(KINDS)
    for (const slice of SYNCED) {
      const recs = sliceRecords(slice, sample[slice] as never)
      expect(recs.size, slice).toBeGreaterThan(0)
      for (const key of recs.keys()) expect(kinds.has(key.slice(0, key.indexOf(':'))), key).toBe(true)
    }
  })

  test('what stays on the device isn’t synced: sound, keep-screen-on, the workout in progress, the data’s layout', () => {
    for (const local of ['sound', 'keepAwake', 'session', 'dataVersion']) expect(SYNCED as readonly string[]).not.toContain(local)
  })
})

test.describe('stamps', () => {
  test('only the records that changed are stamped: added, changed, and removed ones as gone', () => {
    const before = { 'BACK SQUAT': 100, 'LEG PRESS': 140, CRUNCH: 10 }
    const after = { 'BACK SQUAT': 102.5, 'LEG PRESS': 140, PLANK: 5 }
    expect(stampSlice({}, 'weights', before, after, AT)).toEqual({
      'weight:BACK SQUAT': { at: AT },
      'weight:PLANK': { at: AT },
      'weight:CRUNCH': { at: AT, gone: true },
    })
  })

  test('the same data rebuilt (new objects, same values) stamps nothing, and hands the stamps back as they were', () => {
    const stamps: Stamps = { 'routine:upperlower|0': { at: AT - 1 } }
    const routines = { 'upperlower|0': { added: ['CABLE CURL'], order: ['BACK SQUAT'] } }
    expect(stampSlice(stamps, 'routines', routines, structuredClone(routines), AT)).toBe(stamps)
    expect(stampSlice(stamps, 'routines', routines, routines, AT)).toBe(stamps)
  })

  test('a record that comes back after it was deleted is stamped again, not gone', () => {
    const gone = stampSlice({}, 'pins', { a: 'X' }, {}, AT)
    expect(gone['pin:a']).toEqual({ at: AT, gone: true })
    expect(stampSlice(gone, 'pins', {}, { a: 'Y' }, AT + 1)['pin:a']).toEqual({ at: AT + 1 })
  })

  test('deleting a logged workout and its lifts stamps each of them gone; the rest of the history is untouched', () => {
    const lift = (t: number, ex: string) => ({ t, sid: AT, program: 'upperlower' as const, week: 1, day: 0, ex, weight: 100, sets: 3, reps: 8, unit: 'reps' as const })
    const kept = lift(AT - 86_400_000, 'BACK SQUAT')
    const history = [kept, lift(AT + 1, 'BACK SQUAT'), lift(AT + 2, 'LEG PRESS')]
    const stamps = stampSlice({}, 'history', history, [kept], AT + 10)
    expect(stamps).toEqual({
      [`lift:${AT + 1}|BACK SQUAT`]: { at: AT + 10, gone: true },
      [`lift:${AT + 2}|LEG PRESS`]: { at: AT + 10, gone: true },
    })
  })
})
