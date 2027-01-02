# What has to go on working

Everything somebody has reported or asked for on the board, as what they can count on since, and what holds it to that. Taken
from tickets 1 to 206 on 2026-12-31, after an update had broken something that worked for weeks without one check seeing it
(MAYOR-208, MAYOR-209).

- `held` names a check that fails when it is no longer so: a test by its file and its name, or a script that tries the real thing.
  All of them run before every push to `main`, every pull and every install on the Mac (`npm run check`), or on GitHub's machines
  where they need another system. `src/shared/promises.test.ts` sees to it that each one named here exists.
- `open` is what no check sees yet, and where one would go. Most are of one kind: the rule is tested, and not the key, the row or
  the sheet in front of it. An entry with no `held` at all is one that only a person would notice; their number may fall, and a
  test fails when it grows.

**How to use it.** Before you change something, look up what it is part of here. Whatever is reported from now on gets an entry
with a check that fails on the code as it was, before its ticket is closed: write the check first and see it fail. When something
was asked to be otherwise, change the entry with it, and say so in the commit: a promise is taken back by the person it was made
to, never by a test that was in the way.

## The newest first

### MAYOR-216

Feedback I send arrives, whatever happens after Send: the sheet closed, Mayorly closed in the middle of it, no connection for hours, the computer started again. It is one ticket, however often it went. What is refused keeps my words and the picture, and says why.

- held: src/phone/feedback.test.ts > Send, Done, the page is ended, the app starts again and the network comes back
- held: src/phone/feedback.test.ts > wakes in front and offers a refused picture to change and send in its place
- held: src/shared/outbox.test.ts > writes before sending and finishes even with the sheet gone
- held: src/shared/outbox.test.ts > keeps the id across a restart in the middle, sending the oldest alone
- held: src/shared/outbox.test.ts > tries a new one at once, and lets nobody wait behind one that is never taken
- held: src/shared/outbox.test.ts > sends there and then what it cannot write down, and says so when that fails too
- held: src/main/index.feedback.test.ts > reports an outage and lets a refusal after launch be edited or discarded
- held: server/src/feedback.test.ts > files one id once, together, later and after a restart, charging it once

### MAYOR-217

On a Mac the tomato goes wherever a hand drags it, to the very edge of a screen and past it, and is put down where it is let go.

- held: src/main/overlay.test.ts > goes to the very edge of a screen, whatever fraction of a pixel the hand is at

### MAYOR-215

On the phone the timer and the task it runs for are one card, with the bar of the block as the line between them, and the buttons stand under it. They stay where they are, whatever is on it.

- held: src/phone/ui/timer.test.ts > has the timer and the task in one card, whatever it does, and its buttons under it
- held: src/phone/ui/timer.test.ts > has an hour and more in smaller figures, so that the card holds them
- held: scripts/web-look.mjs > the timer and its task are not in one card, or the buttons under it moved

### MAYOR-210

Each minute worked counts once and on the task it was worked on, also with no line, also when an assistant began something on that computer meanwhile, and also for a phone that was locked all night. Found by the random days of the sync: 15 and 34 minutes were gone, and tomorrow's repeating task stood in the evening before.

- held: src/core/handover.test.ts > has all of what was asked for when it was on that itself, cut off, until somebody there did something else
- held: src/core/handover.test.ts > goes by its own word on whether somebody is there, when it was closed with its timer left going and opened again cut off
- held: src/core/handover.test.ts > goes on with what was there to do as each of them began, whenever it is looked at

### MAYOR-209

Nothing reaches `main`, this Mac, the phone or the server unproven: every push, pull and install first runs all the tests, the types, and a stream and the everyday keys in a real browser engine, on that very commit. What a test held before a push it holds after it, or a commit says that it is meant to be otherwise.

- held: src/shared/check.push.test.ts > lets a good push from a linked worktree through, and leaves that worktree as it was
- held: src/shared/check.push.test.ts > lets nothing unproven through from a worktree that stands on a commit from before the gate
- held: src/shared/check.push.test.ts > checks a pull that had a conflict too
- held: src/shared/check.push.test.ts > installs nothing when the files or the commit went on while it checked
- held: src/shared/check.push.test.ts > does not take a commit for proven that has no check of the stream any more
- held: src/shared/check.push.test.ts > is asked on a PC as well, where npm run dist:win makes what is installed
- held: src/shared/check.push.test.ts > tells after a build whether what was built is still what was proven
- held: src/shared/check.push.test.ts > has git ask from the first install on, where a pull brought the hooks and nobody ran npm install
- held: src/shared/check.push.test.ts > asks for a word where fewer tests run than main has now, whatever it is that switches them off
- held: src/shared/check.push.test.ts > tries a test with what it stands on as it was, when that alone was made to fit
- held: src/shared/check.push.test.ts > waits for another check as long as that one is at it, and no longer
- held: server/src/workflows.test.ts > put a commit up though something newer is on main, and never over something newer that is up
- held: src/shared/check.push.test.ts > stops a test that never ends, and says which part it was in
- held: src/shared/check.push.test.ts > does not call an install well by the log of the one before it
- held: src/shared/check.test.ts > tries the tests a push changes or takes away as they were, with what they stand on
- held: src/shared/check.test.ts > takes a promise back only where a commit says which and why
- held: src/shared/check.test.ts > installs beside nothing that is in no commit, but for scripts somebody else has in package.json
- held: src/shared/check.test.ts > proves nothing with other packages than the commit asks for
- held: src/shared/check.test.ts > checks only commits being pushed to main
- held: src/shared/check.test.ts > knows a proof by its tree, not its commit
- held: src/shared/check.test.ts > does not trust missing, broken or failed proofs
- held: src/shared/check.test.ts > covers every test file git knows in this repository
- held: src/shared/check.test.ts > has no test that is switched off

### MAYOR-208

A stream goes quiet the moment the desk leaves its task and is heard the moment it comes back, with nobody at its page: on a page behind others too, through an update of Mayorly, and with the extension people still have from the store. What I set by hand stays. A page opened while Mayorly has one muted begins as it would without Mayorly.

- held: scripts/e2e-eye.cjs > goes quiet as the desk leaves, and is heard as it comes back
- held: scripts/e2e-eye.cjs > the same on a page nobody sees, for a while, and through an update of Mayorly
- held: scripts/e2e-eye.cjs > with the extension ${older.version} of the store, and as the new one takes its place
- held: scripts/e2e-eye.cjs > left by Option+Q with its page in front, and its tab only passed over
- held: scripts/e2e-eye.cjs > a film somebody plays at work keeps its sound
- held: scripts/e2e-eye.cjs > where the browser gives no sound to a page nobody has touched
- held: src/main/streamroom.test.ts > goes quiet as you leave it and is heard as you come back, with nobody at the page (%s)
- held: src/main/streamroom.test.ts > is heard as you come back after an update of Mayorly that came while it was muted (19:43)
- held: src/main/streamroom.test.ts > never goes quiet as you come to it: a mute that was still on its way counts for nothing (19:49)
- held: src/main/streamroom.test.ts > leaves what you set yourself: one you muted stays so, one you gave its sound back while away is heard
- held: src/main/streamroom.test.ts > leaves nothing of its mute with the site: a page opened meanwhile begins heard, as it would have without Mayorly
- held: src/main/streamroom.test.ts > leaves with the site what the person did: muted by their own hand, the next page begins silent and stays so
- held: src/main/streamroom.test.ts > takes back what the older one had left with the site, as it takes its place
- held: src/main/streamroom.test.ts > goes quiet though its page is loaded anew in the very moment it is told to
- held: src/main/streamroom.test.ts > is quiet from its first moment where its page or its player begins anew while the desk is elsewhere
- held: src/main/streamroom.test.ts > gives its sound back to a page that was loaded anew while it was muted, however long its video takes to begin
- held: src/main/streamroom.test.ts > goes quiet though you gave it its sound a moment before you left, and its volume was still on its way
- held: src/main/streamroom.test.ts > leaves alone what you gave its sound after the switch and before a late mute was there
- held: src/main/streamroom.test.ts > presses a player's button once and waits for a volume that takes its time
- held: src/main/streameye.test.ts > retries an ignored unmute at the six hundred millisecond confirmation
- held: src/main/streamroom.test.ts > stays quiet where you went, though the keyboard comes back to its page as Mayorly's own list closes (%i ms)
- held: src/main/streamroom.test.ts > stays quiet where you are, as you pass over its tab on the way to another (%i ms)
- held: src/main/streamroom.test.ts > is heard again after an ad break that took the desk away while you scrolled its chat
- held: src/main/streamroom.test.ts > goes quiet as it plays on by itself, where it stood still as the desk left (%i ms after that)
- held: src/main/streamroom.test.ts > a day, seed %i
- held: src/main/streambeside.test.ts > a film in a tab that was open all along, played %i s after you left the stream
- held: src/main/streambeside.test.ts > music that was paused for the stream and goes on %i s after you left it
- held: src/main/streambeside.test.ts > a film after an update of Mayorly that came as you had just left
- held: src/main/streambeside.test.ts > with a stream each: only the one on the desk is heard, also straight from one to the other
- held: src/main/streambeside.test.ts > the lid closed %i ms after the stream was left: quiet as it is opened again
- held: src/main/streambeside.test.ts > each way off a stream and each way back, with %s
- held: src/main/streambeside.test.ts > each of two browsers goes with it, whatever extension is in it
- held: src/main/overlay.test.ts > is known by its moment, and not where somebody has gone somewhere else already
- held: src/main/agents.test.ts > opens once its port is free, where the Mayorly before this one still had it as this one began

## Every day, with no ticket of its own

### Everyday: find a task and start it

Option+F, a few letters of its name and Enter put a task on the desk.

- held: scripts/e2e-desk/capture.cjs > Find or start puts the matching task on the desk

### Everyday: clear the task on the desk

Clearing the task on the desk pays a coin for each of its tomatoes and goes on to the next one.

- held: scripts/e2e-desk/flow.cjs > Clearing the desk task pays its tomatoes and goes on to the next task

### Everyday: Escape

Escape goes back one step at a time, and nothing typed is lost by it: a ledger's form keeps what was changed, and with nothing open any more one press closes the deck.

- held: scripts/e2e-desk/couch.cjs > Escape in a ledger's form keeps what was typed and goes back one step
- held: scripts/e2e-desk/couch.cjs > Escape in the form of a new ledger keeps it for when that is opened again
- held: scripts/e2e-desk/couch.cjs > After ${what} one Escape closes the deck
- held: scripts/e2e-desk/flow.cjs > With tips in force mode a click still puts the cursor in the box for a new task

