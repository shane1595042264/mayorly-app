# The calendars and reminders a Mac and an iPhone have themselves

A Mac and an iPhone have calendars of their own: iCloud, Google, Exchange, whatever is signed in to in the system's settings. Mayorly can read them as busy time, with no sign-in of its own and no secret address. Windows and a browser have nothing of the kind, so the setting is not there.

- **On a Mac**: Settings, Calendar, Calendars on this Mac.
- **On an iPhone**: Settings, Calendars on this iPhone.

## Being asked

The system asks once, the first time the calendar is opened on that device, after its question about Contacts for the birthdays is over: never two questions at once, and never at launch. Left unanswered, Mayorly does not ask again by itself; Allow in Settings does. Refused, the setting says so and opens the right page of the system's settings. Allowed there later, Mayorly notices by itself.

macOS 14 and iOS 17 can also let an app add events without seeing any. That is no use here, and the setting says that it needs full access.

## What is read

- The calendars you write in yourself are read from the start. Birthdays, holidays, what you subscribed to and what others share with you to look at wait for a tick, as Google's do.
- Titles and times, whether it counts as busy, and whether it was cancelled or you said no to it, in which case it is left out. No notes, places, addresses or guests.
- As far ahead as the plan goes and a week more, every fifteen minutes while Mayorly is open and somebody is there.
- Never the calendar named Mayorly, nor an event Mayorly wrote into another one: those are here already.

Nothing is ever written to a calendar. The readers have no call that could, and a test holds them to it.

What was read goes into your account like any outside calendar's, so your other devices have it: names of calendars, titles and times, the calendar's colour and the name of the device. With Titles off it is only the word Busy. Which account a calendar is in, and what is ticked, stays on the device.

## One calendar, read twice

A Mac and an iPhone mostly have the same iCloud, and perhaps a Google account you are signed in to in Mayorly as well. It shows once. Two readings are one calendar when

1. they have a name that is a mail address, or the device's own id for it, in common, or
2. they have the same name and at least half of what is ahead on them in common, or
3. whatever they are called, nearly all of what is ahead on them, three events at the least.

Two events are the same by the id their server gave them and their start, or by title, start and length. Two calendars of one name with nothing in common stay two.

One read by a sign-in or an address stays as it is, and a device only fills in for it once its own computer has not read it for two hours. Of two readings by devices the later one stands.

Turned off on one device, a calendar goes only when no other device reads it. A device that has not said that it reads for sixty days counts as gone, and its reading goes with it. Remove on another device takes a calendar off everywhere, and it stays off until it is ticked again.

An account holds sixteen outside calendars.

## Apple Reminders

Settings, Account and data, From another app, Bring in Apple Reminders; on the iPhone, Settings, Bring tasks in. The system asks for Reminders then, and only then.

It reads the open ones once and shows them like any file: each list goes to a ledger, the tray or nowhere, and nothing is made before you say so. The same ones brought in again add nothing, and Undo takes it all back. It is not a sync, and nothing in Reminders is changed.

| In Reminders | Here |
|---|---|
| Title, notes, link | The same |
| Due day and time | Due |
| Alarm at a time | Remind me then; of several, the next one |
| Alarm at a place | At a place, on the iPhone |
| Repeats | Comes back, where Mayorly has the same rule; otherwise the rule is written in the notes |
| Priority high | Up next; medium and low are written in the notes |
| List | A ledger |
| A subtask | A task of its own: Apple does not tell other programs whose it is |
| Flags, tags, pictures | Not told either |

## Where it is in the code

| | |
|---|---|
| `src/main/dates.swift`, `mobile/ios/App/App/DatesPlugin.swift` | the readers: `status`, `ask`, `calendars`, `read`, `reminders` |
| `src/shared/dates.ts` | what they say, which calendars are read at first, how one is known again, what a reading comes to (pure) |
| `src/core/feeds.ts` | who reads a calendar, and how two copies of that are put together (pure) |
| `src/shared/datesread.ts` | when it is read and when the system is asked, the same on both |
| `src/main/dates.ts`, `src/phone/dates.ts` | the two shells; the choice is `dates.json` beside the save |
| `src/shared/import/reminders.ts` | reminders as rows of an import (pure) |
| `src/renderer/src/deck/OwnCalendars.tsx`, `src/phone/ui/OwnCalendars.tsx` | the settings |

Never run `ask`, `calendars`, `read` or `reminders` of the Mac's helper by hand or from a test: macOS would ask in the name of whatever ran it. `status` asks nothing. To see the screens, use `?demo` in the browser build and `?demo&dates` on the phone's page, with `&dates=denied` for the other answer; what is in them is made up.
