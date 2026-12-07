import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import { liftData, workoutData } from './lib/logs'

/** when a record last changed on its device, its change number, and whether that change deleted it */
const stamp = v.object({ at: v.number(), seq: v.number(), gone: v.optional(v.boolean()) })
/** a kind's entries, by what identifies each (syncProtocol.ts `fieldKey`) */
const map = <V extends Parameters<typeof v.record>[1]>(value: V) => v.optional(v.record(v.string(), value))
const stamps = map(stamp)

/** a lift with a weight: when, and the weight (kg) */
const point = v.object({ t: v.number(), weight: v.number() })

/** how a history row changed: when, on its device; deleted (its data gone, the row kept a while so every device hears: prune.ts); its change number */
const version = { updatedAt: v.number(), deleted: v.boolean(), seq: v.number() }

export default defineSchema({
  /**
   * One row per person, keyed by their Clerk token (account details stay in Clerk): who they are, and where their
   * changes are. Every query starts here, so it stays small. `seq` numbers their changes: each record written gets
   * the next, so a device asks "what's after N?". `stateSeq`: the number of the latest change to their state
   * (`userContent`) — a pull reads it only if it's past what the device has. `prunedSeq`: the latest number among
   * their deletions cleaned up (prune.ts) — a device whose place is before it downloads afresh. Made by their first
   * push.
   */
  users: defineTable({
    tokenIdentifier: v.string(),
    seq: v.number(),
    stateSeq: v.optional(v.number()),
    prunedSeq: v.optional(v.number()),
  }).index('by_tokenIdentifier', ['tokenIdentifier']),

  /**
   * One row per person: their current state, laid out like the app's store (syncProtocol.ts `STATE_FIELDS`).
   * `stamps` holds, kind by kind, when each entry changed and its number — a deleted one stays there as `gone`, so
   * the deletion reaches every device. Merged entry by entry: two phones changing different things both keep their
   * change. Made by their first change to it.
   */
  userContent: defineTable({
    userId: v.id('users'),
    /** settings: program, week, unit, weeklyGoal, onboarded… */
    profile: map(v.any()),
    /** each exercise's working weight, kg */
    weights: map(v.number()),
    /** your changes to each workout (added exercises, order), by routine and day */
    routines: map(v.any()),
    /** "always swap": routine | day | planned exercise → the substitute */
    pins: map(v.string()),
    /** sets, reps and rest you changed, by routine | day | exercise */
    tweaks: map(v.any()),
    /** workouts you built, by id */
    custom: map(v.any()),
    /** when you (re)started each routine's weeks */
    cycles: map(v.number()),
    /** calendar weeks covered by a streak freeze, by the week's Monday */
    freezes: map(v.boolean()),
    /** the days ticked off, by program | week */
    done: map(v.array(v.number())),
    stamps: v.optional(
      v.object({ profile: stamps, weights: stamps, routines: stamps, pins: stamps, tweaks: stamps, custom: stamps, cycles: stamps, freezes: stamps, done: stamps }),
    ),
  }).index('by_userId', ['userId']),

  /** One row per finished workout, by when it finished: what was done, skipped and swapped, how long it took. */
  workouts: defineTable({
    userId: v.id('users'),
    t: v.number(),
    /** none once deleted */
    data: v.optional(workoutData),
    ...version,
  })
    .index('by_userId_and_t', ['userId', 't'])
    .index('by_userId_and_seq', ['userId', 'seq'])
    .index('by_deleted_and_updatedAt', ['deleted', 'updatedAt']),

  /** One row per exercise logged: a data point of its progress — when, the weight, sets and reps. */
  lifts: defineTable({
    userId: v.id('users'),
    t: v.number(),
    ex: v.string(),
    /** none once deleted */
    data: v.optional(liftData),
    ...version,
  })
    .index('by_userId_and_t_and_ex', ['userId', 't', 'ex'])
    .index('by_userId_and_ex_and_t', ['userId', 'ex', 't'])
    .index('by_userId_and_seq', ['userId', 'seq'])
    .index('by_deleted_and_updatedAt', ['deleted', 'updatedAt']),

  /**
   * Each exercise's lifts summed up, kept as they're written (lib/totals.ts): how many, the first and last with a
   * weight, the heaviest. Progress reads one row per exercise, however long the person has trained.
   */
  exerciseTotals: defineTable({
    userId: v.id('users'),
    ex: v.string(),
    count: v.number(),
    first: v.optional(point),
    last: v.optional(point),
    best: v.optional(point),
  }).index('by_userId_and_ex', ['userId', 'ex']),

  /**
   * The dates of a person's workouts (each one's `t`, sorted), one row per year (UTC): the heatmap and the streak
   * read a year or two of them, a few small rows, without the workouts themselves. Kept by every push (lib/days.ts).
   */
  workoutDays: defineTable({
    userId: v.id('users'),
    year: v.number(),
    days: v.array(v.number()),
  }).index('by_userId_and_year', ['userId', 'year']),

  /**
   * Protocol 1's single table of records: not read any more (an updated app uploads afresh). Emptied by the cleanup
   * (prune.ts, run after each deploy); once it's empty in every deployment, this table comes out.
   */
  records: defineTable({
    userId: v.id('users'),
    key: v.string(),
    value: v.optional(v.any()),
    updatedAt: v.number(),
    deleted: v.boolean(),
    seq: v.number(),
  })
    .index('by_userId_and_key', ['userId', 'key'])
    .index('by_userId_and_seq', ['userId', 'seq']),
})
