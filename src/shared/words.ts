// Mayorly in plain words, one copy for all: what it is, what each of its own words means, how to do what is done most,
// what is kept where, and the examples in its boxes. Help and the welcome on a computer and on the phone are made of it
// (deck/Help.tsx, deck/Welcome.tsx, src/phone/ui/Welcome.tsx). An example is out of anybody's life: the dishes, a dentist,
// an essay, an invoice, never one person's own. Pure, and free of React, so that any of them may read it.

/** What Mayorly is, in one sentence. */
export const SLOGAN = 'The only to-do app you will ever need.'
export const WHAT = 'Mayorly is a list of everything you have to do, and one timer that runs it.'
/** And what stands in the corner of the screen. */
export const WHAT_TOMATO = 'The tomato in the corner of your screen is that timer.'

// ---- The words ----

export interface Word {
  word: string
  means: string
  /** What else somebody would look for. */
  also: string
}

export const WORDS: readonly Word[] = [
  { word: 'Tomato', means: 'A stretch of focus: 25 minutes, unless you change it. The one on your screen is the timer, and every stretch you finish grows a tomato on the task.', also: 'pomodoro, timer, pet, clock, focus length' },
  { word: 'Desk', means: 'What the timer runs on right now. One task is on the desk at a time, and everything else waits.', also: 'current task, timer, running, active' },
  { word: 'Flow', means: 'Everything you have to do, in the order you keep it. Start the flow and the timer goes down the list: finish one task and the next is on.', also: 'to-do list, tasks, inbox, order' },
  { word: 'Ledger', means: 'A part of your life that tasks are filed under, such as Work or Home. There is room for nine, and each has a line that says what belongs in it.', also: 'project, list, category, folder, area, criterion' },
  { word: 'Section', means: 'A heading inside a ledger, such as Garden in Home, with the tasks that stand under it.', also: 'heading, group, column, folder, subproject' },
  { word: 'What belongs in a ledger', means: 'One sentence on each ledger, such as "Repairs, cleaning, groceries". Mayorly files what you write by that sentence, not by the name.', also: 'criterion, criteria, filing, rule' },
  { word: 'Shelf', means: 'Where your ledgers stand. Open one to see its tasks. The sofa beside it leads to the couch and the market.', also: 'ledgers, projects, bay' },
  { word: 'Capture', means: 'The box you write a task in, whatever app you are in.', also: 'quick add, new task, inbox' },
  { word: 'Tray', means: 'Where a task is while it is in no ledger yet. It is on the flow like any other.', also: 'inbox, unfiled, unsorted' },
  { word: 'Clerk', means: 'An AI that reads what you write and files it: which ledger, how long it takes, what day. Your own Claude or ChatGPT does that for free, or Mayorly\'s with Premium. Without one a task goes where the word in front of it says, or into the tray.', also: 'ai, assistant, filing, auto-classify' },
  { word: 'House rule', means: 'What the clerk learned when you moved something it had filed. Each one is a sentence you can change or take out.', also: 'learn, correction, teach' },
  { word: 'Recipe', means: 'A task that is written down for you on its days, when you press a key, or when you ask for one.', also: 'daily task, automation, template' },
  { word: 'Clear', means: 'To be done with a task. It is kept in the history, and can be opened again.', also: 'finish, complete, done, check off, tick' },
  { word: 'Coin', means: 'What focus earns: one for each tomato. Coins pay for time on the couch and for what you put in the market. No money is ever involved.', also: 'token, points, reward, balance' },
  { word: 'Harvest', means: 'The coins a task has earned, paid all at once as you clear it.', also: 'coins, reward, paid' },
  { word: 'Couch', means: 'Games, shows and whatever else you do for fun. Time there costs what focus earns, one coin for each tomato of it. A rest is free.', also: 'leisure, break, sofa, play, watch' },
  { word: 'Market', means: 'Treats you set a price on yourself, in coins.', also: 'shop, reward, buy, spend' },
  { word: 'Block', means: 'One run of the timer: a stretch of focus, or a rest.', also: 'pomodoro, session, interval' },
  { word: 'Rest', means: 'The pause after a stretch of focus: 5 minutes, and 15 after every fourth, unless you change it.', also: 'break, short break, long break' },
  { word: 'Chore', means: 'A small job that a rest asks for, such as the dishes: once, or on its days. It earns nothing and has no timer.', also: 'routine, housework, habit' },
  { word: 'Superset', means: 'A round of ledgers or tasks, each for its own minutes, that the timer goes through by itself.', also: 'rotation, interleave, alternate, rounds' },
  { word: 'Swap menu', means: 'A menu over any app with your ledgers, their tasks, the ways to run the timer, and pause, skip and done.', also: 'plus menu, wheel, change task' },
  { word: 'Parked', means: 'Set aside with its clock as it was, when you started something else. Switch back and it goes on where it stopped.', also: 'switch, session, holster, resume' },
  { word: 'Hold', means: 'The timer is paused. Nothing is lost, and nothing happens for as long as you like.', also: 'pause, stop, wait' },
  { word: 'Stand down', means: 'To stop altogether: the timer ends and the desk is empty.', also: 'stop, end, finish work' },
  { word: 'Switch rule', means: 'A line on a task that says when to leave it for something else, such as "at the end of the episode".', also: 'cue, context switch, when to stop' },
  { word: 'Up next', means: 'A task the calendar puts ahead of all the others.', also: 'priority, urgent, important, rush' },
  { word: 'Priority', means: 'How much a task matters, p1 to p3, where p1 is the most. The calendar goes by it between two tasks that are due at the same time, or not at all. Most tasks need none.', also: 'level, p1, p2, p3, important, urgent, flag' },
  { word: 'Session', means: 'A piece of time the calendar has set aside for a task. It moves by itself when your day does.', also: 'plan, schedule, time blocking, calendar' },
  { word: 'Deck', means: 'The window with everything in it: the flow, the calendar, the ledgers, the chores, the record and the settings.', also: 'main window, open mayorly, dashboard' },
  { word: 'Record', means: 'Where your time went, by day and by ledger.', also: 'statistics, report, hours, history' },
  { word: 'Impact', means: 'What you see and hear as something happens: a wave, lightning, the name of the task. Each can be turned off.', also: 'effect, animation, sound' },
]

