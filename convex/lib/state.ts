import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { fieldKey, idOf, MAX_ENTRIES, STATE_FIELDS, type StateField, type StateKind } from '../syncProtocol'
import type { Change, Counter, Numbered, Written } from './records'

/*
 * A person's current state: the `userContent` row, a map per kind laid out like the app's store, with each entry's
 * stamp in `stamps` (when it changed, its change number, `gone` once deleted). How it's read, how it travels as
 * records, and how a push writes a change to it.
 */

type Stamp = { at: number; seq: number; gone?: boolean }
const stateKinds = Object.entries(STATE_FIELDS) as [StateKind, StateField][]
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

/** the person's current state (none until their first change to it) */
export const contentOf = (ctx: QueryCtx, userId: Id<'users'>) =>
  ctx.db
    .query('userContent')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .unique()

/** the state as records, each with its stamp: those numbered after `since`, up to `upTo` */
export function stateChanges(content: Doc<'userContent'> | null, since = 0, upTo = Number.MAX_SAFE_INTEGER): Numbered[] {
  const out: Numbered[] = []
  if (!content) return out
  for (const [k, field] of stateKinds) {
    const values = (content[field] ?? {}) as Record<string, unknown>
    for (const [f, s] of Object.entries(content.stamps?.[field] ?? {})) {
      if (s.seq <= since || s.seq > upTo) continue
      out.push({ key: `${k}:${idOf(f)}`, ...(!s.gone && { value: values[f] }), updatedAt: s.at, deleted: s.gone === true, seq: s.seq })
    }
  }
  return out.sort((a, b) => a.seq - b.seq)
}

/** why a state record's value can't be kept in its typed map (weights are numbers…), or null */
export function stateProblem(kind: string, value: unknown): string | null {
  switch (kind) {
    case 'weight':
    case 'cycle':
      return isNum(value) ? null : 'value'
    case 'pin':
      return typeof value === 'string' ? null : 'value'
    case 'freeze':
      return typeof value === 'boolean' ? null : 'value'
    case 'done':
      return Array.isArray(value) && value.every(isNum) ? null : 'value'
    default:
      return null
  }
}

/**
 * A push's writes to the state: each change to an entry (the later one wins; a tie keeps the server's), gathered,
 * and written by `save` in one write — which says the change number of the last (none: nothing changed). The row
 * is read only once a change to it comes.
 */
export function stateWriter(ctx: MutationCtx, userId: Id<'users'>, seq: Counter) {
  let content: Doc<'userContent'> | null | undefined
  let last: number | undefined
  const maps: Partial<Record<StateField, Record<string, unknown>>> = {}
  const stamped: Partial<Record<StateField, Record<string, Stamp>>> = {}
  return {
    async write(c: Change): Promise<Written> {
      const at = c.key.indexOf(':')
      const field = STATE_FIELDS[c.key.slice(0, at) as StateKind]
      const id = fieldKey(c.key.slice(at + 1))
      if (content === undefined) content = await contentOf(ctx, userId)
      const stamps = (stamped[field] ??= { ...content?.stamps?.[field] })
      const was = stamps[id]
      if (was && was.at >= c.updatedAt) return 'older'
      // (a Convex object holds at most MAX_ENTRIES)
      if (!was && Object.keys(stamps).length >= MAX_ENTRIES) return 'full'
      const values = (maps[field] ??= { ...(content?.[field] as Record<string, unknown> | undefined) })
      if (c.deleted) delete values[id]
      else values[id] = c.value
      stamps[id] = { at: c.updatedAt, seq: (last = seq.next()), ...(c.deleted && { gone: true }) }
      return 'written'
    },
    async save(): Promise<number | undefined> {
      if (last === undefined) return undefined
      // (each value was checked against its map's type: records.ts `problem`)
      const state = { ...(maps as Partial<Doc<'userContent'>>), stamps: { ...content?.stamps, ...stamped } }
      if (content) await ctx.db.patch(content._id, state)
      else await ctx.db.insert('userContent', { userId, ...state })
      return last
    },
  }
}
