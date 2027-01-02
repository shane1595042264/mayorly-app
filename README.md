# Mayorly

**The only to-do app you will ever need.**

Mayorly is a list of everything you have to do, and one timer that runs it. It lives on Windows, macOS and Linux as a small tomato in the corner of your screen, over whatever you are doing, on the iPhone as an app of its own, and in any browser with nothing to install. Everything can be done from the keys.

![The tomato with its timer and the task it runs](docs/screenshots/field.jpg)

This repository is the whole product: the rules as a pure core, the desktop app, the phone app, the small ones for Apple Watch and Vision Pro, and the server that keeps them in step. [docs/platforms.md](docs/platforms.md) says what there is on each platform. The product's own rules come from [mayorly-design](https://github.com/shane1595042264/mayorly-design), and the drawings are made by hand in [mayorly-assets](https://github.com/shane1595042264/mayorly-assets).

## The words

Help in the app (`i` in the deck, or the tray menu) has all of them. These are enough to read on:

| | |
|---|---|
| **Tomato** | A stretch of focus: 25 minutes, unless you change it. The one on your screen is the timer. |
| **Desk** | What the timer runs on right now. One task at a time. |
| **Flow** | Everything you have to do, in the order you keep it. |
| **Ledger** | A part of your life that tasks are filed under, such as Work or Home. Each has a line that says what belongs in it. |
| **Clerk** | An AI of yours that reads what you write and files it. |
| **Couch** | Games, shows and whatever else you do for fun. Time there costs coins; focus earns them. |
| **Superset** | A round of ledgers or tasks, each for its own minutes, that the timer goes through by itself. |

## What it does

