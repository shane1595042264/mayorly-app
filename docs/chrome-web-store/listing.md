# The Chrome Web Store listing

Everything the developer dashboard asks for, in the order it asks, ready to paste. The item is
**Mayorly**, ID `odkeagbbdjbjjceonjkpdgnhefopilkb`, at https://chrome.google.com/webstore/devconsole.

## Where it stands

- **1.19.0 leaves nothing of its mute behind** (MAYOR-208): Twitch and YouTube write each press of their mute button down for
  their next page, so a tab opened while Mayorly had a stream muted began silent, and nobody knew whose silence that was. It is
  set back at once now. A sound the player ignores is asked for again. It says for how long a page's video has been playing, so
  that one somebody opens at work is not taken for the stream, and a page counts as come to only once it stays in front, since
  Ctrl+Tab passes over it. It asks for nothing new. Submitted on 2027-01-01.
- **1.18.0 has a stream's sound go with the desk at once** (MAYOR-208): the extension keeps one question open at the app, so
  that the pages hear of a switch within a few thousandths of a second, where they asked every five seconds. It asks for
  nothing new, so nobody has to allow anything. Before it is submitted the privacy page has to say what it says of the
  sound (a push to main puts it live). Submitted on 2026-12-31 and published the same day.
- **2026-12-29: 1.17.0 is published.** Submitted on the 28th. It adds the page
  you are on, a link or the words you selected as a task, from the toolbar's box, the menu of a right click and a key
  (Alt+Shift+M, Option+Shift+M on a Mac). It asks for one permission more, `contextMenus`, and for no new site. Chrome
  shows a person nothing for that one: it has no warning in Chrome's own list of permissions, so the update turns the
  extension off for nobody. What this version does with a page needs a Mayorly that has the door for it (`/capture`); with
  an older one it keeps the line and says so.
- **What was different in the dashboard this time:** the Test instructions box is closed until **Edit** is pressed, and is
  kept with a **Save changes** of its own; there is no **Submit for review** on that page, so submit from **Store
  listing**. Aside uploads only what lies in its session's own folder, so the zip is written there first (`fs.writeFile`
  into `./artifacts/`).
- **2026-12-27: 1.16.0 is published**, a quarter of an hour after it was submitted. Google wanted a sign-in
  again before it opened the dashboard; Aside's vault filled it.
- **It came up turned off for everybody who had 1.14.0**, since it asks for a site more (tv.youtube.com): the browser
  takes the update, turns the extension off and leaves it out of the toolbar's list until its person turns it on again
  under Extensions and allows the site. It says so nowhere they would look, and to them it is gone. The next new site goes
  into `optional_host_permissions`, asked for from the toolbar's box, never into `host_permissions` or a content
  script's `matches`; where that cannot be, tell people before it is out, with the clicks.
- **1.16.0 gives a stream its sound back** as you return to it: Twitch sets the volume anew for each
  ad, which the extension took for a change of yours and then left the stream muted. 1.15.0 was
  never uploaded; 1.16.0 has what is new in it as well, and asks for no more than it did.
- **1.15.0 mutes YouTube TV** as the desk leaves the couch (MAYOR-135). It asks for one more site,
  tv.youtube.com, so Chrome turns the extension off at the update until its person allows that.
- **2026-12-25: 1.14.0 is submitted and pending review**, to be published by itself once it has passed.
  Its toolbar box turns the triggers off for a while, and a YouTube video on screen waits for an eye
  break (MAYOR-106, MAYOR-107). It asks for no new permission, so Chrome updates everybody without a
  question. The first try said "Privacy policy link is not reachable" though the page answered: typing
  the same address again on the Privacy tab and saving had the store look once more, and it was fine.
- **2026-12-18: 1.13.0 is published**, at
  https://chromewebstore.google.com/detail/mayorly/odkeagbbdjbjjceonjkpdgnhefopilkb, and the store's
  own search finds it. Chrome's update check serves 1.13.0, with the files of
  `mayorly-chrome-extension-store-1.13.0.zip` (the store adds `update_url` to the manifest and a
  `_metadata` folder of its signatures). A change ships as a higher version, uploaded as below.
- **Earlier the same day: 1.12.0 rejected for Keyword Spam (Yellow Argon).** The description named
  six stream sites in brackets. The store allows at most five site or brand names in a description,
  and wants no word five times or more (the name Mayorly included). The texts below keep to both,
  and `src/shared/storelisting.test.ts` checks them on every test run.
