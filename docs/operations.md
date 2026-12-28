# Keeping Mayorly running

For whoever runs mayorly-api: what runs where, how to see whether it is up, what is backed up and how to put it back, what the limits are, and what to do when something breaks. How a release is made is in `docs/release.md`; what the server is, in `server/README.md`.

## What runs where

| What | Where | If it is gone |
|---|---|---|
| mayorly-api, one instance | Railway, project `mayorly`, service `mayorly-api`, deployed from `server/` with `npm run deploy` | the apps go on with the copy each has and send what changed once it is back; signing in, the connector, Siri behind a locked phone and feedback do not work meanwhile |
| Postgres | the same project, its own service with a volume | the same, and nothing is lost that a device has |
| The apps' updates | GitHub releases (`.github/workflows/dist.yml`) | the apps run on as they are |
| The Chrome extension | the Chrome Web Store | what is installed goes on |
| Google sign-in | Google | nobody new gets in; who is signed in stays in |

One instance on purpose: who is waiting at `GET /sync/wait` is known in memory (`server/src/live.ts`), so with two a change would reach only the devices held by the one that took it. The others would have it at their next look, a minute later.

Every device holds the whole document of its account, so the server is the meeting place and not the only copy. An account with one device, or with none left, has only the server's.

## Is it up

```
curl -s https://mayorly-api-production.up.railway.app/health
curl -s https://mayorly-api-production.up.railway.app/health/deep
```

`/health` is 200 when the server runs and reaches the database, and says which commit it is: `{"ok":true,"commit":"09889c5"}`. `commit` is null when the deploy did not say. Railway asks it before a deploy goes live and again and again after that; a server that keeps failing it is restarted by the restart policy.

`/health/deep` writes a row and reads it back, so it also fails when the database can be read but not written (a full disk): 503, or 200 with

| Field | What it is | When to look closer |
|---|---|---|
| `ms` | the write and the read together | over 500, more than once |
| `pool.waiting` | requests waiting for a connection to the database, of `pool.most` there may be | above 0, more than once |
| `rejections` | promises that failed with nobody waiting for them, since the start | above 0: the log says which |
| `upSeconds` | since the start | small, and nobody deployed |

An answer is shared for five seconds, so asking often costs nothing. Neither page says anything about anybody.

The log is on Railway: project `mayorly`, `mayorly-api`, Deployments, the active one, View logs. Lines begin with where they are from: `[api]`, `[db]`, `[health]`, `[crash]`, `[siri]`, `[feedback]`, `[apns]`, `[pocket]`, `[files]`.

**Crash reports.** `GET /crash`, signed in as an admin (`ADMIN_EMAILS`), lists what the apps sent, the latest first: version, commit, system, the kind of error, the frames of the stack, how often, first and last seen. A crash not seen before is also a `[crash] new in` line in the log. Kept 90 days after it was last seen.

What is in one is made in the app (`src/shared/crash.ts`) and read again by the same rules at the server: no message, no folder. A computer keeps it (`crashes.json` beside the save, eight at most, two weeks) and sends it once somebody has said yes: always, or this once. The iPhone and the browser keep none: they send one only when somebody presses Send a report on the screen that says Mayorly stopped (`src/phone/report.ts`). So a crash seen once may have happened to many who said nothing, and one that never comes is not a crash that never was.

To find the place: of the main process a frame has the function's own name and the line of `out/main/index.js`, which `git checkout <commit> && npm ci && npx electron-vite build` makes again. A page's frame has the function's name too (`keepNames`), and a line and a column of a file in `out/renderer/assets/`, where the code is packed into short names. One that begins with `Page` was no error in the code but a page that ended (`PageCrashed`, `PageOom`: out of memory) or stood still for 15 seconds (`PageHung`); its one frame, such as `page.deck`, only says which page.

Mostly the log on that computer says more, `logs/mayorly.log` in the data folder: ask whoever wrote for the lines round the time. It may hold the names of tasks, so by mail or as feedback, never in an issue.

## Backups, and how to put one back

There are three, for three kinds of trouble.

