# The Mayorly connector

Mayorly's server is also a remote MCP server, so Claude, ChatGPT and any other agent that speaks MCP over HTTP can read the account's ledgers and change them, after the person signs in with the same Google account the app uses. It is free, and no part of Premium ([premium.md](premium.md)).

**Address:** `https://mayorly-api-production.up.railway.app/mcp`

A page for people is at `/connector` on the same host.

## Adding it

**Claude** (claude.ai, Claude Desktop, the phone apps; one setting covers all of them): Settings, Connectors, Add custom connector. Name it Mayorly, paste the address, leave the advanced fields empty, Add. Then Connect: a Mayorly page opens, choose what Claude may do (below), Continue with Google, pick the account, and the browser comes back to Claude. In a chat, the tools menu turns the connector on.

**ChatGPT** (seen on a Plus account, December 2026; no developer mode needed): Plugins in the sidebar, Add, Add custom MCP server. Name it Mayorly, paste the address, leave Authentication on OAuth, tick the box about custom servers, Create as a plugin, then sign in the same way.

**Anything else:** add a remote MCP server at the address. It finds the sign-in on its own (below).

**What it may do.** The sign-in page asks: Read and change, or Read only. Read and change is chosen to begin with, and is what everything connected before there was a choice has. Read only sees all that the other does and can change nothing: the tools that change are not even shown to it. To change your mind, end it (Settings, Account, Who is signed in) and connect it again.

**Pick the Google account Mayorly uses** (Settings, Account in the app). Another account signs in too, as a new, empty Mayorly account, as it would in the app.

**Without Google:** the sign-in page also takes a link code. In Mayorly on a computer, Settings, Account, Link a phone gives eight characters; type them on the page instead. It is the same code the phone uses.

## The tools

Reads (marked read-only):

| Tool | What it answers |
|---|---|
| `mayorly_get_desk` | what the desk is doing now: running, paused or idle, focus, rest or couch, the task and its ledger, minutes done and left, which computer runs it, the task to switch back to, the coin balance, and when a computer last synced |
| `mayorly_list_entries` | open entries in the flow's order, grouped by ledger, with ids, estimates, due times and tomatoes, the `section` one stands in and its `priority` (1 the most, 2 or 3) where it has them; `ledger` filters (a code, a name, or `tray`), `priority` those of one level, `limit` and `offset` page |
| `mayorly_list_ledgers` | code, name, criterion, open count, whether its time pays coins, and the names of its sections in their order |
| `mayorly_list_couch` | the couch list with time and coins taken, and the coins left |
| `mayorly_get_coins` | the balance and the latest coins in and out |
| `mayorly_get_plan` | the plan of a day, or up to 14 (`days`), in the account's time zone: planned blocks, Mayorly's events with their ids, outside busy time |
| `mayorly_list_history` | cleared entries, or the trash |
| `mayorly_get_record` | focus minutes by day and ledger, couch minutes by day |
| `mayorly_list_supersets`, `mayorly_list_market`, `mayorly_list_rules` | supersets; the market with its purchases; house rules and recipes |
| `mayorly_list_chores` | the chores rests ask for, how often each repeats, whether missed ones add up, whether it is on the list now or the day it comes up, since when it is overdue and how many times it is to be done, when it was last done, and what the rest on the desk is asking for now |
| `mayorly_get_settings` | every setting, in the form `mayorly_update_settings` takes |
| `mayorly_list_api_keys` | the AI keys by provider and last four characters, never whole |
| `search`, `fetch` | ChatGPT's pair: words in titles to `entry:`, `couch:` and `ledger:` ids, and one of those in full |

Writes (never there for a connection that is read only; closed world; the ones that delete are marked destructive, so an assistant can ask first):

