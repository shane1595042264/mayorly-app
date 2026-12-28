# The API

A plain way in for Shortcuts, Zapier, n8n, a script or a board on the wall: read your open tasks, add some, change, clear and reopen them. It is JSON over HTTPS, with a token you make yourself.

An assistant such as Claude or ChatGPT needs none of this, it has the connector ([connector.md](connector.md)). To only ever add a task there is an even simpler address ([adding.md](adding.md)).

## Start

1. In Mayorly open Settings and look for API (on a computer under Account and data, on a phone under In and out).
2. Give the token a name you will know again, choose Read only or Read and change, and press Make a token.
3. Copy it now: it is shown once. Mayorly keeps only a hash of it.

Everything below is under `https://mayorly-api-production.up.railway.app/v1`, and every request carries the token. The lines here take both from the shell:

```bash
export MAYORLY="https://mayorly-api-production.up.railway.app/v1"
export MAYORLY_TOKEN="YOUR TOKEN"
```

```sh
curl "$MAYORLY/tasks" -H "Authorization: Bearer $MAYORLY_TOKEN"
```

A token is a password to your list. End one in Settings and it stops working at once. Sign out everywhere ends all of them, and so does deleting the account. Settings says when each was last used.

## Reading

### Open tasks

`GET /tasks` gives the open ones in the order of the flow. All filters may be combined, and a filter that does not exist is an error, never ignored.

| Filter | What it does |
|---|---|
| `ledger` | A ledger's code, name or id. `tray` is what is filed nowhere. |
| `due_before` | Due before this moment: `2026-12-14T17:00` in your own time zone, a day (`2026-12-14`, which means before it begins), `today` or `tomorrow`. |
| `tag` | With this tag, the # left out. |
| `q` | Words that have to be in the title, notes, ledger, section or tags. `-word` leaves out, `~15` is for what fits in 15 minutes, `p1` is priority 1: the same as in the flow's own box. |
| `limit`, `offset` | 50 at a time unless you say otherwise, 200 at most. `next_offset` is there while there are more. |

```sh
curl -G "$MAYORLY/tasks" -H "Authorization: Bearer $MAYORLY_TOKEN" -d ledger=HOM -d due_before=tomorrow
```

```json
{
  "tasks": [
    {
      "id": "0b1f6a52-8f0e-4b8e-9a53-2f6f3d1f7f10",
      "title": "Water the ferns",
      "ledger": { "code": "HOM", "name": "Home" },
      "section": null,
      "state": "open",
      "position": 2,
      "estimate_min": 10,
      "due": "2026-12-14T23:59",
      "not_before": null,
      "remind_at": null,
      "alarm": false,
      "place": null,
      "repeat": "once",
      "up_next": false,
      "priority": null,
      "tags": ["garden"],
      "waiting": null,
      "one_piece": false,
      "session_min": null,
      "session_max": null,
      "off_calendar": false,
      "next_step": null,
      "notes": "",
      "checklist": [{ "text": "The one by the window", "done": false }],
      "switch_rules": [],
      "watch_stream": "by the rules",
      "tomatoes": 0,
      "on_desk": false,
      "created": "2026-12-14T15:00:00.000Z"
    }
  ],
  "total": 1,
  "time_zone": "America/Chicago"
}
```

Days and times are said as the clock on your wall has them, in `time_zone`. `section` is the name of the heading a task stands under in its ledger, and `priority` is 1, 2 or 3, where 1 is the most; both are `null` for most. `state` is `open`, `cleared` (then `cleared` says when) or `deleted`. New fields may be added at any time, so read past what you do not know.

### One task

The other lines here take the id of a task from the shell as well: `export ID="..."`.

```sh
curl "$MAYORLY/tasks/$ID" -H "Authorization: Bearer $MAYORLY_TOKEN"
```

### Ledgers

Each with its code, its name, what belongs in it and `sections`, the headings inside it in their order. Sections are made in the app.

```sh
curl "$MAYORLY/ledgers" -H "Authorization: Bearer $MAYORLY_TOKEN"
```

### The desk

What is being timed right now, on which device, and how long it has left. Looking starts, stops and takes over nothing.

```sh
curl "$MAYORLY/desk" -H "Authorization: Bearer $MAYORLY_TOKEN"
```

## Adding

`POST /tasks` with a line, as you would type it in Capture. A ledger's code in front, or with a section (`HOM/garden:`), a day, how often, a tag, an estimate and a priority (`p1`) are all read. A line that names no ledger waits in the tray, and the clerk on a computer files it.

```sh
curl "$MAYORLY/tasks" -H "Authorization: Bearer $MAYORLY_TOKEN" -H "Content-Type: application/json" \
  -d '{"line": "HOM: water the ferns #garden tomorrow", "notes": "The big one too."}'
```