### Everyday: undo

What I did by hand can be taken back, and a task cleared by mistake stands where it stood. The line that offers it covers nothing I could press, on a small screen either.

- held: scripts/e2e-desk/flow.cjs > Flow steps and counted jumps pick rows, marked days affect only the marks, and clear can be undone
- held: scripts/e2e-desk/flow.cjs > On a small screen what Undo says lies on nothing that can be pressed

### Everyday: the clock

The tomato's clock counts down by itself, a second a second, and stands while the desk is paused.

- held: scripts/e2e-desk/switching.cjs > The tomato timer counts down by itself and stands while paused

### Everyday: what the couch costs

The couch takes a coin for each whole tomato on it, and going to work and back keeps both clocks where they stood.

- held: scripts/e2e-desk/couch.cjs > The couch charges each tomato and switching to work and back keeps the block clock

### Everyday: the market

Something in the market is bought by Enter on its card alone, and undo gives the coins back.

- held: scripts/e2e-desk/couch.cjs > The market buys only with Enter on the picked card and undo gives the coins back

### Everyday: a day of the calendar

The arrows pick a day, a new event lands on it once, undo takes it away, and the plan keeps out of busy time.

- held: scripts/e2e-desk/calendar.cjs > Calendar arrows pick a day, a new event stays there, undo removes it and plans avoid busy hours

### Everyday: headings and priorities

A ledger takes headings, a key moves a task under one, and its priority shows on its row.

- held: scripts/e2e-desk/couch.cjs > A ledger heading is added, a key moves a task under it and p1 shows on its row

### Everyday: a setting changed

A switch turned in Settings stays turned, also once they are opened again.

- held: scripts/e2e-desk/settings.cjs > Settings search finds snooze, dark and sound, and a changed switch stays changed

### Everyday: Do anything

Option+K sets a choice by its name, opens what it names and answers a sentence.

- held: scripts/e2e-desk/settings.cjs > Do anything sets a named choice, runs a command and answers a typed request
- held: src/shared/commands.test.ts > a plain line, whatever settings there are by now
- held: src/shared/commands.test.ts > %s opens %s and changes nothing
- held: src/shared/commands.test.ts > %s sets %s

### Everyday: why the desk moved

The switch log says what was switched to and why.

- held: scripts/e2e-desk/switching.cjs > The switch log names the last switch and why it happened

### Everyday: get one of my AIs to answer

In Settings, Voice, each of my AIs that cannot answer yet says what is missing of its own, with the button that gets it or signs me in.

- held: src/renderer/src/deck/OwnWords.test.ts > says of each AI what is missing of its own, with the button that gets it
- held: src/renderer/src/deck/OwnWords.test.ts > has a sign-in to press for each that is signed out, and never a line for a terminal

## By ticket

### MAYOR-1

The correction box opened from a question mark has readable text against its background.

- held: src/renderer/src/styles/readable.test.ts > are told from the glass they stand on, a white window behind it included
- open: Add a rendered correction-box check of computed foreground/background contrast in `src/renderer/src/lib/filing.test.ts`.

### MAYOR-2

Finishing a focus block briefly shows how much progress was made on its tasks above the tomato.

- held: src/shared/impact.test.ts > focus that went to and fro between two tasks ends in the colour and the name of the one that had most of it, and says what each had
- open: Add a fake-clock rendered HUD check that ends a block, sees its task progress, and sees it disappear after the intended duration in a new `src/renderer/src/hud/Impact.test.ts`.

### MAYOR-3

The clerk asks for a correction only when it has almost no confidence in where a task belongs.

- open: Add filing responses immediately below and above the agreed confidence boundary and assert the rendered question mark in `src/shared/ai/service.test.ts` plus a correction-box component check.

### MAYOR-4

Every task row shows its accumulated progress in tomato units, including fractional tomatoes.

- held: src/core/core.test.ts > counts the tomatoes grown on an entry, the one ripening as a fraction
- open: Render a partly worked task and assert its decimal progress and tomato unit in `src/renderer/src/deck/TaskList.test.ts`.

### MAYOR-5

Option+Q switches between the two most recently selected tasks, dropping the third-oldest task.

- held: scripts/e2e-desk/switching.cjs > Option+Q goes back and back again, its held list picks a task and keeps only the last two
- held: src/core/core.test.ts > with nothing parked, goes back to the entry before the last swap, and only the last two count
- held: src/core/core.test.ts > a swap after a redeploy beats the parked session: only the last two places count

### MAYOR-6

The timer makes clear what its remaining minutes refer to.

- open: Add a rendered timer assertion that the remaining-time label identifies the current block in a new `src/renderer/src/hud/Pet.test.ts`, after confirming the intended copy from the original screenshot.

### MAYOR-7

Switching tasks while paused resumes the new task with the existing block time remaining.

- held: scripts/e2e-desk/switching.cjs > Switching while paused resumes the block where its clock stood; Option+P pauses and resumes
- held: src/core/core.test.ts > a swap you ask for resumes a desk on hold, the clock where it was; an automatic one does not
- open: Pause a visible timer and switch through the swap menu, in `scripts/e2e-desk/panels.cjs`.

### MAYOR-8

The first launch of a new build shows readable update notes with the build timestamp, once on that machine.

- held: src/shared/notes.test.ts > keeps the old text hash and shows a line only once across skipped builds
- open: Mount the update card with a new build and an old seen marker, assert its timestamp, dismiss it and relaunch to assert absence in a new `src/renderer/src/hud/UpdateNote.test.ts`.

### MAYOR-9

The selected Plus-menu tile is visually unmistakable among the other tiles.

- open: Add a rendered Plus-menu check that moving selection changes the filled or inverted tile with sufficient contrast in a new `src/renderer/src/plus/Plus.test.ts`.

### MAYOR-10

Holding Option+T and pressing an arrow opens the Plus menu on that arrow's arm immediately.

- open: Press the held shortcut and each arrow before the menu mounts and assert its selected arm in the proposed `scripts/e2e-keys.cjs`.

### MAYOR-11

Updating Mayorly does not repeatedly ask for the Mac login-keychain password.

- open: Add a Mac integration check with a safeStorage spy that opens a synthetic migrated save across build identities and verifies no subsequent keychain access in a new `src/main/seal.test.ts`.

### MAYOR-12

Each Plus-menu item displays a number that selects that item in the current arm.

- held: scripts/e2e-desk/panels.cjs > The swap menu browses without changing the desk, digits pick tiles and 0 is the couch
- held: src/renderer/src/plus/arms.test.ts > picks what it is on: ${name}
- open: Press each digit in each arm and compare the tile, in `scripts/e2e-desk/panels.cjs`.

### MAYOR-13

The Keymap lets me find and change the Plus menu's arm, cycle and apply shortcuts.

- open: Search for cycle, rebind cycle and apply, and use those bindings in the menu in the proposed `scripts/e2e-keys.cjs`.

### MAYOR-14

Opening the Plus menu expands it to its usable size even when its window begins tomato-sized.

- open: Mount at tomato dimensions, resize the host, advance mount timers and assert usable tile bounds in the proposed `src/renderer/src/plus/Plus.test.ts`.

### MAYOR-15

The task name associated with the tomato is prominent and easy to read.

- held: src/renderer/src/styles/readable.test.ts > are told from the glass they stand on, a white window behind it included
- held: src/renderer/src/styles/readable.test.ts > are 12 px at the least
- open: Hover the tomato and check the visible caption's computed weight, size and contrast in the proposed `src/renderer/src/hud/Pet.test.ts`.

### MAYOR-16

Each deck tab shows the number that navigates to it.

- held: scripts/e2e-desk/panels.cjs > The deck opens by its key, each numbered tab opens, and Escape closes its sheet before the deck

### MAYOR-17

Settings lets me resize text independently in the tomato, deck and Plus menu.

- held: src/core/core.test.ts > is per area, clamped, and stays with the machine
- open: Move each area's slider and verify only that area's computed text size changes in a new `src/renderer/src/deck/SettingsTab.test.ts`.

### MAYOR-18

Enter in Capture starts the new task at once on the existing clock while the clerk files it afterward, and Cmd+Enter only files it.

- held: scripts/e2e-desk/capture.cjs > Capture keeps a line, starts it on the running clock, reads Friday and shows slash orders
- held: src/core/core.test.ts > puts the new entry on the desk: a pomodoro when idle, a swap with the clock kept while a block runs, a resume on hold
- held: src/core/core.test.ts > the clerk filing it afterwards takes the desk along to the ledger
- open: The same with a clerk that answers late: the task runs first and is filed after, in `scripts/e2e-desk/capture.cjs`.

### MAYOR-19

A narrow task row still lets me read the full task title.

- open: Render a long title at the narrow supported width and assert wrapping or another accessible full-title presentation in `src/renderer/src/deck/TaskList.test.ts`.

### MAYOR-20

While holding Option+T, digits select the numbered ledger and zero selects the couch.

- held: scripts/e2e-desk/panels.cjs > The swap menu browses without changing the desk, digits pick tiles and 0 is the couch
- held: src/renderer/src/plus/arms.test.ts > picks what it is on: ${name}
- open: The digits with Option still held down, in `scripts/e2e-desk/panels.cjs`.

### MAYOR-21

Pausing the couch timer changes its appearance so that it visibly looks paused.

- open: Render running and paused couch timers and assert their distinct held styling in the proposed `src/renderer/src/hud/Pet.test.ts`.

### MAYOR-22

Option+Shift+R opens an editable quick drawer beneath the tomato for the current task's notes and checklist or the couch item's rules.

- held: scripts/e2e-desk/switching.cjs > The quick drawer follows the task on the desk after a switch
- open: Write in the drawer, reopen it and see it kept, for a task and a couch item, in `scripts/e2e-desk/panels.cjs`.

### MAYOR-23

Opening or closing the quick drawer leaves the tomato in exactly the same screen position.

- open: Record the tomato's screen rectangle before and after repeated drawer toggles in a Mac desktop check under the proposed `scripts/e2e-keys.cjs`.

### MAYOR-24

I can give a ledger its own color and turn off coin earnings without losing its counted work or being charged coins.

