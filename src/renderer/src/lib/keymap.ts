// The keymap: every in-app key, by scope, with its default; what the user changed lives in
// settings.keymap and syncs with the account. The global hotkeys (settings.hotkeys) stay
// Electron accelerators owned by the shell; the Keymap screen shows them under Anywhere.
import { RULE_HOTKEY, type HotkeyAction, type RuleHotkey, type Settings } from '@core/index'
import { linuxKey } from '../../../shared/linux'
import { HOTKEY_LABELS } from '../../../shared/commands'
import { IS_MAC, IS_LINUX, MODIFIER_KEYS, physicalKey } from './keys'

export type Scope = 'global' | 'own' | 'plus' | 'capture' | 'find' | 'palette' | 'switcher' | 'deck' | 'list' | 'field' | 'day' | 'shelf' | 'cal' | 'move' | 'immersive' | 'keymap'

export interface KeyDef {
  id: string
  scope: Scope
  label: string
  /** Default keys, primary first, at most two. */
  keys: string[]
  /** Shown, not rebindable: a range of keys, or this screen's own. */
  fixed?: boolean
  /** The two keys are the ends of a range. */
  range?: boolean
  /** A word on what it does, when the label is not enough. */
  note?: string
}

export const SCOPES: { id: Scope; title: string; blurb: string }[] = [
  { id: 'global', title: 'Anywhere', blurb: 'System-wide, with a modifier, so no other app sees them.' },
  { id: 'own', title: 'Keys of your own', blurb: 'System-wide too, for anything in Do anything: Tab on a line there gives it one.' },
  { id: 'plus', title: 'Swap menu', blurb: 'While the swap menu is open, with the swap key\'s modifier still held or not. Keys by position.' },
  { id: 'capture', title: 'Capture box', blurb: 'While typing a line.' },
  { id: 'find', title: 'Find or start', blurb: 'While searching everything you have written.' },
  { id: 'palette', title: 'Do anything', blurb: 'While the box with everything in it is open.' },
  { id: 'switcher', title: 'Task switcher', blurb: 'While holding the switch key. Press its letter again to step down the list; let go to switch.' },
  { id: 'deck', title: 'Deck', blurb: 'While the deck is open.' },
  { id: 'list', title: 'Lists', blurb: 'The flow and its supersets, a ledger, the chores, the couch list, the AI plans. Keys act on the selected row.' },
  { id: 'field', title: 'Fields', blurb: 'The letters on the sheet of a task (Space opens it) and in every other form. A field that is not listed gets a letter by itself, and it stands beside it.' },
  { id: 'day', title: 'Planning and closing the day', blurb: 'One task at a time, from the flow: p in the morning, P in the evening.' },
  { id: 'shelf', title: 'Shelf', blurb: 'The nine bays, and the sofa.' },
  { id: 'cal', title: 'Calendar', blurb: 'The week. j and k walk its blocks, events and the rows beside it, h and l its days; every list key acts on what you are on. The Record turns with these keys too.' },
  { id: 'move', title: 'Moving the tomato', blurb: 'After the move hotkey, until Enter.' },
  { id: 'immersive', title: 'Immersive', blurb: 'While the whole screen is the timer.' },
  { id: 'keymap', title: 'This screen', blurb: '' },
]

export const GLOBAL_ACTIONS = IS_LINUX ? HOTKEY_LABELS.filter(([a]) => linuxKey(a)) : HOTKEY_LABELS

/** The auto switch rules' hotkeys, which Settings shows beside each rule rather than with the others. */
export const RULE_HOTKEYS = new Set<HotkeyAction>(Object.values(RULE_HOTKEY) as RuleHotkey[])