Or with its fields:

```sh
curl "$MAYORLY/tasks" -H "Authorization: Bearer $MAYORLY_TOKEN" -H "Content-Type: application/json" \
  -d '{"title": "Book the dentist", "ledger": "HOM", "due": "2030-01-14T17:00", "checklist": [{"text": "Find the card"}]}'
```

```json
{ "ok": true, "new": true, "kind": "task", "task": { "id": "4a1c...", "title": "Book the dentist" } }
```

The status is 201 for one that is new. `kind` is `couch` for a line that begins with `couch:` and `chore` for one that begins with `chore:`; those have an `id` and a `title` in place of `task`.

Plain text works too, one task a line, for tools that can send nothing else:

```sh
printf 'dishes\nmop the floor\n' | curl "$MAYORLY/tasks" -H "Authorization: Bearer $MAYORLY_TOKEN" -H "Content-Type: text/plain" --data-binary @-
```

### Many at once

Up to 100 in a list, lines and objects mixed. One that cannot be made does not keep the others from it. `results` has the same order as what was sent.

```sh
curl "$MAYORLY/tasks" -H "Authorization: Bearer $MAYORLY_TOKEN" -H "Content-Type: application/json" -H "Idempotency-Key: move-in-2030" \
  -d '["HOM: buy boxes", {"title": "Call the movers", "ledger": "HOM"}, {"title": "Paint", "ledger": "Nowhere"}]'
```

```json
{
  "made": 2,
  "refused": 1,
  "results": [
    { "ok": true, "new": true, "kind": "task", "task": { "id": "...", "title": "buy boxes" } },
    { "ok": true, "new": true, "kind": "task", "task": { "id": "...", "title": "Call the movers" } },
    { "ok": false, "error": "No ledger is called \"Nowhere\". GET /v1/ledgers lists them." }
  ]
}
```

### Sending the same thing twice

Send an `Idempotency-Key`, any text of up to 200 characters that names this one request, and a retry adds nothing twice: each item that was made the first time comes back with `"new": false`. Without a key, the same line sent twice is two tasks.

## Changing

`PATCH /tasks/:id` changes only the fields you send.

```sh
curl -X PATCH "$MAYORLY/tasks/$ID" -H "Authorization: Bearer $MAYORLY_TOKEN" -H "Content-Type: application/json" \
  -d '{"due": "2030-01-15", "add_tags": ["phone"], "append_notes": "Ask for the morning."}'
```

| Field | What it is |
|---|---|
| `title`, `ledger` | Its name and where it is filed: a code, name or id, or `tray`. |
| `section` | The heading it stands under in its ledger, by name, or `null` for none. One that is not there is refused, and the sentence names those that are. |
| `priority` | How much it matters: `1` the most, `2` or `3`, or `null` for none. Of two that are due alike the calendar takes it first; it moves nothing in the flow. |
| `due`, `not_before` | A day (`2030-01-15`, which is the end of it for `due`) or a moment (`2030-01-15T17:00`) in your time zone, or `null` for none. |
| `remind_at` | When every device rings for it. |
| `alarm` | `true`: what it rings by is an alarm, which goes on until it is answered, on an iPhone through silent mode and Focus. Only with `remind_at` or a due with a time. |
| `place` | Where the iPhone rings for it, by the name of a place a task has had before: `Home` as one arrives, `leaving Home` as one leaves, `null` for nowhere. A new place is picked on the iPhone. |
| `repeat` | `every day`, `every other friday`, `every month on the 1st`, or `once`. With `skip` true one that comes back goes to its next day. |
| `estimate_min` | Minutes, or `null`. |
| `tags`, `add_tags`, `remove_tags` | All of them, or some more or fewer. |
| `notes`, `append_notes` | All of them, or a line at the end. |
| `checklist` | All of its steps in order, as `{"text": "Find the card", "done": false}`. |
| `add_checklist`, `check`, `uncheck`, `remove_checklist` | Steps to add, tick, untick or take off, by their words. |
| `next_step` | One line for where you left off. |
| `waiting_for` | What it waits for, in words: another task's exact title, or `someday`, or `null` to go on. It is out of the flow meanwhile. |
| `position` | Its place in the flow: `first`, `last` or a number from 1. |
| `up_next`, `one_piece`, `session_min`, `session_max`, `off_calendar` | How the calendar plans it: ahead of every due time, in one sitting, its shortest and longest sitting in minutes, or not at all. |
| `switch_rules`, `add_switch_rules`, `remove_switch_rules`, `watch_stream` | When to leave it for something else, as in its own sheet. |

