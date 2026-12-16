# The Mayorly connector

Mayorly's server is also a remote MCP server, so Claude, ChatGPT and any other agent that speaks MCP over HTTP can read the account's ledgers and change them, after the person signs in with the same Google account the app uses.

**Address:** `https://mayorly-api-production.up.railway.app/mcp`

A page for people is at `/connector` on the same host.

## Adding it

**Claude** (claude.ai, Claude Desktop, the phone apps; one setting covers all of them): Settings, Connectors, Add custom connector. Name it Mayorly, paste the address, leave the advanced fields empty, Add. Then Connect: a Mayorly page opens, Continue with Google, pick the account, and the browser comes back to Claude. In a chat, the tools menu turns the connector on.

**ChatGPT** (seen on a Plus account, December 2026; no developer mode needed): Plugins in the sidebar, Add, Add custom MCP server. Name it Mayorly, paste the address, leave Authentication on OAuth, tick the box about custom servers, Create as a plugin, then sign in the same way.

**Anything else:** add a remote MCP server at the address. It finds the sign-in on its own (below).

**Pick the Google account Mayorly uses** (Settings, Account in the app). Another account signs in too, as a new, empty Mayorly account, as it would in the app.

**Without Google:** the sign-in page also takes a link code. In Mayorly on a computer, Settings, Account, Link a phone gives eight characters; type them on the page instead. It is the same code the phone uses.

## The tools

Reads (marked read-only):

| Tool | What it answers |
|---|---|
| `mayorly_get_desk` | what the desk is doing now: running, paused or idle, focus, rest or couch, the task and its ledger, minutes done and left, which computer runs it, the task to switch back to, the coin balance, and when a computer last synced |
| `mayorly_list_entries` | open entries in the flow's order, grouped by ledger, with ids, estimates, due times and tomatoes; `ledger` filters (a code, a name, or `tray`), `limit` and `offset` page |
| `mayorly_list_ledgers` | code, name, criterion, open count, and whether its time pays coins |
| `mayorly_list_couch` | the couch list with time and coins taken, and the coins left |
| `mayorly_get_coins` | the balance and the latest coins in and out |
| `mayorly_get_plan` | the plan of a day, or up to 14 (`days`), in the account's time zone: planned blocks, Mayorly's events with their ids, outside busy time |
| `mayorly_list_history` | cleared entries, or the trash |
| `mayorly_get_record` | focus minutes by day and ledger, couch minutes by day |
| `mayorly_list_supersets`, `mayorly_list_market`, `mayorly_list_rules` | supersets; the market with its purchases; house rules and recipes |
| `mayorly_get_settings` | every setting, in the form `mayorly_update_settings` takes |
| `mayorly_list_api_keys` | the AI keys by provider and last four characters, never whole |
| `search`, `fetch` | ChatGPT's pair: words in titles to `entry:`, `couch:` and `ledger:` ids, and one of those in full |

Writes (closed world; the ones that delete are marked destructive, so an assistant can ask first):

| Tool | What it does |
|---|---|
| `mayorly_capture` | files a line as the capture box does by prefix (`WRK: ...`, `#home`, `~30m`, `couch: ...`); with `start` it also goes on the desk. The clerk does not file it: no AI runs on the server for this |
| `mayorly_clear_entry` | `entry/complete`: the entry's tomatoes are harvested; `mayorly_restore_entry` opens it again |
| `mayorly_start` | an entry or couch item onto the desk, as a pick in the app (`switchToAction`, so a swap-back keeps its clock); the couch needs a coin |
| `mayorly_pause`, `mayorly_resume` | `desk/pause` and `desk/resume` |
| `mayorly_update_entry` | an entry's title, ledger, estimate, notes (`notes` replaces, `append_notes` adds), checklist, switch rules, due, not before, up next, sittings, off the calendar, place in the flow. Notes it wrote over come back as `previous_notes` |
| `mayorly_create_entry` | a new entry with all of that at once |
| `mayorly_delete_entry`, `mayorly_restore_entry`, `mayorly_empty_trash` | to the trash; back from it, or open again after a clear; gone for good |
| `mayorly_move_to_couch`, `mayorly_update_couch_item`, `mayorly_remove_couch_item` | the couch list |
| `mayorly_create_ledger`, `mayorly_update_ledger`, `mayorly_delete_ledger` | ledgers, with `work` for the job's; a delete sends the entries to the tray, or into `merge_into` |
| `mayorly_control_desk`, `mayorly_start_mode` | skip, skip a rest, switch back, stand down; a ledger, blitz or a superset |
| `mayorly_save_superset`, `mayorly_delete_superset` | supersets |
| `mayorly_market` | add, update, remove, restore, buy, undo a purchase |
| `mayorly_add_event`, `mayorly_update_event`, `mayorly_delete_event` | the calendar; with `entry_id` an event is a pin. Planned blocks are derived, so moving one is pinning its entry |
| `mayorly_set_work_day`, `mayorly_outside_calendar` | a day off or on; rename, hide titles of, or stop reading an outside calendar |
| `mayorly_house_rule`, `mayorly_recipe` | the clerk's house rules, and recipes (`run` makes today's entry) |
| `mayorly_update_settings` | the account's settings, and a computer's own (below) |
| `mayorly_add_api_key`, `mayorly_remove_api_key` | AI keys, through the key vault (below) |

