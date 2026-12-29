# Mayorly on Apple Watch and Apple Vision Pro

These are small native SwiftUI views of the account's desk. Neither runs a desk, counts work,
mints coins, nor takes ownership of the timer. A press goes through the server's connector as
the computer or phone that owns it. If that computer is asleep, the connector stops counting at
its last known presence and leaves the change for it to hear when it returns.

The watch needs watchOS 11. It has three pages under the crown. The desk fits on one screen, with
nothing to scroll: what is on it, the clock, a bar, and Done and Pause in the bottom corners. In a
rest it shows the chore the rest asks for, or what comes after it. The flow has the first 30 tasks
in order: a tap starts one and goes back to the desk, a swipe finishes it. The last page adds a
line through Apple's text field (keyboard or dictation), which is sent as that closes. The four
watch face families show the desk from a WidgetKit
timeline. The app reloads on returning to the foreground and every 30 seconds while visible.
It schedules no notifications, background timer, or extended runtime session. The phone's
notifications remain responsible for ringing on the watch.

The headset needs visionOS 2. Its main window has the desk, button ornament, Today and All
views of those 30 tasks, Capture and Account. Words are white on the glass and a task's colour is
a mark beside it, since coloured words are hard to read there. Leave a clock opens a second small window with
only the founder's tomato and the clock. It uses standard controls, materials, keyboard focus
and accessibility labels. There are no custom hand gestures or immersive spaces.

Both keep their last server answer in a protected file and say when it was updated. The watch
shares that file with its widget through `group.app.mayorly.watch`. A session is in that device's
private keychain, readable after its first unlock, with `AfterFirstUnlockThisDeviceOnly`.
A 401 removes the session and cached view. Buttons go grey only while a press of your own is on its
way, never while the desk is looked at again. A failed or uncertain press rolls back its visual
preview and says so. A line is the exception: what was said is kept until the server has it, also
with the app closed, and is sent again under the id it had, so it is never added twice.

## Server contract

`GET /small` and `POST /small` accept the normal device bearer session. The client names itself
with `X-Mayorly-Device: watchos;Apple%20Watch` or `visionos;Apple%20Vision%20Pro`.

GET returns `made` (epoch milliseconds), `zone`, `desk`, `blocks`, `tasks`, `chore`, `coins`, and
`ledgers`. Desk has `state` (`idle`, `running`, `paused`, `waiting`), `kind` (`focus`, `rest`,
`couch`), title, ledger code/name/hex colour, its own colour, start/end/left in milliseconds,
next, `of` (what Done clears), and the owner's device name. A null end is an unbounded block.
Paused and waiting clocks stand at `left`. The account's time zone determines the due-day words
and Today membership. The course is the phone lock screen's `shownOf` and `COURSE`, unchanged.
At its last known boundary a client asks to refresh, rather than inventing further blocks.

POST takes `{id, do, task?, line?, of?}`. `id` is a UUID for that press. Actions are start, pause,
resume, skip, done and add. Done with `task` clears that task; without it, `of` must still match
what Done beside the desk clears. A mismatch changes nothing and returns a fresh view. Add uses
the connector's capture parser, including ledger prefixes. Every answer is GET's shape plus a
short `said` sentence. The body limit is 4 KB. Limits are 120 calls per account per minute and
240 per address per minute.

Schema step 7 adds `small_presses`. The account lock serializes presses; each answer is saved
in the same database transaction as its change. The same account and UUID always get that
answer, even after another press or a server restart. Each answer is kept for a day, longer than any press is sent again, and then goes.

Undo is deliberately unavailable here. Reversing a desk step could undo work or a later change
from another device, and there is no existing connector operation that safely reverses all
these actions. `undo` answers "Undo is available in the main app." and changes nothing.
There is no calendar, ledger editor, settings editor, independent timer, or offline editing in
these clients. The main apps keep those features.

## Signing in

On the watch, open Mayorly on the signed-in iPhone. WatchConnectivity tells `WatchPlugin` that
the watch needs a sign-in. The page's `watch.ts` asks `POST /auth/link` for a one-time code and
hands only that code to the watch. The watch exchanges it at `/auth/link/claim` for its own
session. A phone session can make such a code; no desktop-only gate exists. The watch can then
use Wi-Fi or cellular without the phone nearby. Signing out on the phone sends a forget message
through WatchConnectivity; it takes effect when delivered. A watch out of reach can still have
its session ended immediately through the account's signed-in devices list.

Without the phone, enter a code from the computer's Settings, Account, Link a phone. A code is
used once and expires after ten minutes. When linking fails, reopen the phone page or use Ask
iPhone to request another. The phone page must be running to obtain a new code.

On Vision Pro, Sign in with Google opens `ASWebAuthenticationSession` at
`/phone/signin?challenge=...`. Its random verifier remains in the app. Only the returned code
and that verifier go to `/phone/claim`; the resulting session never enters a URL. The account's
name and Sign out are under Account. This uses the server's existing Google web client and
callback, so it needs no new Google client id.

## Build and try

The shared files are in `mobile/apple/Shared`. `SmallModel.swift` is pure Foundation logic and
is compiled by both apps and by the Swift Testing package. The three shared schemes live in
`mobile/ios/App/App.xcodeproj`: `MayorlyWatch`, `MayorlyWatchWidget`, and `MayorlyVision`.
The iPhone's `App` target embeds the watch; the watch embeds its widget.

Set `MAIN_VITE_API_URL` to the HTTPS API base URL in each build. Info.plist gets it through
`$(MAIN_VITE_API_URL)` under `MAYORLY_API`. Swift contains no API address. A missing setting
leaves sign-in unavailable. Use the same value supplied to the phone's Vite build. `ship-ios.sh` and `ship-testflight.sh` read it with Vite's production environment loader and pass it to Xcode. Neither ship script was run during this work.