// ---- How to ----

export interface How {
  id: string
  title: string
  /** On a computer. `{capture}` is a shortcut by its action, `{list.clear}` a key of the deck by its id: whoever shows it puts in the key as it is bound now. */
  says: string
  /** The same on the phone. */
  phone: string
  also: string
}

/** The things done most, in the order a day has them. */
export const HOW: readonly How[] = [
  {
    id: 'write', title: 'Write something down',
    says: 'Press {capture} in any app and type it. {capture.start} puts it on the list and starts the timer on it; {capture.file} only writes it down. Begin with the name of a ledger and a colon to say where it goes, and add ~20 for twenty minutes.',
    phone: 'Tap the white button at the foot of the screen and type it, or say it. Begin with the name of a ledger and a colon to say where it goes, and add ~20 for twenty minutes.',
    also: 'capture, add, new task, create, quick add',
  },
  {
    id: 'start', title: 'Start a task',
    says: 'Press {find}, type a word of it and {find.start}. In the deck, {list.go} starts the task you are on. {list.blitz} in the flow starts at the top and works down the list.',
    phone: 'Tap the task in its ledger, then Start. On the Desk, Start takes the one it shows.',
    also: 'begin, timer, focus, pomodoro, find, search',
  },
  {
    id: 'switch', title: 'Switch to another task',
    says: 'Tap {switch} to go back to the task before this one, and again to return. Hold it to choose from the last ten. {plus} has all of them. The clock runs on.',
    phone: 'Tap the name of the task on the Desk, and pick another. The clock runs on.',
    also: 'change, swap, alt tab, previous, last',
  },
  {
    id: 'pause', title: 'Pause, and go on',
    says: '{pause} pauses the timer and lets it go on. {skipRest} ends a rest before its time.',
    phone: 'The big button on the Desk pauses the timer and lets it go on.',
    also: 'hold, resume, stop, break, skip rest',
  },
  {
    id: 'done', title: 'Finish a task',
    says: 'Press {clear} for the one on the desk, or {list.clear} on its row in the deck. The next one is on by itself, and the coins of its tomatoes are yours.',
    phone: 'Tap the circle in front of it, or swipe it.',
    also: 'clear, complete, check off, tick, coins',
  },
  {
    id: 'when', title: 'Give it a day, or be reminded',
    says: 'Say it in the line: "by friday 5pm", "tomorrow", "remind me at 3". For a task that is there already, press {list.due} on its row and type the day the same way.',
    phone: 'Say it in the line: "by friday 5pm", "tomorrow", "remind me at 3". For a task that is there already, tap it and choose under Due.',
    also: 'due, deadline, date, reminder, alarm, schedule, notification',
  },
  {
    id: 'often', title: 'Have a task come back',
    says: 'Say how often in the line: "send the hours every friday at 5pm". For a task that is there already, press {list.often} on its row. Every 10 days counts from the day you did it; weekdays and dates stay where they are. An event in the calendar comes back the same way: "standup every weekday at 9:30" as its title.',
    phone: 'Say how often in the line: "send the hours every friday at 5pm". For a task that is there already, tap it and choose under Comes back. Every 10 days counts from the day you did it. An event in the calendar has How often in its form.',
    also: 'repeat, recurring, every day, weekly, routine, event, series, meeting',
  },
  {
    id: 'template', title: 'Keep a task to make again',
    says: 'Open it and press Keep as a recipe: its notes and its checklist come along. {palette}, then "make" and its name, has a new one there. A recipe can also make one by itself on its days, or with a key of its own.',
    phone: 'Open it and press Keep as a recipe: its notes and its checklist come along. Settings, Recipes has them all: make one there when you want it, or have it make itself on its days.',
    also: 'template, recipe, checklist, copy, duplicate, packing list, routine',
  },
  {
    id: 'anywhere', title: 'Add something from another app',
    says: 'Mark the words there and press {grab}: Capture opens with them, and where they are from in the notes. In Chrome the Mayorly extension adds the page, a link or a selection. A link such as mayorly://add?title=Water the ferns works from Shortcuts, Raycast or a note. A mail label, a form or a script can add as well: Settings, Account and data, Add from anywhere.',
    phone: 'Press Share in any app and choose Mayorly. If it is not in the row, More has it. A mail label, a form or a script can add as well: Settings, Add from anywhere.',
    also: 'selection, clipboard, web page, share sheet, browser, extension, email, mail, gmail, link, url, shortcuts, raycast, zapier, ifttt, webhook, api',
  },
  {
    id: 'calendars', title: 'See your other calendars here',
    says: 'Settings, Calendar. On a Mac, Calendars on this Mac has what its own Calendar app shows: iCloud, Google, Exchange. Outside calendars has a sign-in to Google, and any other by its address. The plan goes around what is on them, and nothing on them is changed.',
    phone: 'Settings, Calendars on this iPhone: what its own Calendar app shows, iCloud, Google or Exchange. The plan goes around what is on them, and nothing on them is changed.',
    also: 'apple calendar, icloud, google calendar, outlook, exchange, office 365, busy, meetings, events, sync, connect, subscribe, ics',
  },
  {
    id: 'alarm', title: 'Have it ring until you answer',
    says: 'Say it in the line: "alarm at 7 to take the pills", or "wake me at 6:30". For a task with a time already, open it and tick As an alarm. It rings here until you answer it, and on an iPhone through silent mode.',
    phone: 'Say it in the line: "alarm at 7 to take the pills", or "wake me at 6:30". For a task with a time already, tap it and turn on As an alarm. It rings through silent mode and a Focus, on an iPhone with iOS 26. On an older one it is a notification like any other.',
    also: 'alarm, wake up, loud, silent mode, do not disturb, focus, medicine, ring, urgent, miss',
  },
  {
    id: 'place', title: 'Be reminded at a place',
    says: 'On your iPhone, tap the task and pick a place under At a place. The iPhone rings as you arrive there, or as you leave. From then on the place is known here too: open a task and write its name beside At a place.',
    phone: 'Tap the task and pick a place under At a place: a shop, an address or where you are now. It rings as you arrive, or as you leave, with Mayorly closed too. Your iPhone watches for the place by itself, and Mayorly is not told where you are.',
    also: 'location, geofence, when i get home, at the store, arrive, leave, gps, where, shortcuts',
  },
  {
    id: 'files', title: 'Put a picture or a file on a task',
    says: 'Paste it on the row, or in the notes of the task: a screenshot, or a file you copied. Dropping it on the row works too, and Add a picture or file under the notes. In Capture it goes onto the task the line becomes. A press on it shows it large.',
    phone: 'Tap the task, then Add a picture or file under its notes: a photo, one you take now, or a file. Tap it to see it large and to share it.',
    also: 'photo, image, screenshot, attachment, attach, upload, pdf, document, camera, drag, drop, paste',
  },
  {
    id: 'waits', title: 'Put away what cannot go on',
    says: 'Press {list.wait} on its row and type what it waits for: "a reply", the name of another task, or "someday". It is out of the flow until then, and back by itself once that other task is done. Look back on the Record has them all, once a week.',
    phone: 'Tap it and write what it waits for: "a reply", the name of another task, or "someday". It is out of the way until then, and back by itself once that other task is done.',
    also: 'waiting for, someday, maybe, blocked, depends, dependency, on hold, delegate, follow up',
  },
  {
    id: 'tags', title: 'Tag what belongs together',
    says: 'Write #phone in the line, or press {list.tags} on its row. A tag goes across ledgers: a press on it in the flow shows all that have it.',
    phone: 'Write #phone in the line, or tap the task and write it under Tags.',
    also: 'label, context, category, filter, hashtag',
  },
  {
    id: 'priority', title: 'Say how much a task matters',
    says: 'Write p1, p2 or p3 in the line, where p1 matters most, or press {list.level} on its row until it is right. Of two tasks due at the same time, or with no due at all, the calendar takes the one that matters more first. The flow stays in your own order, and can be looked at by priority. Up next goes before all of them.',
    phone: 'Write p1, p2 or p3 in the line, where p1 matters most, or tap the task and choose under Priority. Of two tasks due at the same time, or with no due at all, the calendar takes the one that matters more first. The flow stays in your own order, and can be looked at by priority.',
    also: 'priority, important, urgent, flag, p1, p2, p3, level, matters, eisenhower, matrix, star, first',
  },
  {
    id: 'sections', title: 'Put headings in a ledger',
    says: 'Open a ledger and press {list.section} for a new section, such as Garden or Kitchen. Tasks can be dragged under it, moved there with {list.moveDown} and {list.moveUp}, or written there: "home/garden: water the ferns". {list.cues} on a section folds it. Take one off and its tasks stay in the ledger. The flow has no sections.',
    phone: 'Open a ledger and tap New section, then tap a task and choose under Section. Or write it there: "home/garden: water the ferns". Take a section off and its tasks stay in the ledger. The flow has no sections.',
    also: 'section, heading, group, folder, project, subproject, column, board, divide, sort, sublist, part',
  },
  {
    id: 'views', title: 'Keep a list you look at often',
    says: 'Search the flow with {list.search}: words, a #tag, a ledger, p1, -word for without it, ~15 for fifteen minutes or less. Then press {list.keep} and give it a name. It stands under the search from then on, on every device, {palette} finds it, and it can have a shortcut there.',
    phone: 'On the Flow page, tap the plus beside the views: words, a #tag, a ledger, p1, -word for without it, ~15 for fifteen minutes or less, and a name. It is there on every device.',
    also: 'filter, smart list, saved search, perspective, view, query, quick tasks, short tasks',
  },
  {
    id: 'far', title: 'Go far down a list at once',
    says: 'Press {list.down}: a number comes up beside every row, which is how far it is. Keep the key down and type that number, and you are there: {list.down} with 4 is four rows on, {list.up} with 4 is four rows back. {list.top} is the first row and {list.bottom} the last.',
    phone: 'That is for a keyboard. Here a flick of the thumb does it.',
    also: 'vim, relative line numbers, count, jump, fast, navigate, keyboard, rows, scroll',
  },
  {
    id: 'letters', title: 'Reach any field or button without the mouse',
    says: 'Open a task with {list.cues}: each field has a letter beside it, and that letter puts the cursor there. {field.title} is the title, {field.note} the notes, {field.due} the day it is due. Esc leaves the box, and the letters count again. Anywhere in the deck {deck.letters} puts a letter on everything on the screen, and typing it is a click.',
    phone: 'That is for a keyboard. Here a tap does it.',
    also: 'keyboard only, no mouse, hints, vimium, jump, focus, tab, form, accessibility, marker, mark',
  },
  {
    id: 'many', title: 'Change many at once',
    says: 'In a list, {list.mark} marks the row the keys are on. Whatever you press then is done to all that is marked: {list.file} files them to a ledger, {list.due} gives them a day, {list.clear} clears them. Undo takes it back in one.',
    phone: 'In the flow, a ledger or the tray tap Select, then the tasks, and choose at the foot of the screen: a day, a ledger, up next, clear, delete. Undo takes it back in one.',
    also: 'bulk, batch, select, multiple, several, edit all, mark',
  },
  {
    id: 'print', title: 'Print a list',
    says: 'Press {list.print} in the flow, its Today or a ledger. It prints what is on the screen, or only what is marked, with a box to tick for each.',
    phone: 'Printing is on a computer: the flow, today or a ledger, with a box to tick for each task.',
    also: 'paper, pdf, checklist on paper, hand out',
  },
  {
    id: 'share', title: 'Share a list with somebody',
    says: 'Open the ledger on the Shelf and press {shelf.share}: a link comes up to copy. Whoever has it sees that one ledger in any browser, with no account and nothing to install, and can add and tick off if you let them, say "I will do it", and write under a task; you answer in its sheet.',
    phone: 'Open the ledger under Ledgers and tap Share: a link to send. Whoever has it sees that one ledger in any browser, with no account and nothing to install, and can add and tick off if you let them, say "I will do it", and write under a task; you answer in its sheet.',
    also: 'family, partner, household, groceries, shopping list, together, collaborate, invite, link, assign, comment, delegate, chat',
  },
  {
    id: 'next', title: 'Leave a note for when you come back',
    says: 'Press {drawer} and write where you left off under Next. The tomato says it the next time this task is on.',
    phone: 'Tap the task and write where you left off under Next. It stands under the timer the next time this task is on.',
    also: 'next step, where was i, left off, context, bookmark, resume',
  },
  {
    id: 'rules', title: 'Be told when to switch',
    says: 'Press {drawer} and write a rule under Switch when, in your own words: "after 20 minutes: read the hint", "at 3pm: call the bank". One with a time in it is said by the tomato then; the others stand there for you to read.',
    phone: 'Tap the task and write a rule under Switch when. A computer says one with a time in it, such as "after 20 minutes: read the hint", as that time comes.',
    also: 'context switch, cue, time limit, stuck, if then, stop, limit, timebox',
  },
  {
    id: 'undo', title: 'Take something back',
    says: '{undo} takes back what you did last: a task cleared, deleted, moved or changed. Press it again for the one before. What was deleted waits in the trash for thirty days: {list.history} in the flow.',
    phone: 'Tap Undo as it comes up. What was deleted waits in the trash for thirty days.',
    also: 'mistake, restore, deleted, trash, bring back, redo',
  },
  {
    id: 'import', title: 'Bring your tasks in from another app',
    says: 'In the deck, Settings, Account and data, From another app: drop in what Todoist, TickTick, Things, Microsoft To Do, Google Tasks or a spreadsheet gave you. On a Mac, Bring in Apple Reminders is there too. You see what it comes to before anything is made. A list you copied can be pasted into any box.',
    phone: 'Settings, Bring tasks in: Apple Reminders, the file another app gave you, or a list you paste. You see what it comes to before anything is made.',
    also: 'todoist, ticktick, things, apple reminders, reminders app, csv, move, migrate, export',
  },
  {
    id: 'anything', title: 'Do anything else',
    says: 'Press {palette} and type what you want: every page, every setting and every task is in there. With an AI of yours a whole sentence works too, such as "move the dentist to friday".',
    phone: 'Settings has a search at the top. To Siri you can say it: "Ask Mayorly what is next".',
    also: 'settings, preferences, command, find, options, help',
  },
]

