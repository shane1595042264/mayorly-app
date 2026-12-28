# Architecture

**Status:** v0.1, Windows and macOS. Last updated 2026-10-19.

This repo is the application layer of Mayorly: the rules of the product as running code, and the clients on top of them. The design repo says what Mayorly is; this repo is what it does. The phone and anything that plugs in later sit on the same core and speak the same contract. The walkable pixel Mayor's Hall that was once to be a second client was dropped on 2026-11-23 (mayorly-design's decision log): Mayorly is a zero-friction desk for power users.

## Three layers

```
 clients            HUD overlay (this repo)   iPhone app (this repo)   mods via local API (later)
                          |                           |                            |
 contract           ------------------------ Bridge: actions in, snapshots and events out -----------
                          |
 host               main process: Engine (one true state, 1 s heartbeat), Store (atomic JSON), hotkeys, tray
                          |
 domain             src/core: model, planner, reducer, selectors, clerk, rules. Pure functions, no I/O.
```

**The domain owns every rule.** `reduce(state, action, ctx)` is the only way state changes. It takes the clock, an id generator and a random source as arguments, so it is deterministic and every rule is unit tested by moving a fake clock (see `src/core/core.test.ts`). It returns the new state and a list of HUD events (tomato minted, block started, swap, cleared, sitting ended).

**The host owns time and storage.** The Electron main process holds the only live copy of state, ticks the reducer once a second, persists after every change, and broadcasts snapshots. Renderers never compute anything that matters; they render snapshots and send actions. If a window crashes, nothing is lost.

**Clients are interchangeable.** `src/shared/bridge.ts` is the whole contract: `getState`, `dispatch`, `onState`, `onEvents`, `onCommand`, plus two window hints. The Electron preload implements it over IPC. `src/renderer/src/bridge/web.ts` implements it by running the same engine inside a browser tab, which is how the HUD is developed and screenshotted without Electron. The local sync API promised in the product spec is a third implementation over HTTP on `127.0.0.1`.

## The domain

Nouns are the spec's, unchanged:

| noun | in code | notes |
|---|---|---|
| journal entry | `Entry` | `ledgerId: null` means it is in the mail tray |
| ledger | `Ledger` | hard cap 9, carries a written criterion and a callsign (`LGL`) |
| hand-written ledger | `handWritten: true` | every ledger made in the app; the clerk may file into it, never rename, merge or delete it |
| clerk | `Clerk` interface, `prefixClerk` | mute; deterministic stand-in for the classifier, files by `legal:` prefix or `#tag`, logs in machine voice |
| desk | `Desk` | the one timer |
| sitting | `Sitting` | from deploy to stand down; the unit the long-grind bonus is counted over |
| tomato | minted in the reducer | one per `tomatoMs` of accumulated focus in a sitting |
| coin | `TokenTx` | one per tomato, never from ticking a box; spent one per leisure block |

New nouns this layer adds:

| noun | what it is |
|---|---|
| **flow** | open entries in order. Started, it runs top to bottom on the pomodoro timer (mode `blitz`). |
| **superset** | a rotation rule: slots (a ledger or a pinned entry, plus minutes), rounds, rest, round rest, fixed or shuffled order, and what to do when an entry is cleared mid-block |
| **mode** | how the planner picks the next block: `pomodoro`, `blitz`, `superset` |
| **block** | one stretch of focus or rest the desk is running now |
| **segment** | a closed interval of desk time against one entry and one ledger; the time-tracking record |

### The desk state machine

```
          deploy                     block ends (auto-start on)
  idle ----------> running <---------------------------------+
   ^                 |  ^  \                                  |
   |   stand down    |  |   \ block ends (auto-start off)     |
   +-----------------+  |    +--------> ready --- resume -----+
   |                hold| resume
   |                 v  |
   +-------------- paused
```

- **Timers are absolute.** A running block stores `runStartedAt` and `bankMs`; elapsed time is computed from the wall clock, never counted. Nothing drifts and a restart loses nothing.
- **Block ends are exact.** The heartbeat closes a block at its true end time, not at the tick that noticed, and can roll through several blocks in one tick.
- **Sleep is not desk time.** If the heartbeat sees a gap over two minutes the desk is paused at the last beat. On launch, a desk left running is paused at the last persisted beat. With Closed or locked on (`settings.runWhenClosed`), a computer that is closed or locked runs the block it is in to its end instead, and the next one waits.
- **Redeploying keeps the sitting.** Switching from a pomodoro to a superset mid-sitting keeps banked focus toward the three-tomato bonus.
- **Swaps keep the clock.** Swapping ledger or entry closes one segment and opens the next at the same instant; the block timer runs on.

### The planner

`src/core/planner.ts`, pure. `initialPlan` and `firstBlock` start a plan; `advance(plan, finishedBlock)` returns the next block or `null` when the plan is done.

| mode | after focus | after rest | when the entry is cleared |
|---|---|---|---|
| pomodoro | rest, long rest every Nth | focus on the anchor, or the next open entry in its ledger | stay in the ledger, block continues |
| blitz, the flow | rest, long rest every Nth | focus on the anchor, or the next open entry in the flow | next entry in the flow, block continues; flow clear when none is left |
| superset | rest, or round rest after the last slot, or done | the next slot | next entry in the same ledger, or jump to the next slot |

A superset slot that targets a ledger with nothing open still runs, as ledger time. "Practice dance for 25 minutes" does not need a task to exist.

## The HUD

The overlay is one transparent, frameless, always-on-top window. On Windows it covers a display's work area; on macOS, in field mode, it is only as big as the pet.

