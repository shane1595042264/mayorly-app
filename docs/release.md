# Releasing Mayorly

There is no staging. The founder runs the installed app, so a change is done when the new app is up: `npm run ship:mac` on a Mac, `npm run dist:win` and the installer from `dist/` on Windows. Everything below is about putting the same build in other people's hands.

## Versions

A version is three numbers, `0.2.7`, and nobody types more than the first two. They stand in front of the top section of `NOTES.md` (`## 0.2 Ask AI in one line`): a new round of news is a new section with the next number, 0.3 after 0.2, and 1.0 is the day Mayorly opens to people who pay for it. The last one counts the commits since that section came in. `scripts/version.mjs` works it out of git alone, so the app `ship:mac` makes, the release, the phone's page and the iPhone app say the same number for the same commit, and the next commit says another one. A test holds the sections to it: each number once, and going down.

A release is always above the one that is out (`--after`), also when an earlier commit is released again. `package.json` stays at 0.1.0 and is not read. (Until December 2026 every version was `0.1.<run number>`: that was enough for the updater, which only has to tell newer from older, and said nothing to anybody else.)

Every push to `main` that touches the app runs `.github/workflows/dist.yml` (pushes that only change `server/`, its home page in `src/site/`, `docs/`, `README.md` or `CLAUDE.md` do not). It works out the version and has each platform's own workflow build it ([platforms.md](platforms.md), A pipeline for each): the Mac, Windows and Linux with their tests, each packaged app started once, the phones' page, Android, the extension, the server and its web page. It waits for `ci.yml` on the same commit (What has to be so before a release goes out, below), attaches the installers to the GitHub release, and attaches `latest.yml`, `latest-mac.yml` and `latest-linux.yml`, which installed apps read to find updates. On the Mac the build number (`CFBundleVersion`) is the workflow run number, so every build is higher than the last, which the App Store insists on; the Windows exe keeps the package version as its file version.

## Release notes

Write each change in `NOTES.md` for the people who can use it. Keep the version before the title. A line without a mark goes to the three computers. An unmarked heading goes with its lines. A mark on a heading changes the heading alone.

- `- The menu moved. <!-- mac, windows -->` goes to those two computers.
- `- Open the menu. <!-- all --> <!-- phones: Tap the timer. --> <!-- web: Click the timer. -->` gives the phones and the browser their own wording.
- `- <!-- duo: Unfold to see both pages. -->` goes only to the Duo.

Use `mac`, `windows`, `linux`, `iphone`, `duo`, `android`, `web`, `watch` or `vision`. The groups are `computers`, `phones` (iPhone and Android) and `all`. A Duo also gets iPhone news. The iPhone shows watch news when Mayorly is installed on the paired watch. Vision Pro news appears in the release text only.

From the release checkout, with Node 22.18 or later, substitute the release version and commit in these commands.

```sh
node scripts/news.mjs --version 0.6.1 --commit abc > mayorly-news.json
node scripts/news.mjs --text > release.md
```

Attach `mayorly-news.json` to that version's GitHub release. Use the text for the release description. It is the newest section under its title, grouped by audience, with one bullet per wording. The workflow puts the first line of the pushed commit under it, as `This build:`, since that is for whoever builds Mayorly. The file carries the newest eight nonempty sections for all audiences. Each app bundle counts eight sections that have news for at least one device it serves.

Closing the card remembers each line by its wording on this device. A changed line counts as new. Computers keep marks in `notes.json` beside the save and the phone page keeps them in `mayorly.news` in local storage. A first run counts its news as read. An older copy without marks sees only the newest section for this device. Settings brings back the newest three.

A computer with an update ready looks for the file on that exact release. It asks only for lines missing both from this build and from the local reading history. The question shows up to three and says how many more there are. With none, the update waits as after Later. If the file cannot be read after three tries within ten seconds, the usual question stands. Settings and Check for updates still report a ready update.