- held: src/core/core.test.ts > grows and counts tomatoes, mints no coin on ledger time or at the harvest, and still charges nothing
- open: Set Pays off and a theme in the ledger editor, work and clear a task, and assert the visible coin balance, tomato count and theme in a new `src/renderer/src/deck/LedgerEditor.test.ts`.

### MAYOR-25

The ledger editor offers a broad icon and color choice and Auto picks a suitable icon from the ledger title.

- held: src/shared/glyph-names.test.ts > are exactly the catalogue the shelf draws
- open: Enter a ledger title, press Auto with a stubbed clerk answer and verify the chosen icon and usable catalogue in the proposed `src/renderer/src/deck/LedgerEditor.test.ts`.

### MAYOR-26

The clerk schedules tasks and applies my requested adjustments without moving my own events, and I can subscribe to the plan in Google Calendar.

- held: src/core/core.test.ts > applies the commands it may, refuses the rest, and cannot reach a user event
- held: src/shared/ai/arrange.test.ts > includes the chosen mode, assumed length and events beyond the first week
- held: server/src/feed.test.ts > names the ledger a planned block is in, and when its task is due
- open: Submit a scheduling request with a fixed model reply, apply it beside a hand-made event and fetch the subscription feed to assert both outcomes in a calendar integration test under `src/main/calendar/`.

### MAYOR-27

The calendar fills available time automatically even for unestimated tasks and follows my planning range and finish-first or rotate choice.

- held: src/core/core.test.ts > an entry without an estimate gets one shortest session and is marked assumed; an estimate is kept to five minutes; the range may be one day
- held: src/core/schedule.test.ts > rotate mode takes one task from each ledger in turn, rush first, each ledger earliest due first
- open: Capture an unestimated task without asking the clerk to plan, change horizon and mode through Settings, and assert the resulting calendar blocks in a new `src/renderer/src/deck/CalendarTab.test.ts`.

### MAYOR-28

Reopening the quick drawer always shows the task or couch item currently on the desk.

- held: scripts/e2e-desk/switching.cjs > The quick drawer follows the task on the desk after a switch
- open: The Mac's own drawer window, hidden and shown again, which is no page of the browser's.

### MAYOR-29

Option+Q never switches to an older timer copy of the task already on the desk.

- held: src/core/core.test.ts > selecting the current leisure item keeps its timer and the previous task
- held: src/core/core.test.ts > does not switch to an older saved copy of the current task
- open: Seed a duplicated parked session, press Option+Q through the app and verify the visible task and clock in the proposed `scripts/e2e-keys.cjs`.

### MAYOR-30

Browsing the Plus menu changes nothing on the desk until the menu closes, when only the final choice starts or resumes.

- held: scripts/e2e-desk/panels.cjs > The swap menu browses without changing the desk, digits pick tiles and 0 is the couch
- held: src/core/core.test.ts > commits a final menu choice as one swap and resumes only that task
- open: The same with the desk paused, in `scripts/e2e-desk/panels.cjs`.

### MAYOR-31

Option+Q returns to the last task rather than treating a rest as another task in the swap queue.

- held: src/core/core.test.ts > switches out of a rest to the previous real task in the same sitting
- held: src/core/core.test.ts > returns to the last task from a rest when there is no other task
- open: Let a task reach rest, tap Option+Q and assert the previous task and running clock in the proposed `scripts/e2e-keys.cjs`.

### MAYOR-32

I can choose different work and break alarms or upload my own sound and hear the chosen alarm at the right transition.

- held: src/core/alarms.test.ts > keeps separate work and break choices on this device during sync
- held: src/main/alarms.test.ts > copies an upload into app data and reads it after the source file is gone and the store restarts
- open: Select a valid short uploaded fixture and a built-in break tone, advance both transitions and assert the decoded playback source in a new `src/renderer/src/hud/Callout.test.ts`.

### MAYOR-33

A task's displayed minutes and tomatoes agree with the actual time spent on it across switches, pauses and restarts.

- held: src/core/accounting.test.ts > keeps fractions across switches and never gives B the tomato started on A
- held: src/core/accounting.test.ts > settles a boundary on switch and on clear without waiting for a heartbeat
- held: src/core/accounting.test.ts > adds partial work across sittings, parking and a save/reload
- open: Feed that 107-minute history through the real row and HUD and assert both time and tomato labels in `src/renderer/src/deck/TaskList.test.ts` and the proposed `src/renderer/src/hud/Pet.test.ts`.

### MAYOR-34

History rows show accumulated work in tomato units as well as time.

- open: Render a completed task with fractional work and assert its tomato number and unit in `src/renderer/src/deck/EntryHistory.test.ts`.

### MAYOR-35

Reopening and clearing a task preserves its earlier completion history, notes, checklist snapshots and work intervals for me to review.

- held: src/core/history.test.ts > keeps notes, checklist snapshots and every interval across clear, reopen and reload
- open: Open a twice-completed task's history and assert both snapshots and work intervals in `src/renderer/src/deck/EntryHistory.test.ts`.

### MAYOR-36

I can recover deleted tasks from Trash and reopen completed tasks without losing their work history.

- held: scripts/e2e-desk/flow.cjs > Record, history and trash open by their keys, and a deleted task comes back
- held: src/core/core.test.ts > a deleted entry waits in the trash with its time, and a restore brings it back with its tomatoes
- held: src/core/history.test.ts > keeps notes, checklist snapshots and every interval across clear, reopen and reload
- open: Delete a worked task through the UI, restore it from Trash and reopen a completed task from History, asserting their titles and totals in a new deck integration test.

### MAYOR-37

A completed rest never restarts because a stale sync reply arrives from the same device.

- held: src/core/core.test.ts > the active computer never takes an older copy of its own desk from the server
- open: Delay an actual sync-loop response until rest has ended and assert the app still shows the following block in a sync-to-render integration test under `src/main/`.

### MAYOR-38

Auto in the ledger editor chooses a color distinguishable from the other ledgers.

- held: src/renderer/src/lib/themes.test.ts > is one no other ledger wears
- held: src/renderer/src/lib/themes.test.ts > stands farthest from the colours already worn
- held: src/renderer/src/lib/themes.test.ts > takes the least worn colour once every colour is on a ledger
- open: Press Auto in an editor beside existing colored ledgers and assert the saved and rendered chosen color in the proposed `src/renderer/src/deck/LedgerEditor.test.ts`.

### MAYOR-39

The Mac app finds and installs new GitHub releases without a manual ship, including builds without a Developer ID.

- held: src/main/macfeed.test.ts > lets the download start, where setFeedURL alone does not
- held: src/main/updates.test.ts > is offered once macOS has taken it, not when the file is here
- open: Upgrade a disposable Mac app bundle through the local release-feed fixture and assert the relaunched build version in a new `scripts/e2e-update.cjs` wired into Mac CI.

### MAYOR-40

One tap of Option+Q selects the task visited immediately before the current one.

- held: scripts/e2e-desk/switching.cjs > Option+Q goes back and back again, its held list picks a task and keeps only the last two
- held: src/core/core.test.ts > a tap goes to the task worked on last, through the quick switch so its clock comes back
- held: src/core/core.test.ts > a tap after a clear goes to the task the list shows, not to whatever the cleared one's ledger holds
- open: The same after a task was cleared, in `scripts/e2e-desk/switching.cjs`.

### MAYOR-41

Controls always fits the window so its title and search box remain reachable.

- open: Open Controls at minimum window size and maximum text scale and assert title/search rectangles are inside the viewport in a new `src/renderer/src/deck/Keymap.test.ts`.

### MAYOR-42

A captured task is eventually filed when one clerk model is busy, by trying another model and retrying later if necessary.

- held: src/shared/ai/service.test.ts > hands a busy model over to the next one
- held: src/shared/capture.test.ts > lands in the tray and is filed on a later try
- open: Connect the real capture service, clerk and reducer to a stub provider that first returns busy, advance retries and assert the task leaves the visible tray in a capture integration test.

### MAYOR-43

An update prompt appearing over What changed remains answerable and never leaves all Mac windows blocked.

- open: Open What changed, trigger a second update prompt and dismiss it through real Mac window input in the proposed `scripts/e2e-update.cjs`.

### MAYOR-44

iPhone timer notifications make a sound and the current timer is available on the Dynamic Island.

- held: src/phone/course.test.ts > is the glance, with the blocks to come and what Done clears
- held: src/phone/course.test.ts > is small enough for a Live Activity, however long the titles are
- open: Add an iOS simulator notification/Live Activity integration check asserting sound configuration and the native activity's task and countdown, with an Island-capable device check for actual presentation.

### MAYOR-45

Every platform offers obvious feedback, offers it after an app screenshot, and submitting feedback creates a ticket.

- held: server/src/feedback.test.ts > keeps what a signed-in person sent with their account, and nothing of anyone else
- open: Open each platform's feedback entry point, simulate its screenshot event and submit through a stubbed Jira transport, asserting the returned ticket and submitted text in platform feedback component tests.

### MAYOR-47

The clerk files a newly captured task using earlier similar tasks even when a model produces only thinking and no answer.

- held: src/shared/ai/providers.test.ts > throws when the model spent its budget thinking and answered nothing
- held: src/shared/ai/precedent.test.ts > shows where earlier lines with the same first word went, newest first
- open: Capture a synthetic acronym task beside an earlier filed one, return an empty thinking response then a valid filing, and assert its final visible ledger in a capture integration test.

### MAYOR-48

A shortcut toggles a full-screen timer with a large task name on the tomato's display.

- held: scripts/e2e-desk/panels.cjs > Immersive opens, Space pauses and Escape leaves it
- open: On the tomato's own display, where there are two.

### MAYOR-49

Immersive has adjustable translucent darkness and hides the small tomato while it is open.

- open: Change the darkness setting with Immersive open and assert computed opacity plus pet visibility before, during and after in a new `src/renderer/src/hud/Immersive.test.ts`.

### MAYOR-50

Immersive shows the timer and task in the ledger's color, with elapsed progress in a darker shade of that color.

- open: Render Immersive with a known ledger theme and half-finished block and assert the two computed colors and clipping in the proposed `src/renderer/src/hud/Immersive.test.ts`.

### MAYOR-51

Immersive's elapsed progress moves as a flowing water surface.

- open: Render the water layers under a controlled animation clock, assert changing clip paths and a stable progress level, and cover paused/reduced-motion behavior in the proposed `src/renderer/src/hud/Immersive.test.ts`.

### MAYOR-54