| Tool | What it does |
|---|---|
| `mayorly_capture` | files a line as the capture box does by prefix (`WRK: ...`, `#home`, `~30m`, `couch: ...`); with `start` it also goes on the desk. The clerk does not file it: no AI runs on the server for this |
| `mayorly_clear_entry` | `entry/complete`: the entry's tomatoes are harvested; `mayorly_restore_entry` opens it again |
| `mayorly_start` | an entry or couch item onto the desk, as a pick in the app (`switchToAction`, so a swap-back keeps its clock); the couch needs a coin. `task` is its name as the person said it (`taskAsked` in `src/shared/voice.ts`), so "switch to Baldur's Gate 3" is one call. Only a title that holds the whole name starts, small words that tell two apart ("Part A", "turn on") included. A name that fits several starts the one whose title begins with it, and the answer names the others; when none or several do, or no title holds the name, nothing changes and up to five `choices` come back to ask about, and a cleared or deleted one is named with how to bring it back. `task_id` when the agent has one, with or without the `entry:` or `couch:` that `search` puts before it |
| `mayorly_pause`, `mayorly_resume` | `desk/pause` and `desk/resume` |
| `mayorly_update_entry` | an entry's title, ledger, `section` (one its ledger has, by its name; null for none), `priority` (1, 2 or 3; null for none), estimate, notes (`notes` replaces, `append_notes` adds), checklist, switch rules, due, not before, `remind_at`, `alarm` (it rings until it is answered, through an iPhone's silent mode), `place` (one a task had before, by its name: "arriving at Home", "" takes it off), `repeat` (how often it comes back, in words: "every friday at 5pm"; "once" ends it) and `skip` (not this time), up next, sittings, off the calendar, place in the flow. Notes it wrote over come back as `previous_notes` |
| `mayorly_create_entry` | a new entry with all of that at once |
| `mayorly_create_entries` | up to 100 of those in one write, for a list out of a document or a plan. Says of each what became of it: made, with its id; there already (`already`), when an open entry has the same title, ledger and day; or why not, and the others are made all the same. The same list sent twice adds nothing twice |
| `mayorly_delete_entry`, `mayorly_restore_entry`, `mayorly_empty_trash` | to the trash; back from it, or open again after a clear; gone for good |
| `mayorly_move_to_couch`, `mayorly_update_couch_item`, `mayorly_remove_couch_item` | the couch list |
| `mayorly_create_ledger`, `mayorly_update_ledger`, `mayorly_delete_ledger` | ledgers, with `work` for the job's; a delete sends the entries to the tray, or into `merge_into`. `sections` are the headings its entries stand under, all of them in their order: a name that is left out goes, and its entries stay in the ledger without one; `{ "from": "Garden", "to": "Yard" }` gives one another name. `add_sections` and `remove_sections` are for one more or one less |
| `mayorly_control_desk`, `mayorly_start_mode` | skip, skip a rest, switch back, stand down; a ledger, the flow (`blitz`) or a superset |
| `mayorly_save_superset`, `mayorly_delete_superset` | supersets |
| `mayorly_market` | add, update, remove, restore, buy, undo a purchase |
| `mayorly_add_event`, `mayorly_update_event`, `mayorly_delete_event` | the calendar; an event may come back (`repeats` in words, with `until` or `times`), and `which` says whether one of them, that one and the later ones, or all are meant; with `entry_id` an event is a pin. Planned blocks are derived, so moving one is pinning its entry |
| `mayorly_set_work_day`, `mayorly_outside_calendar` | a day off or on; rename, hide titles of, or stop reading an outside calendar |
| `mayorly_house_rule`, `mayorly_recipe` | the clerk's house rules, and recipes: a task that makes itself on any days a task comes back on, or with a key, with its notes and checklist (`run` makes today's entry) |
| `mayorly_chore` | add chores (several in one call), reword, delete, done and not done. One is done once and off the list, unless `repeat` says how often in words ("every sunday", "every 3 days", "every month on the 1st"; "once" ends it); `day` puts it off to a day, or has it come up on one; `adds_up` has each one missed done by itself. `from_task` makes a chore of a task nobody has worked on, `to_task` a task of a chore. Done from a chat answers the rest that asked, and never moves the desk |
| `mayorly_update_settings` | the account's settings, and a computer's own (below) |
| `mayorly_add_api_key`, `mayorly_remove_api_key` | AI keys, through the key vault (below) |

`REACHED` in `edit.test.ts` names, for every action of the reducer, the tool that carries it or the reason none does; a new action does not compile until it is there. What stays in the app: adding an outside calendar (its secret address never leaves the computer), an alarm sound of your own, the preferred AI model (per device), the calendar feed's address, signing out and deleting the account. Nothing grants coins.

Times are `YYYY-MM-DDTHH:MM` in the account's zone, or a day alone (the end of it for `due`, the start of it elsewhere), or ISO with an offset.