export const KEYS: KeyDef[] = [
  { id: 'immersive.hold', scope: 'immersive', label: 'Hold and resume', keys: ['Space'] },
  { id: 'immersive.chore', scope: 'immersive', label: 'The chore a rest asks for is done', keys: ['Enter'] },
  { id: 'immersive.another', scope: 'immersive', label: 'Another chore', keys: ['n'] },
  { id: 'immersive.close', scope: 'immersive', label: 'Leave immersive', keys: ['Escape'], note: 'The immersive hotkey leaves it too' },
  { id: 'plus.ledger', scope: 'plus', label: 'Ledger arm', keys: ['ArrowUp', 'w'], note: 'Also with the swap key, in the same breath' },
  { id: 'plus.entry', scope: 'plus', label: 'Entry arm', keys: ['ArrowLeft', 'a'], note: 'Also with the swap key, in the same breath' },
  { id: 'plus.mode', scope: 'plus', label: 'Mode arm', keys: ['ArrowRight', 'd'], note: 'Also with the swap key, in the same breath' },
  { id: 'plus.orders', scope: 'plus', label: 'Orders arm', keys: ['ArrowDown', 's'], note: 'Also with the swap key, in the same breath' },
  { id: 'plus.prev', scope: 'plus', label: 'Cycle to the previous item', keys: ['q'] },
  { id: 'plus.next', scope: 'plus', label: 'Cycle to the next item', keys: ['e'] },
  { id: 'plus.pick', scope: 'plus', label: 'Pick an item by number', keys: ['1', '9'], fixed: true, range: true, note: `In the arm you are on; every item shows its number. With the swap key too, in the same breath: ${IS_MAC ? 'Option' : 'Alt'}+T, 1 is the first ledger` },
  { id: 'plus.couch', scope: 'plus', label: 'The couch', keys: ['0'], fixed: true, note: 'From any arm; the entry arm then lists the couch list' },
  { id: 'plus.apply', scope: 'plus', label: 'Apply the item', keys: ['Enter', 'Space'] },
  { id: 'plus.deck', scope: 'plus', label: 'Open the deck', keys: ['Tab'] },
  { id: 'plus.close', scope: 'plus', label: 'Close the menu', keys: ['Escape'] },

  { id: 'capture.file', scope: 'capture', label: 'File the line without starting', keys: [IS_MAC ? 'Cmd+Enter' : 'Ctrl+Enter'], note: 'To its ledger by prefix, else the clerk, else the tray. The desk stays as it is.' },
  { id: 'capture.start', scope: 'capture', label: 'File it and start it now', keys: ['Enter'], note: 'A running focus block swaps to it, the clock where it is; otherwise a pomodoro starts on it. The clerk files it after.' },
  { id: 'capture.keep', scope: 'capture', label: 'File and keep the box open', keys: ['Shift+Enter'] },

  { id: 'find.start', scope: 'find', label: 'Start the selected task', keys: ['Enter'], note: 'A line nothing matches is created and started. A running focus block swaps to the task, the clock where it is; otherwise a pomodoro starts on it.' },
  { id: 'find.add', scope: 'find', label: 'Create the line as a task, without starting it', keys: ['Shift+Enter'], note: 'Whatever is selected: the typed line becomes a new task, filed as the capture box files it, and the desk stays as it is.' },
  { id: 'find.down', scope: 'find', label: 'Next result', keys: ['ArrowDown'] },
  { id: 'find.up', scope: 'find', label: 'Previous result', keys: ['ArrowUp'] },

  { id: 'palette.run', scope: 'palette', label: 'Do it', keys: ['Enter'], note: 'A switch turns the other way; a choice or a number opens' },
  { id: 'palette.stay', scope: 'palette', label: 'Do it and keep the box open', keys: ['Shift+Enter'] },
  { id: 'palette.key', scope: 'palette', label: 'Give the line a shortcut of its own', keys: ['Tab'], note: 'Then press the keys. Backspace takes it away' },
  { id: 'palette.down', scope: 'palette', label: 'Next line', keys: ['ArrowDown'] },
  { id: 'palette.up', scope: 'palette', label: 'Previous line', keys: ['ArrowUp'] },
  { id: 'palette.more', scope: 'palette', label: 'A setting on, up or to its next choice', keys: ['ArrowRight'] },
  { id: 'palette.less', scope: 'palette', label: 'A setting off, down or to the choice before', keys: ['ArrowLeft'] },

  { id: 'switcher.down', scope: 'switcher', label: 'Older task', keys: ['ArrowDown'] },
  { id: 'switcher.up', scope: 'switcher', label: 'Newer task', keys: ['ArrowUp'] },
  { id: 'switcher.pick', scope: 'switcher', label: 'Switch to the highlighted task', keys: ['Enter'] },

  { id: 'deck.close', scope: 'deck', label: 'Close the deck', keys: ['Escape'] },
  { id: 'deck.prevTab', scope: 'deck', label: 'Previous tab', keys: ['q'] },
  { id: 'deck.nextTab', scope: 'deck', label: 'Next tab', keys: ['e'] },
  { id: 'deck.tab', scope: 'deck', label: 'Jump to a tab', keys: ['1', '7'], fixed: true, range: true, note: `In tab order. With ${IS_MAC ? 'Cmd' : 'Ctrl'} from inside a box too` },
  { id: 'deck.letters', scope: 'deck', label: 'A letter on everything there is to press', keys: ['f'], note: 'Type the letters of one and it is pressed; a row is picked, a box gets the cursor. Esc lets go. The same thing has the same letters each time' },
  { id: 'deck.keymap', scope: 'deck', label: 'Keymap', keys: ['?'] },
  { id: 'deck.help', scope: 'deck', label: 'Help', keys: ['i', 'F1'], note: 'What the words mean, how to do things, every key' },
  { id: 'deck.undo', scope: 'deck', label: 'Undo', keys: [IS_MAC ? 'Cmd+z' : 'Ctrl+z'], note: 'What was done last by hand' },
  { id: 'deck.redo', scope: 'deck', label: 'Do it again', keys: [IS_MAC ? 'Shift+Cmd+z' : 'Ctrl+y'] },

  { id: 'list.down', scope: 'list', label: 'Next row', keys: ['j', 'ArrowDown'] },
  { id: 'list.up', scope: 'list', label: 'Previous row', keys: ['k', 'ArrowUp'] },
  { id: 'list.left', scope: 'list', label: 'Left', keys: ['h', 'ArrowLeft'], note: 'Where the list is a grid: the market. The day before in the calendar' },
  { id: 'list.right', scope: 'list', label: 'Right', keys: ['l', 'ArrowRight'], note: 'Where the list is a grid: the market. The day after in the calendar' },
  { id: 'list.count', scope: 'list', label: 'So many rows on', keys: ['0', '9'], fixed: true, range: true, note: 'While the key of a step is held: j and 4 is four rows down, 1 and then 2 is twelve. The number beside a row says how far it is to it' },
  { id: 'list.top', scope: 'list', label: 'First row', keys: ['g'] },
  { id: 'list.bottom', scope: 'list', label: 'Last row', keys: ['G'] },
  { id: 'list.go', scope: 'list', label: 'Start the row', keys: ['Enter'], note: 'A pomodoro on the entry; on the couch list, sit down; in the chores, done; in the market, buy the card, add the idea or undo the purchase; on the AI tab, open the session' },
  { id: 'list.clear', scope: 'list', label: 'Clear the entry', keys: ['c'], note: 'On the couch list, done with it: off the list. A chore is done' },
  { id: 'list.delete', scope: 'list', label: 'Delete the row', keys: ['x'] },
  { id: 'list.rename', scope: 'list', label: 'Rename', keys: ['r'] },
  { id: 'list.mark', scope: 'list', label: 'Mark the row, to change several at once', keys: ['v'], note: 'Every key then acts on all that is marked; Esc lets go. A click on a row\'s number marks it too' },
  { id: 'list.markDown', scope: 'list', label: 'Mark on down', keys: ['Shift+ArrowDown'], note: 'Shift with a click marks up to there' },
  { id: 'list.markUp', scope: 'list', label: 'Mark on up', keys: ['Shift+ArrowUp'] },
  { id: 'list.markAll', scope: 'list', label: 'Mark them all, or none', keys: ['A'] },
  { id: 'list.due', scope: 'list', label: 'When it is due', keys: ['d'], note: 'Typed as you say it: fri 5pm, in 3 days, end of month, none' },
  { id: 'list.often', scope: 'list', label: 'How often it comes back', keys: ['D'], note: 'Typed as you say it: every friday at 5pm, weekdays, every 3 days, once' },
  { id: 'list.tags', scope: 'list', label: 'Its tags', keys: ['#'], note: 'Words that go across ledgers: phone, errand. Typed in a line as #phone' },
  { id: 'list.wait', scope: 'list', label: 'What it waits for', keys: ['W'], note: 'A reply, another task, or someday: out of the flow until then. Emptied, it is back' },
  { id: 'list.estimate', scope: 'list', label: 'How long it takes', keys: ['E'] },
  { id: 'list.rush', scope: 'list', label: 'Up next, or not', keys: ['!'], note: 'Ahead of every other task on the calendar' },
  { id: 'list.level', scope: 'list', label: 'How much it matters', keys: ['M'], note: 'p1, p2, p3, none. Typed in a line as p1' },
  { id: 'list.twin', scope: 'list', label: 'A copy of the row', keys: ['C'], note: 'Its words, days, notes and checklist, with nothing done on it' },
  { id: 'list.copy', scope: 'list', label: 'Copy the row as text', keys: ['y'], note: 'All that is marked, with its checklist, to paste anywhere' },
  { id: 'list.print', scope: 'list', label: 'Print the list', keys: [IS_MAC ? 'Cmd+p' : 'Ctrl+p'], note: 'The flow as it is on the screen, today, or a ledger, with boxes to tick; only what is marked, where anything is' },
  { id: 'list.link', scope: 'list', label: 'Open the link on the row', keys: ['L'], note: 'The first address in its title, notes or checklist' },
  { id: 'list.file', scope: 'list', label: 'File it to a ledger', keys: ['F'], note: 'A small list comes up: the number, or the marked letter of its code, picks at once; j, k and Enter work too' },
  { id: 'list.ledgerNext', scope: 'list', label: 'File to the next ledger', keys: [']'] },
  { id: 'list.ledgerPrev', scope: 'list', label: 'File to the previous ledger', keys: ['['] },
  { id: 'list.moveDown', scope: 'list', label: 'Move the row down', keys: ['J'], note: 'The flow, a ledger and on under its next section, your AIs in their order. A quarter hour later in the calendar' },
  { id: 'list.moveUp', scope: 'list', label: 'Move the row up', keys: ['K'], note: 'The flow, a ledger and back under the section before, your AIs in their order. A quarter hour earlier in the calendar' },
  { id: 'list.new', scope: 'list', label: 'New entry', keys: ['n'], note: 'Puts the cursor in the box. In a ledger the box comes up under the heading the keys are at' },
  { id: 'list.section', scope: 'list', label: 'New section', keys: ['N'], note: 'In a ledger: a heading its tasks stand under. On one, Enter or r renames it, Space folds it, J and K move it with all under it, x takes it off and its tasks stay' },
  { id: 'list.market', scope: 'list', label: 'The other side', keys: ['m'], note: 'The flow or its supersets; in Leisure, the couch or the market; the Record or the look back over the week' },
  { id: 'list.cues', scope: 'list', label: 'Open the row', keys: ['Space'], note: 'Its notes, checklist, dates and context switch rules: the flow, a ledger. On the couch list its rules. Of a chore, how often it comes up. Of your AIs, on or off. A section folds' },
  { id: 'list.later', scope: 'list', label: 'Not today', keys: ['z'], note: 'A task: off to tomorrow. The chores: off the list until then; one that comes up later is put on it now' },
  { id: 'list.blitz', scope: 'list', label: 'Start the flow', keys: ['b'], note: 'Down the list on the pomodoro timer' },
  { id: 'list.sort', scope: 'list', label: 'Have the clerk file the tray', keys: ['s'] },
  { id: 'list.history', scope: 'list', label: 'Open the history', keys: ['H'], note: 'Everything cleared, and the trash' },
  { id: 'list.restore', scope: 'list', label: 'Restore the row', keys: ['u'], note: 'In the flow and a ledger: undo what was done last. In the supersets, put one that is not saved back as it was. In the history: reopen a cleared entry, or bring one back from the trash; in the market, undo the last purchase or removal; in the chores, the last thing you did' },
  { id: 'list.trash', scope: 'list', label: 'Today, or all of it', keys: ['t'], note: 'In the flow. In the history: cleared, or the trash' },
  { id: 'list.view', scope: 'list', label: 'The next view', keys: ['w'], note: 'In the flow: all, today, coming up, no day, what waits, and those you kept' },
  { id: 'list.order', scope: 'list', label: 'Another order', keys: ['o'], note: 'In the flow: yours, by priority, by day, by ledger, newest, shortest. The desk goes by yours' },
  { id: 'list.byPlan', scope: 'list', label: 'Order by the plan', keys: ['B'], note: 'In the flow: your own order becomes the calendar\'s, once. Undo takes it back' },
  { id: 'list.keep', scope: 'list', label: 'Keep this view', keys: ['S'], note: 'In the flow: its words, view and order, under a name of your own. On one that is kept, take it away. In the supersets, save the one you are on' },
  { id: 'list.plan', scope: 'list', label: 'Plan the day', keys: ['p'], note: 'In the flow: one task at a time, for today or not' },
  { id: 'list.close', scope: 'list', label: 'Close the day', keys: ['P'], note: 'In the flow: what is left goes to another day' },
  { id: 'list.refresh', scope: 'list', label: 'Read the AI plans again', keys: ['R'], note: 'The AI tab. Enter there opens the page of whoever makes it' },
  { id: 'list.search', scope: 'list', label: 'Search', keys: ['/'], note: 'In the flow: titles, notes, checklists, ledgers, #tags; -word is without it, ~15 a quarter of an hour or less. In the history' },

  { id: 'field.title', scope: 'field', label: 'Title', keys: ['t'] },
  { id: 'field.note', scope: 'field', label: 'Notes', keys: ['n'] },
  { id: 'field.step', scope: 'field', label: 'A step for the checklist', keys: ['s'] },
  { id: 'field.next', scope: 'field', label: 'Where you left off', keys: ['l'] },
  { id: 'field.file', scope: 'field', label: 'A picture or a file', keys: ['a'] },
  { id: 'field.level', scope: 'field', label: 'Priority', keys: ['p'], note: 'Round 1, 2, 3 and none' },
  { id: 'field.section', scope: 'field', label: 'Section', keys: ['h'], note: 'The heading it stands under' },
  { id: 'field.due', scope: 'field', label: 'Due', keys: ['d'] },
  { id: 'field.from', scope: 'field', label: 'Not before', keys: ['b'] },
  { id: 'field.remind', scope: 'field', label: 'Remind me', keys: ['r'] },
  { id: 'field.often', scope: 'field', label: 'Comes back', keys: ['o'] },
  { id: 'field.tags', scope: 'field', label: 'Tags', keys: ['g'] },
  { id: 'field.wait', scope: 'field', label: 'Waits for', keys: ['w'] },
  { id: 'field.takes', scope: 'field', label: 'How long it takes', keys: ['e'] },
  { id: 'field.sitting', scope: 'field', label: 'Longest sitting', keys: ['m'] },
  { id: 'field.piece', scope: 'field', label: 'In one piece on the calendar', keys: ['i'] },
  { id: 'field.cue', scope: 'field', label: 'A rule for when to leave it', keys: ['q'] },
  { id: 'field.place', scope: 'field', label: 'At a place', keys: ['P'] },
  { id: 'field.alarm', scope: 'field', label: 'As an alarm', keys: ['A'] },
  { id: 'field.skip', scope: 'field', label: 'Skip this one', keys: ['S'], note: 'Of a task that comes back' },
  { id: 'field.off', scope: 'field', label: 'Off the calendar', keys: ['O'] },
  { id: 'field.recipe', scope: 'field', label: 'Keep as a recipe', keys: ['R'] },
  { id: 'field.usual', scope: 'field', label: 'As long as it usually takes', keys: ['U'] },
  { id: 'field.unfill', scope: 'field', label: 'Take off what the AI filled in', keys: ['I'] },
  { id: 'field.watch', scope: 'field', label: 'Watch the stream', keys: ['V'] },
  { id: 'field.talk', scope: 'field', label: 'Write to the others', keys: ['T'], note: 'On a ledger that is shared' },

  { id: 'day.yes', scope: 'day', label: 'Today, or tomorrow as the day is closed', keys: ['Enter'], note: 'At the end: start on today, or stand down' },
  { id: 'day.today', scope: 'day', label: 'Today', keys: ['t', 'ArrowDown'] },
  { id: 'day.tomorrow', scope: 'day', label: 'Tomorrow', keys: ['z', 'ArrowRight'] },
  { id: 'day.week', scope: 'day', label: 'Next week', keys: ['w'], note: 'Monday' },
  { id: 'day.leave', scope: 'day', label: 'Leave it as it is', keys: ['j', 'Space'] },
  { id: 'day.done', scope: 'day', label: 'Done already', keys: ['c'] },
  { id: 'day.delete', scope: 'day', label: 'Delete it', keys: ['x'] },
  { id: 'day.rest', scope: 'day', label: 'All that is left to tomorrow', keys: ['A'], note: 'As the day is closed' },
  { id: 'day.undo', scope: 'day', label: 'Back one, as it was', keys: ['u', 'ArrowLeft'] },
  { id: 'day.back', scope: 'day', label: 'Back to the list', keys: ['Escape', 'Backspace'] },

  { id: 'shelf.left', scope: 'shelf', label: 'Bay to the left', keys: ['h', 'ArrowLeft'] },
  { id: 'shelf.right', scope: 'shelf', label: 'Bay to the right', keys: ['l', 'ArrowRight'] },
  { id: 'shelf.up', scope: 'shelf', label: 'Bay above', keys: ['k', 'ArrowUp'] },
  { id: 'shelf.down', scope: 'shelf', label: 'Bay below', keys: ['j', 'ArrowDown'] },
  { id: 'shelf.open', scope: 'shelf', label: 'Open the ledger', keys: ['Enter'], note: 'On the empty bay, write one' },
  { id: 'shelf.edit', scope: 'shelf', label: 'Edit the ledger', keys: ['r'] },
  { id: 'shelf.new', scope: 'shelf', label: 'Write a ledger', keys: ['n'] },
  { id: 'shelf.share', scope: 'shelf', label: 'Share the ledger by a link', keys: ['S'], note: 'On the shelf and inside a ledger' },
  { id: 'shelf.couch', scope: 'shelf', label: 'Sit on the sofa: Leisure', keys: ['c'], note: 'The couch and the market' },
  { id: 'shelf.back', scope: 'shelf', label: 'Back to the shelf', keys: ['Backspace'], note: 'From inside a ledger, and from Leisure' },
  { id: 'shelf.focus', scope: 'shelf', label: 'Focus here, no entry', keys: ['T'], note: 'From inside a ledger' },

  { id: 'cal.prevWeek', scope: 'cal', label: 'Previous week', keys: ['['], note: 'In the Record, the day, week, month or year before' },
  { id: 'cal.nextWeek', scope: 'cal', label: 'Next week', keys: [']'], note: 'In the Record, the one after' },
  { id: 'cal.today', scope: 'cal', label: 'This week', keys: ['t'], note: 'In the Record, back to now' },
  { id: 'cal.pin', scope: 'cal', label: 'Pin the block where it is, or unpin', keys: ['p'], note: 'A pin is yours: the planner keeps it and counts it' },
  { id: 'cal.new', scope: 'cal', label: 'New event of your own', keys: ['n'] },
  { id: 'cal.ask', scope: 'cal', label: 'Ask the clerk', keys: ['a'], note: 'Puts the cursor in the ask box' },
  { id: 'cal.room', scope: 'cal', label: 'Have the clerk find room for what is late', keys: ['Z'] },
  { id: 'cal.off', scope: 'cal', label: 'Off the calendar, or back on it', keys: ['O'], note: 'The entry you are on: the plan leaves it out' },
  { id: 'cal.dayOff', scope: 'cal', label: 'No work on the day, or work again', keys: ['o'], note: 'The day you are on; h and l pick it' },
  { id: 'cal.longer', scope: 'cal', label: 'A quarter hour longer', keys: ['>'], note: 'An event of yours, or a pin' },
  { id: 'cal.shorter', scope: 'cal', label: 'A quarter hour shorter', keys: ['<'] },
  { id: 'cal.later', scope: 'cal', label: 'The same for this and the later ones', keys: ['i'], note: 'Right after a change to one event of those that come back' },
  { id: 'cal.all', scope: 'cal', label: 'The same for all of them', keys: ['e'], note: 'Right after a change to one event of those that come back' },
  { id: 'cal.settings', scope: 'cal', label: "The plan's settings", keys: [','] },

  { id: 'move.left', scope: 'move', label: 'Left', keys: ['h', 'ArrowLeft'], note: 'Shift goes far' },
  { id: 'move.down', scope: 'move', label: 'Down', keys: ['j', 'ArrowDown'], note: 'Shift goes far' },
  { id: 'move.up', scope: 'move', label: 'Up', keys: ['k', 'ArrowUp'], note: 'Shift goes far' },
  { id: 'move.right', scope: 'move', label: 'Right', keys: ['l', 'ArrowRight'], note: 'Shift goes far' },
  { id: 'move.bigger', scope: 'move', label: 'Bigger', keys: ['+', '='], note: 'In the Record, a longer stretch: a week, a month, a year' },
  { id: 'move.smaller', scope: 'move', label: 'Smaller', keys: ['-', '_'], note: 'In the Record, a shorter one' },
  { id: 'move.corner', scope: 'move', label: 'A corner', keys: ['1', '4'], fixed: true, range: true, note: 'Top left, top right, bottom left, bottom right' },
  { id: 'move.done', scope: 'move', label: 'Done', keys: ['Enter', 'Escape'], note: 'So does any key not listed here' },

  { id: 'keymap.search', scope: 'keymap', label: 'Search', keys: ['/'], fixed: true },
  { id: 'keymap.move', scope: 'keymap', label: 'Select a row', keys: ['j', 'k'], fixed: true, note: 'Or the arrows' },
  { id: 'keymap.bind', scope: 'keymap', label: 'Change the key', keys: ['Enter'], fixed: true, note: 'Then press the new key. Shift+Enter sets the second key' },
  { id: 'keymap.reset', scope: 'keymap', label: 'Back to the default', keys: ['Backspace'], fixed: true },
  { id: 'keymap.remove', scope: 'keymap', label: 'Remove the key', keys: ['Delete'], fixed: true, note: 'A global key goes altogether, so nothing is on it; an in-app one keeps only its first key' },
  { id: 'keymap.close', scope: 'keymap', label: 'Close', keys: ['Escape'], fixed: true },
]