The couch list shows credits, a cost to sit down, progress toward the next coin, what is playing and a visible refusal when funds are insufficient.

- open: Render the couch list with zero and positive balances, attempt to sit down and assert its credits, meter, playing state and refusal feedback in a new `src/renderer/src/deck/LeisureTab.test.ts`.

### MAYOR-56

On the phone I can attach a screenshot when sending feedback.

- held: server/src/feedback.test.ts > is a picture of more than a megabyte from somebody who is not signed in
- open: Select a small image in the phone feedback sheet, assert its preview, submit and verify the screenshot payload in a new `src/phone/feedback.page.test.ts`.

### MAYOR-57

The phone clerk sorts waiting tray tasks, recovering from temporary model failures.

- held: src/shared/capture.test.ts > lands in the tray and is filed on a later try
- held: src/shared/ai/service.test.ts > hands a busy model over to the next one
- open: Exercise the phone clerk with a temporary provider failure, background/foreground it and assert a waiting task leaves the visible tray after recovery in `src/phone/ai.test.ts` plus a phone page check.

### MAYOR-58

Birthdays from my phone's contacts appear on the correct days of the calendar.

- held: src/phone/birthdays.test.ts > asks iOS once by itself, signed in, on screen and on, and keeps what it then reads
- held: src/core/birthdays.test.ts > shows each person once on their day every year, the newest spelling of their name
- held: src/core/birthdays.test.ts > shows 29 February on the 28th in a common year
- open: Supply a synthetic contact through the native bridge and assert its birthday on the phone calendar, including a leap-day fixture, in a new `src/phone/calendar.page.test.ts`.

### MAYOR-59

The phone has a usable calendar showing the current plan and the task running now.

- held: src/phone/calendar.test.ts > places blocks the phone can show on the day
- open: Open Calendar on the phone, pick a day and a block and verify its details and current-task position while the clock advances in the proposed `src/phone/calendar.page.test.ts`.

### MAYOR-60

After phone capture I can see where the clerk put the item, find it among recent additions, and see timed events on the calendar instead of in a ledger.

- held: src/shared/capture.test.ts > keeps the line's word and adds what the sweep after it moved, by name
- held: src/shared/capture.test.ts > puts a line at a set time on the calendar, and says when
- held: src/phone/recent.test.ts > lists the newest first, wherever each thing is now
- open: Capture one task and one timed event on the phone, close Capture and assert the destination notice, recent rows and their navigation targets in a new `src/phone/capture.page.test.ts`.

### MAYOR-61

After Google sign-in, an AI connector can read and change my Mayorly account and my devices receive those changes.

- held: server/src/connector/oauth.test.ts > signs in with Google, hands back a code with state and iss, and trades it once with PKCE
- held: server/src/connector/live.test.ts > is on the Mac in a moment, by the name as said, in one call
- held: server/src/connector/live.test.ts > reaches the other computer too, which holds the desk and says nothing
- open: Add a browser consent-to-MCP fixture with a stub Google identity and a mounted client, asserting account isolation and the visible result of a write in a connector integration check.

### MAYOR-62

On the phone I can switch ledger views and see a larger icon view using the supplied ledger artwork.

- open: Switch between list and icons on the phone, assert the supplied sprite and readable counts, and open a ledger from each view in a new `src/phone/ledgers.page.test.ts`.

### MAYOR-63

I can switch tasks by speaking to Mayorly on a desktop or through Siri on the phone.

- held: src/shared/siri.test.ts > switches to a task she knows by name, and back
- held: scripts/e2e-voice.ps1
- open: Add Mac microphone and iOS App Intent smoke checks for one spoken task switch; current CLAUDE.md explicitly has no wake word, so the ticket's discovery proposal is recorded here as voice control rather than an unimplemented wake-word guarantee.

### MAYOR-64

Through the connector I can edit tasks and manage the calendar, ledgers, settings and AI configuration as I can in the app.

- held: server/src/connector/edit.test.ts > has a tool for every action the app has, or a reason
- held: server/src/connector/edit.test.ts > edits a title, ledger, estimate, notes, checklist, due and place, and the running desk stays the Mac's
- open: Add a small connector-to-mounted-client scenario covering one edit in each named area and assert the visible values, keeping the action-inventory check for new areas.

### MAYOR-65

A locally shipped Mac build downloads a newer release even when its bundle lacks updater configuration.

- held: src/main/macfeed.test.ts > lets the download start, where setFeedURL alone does not
- open: Start the real update service against a synthetic bare Mac bundle and local release fixture, asserting configuration fallback and downloaded artifact in `src/main/updates.test.ts`.

### MAYOR-66

During rest the sign names the next task and puts that task's tomato count beside it, with no count attributed to rest.

- held: src/core/core.test.ts > names the task you switched to last, with its own number and none for the rest
- held: src/core/core.test.ts > names the next slot of a superset, not the one before the rest
- open: Render the sign during a normal and superset rest and assert Rest, the arrow, next-task name and associated count in the proposed `src/renderer/src/hud/Pet.test.ts`.

### MAYOR-67

With AI-prompt switching enabled, Claude Code connects on the Mac, Settings shows its connection state, and only a real typed prompt switches tasks.

- held: src/main/claudehook.test.ts > is added to the settings beside whatever is there, once
- held: src/main/claudehook.test.ts > reads the file: none is not connected, and a broken one is said and left alone
- held: src/shared/aiswitch.test.ts > counts a typed prompt the Claude app put a note of its own ahead of, and not a note alone or another session
- open: Enable the rule against an isolated hook fixture, invoke the generated hook with typed and machine messages and assert connection status plus the visible desk change in a Mac integration check.

### MAYOR-68

The phone offers the marketplace and keeps the couch page clear of the system clock.

- held: src/phone/safearea.page.test.ts > draws clear of the clock at once with the room kept from last time, asks, and hands over to the real one
- held: src/phone/safearea.page.test.ts > has an iPhone’s usual room when nothing was kept
- open: Open Couch with initially missing safe-area values, verify its first control is below the clock, then open the marketplace and make a fixture purchase in a phone page integration check.

### MAYOR-69

A task's filing menu lets me move it to the couch.

- held: src/renderer/src/lib/filing.test.ts > is each ledger by its number, the tray, the couch, and the chores for one nobody has worked on
- held: src/core/core.test.ts > moves a worked task to the couch by hand: its time waits in the trash, and it leaves its supersets
- open: Open a task's filing menu, choose Couch and assert its disappearance from tasks and appearance in the couch list in `src/renderer/src/lib/filing.test.ts`.

### MAYOR-70

I can download the Mac-compatible Chrome extension from the Mayorly landing page and pair it with the app.

- held: src/shared/aiswitch.test.ts > makes a copy for anyone with no token, which pairs before it posts
- held: src/shared/aiswitch.test.ts > pairs once, then posts a prompt with the token it was given
- open: Build the public extension archive, follow the site's download link to a fixture release, load it in Chrome on Mac and assert pairing in a release integration check.

### MAYOR-72

I can install the Mayorly Chrome extension normally from its public store listing on a Mac.

- open: Add a release smoke check that verifies the public listing and records a fresh-profile Mac installation of the published version in the release checklist.

### MAYOR-73

Asking an AI to switch to a named task on the Mac actually switches the running desk promptly.

- held: server/src/connector/live.test.ts > is on the Mac in a moment, by the name as said, in one call
- held: server/src/connector/live.test.ts > shows on the Mac as a switch made there, and the switch log names the agent
- open: Exercise the supported agent-to-app path on a Mac and assert the visible task within its latency budget; separately confirm the originally requested Claude-extension route remains supported before declaring that route held.

### MAYOR-74

On desktop and phone I can review my feedback and the visible board's open tickets and recent completions.

- held: server/src/feedback.test.ts > the history
- held: server/src/feedback.test.ts > shows everyone what is to do and what was done lately, but no one else's words
- held: src/shared/feedback.test.ts > puts what is being worked on first and what is done last, and leaves empty groups out
- open: Open and refresh feedback history on both clients with a fixture response and assert grouped tickets plus a changed status in new feedback-history page tests.

### MAYOR-75

I can edit a chore list in Settings or through the connector and receive a chore to do when a rest starts.

- held: src/core/chores.test.ts > goes round the whole list, whichever way one is picked
- held: src/core/chores.test.ts > keeps one line per chore, none twice
- held: src/core/chores.test.ts > is the chore while a rest asks for one, then nothing for a moment, then the task again
- open: Add/edit a chore through Settings and one through MCP, reach rest and act on the displayed chore prompt in a desktop integration check.

### MAYOR-76

When blackout eye breaks are enabled, the selected screens go black for twenty seconds at the configured twenty-minute interval and recover afterward.

- held: src/main/eyes.test.ts > goes black on its minute whatever is going on, with the sound off, and comes back before the chime
- held: src/main/eyes.test.ts > has a clock of its own: blocks, rests and pauses are nothing to it, nor is an hour without a touch
- open: Advance an isolated app's eye clock and assert black cover windows on every configured display and their removal after twenty seconds in a native display smoke check; current tell-only mode must be tested separately.

### MAYOR-77

With Closed or locked enabled, closing the laptop lets the current block finish and prevents unattended new work blocks.

- held: src/core/away.test.ts > pauses as it closes with the setting off, as it always has
- held: src/core/away.test.ts > runs the block to its end and the rest after it, and the next one waits, however long it stays shut
- open: Toggle the setting through the app, simulate native suspend/resume through the engine's real listener and assert the resulting displayed block and totals in an engine-to-render integration check.

### MAYOR-78

On a supported iPhone build, enabling eye breaks blocks chosen apps for twenty seconds and Finish cannot unblock them early.

- open: Use the entitled iOS test build to trigger a short fixture break, attempt Finish before and after expiry and verify the selected app's shield in a device UI test.

### MAYOR-79

I can keep each supported setting on this device or share it universally, including different automatic-rest behavior on laptop and phone.

- held: src/core/scope.test.ts > stays through every sync, and nobody else hears of it: rests start on the laptop and wait on the phone
- held: src/core/scope.test.ts > and going back to Universal, it is what the others have by then; its own value comes back if it is turned round again
- open: Click the scope mark beside Auto start rest on two mounted clients, sync, and assert both displayed values and rest behavior in a settings integration test; CLAUDE.md exempts some settings from scope changes.

### MAYOR-80

Spoken commands switch, start, pause, resume, skip rest, clear, undo, report the current task and capture a new task consistently across desktop and Siri.

