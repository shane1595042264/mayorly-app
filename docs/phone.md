# Mayorly on the phone

A focus timer first: the desk, its clock and its task, with every ledger, entry, the couch and the
cadence one tap away, synced with the computers. iOS now; Android is the same code with one more
native folder (below).

## How it is built

| | |
|---|---|
| `src/phone/` | the app: React in a web view, the same `src/core` reducer as the desktop |
| `src/phone/engine.ts` | state in a file in the app's Library folder, a heartbeat while on screen, the replanner |
| `src/phone/account.ts` | sign-in by a code from a computer, and `src/shared/sync-client.ts`, the desktop's own sync loop |
| `src/phone/alarms.ts`, `src/phone/notify.ts` | local notifications for every block end, worked out by running the reducer forward (pure; the server does it too, for Siri), with a chime (`src/phone/public/*.wav`, made by `scripts/phone-chimes.mjs`), time sensitive so they come through a Focus mode |
| `src/phone/glance.ts`, `src/phone/live.ts` | the desk as a Live Activity on the lock screen and in the Dynamic Island: `LiveActivity.swift` (over `DeskActivity.swift`, which Siri's part uses too) starts and updates it, the `DeskWidget` extension (`mobile/ios/App/DeskWidget`) draws it, `DeskAttributes.swift` is shared by both; with the eye break on, the eye beside the tomato runs down by itself from the moments in `eye` (`eyeCourse` in `src/shared/eyes.ts`); iOS 16.2 and later |
| `src/phone/course.ts`, `Shown.swift` | the same with the blocks after it, six at most, and what Done beside each would clear: what the lock screen and the widgets go on by past the end of a block (pure; the server makes it too) |
| `DeskButtons.swift`, `DeskPress.swift` | Pause or Resume, Skip rest and Done on the lock screen, in the island and in the widgets; iOS 17 and later |
| `src/phone/widgets.ts`, `DeskWidget/HomeWidgets.swift` | what the widgets show, small (pure), and the three of them: the desk, today, and one that opens Capture |
| `mobile/ios/App/ShareTask/`, `SiriServer.swift` | the share sheet: text, a link or a page as a task; the one request that takes a command to the server, which Siri's part uses too |
| `src/phone/shared.ts`, `Kept.swift`, `KeptPlugin.swift` | the keychain: the sign-in, the AI keys and what the parts outside the page have between them; and what a tapped widget wants opened |
| `src/phone/pocket.ts`, `Refresh.swift`, `PushToken.swift`, `PocketPlugin.swift`, `server/src/pocket.ts` | what changed elsewhere while Mayorly is closed: iOS lets the app look by itself, or the server says that there is something new; iOS 17 and later |
| `src/phone/outside.ts` | what rings, the widgets' file and the open tasks, as the server works them out for a closed phone (pure) |
| `DeskControls.swift`, `DeskWidget/Controls.swift` | Capture, Timer and Start today for Control Center, the lock screen and the Action button; iOS 18 and later |
| `Found.swift`, `ui/OutsideApp.tsx` | the open tasks in the phone's own search, and the switch for it |
| `src/phone/siri.ts`, `SiriIntents.swift`, `SiriDesk.swift`, `SiriPlugin.swift` | Siri: her phrases, who carries a command out, and the page's side of it; iOS 17 and later (docs/voice.md, section 3) |
| `src/phone/ui/Task.tsx`, `tasks.ts`, `taskacts.ts` | a task: its sheet, its row, and what a tap or a swipe does with Undo |
| `src/phone/rings.ts` | reminders as notifications, with Start, Done and In 10 minutes |
| `src/phone/alarmkit.ts`, `AlarmPlugin.swift` | a task's alarm, which iOS rings itself through silent mode and a Focus, with its two buttons; iOS 26 and later |
| `src/phone/places.ts`, `PlacePlugin.swift`, `ui/AtPlace.tsx` | a task that rings at a place: iOS's own watch, Apple's search, one look at where the phone is, and the sheet a place is picked in |
| `src/phone/savefile.ts`, `drawn.ts`, `ui/Boundary.tsx`, `ui/Stopped.tsx`, `ui/SaveNote.tsx` | the save and its copies, and what shows when Mayorly cannot go on |
| `src/phone/focus.ts`, `textsize.ts` | VoiceOver and keys in and out of a sheet; the size of the words |
| `src/phone/updater.ts` | the web layer over the air from GitHub releases, tried before it is kept |
| `src/phone/news.ts`, `ui/WhatsNew.tsx` | what changed, once after an update that brings something for a phone: the lines of `NOTES.md` marked for it (`src/shared/notes.ts`) |
| `src/phone/ui/` | four tabs (Desk, Ledgers, Calendar, Couch with the market as its other side), Settings as a sheet from the Desk's gear, and the picker sheet |
| `src/phone/safearea.ts` | the room the clock and the home bar take, asked for again when WebKit loses it, and kept from last time until it comes |
| `src/phone/calendar.ts`, `src/phone/ui/Calendar.tsx` | the calendar: one day under a week strip, with the plan's sessions, your events, outside busy time and birthdays; the day arithmetic pure and tested in the calendar's zone |
| `capacitor.config.json` | Capacitor at the repo root; the native projects live in `mobile/ios` (and later `mobile/android`) |
| `vite.phone.config.ts` | builds `src/phone` into `mobile/www`, with `phone.json` (commit, shell, build time) beside it |
| `scripts/ship-ios.sh` | `npm run ship:ios`: build, sign, install on the phone, open |

Capacitor because everything the product is already exists in TypeScript and React: the reducer,
the merge, the planner, the glyph catalogue, the sync loop. A native rewrite would mean two copies
of every rule. Platform code is the thin part: files, notifications, haptics, the status bar.

**One rule differs from the desktop on purpose.** The desktop pauses a block it could not watch
(the machine slept, the app was closed), because time it could not see is not desk time. A phone is
locked in a pocket for most of every block and the person still means the timer to run, so the
phone never pauses on its own. When it comes back, the tick replays every block end at the moment
it fell (the reducer already chains them), and the notifications rang each one meanwhile.

**Sign-in.** Google refuses OAuth inside a web view, so the phone signs in through iOS's own sheet
(`ASWebAuthenticationSession`, in `mobile/ios/App/App/AuthSession.swift`, registered by
`MainViewController`): the code flow with PKCE against the "Mayorly iPhone" iOS client in the Cloud
project (bundle id `app.mayorly`, its id in `src/phone/google.ts`, and in `GOOGLE_CLIENT_IDS` on the
server beside the desktop's). Google's ID token goes to `/auth/google` as the desktop's does. While
the consent screen is in testing, only its test users can sign in. The fallback is a code from a
computer (Settings, Account, Link a phone): eight characters, ten minutes, once, only its hash on the
server, traded at `/auth/link/claim`. Either way the phone gets its own 30-day session.

**The clerk and the inbox.** The clerk is `src/shared/ai`, the same code the computers run, with
keys in the iPhone's keychain (below), or with Mayorly's own AI where the account has Premium. A
line nobody here can read waits in the tray, and a computer of the same account reads it on its own
plan. The keys come from the computers through the key vault
on their own after sign-in: the server holds the vault's key (`/vault/escrow`), so there is no
passphrase to type. A key pasted on the phone goes to the computers the same way. Capture is the white button in the middle of the tab
bar: type a line or tap the microphone and say it (`Dictation.swift`, `SFSpeechRecognizer`, on-device
when the phone supports it); Add files it through `src/shared/capture.ts`, Add and start puts it on the
desk and lets the clerk move it after.

**Native code of the app's own** is listed in `NATIVE_FILES` in `vite.phone.config.ts`, so a change
there changes the shell id and an older install waits for `ship:ios` instead of taking a bundle that
calls a plugin it does not have.

**Birthdays from Contacts (MAYOR-58).** `BirthdaysPlugin.swift` reads the name and birthday on each
card in the iPhone's Contacts (Google contacts too, when they sync there), keeping the month and day,
never the year, as the
Mac's `src/main/contacts.swift` does, a lunar birthday as its days from last year to the year after
next. `src/phone/birthdays.ts` keeps them as this phone's list in the account (`birthdays/read`
through the engine's `dispatch`, so a reading never claims the desk), and the Mac and Windows
calendars show them every year, as the phone's own does. iOS is asked once, by the
app itself, a few seconds after launch or sign-in, while signed in, on screen and with Settings,
Birthdays on (`birthdays.json` in the Library folder remembers that it asked); Allow there, or the
switch turned back on, asks again while iOS has not answered. Limited access (iOS 18) reads the
contacts shared. Read again at launch, back on screen (a reading under ten minutes old stands unless
iOS's answer changed) and every six hours. Contacts refused in iOS's Settings, or the switch off,
takes this phone's list back out; a reading that fails keeps it.

**The iPhone's own calendars and Reminders.** `DatesPlugin.swift` reads them through EventKit and writes
nothing; `src/phone/dates.ts` runs the rules the Mac has too (`src/shared/datesread.ts`). iOS is asked as the
Calendar tab first opens, after Contacts, and for Reminders only from Bring tasks in. See `docs/own-calendars.md`.

**The Ledgers tab's two views.** `settings.ledgerView` (a device setting): the list, or big icons, where
each ledger is the founder's open ledger (`prop4x3.ledger.open`) at the largest whole scale two fit
side by side at (2 on most phones, 3 from 424 px wide, a Plus or a Pro Max), written on inside its two pages (`PAGES`). The
button in the header switches.

**The active device.** The phone is a device like any computer: anything done on it claims the desk,
and a desk running elsewhere shows here as "Running on MacBook" with that device's clock, until Take
over here.

**Design.** Taste skill, app screens, true-black flat (seed 1934367643) with the brand kept:
Mayorly's amber is the only data colour (the running block's track, the task's tomatoes), a ledger's
own colour is its dot, the primary control is a white pill. Barlow Condensed for the clock and titles,
the system face for reading. The clock is the biggest thing on the phone because the screen's one
question is what am I on and how much is left.

## On an iPhone Duo

The foldable iPhone gives a page three shapes, and it goes from one to the next while it runs (MAYOR-155). Read off one in the simulator, in points, with what is taken at each edge:

| | The page | Top | Right | Bottom |
|---|---|---|---|---|
| Closed | 466 by 678 | 0 | 84 | 34 |
| Open | 951 by 669 | 0 | 84 | 34 |
| Open and upright | 669 by 951 | 82 | 0 | 34 |

So the clock, the camera and the battery are a strip down one side, and turned round it is the other side. `phone.css` has each edge by itself (`--safe-t`, `--safe-r`, `--safe-b`, `--safe-l`), never one for two of them, and never works one out from a width. The ground goes on beneath the strip and nothing else does. `safearea.ts` keeps what was last seen for each width of the page, for the first moment of a launch.

Open, there are two pages (`src/phone/spread.ts`, `spread.css`): the desk stays on the left one and the ledgers, the calendar and the couch turn on the right one, where sheets and the toast come up too. The fold is the middle of the screen and not of what is left beside the strip, so nothing one presses lies on it. A browser's window from 900 points on is shown the same way. The size alone decides it: half open is the same page as open.

`scripts/web-look.mjs` opens all three shapes on GitHub with those edges, and fails for a button under the strip or across the fold. `iphone.yml` starts the app itself in a simulated Duo, and in the newest iPhone; the Duo's simulator is a system of its own (`simctl list runtimes`) of the same version as the other iPhones', and a picture of it needs `--display=primary` for the screen outside or `primary-1` for the one inside. To see it here: Xcode's simulator **iPhone Duo**, `IOS_SIM=1 npm run ship:ios`, and its hinge.

## Outside the app

Four parts run with no page: Siri (docs/voice.md, section 3), the lock screen's buttons, the widgets and the share sheet. None of them has a rule of its own. What is to be done goes through Siri's desk (`SiriDesk.swift`): the page when Mayorly is in front, else the server as this phone.

- **The keychain** (`Kept.swift`) is what they share, since xcodebuild registers no app group for this account. All is in one group, the app's own (`<team>.app.mayorly`): the app names none and so writes there, and the two extensions name that one alone in their entitlements. In it: `session` and `ai`, what the widgets show, where a line is sent and as which phone, and each line shared that the account has not got yet. Readable from the first unlock after a restart on, since Siri and the buttons work behind a locked screen.
- **The sign-in and the AI keys** were files in the Library folder. `secretsOf` in `shared.ts` moves each over the first time it is read: written, read back, and only when it is the very same is the file deleted. A file that is there counts as the newer one, since one is only ever written when the keychain would not take it. The keychain outlives an app that was deleted, so the first run of a new install empties it (`moved-in`, an empty file in the app's folder, says that it has): deleting Mayorly signs out, as before.
- **The lock screen past the end of a block.** iOS draws an activity once more by itself, at the end it was given, and never again. So what it draws then has the block that is on with a clock of its own, and the one after it below, both true whenever they are looked at. After those two it stands at 0:00 until Mayorly is opened, a button is pressed, or the server sets it (the next section). The widgets have a timeline and go through all six.
- **The buttons** show at once what they will do, then what came of it. Done is about what it stood beside (`of`): pressed after the desk has gone on, it clears nothing and says so. With no connection the lock screen goes back and says that. Before iOS 17 there are none, and a tap opens Mayorly.
- **The share sheet** has the line ready to change and where it goes, the tray or a ledger. The line is written down before anything is sent. One that went out and was never answered is asked for again under the same id, which the server does once; one with no network, or longer than the server takes (a very long link, which is never cut), waits for Mayorly to be opened. Not signed in, it waits too. iOS 17 and later.
- **The widgets**: the desk and today's tasks (small, medium, the lock screen's round and rectangular ones) and Capture (small and round). A tap opens `mayorly://desk`, `mayorly://task/<id>` or `mayorly://capture`, which iOS hands to the app a widget belongs to with no address registered. `widgets.ts` writes three days ahead, so that a morning nobody opened Mayorly in has its own list. The first task of the wide Today widget has Start beside it, which does what "switch to" said to Siri does; it says nothing where there is no connection.
- **The controls** (iOS 18): Capture opens Mayorly there, Timer pauses this phone's desk and goes on with it, Start today puts the first task left for today on the desk. They are added in Control Center, on the lock screen or on the Action button like any app's. Timer shows this phone's desk alone: one that runs on a computer is not here to be paused.
- **The phone's own search** has the open tasks, 400 at most, the ones worked on last first, each with its ledger. They are put there by the page as they change and by the native part while Mayorly is closed, and taken out as they are cleared. A tap opens the task. They lie on the phone alone. Settings, Outside the app, turns it off, which takes all of them out.

What the tests hold: the shapes the page and the Swift files hand each other, the words behind the buttons and that every file is in the project (`src/phone/native.test.ts`), the course, the widgets' file and the move into the keychain. Both projects also build with no signing and no simulator (`xcodebuild -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build`). What only a signed install shows, so look at it on the phone after a change: the three reading one another's keychain items, a button pressed behind a locked screen, a line shared with no network and taken in once, and how it all looks at the size iOS gives it.

## What is set up there

Settings has two sections for what was only set up on a computer before. What runs by itself: recipes, supersets and house rules, made, changed and removed with Undo; a recipe that is due is made by the phone too while Mayorly is open on it, once it has heard the account (`src/phone/recipes.ts`). In and out: tasks brought in from a file or a pasted list and taken out for a spreadsheet or as text, the plan's address for another calendar, the address that adds a task ([adding.md](adding.md)), and how Claude and ChatGPT get in ([connector.md](connector.md)). A ledger's Share is on its own page ([sharing.md](sharing.md)).

## What must not be missed

A task can ring as an alarm and it can ring at a place. Both are on the task in the account (`alarm`, `place` in `src/core/model.ts`), so any device can set them, and both are rung by iOS with Mayorly closed.

- **An alarm** (`AlarmKit`, iOS 26). `loudOf` in `alarms.ts` lists the ones to come, each with an id worked out of what it is (`uuidOf`), so the page, the server and the native part mean the same one and only what changed is set anew. `AlarmList` makes iOS's own list that one: it takes away what is no longer wanted, but for one that rings right now. Such a ring is then no notification as well. iOS is asked once, as somebody turns an alarm on (`askAlarm`), never at launch.
- **Without it**, before iOS 26, refused or not asked yet, an alarm is a notification like the others, time sensitive, and rings again every five minutes until it is answered, three times at most. The task's sheet says so. One that iOS would not take, or that came through the share sheet, which can set none, is a notification of its own (`alarm-<id>`) until the app has set it.
- **Its buttons.** Stop (iOS names it) is heard: it rings nowhere else any more, and the task stays. In 10 minutes sets an alarm there and then and tells the account, where it is the task's next reminder. Either is a command of the kind `ring` through Siri's desk: the page in front, else the server. Nobody reached, it is kept (`AlarmAnswer`), told before the account is asked next, and nothing takes the alarm away meanwhile.
- **A place** is a notification with a circle for its trigger (`UNLocationNotificationTrigger`): iOS watches for it and never tells the app. That needs leave for while Mayorly is in use alone, and Precise Location. Twelve at most, the newest tasks first, and only in the room of iOS's 64 that the timed ones leave: a long run of blocks with eye breaks can take most of it. It rings each time, until the task is cleared or has no place any more. One that is there already is left alone, since set anew iOS would have to learn first on which side of the circle the phone is.
- **A closed phone** gets both from the server: `siri.json` says what its app can do (`loud`, `places`), and `ring` then has them beside the notifications (`ringOf` in `outside.ts`). The server has to be deployed before an app that says so.

What only a real iPhone shows, so try it there after a change: an alarm with the phone silent and locked, both its buttons with Mayorly swiped away, an alarm written on a computer with the phone closed, and arriving somewhere.

## While Mayorly is closed

What changes on a computer, in a browser or through an assistant is set on the phone without Mayorly being opened: what rings, the lock screen, the widgets and the search. Nothing is written to the account for it, and no desk is claimed.

- **The one request.** `POST /pocket` with the phone's own sign-in and `siri.json` (`Outside` in `Refresh.swift`). The server takes the account as this phone would, with this phone's own settings, and answers with what to ring (under the page's own ids: all of `clear` go, `alarms` are set), what the lock screen shows, the widgets' file, the names Siri goes by, the open tasks, and the revision all of it speaks of. A phone that is ahead of the account (something was done there with no network) gets 409 and keeps what it has.
- **iOS lets the app look by itself** now and then (`BGAppRefreshTask`, `app.mayorly.refresh`), as often as it sees fit: some times a day for an app that is used, seldom for one that is not, and never for one that was swiped away. This needs no key and nothing set up.
- **A push, for at once.** The phone tells the server where Apple reaches it (`PUT /pocket/phone`). On a write by anybody but that phone, the server works out what the phone would ring and show, and where that is another than before it sends a silent push: no words, nothing on the screen, and no question for anybody, since a silent push needs no permission. The phone then makes the one request. Apple lets through two or three of these an hour, so what can wait (a widget's list, a bell more than an hour and a half off) is sent every half hour at most, and what cannot (a block that ends elsewhere, a reminder soon) at once, eight seconds apart.
- **The lock screen has pushes of its own.** Each Live Activity has a token, and the server sets what it shows directly: at each end of a block, and as the desk is moved elsewhere. So it stays true past the first two blocks. It is put up by the app alone: a desk that starts on a computer runs there, and is no news to a lock screen.
- **When the page is back** it sets all of that itself, but only once it has the account's revision that the native part went by: with no network, what was set is the newer (`pocket.ts`).
- **Every failure is quiet** and leaves what was set. A build without the entitlement (`aps-environment`), a server without a key and an iPhone with Background App Refresh turned off all go on by whatever is left.
- **Signing out** has the server forget the phone: the phone says so with the sign-in that ended, and a sign-in that is ended from elsewhere is not told anything.

### The key for pushes, once

Without it nothing fails and iOS lets the phone look by itself. With it a change arrives in seconds. Read on Apple's pages on 2026-12-28; it takes the paid Developer Program and the role Account Holder or Admin.

1. Open https://developer.apple.com/account/resources and sign in. This is **Certificates, Identifiers & Profiles**.
2. Click **Identifiers** in the sidebar, then `app.mayorly`. In the list of capabilities tick **Push Notifications**, click **Save**, then **Confirm**. Xcode may have done this already, as `ship:ios` signed with the entitlement.
3. Click **Keys** in the sidebar, then the **add button (+)** at the top left.
4. **Key Name**: `Mayorly push`.
5. Tick **Apple Push Notification service** and click **Configure** next to it.
6. Choose the environment. If one choice is good for both (**Sandbox & Production**), take that. If it has to be one of the two, take **Sandbox**: that is where an app put on by `npm run ship:ios` is reached. An app from TestFlight is reached in **Production**, and the server takes one key, so on the day TestFlight is used again it needs a key for that instead.
7. Choose the type of key: **Team Scoped**. Apple allows two of those for each environment; if both are taken, **Topic Specific** with the topic `app.mayorly` and, if it is listed by itself, `app.mayorly.push-type.liveactivity` does as well.
8. Click **Continue**, look it over, then **Confirm**.
9. Click **Download**. The file `AuthKey_<Key ID>.p8` can be downloaded once and never again: keep it where you keep passwords, never in this repository. Click **Done**.
10. Note the **Key ID**, ten letters and digits: it is in the file's name, and under the key's name in the list. The **Team ID**, ten as well, is under Membership details in the account (`docs/phone.md` has it below, One-time setup).
11. On railway.com open the project `mayorly`, the service `mayorly-api`, the tab **Variables**, and add with **New Variable**:

| Variable | What goes in |
|---|---|
| `APNS_KEY` | the whole text of the `.p8` file, with its first and last line. The line ends may be real ones (Cmd+Enter in the box) or written as `\n` |
| `APNS_KEY_ID` | the Key ID |
| `APNS_TEAM_ID` | the Team ID |

12. Deploy the change that Railway now shows as staged.
13. Look at the service's log. A line that begins with `[apns] nothing is sent to iPhones` says which of the three is missing or wrong. With no such line it is ready.
14. `npm run ship:ios` once, for a build with the entitlement, and open Mayorly on the phone. Then close it, start a pomodoro on the computer or add a task for today there, and look at the widget.

Two more, which nobody needs as things are: `APNS_TOPIC`, the app's bundle id, `app.mayorly` unless told otherwise, and `APNS_HOST`, one of Apple's two servers for every phone (`api.sandbox.push.apple.com` or `api.push.apple.com`), where otherwise each phone says which of the two is its own.

A key that somebody else saw: **Keys**, the key, **Revoke**, then make a new one and set the first two variables again.

**What only the phone shows**, so look at it there after a change: whether iOS lets the app look at all and how often, whether a push arrives with the app closed and the phone locked, the controls' looks, and a task found in the search. In Xcode a push can be tried without the server (Window, Devices), and a refresh from the debugger with Apple's `_simulateLaunchForTaskWithIdentifier`.

## Force mode, on the founder's iPhone

The computers' eye break has a force mode that turns every screen black (MAYOR-90). iOS lets no app do that to another, or mute the phone, but Screen Time lets one cover apps. So Settings, Eye break, Force mode covers the apps you pick for 20 seconds, every 20 minutes by the clock (MAYOR-99).

- **Who has it.** Only the build `npm run ship:ios` makes. Its entitlement, Family Controls, is free for one's own devices and has to be asked of Apple for TestFlight. `scripts/ios-force.mjs` makes `Force.xcodeproj` out of `App.xcodeproj` each time, with the extensions, the plugin and entitlements of its own. `ship:testflight` builds `App.xcodeproj`, which has none of it, and `src/phone/iosforce.test.ts` keeps it so. `IOS_FORCE=0 npm run ship:ios` installs the plain app.
- **The clock** is the phone's: it starts at the minute the switch is turned on and comes every 20 minutes from there, blocks, rests and pauses or not. A locked phone is not covered later: iOS calls only while the phone is in use, and a break more than two minutes old is let go.
- **The pieces**, in `mobile/ios/App/EyeForce/`: `EyeMonitor` covers and uncovers, `EyeShield` is what the cover says, `EyeShieldAction` its Finish button, `EyeForcePlugin` the permission, the list of apps and the switch, and `EyeForce.swift` what they share, kept in a keychain group.
- **Keeping it going.** An app may have 20 activities, and a day has 72 breaks. So there are three kinds: one for each of the three minutes of the hour, for good; the next five breaks by their time, topped up at every one; and eight stretches of three hours, the first use of the phone in each of which tops up what a night let run out. Whichever comes first does the break, and the others find it done.
- **Never stuck.** The monitor takes the cover away after 20 seconds. Should iOS end it before that, Finish does once the 20 seconds are over (before them it says how many are left), and so do the end of an activity, Mayorly opened and the switch turned off.
- **With it on**, Mayorly in front goes black at the same minute, the eye runs out by that clock, and the usual eye notifications rest. A chime says when the 20 seconds are over, with Sound cues on.
- **What happened** is written down on the phone. Open Mayorly, then: `xcrun devicectl device copy from --device <name> --domain-type appDataContainer --domain-identifier app.mayorly --source Library/force.log --destination force.log`.

What is known of Apple's side is thin (its pages give no number for the shortest interval or for how many there may be), and none of it can be tried on a simulator, so the three ways to be called are there because nobody could say which of them holds for a whole day.

## The pipeline

1. **Install once:** `npm run ship:ios` with the phone unlocked on the same Wi-Fi (or a cable).
2. **Every push to main after that** builds the web layer in `iphone.yml`, which the release calls, zips it
   with a manifest (`mayorly-phone.json`: version, commit, shell, sha256, build time) and attaches
   both to the release. The app reads the manifest after launch and every half hour on screen,
   downloads a newer bundle, checks the sha256 and unpacks it where Capacitor serves live bundles
   (`Library/NoCloud/ionic_built_snapshots`). It switches the next time it launches or comes back
   after a minute away. A switch is a trial for one session: the bundle must boot and call
   `markBooted`, or the next launch comes up on the last good one and the bad commit is skipped.
3. **A native change** changes the shell id, which is made from the Capacitor packages and their
   versions and the files in `NATIVE_FILES`, nothing else: a new native file goes into that list
   with it, those of the widgets and the share sheet too (`native.test.ts` fails for one that is not),
   and a change elsewhere in `mobile/ios` (the Xcode project, say) does not count. Bundles
   built for another shell wait, and Settings says the update needs an install. Run `ship:ios` again.

A release built before the phone's own build is never taken, so a `ship:ios` ahead of CI is not undone.

## Friends: TestFlight

Nobody uses it, and nothing is uploaded any more (the founder, 2026-12-25): the phone is theirs alone, by
`npm run ship:ios`. What follows is for the day somebody else wants it.

Other people install the app from TestFlight's public link,
https://testflight.apple.com/join/zCGbjPGd (the external group Friends in App Store Connect, app
Mayorly, id 6842202113; the API's home page links to it). `npm run ship:testflight` archives the
app and uploads it; add the build to Friends, and Apple's Beta App Review passes the first build of
each version (about a day), later builds usually at once. A TestFlight build lasts 90 days, so
upload one at least that often; between uploads the web layer still updates over the air as above.
Test Information (description, the review contact, no sign-in needed) is filled in once.

## One-time setup (the founder's hands)

- **Xcode, Settings, Accounts:** add your Apple ID. A free one works. Xcode then makes the Apple
  Development certificate `ship:ios` signs with.
- **On the iPhone:** Settings, Privacy & Security, Developer Mode, on (it restarts). Pair it with the
  Mac once by cable (Trust This Computer); after that Wi-Fi works.
- **First launch:** Settings, General, VPN & Device Management, trust your developer certificate.
- **How long an install lasts:** with a free Apple ID seven days, then iOS will not open it until
  `ship:ios` runs again. The founder joined the paid Developer Program on 2026-12-02 (renews
  2027-12-02); the team id stayed 88FX7T6985, and an install now lasts until the Apple Development
  certificate in the keychain runs out (2027-11-11 for the current one). Run `ship:ios` before
  then. If an install still says seven days, Xcode reused a profile from the free days: move the
  `app.mayorly` one out of `~/Library/Developer/Xcode/UserData/Provisioning Profiles` and ship again.

## Android later

The web layer, the engine, sync, the updater's logic and every screen are platform-free already.
Android needs: `npm i @capacitor/android` and `npx cap add android` (it lands in `mobile/android`
from `capacitor.config.json`), the notification channel and exact-alarm permission for block ends,
a `ship:android` that runs `gradlew installDebug` with `adb`, and in `updater.ts` the snapshot folder
Capacitor Android serves from. Nothing in `src/core` or `src/shared` changes.

## Checking it

```
npm run phone                      the app at localhost:5200 (?demo, ?fresh, &tab=, &pick; ?refused with notifications off, ?alarm=allowed, refused or unasked for what iOS says to alarms, ?signedin with a made-up list of devices)
E2E_PHONE=<folder> npx vitest run src/phone/start.test.ts
                                   the first start and the one after it, unseen, with pictures in the folder
IOS_SIM=1 npm run ship:ios         build and run in the booted simulator
npm run ship:ios                   on the phone
```

A browser's preview never runs what is different in the app: its disk, its keychain, the order things come up in. `scripts/e2e-phone-start.cjs` does, with no phone: the built page and Capacitor's own bridge in an unseen window, and behind it a stand-in for the native parts, whose names and methods it reads out of the Swift. Once with a keychain that works (all of it is up after half a second, and the welcome with it) and once with one that refuses everything, as in an app nobody signed (five seconds, since each secret is asked for four times). GitHub's Mac runs it at every push. `iphone.yml` starts the real app in a simulator beside it, and looks for the same line, `[phone] all up after`, which is in the phone's own log too: there a simulator's keychain takes half a minute for each question, so that is no measure of the app, which on a Mac's own simulator is up in a second.

## In a browser

The same page runs in any browser at `<the API>/app/`: Linux, a Chromebook, Android, a computer of somebody else's. `cd server && npm run deploy` builds it (`MAYORLY_WEB=1`, `vite.phone.config.ts`) and the server serves it (`server/src/webapp.ts`).

- **Signing in** goes to Google and back through the connector's web client (`CONNECTOR_GOOGLE_CLIENT_ID`), so nothing has to be added in Google's console. A code from a computer (Settings, Account, Link a phone) works too.
- **Installing it** is the browser's own menu: Install, or Add to Home Screen. It opens with no network (`src/phone/sw.js`), and on Android other apps can share to it.
- **What rings** comes as a push from the server while signed in, sealed for that browser (`server/src/push.ts`, `webpush.ts`). On an iPhone's Safari only an app on the Home Screen may ring. Signed out, or in a browser with no push service, it rings while the page is open.
- **What it has not**: the lock screen, Siri, Contacts, dictation, force mode, and AI keys, which never go into a browser.
- **To look at it on a computer:** `MAYORLY_WEB=1 npx vite build --config vite.phone.config.ts --outDir /tmp/webapp`, then `cd server && MAYORLY_WEB_DIR=/tmp/webapp PUBLIC_URL=http://localhost:8080 npm run dev`. `/app/?demo` has sample tasks and writes nothing.
