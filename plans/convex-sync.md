# Plan: sync each user's data to Convex (offline-first)

Branch: `claude/charming-brahmagupta-45e6fa`. **Status: steps 1–6 built (step 4's functions on your dev deployment; step 5 not yet tried against it); revalidated against main with Convex wired in (Dec 7). Open questions answered (see Decided).** Accounts are Clerk's (`src/lib/account.ts`); the data moves to Convex, per Clerk user. The app must keep working with no signal (a gym), and must say when it's offline, when it's syncing, and when a sync went through.

## Decided

| # | Question | Answer |
|---|---|---|
| 1 | Drafts in drawers | A draft layer of the store: in memory only, never persisted, never synced. Done commits it; any other close drops it. (See Drafts.) |
| 2 | Units | Every weight is stored **in kg**. The unit setting is display only; a weight entered in lb is converted to kg when it's saved. (See Units.) |
| 3 | Old logs of a renamed workout | The workout's **current** name. Deleted: **"Your workout"**. No name snapshot. |
| 4 | A workout in progress on another device | **No.** It stays on the device it was started on. |
| 5 | Sign out | **Clear** the phone's copy once everything is synced. |
| 6 | Where the status pill sits | **Next to the logo**, on Home's title row. |

## What the code does today (and why it matters for sync)

| Fact | Where | Consequence |
|---|---|---|
| All data is one JSON blob in localStorage (`ironhanna:v1`), no record ids, no timestamps | `store.ts` `KEY`, `setState` | Nothing to diff or merge by. Records need ids and `updatedAt`. |
| Drawers write their draft into the store live, and put the old values back on cancel | `WorkoutSheet.tsx:95, 770, 819`, `Session.tsx:238` (`restoreWeights`, `restoreRoutine`, `restoreCustom`, `restoreSessionEdit`) | Drafts are persisted (an app killed mid-draft keeps it) and would be synced (rule 2: a draft isn't committed). Drafts move to a layer of their own. |
| Switching kg ⇄ lb rewrites **every** history weight and every session's volume, rounded | `store.ts:402` `setUnit` | Lossy (back and forth drifts), and on two devices it would rewrite all history each time. Weights are stored in kg, and the unit only changes what's shown. |
| A logged workout's name is looked up live: `programWorkout(log).title` | `Progress.tsx:129`, `Finish.tsx:64`, `ConfirmSheet.tsx:77` | Rename a workout you built → old logs show the new name; delete it → "Your workout". That's the behaviour we want (Decided 3); sync must keep it working across devices. |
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

- **Where sync is (step 5: built, `src/sync/engine.ts`)**, kept with the data (`_sync`, so it follows the owner): **base**, for each record the time of the version the server is known to have, and **cursor**, the server's change number pulled up to. Not a copy of the data: a record whose stamp (step 2b) is later than its base — or that has no base, like everything from before sync — is **waiting**. Nothing waits in memory, so what's waiting survives the app being killed. Ten wheel ticks are one change: only the last stamp counts.
- **Push**: what's waiting, at most 500 at a time, each with its key, value (none if deleted), `updatedAt` = its stamp (0 for data from before stamps) and `deleted`. A deletion goes only for a record the server has. Then each pushed record's base becomes the time sent: the server has it, or a later version that the pull brings down.
- **Pull**: `head` is watched (a reactive query); when it passes the cursor — and after every push — the engine pulls pages until it has caught up. Per record: a local change that's later than the server's stays (and goes up next); otherwise the server's is taken, a tie too, with the server's stamp, so it isn't sent back. The server's time becomes its base. The same value coming back (our own change) changes nothing on screen.
- **Not while a drawer holds a draft**: what's pulled isn't applied while one is open (its Done would write over it — a draft holds whole slices); the engine tries again a second later. Pushing goes on.
- **A workout in progress**: its lifts aren't pushed until it's finished (Decided 4).
- **When**: 1.5s after something is kept (later changes join it), at once when the app goes to the background, when the browser comes back online, when `head` moves, and at start. A failure (unreachable, the server failed) tries again after 2s, doubling to a minute; a refusal (protocol) stops it.
- **Only while connected and signed in to Convex** (WebSocket up and `useConvexAuth().isAuthenticated`). The engine never leaves a mutation in Convex's own in-memory queue: what's waiting stays in our outbox until a push is acknowledged. That queue is lost when the app is killed, and its behaviour after a long offline stretch (an auth token that expired meanwhile, the order of replays) isn't something the plan should rely on.
- Why not Convex's own reactivity for everything: a reactive query over all history re-sends the whole result on every change, and still wouldn't cover offline. `head` + `pull(since)` sends only what changed.

## Drafts: a layer of the store that isn't saved or synced (step 1: built)

```ts
let saved: State                // persisted to localStorage (and, later, synced)
let drafts: DraftLayer[]        // in memory only: { keys, values } each
let state: State                // what getState() / useStore() return: saved with the drafts over it
beginDraft(keys: DraftKey[]): { commit(): void; discard(): void }
type DraftKey = 'weights' | 'routines' | 'pins' | 'tweaks' | 'custom' | 'session'
```

- `beginDraft(keys)`: while it's open, a write to one of its keys goes into the draft; every other key (a hint learned) goes to the saved data. Starting one changes nothing on screen.
- Every screen and helper reads the state with the drafts over it, so they show a draft without knowing about it: the actions stay as they are.
- `commit()` merges the draft into the draft under it, or into the saved data (one persist). `discard()` drops it. Ending one twice does nothing.
- The workout drawer (`WorkoutSheet`) begins its draft at the edit's **first change**, with the keys its source names (`draftKeys`): a routine's workout `routines, pins, tweaks, weights`; one you built `custom, pins, tweaks, weights`; today's workout `session, routines, pins, tweaks, weights`. Done (and "Every Time" / "Just Today", "Save Changes") commits; Cancel, "Discard Changes" or the drawer going any other way discards.
- A new workout of your own (Add your own, Copy) is made inside a draft that All workouts begins and hands to the drawer (`draft` prop), so it exists only once Done keeps it. Thrown away, it goes once the drawer has left (450ms), as before.
- Gone: `restoreWeights`, `restoreRoutine`, `restoreCustom`, `restoreSessionEdit`, the sources' `snapshot` and `discardNew`. The two sheets inside the drawer (an exercise's numbers, its wheels) already kept their own local drafts until their Done.
- Change from before: an app killed or reloaded mid-edit loses the edit (before, it was saved as you went). That is rule 2.
- CLAUDE.md rule 2 points at `beginDraft`. Tests: `saved(page)` reads what's kept, `live(page)` what the screen shows (`window.__ironhanna`, dev server only).

## What syncs, and how it merges

| Data | Today in `State` | Synced as (one record per…) | Merge |
|---|---|---|---|
| Routine and current week | `program`, `week` | profile field | LWW per field |
| Unit | `unit` | profile field | LWW (display only, see Units) |
| Weekly goal | `weeklyGoal` | profile field | LWW; unset = the path's days (`weeklyGoal()`) |
| When each routine's 8 weeks (re)started | `cycleStart` | per routine | LWW |
| Streak freezes | `freezes` | per week | add-only set |
| Working weights | `weights` | per exercise, in kg | LWW |
| Modifications to plans: added exercises and order | `routines` | per workout (`routineKey`) | LWW |
| Modifications to plans: always-swap | `pins` | per `pinKey` | LWW, delete = tombstone |
| Modifications to plans: sets / reps / rest | `tweaks` | per `pinKey` | LWW, delete = tombstone |
| Workouts you built | `custom` | per workout id | LWW, delete = tombstone (`deletedAt`), never removed |
| Workouts done | `sessions` | per session (id = `startedAt`) | add-only, delete = tombstone |
| Lifts done | `history` | per lift (id = `sid|exercise`) | add-only, delete = tombstone |
| Ticked-off days | `completed` | per program week (`done:<program>\|<week>`) | LWW. (Not derived after all: a week's count already joins these marks with its logged workouts, `weekDoneCount`, so two phones ticking different days offline still count right; deriving would have changed every place that ticks.) |
| Hints learned | `swipeLearned`, `wheelLearned`, `drawerSwipeLearned` | profile field | `true` wins |
| Sound, keep screen on | `sound`, `keepAwake` | **not synced** (this device's) | — |
| A workout in progress | `session` | **not synced** (this device's, Decided 4). Its lifts are held back and go up with its session when it's finished, so no other device sees half a workout | — |

**Records and stamps (step 2b: built, `src/sync/records.ts`).** Each synced slice splits into records keyed by what already identifies them in the store — no new id fields, so the same data gives the same keys on every device and a retried first upload can't duplicate anything: `profile:<setting>`, `weight:<exercise>`, `routine:<routineKey>`, `pin:<pinKey>`, `tweak:<pinKey>`, `custom:<id>`, `cycle:<program>`, `freeze:<week>`, `done:<program>|<week>`, `workout:<t>`, `lift:<t>|<exercise>`. Not synced (this phone's): `sound`, `keepAwake`, the workout in progress, `dataVersion`.
Whenever the saved data changes, the records that changed get a stamp — `{ at }`, or `{ at, gone: true }` for one deleted — saved as `_stamps` next to the data, in the same write. A draft's changes are stamped when it's committed; a cancelled one stamps nothing; the same data rebuilt (a migration) stamps nothing. Data from before stamps has none: older than any change. These are the `updatedAt` and tombstones sync settles versions by.

## History that survives renames and deletes

1. **Logs point at their workout by id, never by name**: a session keeps `{ program, day }` (for one you built, `day` is its id), as today. Lifts carry their own exercise, sets, reps and weight.
2. **Display rule (Decided 3)**: a log shows its workout's **current** name, so a rename carries over to old logs, and they stay grouped together. If the workout is deleted: **"Your workout"**. One function, `logTitle(log)`, used by Progress, Finish and ConfirmSheet in place of `programWorkout(log).title`. A rename on another device reaches old logs here as soon as it syncs.
3. **Deleting a workout you built is a tombstone** (`deletedAt`), locally and on the server, so the delete reaches every device and a log never points at an id that could be reused. Undo is clearing it.
4. **Exercise ids are frozen**: today's names (`'BACK SQUAT'`) stay the ids forever. If the catalog ever renames one, it gets a display `label` in `data/index.ts`, and an `ALIASES` map sends an old id to its new one, so history, weights and pins from before still join up.
5. A log whose workout or exercise is unknown on this device (made by a newer app version) still shows, as "Your workout" / its id, and is never dropped.

## Units (Decided 2): stored in kg, shown in the setting's unit (step 2a: built)

- **Every weight is kept in kg and never rewritten**: a working weight (`weights[exercise]`), a lift's `weight`, a session's `volume` and its PRs. The field names stay; their docs say kg. `dataVersion: 2` in the saved data marks the layout.
- **Saving**: the wheels work in the unit on screen; `setWeight` converts to kg (`toKg`, `kg = lb × 0.45359237`) and keeps it **unrounded**, so 225 lb is kept as 102.0583 kg and still shows 225 lb.
- **Showing** (`src/lib/units.ts`): a working weight shows exactly as set when it was set in your unit, otherwise at the nearest plate step, 2.5 kg / 5 lb (`shownWeight`); a logged weight to a tenth (`liftWeight`). A wheel that shows a rounded value saves nothing unless you change it, so switching back and forth can't creep.
- `unit` is a display setting: `setUnit` changes nothing else.
- PRs, volume and graphs work in kg; Progress, an exercise's page and Finish convert at the end.
- **Migration** (`migrate` in `store.ts`): data without `dataVersion` is version 1, in the unit it had. If that was lb, every working weight, lift, volume and PR is converted to kg once; either way it becomes version 2. It's written the next time anything is kept; until then each launch converts the old data the same way again, so nothing is converted twice.

## Server (Convex)

**Already on main** (your commits f5953f5, 21e4850): `convex` 1.51.1; `convex/auth.config.ts` (Clerk, `CLERK_JWT_ISSUER_DOMAIN`, `applicationID: 'convex'`); `src/lib/convex.tsx` (`convex`: a `ConvexReactClient`, or `null` without `VITE_CONVEX_URL`; `ConvexRoot`: `ConvexProviderWithClerk` inside `ClerkProvider`, in `main.tsx`); the deploy workflow (`npx convex deploy --cmd 'npm run build'` once `CONVEX_DEPLOY_KEY` is set, the plain build otherwise); the generated types. No functions or schema yet.

**Step 4 (built)**, checked against Convex's runbook and expert rules:
- `convex/schema.ts`:
  - `users`: `tokenIdentifier`, `seq` — one row per person, by Clerk's token (index `by_tokenIdentifier`), made by their first push. Account details stay in Clerk.
  - `records`: **one table for every kind** (changed from "typed tables for history": one upsert path, and one indexed pull by change number). `userId`, `key` (`<kind>:<what it is>`), `value` (optional: none when deleted), `updatedAt`, `deleted`, `seq`. Indexes `by_userId_and_key` (upsert) and `by_userId_and_seq` (pull).
  - `value` is `v.any()`, on purpose: it's the app's own data, which the server stores and hands back without reading; the protocol version covers it changing, and checking it field by field would turn an older app's extra field into a sync that never goes through. The envelope is checked instead (below).
- `convex/syncProtocol.ts`, shared with the app: `PROTOCOL` / `MIN_PROTOCOL`, `MAX_CHANGES` and `PAGE` (500), the record `KINDS`, size and time bounds, and `refusal()`: an app too old gets `{ refused: 'update-app' }`, one newer than the server `{ refused: 'server-behind' }` — nothing written either way.
- `convex/lib/auth.ts`: `caller(ctx)` (the token's `tokenIdentifier`, or "not signed in") and `userOf(ctx, token)`. No function takes a user id.
- `convex/sync.ts`:
  - `head({ protocol })` → `{ seq }`: the person's latest change number (0 for someone new).
  - `pull({ protocol, since })` → `{ changes, seq, more }`: up to `PAGE` changes after `since`, in order (the index range is bounded on both ends: `> since`, `<= user.seq`); `seq` is where the next pull starts.
  - `push({ protocol, changes })` → `{ seq, written, rejected }`: at most `MAX_CHANGES` (more is an error). Each record: the later `updatedAt` wins; a tie keeps the server's — so a retried push writes nothing, and every device ends up with the same version. Every write gets its own next `seq` (so pages never split a number). A malformed change (unknown kind, a kept one without a value, a time over a year ahead, a value over 64 KB) is turned away by key in `rejected`, and the rest still go through.
- `convex/env.d.ts` declares `process.env` (for `auth.config.ts`) for the functions' type check, without Node's types in the app; `convex/tsconfig.json` is the standard one.
- Tests: `convex/sync.test.ts` (vitest + convex-test, in memory): signed out gets nothing; each person sees only their own; order and numbering; the later change wins; ties and retries change nothing; deletions and coming back; pushes of 500 and pages of 500; malformed changes; the protocol refusals. `npm run test:convex` runs the type check and them. A Playwright unit test checks every kind the app makes is one the server takes.
- `convex/_generated/api.d.ts` lists the new modules. It was written here without `npx convex codegen` (which needs a Convex login): the CLI's file with its module list filled in, and `dataModel.d.ts` from the package's own schema template. Your next `npx convex dev` regenerates both; expect no change.
- Later, if needed: `@convex-dev/rate-limiter` on `push`; `@convex-dev/migrations` for reshaping server data.
- **Pushing it**: `npx convex dev --once` on your Mac (this container has no Convex login).

**The engine and the client.** The sync engine lives outside React (next to the store) and uses the `convex` client from `src/lib/convex.tsx`: `convex.watchQuery(api.sync.head, {})` for `head`, `convex.query(api.sync.pull, …)`, `convex.mutation(api.sync.push, …)`, `convex.connectionState()` / `subscribeToConnectionState` for Offline. Only React knows whether Convex has Clerk's token, so a small `SyncBridge` inside `ConvexRoot` hands `useConvexAuth().isAuthenticated` to the engine. With `convex` null (no URL: the e2e suite, a checkout without `npx convex dev`), sync is off and the app works on the device alone, as now.

**Keys and config, and where each lives**:
- `VITE_CLERK_PUBLISHABLE_KEY`: public, in `.env.production` (tracked). Unchanged.
- Clerk's secret key: `.env.local` on your machine (gitignored, `*.local`). Sync doesn't need it: Convex checks Clerk's tokens against Clerk's public keys.
- `CLERK_JWT_ISSUER_DOMAIN`: Clerk's Frontend API URL (not secret), per deployment: `npx convex env set …` (dev) and `--prod` (production), as `auth.config.ts` says.
- `VITE_CONVEX_URL`: public. Development: `.env.local`, written by `npx convex dev`. Live app: handed to the build by `npx convex deploy --cmd` in the workflow (not in `.env.production`).
- `CONVEX_DEPLOY_KEY`: secret; a GitHub repository secret only, never in a file.

**Watch out**: on your Mac, `.env.local` has `VITE_CONVEX_URL`, and the e2e suite's dev server loads it too, so today each e2e run opens a socket to the dev deployment (harmless now: nothing calls it). Step 5 sets `VITE_CONVEX_URL: ''` in `playwright.config.ts`'s `webServer.env` (a process variable wins over `.env.local`), so tests only ever talk to the fake server.

## Accounts and devices

- **Whose data (step 3: built)**: the data stays where it is (`ironhanna:v1`) and records its owner, `_owner` (the Clerk user id), in the same write. A launch with no signal shows the owner's data, whoever Clerk can't confirm yet: no separate "last user" key is needed. The account hands its `userId` to the store (`setOwner`, from `App`); the e2e stand-in is `user_test` (`ironhanna:e2e-user` to be someone else). Sync's base and cursor (step 5) will be saved with it, so they follow the owner too.
- **Existing users** (data from before accounts) (built): the first account that signs in on the device claims the data with no owner, and later uploads it.
- **New device** (step 6: built): a phone with nothing on it (not set up) waits for its first sync after sign-in — the logo keeps turning (App's `settling`, `useWaitForFirstSync` in `sync/run.ts`) — then the welcome and Home with the person's data, or onboarding if the server has nothing. It stops waiting as soon as the server can't be reached, or after 8s; anything that comes down later still arrives.
- **Both sides have data** (two phones used before accounts): history is merged (union); for settings, the server's value wins where both have one.
- **Sign out (Decided 5)** (comes with sync, steps 5 and 7: until then there's no "synced", so signing out keeps the data, as today): Sign Out first pushes whatever is waiting. Online and synced: the user's local copy (store, base, cursor) is cleared, then the sign-in screen. Changes still waiting (offline, or the push failed): a confirm sheet first, "3 changes haven't synced. Sign out and lose them?", with Stay signed in as the safe choice. A workout in progress is one of those changes: signing out drops it.
- **Another account signs in on the device** (built): it gets its own data — a fresh start (onboarding), or its own from an earlier time on this phone. The previous person's is set aside under `ironhanna:v1:<their id>`, whatever it holds, and comes back when they sign in again. Nothing is merged, nothing is lost; open drafts (theirs) are dropped.
- **Opened offline, back online later**: Clerk has to load before Convex gets a token. Spike: does `@clerk/react` retry its script when the network returns? If not, retry it on `online` ourselves.

## Sync status UI

One element, `SyncPill`, **next to the logo** on Home's title row (Decided 6): logo, "IronHanna", the pill, then Settings on the right. A new `titleBadge` slot in `Screen` (`UI.tsx`, beside `titleIcon` / `titleAccessory`). Its icon and word morph between states (`MorphLabel`, rule 5); it comes and goes with a scale and fade, and the title row makes room for it smoothly (rule 3). Centre the word on the icon by its capitals (rule 8).

- It's on Home only. Sync keeps running on every other screen; what happened there is shown when you're back on Home: you finish a workout offline, the signal returns during Finish, and Home shows Syncing → Synced once, not a sync you already missed.
- Scrolled down, the pill goes up with the large title; it doesn't move into the small nav bar.

| State | When | Looks |
|---|---|---|
| hidden | online, nothing waiting | — |
| **Offline** | no connection for 2s (no flash when coming back from the background) | cloud-off icon, grey; stays while offline. Tap: a Silk sheet, "Saved on this phone. 3 changes will sync when you're back online." |
| **Syncing** | connection back, pushing and pulling | cloud-upload icon, turning; at least 600ms so it never flashes |
| **Synced** | both done | tick, accent colour; 1.2s, then the pill goes |
| **Sync paused** | server error or `upgrade` | warning icon; tap to retry, or the update toast |

- Ordinary syncing while online (each logged lift) stays silent. The pill only speaks around offline, reconnecting and success, as asked.
- **Offline** is any of, for 2s: `navigator.onLine` false; the Convex client's `isWebSocketConnected` false; or our own push unanswered for 10s. Why all three (from the `convex` 1.51.1 client source, `browser/sync/web_socket_manager.ts` and `request_manager.ts`):
  - `isWebSocketConnected` only means the socket reached its "ready" state, not that the server answered lately. The server pings every 15s when idle, but the client gives up on a silent connection only after **60s** without a message. Gym Wi-Fi with no internet, or a lift, can look connected for up to a minute.
  - `navigator.onLine` alone is wrong the other way: iOS says online on Wi-Fi that has no internet.
  - Coming back: the client listens for the browser's `online` event and reconnects at once; otherwise it retries with a backoff from 1s up to 16s. Syncing can start as soon as it's connected and authenticated.
  - Convex's "inflight" counts include mutations not sent yet (and `hasInflightRequests` even ones done but not applied), so they can't tell "sent" from "waiting". Syncing / Synced come from our own push's promise, not from those counts.
- Settings → Account gets a line: "Synced 2 min ago" / "3 changes waiting".
- New animations (pill in/out, the morph, the turning icon) get rows in `dev-tools/accel-rows.js` and `npm run test:accel` (rule 7).

## Tests

- **Merge logic** (`src/sync/merge.ts`, pure): Playwright tests that need no browser: LWW, tombstones, drafts held, both-changed conflicts, interrupted first upload, unit migration.
- **E2E** (`VITE_FAKE_SYNC=1`, next to `VITE_FAKE_AUTH`): a fake server in the page that a spec can seed, read, slow down or fail. Flows: offline → Offline pill by the logo → log a workout → online → Syncing → Synced → the fake server has it; a workout in progress isn't on the server until it's finished; a new device downloads history before Home; rename a workout you built and its old logs show the new name, delete it and they say "Your workout"; a cancelled drawer leaves the saved store and the server untouched, and a reload mid-draft drops the draft; kg → lb → kg leaves every stored weight unchanged, and a weight set in lb is stored in kg and shows the same lb number back; sign out when synced clears the phone, with changes waiting asks first.
- **Server**: `convex-test` for `push` / `pull` (auth required, LWW, idempotent retry, `upgrade`).
- `npm run test:pwa`: the built app still opens offline with the Convex client in it.

## Steps (each one a PR that works on its own)

1. **Draft layer** (built): `beginDraft` / `commit` / `discard`, the drawers moved onto it, the `restore*` actions removed.
2. **Local model v2, no network** (built): (a) weights in kg, `dataVersion` and the migration; (b) records and their change stamps (`updatedAt`, deletions). The app behaves as before.
3. **Each account's data on the device** (built): the owner recorded with the data, the claim, another account's data set aside. (Sign-out clearing comes with sync.)
4. **Convex backend** (built; not yet pushed to a deployment): schema, `caller`, `head` / `pull` / `push`, the shared protocol, `convex/tsconfig.json`, convex-test tests. (The client wiring, Clerk auth config and deploy workflow were already on main.)
5. **Sync engine** (built): `src/sync/engine.ts` (what's waiting, push, pull, merge, retries, status), `records.ts`'s `applyRecords` (a record back into the store), the store's side (`kept`, `onKept`, `applyFromServer`, `_sync`), `sync/run.ts` (one engine while the signed-in person owns the data; `useSyncStatus` for step 7), two transports — Convex (`convexTransport.ts`: calls only while connected, 20s timeout; started by `ConvexSync` in `lib/convex.tsx` once Convex has the token) and the e2e fake server (`fakeServer.ts`, switched on per spec, `VITE_CONVEX_URL: ''` in the e2e dev server). Tests: the engine in Node (two phones, one server), and in the app (up, down, offline, server down across a reload, drafts holding back).
6. **First sync** (built): existing users' data goes up on their first sync (it's all waiting: step 5); a new device downloads before Home.
7. **Sync status**: `SyncPill` by the logo, the Settings line, the sign-out confirm, accel rows.

## Risks / spikes

- Clerk offline: does it come back by itself when the network returns (see Accounts)? Check in the simulator before step 3.
- localStorage size: base doubles the data, about 300 KB a year of training each. Fine for years; IndexedDB later if needed.
- Device clocks decide LWW. A phone with a wrong clock can win wrongly; acceptable for one person's devices.