- held: src/shared/voice.test.ts > "switch" is Alt+Q: back to the task before, and says where
- held: src/shared/siri.test.ts > switches to a task she knows by name, and back
- held: scripts/e2e-voice.ps1
- open: Extend the packaged voice fixture with the remaining named commands and run the same command table through native Mac and Siri adapters, asserting desk state and spoken replies.

### MAYOR-82

On Mac and Windows I can say a task command without a wake word or keypress and get the expected action and reply.

- held: src/shared/voice.test.ts > "switch to" a name settles it when one title is the name, numbers spoken or written
- held: scripts/e2e-voice.ps1
- open: Run the packaged voice fixture on Mac and verify spoken acknowledgement through an isolated audio output, alongside Windows, without touching the user's microphone settings.

### MAYOR-83

Siri can switch, pause, resume or skip rest in Mayorly and carry out a follow-up command without requiring the app to open.

- held: src/phone/siri.test.ts > has each command done on the account as it is by now, kept on the phone, then answered
- held: src/phone/siri.test.ts > goes on with the conversation the native part kept
- open: Invoke the shipped App Intents with the app closed and verify the saved desk plus reply for switch, pause, resume and skip-rest in an iOS integration test.

### MAYOR-84

An eye meter shows how close the next break is, draining during work and refilling while I rest my eyes.

- held: src/main/eyes.test.ts > tells the stat over the tomato as its course changes, and takes it away with the setting
- open: Render desktop and phone eye meters under a fake clock and assert fill/empty/refill plus visibility when disabled in eye-meter component tests.

### MAYOR-85

I can speak requests that edit Mayorly's tasks, calendar and settings, and send feedback after confirming it.

- held: src/shared/voicemore.test.ts > is done, said and shown, and goes back with one undo
- held: src/shared/voicemore.test.ts > sends words to its makers after a yes, and says whether they went
- open: Add a voice-versus-connector operation matrix plus one packaged spoken edit and confirmed feedback submission through a fixture server, asserting the resulting account and receipt.

### MAYOR-86

Sending voice to sleep or waking it produces its own animation and sound.

- held: src/shared/impact.test.ts > voice falling asleep and waking have a style each, and none when that is off
- open: Say sleep and wake in a rendered voice fixture and assert the matching effect appears and the matching audio cue is invoked in the proposed `src/renderer/src/hud/Impact.test.ts`.

### MAYOR-87

While macOS guards the keyboard, Mayorly's supported Control-added shortcuts still perform the same actions.

- held: src/main/hotkeys.test.ts > answer with Control added while the keyboard is guarded, by the same command, and not a moment longer
- held: src/main/hotkeys.test.ts > leave a window manager its keys while it runs, also one that starts meanwhile, and VoiceOver all of them
- open: Use a disposable Mac test app's synthetic secure-input field and verify a Control-added pause/switch key reaches Mayorly, then releases its extra bindings when the guard ends in a native shortcut test.

### MAYOR-88

Mayorly speaks its questions, lets me interrupt with an answer, and lets me silence spoken questions by shortcut or voice.

- held: src/main/speak.test.ts > says a question and its choices, soon, and is gone when it is not wanted
- held: src/main/voice/service.test.ts > its key turns it off, in the middle of a question too, and on again
- held: scripts/e2e-talk.ps1
- open: Make a working audio-loopback run required and add a Mac speaker-and-microphone fixture for interruption and silence, including the reported first-choice phrase.

### MAYOR-89

Saying Ask AI with a question opens its answer, and my own trigger words can run configured shortcuts.

- held: src/main/voice/service.test.ts > "ask AI" and a question goes to the window with its answer, which shows by itself
- held: src/main/answerwindow.test.ts > comes up as one line, grows with the answer from where it is, and is one line again
- open: Speak Ask AI and one custom shortcut trigger in the packaged fixture, assert the real answer text/window and shortcut target, then close it by voice.

### MAYOR-90

Force eye breaks run on their own clock, black out configured screens and temporarily mute sound regardless of desk activity, restoring the prior sound state afterward.

- held: src/main/eyes.test.ts > goes black on its minute whatever is going on, with the sound off, and comes back before the chime
- held: src/main/eyes.test.ts > has a clock of its own: blocks, rests and pauses are nothing to it, nor is an hour without a touch
- held: src/main/mute.test.ts > turns the sound off and gives it back at the end
- open: Run a required native force-break check with a known audio device and two displays, beginning both muted and unmuted, asserting covers and exact restoration after expiry and forced exit.

### MAYOR-91

While eye breaks are enabled, a separate eye meter above the tomato drains and refills without moving the tomato or wrapping a ring around it.

- held: src/main/overlay.test.ts > have room in a Mac's window while the eye break is on, and the tomato does not move for it
- held: src/main/eyes.test.ts > tells the stat over the tomato as its course changes, and takes it away with the setting
- open: Render the HUD with the meter on and off at several sizes, assert the eye's independent bounds and unchanged tomato position, then advance its fill in an eye-meter component test.

### MAYOR-92

After a phone update, one dismissible What changed card shows the relevant new notes across skipped builds and their release time.

- held: src/phone/news.test.ts > an app from before the card is told of the newest section, and closed it is read
- held: src/phone/news.test.ts > builds that were skipped come in one card
- held: src/phone/news.test.ts > with no room to remember it, it still closes
- open: Launch the phone page with an older seen marker, tap the actual card's close control, relaunch and assert its timestamp, mobile-only notes and absence after dismissal in a news page test.

### MAYOR-93

Saying increase or decrease my pet size immediately changes it one step and tells me when its size limit is reached.

- held: src/shared/voice.test.ts > takes the ways to say it, and what is heard for them
- held: src/shared/voice.test.ts > goes a step at a time, says so, and says when that is all there is
- open: Speak a resize phrase into the packaged fixture, assert changed pet bounds and acknowledgement, and repeat at a limit to assert unchanged bounds and the limit reply.

### MAYOR-94

Saying first one while Mayorly reads choices stops the speech immediately, selects the first choice and never resumes the remaining list.

- held: scripts/e2e-talk.ps1
- open: Make the native interruption run mandatory and add a Mac fixture with the reported overlapping speaker/user recordings, asserting stop latency, selected task and no resumed speech; the ticket remains In Progress and explicitly reports prior tests passing despite failure in a real room.

### MAYOR-96

Mayorly speaks questions and changing task names in the founder's recorded voice on Mac and Windows.

- open: Once the requested recordings and voice implementation exist, add consented fixed-line and dynamic-name fixtures checking the selected voice source and generated playback on both platforms in `src/main/speak.test.ts`.

### MAYOR-98

When AI-prompt switching is shown as enabled on this Mac, sending a prompt in the AI side chat switches the desk.

- held: src/shared/aiswitch.test.ts > switches from wherever you went yourself, as Alt+Q would
- held: src/shared/aiswitch.test.ts > does nothing for a prompt you did not type, in a rest, from an idle desk, or with the rule off
- open: Show the rule enabled on a Mac client, merge another device's settings, submit a side-chat fixture prompt and assert the visible switch plus actual desk change in a Mac integration test.

### MAYOR-99

In the supported personal iPhone build, Force mode blocks my selected apps for twenty seconds every twenty minutes independently of work or rest.

- open: Run an entitled-device fixture that selects an app, advances through work/pause/rest, triggers the independent break and verifies the shield's twenty-second duration in a native iOS test.

### MAYOR-100

Voice ignores another app's speaker playback until it stops or I say wake up, while headphones, muted playback and Mayorly's own speech remain usable.

- held: src/main/voice/service.test.ts > it is looked at once a second, and rests as soon as that lasts: nothing said is a command
- held: src/main/voice/service.test.ts > "wake up" has it listen on while that plays, until it has been quiet for a minute
- open: Play recorded command phrases from another app through speakers, mute and headphones while the real voice pipeline runs, assert no unintended actions, then say wake up and verify one intentional command on Mac and Windows.

### MAYOR-101

Ask AI can answer on my subscription and chosen model with the selected screen attached, show readiness in Settings, and close its answer window when I say Quit.

- held: src/main/plans.test.ts > asks Claude Code first, with nothing of the person's own around it
- held: src/main/plans.test.ts > goes on to ChatGPT where Claude Code is signed out or turned away, and never to a key by itself
- held: src/main/shot.test.ts > is a small JPEG of the screen in use, or of the main one
- open: With a synthetic subscribed program and screen fixture, ask through the voice adapter and assert chosen model, attached image, readiness UI and voice close in a native answer-window integration check; the current real-window test describes a growing window rather than guaranteeing the ticket's side-panel placement.

### MAYOR-102

Settings search finds Text size for font size and Narration for make it stop talking on desktop and phone without sending the query away.

- held: src/renderer/src/lib/nearby.test.ts > finds a setting by other words than its own
- open: Search the two exact phrases on mounted desktop and phone Settings, click each result, assert its revealed control and reject all outgoing requests in settings-search page tests.

### MAYOR-103

Ask AI focuses the newly opened popup, types and submits the question, continues in an open popup and closes it on Quit without typing into the app underneath.

- held: src/main/press.test.ts > is clicked into, takes the words and Enter, goes on when it is open still, and closes
- open: Add one Mac smoke case through the voice trigger into a maintained Aside-shaped fixture matching its current accessibility tree, asserting the submitted text, restored pointer and voice close.

### MAYOR-104

Sending a question in Aside's popup, panel or New Chat switches the desk once, including a question typed by Ask AI, while autonomous tasks do not switch it.

- held: src/main/press.test.ts > gets the cursor when its shortcut is pressed by hand, and what is asked there is seen
- held: src/main/macwatch.test.ts > makes a prompt of a question in Aside's popup over another app, and says nothing of that app
- held: src/shared/screenwatch.test.ts > is no prompt when a task starts by itself, with nothing typed
- open: Connect the native observer fixture to the real prompt rule and desk, cover popup/panel/New Chat plus voice-generated and autonomous requests, and assert exactly one or zero visible switches as appropriate.

### MAYOR-105

Pressing a configured typing shortcut puts the cursor straight into the opened popup and restores the pointer, without Mayorly pressing or typing extra input, unless that help is turned off.

- held: src/main/press.test.ts > puts the cursor into what a shortcut opens that was pressed by hand, presses and types nothing, and waits for nothing the next time
- held: src/main/press.test.ts > gets the cursor when its shortcut is pressed by hand, and what is asked there is seen
- open: Trigger the app's real shortcut listener with focus assistance on and off and assert popup focus, unchanged pointer and no extra key/text events in `src/main/press.test.ts`.

