import * as z from 'zod/v4'
import type { McpServer } from '@modelcontextprotocol/server'
import type { MayorlyState } from './core.js'
import { LEDGER_THEMES } from './core.js'
import { TIMES_MAX } from '../../../src/core/calevents'
import { type Written } from './account.js'
import {
  addEvent, AT_ONCE, chore, choresView, controlDesk, createEntries, createEntry, createLedger, deleteEntry, deleteEvent, deleteLedger, deleteSuperset, emptyTrash, historyView, houseRule, market, marketView, moveToCouch, outsideCalendar, recipe, recordView,
  removeCouchItem, restoreEntry, rulesView, saveSuperset, setWorkDay, startMode, supersetsView, updateCouchItem, updateEntry, updateEvent, updateLedger,
} from './edit.js'
import { addKey, listKeys, removeKey } from './keys.js'
import { settingsShape, settingsView, updateSettings } from './settings.js'

// The tools that change what is already there, beside mcp.ts's reading, filing and timing. What
// each does is in edit.ts, settings.ts and keys.ts; here are the words an agent reads.

type Data = Record<string, unknown>
export interface Doors {
  user: () => string
  /** `at`: the time by the clock the desk runs on. */
  read: (view: (s: MayorlyState, at: number) => Data) => Promise<Data>
  write: <T>(fn: (raw: unknown, now: number) => Written<T>) => Promise<T>
  guarded: (name: string, fn: () => Promise<Data>) => Promise<any>
}

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const
const EDIT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const
const ADD = { ...EDIT, idempotentHint: false } as const
const REMOVE = { ...EDIT, destructiveHint: true } as const

const id = (what: string) => z.string().min(1).max(200).describe(what)
const line = z.string().min(1).max(160)
const time = (what: string) => z.string().max(40).describe(`${what} YYYY-MM-DDTHH:MM in the person's time zone, such as 2026-12-14T17:00.`)
const mins = (lo: number) => z.number().int().min(lo).max(1440)
/** Of an event that comes back: how often, how long, and which of them a change is for. */
const repeats = z.string().min(1).max(80).describe('How often it comes back, for something at the same time again and again: "every day", "every weekday", "every tue and thu", "every 2 weeks on mon", "every month on the 1st", "every year"; "once" or null when it does not. Work to be done again and again is an entry with a repeat instead.')
const until = z.string().max(10).describe('The last day it may come, YYYY-MM-DD; null for no end.')
const times = z.number().int().min(1).max(TIMES_MAX).describe('Or how many times it comes in all.')
const which = z.enum(['one', 'later', 'all']).describe('Of an event that comes back: the one of that day alone, it and the later ones, or all of them.')
const page = {
  limit: z.number().int().min(1).max(200).default(50).describe('How many to return.'),
  offset: z.number().int().min(0).default(0).describe('How many to skip, for the next page.'),
}

