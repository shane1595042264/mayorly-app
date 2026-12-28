# The plan in Google Calendar, both ways

Settings, Calendar, Outside calendars: under a Google account you are signed in to there, Put my plan into Google Calendar. Off until you turn it on, on each computer by itself, and in one Google account at a time.

Turning it on asks Google in the browser for one more permission, `calendar.app.created`: to make calendars, and to see and change what is in those alone. So Mayorly can touch none of your own calendars, whatever goes wrong. It makes one there named Mayorly and writes into that.

Until Google has verified the app for this, its page says that it has not, and Advanced, then Go to Mayorly, goes on past it. A hundred people at most can.

## What goes there

- The planned sessions, what you pinned and your own events, from now to the end of the plan's range (Settings, Calendar, How it plans). Of an event that comes back, each day in that range by itself.
- Its title, its times and an event's notes. Nothing of the desk, the coins or a task's notes.
- Never an outside calendar's events, a birthday or a reminder.

A change is there within half a minute, five minutes with the screen locked. What is over stays there as it was.

## What comes back

Looked at once a minute while Mayorly is open and somebody is at the computer, every five minutes when it lies still, and while it is locked only when there is something to write.

| In Google | Here |
|---|---|
| A session moved or made longer | It is pinned at that time |
| One of your events moved, renamed or its notes changed | The same here; of one that comes back, that day alone |
| A new event in the calendar Mayorly | An event of yours, coming back too where it repeats by the day, the week or the month |
| One of your events deleted | Deleted here |
| A session deleted or renamed | Written there again: the plan is made here, and nothing takes a task off it for one day |

Undo (Option+U, Alt+U on a PC) takes back what came from there, and says so.

Changed on both sides since the last look, the later change counts, for the times, the title and the notes each by itself. Google says when something was changed there; a change here counts from when this computer first saw it, since an event does not say when it was changed.

## Which computer writes

The one used last, as with the desk, and only when it has heard your account within three minutes. With a phone in use it is the computer that was used before it. Turn it on at each computer you want to do this: they find the one calendar and share it. A phone does none of it by itself, and what it changes goes there when a computer hears of it.

## Limits

- All-day events, ones longer than a day and ones that repeat in a way Mayorly has not (the second Tuesday, or with days left out) stay in Google and are not taken in.
- A repeating event made there becomes one here, and its days are then written one by one, for as far as the plan goes.
- More than ten events gone from there at once are taken for a mistake: they stay here and are written again.
- Google lets an app do only so much a minute. Told to wait, Mayorly waits half a minute, then twice that, and an hour at most.
- The calendar removed in Google is made again once, with the next change to the plan. Removed again, it stays away, and the row says so.
- A Mac or an iPhone with this Google account in its own calendar app shows the calendar Mayorly there too. Mayorly does not read it back in that way (docs/own-calendars.md).
- Whoever also subscribes to the plan's address (Your plan in Google Calendar) sees all of it twice. One of the two is enough.

## Ending it

Turned off, Mayorly asks whether the calendar goes too: Keep it leaves it there as it is, Delete it takes it out of Google with all that is in it. Google counts the two permissions as one, so taking one back would end the reading as well; Disconnect takes both back, and so does https://myaccount.google.com/connections. Taken back there, the row says so and turns itself off.

## Where it is in the code

`src/shared/gcalout.ts` works out what to write and what was changed there (pure), `src/main/calendar/gcalsync.ts` when, `src/main/calendar/google.ts` asks Google, and `src/renderer/src/deck/GooglePlan.tsx` is the row. The permission and the calendar's id are in `cal.bin`, sealed. `gcalsync.fixture.ts` is a stand-in for Google that the tests run against, and `FROM=1 DAYS=500 npx vitest run src/main/calendar/gcalsync.test.ts` plays random days on both sides.