### MAYOR-106

I can open the browser extension controls and turn individual triggers off for a while or toggle all browser triggers with a shortcut.

- held: src/shared/weboff.test.ts > takes one, or all of them, for so long or until they are turned on, and leaves the rules as they are
- held: src/shared/weboff.test.ts > is all off and all on by the shortcut, also with one rule off in Settings
- held: src/shared/aiswitch.test.ts > carries the popup's switches and a video's question to the app, and says OFF on its button
- open: Extend `scripts/e2e-stream.ps1` to disable a trigger from the popup, verify it suppresses switching, then restore it and verify the browser shortcut toggles it.

### MAYOR-107

On a Mac, a playing YouTube video in front pauses for an eye break and resumes when the break ends, unless I take control of playback.

- held: src/main/restline.test.ts > stops as the screen goes black and goes on as it is over, for every break
- held: src/main/restline.test.ts > leaves one that was paused already, and one in a tab behind
- held: src/main/restline.test.ts > is left as you set it, once you touch it in the middle
- open: Add a Mac browser case to `src/main/media.test.ts` that begins and dismisses an actual eye break while a foreground browser video is playing.

### MAYOR-108

I can start, add or edit supersets from the Flow tab and return to the Flow list when I finish editing.

- held: scripts/e2e-desk/flow.cjs > A superset can be made, saved and started in Flow
- open: Edit one that is there already, in `scripts/e2e-desk/flow.cjs`.

### MAYOR-109

In Chores on desktop and phone, one-time chores leave the backlog when done and routines become available to rests on their due day and stay once until done.

- held: scripts/e2e-desk/couch.cjs > A new chore can be done and a weekly chore stays off the list that day
- held: src/core/chores.test.ts > is off the list once it is done, there with Undo for the day, and may be written again
- held: src/core/chores.test.ts > a routine waits for its day, is on the list from then until it is done, and there once however late
- held: src/core/chores.test.ts > every few days, weekdays, every other week, by the month
- open: The same on the phone's page, and a routine through the night to its next day.

### MAYOR-110

Switching tasks plays a short lightning impact, and Settings offers the new fire, water, shadow and domain effects.

- held: src/renderer/src/hud/anime.test.ts > are all in the list Settings shows, the new ones first
- held: src/renderer/src/hud/anime.test.ts > keeps a switch short: the bolt there by 175 ms, the dark lifting from 400, gone in about a second
- open: Add a renderer smoke check that switches tasks and observes the lightning canvas, then opens the impact style picker.

### MAYOR-111

I can capture chores with or without a label, correct the clerk's repeat and backlog choices for future captures, and move items between Chores and task ledgers.

- held: src/core/chores.test.ts > chore: typed by hand goes on the list with nothing guessed, and says how often in its own words
- held: src/core/chores.test.ts > takes what the clerk read, and a line it had put in the tray, unless somebody worked on that
- held: src/core/chores.test.ts > learns from what you change of what it set, one rule a chore, and from nothing you wrote yourself
- open: Add a capture-to-deck test with a stub clerk that files a chore, uses the conversion menus and verifies the correction reaches the next clerk request.

### MAYOR-112

During a rest I get another available chore after finishing one, and missed chores show how long they are overdue or how many are owed if Adds up is on.

- held: scripts/e2e-desk/couch.cjs > A rest asks for a chore, Done takes it off the list, another comes and Option+R returns to work
- held: src/core/chores.test.ts > for the next one once one is done, which shows a moment longer, and stops when nothing is left
- held: src/core/chores.test.ts > for one that comes onto the list after it began with none: written here, by an agent, or due by now
- held: src/core/chores.test.ts > adds up where that is chosen: each is done by itself, the oldest first
- open: The words for one that is overdue or owed on the card, in `scripts/e2e-desk/couch.cjs`.

### MAYOR-113

I can use a custom font for the large words in the app.

- open: Add a HUD renderer test that supplies a complete custom font and checks the large words use it.

### MAYOR-114

Consecutive lightning strikes look and sound different, reacting to what is on screen and lighting up the letters as they strike.

- held: src/renderer/src/hud/strike.test.ts > uses what stands on the screen: the pointer, the tomato and the windows all get it now and then
- held: src/renderer/src/hud/strike.test.ts > is made of the bolt: as many cracks as strokes, a tick for each letter, and a roll as long as the path is far
- held: src/renderer/src/hud/strike.test.ts > never comes down the way the last did, nor from the same part of the sky
- open: Add an impact-layer test that observes two triggered renders and captures their different letter contact and thunder playback calls.

### MAYOR-115

An eye break pauses playing video without an extension, leaves music alone on Mac, and only resumes video Mayorly paused and I did not touch.

- held: src/main/media.test.ts > pauses a film in a window and lets it go on
- open: Extend `src/main/media.test.ts` to drive a real eye-break lifecycle and exercise manual override and app exit with its existing player fixture.

### MAYOR-116

Sending a question from Aside's new tab switches my desk, including when I dictate and click Send.

- held: src/main/press.test.ts > gets the cursor when its shortcut is pressed by hand, and what is asked there is seen
- open: Extend the Mac popup fixture to send by click and assert the resulting desk change.

### MAYOR-117

The tomato looks toward my pointer, runs in the direction I drag it, and plays its drawn reactions when those moments happen.

- held: src/renderer/src/hud/petMoves.test.ts > runs the way it is carried, sideways where only that is drawn, and is held where nothing is
- held: src/renderer/src/hud/petMoves.test.ts > it looks are toward the pointer, near it, never at one on the tomato itself
- open: Add a HUD test that dispatches pointer movement and drag events and observes the rendered direction and reaction frames.

### MAYOR-120

The Art Desk shows a reference picture next to every slot and every frame of a strip.

- open: Add an Art Desk view test that renders a still slot and an animated strip and checks each reference image loads.

### MAYOR-121

Sending a new prompt in ChatGPT's Mac app switches the desk once without setup, while opening a chat already answering does nothing.

- held: src/main/press.test.ts > gets the cursor when its shortcut is pressed by hand, and what is asked there is seen
- held: src/shared/aiswitch.test.ts > takes a prompt seen twice in a moment, by a hook and by the Stop button of the app, as one
- open: Add a desk assertion to the ChatGPT segment of the existing Mac popup test, including a duplicate event for the same prompt.

### MAYOR-122

In the AI tab I can see each available plan's remaining allowance, reset and pace, including Skydive's share.

- held: src/main/usage.test.ts > is read when the tab opens, and again only once it is old
- held: src/main/usage.test.ts > Skydive
- held: src/shared/usage.test.ts > says what goes unused, and what a day it would take
- held: src/shared/usage.test.ts > has Skydive under ChatGPT, with its part of the week they share, where that can be told
- open: Add an AI tab view test with fixed usage readings and assert each provider's allowance, reset and pace appear.

### MAYOR-123

Option+A cycles through available chores during a rest, the card shows the assigned key, and the shortcut explains itself outside a rest.

- held: src/core/chores.test.ts > goes round the whole list, whichever way one is picked
- held: src/core/chores.test.ts > says why where there is none, and nothing for the moment one you did still shows
- open: Add a rest-card smoke check that presses the configured shortcut and compares the visible hint and the chore it selects.

### MAYOR-124

Under the tomato I can see the active AI plans' usage and pace, hover for the reset, click to open the AI tab or hide the bars in Settings.

- held: src/shared/usage.test.ts > are of the plans that were read here, each by the limit that says how much is left
- held: src/shared/usage.test.ts > say what is left, how that stands and when it starts over
- open: Add a PlanBars renderer test that checks signed-in rows, hover text, tab navigation and the off setting.

### MAYOR-125

Ask AI goes to the first of my AIs that can, or by turns most to the one with the most to use up, tries the next when one fails, and lets me name one directly.

- held: src/shared/ai/round.test.ts > gives the one with the most to use up the most turns, and the others theirs
- held: src/main/ais.test.ts > goes to the next where one does not take it, and is said to one that is up with no box
- held: src/main/ais.test.ts > stays with whoever is answering, with a pick, and with the one asked by name
- open: Add a shortcut-to-answer integration case with stand-in providers that observes a real handoff to the next provider when the first does not answer.

### MAYOR-126

I can open Leisure from the Shelf sofa, return to the Shelf and still reach Leisure from its keyboard shortcuts and links.

- held: scripts/e2e-desk/couch.cjs > A shelf ledger opens, receives a task, the sofa goes to Leisure and Backspace returns
- held: src/renderer/src/deck/shelfLayout.test.ts > stands the sofa between the shelf and the desk, clear of both, and whole in every room

### MAYOR-128

The focus-end impact and the tomato-earned impact use the colour of the task the time belonged to.

- held: src/shared/impact.test.ts > focus that ends, and a tomato, hit in the colour of the task they were for, not in one that is another ledger's
- open: Add a HUD test that drives a focus-end and tomato-earned event and checks the rendered colour against two different ledger themes.

### MAYOR-129

The usage bars are stacked at the tomato's width, with Skydive under ChatGPT showing its share of their shared allowance.

- held: src/shared/usage.test.ts > has Skydive under ChatGPT, with its part of the week they share, where that can be told
- open: Add a PlanBars layout test that measures the four stacked rows and checks Skydive is immediately below ChatGPT.

### MAYOR-130

I can set the order Ask AI tries providers or choose usage-based turns, and the AI tab guides me through unavailable providers' setup.

- held: src/shared/ai/round.test.ts > is the first of them that can, every time, and the next where that one cannot
- held: src/shared/ai/round.test.ts > has Gemini answer here where Google's program is signed in, else in its app, and says which
- held: src/main/plans.test.ts > is got and signed in from the AI tab, each by its maker's own line, and noticed once it is there
- open: Add an AI tab test that reorders providers, switches the routing mode and observes a setup row update with a provider stub.

### MAYOR-131

The clerk can file a capture through my AI plans without a key, and Capture tells me who is reading it.

- held: src/shared/ai/service.test.ts > file a line with no key at all, and cost nothing beyond the plan
- held: src/shared/ai/service.test.ts > come before a key, one after the other, and the key when neither answers
- open: Add a Capture UI case with a stub plan and no key that verifies the reader label and the filed task.

### MAYOR-132

