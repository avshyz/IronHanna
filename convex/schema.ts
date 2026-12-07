import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

export default defineSchema({
  /** One row per person, keyed by their Clerk token: what their records' changes are numbered by. Account details
   *  stay in Clerk. Made by their first push. */
  users: defineTable({
    tokenIdentifier: v.string(),
    /** the last change number handed out: each record written gets the next, so a device asks "what's after N?" */
    seq: v.number(),
  }).index('by_tokenIdentifier', ['tokenIdentifier']),

  /**
   * A person's synced data, one row per record (src/sync/records.ts): `key` is `<kind>:<what it is>`, `value` the
   * app's own data for it, which the server stores and hands back without reading — its shape is the app's
   * (src/store.ts), and the protocol version (syncProtocol.ts) covers it changing; checking it field by field here
   * would turn an older app's extra field into a sync that never goes through. `updatedAt` is when it changed on
   * the device (the later change wins); a deleted record stays, without its value, so the deletion reaches every
   * device. `seq` is its change number.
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