**A computer's own settings** (`DEVICE_SETTINGS`: hotkeys, sound, alarms, the auto switch rules, the eye break) are never taken from a sync, unless the person made one universal (`core/scope.ts`; `same_on_every_device` in the answer, read from `state.common`). So the connector writes a `settings/order` into `state.deviceOrders`: which computer (or all), and the change. A computer carries one out once, when a sync first brings it (`carryOut` in the reducer). A build older than that carries the order along without doing it. One that is universal is changed in the document there and then (`state.common`), so every device that does not keep its own follows, and the order is only for one that does, or for an app from before there was a choice. Asked of the active computer alone, what that one keeps to itself (`desk.device.keeps`) is changed there and nowhere else. The other way round, a device may keep an account setting to itself: the server never sees which, except the timers of the device that runs the desk (`desk.device.own`). `mayorly_get_settings` gives both as `kept_to_itself`, and a change that cannot reach that desk is said in the answer.

**AI keys** (`keys.ts`) live in the key vault, not in the document. The server opens the vault's key through the escrow (`escrow.ts`) and seals or names a key the way a device does, so the devices take it at their next key sync. A vault only an old passphrase opens is refused. No tool returns more than the last four characters. A key given in a chat stays in that chat's history; Settings in the app is the private way.

## How it changes the account without losing work

Every write is one transaction on the account's row: read the document, run `migrate` and the core's own `reduce()` with a `Ctx` the server makes (the clock, `randomUUID`), and save it as the next revision. A computer hears of it at once: it keeps one request open at `GET /sync/wait?have=<revision>&device=<name>&desk=<id>` (`server/src/live.ts`, held up to 45 seconds, answered when anyone but that device writes; `desk`, the id its desk is claimed with, tells the server that this computer is up) and pulls when it is answered; the phone, and a computer whose request died, find it at their next poll, a minute at most. They take it through `sync/replace` or `sync/merge`, as they would another computer's push. The writer is stored with the revision as `connector:<agent>`, the name its client registered with (`src/shared/sync-writer.ts`), so the switch log says `Asked Claude` and the pet `Claude: on <task>`. Beyond `settings/order` and that name, nothing in `src/core` knows about the connector; a later claim in a computer's own name on a desk it runs is an act made for it elsewhere, and the reducer returns the events the act would have made there (`actedFor`), so it sounds and looks like one of the person's own. After a change the plan is made again (`replanAction`), so the answer and the calendar feed are current.

Only the top-level keys the action changed are written back into the stored document (`writeBack` in `account.ts`). A newer app may have fields this server's copy of the core does not know; they ride along untouched.

**The desk.** One device runs the desk (`desk.device`), and a merge keeps the copy that has the last word on it (`state.words`, `src/core/handover.ts`). Two kinds of write:

- A write that leaves the desk where it is (a capture without `start`, clearing an entry that is not on it, any edit: renaming what is being worked on, or filing it in another ledger, too) runs as the device `mayorly-connector` and says nothing to the desk. The computer running it keeps its own when it merges, with every hour it has counted since, under the names and ledgers its things have now (`relabelled`). What the tool answers, and what it refuses, is by the account as it is now all the same: a couch on a locked phone has taken coins since the document came.
- A desk action (start, pause, resume, clearing or deleting what is on the desk; `change` in `edit.ts` sees that the desk moved and runs the step again this way) acts as the device that ran the desk last: `ctx.device` is that device, and the action is preceded by `desk/claim` with that device's name and a `desk/tick`, as a press on that computer would be. That is the last word on the desk everywhere (marked `asked`); on that computer the desk is its own again and its clock carries on, and on every other device it is held, as when you press something on another computer. The clock is that computer's: it says its time in the request it holds open, so a PC two minutes ahead is not told of something in its past. An account whose desk never ran anywhere refuses desk actions.

Before a desk action, and in every read that shows the desk, the document's desk is made what it is by now (`asOwner`, `asNow` in `account.ts`):

- Held by another computer's copy: it runs, as it does over there.
- Left running by a computer that is not connected: it stopped when that computer was last heard from, or, with nothing to say when, where its last run is known to have begun. A Mac closed at six did not work until midnight. One closed or locked with its timer left going (Settings, Timer, Closed or locked; `run_when_closed` in the settings) says so in the desk itself: its block ran to its end, a rest may have followed, and the next one waits. A phone is locked most of the time, so its blocks are played out instead, for three weeks at most. A computer somebody used long after it last asked for news has not gone: an older app runs there, which never asks. The answer says when the computer is not connected: it takes the change up when Mayorly is next open there, and a block the agent started for it runs to its own end, with the next one waiting.
- Switched by the very prompt the agent is answering (the AI prompt rule does Alt+Q when you press Enter): back on the task the prompt was typed on, for two minutes. "Pause this" and "I'm done with this" mean that one, and Alt+Q afterwards leads back to it. Of several prompts to that agent the latest counts, and when an earlier one was typed on another task the summary says so and tells the agent to ask.