- That rejection was fixed, not appealed. An appeal can be made only once per violation, and a
  second rejection for the same text counts as a repeat, so keep any new text to those rules.
- CI does not publish to the store yet: its `CWS_*` secrets are not set (each release's log says
  `[cws] no store credentials`), so a push to main never touches the store. Everything below is
  done in the dashboard.
- **Claude uploads and submits each new version by itself**, in the founder's Aside, with the
  steps below (their standing yes, 2026-12-25). Only a sign-in that Google asks for is theirs.

## Upload 1.19.0

The package: `mayorly-chrome-extension-store-1.19.0.zip`, on the newest release at
https://github.com/shane1595042264/mayorly-app/releases/latest. The privacy policy has to say what it says about a
stream's sound before this is submitted (https://mayorly.app/privacy, Watching a stream).

1. Open https://chrome.google.com/webstore/devconsole and click **Mayorly**.
2. **Package**, **Upload new package**, choose that zip. The version shown must be 1.19.0.
3. **Privacy**: replace the **host permission** box with [Host permissions](#host-permissions). Everything else there stays,
   and so do the **Store listing** and the **Test instructions**. **Save draft**.
4. **Store listing**, **Submit for review**, with automatic publishing left on. **Status** then says "This draft is
   pending review".

## What you need

- **The package:** `dist/chrome-web-store/mayorly-chrome-extension-store-1.13.0.zip`: the version
  is in its name.
  Build it just before you upload: `dist/` is not in git, so a copy already there can be an older
  version (the one built on 2026-12-17 was the rejected 1.12.0). In the repo folder run
  `node --experimental-strip-types scripts/extension-zip.mts dist/chrome-web-store/mayorly-chrome-extension.zip`
  (it writes the store zip, named with its version, beside the file it names; that other zip is the
  website's, not the store's), then check that
  `unzip -p dist/chrome-web-store/mayorly-chrome-extension-store-1.13.0.zip manifest.json | grep '"version"'`
  prints `"version": "1.13.0"`. The same 1.13.0 package is on every GitHub release from v0.1.161
  on: named `mayorly-chrome-extension-store-1.13.0.zip` from v0.1.162, and
  `mayorly-chrome-extension-store.zip` on v0.1.161 itself (v0.1.160 failed and was never
  published); v0.1.159 and older carry 1.12.0 or earlier.
  Each upload must have a higher version than the last one uploaded, and 1.13.0 is higher than any
  so far. It carries the new summary, and its toolbar box says at once when the app is not running.
- **The screenshots:** `docs/chrome-web-store/shot-1-ai.png`, `shot-2-stream.png`,
  `shot-3-feedback.png`, `shot-4-settings.png` (1280x800). They show the extension at work. The two
  old ones, a page of the app and a page of the website, did not.
- **The reviewer's steps:** `docs/chrome-web-store/testing.md`, which the Test instructions link to
  on GitHub, since the dashboard's box takes only 500 characters.
- **The icon:** `build/extension/icon128.png` (already uploaded; nothing to change).

## Before you submit

- Three pages must already say what the texts below say, and none of them goes live by itself.
  Open each in a private window just before you submit, and submit only when all three pass:
  - https://github.com/shane1595042264/mayorly-app/blob/main/docs/chrome-web-store/testing.md
    opens, not a 404. It is the Test instructions' Full steps link; a push of this repo puts it there.
  - https://mayorly-api-production.up.railway.app/privacy ends "Last updated 2026-12-26" and names
    the Twitch and YouTube players embedded on other sites. Only `cd server && npm run deploy`
    changes it, never a push.
  - https://shanejli.com/mayorly shows Mayorly 1.13.0 and the "Where it works" paragraph in its
    Chrome extension section, and its answer to "Mac or Windows?" mentions Open Anyway. A push of
    the website repo changes it (Vercel builds it).
- Kinder to a reviewer on a Mac: the Mac download notarized again. Since at least 2026-12-16 every
  release has gone out signed but not notarized (Apple answers `401. Invalid credentials`), so
  macOS says it cannot verify Mayorly; `testing.md` says how to open it anyway. The fix is a new
  app-specific password in the `APPLE_APP_SPECIFIC_PASSWORD` secret (`docs/release.md`), then any
  push that makes a release.

## Resubmit, step by step

1. Open https://chrome.google.com/webstore/devconsole and click **Mayorly**.
2. **Package** (left menu): click **Upload new package** and choose
   `mayorly-chrome-extension-store-1.13.0.zip`. Check the version shown is 1.13.0.
3. **Store listing:**
   1. **Description:** click in the box, select all (Cmd+A), delete, then paste the text from
      [Description](#description) below, exactly as it is. The store shows it as plain text: the
      line breaks and the `- ` bullets appear as typed.
   2. **Category:** Workflow & Planning (in 2023 Google split the old Productivity category; this
      one is for time trackers and focus tools). **Language:** English.
   3. **Screenshots:** delete both old ones (point at each, click its delete icon; the store holds
      five at most), then upload the four new ones in order, 1 to 4.
   4. **Homepage URL:** `https://shanejli.com/mayorly`. **Support URL:**
      `https://github.com/shane1595042264/mayorly-app/issues`. (No change.)
   5. Click **Save draft** (top right).
4. **Privacy:** every box here still holds the text of the first submission, so in each one select
   all (Cmd+A) and delete before you paste.
   1. **Single purpose description:** paste [Single purpose](#single-purpose).
   2. **Permission justification:** paste [activeTab](#activetab) into the activeTab box,
      [scripting](#scripting) into the scripting box, [contextMenus](#contextmenus) into the contextMenus
      box and [Host permissions](#host-permissions) into the host permission box.
   3. **Are you using remote code?** No.
   4. **Data usage:** tick exactly the five boxes in [Data usage](#data-usage), leave the other
      four unticked, and tick all three statements under them.
   5. **Privacy policy:** `https://mayorly-api-production.up.railway.app/privacy`. (No change to
      the address; the page must be the one checked in [Before you submit](#before-you-submit).)
   6. Click **Save draft**.
5. **Test instructions:** leave Username and Password empty. In **Additional instructions**, select
   all and delete, then paste [Test instructions](#test-instructions); the box takes 500 characters
   at most, and the block is under that. Click **Save draft**. The store calls this tab optional;
   here it is how a reviewer sees anything happen, since the extension needs the app.
6. **Distribution:** public, all regions, free. (No change.)
7. **Account** (left menu): turn on the emails for an item published and an item staged, so an
   approval reaches you too. A rejection always does.
8. Back on the item, click **Submit for review** (top right). In the dialog, leave automatic
   publishing after review on, then confirm. If you turn it off, it must be published by hand
   within 30 days of approval.
9. Watch the item's status in the dashboard: Pending, then Published. Most reviews take a few days,
   some a few weeks, and one after a rejection can take longer. If you spot a mistake while it
   waits, **Cancel review** in the item's menu returns it to a draft. If it is still waiting after
   three weeks, ask One Stop Support (support.google.com/chrome_webstore/contact/one_stop_support).

If it is rejected again, the email names a violation ID; look it up at
https://developer.chrome.com/docs/webstore/troubleshooting, fix that, and resubmit. Appeal only a
verdict you believe is wrong.

## Paste-ready text

### Summary

Nothing to paste: the store takes it from the package (`MANIFEST.description` in
`src/main/extension.ts`, 132 characters at most). From 1.17.0 it reads: "Turns a page into a task for the
Mayorly desk timer, which switches you while an AI answers or at a stream's death or ad break."

### Description

```text
Needs the Mayorly desk timer for Mac or Windows, running on the same computer (free at shanejli.com/mayorly). This extension hands it things to do that you find in Chrome, and reports a few moments at which it should move you to something else.

What it does

- Add what you are looking at. Press the toolbar button, or right-click a page, a link or some words you selected. A box opens with a line you can change; Enter adds it to your list, with the address in its notes. With the timer closed, the line waits in the browser until it runs again.

- Switch while an AI answers. When you send a prompt in ChatGPT, Claude or Gemini, you can be moved to your other work while the reply is written. The extension only notices that the chat's Stop button appeared; it never reads your prompt or the reply.

- Back to work at a death or an ad break. While your task is to watch a stream, the extension samples the video as a tiny grid of colours to tell a League of Legends death or a GTA 6 "Wasted" screen from play, and on some of the supported sites it notices an ad. You are switched back to work, and the streams playing in Chrome can be muted until you return. Bring a live stream to the front, and the timer moves you to watching it. The supported video sites are listed at shanejli.com/mayorly.

- A break for your eyes misses nothing. If you have the app black out your screen for 20 seconds, a film playing in the tab in front of you pauses and carries on afterwards.

- Off for a while. The toolbar button lists every one of these moments with its own control: off for 15 minutes, an hour, or until you want it back.

- Feedback. The same button opens a box for telling the developer about a bug or an idea. Your words go with the domain you are on and, only if you tick the box, a picture of the tab.

What it reads, and where it goes

The extension sends everything only to the desktop app on your computer (127.0.0.1); only feedback you send goes on from there, to the developer. No analytics. What you add goes over as the box shows it, once you press Add: your line, the title and address, and the words you selected. On the AI chats: only that you sent a prompt, and in which one. On the supported video sites, and in some of their players embedded elsewhere: the title and the game it names, whether it is live, in front or showing an ad, and the size of the player; while a task watches it, also the colour grid (for the Wasted screen, two one-bit maps of the middle of the frame). For a break it learns nothing of the film: it only asks the app whether one is on. Feedback carries your words, the domain, the picture if you ticked it, and, if you are signed in, your account's name and email so the developer can reply. Each rule can also be turned off in the app, under Auto switch.
```

### Single purpose

```text
Connects Chrome to the task list and desk timer of the Mayorly app on the same computer. The user can add the current page, a link or selected text to that list as a task, from the toolbar button, the right-click menu or a key. And the extension tells the app about moments when the user's task should change: an AI chat (ChatGPT, Claude or Gemini) starting to write an answer; a streamer's death (League of Legends or GTA 6) or an ad break on a stream watched during a Mayorly task; a stream brought to the front. The app makes the switch; the extension can mute the streams until the user returns, and pauses the YouTube video on screen during the timer's 20 second eye breaks. The toolbar button also turns these triggers off for a while, and sends the user's feedback about Mayorly to its developer.
```

### activeTab

```text
Used only after the user clicks the toolbar button, presses its key or picks "Add ... to Mayorly" from the right-click menu, on that tab alone. It reads the tab's title and address and the selected text, to fill in the line the user can add as a task; nothing is sent until they press Add. In the feedback box, chrome.tabs.query reads the tab's domain, which goes with the feedback, and chrome.tabs.captureVisibleTab takes a picture of the tab only when the user ticks "Attach a picture of this tab". A page can be added, and feedback sent, from any site; activeTab is narrower than <all_urls> and the tabs permission, so the extension asks for neither.
```

### scripting

```text
Used for two things, both with chrome.scripting.executeScript and only with code from the package.

1. When the user opens the toolbar box on a page, or picks "Add ... to Mayorly" from its right-click menu, a function of a few lines reads the selected text there (never from a password field) or the picked link's own text, to fill in the line the user can add as a task. It needs activeTab, so it runs on that tab alone and only after that click or key.

2. In chrome.runtime.onInstalled, when the extension is installed or updated (not when Chrome itself updates), it runs content.js and stream-eye.js in tabs already open on the sites in host_permissions, so they work without the user reloading those tabs.
```

### contextMenus

```text
Adds three items to the right-click menu: "Add this page to Mayorly", "Add this link to Mayorly" and, on selected text, "Add ... to Mayorly". Picking one opens the extension's box with a line made from the page's title, the link's text or the selected words, which the user can change and add as a task to the Mayorly app on the same computer. Nothing is read or sent until an item is picked.
```

### Host permissions

```text
127.0.0.1:47731 is the Mayorly desktop app on the same computer. Messages go there and nowhere else; the app passes on only feedback the user sends. Plain HTTP, since it never leaves the computer.

chatgpt.com, claude.ai, gemini.google.com: content.js checks twice a second whether the page's Stop button shows, and reports only that a prompt was sent, and where.

twitch.tv, player.twitch.tv, youtube.com, tv.youtube.com, kick.com, bilibili.com, live.bilibili.com, huya.com, douyu.com, and the Twitch and YouTube players embedded on other sites: stream-eye.js reports the page title and game, whether it is live, in front, silent or showing an ad, and the player's size. Only while the user's stream task runs does it read a 32x18 grid of the video's colours (for GTA 6, two one-bit masks of the frame's middle). It mutes and unmutes the player when the app switches the user away and back, and pauses a YouTube video during the app's eye breaks.

They also let the install step reach open tabs.
```

### Data usage

The store counts data an extension handles even when it never leaves the computer (its User Data
FAQ, question 3). Tick these five; the notes say why, and are not pasted anywhere.

- [x] **Personally identifiable information:** feedback sent while signed in to Mayorly carries the
  account's name and email, which Mayorly's server adds from the sign-in so the developer can answer.
  The extension never reads them from a page.
- [x] **Personal communications:** the words of the feedback.
- [x] **Web history:** the domain feedback is sent from (to the developer, with it), and the titles
  of pages on the supported stream sites and of the Twitch and YouTube players embedded on other
  pages (only to the app on the same computer), and the title and address of a page or link the
  person adds as a task (only as they press Add, and only to the app, which keeps them with the task).
- [x] **User activity:** that a prompt was sent to ChatGPT, Claude or Gemini, and on which site,
  known from the page's Stop button, and when a stream page is brought to the front (only to the
  app). On a stream page the moment of a click or a key, never which, tells the person's own change of
  the sound from the player's; it is sent to nobody.
- [x] **Website content:** a picture of the tab, only when ticked (to the developer, with the
  feedback), and a 32x18 grid of a stream video's colours, its word masks and whether the site shows
  an ad (only to the app). The words a person selected, when they add them as a task (only to the app).

Leave unticked: health information, financial and payment information, authentication information,
location. Tick all three statements: not sold to third parties, not used for purposes unrelated to
the single purpose, not used to determine creditworthiness or for lending.

### Test instructions

```text
Needs the free Mayorly app (Mac or Windows) running on the same computer: shanejli.com/mayorly. No sign-in. Without it, the extension's box says so. Full steps: https://github.com/shane1595042264/mayorly-app/blob/main/docs/chrome-web-store/testing.md

Quick check: the app's Deck opens at first launch (on Windows, press Ctrl+Alt+comma so clicks work). On two pages click the extension, then Add. In Flow both are tasks: play one, then the other. Send a prompt on chatgpt.com: the app switches back.
```

## Rules for any later change to the listing

- **At most five site or brand names in the description.** Today: ChatGPT, Claude, Gemini, League of
  Legends, GTA 6. The stream sites are listed on shanejli.com/mayorly (its Chrome extension section)
  and in the privacy policy, never in the store's description, title, summary, screenshots or tiles.
- **No word five times or more**, the name Mayorly included, and a URL counts.
- **Describe the extension, not the app.** One sentence saying the app is needed is enough.
- **Screenshots show the extension at work**, with no list of sites. Since 1.17.0 the toolbar's box has "Add to Mayorly"
  at its top, which `shot-3-feedback.png` does not show yet.
- **Each permission in the manifest has its reason here**, which the test looks for.
- The privacy answers and the policy must say what the code does: a change to what the extension
  reads or sends changes `server/site/privacy.md` (deploy the server) and the data usage above.
- **The Test instructions box takes 500 characters at most.** The steps themselves are in
  `testing.md`, which it links to; keep that file true when the app or the extension changes.

## Publishing later versions

CI can upload and submit every new version (`scripts/cws-publish.mjs`, the last step of
`dist.yml`) once it has a way in: the Chrome Web Store API enabled in a Google Cloud project, a
service account made there whose email is added in the developer dashboard under **Account** (one
per publisher), and three repository secrets: `CWS_SERVICE_ACCOUNT` (that service account's JSON
key), `CWS_PUBLISHER_ID` (shown in the dashboard under Publisher, Settings) and `CWS_EXTENSION_ID`
(`odkeagbbdjbjjceonjkpdgnhefopilkb`). Without the secrets it does nothing. Then: bump
`MANIFEST.version` in `src/main/extension.ts`, push, and Chrome updates everyone after review.

It skips a version the store already has live or submitted, a rejected one included, and uploads
nothing while an earlier version is still in review (the store takes nothing new meanwhile); the
newest version then goes in with the first release after that review ends, or a run of `dist.yml`
started by hand with Run workflow. It does not wait for an approval: after a rejection, only a
release with a higher `MANIFEST.version` submits again, so a rejection fixed in the dashboard alone
(the listing or the privacy answers) is resubmitted there, with Submit for review. Its publish
submits whatever listing is saved in the dashboard, so change the listing there before pushing a
version that needs it. The store step can fail without failing the release, so read its `[cws]`
line in the run's log.