I can open Ask AI with a shortcut or my voice, send a picture of my screen unless I remove it, and keep asking in the answer window.

- held: src/shared/ask.test.ts > opens it empty, and what is asked then goes with the screen as it was, whatever is set
- held: src/main/shot.test.ts > is a small JPEG of the screen in use, or of the main one
- open: Extend `scripts/e2e-ask.cjs` with the shortcut entry point and assert the stub answering provider receives a picture on the first question and none when I remove it.

### MAYOR-133

When I capture a line on my iPhone without an AI key, a running computer can file it on its plan and the phone shows it in its ledger.

- held: src/shared/capture.test.ts > is read here after a moment, and left alone when another computer was quicker
- open: Extend the sync harness to capture a line from the phone, file it on a plan-only desktop and assert its ledger and status back on the phone.

### MAYOR-134

Under the tomato, the weekly bars mark each remaining day, Skydive follows ChatGPT's pace, and hover text stays fully visible.

- held: src/shared/usage.test.ts > has Skydive under ChatGPT, with its part of the week they share, where that can be told
- held: src/shared/usage.test.ts > have a mark at each whole day before the reset
- held: src/shared/usage.test.ts > say what is left, how that stands and when it starts over
- open: Add a narrow-HUD layout test that hovers a weekly bar and checks that the entire tooltip fits inside the window.

### MAYOR-135

YouTube TV goes quiet when I switch away from watching and gets its sound back when I return.

- held: src/main/streamwatch.test.ts > YouTube TV
- held: src/main/streamwatch.test.ts > goes quiet as the desk leaves the couch for a task, whatever the couch item is called, and is heard again back on it
- open: Extend `scripts/e2e-stream.ps1` with a YouTube TV page fixture and read the player's mute state on both switches.

### MAYOR-136

I can connect Google Calendar, tick the calendars I want and still add other calendars by private feed address.

- held: src/shared/gcal.test.ts > lists its calendars, theirs first, and reads by itself those shown in Google Calendar that are theirs
- held: src/shared/gcal.test.ts > takes the times of what is on, and leaves out what takes none
- open: Add a Calendar Settings test with a fake Google callback that selects one calendar and verifies its events appear while the feed-address option remains usable.

### MAYOR-137

On my phone I can see what each AI plan has left, its pace and reset, and when a computer last read it.

- held: src/main/aireport.test.ts > hands a reading over once a minute at most, only where it is another, and takes it back as it is turned off
- held: src/shared/aireport.test.ts > of several computers the latest reading of a plan stands, whoever wrote last
- open: Add a phone AI page test with a stubbed report, asserting allowance, pace, reset and read time are visible.

### MAYOR-138

The AI tab lets me find sessions and assign a lead and teammate roles, and delegated work passes to the next available provider when one runs out.

- held: src/main/team.test.ts > is told how to lead, sees five tools, hands work over, and reads the report
- held: src/main/team.test.ts > goes on with the next one where a plan is at its limit, who hears what there is already
- open: Add an AI tab integration case that lists pinned session fixtures, changes a role and observes delegated work continue after a simulated plan limit.

### MAYOR-139

I can select multiple tasks and apply one edit to all of them from the list.

- held: scripts/e2e-desk/flow.cjs > Flow steps and counted jumps pick rows, marked days affect only the marks, and clear can be undone
- held: src/core/batch.test.ts > moves, dates and measures them in one step
- held: src/core/batch.test.ts > clears and deletes them, each into its place

### MAYOR-146

Ask AI opens as one focused line, grows with the answer until it scrolls, and offers a full-height side panel as a choice.

- held: src/main/answerwindow.test.ts > comes up as one line, grows with the answer from where it is, and is one line again
- held: src/main/answer.test.ts > down the side it is as tall as the screen, whatever is in it, and stays when it is left

### MAYOR-147

The version increases with each release and the same number appears on desktop, phone and the release.

- held: src/main/release.test.ts > is the number of the newest news and the commits since, another one for each commit
- held: src/main/release.test.ts > is always more than what is out
- open: Add a release smoke check that compares each packaged app's displayed version with the release version.

### MAYOR-148

I can import tasks during setup or later from files, supported sign-ins or a desktop app's local data, and export them again.

- held: src/main/movein.test.ts > reads a database in Electron, with what is still in its log, and leaves nothing behind
- held: src/shared/import/wired.test.ts > goes in once, however often the file is taken, and comes out again
- held: server/src/movein.test.ts > reads TickTick projects and inbox and respects Retry-After
- open: Add a welcome-screen smoke test that imports a small fixture through the primary Import button, sees its task, and opens Export.

### MAYOR-149

When I add a task the clerk fills in missing details, leaves my choices intact, and lets me undo or correct its additions.

- held: src/core/fill.test.ts > never says otherwise than the line does
- held: src/core/fill.test.ts > comes off again in one go, but for what somebody has done about it since
- held: src/core/fill.test.ts > soon after is a rule of the house, one for each part, and the part is theirs from then on
- open: Add a task-capture UI case that supplies a stub filing, shows added fields, then uses Undo and verifies the typed choices remain.

### MAYOR-150

Everything in Mayorly is free, what has an AI in it too, on an AI of my own: my Claude or ChatGPT plan, or a key. Premium is Mayorly's own AI for $5 a month, which I can buy, look after and end in the app or a browser. Nobody's money is spent on that AI past the limit that was set for me.

- held: src/shared/premium.test.ts > names each setting with an AI in it once, and every other one says why it is free
- held: src/shared/premium.test.ts > waits only where nobody of theirs could do it and Premium would
- held: src/shared/premium.test.ts > has nothing in it that runs on somebody's own plans: one AI leading the others is free
- held: src/shared/ai/service.test.ts > needs none where the person has an AI of their own: a plan or a key does all of it for free
- held: src/shared/capture.test.ts > waits for somebody to read it, where nobody can just now: a plan at its limit, or one nobody has looked for yet
- held: server/src/trial.test.ts > defaults to off and spends nothing for a free account with or without a sale
- held: server/src/sale.test.ts > sells nothing by a test key on the server everybody uses, where a test card would open an AI that costs real money
- held: src/shared/price.test.ts > is one price everywhere
- held: src/shared/price.test.ts > is not yesterday's: it is on sale, nothing is free on Mayorly's own key, and nothing else is sold
- held: server/src/premium.test.ts > is bought on Stripe's page, and on from the moment the browser comes back
- held: server/src/premium.test.ts > opens the page to look after it, and ends it with the account
- open: Add a browser checkout smoke test against a Stripe stub that starts from Settings and verifies Premium controls unlock after the return.

### MAYOR-151

I can run Mayorly on Linux from either the AppImage or deb, find updates and see which desktop features my Linux session supports.

- held: src/main/linux.test.ts > starts with X11 or explains the sandbox restriction before starting
- held: src/shared/linux.test.ts > offers only actions the shell can perform
- open: Extend the Linux packaging smoke job to install each artifact, open Capture and check its update route and unsupported-feature text.

### MAYOR-152

I can install Mayorly from an Android APK, sign in with Google, receive reminders and take updates.

- held: src/phone/android.page.test.ts > takes a verified zip for its Android shell, even when the outer release lists only iOS
- held: src/phone/android.page.test.ts > replaces a schedule without recycling a just delivered card or cancelling another kind
- held: src/phone/android.page.test.ts > offers no native sign-ins without the sheet and claims with both secrets when available
- open: Extend the Android emulator smoke job to fire a short reminder from the packaged app and check the resulting notification.

### MAYOR-153

On Apple Watch I can see the running desk, start, pause or finish work, and dictate a task without the phone nearby.

- open: Add a watch simulator smoke check that opens the complication or Smart Stack, exercises timer controls against a stub account and captures a dictated task fixture.

### MAYOR-154

On Vision Pro I can open Mayorly in a window beside my work and place its widgets on the wall.

- open: Add a Vision Pro simulator smoke check that opens the app window and verifies the widget renders desk state.

### MAYOR-155

On iPhone Duo the content stays visible and in place through closed, half-open and unfolded layouts.

- held: src/phone/safearea.page.test.ts > keeps what stands in each shape of an iPhone Duo, and nothing it is told on the way from one to the next
- held: scripts/web-look.mjs
- open: Extend the phone startup fixture to change between the three viewport shapes and assert the active view and task remain visible below the safe area.

### MAYOR-156

I can open Mayorly in a browser, sign in with Google, and use my tasks, tags, timer and calendar there.

- held: server/src/webapp.test.ts > gives the app for a place in it, and nothing for a file there is none of or one outside
- held: server/src/webapp.test.ts > ends in a code in the address, which the same browser trades once for a session
- open: Add a browser smoke test that uses a fake sign-in response and creates a tagged task, starts its timer and opens Calendar.

### MAYOR-165

The post-update card waits until I stop typing and am out of a game, focus block or panel, and closing it with Cmd+Q or closing a Windows panel with Alt+F4 leaves Mayorly running.

- held: src/main/newscard.test.ts > comes after an update once somebody who is writing rests, and is known to have come by itself until it is closed
- held: src/main/newscard.test.ts > waits for a game, a block of focus or an open panel to end, and for somebody to be there
- held: src/main/overlay.test.ts > gives Alt+F4 the panel that is open and never the HUD, until Mayorly itself goes
- open: Add a Mac Electron smoke case that types in another window as the card becomes due, then presses Cmd+Q on the card and checks the HUD still responds.

### MAYOR-178

On a Mac I can slowly drag or resize the tomato without it letting go, and I can grab it anywhere on the drawing.

- held: src/main/overlay.test.ts > takes the window along, stays held while the hand is still, and is put down where it let go
- held: src/main/overlay.test.ts > has the pointer to itself from the press on: a made-up move says no button is down, and let go of it
- held: scripts/e2e-drag.ps1
- open: Add a Mac equivalent of the Windows drag smoke test that holds the mouse still before moving a few pixels and repeats on the resize handle and an accessory.

### MAYOR-179

A task I start as I capture it keeps running as a task, shows TRAY until filed and moves to a ledger when the clerk gets to it.

- held: src/shared/capture.test.ts > started as it was captured is a task on the desk, asked about as one and filed as one
- held: src/shared/capture.test.ts > that somebody started before the clerk had answered is asked about again, as a task
- held: src/shared/capture.test.ts > in the tray with time on it is read as a task there too, so that it leaves the tray
- open: Add a Capture-and-start smoke case that sees TRAY, triggers the desk's tray sweep with a stub clerk and sees the ledger label without stopping the timer.

