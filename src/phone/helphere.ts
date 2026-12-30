import { HOW, STORED } from '../shared/words'
import { android, web } from './platform'

// Help on the phone's page speaks of an iPhone (shared/words.ts). Here is what an Android phone and a browser say
// instead, by the how-to's id and by what is stored. A browser on a computer has keys (keylayer.ts), so it names them.

export const androidHow: Record<string, string> = {
  anywhere: 'Share text or a link to Mayorly. Check the words in Capture and tap Add.',
  calendars: 'Choose outside calendars on a computer. Their events appear here after sync.',
  alarm: 'Set a time on the task and turn on As an alarm. It repeats as a notification until answered, up to three more times.',
  place: 'Place reminders ring only on iPhone.',
  import: 'In Settings, open Bring tasks in and pick a file or paste a list.',
  anything: 'Settings has a search at the top.',
}

export const webHow: Record<string, string> = {
  write: 'Press N, or the white button at the foot of the page, and type it. Begin with the name of a ledger and a colon to say where it goes, and add ~20 for twenty minutes.',
  start: 'Press the task in its ledger, then Start. By keys that is J down to it and Enter twice. On the Desk, Start takes the one it shows.',
  switch: 'Press /, or the name of the task on the Desk, and pick another. The clock runs on.',
  pause: 'The big button on the Desk pauses the timer and lets it go on. So does Space.',
  done: 'Press the circle in front of it, or C on its row.',
  anywhere: 'Settings, Add from anywhere has an address of your own, for a mail label, a form or a script. Installed from the browser\'s menu, Mayorly is also among the apps you share to, on a system that has that.',
  calendars: 'Choose outside calendars in Mayorly for Mac, Windows or Linux. Their events show here after sync.',
  alarm: androidHow.alarm,
  place: androidHow.place,
  far: 'With a keyboard, press J: a number comes up beside every row, which is how far it is. Keep J down and type that number, and you are there: 4 is four rows on, and with K four rows back. G is the first row, Shift+G the last.',
  letters: 'With a keyboard, go to a task and press Enter: each field has a letter beside it, and that letter puts the cursor there. T is the title, N the notes, D the day it is due. Esc leaves the box, and the letters count again. Anywhere F puts a letter on everything on the screen, and ? shows every key.',
  undo: 'Press Undo as it comes up, or U. What was deleted waits in the trash for thirty days.',
  import: 'In Settings, open Bring tasks in: the app they are in, a file it gave you, or a list you paste. You see what it comes to before anything is made.',
  anything: 'Settings has a search at the top.',
}

export const webKept: Record<string, string> = {
  'Your tasks, ledgers, time and settings': 'In this browser, until its data is cleared. Sign in and they are on our server too, or save a copy as a file: Settings, This browser.',
  'The same on our server': 'Only if you sign in, so that your other devices have it too. Delete account in Settings takes it off the server at once; what is in this browser stays yours.',
  'What the clerk reads': 'A line you write here waits until a computer of yours has the AI you chose there read it, with the names of your ledgers and what belongs in them, your house rules and some of your chores. Signed in with no AI of your own, the first ten lines are read by ours. Else nobody reads it.',
  'AI keys and other sign-ins': 'No AI key ever comes into a browser. That you are signed in is kept in this one until you sign out.',
  'What the microphone hears': 'Nothing. In a browser Mayorly does not ask for it.',
}

const own = web ? webHow : android ? androidHow : {}
export const howHere = HOW.map((h) => ({ ...h, phone: own[h.id] ?? h.phone }))
export const keptHere = STORED.map((x) => ({
  ...x,
  phone: web ? webKept[x.what] ?? x.phone : android ? x.phone.replace("this iPhone's keychain", 'encrypted storage on this phone').replace('this iPhone', 'this phone') : x.phone,
}))
