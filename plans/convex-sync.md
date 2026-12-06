# Plan: sync each user's data to Convex (offline-first)

Branch: `claude/charming-brahmagupta-45e6fa`. **Status: plan only, nothing built.** Accounts are Clerk's (`src/lib/account.ts`); the data moves to Convex, per Clerk user. The app must keep working with no signal (a gym), and must say when it's offline, when it's syncing, and when a sync went through.

## What the code does today (and why it matters for sync)

| Fact | Where | Consequence |
|---|---|---|
| All data is one JSON blob in localStorage (`ironhanna:v1`), no record ids, no timestamps | `store.ts` `KEY`, `setState` | Nothing to diff or merge by. Records need ids and `updatedAt`. |
| Drawers write their draft into the store live, and put the old values back on cancel | `WorkoutSheet.tsx:95, 770, 819`, `Session.tsx:238` (`restoreWeights`, `restoreRoutine`, `restoreCustom`, `restoreSessionEdit`) | A sync that pushes on every `setState` would push drafts (rule 2: a draft isn't committed). Sync must wait while a draft is open. |
| Switching kg ⇄ lb rewrites **every** history weight and every session's volume, rounded | `store.ts:383` `setUnit` | Lossy (back and forth drifts), and on two devices it would rewrite all history each time. Weights must keep the unit they were entered in. |
| A logged workout's name is looked up live: `programWorkout(log).title` | `Progress.tsx:129`, `Finish.tsx:64`, `ConfirmSheet.tsx:77` | Rename a workout you built → old logs show the new name. Delete it → they show "Your workout". The program's own titles change if `program.json` changes. |
| An exercise's display name is its id everywhere (`weights`, `pins`, `tweaks`, `history.ex`) | `store.ts` | Renaming an exercise in the catalog would split its history and orphan its weight. |
| Workouts you built get `id = Date.now()` | `store.ts` `createCustom` | Unique enough across devices (same millisecond only). Keep. |
| Offline, Clerk's script never loads; the device only remembers "was signed in" (`'1'`) | `account.ts` `SIGNED_IN_KEY` | Opened offline, the app doesn't know **which** user it is. Needed to pick the right local data. |
| Convex's client queues mutations only in memory and rides out short blips; it has no persistent offline queue | [Convex: sync](https://www.convex.dev/sync) | A mutation made offline is lost if iOS kills the app. The outbox has to be ours, in localStorage. |

## Decision: local-first, our own sync engine on top of Convex

The local store stays the source of truth for the UI (every screen keeps reading `useStore`, nothing waits on the network). A sync engine in `src/sync/` keeps it in step with Convex:

```
 actions → setState → localStorage (current)          Convex (per user)
                         │                               ▲      │
                  diff vs base (3-way) ── push batch ────┘      │
                         ▲                                      │
                  apply ◄── pull changes since cursor ◄── head (reactive: latest seq)
```

- **current**: the store as today. **base**: the last state known to match the server (persisted next to it). **Dirty** = records where current ≠ base. Diffing at push time (not logging every `setState`) means a draft that was cancelled leaves no diff at all, and ten wheel ticks become one push.
- **Push**: a batch mutation with the dirty records, each with its id, `updatedAt` and `deleted`. The server applies each record last-writer-wins by `updatedAt` and is idempotent (a retried batch changes nothing), then the pushed records go into base.
- **Pull**: one tiny reactive query, `head`, returns the user's latest server `seq`. When it passes the local cursor, the client calls `pull(since)` (paginated) and applies each change: if the local record is clean, take the server's; if both changed, the newer `updatedAt` wins. Cursor and base advance.
- **When**: push 1.5s after the last change, at once on `visibilitychange: hidden` / `pagehide`, on reconnect, and on launch. **Never while a drawer holds a draft**: `sync.hold()` / `release()` around a draft (the drawers that call `restore*` today), so a draft only goes out once Done commits it.
- Why not Convex's own reactivity for everything: a reactive query over all history re-sends the whole result on every change, and still wouldn't cover offline. `head` + `pull(since)` sends only what changed.

## What syncs, and how it merges

| Data | Today in `State` | Synced as (one record per…) | Merge |
|---|---|---|---|
| Routine and current week | `program`, `week` | profile field | LWW per field |
| Unit | `unit` | profile field | LWW (display only, see Units) |
| When each routine's 8 weeks (re)started | `cycleStart` | per routine | LWW |
| Streak freezes | `freezes` | per week | add-only set |
| Working weights | `weights` | per exercise: `{ value, unit }` | LWW |
| Modifications to plans: added exercises and order | `routines` | per workout (`routineKey`) | LWW |
| Modifications to plans: always-swap | `pins` | per `pinKey` | LWW, delete = tombstone |
| Modifications to plans: sets / reps / rest | `tweaks` | per `pinKey` | LWW, delete = tombstone |
| Workouts you built | `custom` | per workout id | LWW, delete = tombstone (`deletedAt`), never removed |
| Workouts done | `sessions` | per session (id = `startedAt`) | add-only, delete = tombstone |
| Lifts done | `history` | per lift (id = `sid|exercise`) | add-only, delete = tombstone |
| Ticked-off days | `completed` | **not synced**: derived from sessions since `cycleStart` (+ the old marks that have no session log, imported once) | — |
| Hints learned | `swipeLearned`, `wheelLearned`, `drawerSwipeLearned` | profile field | `true` wins |
| Sound, keep screen on | `sound`, `keepAwake` | **not synced** (this device's) | — |
| A workout in progress | `session` | **not synced** in v1 (this device's); its lifts sync as they're logged | — |

Ids: new records get their id where they're made; existing ones get **deterministic** ids from what already identifies them (a lift: `sid|ex`, a session: `startedAt ?? t`), so a first upload that's interrupted and retried can't duplicate anything, and re-completing an exercise in a workout updates its lift instead of adding one (which is what `completeExercise` does locally today).

## History that survives renames and deletes

1. **A session keeps a snapshot of what it was**: `title` (the workout's name when you finished it), plus `ref` (`{ routine, day }`, or the custom workout's id). Lifts already carry their own exercise, sets, reps and weight.
2. **Display rule**: a log shows its workout's *current* name while that workout exists (rename → old logs follow, and stay grouped together), and its snapshot `title` once it's deleted. One function, `logTitle(log)`, replaces `programWorkout(log).title` in Progress, Finish and ConfirmSheet. (Alternative: always the name at the time. See Open questions.)
3. **Deleting a workout you built is a tombstone** (`deletedAt`), locally and on the server: its logs keep a target, and an undo (`restoreCustom`) is just clearing it.
4. **Exercise ids are frozen**: today's names (`'BACK SQUAT'`) stay the ids forever. If the catalog ever renames one, it gets a display `label` in `data/index.ts`, and an `ALIASES` map sends an old id to its new one, so history, weights and pins from before still join up. Lifts also keep the name as logged.
5. Migration fills `title` on existing sessions from today's lookup (for custom workouts already deleted, it stays "Your workout": nothing better exists).

## Units

- Every stored weight keeps its unit: lifts get `wu: 'kg' | 'lb'`, sessions keep their volume's unit, working weights become `{ value, unit }`. Migration stamps the current `unit` on all of them (today everything is in it, since `setUnit` converts all).
- `unit` becomes a display setting: switching converts on screen (lifts: 1 decimal; working weights: to the plate step, 2.5 kg / 5 lb, as now) and writes nothing else. A weight you then set is stored in the unit you set it in.
- Graphs and PRs convert to the display unit before comparing.

## Server (Convex)

- `convex/auth.config.ts`: Clerk as provider, `domain` = `CLERK_JWT_ISSUER_DOMAIN` (set in the Convex dashboard, per deployment), `applicationID: 'convex'`; turn on Clerk's Convex integration for dev and prod. Client: `ConvexProviderWithClerk` inside the existing `ClerkProvider` (`main.tsx`), with `@clerk/react`'s `useAuth`. ([Convex: Clerk](https://docs.convex.dev/auth/clerk), [Clerk: Convex](https://clerk.com/docs/guides/development/integrations/databases/convex))
- `convex/schema.ts`:
  - `users`: `tokenIdentifier`, `seq` (bumped by every push; mutations are transactions, so it's a safe per-user counter), `createdAt`.
  - Typed tables for history: `workoutLogs`, `liftLogs`, and one `records` table for the small keyed data (`kind`: profile | weight | routine | pin | tweak | custom | cycle | freeze, `key`, `value` validated per kind with `v.union`).
  - Every row: `userId`, `id` (client id), `updatedAt`, `deletedAt?`, `seq`, `deviceId`. Indexes `by_user_id` (upsert) and `by_user_seq` (pull).
- Functions (`convex/sync.ts`): `head` (query), `pull({ since, cursor })` (query, paginated), `push({ protocol, changes })` (mutation, LWW per row, stamps `seq`). Every one starts with `requireUser(ctx)`: the user comes from the token only, never from arguments.
- **Protocol version**: an installed app runs an old build until it reloads (the "New version" toast), while Convex functions deploy separately. `push` and `pull` take `protocol`; the server accepts the current one and the one before, and answers an older one with `upgrade`, which shows the update toast and pauses sync (the data stays safe on the phone).
- Big first uploads go in chunks (a few hundred rows per mutation) to stay inside Convex's per-transaction limits.
- Deploy: the GitHub Pages workflow runs `npx convex deploy` (a `CONVEX_DEPLOY_KEY` secret) before `npm run build`, and the build gets `VITE_CONVEX_URL`. Local: `npx convex dev`.

## Accounts and devices

- **Local data per user**: `ironhanna:v2:<userId>` (+ its base, cursor and outbox state). The last user id is remembered (`ironhanna:last-user`), replacing today's `'1'`, so a launch with no signal opens that user's data.
- **Existing users** (data from before accounts): the first account that signs in on the device claims `ironhanna:v1` (migrated to v2: ids, units, titles) and uploads it.
- **New device**: after sign-in, the logo keeps spinning (App's `arriving` / `settling`) until the first pull has landed, then Home, or onboarding if the server has nothing. Otherwise someone with data gets onboarding.
- **Both sides have data** (two phones used before accounts): history is merged (union); for settings, the server's value wins where both have one.
- **Sign out**: if changes are still waiting, a confirm sheet first ("3 changes haven't synced. Sign out and lose them?"). Once everything is synced, the user's local copy is cleared (the server has it).
- **Another account signs in on the device**: it gets its own store; nothing of the previous user's is merged in.
- **Opened offline, back online later**: Clerk has to load before Convex gets a token. Spike: does `@clerk/react` retry its script when the network returns? If not, retry it on `online` ourselves.

## Sync status UI

One element, `SyncPill`, top centre under the status bar, outside the app's frame (like `UpdateToast`, so it doesn't recede behind a page sheet). Its icon and word morph between states (`MorphLabel`, rule 5); it comes and goes with a scale and fade (rule 3).

| State | When | Looks |
|---|---|---|
| hidden | online, nothing waiting | — |
| **Offline** | no connection for 2s (no flash when coming back from the background) | cloud-off icon, grey; stays while offline. Tap: a Silk sheet, "Saved on this phone. 3 changes will sync when you're back online." |
| **Syncing** | connection back, pushing and pulling | cloud-upload icon, turning; at least 600ms so it never flashes |
| **Synced** | both done | tick, accent colour; 1.2s, then the pill goes |
| **Sync paused** | server error or `upgrade` | warning icon; tap to retry, or the update toast |

- Ordinary syncing while online (each logged lift) stays silent. The pill only speaks around offline, reconnecting and success, as asked.
- "Connected" comes from the Convex client's connection state (WebSocket up), with `navigator.onLine` as a fast hint: iOS says online on gym Wi-Fi that has no internet.
- Settings → Account gets a line: "Synced 2 min ago" / "3 changes waiting".
- New animations (pill in/out, the morph, the turning icon) get rows in `dev-tools/accel-rows.js` and `npm run test:accel` (rule 7).

## Tests

- **Merge logic** (`src/sync/merge.ts`, pure): Playwright tests that need no browser: LWW, tombstones, drafts held, both-changed conflicts, interrupted first upload, unit migration.
- **E2E** (`VITE_FAKE_SYNC=1`, next to `VITE_FAKE_AUTH`): a fake server in the page that a spec can seed, read, slow down or fail. Flows: offline → Offline pill → log a workout → online → Syncing → Synced → the fake server has it; a new device downloads history before Home; rename and delete a workout you built, and its old logs keep their name; a cancelled drawer pushes nothing; kg ⇄ lb leaves history untouched; sign out with changes waiting asks first.
- **Server**: `convex-test` for `push` / `pull` (auth required, LWW, idempotent retry, `upgrade`).
- `npm run test:pwa`: the built app still opens offline with the Convex client in it.

## Steps (each one a PR that works on its own)

1. **Local model v2, no network**: ids, `updatedAt`, tombstones, units kept with weights, session title snapshot, `logTitle`, `completed` derived; migration from v1. The app behaves as before, except unit switching and history names.
2. **Per-user local data**: `last-user`, the v1 claim, sign-out clearing.
3. **Convex backend**: schema, auth, `head` / `pull` / `push`, deploy in CI.
4. **Sync engine**: base / diff / push / pull / hold, fake transport, merge tests.
5. **First sync**: upload for existing users, download-before-Home for new devices.
6. **Sync status**: `SyncPill`, the Settings line, the sign-out confirm, accel rows.

## Open questions

1. **Old logs of a renamed workout**: the current name (recommended above), or the name it had that day?
2. **A workout in progress on another device**: v1 keeps it on the device it was started on. Should starting a workout on the iPad and finishing on the phone work later?
3. **Sign out**: clear the local copy once synced (recommended: the phone may be shared), or keep it like today?
4. **Where the pill sits**: top centre on every screen (recommended, it's the only place a workout screen and Home share), or only in Home's header?

## Risks / spikes

- Clerk offline: does it come back by itself when the network returns (see Accounts)? Check in the simulator before step 2.
- localStorage size: base doubles the data, about 300 KB a year of training each. Fine for years; IndexedDB later if needed.
- Device clocks decide LWW. A phone with a wrong clock can win wrongly; acceptable for one person's devices.