/** A line cut at its keys: `{pause}` comes out as `{ key: 'pause' }`. */
export function withKeys(line: string): (string | { key: string })[] {
  return line.split(/(\{[a-zA-Z.]+\})/).filter(Boolean).map((x) => (/^\{.+\}$/.test(x) ? { key: x.slice(1, -1) } : x))
}

// ---- What is kept where ----

export interface Stored {
  what: string
  /** On a computer. */
  where: string
  phone: string
  also: string
}

export const STORED: readonly Stored[] = [
  { what: 'Your tasks, ledgers, time and settings', where: 'In one file on this computer, with a copy for each of the last days beside it. Open data folder in the tray menu shows it, and Settings can write it out for you.', phone: 'In one file on this iPhone, with a copy for each of the last days beside it.', also: 'data, file, backup, export, folder, local' },
  { what: 'The same on our server', where: 'Only if you sign in, so that your other devices have it too. Delete account in Settings takes it off the server at once; what is on this computer stays yours.', phone: 'Only if you sign in, so that your other devices have it too. Delete account in Settings takes it off the server at once; what is on this iPhone stays yours.', also: 'account, sync, cloud, google, delete' },
  { what: 'What the clerk reads', where: 'The line you write goes to the AI you chose, with the names of your ledgers and what belongs in them, your house rules and some of your chores. With Premium ours reads it where you have none. Else nobody does.', phone: 'The line you write goes to the AI you chose, with the names of your ledgers and what belongs in them, your house rules and some of your chores. With Premium ours reads it where you have none. Else nobody does.', also: 'ai, privacy, claude, chatgpt, gemini' },
  { what: 'AI keys and other sign-ins', where: 'Sealed on this computer. Signed in, your AI keys go to your other devices too, sealed on the way.', phone: 'In this iPhone\'s keychain. Signed in, your AI keys go to your other devices too, sealed on the way.', also: 'api key, password, token, secret' },
  { what: 'What goes out when Mayorly breaks', where: 'Nothing until you say so. Then the version, the kind of system and the place in the code: no titles, no names, no folders.', phone: 'Nothing by itself. Where Mayorly says that it stopped, Send a report sends the version and the place in the code: no titles, no names.', also: 'crash, error, report, diagnostics, telemetry, tracking, analytics' },
  { what: 'What the microphone hears', where: 'Nothing of it is kept or sent. Voice is off until you turn it on.', phone: 'Mayorly keeps the words you said, never the sound.', also: 'voice, recording, listening, microphone' },
]