const DEF = new Map(KEYS.map((d) => [d.id, d]))

/** Shift on a US layout, for an event that reports the unshifted character (synthetic events do). */
const SHIFTED: Record<string, string> = {
  Slash: '?', Comma: '<', Period: '>', Semicolon: ':', Quote: '"', BracketLeft: '{', BracketRight: '}', Backslash: '|',
  Minus: '_', Equal: '+', Backquote: '~', Digit1: '!', Digit2: '@', Digit3: '#', Digit4: '$', Digit5: '%', Digit6: '^', Digit7: '&', Digit8: '*', Digit9: '(', Digit0: ')',
}

/**
 * One key event as a key name: 'j', 'G' (Shift+g), '?', 'Space', 'ArrowDown', 'Shift+Enter',
 * 'Ctrl+k'. Shift is in the character for printable keys and spelled out for the rest.
 * With Option held, macOS reports the composed character, so the key position is used.
 */
export function keyOf(e: KeyboardEvent, opts?: { ignoreAlt?: boolean; ignoreCtrl?: boolean }): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null
  const mods: string[] = []
  if (e.ctrlKey && !opts?.ignoreCtrl) mods.push('Ctrl')
  // The swap menu: the swap key's Option may still be down, and must not change what the key is.
  if (e.altKey && !opts?.ignoreAlt) mods.push('Alt')
  if (e.metaKey) mods.push('Cmd')
  let k: string
  if (e.key === ' ' || e.code === 'Space') k = 'Space'
  else if (e.altKey && (e.code.startsWith('Key') || e.code.startsWith('Digit'))) {
    const p = physicalKey(e)
    k = e.shiftKey ? p.toUpperCase() : p
  } else if (e.key.length === 1) k = e.shiftKey ? (SHIFTED[e.code] ?? e.key) : e.key
  else {
    k = e.key
    if (e.shiftKey) mods.push('Shift')
  }
  return [...mods, k].join('+')
}