## What has to be so before a release goes out

A push to `main` is on every computer within the hour, with nobody in between, so `publish` in `dist.yml` needs all of these:

- **The tests, the types and the builds of the Mac, Windows and the iPhone's page** (`mac.yml`, `windows.yml`, `iphone.yml`). People have those three, and each finds its update in the release, so one without any of them is not published. Linux, Android, the extension and the web go along where theirs passed: what did not is a warning on the run (`Released without`), and holds nobody back.
- **The packaged app starts** (step `It starts`, `scripts/smoke.mjs`). The very app that goes out is started on a Mac, a Windows and a Linux runner in a data folder of its own, as somebody new would start it. It passes when the log's first line is there, the save is written whole, the app is still up 40 seconds later with no uncaught error, no dead page and no launch that broke off, `boot.json` was taken away again (Safe mode, below), and the fuses in `electron-builder.yml` are set in the finished app. The Intel Mac's app is built but not started: the runner is an Apple silicon one.
- **`ci.yml` passed on the same commit** (`checks.yml`, `scripts/ci-passed.mjs`). It runs there on every push anyway, so it is waited for and not run a second time: it takes some 8 minutes, the Mac's build with its notarization 12, so a release takes as long as before. A job that fails stops the release at once.

`[skip ci]` in a commit message skips both workflows, so nothing waits for anything. A commit with no run of `ci.yml` is refused after ten minutes: start one with `gh workflow run ci.yml --ref main`.

**A check that failed for nothing.** Open the failed run of `ci` and choose Re-run failed jobs, wait until it is green, then do the same in the failed run of `dist`: it asks again and publishes what it had built. Not when a newer release is out by then; `publish` refuses, since it would hand every app the older build.

**A check that keeps failing for nothing** is named in one place, `MAY_FAIL` in `checks.yml`: that job is no longer waited for and a release goes out with a warning, while everything else still has to pass. `talk` is there now, since its made-up sound card stops a moment late on a busy runner, and `audit`, which says that a package has a known hole and not that this commit made one. Take a name out again once it is mended, and never add one because a release is in a hurry: that is what the check is for.

Only `publish` may write to the repository. The builds, which install and run some 500 packages of other people's, have a token that can read and nothing more, and no checkout keeps it.

## Newer packages

`.github/dependabot.yml` has Dependabot propose newer versions each Monday, for the app and for `server/`, as a few pull requests that `ci.yml` runs on. It merges nothing, and neither should anything else: a merge into `main` that touches the app is a release. A version is a week old before it is proposed; one that closes a known hole comes at once.

- **small**: minor and patch versions together. Green, and nothing in it that the app is made of (React, Motion, Vite)? Merge it. Otherwise look at the app first: `npm run ship:mac` from that branch.
- **electron**: with everything Electron is packed and updated with. Never by its green checks alone. Ship it to one computer, leave it a day, and see that an update still goes in, since it is the updater that would have to bring the way back.
- **phone**: the iPhone's native part. Phones take no web layer built for another one (`shell` in `mayorly-phone.json`), so from the release after it every phone stays at what it has until the app is installed anew. Take it with a `ship:ios`, not before.
- One major version alone: read what it breaks. `sherpa-onnx-node` goes with the voice's models, so a new one means the checks on both systems (`docs/voice.md`).
- **server**: merged, it does nothing until `npm run deploy`.

Several may touch the same line of `package-lock.json`. Merge one, and Dependabot makes the others again.

## Taking a release back

No installed app ever goes to a lower version: not Windows, not a Mac, not a phone's web layer. So a release is taken back in two steps: nobody else gets it, and those who have it get a newer one.