The one race is the one two computers already have: a desk action lands on the desk as the server last had it. A desk moved on its computer (another task, a pause, a block that ended) is pushed about a second later (`DESK_PUSH_MS` in `sync-client.ts`), anything else at most every 20 seconds, so the gap is that second unless the computer is offline. What changed in it is not lost; the later word decides which desk stands, as between two computers, and the clock of the other counts up to then.

A desk action that changes nothing (pausing a paused desk) writes nothing.

## Sign-in

The server is its own OAuth 2.1 authorization server (`server/src/connector/oauth.ts`), with Google as the way in:

- `/.well-known/oauth-protected-resource/mcp` (RFC 9728) names the resource and the server; `/mcp` without a token answers 401 with `resource_metadata` in `WWW-Authenticate`, which is how clients find it.
- `/.well-known/oauth-authorization-server` (RFC 8414): S256 only, the `iss` answer parameter (RFC 9207), `resource` checked (RFC 8707).
- `/oauth/register`: dynamic client registration (RFC 7591), public or with a secret. Redirects are https, or http to a loopback address (any port). Client ID metadata documents are not supported yet; Claude and ChatGPT both register.
- `/oauth/authorize` shows which app is asking and where it will be sent, then Continue with Google (the code flow, with a nonce and a cookie that binds the browser to the request) or a link code.
- Two scopes: `mayorly` (read and change) and `mayorly.read`. The page offers both where the client asks for the first or for none, and only the second where it asks for that alone. What was granted is in the token's answer (`scope`), is kept with the grant through every refresh, and `mcp.ts` goes by it: `readingOnly` registers the tools marked read-only and no other, and `save` refuses besides.
- `/oauth/token`: the code with PKCE; refresh tokens rotate on every use, a refresh token used again after a minute ends the whole grant, as does a code used twice.
- `/oauth/revoke` ends the whole grant.

Access tokens last an hour, refresh tokens 90 days. Only SHA-256 hashes of codes and tokens are stored. Every request looks the account up, so a deleted account answers 401, and Sign out everywhere (which bumps the token version) ends every connector's grant too. A client that registered and never finished a sign-in is taken away once nobody has used it for 90 days (`dropUnusedClients`).

Google: the connector signs in through a Google OAuth client of the Web application type, with `https://mayorly-api-production.up.railway.app/oauth/google/callback` as an authorized redirect. Its id and secret are `CONNECTOR_GOOGLE_CLIENT_ID` and `CONNECTOR_GOOGLE_CLIENT_SECRET` on Railway; without them the page offers only the link code. The desktop and phone clients cannot be used: Google accepts a server's redirect only for a Web client.

## Running it

- Tests: `cd server && npm test` (PGlite, Postgres in WebAssembly, so no database is needed; `connector/oauth.test.ts`, `connector/mcp.test.ts` and `connector/edit.test.ts`, including one through the real node server; `live.test.ts`, the held request; `connector/account.test.ts`, the desk a computer left running and names; `connector/live.test.ts`, the whole way from an agent's call to the desk of a computer running the app's own sync loop; `connector/story.test.ts`, random days of several devices and an agent, held to one account of every minute and coin: `FROM=1 STORIES=400` runs more, `SEED=17` one).
- Deploy: `cd server && npm run deploy`. It bundles `src/core` into the server, so **a change to `src/core` needs the server deployed again**, or the connector writes with the old rules. A schema bump in the app the server does not know makes the connector refuse (`ToolError`) rather than write.
- A client reads the tool list when it connects. After a deploy that adds tools, refresh or reconnect the connector in Claude or ChatGPT to see them.
- Try it: `npx @modelcontextprotocol/inspector` and the address.

## For the directories

Both Anthropic's connector directory and OpenAI's app directory review a connector before it is listed. Still to do:

- A privacy policy: `server/site/privacy.md`, served at `/privacy`, has a section on the connector.
- Terms of service: none yet.
- A logo: the founder's tomato, square, at a whole scale.
- A test account with sample data for the reviewers, and a short description with example prompts ("What am I working on?", "File WRK: send the invoice ~20m", "Pause my timer").
- A domain of Mayorly's own instead of the Railway address, verified where the directory asks.
- Google's OAuth consent screen published (out of testing) and verified for the `openid email profile` scopes, so people outside the test users can sign in.
- Client ID metadata documents (the 2026 MCP spec's preferred registration) may be asked for.