A new task may have these too, apart from the ones that add to, take from or tick what is there already.

Clear it when it is done, which pays its coins as in the app:

```sh
curl -X POST "$MAYORLY/tasks/$ID/clear" -H "Authorization: Bearer $MAYORLY_TOKEN"
```

Open it again:

```sh
curl -X POST "$MAYORLY/tasks/$ID/reopen" -H "Authorization: Bearer $MAYORLY_TOKEN"
```

Move it to the trash, where it stays for thirty days. `reopen` brings it back from there too.

```sh
curl -X DELETE "$MAYORLY/tasks/$ID" -H "Authorization: Bearer $MAYORLY_TOKEN"
```

Clearing, reopening and deleting twice is the same as once. Nothing here starts, pauses or takes over the timer; only clearing the very task that is on the desk moves the desk on, as it would in the app.

## When something is wrong

The answer is always JSON with a sentence to read and a `code` to go by:

```json
{ "error": "This token can only read. Make one that can read and change in Mayorly's Settings, under API.", "code": "read_only" }
```

| Status | `code` | What to do |
|---|---|---|
| 400 | `bad_request` | The request itself cannot be read. The sentence says which part. |
| 401 | `unauthorized` | No token, or one that was ended. |
| 403 | `read_only` | The token may only read. |
| 404 | `not_found` | No such task or address. |
| 413 | `too_large` | More than 2 MB at once. |
| 422 | `refused` | It was understood and cannot be done: a ledger that is not there, a task in the trash. |
| 429 | `too_many` | Wait as many seconds as `Retry-After` says. |
| 500 | `failed` | Mayorly's own fault. Try again in a moment. |

An account has 600 requests that read and 300 that change in ten minutes, all of its tokens together. Adding a hundred at once is one.

## Being told

A token can name one address that is called when your list changes, so nothing has to ask every minute. In Settings, open the token, paste an address that begins with `https://` and press Set. You get a secret, shown once, and Mayorly calls the address there and then to see whether it answers.

```json
{
  "id": "5f0e6c1a-3a0e-4c67-9d8a-8a2a7c1f3b11",
  "at": "2026-12-14T15:10:00.000Z",
  "events": [
    { "type": "task.added", "task": { "id": "...", "title": "Water the ferns", "ledger": { "code": "HOM", "name": "Home" }, "due": "2026-12-14T23:59", "not_before": null } }
  ]
}
```

- `task.added`: new on the list, opened again or back from the trash. `task.cleared`: done. `task.changed`: another title, ledger or day. `task.deleted`: thrown away.
- That is all it says. Notes, checklists, estimates and time are never sent; ask for the task if you need them.
- What was done with the same token is not told to its own address, so that a script that answers a change with a change does not go round in circles.
- The first call has `"ping": true` and no events.
- Answer with any status from 200 to 299 within 10 seconds, and do the work after that. Anything else counts as not heard and is sent again, with the same `id`: after 10 seconds, a minute, 5 minutes, half an hour, then every two hours. What comes later waits behind it, so the order holds. After a day it is given up, which Settings says, with Try again. An answer of 410 gives it up at once.
- The address has to be a name on the internet, on the usual port. One that leads into a private network is refused, and a redirect is not followed.

### Whether it came from Mayorly

Each call has a header `Mayorly-Signature: t=1797000000,v1=5257a8...`. `v1` is the HMAC-SHA256 of the time, a dot and the body as it arrived, with your secret as the key. In Node:

```js
import { createHmac, timingSafeEqual } from 'node:crypto'

function fromMayorly(header, body, secret) {
  const { t, v1 } = Object.fromEntries(header.split(',').map((x) => x.split('=')))
  const mine = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')
  // Older than five minutes is somebody sending an old one again.
  return v1?.length === mine.length && timingSafeEqual(Buffer.from(v1), Buffer.from(mine)) && Math.abs(Date.now() / 1000 - t) < 300
}
```

## In Shortcuts, on an iPhone or a Mac

1. Add the action Get Contents of URL with `https://mayorly-api-production.up.railway.app/v1/tasks`.
2. Open its details. Under Headers add `Authorization` with `Bearer`, a space and your token.
3. To read, leave Method on GET. Add the action Get Dictionary Value for `tasks`, then Repeat with Each.
4. To add, set Method to POST and Request Body to JSON, with one Text field named `line`.

## In Zapier, n8n or Make

1. To add or read, choose the action for a web request (Webhooks by Zapier with Custom Request, HTTP Request in n8n) with the address, the method and the header `Authorization: Bearer YOUR TOKEN`.
2. To start something when your list changes, choose the trigger that catches a webhook, copy the address it gives you, and set it on a token in Mayorly's Settings.