1. **Stop it.** Every app asks for the latest release, so make the one before that one again. `GOOD` and `BAD` are tags, as `gh release list` shows them.

   ```
   gh release edit $BAD --prerelease --latest=false
   gh release edit $GOOD --latest
   curl -sL https://github.com/shane1595042264/mayorly-app/releases/latest/download/latest.yml | head -1
   ```

   The last line has to say the good version. Do not delete the bad one: a phone or a computer in the middle of the download only logs an error and asks again, but nobody could look at what it was. This reaches nobody who has it, nor a computer that has downloaded it and installs it as Mayorly quits. Hence:

2. **Put it right with a newer one.** Mostly that is the fix, or the change taken out again, pushed as ever:

   ```
   git revert <the commit>      then push main: a release some 13 minutes later (its own words, "This reverts commit", tell the checks that the tests it takes back are meant)
   ```

   When nobody knows yet which change it was, release an earlier commit again, under a new and higher version:

   ```
   git rev-parse $GOOD          its commit, all 40 letters
   gh workflow run dist.yml --ref main -f commit=<that commit>
   ```

   It builds that commit as it was, with everything a release has to pass. Three things to know before: `main` still has the bad change, so the next push releases it again unless it is reverted there too. An app of last week does not know what was added to the save since, and a field it does not know can be lost as it writes, so go back a day rather than a month, and prefer the revert where the app does start. And a phone takes it only when its native part is the same (`shell` in `mayorly-phone.json`); else it says that it needs an install. (Written on 2026-12-28 and not yet used for real.)

3. **See that it arrived.** `gh release list` has the new one as Latest; a computer asks half a minute after its launch and every half hour, and its `logs/mayorly.log` then says `[updates] ready` with the version.

**An app that dies as it starts** cannot ask by itself. For that there is safe mode, below: open it a third time and it fetches the newer version. A person who cannot wait installs the good release by hand from its page; the save stays where it is.

**The Chrome extension** cannot be taken back in the store. Mend it, raise `MANIFEST.version` in `src/main/extension.ts`, and push.

**The server** is under The server, below.

## Safe mode

`src/main/bootguard.ts` writes each start into `boot.json` beside the save and takes it away again once the HUD has been up for 30 seconds. After two starts of one build that never got that far, the next one runs nothing of Mayorly but the updater, says `Mayorly did not start twice`, looks for a newer version at once and puts it in by itself, with Download, Open data folder and Try again beside it. The start after that is an ordinary one again, so nothing that has passed locks anybody out.

## What the app does for a release already

- One log a user can send: `logs/mayorly.log` in the data folder (Open data folder in the tray, or the menu bar on a Mac). Uncaught errors are written there. A page that dies or stands still for 15 seconds is started again, however often it does: at once three times, then after a while that grows to ten minutes, and it is said once (`src/main/log.ts`).
- A report of what broke, where somebody says yes to it (`src/main/crashes.ts`): `docs/operations.md`, Crash reports.
- A save that a power cut cannot leave empty: it is on the disk before it takes the last one's place (`replace` in `src/main/store.ts`; 9 ms for a small save and 33 for one of 20 MB, on a Mac).
- Backups: `backups/` beside the save, one copy a day (14 kept) and one before a sync or an import replaces the state (6 kept). All but the newest two are gzipped (`.json.gz`; `gunzip -k <file>` opens one). A save that cannot be read falls back to the newest backup that can. With none that can, or with the save gone, it says so (`store.trouble`) and never looks like a first run. Settings, Your data lists them, with what the account kept of the last 30 days beside them when signed in, and puts one back (`src/main/restore.ts`).
- Export and import in Settings, account deletion in Settings (Apple guideline 5.1.1(v)), and the server removes the account's document the moment it is asked.
- Updates: the direct-download build checks GitHub releases after launch and every half hour, downloads quietly and checks the release notes before asking Update now or Later (never over a running focus block). Later leaves Restart to update in the tray (the menu bar on a Mac). A Developer ID Mac, Windows and an AppImage install on quit. A Mac without a Developer ID installs at the next launch. A deb waits for an explicit install because it may ask for an administrator password. An update that does not go in within 30 seconds of Update now, or says that it cannot, gives the app back as it was (`goingDown` in `updates.ts`). A Mac build without a Developer ID updates itself (`src/main/macupdate.ts`): it reads `mayorly-mac.yml` from the latest release, downloads the zip for its architecture, checks the sha512 and the signature, and a small script swaps the bundle after the app quits; `logs/update.log` in the data folder says what it did, and one that failed twice is dropped. A Developer ID build goes through electron-updater like Windows, with three Mac rules in `updates.ts`: a release is offered only once macOS's own updater has taken it, since it may turn one down that electron-updater calls downloaded; a ship:mac build, which has no `app-update.yml` (electron-builder writes it only for a dmg or a zip), writes its own beside the save (`APP_UPDATE_YML` in `macfeed.ts`; `setFeedURL` alone answers the check but the download still reads the file), and a release is downloaded only when `shouldOffer` (`macfeed.ts`) passes, so never one from the commit the Mac runs (the signed CI path stamps `latest-mac.yml` with it) or one published before its build. Squirrel installs a downloaded release as the app quits, so `ship:mac` drops a staged one before it quits the app. The portable Windows exe never checks: it would install the setup on quit.
- `mayorly://` links for Shortcuts, Raycast and browsers: `capture?text=`, `add?title=&notes=&due=&ledger=`, `start?task=`, `open?tab=`, `task=` or `ledger=`, `deck`, `plus`, `pause` (`src/shared/deeplink.ts`). A start needs a name that means one task alone, or its id. None clears, deletes, spends or sends.