/** The same key without Shift: 'G' is 'g', 'Shift+Enter' is 'Enter'. */
export function unshift(key: string): string {
  const parts = key.split('+').filter((p) => p !== 'Shift')
  const last = parts[parts.length - 1]
  if (last.length === 1 && /[A-Z]/.test(last)) parts[parts.length - 1] = last.toLowerCase()
  return parts.join('+')
}

const NAMES: Record<string, string> = {
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Escape: 'Esc', Delete: 'Del', ' ': 'Space',
}

/** A key as it reads on a keycap: 'J', 'Shift+J', 'Down', 'Esc', '?'. */
export function keyLabel(key: string): string {
  const parts = key.split('+')
  const last = parts.pop() ?? ''
  if (last.length === 1 && /[A-Z]/.test(last)) parts.push('Shift', last)
  else if (last.length === 1) parts.push(last.toUpperCase())
  else parts.push(NAMES[last] ?? last)
  return parts.join('+')
}

/**
 * Actions that came with a key somebody may have given to something else by then. What they gave it to keeps it, where the two
 * are heard at the same time, and the new one has none until it is given another. Each new action goes in here
 * (keymap.test.ts has the list of those that were there before).
 */
export const YOUNG = new Set(['deck.letters', 'shelf.focus', 'cal.room'])