const drawer = {
  notes: z.string().max(10000).optional().describe('The whole notes, in place of what is there; "" clears them. To keep what is there use append_notes, or read it first with fetch (lists cut long notes short).'),
  append_notes: z.string().min(1).max(10000).optional().describe('A line or more added under the notes.'),
  checklist: z.array(z.strictObject({ text: line, done: z.boolean().optional() })).max(100).optional().describe('The whole checklist, in order, in place of what is there. An item that stays keeps its tick.'),
  add_checklist: z.array(line).max(100).optional().describe('Items added at the end of the checklist.'),
  check: z.array(line).max(100).optional().describe('Items to tick, by their text or id.'),
  uncheck: z.array(line).max(100).optional().describe('Items to untick, by their text or id.'),
  remove_checklist: z.array(line).max(100).optional().describe('Items to take off, by their text or id.'),
  switch_rules: z.array(line).max(30).optional().describe('The whole list of context switch rules: cues, in words, for when to leave this for something else. One with a time in it ("after 20 minutes: read the hint", "at 3pm: call the bank") is said by the app at that time while the task is on.'),
  add_switch_rules: z.array(line).max(30).optional(),
  remove_switch_rules: z.array(line).max(30).optional(),
  watch_stream: z.boolean().nullable().optional().describe('Watch a stream for these rules; null goes by the words of the rules.'),
  next_step: z.string().max(160).optional().describe('Where the person left off, or what comes next on it, in a line. Mayorly shows it as the desk comes back to this. "" takes it away.'),
}
/** What of that one that is only now being made can have. */
const drawerNew = { notes: drawer.notes, checklist: drawer.checklist, switch_rules: drawer.switch_rules, watch_stream: drawer.watch_stream }
const entryFields = {
  title: z.string().trim().min(1).max(300).describe('What to do, with no ledger prefix.'),
  ledger: z.string().min(1).max(100).optional().describe('A ledger code, name or id.'),
}
const plan = {
  estimate_min: mins(1).nullable().optional().describe('Minutes it should take; null for no estimate.'),
  due: z.string().max(40).nullable().optional().describe('Finish by: YYYY-MM-DDTHH:MM in the person\'s time zone, or a day alone for the end of it; null for none.'),
  not_before: z.string().max(40).nullable().optional().describe('Never planned before this time; null for none.'),
  remind_at: z.string().max(40).nullable().optional().describe('When Mayorly rings for it on every device: YYYY-MM-DDTHH:MM in the person\'s time zone, or a day alone for that morning; null for no reminder. Without it, a task with a due time still rings a little ahead of that time.'),
  alarm: z.boolean().optional().describe('What it rings by is an alarm: on an iPhone it comes through silent mode and Focus where they have allowed that, on a computer it rings on until it is answered. Only with remind_at or a due with a time.'),
  place: z.string().max(90).nullable().optional().describe('Where it rings on their iPhone, by the name of a place one of their entries has had: "Home" as they arrive, "leaving Home" as they leave; null for nowhere. A new place can only be picked on the iPhone.'),
  repeat: z.string().max(80).nullable().optional().describe('How often it comes back, for something to be done again and again: "every day", "every friday at 5pm", "every weekday", "every 2 weeks on mon", "every month on the 1st"; "once" or null when it does not. Cleared, it is done, and the next one waits for its day. Small things about the house are chores instead (mayorly_chore).'),
  skip: z.boolean().optional().describe('Of one that comes back: not this time. It goes to its next day, with nothing in the history.'),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable().optional().describe('How much it matters: 1 the most, 2 or 3; null for none, which most entries have. It settles what is planned first of two that are due alike, and moves nothing in the flow.'),
  section: z.string().max(60).nullable().optional().describe('The heading it stands under in its ledger, by name, as mayorly_list_ledgers gives them; null for none. It has to be there: mayorly_update_ledger with add_sections makes one. Filed into another ledger, an entry keeps its section only where that one has one of the same name.'),
  up_next: z.boolean().optional().describe('Plan it ahead of every due time and every priority.'),
  one_piece: z.boolean().optional().describe('Plan it in one sitting, never split.'),
  session_min: mins(5).nullable().optional().describe('Its own shortest planned sitting, minutes; null for the calendar\'s.'),
  session_max: mins(5).nullable().optional().describe('Its own longest planned sitting, minutes; null for the calendar\'s.'),
  off_calendar: z.boolean().optional().describe('Keep it in the flow and off the calendar.'),
  tags: z.array(z.string().max(40)).max(12).optional().describe('All of its tags, in place of what is there: words that go across ledgers, such as phone or errand. [] for none.'),
  add_tags: z.array(z.string().max(40)).max(12).optional(),
  remove_tags: z.array(z.string().max(40)).max(12).optional(),
  waiting_for: z.string().max(200).nullable().optional().describe('It cannot go on until then: "the bank\'s reply", the exact title of another entry (which brings it back once that is cleared), or "someday". It is out of the flow and the plan meanwhile; null brings it back.'),
  position: z.union([z.enum(['first', 'last']), z.number().int().min(1)]).optional().describe('Its place in the flow: first, last, or a number from 1.'),
}
/** The same for a script (api.ts): an entry as it is made, and what of one can be changed. */
export const newEntryShape = z.strictObject({ ...entryFields, ...plan, ...drawerNew, next_step: drawer.next_step })
export const entryEditShape = z.strictObject({ title: entryFields.title.optional(), ledger: entryFields.ledger, ...plan, ...drawer })
const ledgerFields = {
  code: z.string().min(2).max(4).optional().describe('2 to 4 letters or digits, such as WRK.'),
  icon: z.string().max(40).optional().describe('A Phosphor icon name, such as briefcase, house, music-notes. An unknown name answers with the list.'),
  color: z.enum(LEDGER_THEMES).optional(),
  pays_coins: z.boolean().optional().describe('Off for work paid in money: its tomatoes earn no coins.'),
  work: z.boolean().optional().describe('It is part of the job: work_tasks in the settings says where its entries are planned.'),
  weekly_hours: z.number().min(0).max(100).nullable().optional().describe('Hours of focus a week they would like this ledger to have. Shown beside what it had, and nothing hangs on it; null for none.'),
}
const heading = z.string().trim().min(1).max(40)
/** What of its headings can be changed: all of them as they are to be, or some more or fewer. */
const sectionFields = {
  sections: z.array(z.union([heading, z.strictObject({ from: heading, to: heading })])).max(20).optional().describe('All the headings inside it, in order, in place of those there are. One that stays, by its name, keeps its entries; {"from": "Shed", "to": "Tool shed"} is one that is called otherwise from now on, with its entries; one that is left out goes, and its entries stay in the ledger with no section. [] for none.'),
  add_sections: z.array(heading).max(20).optional().describe('More headings, at the end.'),
  remove_sections: z.array(heading).max(20).optional().describe('Headings to take off, by name. Their entries stay in the ledger with no section.'),
}