const SERVER = 'https://mayorly-api-production.up.railway.app'
/** The privacy policy, which Mayorly's own server shows. The phone knows the address of its server and gives it. */
export const privacyAt = (api = ''): string => `${(api || SERVER).replace(/\/+$/, '')}/privacy`
/** Mayorly's address, as people type it: the same server under its own name (docs/platforms.md). */
export const SITE = 'https://mayorly.app'
/** Mayorly in any browser. */
export const BROWSER_AT = `${SITE}/app/`

// ---- Examples ----

/** What stands in an empty box, and in a sentence that explains one. */
export const EXAMPLES = {
  /** A task, as the capture box takes it. */
  capture: 'home: book the dentist ~15',
  /** Another, for a second box on the same screen. */
  task: 'study: outline the essay ~45',
  /** A ledger named in front of a line, and as a tag in it. */
  prefix: 'home:',
  tag: '#home',
  often: 'send the hours every friday at 5pm',
  superset: 'study 25, home 10 x3',
  /** The same in a sentence. */
  supersetSays: 'study, then home, a rest between',
  /** Asked of the calendar's clerk. */
  calendar: 'move the essay to tomorrow 9am',
  ledger: 'Home',
  ledgers: 'Work, Home, Study',
  belongs: 'Repairs, cleaning, groceries, anything about the house.',
  chore: 'water the ferns every saturday',
  couch: 'the next episode',
} as const

// ---- Looking something up ----

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Those that have every word that was typed, somewhere in what they say or are looked for by; those named so come first. */
export function lookUp<T>(rows: readonly T[], typed: string, texts: (row: T) => { name: string; rest: string }): T[] {
  const words = fold(typed).split(/\s+/).filter(Boolean)
  if (!words.length) return [...rows]
  return rows
    .map((row, i) => {
      const t = texts(row)
      const name = fold(t.name)
      const all = `${name} ${fold(t.rest)}`
      return { row, i, hit: words.every((w) => all.includes(w)), named: words.every((w) => name.includes(w)) }
    })
    .filter((x) => x.hit)
    .sort((a, b) => Number(b.named) - Number(a.named) || a.i - b.i)
    .map((x) => x.row)
}