`REACHED` in `edit.test.ts` names, for every action of the reducer, the tool that carries it or the reason none does; a new action does not compile until it is there. What stays in the app: adding an outside calendar (its secret address never leaves the computer), an alarm sound of your own, the preferred AI model (per device), the calendar feed's address, signing out and deleting the account. Nothing grants coins.

Times are `YYYY-MM-DDTHH:MM` in the account's zone, or a day alone (the end of it for `due`, the start of it elsewhere), or ISO with an offset.

**A computer's own settings** (`DEVICE_SETTINGS`: hotkeys, sound, alarms, the auto switch rules) are never taken from a sync. So the connector writes a `settings/order` into `state.deviceOrders`: which computer (or all), and the change. A computer carries one out once, when a sync first brings it (`carryOut` in the reducer). A build older than that carries the order along without doing it.

**AI keys** (`keys.ts`) live in the key vault, not in the document. The server opens the vault's key through the escrow (`escrow.ts`) and seals or names a key the way a device does, so the devices take it at their next key sync. A vault only an old passphrase opens is refused. No tool returns more than the last four characters. A key given in a chat stays in that chat's history; Settings in the app is the private way.

## How it changes the account without losing work

Every write is one transaction on the account's row: read the document, run `migrate` and the core's own `reduce()` with a `Ctx` the server makes (the clock, `randomUUID`), and save it as the next revision. The computers and the phone see a revision they do not have at their next poll (a minute at most) and take it through `sync/replace` or `sync/merge`, as they would another computer's push. Beyond `settings/order`, nothing in `src/core` knows about the connector. After a change the plan is made again (`replanAction`), so the answer and the calendar feed are current.

Only the top-level keys the action changed are written back into the stored document (`writeBack` in `account.ts`). A newer app may have fields this server's copy of the core does not know; they ride along untouched.

**The desk.** One device runs the desk (`desk.device`), and a merge keeps the later claim. Two kinds of write:

- A write that does not touch the desk (a capture without `start`, editing or clearing an entry that is not on the desk) runs as the device `mayorly-connector` and claims nothing. The desk in the document is left exactly as it was, so the computer running it keeps its own when it merges.
- A desk action (start, pause, resume, clearing, refiling or deleting what is on the desk; `change` in `edit.ts` sees that the desk moved and runs the step again this way) acts as the device that ran the desk last: `ctx.device` is that device, and the action is preceded by `desk/claim` with that device's name and a `desk/tick`, as a press on that computer would be. The fresh claim wins the merge everywhere; on that computer the desk is its own again and its clock carries on, and on every other device it is held, as when you press something on another computer. An account whose desk never ran anywhere refuses desk actions.

The one race is the one two computers already have: the document on the server is up to 20 seconds behind a desk that is running (the apps push at most every 20 seconds), so a desk action lands on the desk as it was at the last push. Changes since then, a block that ended, a pick, are not lost; the later claim decides which desk wins, as between two computers.

A desk action that changes nothing (pausing a paused desk) writes nothing.

## Sign-in

The server is its own OAuth 2.1 authorization server (`server/src/connector/oauth.ts`), with Google as the way in:

- `/.well-known/oauth-protected-resource/mcp` (RFC 9728) names the resource and the server; `/mcp` without a token answers 401 with `resource_metadata` in `WWW-Authenticate`, which is how clients find it.
- `/.well-known/oauth-authorization-server` (RFC 8414): S256 only, the `iss` answer parameter (RFC 9207), `resource` checked (RFC 8707).
- `/oauth/register`: dynamic client registration (RFC 7591), public or with a secret. Redirects are https, or http to a loopback address (any port). Client ID metadata documents are not supported yet; Claude and ChatGPT both register.
- `/oauth/authorize` shows which app is asking and where it will be sent, then Continue with Google (the code flow, with a nonce and a cookie that binds the browser to the request) or a link code.
- `/oauth/token`: the code with PKCE; refresh tokens rotate on every use, a refresh token used again after a minute ends the whole grant, as does a code used twice.
- `/oauth/revoke` ends the whole grant.

Access tokens last an hour, refresh tokens 90 days. Only SHA-256 hashes of codes and tokens are stored. Every request looks the account up, so a deleted account answers 401, and Sign out everywhere (which bumps the token version) ends every connector's grant too.

Google: the connector signs in through a Google OAuth client of the Web application type, with `https://mayorly-api-production.up.railway.app/oauth/google/callback` as an authorized redirect. Its id and secret are `CONNECTOR_GOOGLE_CLIENT_ID` and `CONNECTOR_GOOGLE_CLIENT_SECRET` on Railway; without them the page offers only the link code. The desktop and phone clients cannot be used: Google accepts a server's redirect only for a Web client.

## Running it

- Tests: `cd server && npm test` (PGlite, Postgres in WebAssembly, so no database is needed; `connector/oauth.test.ts`, `connector/mcp.test.ts` and `connector/edit.test.ts`, including one through the real node server).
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