### MAYOR-180

When a focus block spans two tasks, its ending impact names and uses the colour of the one that got the most time and shows how the minutes were split.

- held: src/shared/impact.test.ts > focus that went to and fro between two tasks ends in the colour and the name of the one that had most of it, and says what each had
- open: Add an impact-window fixture that plays two consecutive focus-end impacts and verifies the second one displays its own title, colour and split on the first visible frame.

### MAYOR-181

On desktop I can hold J or K and type a count to jump rows, see their distances and focus each task field with the key it shows.

- held: scripts/e2e-desk/flow.cjs > Flow steps and counted jumps pick rows, marked days affect only the marks, and clear can be undone
- held: scripts/e2e-desk/flow.cjs > Space opens a task sheet, field letters focus their boxes, edits keep and Escape leaves box then sheet
- held: src/renderer/src/lib/count.test.ts > counts from where one was before the key was pressed, whatever its repeats have gone since
- held: src/renderer/src/lib/count.test.ts > is what stands beside the row
- held: src/phone/fieldkeys.test.ts > keeps the little table in step with every desktop field
- held: scripts/e2e-desk/calendar.cjs > In the calendar ${key} puts the cursor in a box of the task, and after Enter the keys are the week's again
- held: scripts/e2e-desk/calendar.cjs > With the plan's settings open ${key} is still the calendar's key and changes none of them
- held: scripts/e2e-desk/flow.cjs > In the supersets g and G go to the first and the last
- held: scripts/e2e-desk/flow.cjs > A key of one's own, ${key} for Clear, clears the task, whatever letters there are
- held: src/renderer/src/lib/keymap.test.ts > is one of an action that is known as new: without that it would take a key from somebody
- held: src/renderer/src/lib/steps.test.ts > reads every host before any live DOM write in a pass
- open: A count of two digits, in `scripts/e2e-desk/flow.cjs`.

### MAYOR-182

I can try Mayorly on its home page, which stays readable on a phone in both light and dark appearance.

- held: server/src/download.test.ts > serves the home page with only the early redirect allowed inline, with or without the build
- held: src/site/clock.test.ts > pays at 25 seconds, rests for five, and accounts for late ticks
- open: Add a browser smoke test that starts a demo task on a mobile viewport and checks its controls in both colour schemes.

### MAYOR-184

In the browser I can use the desktop keys to jump by count, act on rows and fields, back out a step, see key help or turn the keys off.

- held: src/phone/webkeys.test.ts > leaves a finger alone and keeps even the first step, digits and release while loading
- held: src/phone/keylayer.test.ts > counts from before the press, past repeats, then releases the digits to the places
- held: src/phone/fieldkeys.test.ts > keeps the little table in step with every desktop field
- held: scripts/web-look.mjs
- open: Extend `scripts/web-look.mjs` to act on a real task row, open key help, back out with Esc and verify the disable toggle.

### MAYOR-186

On phone and web, pressing Enter or tapping Done while adding an event saves it once, closes the editor and leaves it closed.

- held: src/phone/focus.test.ts > an Enter that closed its sheet is no press of what the focus goes back to
- held: scripts/web-look.mjs
- open: Add the same smoke scenario on a WebKit mobile viewport, checking that Done or Enter leaves exactly one event and no open editor.

### MAYOR-187

Searching Settings, on a computer, the phone or the web, for everyday words such as log out, dark mode, bell or snooze brings up the relevant control.

- held: scripts/e2e-desk/settings.cjs > Settings search finds snooze, dark and sound, and a changed switch stays changed
- open: The same on the phone's page, with log out, bell and a word nobody thought of.

### MAYOR-188

My device only shows update news that applies to it, and an update with no relevant news goes in at the next start without prompting me.

- held: src/shared/updatenews.test.ts > previews only new local lines across the skipped sections, above the usual question
- held: src/shared/updatenews.test.ts > asks nothing for other devices or known words, but still asks without a readable file
- held: src/phone/news.test.ts > keeps the browser and Android separate even with room for two pages
- open: Add an updater smoke case that gives a Mac phone-only news, verifies no card appears and verifies the new build after restart.

### MAYOR-189

Calendar leaves my blocked hours free by default, and I can choose to schedule work tasks in them instead.

- held: src/core/core.test.ts > nothing is planned in blocked hours, what is for work neither; that is left out where somebody says so
- held: src/core/blocked.test.ts > blocked hours
- held: src/core/blocked.test.ts > make that room as they are set, on the days they are new on, and never where hours are set along with them
- held: src/core/blocked.test.ts > restores each original day after a save and after changing the blocked hours twice
- held: src/shared/instruct.test.ts > a line with hours or days in it
- open: Add a Calendar UI scenario that changes blocked hours, checks the displayed plan avoids them, then enables work-only scheduling and checks the plan again.

### MAYOR-190

A pressed key appears where it sits on the keyboard, hits and flies into a centred combo that stays on screen even when I type quickly.

- held: src/renderer/src/lib/keyboard.test.ts > has one place per key, including the ISO split and a spare spot at the edge
- held: src/renderer/src/lib/combo.test.ts > overlaps hits at thirty per second, with no delay added for earlier flights
- held: src/renderer/src/lib/combo.test.ts > stops for nine frames only at the big counts
- open: Add a KeyCast renderer case that sends a burst of keys and measures the first cap location and the combo bounds.

### MAYOR-191

In Tell me mode the tomato announces an eye break even while I game or use the couch, waits for my hands to rest and counts 20 seconds without blacking out the screen.

- held: src/main/eyes.test.ts > blacks nothing out, turns nothing off and is held by nothing: a game goes on until its player pauses it
- held: src/shared/eyes.test.ts > leaves time to pause a game: it waits for the hands to rest, and a minute at most
- held: src/shared/eyes.test.ts > has the page say it, with the seconds left, and without its chimes in a call
- held: src/core/core.test.ts > keeps force mode and goes black when switched on again
- open: Add a desktop smoke case that selects Tell me and observes the countdown and end notice over an unobscured gaming fixture.

### MAYOR-192

I can find Art Desk in Spotlight, open it in its own Mac window and close it to stop the desk.

- open: Add a Mac smoke check that launches the installed Art Desk bundle, sees its drawing UI and confirms its process ends when the window closes.

### MAYOR-193

In the Art Desk's VTuber section I can find the avatar parts in drawing order and preview the current drawings blinking, looking and talking.

- open: Add a VTuber stage test in Art Desk that loads sample layered parts and checks the eye and mouth frames respond to the controls.

### MAYOR-196

The home page puts my system's installer first, offers other downloads and shows the current Premium price, and the browser app also offers the matching installer.

- held: src/shared/download.test.ts > selects the desktop installer, preferring an explicit processor over the browser name
- held: src/site/lines.test.ts > puts the download before the capture box, lists every file in Custom download and footer, and states the current price
- open: Extend `scripts/web-look.mjs` with Mac, Windows and Linux profiles and assert the primary download href on the home page and app.

### MAYOR-197

In Balanced mode the lead works until its limit, teammates work up to their pace marks unless I override them, and the AI tab says when a resting teammate can work again.

- held: src/main/team.test.ts > one past its mark is given nothing: the next one is, and with nobody left the lead does it
- held: src/main/team.test.ts > by hand one works past its mark, or gets nothing at all
- held: src/main/team.test.ts > is looked at again in the minute a vacation ends, by a new reading
- open: Add a mounted AI tab test that advances a stub usage reading across a teammate's pace mark and checks its return time and manual override.

### MAYOR-198

A lead AI session already open hears when a teammate rests or returns, and asking for a resting teammate says when it can work again and who can help now.

- held: src/main/team.test.ts > one past its mark is given nothing: the next one is, and with nobody left the lead does it
- held: src/main/team.test.ts > a conversation that is open hears of a change at once: its tools are other ones, and its program is told so
- open: Put a deterministic standby client for the provider's live session in CI and verify it receives and uses both vacation and return notifications without restarting.

### MAYOR-199

Every deck page shows the keys for its visible controls, and pressing a single letter in the market never buys anything.

- held: scripts/e2e-desk/couch.cjs > The market buys only with Enter on the picked card and undo gives the coins back
- held: src/renderer/src/lib/lettersFor.test.ts > wears letters on its controls, and the market keeps Buy and idea close buttons off dealt letters
- open: Each page's hints, compared with what those keys do.

### MAYOR-200

As an admin I can see the app's AI costs in dollars, including daily and monthly totals, breakdowns by model and purpose, top accounts and paying subscribers.

- held: server/src/costs.test.ts > records lines, siri, and questions (with searches) inside house.ts
- held: server/src/costs.test.ts > guards /admin/costs and returns exact aggregates, limits, and premium counts
- held: src/main/housecost.test.ts > is asked of the server for an admin alone, and every five minutes while that may be seen
- open: Add an admin UI case that starts offline, reconnects with a cost report and verifies dollar totals and breakdowns appear for the admin only.

### MAYOR-201

In Leader lone wolf mode the lead works alone while its plan is under pace, teammates become eligible when it passes the mark, and I can override them from the AI tab or choose the mode through Do anything.

- held: scripts/e2e-desk/team.cjs > The AI team modes light by key, all Works lights none and explains why, picking a mode counts again
- held: src/main/team.test.ts > nobody is given anything while the lead is under its mark, and it is told why once
- held: src/main/team.test.ts > a conversation that is open hears there and then that its team is open, and that it is alone again
- held: src/shared/commands.test.ts > sets what the team goes by, by the name of any mode, including the one already picked
- open: A teammate set to Works by hand while the lead is alone, in `scripts/e2e-desk/team.cjs`.

### MAYOR-206

In Sweatshop mode teammates can work until their plans run out, and choosing any mode returns Works overrides to Auto while preserving Off and explaining when every teammate is set by hand.

- held: scripts/e2e-desk/team.cjs > The AI team modes light by key, all Works lights none and explains why, picking a mode counts again
- held: src/main/team.test.ts > one that is past its mark is given work all the same, and a conversation that is open hears there and then that nobody rests
- held: src/shared/vacation.test.ts > picking any mode again puts everybody back on auto except those on vacation, without changing the old team
- held: src/shared/team.test.ts > with everybody set by hand that no mode counts, why, and how it does again
- open: One that is Off stays off as a mode is picked, in `scripts/e2e-desk/team.cjs`.