**1. The server's own: an account's last 30 days.** For an account whose document went wrong and was taken in by all its devices. The first write of a day keeps what the day before left (`state_history`, `server/src/history.ts`), 30 copies for each account, packed, only of days on which something changed (by UTC). They go with the account when it is deleted.

They are on the same disk as the account itself, so they are no help when the database is lost. That is what the next one is for.

To see them and put one back, from a computer with this repository and the Railway CLI linked to the project:

1. The database has to be reachable from outside: in Railway, Postgres, Settings, Networking, Public Access. If it was off, turn it off again at the end.
2. `cd server`
3. `railway run --service Postgres npm run history -- <account id or email>` lists the copies: day, revision, size. It prints nothing of what is in them, nor the database's address.
4. `railway run --service Postgres npm run history -- <account id or email> --put-back <revision>`

It overwrites nothing. The copy becomes the account's next revision, and what was there until then is kept as a copy too, so it can be put back the same way. The devices take it at their next look at the server, a minute at most once they are open. What a device did and had not sent yet is merged in. Time on the desk stays, since each device has its own record of it; a task cleared since that day is open again and its coins are paid when it is cleared again.

**2. Railway's: the whole disk of the database.** For a lost or broken database. See the clicks below; it is off until somebody turns it on (databases made from a template in a Pro workspace start with it on). Daily copies are kept 6 days, weekly ones 27, monthly ones 89.

To put one back:

1. Railway, project `mayorly`, Postgres, Backups.
2. Find the backup by its date and press **Restore**.
3. Press **Details** at the top of the project and look at what would change: a new volume with the backup's date for its name. The one in use now stays, unmounted.
4. Press **Deploy**.
5. Ask `/health/deep`. Then open Mayorly on a computer and look at its Account in Settings: it says when it last synced.

Devices that were ahead of the backup notice that the server went back, and merge what they have into it. Nothing has to be done on them.

**3. On each computer.** The save and its daily copies, in `backups/` beside it (`src/main/store.ts`), and Export in Settings. Settings, Account and data, Copies of your tasks lists these and, signed in, the account's last 30 days (`GET /sync/history`), says what is in one and puts it back; the other devices follow. The steps above are for an account nobody can open Mayorly on.

## Limits

| What | How much | Past it |
|---|---|---|
| An account's document | 32 MB, counted unpacked (`STATE_LIMIT`, `server/src/document.ts`) | a push is refused with 413; the app says how large it is and what to do, keeps everything on the device, and sends it once it fits |
| What the connector or Siri writes | the same, less 256 kB, so that the devices always have room to say something | the agent is told that the account is full; Siri opens Mayorly |
| A picture or a file on a task | 10 MB each, 100 MB an account (`FILE_MAX` and `ACCOUNT_MAX`, `src/shared/files.ts`), 20 a task, 4 of an account going up at once | 413 or 429; the file stays on the device it was added on, which says so under the task and tries again now and then |
| Documents read at once | 4 | the others wait their turn |
| Connections to the database | 5 | requests wait: `pool.waiting` |
| What a closed iPhone asks for (`POST /pocket`) | 30 a minute for a phone | 429; it keeps what it has set and asks another time |
| Sign-ins; link codes | 30; 20 in ten minutes from one address | 429 |
| Crash reports | 16 kB, 20 an hour from one address, 2,000 an hour and 2,000 different ones in all | 413 or 429 |
| Feedback | 12 MB with its picture; 20 an hour and 60 a day from one account, or from one address where nobody is signed in; 100 an hour from one address in all; 60 an hour and 200 a day from everybody who is not signed in together | 413 or 429, with a sentence that says which |

An address is what Railway's edge saw (`x-real-ip`), and of an IPv6 one the first half, which is one home (`addressOf`, `server/src/limits.ts`). The counts are in memory: a restart forgets them. Whoever is signed in is never kept out by what others send without an account.

A document over 64 kB goes packed (gzip) both ways, about a sixth of its size. An older app sends and gets it as it is.