- **Write it down from anywhere.** One key opens a box over any app. `home: book the dentist ~15 by friday` is a task in Home, fifteen minutes long, due on Friday. `send the hours every friday at 5pm` comes back every week, and `remind me at 3 to call the garage` rings at three.
- **Down the list on a timer.** Start the flow and it works through your list in stretches of focus with a rest between. Clear a task and the next one is on by itself, in the same block.
- **Switch without losing your place.** `Alt+Q` goes to the task before this one and back, as Alt+Tab does with windows. The clock runs on, and each task keeps its own time.
- **A calendar that plans itself.** Tasks get their place in the hours you choose, around your events and those of other calendars, and are placed again when the day goes another way.
- **Coins.** One for each tomato, paid when the task is cleared. An hour on the couch costs what an hour at the desk earns, rests are free, and the market sells whatever treats you put a price on. No streaks, no penalties, nothing decays.
- **Chores in the rests.** A rest can ask for a small job from a list of your own: the dishes, the ferns on Saturdays.
- **Files by itself, if you like.** With an AI of yours the clerk picks the ledger, the length and the day, fills in how much it matters and where it belongs, and learns from every correction.
- **In any browser too**, for a Chromebook, Android or a computer that is not yours: [open it](https://mayorly.app/app/), or [try it with sample tasks](https://mayorly.app/app/?demo). It goes by the same keys: `?` there shows them.
- **Share a list by a link**: the groceries, seen and helped with by whoever you send it to, in any browser, with no account.
- **Pictures and files on a task**, pasted, dropped or taken with the phone.
- **Rings when it should**: at a time you say, before something is due, before an event, and again until you answer if you want it to, on every device you have.
- **Views of your own.** Search the flow for a tag, a ledger, `-word` for without it or `~15` for what is short, and keep it under a name.
- **Undo for everything done by hand**, a trash that keeps thirty days, and a history of what was cleared.
- **Bring your tasks along.** The first start asks. On a computer Mayorly sees which to-do apps are there and, on your yes, takes the tasks out of Things, Reminders, Microsoft To Do, TickTick and Obsidian. Others come by signing in, by the file they write or by a pasted list, some twenty of them, and any CSV, JSON, ICS, Markdown or text file does: [docs/moving-in.md](docs/moving-in.md). You see what comes in before anything is made. What is in Mayorly can be written out again as JSON, CSV or Markdown.
- **More, all of it off until you turn it on**: spoken commands heard on the computer itself, and a break for your eyes every twenty minutes.

![The shelf: a ledger lies open beside the bookshelf, the sofa and the desk](docs/screenshots/deck-shelf.jpg)

## Keys

From any app. On a Mac, Alt is the Option key, and the app shows it that way. Each can be changed in Settings, and anything else can be given one.

| | |
|---|---|
| **Alt+N** | Write something down. `Enter` puts it on the list and starts it, `Ctrl+Enter` (Cmd on a Mac) only writes it down. |
| **Alt+F** | Find a task and start it. What is not there yet is made. |
| **Alt+M** | The deck, the window with everything in it, and away again. |
| **Alt+K** | Do anything: every page, setting and task by name, and whole sentences with an AI of yours. |
| **Alt+Q** | Tap for the task before this one. Hold for the last ten. |
| **Alt+T** | The swap menu: ledgers, their tasks, ways to run the timer, and pause, skip and done. Tap it, or hold it to peek. |
| **Alt+C** | Done with the task on the desk, or with the chore a rest asks for. |
| **Alt+P** | Pause, and go on. |
| **Alt+R** | End this rest. |
| **Alt+U** | Undo what was done last by hand. |
| **Alt+S** | The calendar. |
| **Alt+I** | Start what the calendar has you on now. |
| **Alt+O** | Ask an AI, with the screen as it is. |
| **Alt+A** | In a rest, another chore than the one it asks for. |
| **Alt+G** | Move or resize the tomato. |
| **Alt+H** | Hide or show the tomato. |

Help and the Keymap (`?` in the deck) list the rest, as they are bound on your computer.

In the deck nothing needs a mouse. `1` to `7`, or `q` and `e`, change tabs and `Esc` closes. On a list `j` and `k` pick a row and the keys act on it: `Enter` starts it, `c` clears it, `x` deletes it, `r` renames it, `d` says when it is due, `D` how often it comes back, `z` puts it off to tomorrow, `[` and `]` file it to the ledger before or after, `J` and `K` move it, `v` marks several, and `u` takes back the last thing. `n` is a new task, `b` starts the flow, and `s` has the clerk go through what is in no ledger yet.

It does not have to be one row at a time. While you use the keys every row has a number, how far it is from the one you are on: hold `j` and press `4`, and you are four rows down. Whoever has Vim in their fingers can turn that round, `4` and then `j`, in Settings, Hotkeys. `Space` opens a task, and each of its fields has a letter beside it that puts the cursor there: `t` is the title, `n` the notes, `d` the day it is due. `Esc` leaves the box, then the sheet, then the deck. Every form has such letters, and `f` puts one on everything there is to press on the screen.

![The swap menu, open over the screen](docs/screenshots/plus.jpg)

## The box

Plain text is a task:

```
home: fix the kitchen tap ~30          into Home, thirty minutes
outline the essay #study ~1h           into Study by its tag, an hour
book the dentist by friday 5pm         due then; no ledger named, so it waits in the tray
couch: the next episode                onto the couch
chore: water the ferns every saturday  a chore, on its day
```

A leading slash is an order:

```
/ss study 25, home 10, work 25 x3 rest 5 rr 15     make a superset and start it
/pomo home      /flow      /hold      /go      /skip      /stand      /cal move the essay to tomorrow 9am
```

A superset takes `x3` for three rounds or `loop` until you stop, `rest 5` between slots, `rr 15` between rounds, `shuffle`, and `clear-next` to go to the next slot when a task is cleared.

![The box with a task in it, and what it will come to](docs/screenshots/capture.jpg)

Links do it from Shortcuts, Raycast, a note in another app or a browser:

```
mayorly://capture?text=call the dentist friday        read as if you had typed it
mayorly://add?title=Water the ferns&due=2026-12-30T17:00&ledger=home/garden&priority=1&notes=https://example.com/ferns
mayorly://start?task=water the ferns                  onto the timer, by its name
mayorly://open?tab=calendar                           a page, or task= and ledger= for one of those
mayorly://deck      mayorly://plus      mayorly://pause
```

Any page can open a link, so none clears, deletes or spends anything.

What you find elsewhere comes in by itself: `Alt+Shift+N` takes the words selected in the app you are in, and the Chrome extension the page you are on, a link or a selection, each with where it is from in the notes.

What runs with nobody there, such as a mail label, a form or a script, has a web address of your own that adds a task and can do nothing else: [docs/adding.md](docs/adding.md).

## Install

**Windows.** Download `Mayorly-Setup-<version>.exe` or the portable exe from [Releases](https://github.com/shane1595042264/mayorly-app/releases). The installer is not signed yet, so SmartScreen warns the first time: More info, Run anyway. The portable exe never updates itself.

**macOS 13 or later.** Download `Mayorly-<version>-arm64.dmg` (Apple silicon) or `Mayorly-<version>-x64.dmg` (Intel) from the same page, drag Mayorly to Applications and open it. Since December 2026 releases are signed with a Developer ID and sent to Apple to be notarized. When Apple cannot be reached a release goes out signed only, and macOS then refuses the first launch: System Settings, Privacy & Security, Open Anyway.

**Linux.** Download the deb or the AppImage for your processor (`x64` for Intel and AMD, `arm64`) from the same page. [docs/linux.md](docs/linux.md) has the two lines to type, and what a Linux desktop cannot do.

**iPhone.** Not in the App Store yet. With a Mac, Xcode and a phone paired to it, `npm run ship:ios` builds the app and installs it; [docs/phone.md](docs/phone.md) has the details.

**Android, Apple Watch, Apple Vision Pro.** Built with every release and in no store yet: [docs/android.md](docs/android.md), [docs/apple.md](docs/apple.md). On Android the browser version installs like an app until then.

The first start shows you round in about a minute: a few ledgers, your hours, and a first task on the timer. Help brings it back. Updates come by themselves, and the app asks before it restarts.

## Your data

Everything is one file on your computer, written whole each time: `%APPDATA%\Mayorly\mayorly.json` on Windows, `~/Library/Application Support/Mayorly/mayorly.json` on a Mac, `~/.config/Mayorly/mayorly.json` on Linux. Beside it, `backups/` has a copy of each of the last fourteen days it ran, and one from before a sync or an import replaced anything. The tray menu opens the folder. No account is needed.

**Signed in** (Google, or Apple on the iPhone) the same list is on every device. What two devices changed at the same time is put together field by field, and one of them at a time runs the timer: start something elsewhere and it goes on there. Settings that belong to one computer, such as its shortcuts, stay with it unless you make them the same everywhere. Delete account in Settings removes everything from the server at once and leaves what is on your computer.

**The clerk** reads the lines you write with an AI of yours: a plan you pay for already, through Claude Code or the ChatGPT app on the computer, or a key from Anthropic, OpenAI, Google or xAI. Whoever has neither can have an AI of Mayorly's own (Premium, below). Without any of them a task goes where the word in front of it says, or waits in the tray. Keys are sealed on the computer and go, sealed, to your other devices when you are signed in.

**What it costs.** Nothing. All of it is free and stays so: what has an AI in it too, on the Claude or ChatGPT plan you have or with a key of your own, one AI leading your others, and the connector for Claude and ChatGPT. Premium is an AI of Mayorly's own, for whoever has none or wants nothing to set up: $5 a month, which you can end any day. There is nothing else to buy: [docs/premium.md](docs/premium.md).

What goes where, in full, is the [privacy policy](server/site/privacy.md), which the app's Help links to as well.

**Claude, ChatGPT and other agents** can read and change the list through a connector: [docs/connector.md](docs/connector.md).

## Build from source

```bash
npm install
npm run dev
```

| | |
|---|---|
| `npm run dev` | the desktop app with hot reload |
| `npm run web` | the same in a browser at `localhost:5199`: `?demo` for sample data, `?fresh` for a first run, neither of which keeps anything |
| `npm run phone` | the iPhone app in a browser at `localhost:5200`, with the same two |
| `npm run site` | the home page of mayorly.app at `localhost:5202/site/` |
| `npm test` | the tests |
| `npm run typecheck` | the types |
| `npm run dist:win` | the Windows installer and the portable exe, into `dist/` |
| `npm run dist:mac` | disk images and zips for both kinds of Mac (on a Mac) |
| `npm run ship:mac` | build the app, put it into Applications and open it (on a Mac) |

Accounts need the address of a server and a Google client id at build time (`.env.example`). Without them the app has no Account section and does everything else.

Every push to `main` that touches the app becomes a release once the tests, the types and a start of the finished app have passed. How that goes, and how a release is taken back, is in [docs/release.md](docs/release.md); how the server is looked after, in [docs/operations.md](docs/operations.md).

## How it is put together

```
src/core      the rules: tasks, ledgers, the desk, the planner, coins. Pure and tested: no clock, no chance, no page.
src/main      the desktop's shell. It alone holds the state and changes it: the save, the windows, the shortcuts, the tray.
src/preload   the bridge between the two, and nothing else.
src/renderer  what you see: the tomato, the deck, the menus. It asks through the bridge and draws what comes back.
src/shared    what every platform uses: the bridge's contract, the clerk, the sync, voice, the words of Help.
src/phone     the iPhone app: the same core and server, with its own screens.
server        accounts, sync, the calendar feed and the connector.
```

The full picture is in [docs/architecture.md](docs/architecture.md), and why things are as they are in [docs/decisions.md](docs/decisions.md).

![A superset, opened from the Flow tab](docs/screenshots/deck-supersets.jpg)

## Credits

- The tomato and every other drawing: made by hand by the founder, shown at whole sizes.
- Type: Barlow Condensed and Geist Mono, both under the SIL Open Font License, bundled through Fontsource.
- Icons: Phosphor.
- The swap menu is inspired by Battlefield 2042's Plus system. No game assets are used.