/** The keys bound to an action: the user's, else the default. */
export function keysFor(id: string, settings: Settings): string[] {
  const o = settings.keymap?.[id]
  if (o && o.length) return o
  const def = DEF.get(id)
  if (!def) return []
  if (!YOUNG.has(id)) return def.keys
  const given = Object.entries(settings.keymap ?? {}).flatMap(([other, keys]) => (DEF.has(other) && scopesOverlap(DEF.get(other)!.scope, def.scope) ? keys ?? [] : []))
  return def.keys.filter((k) => !given.includes(k))
}

/** Control down beside Option or Alt, as the twin of a shortcut leaves them on a Mac while it is held (shared/accelerator.ts), and one of the Control set's anywhere (shared/keysets.ts). */
export const twinHeld = (e: KeyboardEvent) => e.ctrlKey && e.altKey && !e.metaKey

/**
 * The action in this scope that the event's key is bound to, or null. Ranges (tabs, corners) are the caller's.
 * `ignoreAlt`: the shortcut that opened this may still be held, on a Mac with Control added to it.
 */
export function actionFor(e: KeyboardEvent, scope: Scope, settings: Settings, opts?: { ignoreShift?: boolean; ignoreAlt?: boolean }): string | null {
  // A key of yours with Control in it comes first; then the key as if Control were only held with that shortcut.
  for (const ignoreCtrl of opts?.ignoreAlt && twinHeld(e) ? [false, true] : [false]) {
    const k = keyOf(e, { ...opts, ignoreCtrl })
    if (!k) return null
    const alt = opts?.ignoreShift ? unshift(k) : null
    for (const d of KEYS) {
      if (d.scope !== scope || d.range) continue
      const keys = keysFor(d.id, settings)
      if (keys.includes(k) || (alt !== null && keys.includes(alt))) return d.id
    }
  }
  return null
}