From the repository root, on a Mac with Xcode and the platform support installed:

```sh
npm ci
npm run phone:build
npx cap sync ios
node scripts/aloud.mjs swift test --package-path mobile/apple
node scripts/make-icon.mjs --apple
node scripts/aloud.mjs xcodebuild -project mobile/ios/App/App.xcodeproj \
  -scheme MayorlyWatch -sdk watchsimulator -destination 'generic/platform=watchOS Simulator' \
  -derivedDataPath .scratch/dd CODE_SIGNING_ALLOWED=NO MAIN_VITE_API_URL="$MAIN_VITE_API_URL" build
node scripts/aloud.mjs xcodebuild -project mobile/ios/App/App.xcodeproj \
  -scheme MayorlyVision -sdk xrsimulator -destination 'generic/platform=visionOS Simulator' \
  -derivedDataPath .scratch/dd CODE_SIGNING_ALLOWED=NO MAIN_VITE_API_URL="$MAIN_VITE_API_URL" build
node scripts/aloud.mjs xcodebuild -project mobile/ios/App/App.xcodeproj \
  -scheme App -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath .scratch/dd CODE_SIGNING_ALLOWED=NO MAIN_VITE_API_URL="$MAIN_VITE_API_URL" build
```

Run them one at a time. The unsigned products are under `.scratch/dd/Build/Products/`.
With the runtimes installed, select the corresponding simulator and scheme to try each app.
A paired iPhone/watch simulator pair is needed for the companion link; standalone code entry
and Vision Pro sign-in can be tried independently against a development server. Real hardware
is needed to check dictation, haptics, WatchConnectivity delivery while disconnected, private
keychain access, widget refresh budgets, VoiceOver, and the spatial clock at a comfortable size.

The founder's `scripts/ios-force.mjs` strips both small apps, their schemes and watch embedding
from `Force.xcodeproj`. The phone's WatchPlugin stays part of its native shell. Watch, widget
and Vision source files do not change the phone OTA shell id.

On GitHub `watch.yml` and `vision.yml` build them, each by itself: on every release, on branches that
touch them, and by hand (Actions, Apple Watch or Apple Vision Pro, Run workflow). Both call `apple.yml`,
which runs on the `xcode-27` runner label with Xcode's platforms for all three systems, takes the API's
address from the repository variable `MAIN_VITE_API_URL`, builds one scheme for the simulator without
signing and keeps the app as `simulator-<scheme>`. The watch's also runs the shared Swift's own tests.
Nothing is uploaded to Apple, and a release waits for neither ([platforms.md](platforms.md)).

## Shipping to the App Store later

This is a release of its own, by hand: no workflow has a signing credential for it or uploads anything.

1. Deploy the server with schema step 7 and `/small` before distributing a client. Confirm the
   existing Google `/phone/signin` flow on a development account.
2. In the paid Apple Developer account, keep `app.mayorly` for iPhone and visionOS. Register
   `app.mayorly.watchkitapp` and `app.mayorly.watchkitapp.widgets` for the watch and widget.
   Register the App Group `group.app.mayorly.watch` and enable it for those two identifiers.
3. In Xcode, set the same development team on App and the new targets. Create or refresh
   development and distribution profiles for their platforms and entitlements. Keep the
   founder's Force project out of distribution. Set release version/build numbers consistently.
4. Build signed development copies for a paired watch and a Vision Pro. Verify the full list
   of hardware checks above, sign-out on the phone, revocation from another device, expired
   codes, no network, and a sleeping computer. Check both small and large Dynamic Type sizes.
5. In App Store Connect, add the visionOS platform to Mayorly and configure the watch companion
   under its iOS release. Supply screenshots, descriptions, privacy answers, support links and
   review instructions for each. Review account deletion and third-party sign-in requirements
   before submission; this initial Vision client implements Google sign-in only.
6. Archive the App scheme for an iOS device, including its watch companion. Archive MayorlyVision
   for a visionOS device. Validate their icons, bundle identifiers, app group and entitlements
   in Organizer, then export with App Store Connect distribution and upload. Start with internal
   TestFlight testing, then submit the chosen builds for review.
7. If upload is later automated, use a separate protected release workflow. Supply a distribution
   certificate as `APPLE_DISTRIBUTION_P12_BASE64`, its `APPLE_DISTRIBUTION_P12_PASSWORD`, and
   provisioning profiles for App, its existing extensions, Watch, WatchWidget and Vision.
   Supply `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, and
   `APP_STORE_CONNECT_PRIVATE_KEY` for an App Store Connect API key allowed to upload.
   `APPLE_TEAM_ID` and `MAIN_VITE_API_URL` can be variables. These names are a proposed release
   contract, not secrets consumed by the simulator workflow. Import credentials only into a
   temporary CI keychain and remove that keychain and profiles when the job ends.

## What has been tried

GitHub builds both apps with Xcode on every release, from the same Swift that `swift test --package-path mobile/apple` holds to its rules on any Mac, and then opens them in a simulator with made-up tasks (`scripts/small-open.sh`; `SmallSample` in `SmallStore.swift`, in debug builds alone): every page of the watch on the smallest one there is, and the desk at work, at rest, paused, clear and signed out. Each has to draw something and stay up. The pictures are kept with the run as `looks-<scheme>`. On a branch they are said as annotations too, and this puts them together again with no sign-in:

```bash
python3 scripts/small-seen.py <run id> looks
```

Nobody has worn the one or put on the other yet: signing, the watch getting its sign-in from the iPhone, the faces, dictation, and how the clock stands in a room are still to be seen on a real watch and a real Vision Pro.
