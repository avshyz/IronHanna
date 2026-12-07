import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

/** one record's version, as kept: the app's value (none once deleted), when it changed on the device, and its change number */
const version = {
  value: v.optional(v.any()),
  updatedAt: v.number(),
  deleted: v.boolean(),
  seq: v.number(),
}

export default defineSchema({
  /**
   * One row per person, keyed by their Clerk token (account details stay in Clerk). `seq` numbers their changes:
   * each record written gets the next, so a device asks "what's after N?". `state` is their current state, one entry
   * per record (sync/records.ts): settings, working weights, the changes to built-in workouts, their own workouts,
   * ticked days, cycle starts, freezes — small (tens of KB), and merged entry by entry, so two phones changing
   * different things both keep their change. Made by their first push.
   */
  users: defineTable({
    tokenIdentifier: v.string(),
    seq: v.number(),
    state: v.optional(v.array(v.object({ key: v.string(), ...version }))),
  }).index('by_tokenIdentifier', ['tokenIdentifier']),

  /**
   * The history: one row per finished workout (`workout:<t>`) and per lift (`lift:<t>|<exercise>`). `value` is the
   * app's own data, stored and handed back without reading it (its shape is the app's: src/store.ts); `kind`, `t`
   * and `ex` are copied out of the key, for the indexes that queries use — a person's workouts by date, an
   * exercise's lifts by date. A deleted one stays, without its value, so the deletion reaches every device.
   */
  history: defineTable({
    userId: v.id('users'),
    key: v.string(),
    kind: v.union(v.literal('workout'), v.literal('lift')),
    t: v.number(),
    ex: v.optional(v.string()),
    ...version,
  })
    .index('by_userId_and_key', ['userId', 'key'])
    .index('by_userId_and_seq', ['userId', 'seq'])
    .index('by_userId_and_kind_and_t', ['userId', 'kind', 't'])
    .index('by_userId_and_ex_and_t', ['userId', 'ex', 't']),

  /** Protocol 1's single table of records. Not read any more: emptied by `legacy:clear`, then removed. */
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