## Direct download (first)

Needs an Apple Developer Program membership (99 USD a year) and, from it, a **Developer ID Application** certificate.

Done on 2026-12-02: "Developer ID Application: JUNTAO LI (88FX7T6985)", valid to 2028-01-01, made from a key generated on the founder's Mac. The key, the certificate, the `.p12` and its password are kept on that Mac, outside the repository (Still the founder's own, below), the identity is in the login keychain with codesign allowed, and the five secrets below are set in the repository. `ship:mac` picks the identity from the keychain on its own. Before the certificate runs out, make a new one the same way (a CSR from `openssl req`, uploaded at developer.apple.com, Certificates, +, Developer ID Application), import it, and replace `CSC_LINK` and `CSC_KEY_PASSWORD`. A Mac on a Developer ID build updates through electron-updater, which reads `latest-mac.yml`; only the ad-hoc CI path writes `mayorly-mac.yml`, so never let a signed Mac meet unsigned releases.

1. Export the certificate and key as a `.p12`. In the repository secrets set `CSC_LINK` (the file, base64), `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` (from appleid.apple.com) and `APPLE_TEAM_ID`. With these present the workflow signs with the hardened runtime (`build/entitlements.mac.plist`) and notarizes; without them it ad-hoc signs, which Gatekeeper refuses on first launch until Open Anyway. If Apple refuses the notarization login (changing the Apple ID's password revokes every app-specific password, and the log says `HTTP status code: 401. Invalid credentials`), the build goes out signed but not notarized, with a `Not notarized` warning on the run: make a new app-specific password at appleid.apple.com and put it in `APPLE_APP_SPECIFIC_PASSWORD`.
2. Locally, a certificate in the keychain is found on its own: `CSC_NAME="Developer ID Application: Name (TEAMID)" npm run ship:mac` signs the installed copy too.
3. Without a Developer ID, `sh scripts/local-cert.sh` once per machine puts a self-signed "Mayorly Local" certificate in the login keychain and `ship:mac` signs with it. macOS ties a keychain Always Allow (the safeStorage prompt) to the app's designated requirement; ad-hoc signatures change every build, one certificate does not, so the prompt is answered once.
4. Windows: SmartScreen warns about unsigned installers until the publisher has reputation or a certificate. Azure Trusted Signing is the cheap route; set `WIN_CSC_LINK` (a base64 `.pfx`) and `WIN_CSC_KEY_PASSWORD` as repository secrets, which the Windows package step in `windows.yml` reads, or sign with the `signtool` step electron-builder documents. The Apple certificate is scoped to the Mac steps and never reaches the Windows signer.

## Mac App Store (after)

What is in place: the `mas` target (`npm run dist:mas`), the sandbox entitlements (`build/entitlements.mas.plist`, replace `TEAMID`), the helper entitlements, `LSUIElement`, `ITSAppUsesNonExemptEncryption`, account deletion, export, no tracking. Nothing in the app needs an API the sandbox refuses: global hotkeys go through Carbon, the keychain seals the AI keys inside the container, the loopback sign-in server is covered by the network server entitlement, and the data folder is the container's.

What only the founder can do:

1. App Store Connect: create the app with bundle id `app.mayorly`, a **Mac App Distribution** certificate, a **Mac Installer Distribution** certificate, and a Mac App Store provisioning profile saved as `build/embedded.provisionprofile`.
2. Build with `npm run dist:mas` on a Mac with those certificates, upload the `.pkg` with Transporter, and submit.
3. **Sign in with Apple (guideline 4.8).** An app that offers Google sign-in must offer Sign in with Apple too. Either add it to mayorly-api (verify Apple identity tokens against Apple's key set the way `server/src/auth.ts` verifies Google's, and open `appleid.apple.com/auth/authorize` through the same loopback flow) or build the store version without the Account section (`MAIN_VITE_API_URL` unset hides it) until that lands. The direct-download build is not bound by 4.8.
4. A privacy policy URL. `server/site/privacy.md` is the text, served at https://mayorly-api-production.up.railway.app/privacy.
5. Privacy labels, from `server/site/privacy.md`: with an account, "Email Address" and "Name" linked to the user for app functionality, and "Other User Content" (the entries) linked to the user; nothing used for tracking. With the clerk, entry titles go to the AI provider the user chose, under that provider's policy. The store build reads no Contacts, calendars or Reminders, so it needs no labels for them: `after-pack.cjs` puts the Mac helpers (the app watcher, the Contacts reader for the calendar's birthdays and the reader of the Mac's calendars and Reminders) in the direct-download build only. The iPhone's labels, Contacts included, are in `docs/appstore/listing.md`.
6. Screenshots, the listing, and the hand-drawn art. Reviewers open the app with no account and no AI key, so the empty flow has to carry the first minute, which it does.

## The server

mayorly-api deploys from `server/` with `npm run deploy`, by hand or by `web.yml` as something lands on `main`, once it has the token for that ([platforms.md](platforms.md)) (`scripts/deploy.mjs`: it stages `server/` with the `src/core` files the bundle needs and runs `railway up` with `RAILWAY_API_TOKEN` from `.env.local`, the folder linked to the `mayorly` project). It sends a commit and never a working tree: with a file of the server or the core changed since the last commit it stops and lists them, and it checks the types first. The commit goes into the image as `MAYORLY_COMMIT`, `/health` answers with it, and the deploy waits up to five minutes until it does.

To take a server back: on Railway, mayorly-api, Deployments, the one before, Rollback. That builds nothing and takes a minute. From the code instead: `git worktree add ../mayorly-back <the commit>`, `npm ci` there and in its `server/`, then `npm run deploy` in its `server/` with `RAILWAY_API_TOKEN` set. The deploy prints both, with the commit that ran before. The tables are only added to at a start, never changed, so the server before reads them. A backend taken back does not take back what an app has sent meanwhile.

The service's Railway settings (build with the Dockerfile, the `/health` check, the restart policy) are `server/.railway/railway.ts`, which Railway reads only when it is applied: every deploy plans it first and stops, showing the plan, when it would change anything, and `npm run deploy -- --settings` applies it and deploys. Change those settings there, not on Railway's dashboard, where the next applied plan would undo them. The connector writes through the bundled core, so deploy the server again after a change to `src/core`. The connector's Google sign-in needs `CONNECTOR_GOOGLE_CLIENT_ID` and `CONNECTOR_GOOGLE_CLIENT_SECRET` (a Web client; `docs/connector.md`). Production needs `JWT_SECRET` (32 characters or more), `GOOGLE_CLIENT_IDS` and `DATABASE_URL`; the schema brings itself up to date on boot. A client on an older build cannot overwrite a newer document (the server refuses a lower schema), and Sign out everywhere bumps the account's token version.

## Still the founder's own

Nobody else can do these: they need his name, his money or his accounts.

1. **Windows signing.** Until then SmartScreen warns whoever downloads the installer, and the updater on Windows has no signer to compare a download with. Azure Trusted Signing, or a certificate (Direct download, 4). Set `win.signtoolOptions.publisherName` with it, so that electron-updater refuses an installer signed by anybody else.
2. **The App Store**, both of them: Mac App Store, above, and `docs/appstore/` for the iPhone.
3. **The signing key.** A copy of it somewhere that is not this Mac, and its password somewhere that is not beside it (a password manager), or whoever gets the one gets both.
4. **The secrets that sign, for main alone.** On GitHub, Settings, Environments, a new one called `release` with `main` as its only deployment branch, and `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` and the `CWS_*` ones moved into it. Then `environment: release` goes on the jobs that sign, in `mac.yml` and `windows.yml`, and on `publish`, in the same hour: without it they find no certificate, and the Mac's build goes out ad-hoc signed.
5. **Word of a release that was held back.** GitHub sends mail for a failed run (its Settings, Notifications, Actions). With that off nobody hears that the checks stopped one.

## Checks before pushing to main

Git runs them by itself, once `npm install` has set its hooks up (`node scripts/check.mjs --hooks` does it by hand). `npm run check` runs the same over the files as they lie, before a commit.

- **Every push to `main`** (`.githooks/pre-push`): all tests, the types, and in a real browser engine a stream's sound and the everyday things by real keys (switching, Capture, Find, the swap menu, the deck's pages, the couch, the market, the calendar, Settings, the AI team), on that very commit, in a clean worktree of its own (`.claude/worktrees/proof`), three to four minutes. What passes is kept as a proof of those files, so the same ones are never tried twice, an install after the push included. Then the tests the push changes or throws away are tried as they were before: one that held and does not any more stops the push, unless a commit in it says that it is meant, a line for each file. So does one for which fewer tests ran than for what `main` has now:

  ```
  Changed on purpose: src/shared/eyes.test.ts: a break only tells you, as the founder asked for
  ```

- **Every pull** (`.githooks/post-merge`, `post-rewrite` after a rebase, `post-commit` after one that had a conflict): the same checks on what came in. A pull cannot be taken back by a check, so it says what is wrong, and nothing can be installed from there until it is mended.
- **Every install and deploy by hand** (`ship:mac`, `dist:win` on a PC, `ship:ios`, `ship:testflight`, the server's `npm run deploy`): only a proven commit, with nothing loose beside it, and with the packages that commit asks for; looked at once more after the build, since somebody may have gone on in that folder meanwhile (`--still`). After `ship:mac` it looks whether the new version is up, its start was a good one, its log is clean and the browser's extension is heard (`scripts/installed.mjs`).
- **GitHub** runs its own on top, on its Macs, Windows and Linux machines, and a release or the server waits for them (above).

What the checks hold is listed in [promises.md](promises.md), ticket by ticket, with what nothing holds yet. Something reported broken gets a check that fails on the code as it is, before it is mended.

A proof that should not be believed any more is made again with `node scripts/check.mjs --commit HEAD --again`. The folder it is made in and `<the repository>/.git/mayorly-proof` can be deleted at any time. Two checks at once wait for each other, as long as the first is at it; one that is not through after twenty minutes is stopped, and its part is named.