- **Field mode** is the resting state: the tomato and one number (`Pet.tsx`), a caption and a hop on hover, nothing else, on both desktops. On Windows the window ignores the mouse with move events forwarded, so the page can tell when the pointer is over the pet (`data-hit`) and only then catch clicks. The window is not focusable in field mode, so no keystroke ever lands in it by accident.
- **The pet goes anywhere on both.** Where the pet, its caption and the quick drawer sit is one set of functions (`src/shared/pet.ts`). On a Mac the shell makes them windows; on Windows the page draws them in the overlay, and drags the tomato itself.
- **Plus, deck and capture** make the window focusable and interactive, then hand focus back on close.
- **On macOS the window is a panel, and in field mode it is the pet.** A panel can take typing without Mayorly becoming the active app, so the app you were in keeps the menu bar and gets its keys back the moment the HUD closes. The process runs as an accessory (no Dock icon) and the window joins every Space and sits over fullscreen apps. In field mode the shell hangs a 220 by 64 point window off the tomato, on the side of the screen it is nearer; the tomato is a native drag region, and when a move settles the window is re-hung around it and the position saved to `hud.json`. Plus, deck and capture grow the window to the work area. Nothing is click-through on macOS. Hover comes from polling the cursor, because AppKit only sends mouse-moved events to the key window.
- **Depth is CSS 3D.** One perspective on the stage; panels are rotated planes, and the Plus slab is a real box with four edge faces. Panels lean toward the pointer through Motion springs on motion values, never React state.
- **One accent** (signal amber) means live or about to be picked. One shape rule: square corners, two chamfered corners on panels. One theme, because the overlay is always on top of something else; legibility comes from scrims and text shadow.

## Persistence

`%APPDATA%\Mayorly\mayorly.json` on Windows and `~/Library/Application Support/Mayorly/mayorly.json` on macOS, written to a temp file and renamed, debounced. It is written only when something in it changed. While the desk runs, the heartbeat goes into `beat.json` beside it every 15 seconds, and a launch takes whichever of the two was written last. An unreadable file is moved aside, never overwritten. The file carries a schema number and `migrate()` fills new fields without dropping anything.

The spec's target is SQLite with transactions. `src/main/store.ts` is the only module that knows the format, so swapping it touches nothing else. Segments are the one collection that grows without bound: about 230 bytes an interval, so a day of 60 or 70 switches is some 16 kB and a year of them about 6 MB, which is the trigger to move. The account's document on the server grows by the same, and has a limit (below).

## Account and sync

`server/` is mayorly-api: Hono on Node, Postgres, deployed on Railway from its Dockerfile. It mirrors the shanejli.com contract: the client brings a Google ID token, `POST /auth/google` verifies it against Google's key set, finds or creates the user, and returns a 30-day JWT. The desktop app gets the ID token the way an installed app does: the system browser signs in, Google redirects to a one-shot loopback server on 127.0.0.1 (PKCE), and the code is exchanged for tokens. The session is kept in `session.bin`, encrypted with the OS keychain.

Sync is one document per account with a revision (`GET`/`PUT /sync/state`). The main process pushes a few seconds after a change (at most every 20 s while a block runs, since the heartbeat changes state every second), pulls on launch and once a minute, and flushes once on quit. A `PUT` carries the revision it was based on; `409` returns the document that won, which enters this machine through `sync/replace` in the reducer. That action keeps this machine's own settings and pauses a desk left running elsewhere. The server stores JSON and a revision and holds no rules.

An account's document may be 32 MB (`STATE_LIMIT` in `server/src/document.ts`), counted unpacked. Every answer about the document says what the server takes (`takes`: the limit, and that it reads gzip) and how large it is (`bytes`), so a device packs a push over 64 kB only for a server that said so, and a server or an app from before either goes on as it did. Unpacking stops at the limit, whatever would have come of it. A device measures its document before it sends it: one past the limit is not sent, `SyncStatus` says the size, the limit, since when it is refused and what to do, and it is measured again every five minutes. A write made on the server itself (the connector, Siri) stops 256 kB short of the limit, so that the devices always have room to say something.

The first write of a day keeps the document as the day before left it, in the same transaction: `state_history`, packed, thirty for each account, gone with it. `npm run history` in `server/` puts one back as the next revision (`docs/operations.md`).

A session has an id in its token, and a row in `sessions` once it was heard of (`server/src/sessions.ts`), so a person's devices can be listed and one of them signed out. Only a row that says so ends a session; a missing one, as after a backup is put back, ends nothing.

When the server ends a session, the reason stays in `SyncStatus.endedAt` after the shell has let go of the token, over a restart as well, until somebody signs in again.

## How the rest of Mayorly plugs in

- **mayorly-design** is upstream of this repo. Rule changes start there and land here in `src/core/rules.ts`.
- **mayorly-assets** holds the founder's hand-drawn sprites; `npm run art` copies the ones that pass its standard into `src/renderer/src/assets/art`, and `lib/art.ts` finds them by slot id. The ledgers stand on his shelf in the Shelf tab (`prop2x4.bookshelf` bays), the desk prop switches to `desk.working` while the desk runs, coins are `icon.coin`. Nothing in the core changes for them.
- **mayorly-workshop** is parked; it was for outside artists.
- **The local sync API** is a small HTTP server in the main process that maps routes onto `engine.state` and `engine.dispatch`. The Bridge shape is already what it needs.

## Not built yet, on purpose

- Leisure: entertainment tags, buying time with coins, the couch countdown. The coin ledger is ready for debits.
- The classifier proper: induction and assignment. `Clerk` is the seam.
- Multi-monitor HUD (one display at a time today, picked from the tray).
- Signing: the Windows installer is unsigned until a certificate exists, the Mac build ad-hoc signed until a Developer ID does. Updates come from GitHub releases already (`src/main/updates.ts`), which on a Mac also needs that Developer ID.