What makes a document grow is time on the desk: an interval is about 230 bytes and is never thrown away, so a day of 60 or 70 switches is about 16 kB and a year of such days about 6 MB. 32 MB is some five years of that. Before the first account comes near it, old intervals need a place of their own outside the document.

How large the accounts are, without looking into any:

```sql
SELECT pg_size_pretty(max(bytes)::bigint) AS largest, pg_size_pretty(sum(bytes)::bigint) AS together, count(*) FROM states;
SELECT pg_size_pretty(pg_total_relation_size('state_history')) AS copies;
```

The disk needs room for the accounts and about five times as much again: thirty packed copies of each.

A document of 27 MB takes the server about 160 MB of memory for a third of a second. Four at once are over 600 MB, so give the service a gigabyte before accounts are that large.

## The iPhone while Mayorly is closed

How it works and how the key is made is in `docs/phone.md`, While Mayorly is closed. What there is to it here:

- **The variables** `APNS_KEY`, `APNS_KEY_ID` and `APNS_TEAM_ID` go together. With none of them the server sends nothing, says nothing about it and answers `POST /pocket` as ever, which is what the phone asks when iOS lets it. With some of them, or a key that is none, one line at the start says what is missing: `[apns] nothing is sent to iPhones: APNS_KEY_ID is missing`. The key itself is never in the log.
- **The table `pockets`** has a row for each phone that is signed in: where Apple reaches it, the token of its lock screen, its name and Mayorly settings (the same `siri.json` that a command to Siri brings), and when it last had an answer. A row goes with a sign-out, with the account, when Apple says that the token is no more, and a month after the phone was last there. One whose sign-in was ended from elsewhere (Sign out everywhere, or that device signed out) is told nothing from that moment on. A token is of no use without the key.
- **How much is sent.** Eight seconds between two pushes to a phone at least, and half an hour where it can wait. `POST /pocket` answers 30 times a minute for a phone, then 429. A push that Apple did not take is tried again four times, further and further apart (30 seconds to 4 minutes); after that the next change, or the phone's own look, brings it. What each phone was told last is in memory: after a new start, a phone whose account was written since it last had an answer is told once more.
- **In the log** `[pocket]` lines say that Apple refused something and with which of its words, never what for or for whom. `BadEnvironmentKeyIdInToken`: the key is for Apple's other environment (step 6 there). `InvalidProviderToken`: `APNS_KEY`, `APNS_KEY_ID` and `APNS_TEAM_ID` do not belong together, or the key was revoked. `TopicDisallowed` or `DeviceTokenNotForTopic`: Push Notifications is not ticked for `app.mayorly`, or `APNS_TOPIC` is another app's.
- **Deploy it again after a change** to `src/phone/alarms.ts`, `course.ts`, `glance.ts` or `outside.ts`: the server has them bundled, and would set on a closed phone what the page no longer does.
- **Turning it off** for a while: take `APNS_KEY`, `APNS_KEY_ID` and `APNS_TEAM_ID` out. Phones go on by looking for themselves.

## Pictures and files

What people put on their tasks is in the table `files`: one row for each file of an account, with its bytes in `data` (`bytea`), its size in `bytes`, when it came and since when no task names it. The document only names them. They are the one thing here that grows by megabytes, so they are what fills the disk first.

What they take: up to 100 MB an account. Ten full accounts are a gigabyte, a hundred are ten. Railway's backups hold them too, so each costs its size again for every backup that has it. An account's copies of the last 30 days (`state_history`) hold names only.

Three things keep it down. The same file twice in an account is one row. Once a day, and at every start, the server looks which files a document still names; one that has been without a task for 30 days goes (the trash counts as a task, so what is in it can always be put back). And with an account all of its files go at once.

How it is counted: the same look writes a line to the log.

```
[files] 412 files, 380 MB, of 23 accounts
```

Past 2 GB together it is written as a warning and says so (`ALARM`, `server/src/files.ts`), which is the time to look at the disk. Railway tells nobody of a line in the log, so look at it when you look at the disk: Railway, Postgres, the volume, its size.

To see more, without looking into any:

