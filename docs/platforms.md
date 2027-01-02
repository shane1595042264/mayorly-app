# Mayorly on every platform

One list, one timer and one account, on whatever somebody has at hand. This page is for whoever builds Mayorly: what there is on each platform and what there is not, what the browser version is meant to be, and the pipeline each of them has.

## What there is

| | What it is | Where it comes from today |
|---|---|---|
| **Mac**, **Windows** | the whole of Mayorly, with the tomato over every app | GitHub releases, and it updates itself |
| **Linux** | the same app; [linux.md](linux.md) has what a Linux desktop cannot do | GitHub releases (deb and AppImage), and it updates itself |
| **iPhone** | an app of its own around the same rules, with widgets, the lock screen, Siri and alarms; [phone.md](phone.md) | `npm run ship:ios`; its page updates over the air |
| **iPhone Duo** | the iPhone app: closed it keeps clear of the strip with the clock, open it shows two pages, the desk on the left and the rest on the right; [phone.md](phone.md#on-an-iphone-duo) | the same |
| **Android** | the iPhone app's page in an Android app, with widgets and alarms; [android.md](android.md) | built and opened on every release, and signed once there is a key; in no store |
| **Browser** | the same page with nothing to install; below | live on the server, and it opens with no network |
| **Apple Watch** | the desk, the first tasks of the flow, a chore, a line to add, four faces; [apple.md](apple.md) | built on every release; in no store |
| **Apple Vision Pro** | the desk, today, a line to add, and a clock to leave in the room; [apple.md](apple.md) | built on every release; in no store |

| | Mac | Windows | Linux | iPhone | Android | Browser | Watch | Vision Pro |
|---|---|---|---|---|---|---|---|---|
| Tasks, ledgers, sections, chores, the couch, the market | yes | yes | yes | yes | yes | yes | tasks and the rest's chore | tasks and the rest's chore |
| The timer, by itself and with no network | yes | yes | yes | yes | yes | yes | shows the desk another device runs | shows it as well |
| The calendar and the plan | yes | yes | yes | yes | yes | yes | no | today |
| Reminders that ring with it closed | while it runs | while it runs | while it runs | yes | yes | yes, where the browser has notifications | the iPhone's | no |
| Moving in from another app | also what is found on the disk | also what is found on the disk | also what is found on the disk | files, sign-ins, Reminders | files, sign-ins | files, sign-ins | no | no |
| Premium's AI | yes | yes | yes | yes | yes | yes | no | no |
| One's own AI plans (Claude, ChatGPT, Gemini) | yes | yes | yes | no | no | no | no | no |
| Shortcuts in every app, the tomato on the screen | yes | yes | X11, or the desktop's own shortcuts | no | no | no | no | no |
| The switch at an AI prompt | yes | yes | the extension and the hooks | no | no | no | no | no |
| The switch at a stream or a game | yes | yes | streams | no | no | no | no | no |
| Voice heard in the room | yes | yes | yes | Siri | no | no | no | no |
| Eye breaks | the tomato tells you, or black screens | the tomato tells you, or black screens | the tomato tells you, or black screens | notifications, and in the app | notifications, and in the app | in the page, and notifications | no | no |

## The browser version

It is the one for on the go: a computer that is not yours, a Chromebook, a phone with no app, a look at the list from work. So it has everything one does with a list and leaves out everything that needs the computer itself.

**In it**: tasks, ledgers and sections, the flow and its views, the calendar and its plan, the timer with its rests, chores, the couch and the market, the record, reminders, sharing, pictures and files, moving in and out, undo, all of the account's settings, and Premium with a way to pay for it. It installs like an app where the browser offers that, opens with no network, and rings with no page open.

**Not in it, on purpose**: shortcuts over other apps, the tomato on the screen, the switch at an AI prompt, a stream or a game, voice, black screens over everything, what is left of the AI plans, one's own AI plans and keys. A browser may do none of that, or it should not hold it: no AI key is ever in a browser.

**On a computer** it shows two pages, as an open iPhone Duo does: the desk with its timer on the left, the ledgers, the calendar or the couch on the right.

**Without a mouse** too, by the keys the deck has: J and K with a number go that many rows, each row says how far it is, every field of a sheet wears the letter that goes there, F puts one on everything in sight, Enter is a sheet's main button and Esc a step back. `?` shows them all. On the phone's browser nothing of it is there until a key is pressed; Settings, This browser turns it off (`src/phone/keylayer.ts`). The pipeline presses these keys for real, in Chrome, before a page goes live (`scripts/web-look.mjs`).

**Light**: a first visit is about 610 KB in all, and nothing after that but what is new. What is not needed to open comes when it is asked for: the layer that understands sentences (`src/phone/told.ts`), Siri (`src/phone/siri.ts`), Anthropic's library, the words the search in Settings goes by. Of the icons only the weights Mayorly draws are in a build (`vite.icons.ts`). `src/phone/weight.test.ts` names whoever brings a heavy part back into the first script, and the pipeline stops at 720 KB (`scripts/web-look.mjs`).

It is the iPhone's page (`src/phone`), built with `MAYORLY_WEB=1` and served by mayorly-api at `/app/` (`server/src/webapp.ts`). So what the phone learns the browser knows too, and there is no second app to keep.

### Its own address

`mayorly.app`, beside the server's own address, which stays: the apps, the connector, Google and Stripe go by that one (`PUBLIC_URL`), and `WEB_URL` is the one people type (`server/src/hosts.ts`). A sign-in begun at either comes back to where it began, so nothing has to be changed at Google. A list shared by a link and the way back from paying carry the new address from then on, and links from before go on working. The home page is what somebody new sees, and it goes straight to the tasks where they are in that browser already (`/?about` shows it all the same).

How it is put there, since 2026-12-29:

- **The domain** is registered at Vercel, which is also where its DNS is. Four records are ours: the ALIAS without a name in front and `_railway-verify`, for `mayorly.app`, and the CNAME `www` and `_railway-verify.www`, for `www.mayorly.app`. Each pair is what Railway shows for that address.
- **Railway**, project **mayorly**, service **mayorly-api**, **Settings**, **Networking**, has both as custom domains on port 8080 and keeps their certificates. An address in `.app` opens by https alone.
- **`WEB_URL`** is `https://mayorly.app` among the service's variables. `www` goes on to it, whole (`withoutWww` in `server/src/hosts.ts`), or a browser would keep a second save there.
- **The apps** say it from `src/shared/words.ts` (`SITE`, `BROWSER_AT`), and the README does.

To look whether it stands: `curl -sI https://www.mayorly.app/app/` answers 308 with `https://mayorly.app/app/`, and `curl -s https://mayorly.app/health` answers `ok`.

### The home page

What `mayorly.app` shows to somebody new is `src/site`: one page, one style sheet and one script, with no framework. It is a house to walk down through, made of the founder's own drawings at whole scales, and each room does what it speaks of: the box reads a line as the app does, the day is planned by the app's planner, a tomato takes 25 seconds and pays its coin, `q` goes between two tasks, and `f` puts a letter on everything on the page. All of that is `src/core` and `src/shared` themselves, so the page cannot promise what the app does not do. Without its script it can still be read whole.

- `npm run site` shows it at `localhost:5202/site/`. `npm run deploy` builds it into the image, and `server/src/site.ts` serves it at `/`, with a policy that lets nothing run but its own files. A server without it (`npm run dev` there) shows the plain page from before.
- `/download/mac`, `mac-intel`, `windows`, `windows-portable`, `linux`, `linux-deb`, `linux-arm`, `linux-arm-deb` and `extension` go on to the newest release's file (`server/src/download.ts`, which asks GitHub every ten minutes at most), so no version is written on the page.
- The hero leads with one download button chosen for the visitor's system (`src/shared/download.ts`, or "Open Mayorly" on phones, tablets and Chromebooks), a "Custom download" `details` panel in place with every file and no script needed, and the same choices grouped at `#downloads`. On a computer, the browser version (`src/phone/getapp.ts`) offers that download beside the gear on the Desk, until it is put away there (`mayorly.getapp`), and always in Settings, This browser.
- Its picture of the app is taken by `npx electron scripts/site-pictures.cjs` beside `npm run web`, unseen and on the sample data. Take it again when the app looks different.
- What it says of prices, of platforms and of what is not there is a promise: a change to one of those changes the page in the same commit, and `docs/only-todo-app.md` with it.

## A pipeline for each

Each platform has a workflow of its own, green or red by itself, that can be run by hand: GitHub, **Actions**, its name, **Run workflow**. Each is given only its own secrets.

| Workflow | What it does | By itself on | What comes of it |
|---|---|---|---|
| `mac.yml` | tests, signs, notarizes, starts the finished app once | every release | `release-mac`: dmg and zip for both processors, `latest-mac.yml` |
| `windows.yml` | tests, starts the finished app once | every release | `release-windows`: installer, portable exe, `latest.yml` |
| `linux.yml` | on x64 and arm64: tests, looks into both packages, starts the app | every release, and branches that touch the desktop app | `release-linux-*`: deb, AppImage, `latest-linux*.yml` |
| `iphone.yml` | the page for phones, and the app for the simulator, its first start looked at on the newest iPhone and on an iPhone Duo | every release, and branches that touch the phone | `release-iphone`: the page with its manifest |
| `android.yml` | tests, lint, both packages, opened on an emulator | every release, and branches that touch the phone | `release-android` where there is a key, else `android-test-build` |
| `watch.yml` | the shared Swift's tests, the watch app and its faces, every page of it opened on the smallest watch with made-up tasks | every release, and branches that touch it | the simulator's app, and pictures |
| `vision.yml` | the same for Vision Pro | every release, and branches that touch it | the simulator's app, and pictures |
| `web.yml` | the server's image beside an empty database, opened in Chrome as a first visit and again with the server gone; on main it goes live | every release, and pushes that touch the server or the phone | the live server, and pictures of the pages |
| `extension.yml` | the Chrome extension's two zips | every release, and branches that touch it | `release-extension`, which the release hands to the store |

Beside them: `ci.yml` checks every push of every branch, `checks.yml` waits until it has passed on a commit, `apple.yml` is what the three Apple builds share (`scripts/small-open.sh` opens what they made), `uptime.yml` asks every 15 minutes whether the server is up, and `voice-models.yml` makes the voice's models by hand.

A runner with too much to do makes a test fail now and then that is fine. So the test steps go through `scripts/aloud.mjs --twice`: what fails is tried once more, all of it anew, the first failure is said as a warning of the run, and wrong twice is wrong.

**A release** is `dist.yml`. Every push to `main` that touches the app starts it: it works out the version, has all of the above build it at the same time, and publishes once the checks have passed. The Mac, Windows and the iPhone's page have to be in it, since people have those and an app looks for its update there. Linux, Android, the extension and the web go along where theirs passed, and the release says what it went out without. The watch and Vision Pro are built and hold nothing back. [release.md](release.md) has the rest: what stops one, and how one is taken back.

**The web goes live by itself** once the repository has the secret `RAILWAY_API_TOKEN`:

1. In Terminal, in the folder of this repository, this puts the token there is into the clipboard and shows nothing:

   ```bash
   grep '^RAILWAY_API_TOKEN=' .env.local | cut -d= -f2- | tr -d '\n"' | pbcopy
   ```

2. GitHub, this repository, **Settings**, **Secrets and variables**, **Actions**, **New repository secret**. Name `RAILWAY_API_TOKEN`, paste, **Add secret**.
3. Copy anything else, so that it does not stay in the clipboard.

It then runs `npm run deploy` with everything that command checks, only from `main`, only what passed, and never something older than what is live. A change to the home page alone goes up that way and makes no release. Without the secret the workflow checks the same and says that it did not put it up; `npm run deploy` in `server/` does that by hand, as before.

## Another platform

1. Whatever has a rule stays in `src/core`. A platform is a shell around it: where the save lies, who rings, who asks the system.
2. A workflow of its own beside the others, with `version` and `source` as they have, its own secrets by name, and an artifact that begins with `release-` if a release is to carry it. Then a job in `dist.yml` that calls it. `server/src/workflows.test.ts` holds what every workflow has to be.
3. A row in both tables above, and a line in the README under Install.