export function registerEditTools(server: McpServer, { user, read, write, guarded }: Doors) {
  // ---- Entries ----

  server.registerTool('mayorly_update_entry', {
    title: 'Edit an entry',
    description: 'Changes an existing entry: title, ledger and section, priority, estimate, notes, checklist, due time, place in the flow, context switch rules and how it is planned. Only the fields given change. Answers with the whole entry as it is now. Examples: rename it with title; file it elsewhere with ledger="WRK"; write in it with append_notes; tick a step with check=["Book the room"].',
    inputSchema: z.strictObject({ entry_id: id('The entry id, from mayorly_list_entries or search.'), title: z.string().trim().min(1).max(300).optional(), ledger: z.string().min(1).max(100).optional().describe('The ledger to move it to: a code, name or id, or "tray".'), ...plan, ...drawer }),
    annotations: EDIT,
  }, async ({ entry_id, ...p }) => guarded('mayorly_update_entry', () => write((raw, now) => updateEntry(raw, entry_id, p, now))))

  server.registerTool('mayorly_create_entry', {
    title: 'New entry with details',
    description: 'Files a new entry with its details at once: ledger, estimate, due time, notes, checklist. For one quick line mayorly_capture does. Without a ledger it goes to the tray. With start true the desk switches to it.',
    inputSchema: z.strictObject({ ...entryFields, start: z.boolean().default(false).describe('Start working on it now.'), ...plan, ...drawerNew }),
    annotations: ADD,
  }, async ({ start, ...p }) => guarded('mayorly_create_entry', () => write((raw, now) => createEntry(raw, p, start, now))))

  server.registerTool('mayorly_create_entries', {
    title: 'Several new entries at once',
    description: `Files up to ${AT_ONCE} new entries in one go, each with its own ledger, days, notes and checklist: a list from a document, a mail or a plan. Says of each what became of it: made, with its id; there already, when an open entry has the same title, ledger and day; or why not, and then the others are filed all the same. Asked again with the same list it adds nothing twice. For one entry use mayorly_create_entry.`,
    inputSchema: z.strictObject({ entries: z.array(z.strictObject({ ...entryFields, ...plan, ...drawerNew })).min(1).max(AT_ONCE).describe('The entries, in the order they go into the flow.') }),
    annotations: EDIT,
  }, async ({ entries }) => guarded('mayorly_create_entries', () => write((raw, now) => createEntries(raw, entries, now))))

  server.registerTool('mayorly_delete_entry', {
    title: 'Delete an entry',
    description: 'Moves an entry to the trash, for thirty days, with the tomatoes grown on it. For something finished use mayorly_clear_entry instead, which pays its coins.',
    inputSchema: z.strictObject({ entry_id: id('The entry id.') }),
    annotations: REMOVE,
  }, async ({ entry_id }) => guarded('mayorly_delete_entry', () => write((raw, now) => deleteEntry(raw, entry_id, now))))

  server.registerTool('mayorly_restore_entry', {
    title: 'Put an entry back',
    description: 'Opens a cleared entry again, or brings a deleted one back from the trash. It stands where it stood in the flow, as far as that is still known. Ids come from mayorly_list_history.',
    inputSchema: z.strictObject({ entry_id: id('The entry id.') }),
    annotations: EDIT,
  }, async ({ entry_id }) => guarded('mayorly_restore_entry', () => write((raw, now) => restoreEntry(raw, entry_id, now))))

  server.registerTool('mayorly_move_to_couch', {
    title: 'Move an entry to the couch list',
    description: 'Turns an entry that is really leisure (a game, a show) into a couch item, with its notes, checklist and rules, and takes it out of the flow.',
    inputSchema: z.strictObject({ entry_id: id('The entry id.') }),
    annotations: ADD,
  }, async ({ entry_id }) => guarded('mayorly_move_to_couch', () => write((raw, now) => moveToCouch(raw, entry_id, now))))

  server.registerTool('mayorly_list_history', {
    title: 'Cleared entries and the trash',
    description: 'Entries that were cleared, or that are in the trash, latest first, with ids for mayorly_restore_entry.',
    inputSchema: z.strictObject({ show: z.enum(['cleared', 'trash']).default('cleared'), ...page }),
    annotations: READ,
  }, async ({ show, limit, offset }) => guarded('mayorly_list_history', () => read((s) => historyView(s, show, limit, offset))))

  server.registerTool('mayorly_empty_trash', {
    title: 'Delete from the trash for good',
    description: 'Removes one entry from the trash, or all of them, for good. This cannot be undone, so do it only when the person asked for exactly this.',
    inputSchema: z.strictObject({ entry_id: id('One entry in the trash.').optional(), everything: z.literal(true).optional().describe('True to empty the whole trash.') }).refine((p) => (p.entry_id === undefined) !== (p.everything === undefined), 'Give entry_id, or everything: true.'),
    annotations: REMOVE,
  }, async ({ entry_id }) => guarded('mayorly_empty_trash', () => write((raw, now) => emptyTrash(raw, entry_id, now))))

  server.registerTool('mayorly_get_record', {
    title: 'Where the time went',
    description: 'Focus minutes by day and by ledger, and couch minutes by day, for the last days up to today.',
    inputSchema: z.strictObject({ days: z.number().int().min(1).max(366).default(7) }),
    annotations: READ,
  }, async ({ days }) => guarded('mayorly_get_record', () => read((s, at) => recordView(s, days, at))))

  // ---- Ledgers ----

  server.registerTool('mayorly_create_ledger', {
    title: 'New ledger',
    description: 'Makes a ledger. The criterion says in words what belongs in it; the AI clerk files by it. A shelf holds nine. A code, icon and colour are picked when not given.',
    inputSchema: z.strictObject({ name: z.string().trim().min(1).max(60), criterion: z.string().max(600).describe('What belongs here, such as "Contracts, filings, anything with a lawyer."'), ...ledgerFields, sections: z.array(heading).max(20).optional().describe('Headings inside it, in order, for a ledger that holds more than one kind of thing.') }),
    annotations: ADD,
  }, async (p) => guarded('mayorly_create_ledger', () => write((raw, now) => createLedger(raw, p, now))))

  server.registerTool('mayorly_update_ledger', {
    title: 'Edit a ledger',
    description: 'Changes a ledger\'s name, code, criterion, icon, colour, its sections (headings inside it, 20 at most), whether it pays coins, or whether it is work. Only the fields given change. Examples: one more heading with add_sections=["Garden"]; another order, or another name, with the whole list in sections.',
    inputSchema: z.strictObject({ ledger: id('The ledger: its code, name or id.'), name: z.string().trim().min(1).max(60).optional(), criterion: z.string().max(600).optional(), ...ledgerFields, ...sectionFields }),
    annotations: EDIT,
  }, async ({ ledger, ...p }) => guarded('mayorly_update_ledger', () => write((raw, now) => updateLedger(raw, ledger, p, now))))

  server.registerTool('mayorly_delete_ledger', {
    title: 'Delete or merge a ledger',
    description: 'Deletes a ledger; its entries go to the tray. With merge_into they move to that ledger instead. The ledger itself cannot be brought back, so do it only when the person asked.',
    inputSchema: z.strictObject({ ledger: id('The ledger to delete: its code, name or id.'), merge_into: z.string().min(1).max(100).optional().describe('The ledger that takes its entries.') }),
    annotations: REMOVE,
  }, async ({ ledger, merge_into }) => guarded('mayorly_delete_ledger', () => write((raw, now) => deleteLedger(raw, ledger, merge_into, now))))

  // ---- The desk ----

  server.registerTool('mayorly_control_desk', {
    title: 'Skip, switch back or stand down',
    description: 'Works the desk timer: skip ends this block and goes to the next; skip_rest goes back to the task behind a rest; switch_back returns to the task before this one, its clock where it was (Alt+Q in the app); stand_down ends the sitting.',
    inputSchema: z.strictObject({ action: z.enum(['skip', 'skip_rest', 'switch_back', 'stand_down']) }),
    annotations: ADD,
  }, async ({ action }) => guarded('mayorly_control_desk', () => write((raw, now) => controlDesk(raw, action, now))))

  server.registerTool('mayorly_start_mode', {
    title: 'Start a ledger, the flow or a superset',
    description: 'Starts the desk on something other than one entry: ledger works on the next open entry of a ledger; blitz is the flow: all open entries from the top on the pomodoro timer, each one cleared going on to the next; today is the same with the tasks of today alone (late, due today, or put off to today); superset rotates through a superset\'s slots. For one entry or couch item use mayorly_start.',
    inputSchema: z.strictObject({ mode: z.enum(['ledger', 'blitz', 'today', 'superset']), ledger: z.string().max(100).optional().describe('For ledger: its code, name or id.'), superset: z.string().max(200).optional().describe('For superset: its name or id.') }),
    annotations: ADD,
  }, async ({ mode, ...p }) => guarded('mayorly_start_mode', () => write((raw, now) => startMode(raw, mode, p, now))))

  server.registerTool('mayorly_list_supersets', {
    title: 'Supersets',
    description: 'The supersets: rotations the desk runs on its own, each with its slots (a ledger or an entry, and minutes), rounds and rests.',
    inputSchema: z.strictObject({}),
    annotations: READ,
  }, async () => guarded('mayorly_list_supersets', () => read((s) => supersetsView(s))))

  server.registerTool('mayorly_save_superset', {
    title: 'Make or edit a superset',
    description: 'Makes a superset, or changes one when superset is given. Only the fields given change; slots replaces them all. Example: name="Morning", slots=[{"ledger":"WRK","minutes":25},{"ledger":"HOM","minutes":15}], rounds=3.',
    inputSchema: z.strictObject({
      superset: z.string().min(1).max(200).optional().describe('The one to change: its name or id. Leave out to make a new one.'),
      name: z.string().trim().min(1).max(80).optional(),
      slots: z.array(z.strictObject({ ledger: z.string().max(100).optional(), entry_id: z.string().max(200).optional(), minutes: z.number().int().min(1).max(240) })).min(1).max(12).optional(),
      rounds: z.number().int().min(0).max(24).optional().describe('0 keeps rotating until stand down.'),
      rest_min: z.number().int().min(0).max(120).optional().describe('Rest between slots.'),
      round_rest_min: z.number().int().min(0).max(180).optional().describe('Rest between rounds.'),
      order: z.enum(['fixed', 'shuffle']).optional(),
      when_cleared: z.enum(['next_in_ledger', 'next_slot']).optional().describe('What happens when an entry is cleared before its block ends.'),
    }),
    annotations: EDIT,
  }, async ({ superset, ...p }) => guarded('mayorly_save_superset', () => write((raw, now) => saveSuperset(raw, superset, p, now))))

  server.registerTool('mayorly_delete_superset', {
    title: 'Delete a superset',
    description: 'Deletes a superset. If it is running, the sitting ends. Answers with what it was, so it can be made again.',
    inputSchema: z.strictObject({ superset: id('Its name or id.') }),
    annotations: REMOVE,
  }, async ({ superset }) => guarded('mayorly_delete_superset', () => write((raw, now) => deleteSuperset(raw, superset, now))))

  // ---- The couch and the market ----

  server.registerTool('mayorly_update_couch_item', {
    title: 'Edit a couch item',
    description: 'Changes a couch item: its title, notes, checklist and context switch rules. Only the fields given change. To add one, use mayorly_capture with "couch: Hades".',
    inputSchema: z.strictObject({ item_id: id('The item id, from mayorly_list_couch.'), title: z.string().trim().min(1).max(120).optional(), put_back: z.literal(true).optional().describe('Back on the list, for one taken off or finished by mistake.'), ...drawer }),
    annotations: EDIT,
  }, async ({ item_id, ...p }) => guarded('mayorly_update_couch_item', () => write((raw, now) => updateCouchItem(raw, item_id, p, now))))

  server.registerTool('mayorly_remove_couch_item', {
    title: 'Take an item off the couch list',
    description: 'Takes a game or show off the couch list. With finished true it counts as done, and a desk on it goes back to the task before it.',
    inputSchema: z.strictObject({ item_id: id('The item id.'), finished: z.boolean().default(false) }),
    annotations: REMOVE,
  }, async ({ item_id, finished }) => guarded('mayorly_remove_couch_item', () => write((raw, now) => removeCouchItem(raw, item_id, finished, now))))

  server.registerTool('mayorly_list_market', {
    title: 'The market',
    description: 'The market: things the person sells themself for coins, at their own prices, with the latest purchases and what was taken off.',
    inputSchema: z.strictObject({}),
    annotations: READ,
  }, async () => guarded('mayorly_list_market', () => read((s, at) => marketView(s, at))))

  server.registerTool('mayorly_market', {
    title: 'Change or buy from the market',
    description: 'add puts something on sale (title, price, note); update changes it; remove and restore take it off and put it back; buy spends the coins at once; undo_purchase gives them back within ten minutes. Coins are Mayorly\'s own, never money.',
    inputSchema: z.strictObject({
      action: z.enum(['add', 'update', 'remove', 'restore', 'buy', 'undo_purchase']),
      item_id: z.string().max(200).optional().describe('For update, remove, restore and buy.'),
      purchase_id: z.string().max(200).optional().describe('For undo_purchase; the latest one when left out.'),
      title: z.string().trim().min(1).max(120).optional(), price: z.number().int().min(1).max(999).optional().describe('Whole coins.'), note: z.string().max(200).optional(),
    }),
    annotations: ADD,
  }, async (p) => guarded('mayorly_market', () => write((raw, now) => market(raw, p, now))))

  // ---- The calendar ----

  server.registerTool('mayorly_add_event', {
    title: 'Add to the calendar',
    description: 'Adds an event to Mayorly\'s calendar, which the planner works around; with entry_id it plans work on that entry at that time instead (a pin). With repeat it comes back by itself and is kept once. Examples: title="Dentist", start="2026-12-14T15:00", minutes=45; title="Standup", start="2026-12-14T09:30", minutes=15, repeat="every weekday".',
    inputSchema: z.strictObject({ title: z.string().trim().min(1).max(160).optional().describe('Needed unless entry_id is given.'), start: time('When it starts:'), end: time('When it ends, or give minutes:').optional(), minutes: mins(1).optional(), entry_id: id('Plan work on this entry.').optional(), note: z.string().max(400).optional(), remind_min: z.number().int().min(0).max(10_080).nullable().optional().describe('Mayorly rings so many minutes ahead of it; null for never. Left out, it goes by the settings, ten minutes to begin with.'), repeat: repeats.optional(), until: until.optional(), times: times.optional() }),
    annotations: ADD,
  }, async (p) => guarded('mayorly_add_event', () => write((raw, now) => addEvent(raw, p, now))))

  server.registerTool('mayorly_update_event', {
    title: 'Move or edit an event',
    description: 'Changes an event or pin made in Mayorly. A new start alone keeps its length. Event ids come from mayorly_get_plan. Of an event that comes back each day has an id of its own, and a change is for that one alone unless which says otherwise; a new repeat, until or times is for it and the later ones. Planned work has no event id: the planner places it, so pin it with mayorly_add_event and its entry_id. Busy time from outside calendars cannot be changed here.',
    inputSchema: z.strictObject({ event_id: id('The event id.'), title: z.string().trim().min(1).max(160).optional(), start: time('New start:').optional(), end: time('New end:').optional(), minutes: mins(1).optional().describe('New length.'), entry_id: z.string().max(200).nullable().optional().describe('The entry it is work on; null for a plain event.'), note: z.string().max(400).optional(), remind_min: z.number().int().min(0).max(10_080).nullable().optional().describe('Mayorly rings so many minutes ahead of it; null for never. Left out, it goes by the settings, ten minutes to begin with.'), repeat: repeats.nullable().optional(), until: until.nullable().optional(), times: times.optional(), which: which.optional() }),
    annotations: EDIT,
  }, async ({ event_id, ...p }) => guarded('mayorly_update_event', () => write((raw, now) => updateEvent(raw, event_id, p, now))))

  server.registerTool('mayorly_delete_event', {
    title: 'Delete an event',
    description: 'Deletes an event or pin made in Mayorly; the planner may use the time again. Of an event that comes back it deletes the one of that day, unless which says more. Answers with what it was, so it can be added again.',
    inputSchema: z.strictObject({ event_id: id('The event id, from mayorly_get_plan.'), which: which.optional() }),
    annotations: REMOVE,
  }, async ({ event_id, which }) => guarded('mayorly_delete_event', () => write((raw, now) => deleteEvent(raw, event_id, which, now))))

  server.registerTool('mayorly_set_work_day', {
    title: 'Take a day off work, or put it back',
    description: 'Marks one day as off work, so no job entries are planned in it, or as a work day again, holiday or not.',
    inputSchema: z.strictObject({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('The day, YYYY-MM-DD.'), off: z.boolean().describe('true: no work that day.') }),
    annotations: EDIT,
  }, async ({ date, off }) => guarded('mayorly_set_work_day', () => write((raw, now) => setWorkDay(raw, date, off, now))))

  server.registerTool('mayorly_outside_calendar', {
    title: 'Edit or stop an outside calendar',
    description: 'Renames an outside calendar Mayorly reads, sets whether its event titles are kept, or stops reading it. Ids are in mayorly_get_settings. Adding one needs its secret address, which stays on the computer, so that is done in the app.',
    inputSchema: z.strictObject({ calendar_id: id('The calendar id.'), label: z.string().trim().min(1).max(60).optional(), keep_titles: z.boolean().optional(), remove: z.boolean().optional().describe('true: stop reading it.') }),
    annotations: REMOVE,
  }, async ({ calendar_id, ...p }) => guarded('mayorly_outside_calendar', () => write((raw, now) => outsideCalendar(raw, calendar_id, p, now))))

  // ---- The clerk: house rules and recipes ----

  server.registerTool('mayorly_list_rules', {
    title: 'House rules and recipes',
    description: 'House rules (what the AI clerk follows when it files) and recipes (entries made on their own each day or on a key), with ids.',
    inputSchema: z.strictObject({}),
    annotations: READ,
  }, async () => guarded('mayorly_list_rules', () => read((s) => rulesView(s))))

  server.registerTool('mayorly_house_rule', {
    title: 'Change a house rule',
    description: 'Adds, rewrites or deletes a house rule for the AI clerk. Example: action="add", text="Anything about the car goes to Home."',
    inputSchema: z.strictObject({ action: z.enum(['add', 'update', 'delete']), rule_id: z.string().max(200).optional().describe('For update and delete.'), text: z.string().min(1).max(300).optional() }),
    annotations: REMOVE,
  }, async ({ rule_id, ...p }) => guarded('mayorly_house_rule', () => write((raw, now) => houseRule(raw, { ...p, id: rule_id }, now))))

  server.registerTool('mayorly_list_chores', {
    title: 'Chores',
    description: 'The chore list: small things around the house, one of which Mayorly asks for whenever a rest starts. Most are done once and off the list; a routine comes onto it on its day and stays until it is done, overdue once that day has gone by. With ids, how often each repeats, whether missed ones add up, whether it is on the list now or the day it comes up, since when it is overdue, when it was last done, what the rest on the desk is asking for, and how one is picked.',
    inputSchema: z.strictObject({}),
    annotations: READ,
  }, async () => guarded('mayorly_list_chores', () => read((s, now) => choresView(s, now))))

  server.registerTool('mayorly_chore', {
    title: 'Change a chore',
    description: 'Adds, changes or deletes a chore, or marks one done (not_done takes that back); from_task makes a chore of a task nobody has worked on, to_task a task of a chore. A chore is done once and off the list unless it has a repeat. Chores are asked for during rests; they earn no coins and are not entries, so use mayorly_capture for a task to work on. Examples: action="add", titles=["Fix the lamp","Sort the mail"]; action="add", title="Clean the bathroom", repeat="every sunday"; action="update", chore_id="...", day="2026-12-28" (not today: on the list again that day); action="done", chore_id="..."; action="from_task", entry_id="...", repeat="every week". Whether rests ask, how one is picked and whether they go on to the next, is mayorly_update_settings, group chores.',
    inputSchema: z.strictObject({
      action: z.enum(['add', 'update', 'delete', 'done', 'not_done', 'from_task', 'to_task']), chore_id: z.string().max(200).optional().describe('For all but add and from_task.'),
      entry_id: z.string().max(200).optional().describe('For from_task: the task that is a chore.'), ledger: z.string().max(80).optional().describe('For to_task: the ledger, by id, code or name; left out, the tray.'),
      title: z.string().min(1).max(120).optional().describe('The chore in a few words, for add and update.'), titles: z.array(z.string().min(1).max(120)).max(50).optional().describe('Several chores to add at once.'),
      repeat: z.string().min(1).max(80).optional().describe('How often it comes up, for add and update: "every day", "every 3 days", "every week", "every sunday", "every mon, wed and fri", "every other saturday", "every month on the 1st", "every 3 months". "once" ends a repeat. Left out when adding, it is done once.'),
      day: z.string().min(1).max(40).optional().describe('The day it comes onto the list, YYYY-MM-DD, when that is not now or not the first day the repeat says.'),
      adds_up: z.boolean().optional().describe('Of a chore with a repeat, what missing it means. false (as it is when left out): once makes up for all that were missed, as with laundry. true: each one missed is still to be done by itself, as with one practice problem a week.'),
    }),
    annotations: REMOVE,
  }, async ({ chore_id, ...p }) => guarded('mayorly_chore', () => write((raw, now) => chore(raw, { ...p, id: chore_id }, now))))

  server.registerTool('mayorly_recipe', {
    title: 'Change or run a recipe',
    description: 'A recipe files the same line on its days at a time, or when a shortcut is pressed: daily for work days, weekdays or every day, repeat for any others. {date} in the line becomes the day. Notes and a checklist go onto each entry it makes. add and update take the fields; delete removes it; run makes today\'s entry now. Examples: action="add", line="WRK: stand-up {date}", daily={"days":"workdays","at":"09:00"}; action="add", line="Water the ferns", repeat="every friday", at="08:00", steps=["Fill the can","Turn the pots"].',
    inputSchema: z.strictObject({
      action: z.enum(['add', 'update', 'delete', 'run']), recipe_id: z.string().max(200).optional().describe('For update, delete and run.'),
      name: z.string().max(120).optional(), line: line.optional().describe('The line to file, with an optional ledger prefix.'), estimate_min: mins(1).nullable().optional(),
      daily: z.strictObject({ days: z.enum(['workdays', 'weekdays', 'everyday']), at: z.string().max(5).describe('HH:MM'), on_holidays: z.boolean().optional() }).optional(),
      repeat: z.string().min(1).max(80).optional().describe('How often, for days daily has not: "every friday", "every 3 days", "every 2 weeks on mon", "every month on the 1st".'),
      at: z.string().max(5).optional().describe('HH:MM, the time of the day with repeat; 09:00 when left out.'),
      notes: z.string().max(2000).optional(), steps: z.array(z.string().trim().min(1).max(160)).max(60).optional().describe('The checklist of each entry it makes; [] for none.'),
      key: z.string().max(40).optional().describe('A global shortcut instead of a time, such as Alt+Shift+W.'),
      start: z.boolean().optional().describe('Put the entry on the desk too (on a key, or with run).'), enabled: z.boolean().optional(),
    }),
    annotations: REMOVE,
  }, async ({ recipe_id, ...p }) => guarded('mayorly_recipe', () => write((raw, now) => recipe(raw, { ...p, id: recipe_id }, now))))

  // ---- Settings and API keys ----

  server.registerTool('mayorly_get_settings', {
    title: 'Settings',
    description: 'Every setting: the timer, chores, hours and planning, the AI clerk, keys inside the app, outside calendars, and what each computer keeps to itself (sound, alarms, hotkeys, tips, the auto switch rules). In the form mayorly_update_settings takes.',
    inputSchema: z.strictObject({}),
    annotations: READ,
  }, async () => guarded('mayorly_get_settings', () => read((s) => settingsView(s))))

  server.registerTool('mayorly_update_settings', {
    title: 'Change settings',
    description: 'Changes settings. Only what is given changes. Groups are timer, chores, calendar, clerk, keymap and computer. Computer settings are carried out by the computer itself at its next sync. Examples: {"timer":{"focus_min":30}}; {"calendar":{"work_hours":{"friday":["09:00-13:00"]}}}; {"computer":{"sound":false,"auto_switch":{"streamAd":false}}}.',
    inputSchema: z.strictObject(settingsShape),
    annotations: EDIT,
  }, async (p) => guarded('mayorly_update_settings', () => write((raw, now) => updateSettings(raw, p, now))))

  server.registerTool('mayorly_list_api_keys', {
    title: 'AI API keys',
    description: 'The API keys the AI clerk uses: provider, last four characters and when each was added. A whole key is never shown.',
    inputSchema: z.strictObject({}),
    annotations: READ,
  }, async () => guarded('mayorly_list_api_keys', () => listKeys(user())))

  server.registerTool('mayorly_add_api_key', {
    title: 'Add an AI API key',
    description: 'Adds an API key for the AI clerk: Google Gemini, OpenAI, Anthropic or xAI, known by its form. It is kept sealed and reaches the person\'s devices. Use only a key the person gave for this. A key typed into a chat stays in that chat\'s history; pasting it in Mayorly\'s Settings avoids that, so say so if they have not sent it yet.',
    inputSchema: z.strictObject({ api_key: z.string().min(1).max(500) }),
    annotations: EDIT,
  }, async ({ api_key }) => guarded('mayorly_add_api_key', () => addKey(user(), api_key)))

  server.registerTool('mayorly_remove_api_key', {
    title: 'Remove an AI API key',
    description: 'Removes an API key from the account and every device. It is not revoked at the provider. Ids come from mayorly_list_api_keys.',
    inputSchema: z.strictObject({ key_id: id('The key id.') }),
    annotations: REMOVE,
  }, async ({ key_id }) => guarded('mayorly_remove_api_key', () => removeKey(user(), key_id)))
}