/** Scopes whose keys can be live at the same time, so a shared key is a real clash. */
export function scopesOverlap(a: Scope, b: Scope): boolean {
  if (a === b) return true
  // The letters of a sheet come before the keys of the list it is in, and are on the sheet to be seen.
  if (a === 'field' || b === 'field') return false
  // The card that plans a day takes its own keys before the list under it, and the deck keeps the rest of its own.
  if (a === 'day' || b === 'day') return a === 'deck' || b === 'deck'
  const inDeck = new Set<Scope>(['deck', 'list', 'shelf', 'cal'])
  return inDeck.has(a) && inDeck.has(b)
}

/** Other in-app actions that would fire on the same key. */
export function conflictsOf(id: string, keys: string[], settings: Settings): KeyDef[] {
  const me = DEF.get(id)
  if (!me) return []
  return KEYS.filter((d) => d.id !== id && !d.range && scopesOverlap(d.scope, me.scope) && keysFor(d.id, settings).some((k) => keys.includes(k)))
}

// ---- which screen owns the keyboard ----

let modal = false
/** The Keymap screen is open: every other key handler stands down. */
export const keymapOpen = () => modal
export const setKeymapOpen = (on: boolean) => { modal = on }

let awaited = 0
/** A box waits for a key to be pressed, to keep it: whatever it is, it means nothing else meanwhile. */
export const keyAwaited = () => awaited > 0
export const awaitKey = (): (() => void) => {
  awaited++
  return () => void awaited--
}

// ---- how often each action is used, for ranking; this machine only ----

const USE_KEY = 'mayorly.keyuse.v1'
let uses: Record<string, number> | null = null
function loadUses(): Record<string, number> {
  if (uses) return uses
  try {
    uses = JSON.parse(localStorage.getItem(USE_KEY) ?? '{}') as Record<string, number>
  } catch {
    uses = {}
  }
  return uses
}
export function recordUse(id: string) {
  const u = loadUses()
  u[id] = (u[id] ?? 0) + 1
  try {
    localStorage.setItem(USE_KEY, JSON.stringify(u))
  } catch {
    // Private mode or a full store: the ranking is a convenience.
  }
}
export const usesOf = (id: string) => loadUses()[id] ?? 0