```sql
-- What the table takes on the disk, and what the files in it add up to.
SELECT pg_size_pretty(pg_total_relation_size('files')) AS on_disk, pg_size_pretty(sum(bytes)::bigint) AS files, count(*) FROM files;
-- The largest accounts, by their ids.
SELECT user_id, count(*), pg_size_pretty(sum(bytes)::bigint) AS together FROM files GROUP BY user_id ORDER BY sum(bytes) DESC LIMIT 10;
-- What goes by itself within the next 30 days.
SELECT count(*), pg_size_pretty(sum(bytes)::bigint) AS together FROM files WHERE unnamed_since IS NOT NULL;
```

`on_disk` stays as it was after files went: Postgres keeps the room and uses it for the next ones. Only `VACUUM FULL files` gives it back, and nobody can send or get a file while that runs.

When the disk gets full: make the volume larger first, since that takes a minute and nothing is refused meanwhile. If it is one account, look whether it is a person (`GET /files`, as that person, lists ids and sizes and nothing else). If people really use it, the bytes belong in a store for files (Railway's buckets, or any that speaks S3) under the same ids, and the table keeps the sizes; only `server/src/files.ts` would change. Never delete rows by hand to make room: a device that has the file sends it again only when it finds it missing, and one that does not has lost it.

A file somebody is missing: it is on the device it was added on until that says it was sent (nothing under the task means that it was). `SELECT bytes, created_at, unnamed_since FROM files WHERE id = '...'` says whether it got here; its id stands in the export of that person, under `files` of the task.

## When something breaks

**`/health` does not answer, or is not 200.**
1. Railway, `mayorly-api`, Deployments: is the active one Crashed, Unresponsive or Building?
2. View logs. `[db]` lines saying that it tries again mean that Postgres is not there: look at Postgres first. The server goes on trying, a minute apart at most, and is up by itself once the database is.
3. Crashed with nothing wrong at the database: **Restart**. If it came with the last deploy, open the one before it in the list and choose **Redeploy** or **Rollback** from its menu. The tables are only ever added to, so an older server runs on them.

**`/health` is fine and `/health/deep` is 503.** The database can be read and not written, which is most often a full disk: Railway, Postgres, the volume, its size. What took it is most likely the pictures and files, above. Volumes can be made larger there while they run, never smaller.

**People say that their devices do not agree.** Ask what Settings, Account says on each. "Signed out": sign in again. "This account is ... MB": the limit, above. Anything else: the log at that time, then the account's copies, above.

**An account is wrong on every device.** Its copies, above. A single task needs none of it: History on the Flow tab has everything cleared and the trash, and brings either back.

**Somebody lost a device.** `GET /auth/sessions` lists who is signed in to an account and `DELETE /auth/sessions/:id` signs one out, both as that person. Until the apps show the list: Settings, Account, Sign out everywhere on a computer.

**The board fills up with nonsense.** The limits above hold it to 200 a day from people without an account and 60 from one with. To stop it altogether for a while, take `JIRA_TOKEN` out of `mayorly-api`'s variables: feedback then answers that it is not set up, and nothing else changes. An account that does it can be deleted by its id in the table `users`; its feedback goes with it, the tickets stay.

**Somebody reports a hole.** It comes as a ticket labelled `private` (feedback that begins with Private) or, once that is turned on, as a report on GitHub, Security, Advisories. Answer that it was read. Mend it on `main` with a commit message that says what is now so and not how it could be used, since the repository is public and the release takes some 13 minutes to go out. A hole in the server is deployed first, then pushed.

**Somebody says that all their tasks are gone.** They are on that computer still, or in the account. A save that cannot be read, or that is missing where there was one, is put aside or looked for in `backups/`, and Mayorly says which copy it opened with (`trouble` in `src/main/store.ts`). In the data folder: `mayorly.json` is the save, `mayorly.unreadable-<time>.json` one it could not read, `backups/` the copies. With an account, signing in again brings everything back. Never delete that folder to put it right.

**A window of Mayorly that is gone.** A page that dies or stands still is started again by itself: at once the first three times, then after 1, 2, 4, 8 and 10 minutes, and a notification says so once. The log has `render-process-gone` with the reason. Reasons that come again and again are `oom` (no memory left) and `launch-failed` (often a security program on Windows).

**A key was seen by somebody.** Change it at whoever gave it out, then in Railway, `mayorly-api`, Variables. A new `JWT_SECRET` signs everybody out. The AI keys people sync are sealed under `ESCROW_SECRET`, or under `JWT_SECRET` where there is no such variable: then set `ESCROW_SECRET` to the old `JWT_SECRET` at the same time, or no device can open the synced ones any more. The keys on each computer stay there either way.

**A deploy stopped with a plan.** Somebody changed a setting on Railway's dashboard, or `server/.railway/railway.ts` was edited. `docs/release.md`, The server.

## Only the maker can do these

### Proposed: settings of the service

Not applied. In `server/.railway/railway.ts`, `deploy` as it should be:

```ts
        deploy: {
          healthcheckPath: '/health',
          restartPolicyType: 'ALWAYS',
          drainingSeconds: 15,
        },
```

- `restartPolicyType: 'ALWAYS'` instead of `'ON_FAILURE'` with `restartPolicyMaxRetries: 3`. Railway restarts a server that keeps failing `/health`, and it fails while the database is away: as it is now, a database gone for some minutes uses up the three restarts, and then nothing starts the server again until somebody looks. It needs a paid plan; on the free one, `'ON_FAILURE'` with `restartPolicyMaxRetries: 10` is the most there is.
- `drainingSeconds: 15`. Railway gives an old server 0 seconds after it is asked to stop unless told otherwise, so what is being written then is cut off. The server needs 10 at most (`stop` in `server/src/index.ts`).
- No `overlapSeconds`: with two servers at once a change reaches only the devices held by one of them (above).

Then `cd server && npm run deploy -- --dry-run` shows the plan, and `npm run deploy -- --settings` applies it and deploys.

### Turn on the database's backups

1. Open railway.com and the project `mayorly`.
2. Click **Postgres**, then the **Backups** tab.
3. Choose the schedule and tick **Daily**, **Weekly** and **Monthly**. All three can be on at once.
4. Press **Create Backup** once, so that there is one from today.
5. Look again the next day: there should be a second one.

Wiping the volume deletes its backups as well. Twice a year, try one: on a backup's row, the menu with three dots, **Restore into new service**, look whether it starts, and delete that new service again.

### Have somebody outside look whether it is up

Railway does not tell anybody that a service is down, and a server cannot say so itself. Any uptime service will do; UptimeRobot's free plan looks every five minutes and sends a mail.

1. Make an account at uptimerobot.com.
2. **New monitor**, type **HTTP(s)**.
3. URL: `https://mayorly-api-production.up.railway.app/health/deep`
4. Name: `mayorly-api`. Interval: 5 minutes.
5. Alert contact: your mail. Save.
6. A second one of type **Keyword**, only if you want to be told of a wrong answer as well: the same address, alert when `"ok":true` is not there.

### Turn on what GitHub looks after

All three were off on 2026-12-28. On github.com, the repository, **Settings**, then **Advanced Security** in the list on the left:

1. **Private vulnerability reporting**: Enable. `SECURITY.md` sends people there, and without it the button they look for is missing.
2. **Dependabot alerts**: Enable. Tells of a package with a known hole.
3. **Dependabot security updates**: Enable. Makes the pull request that mends it, without waiting for the week. The weekly ones (`.github/dependabot.yml`) come without any of this once the file is on `main`.

### Hear of a failed deploy

1. Railway, project `mayorly`, **Settings** at the top right, **Webhooks**.
2. Paste the address of a Slack or Discord webhook, choose the deployment events, **Save Webhook**, then **Test Webhook**.

### The commit in `/health`

It is null until the deploy passes it on: `server/scripts/deploy.mjs` has to write the commit into the staged `Dockerfile`, at `ARG MAYORLY_COMMIT=""`. Until then it can be set by hand as the variable `MAYORLY_COMMIT` of the service, and is then wrong after the next deploy, so better not.
