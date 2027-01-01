// The Mayorly domain. Nouns follow mayorly-design/docs/01-product-spec.md:
// entries live in ledgers, work happens at the desk, desk time mints tomatoes,
// tomatoes pay coins. Nothing here knows about Electron, the DOM, or pixels.

import type { ScopedKey } from './scope'

export type Id = string
export type Ms = number
export type Epoch = number

/** A Phosphor icon by name, from the renderer's catalogue (`lib/glyphs.tsx`); a name it does not know draws the crosshair. */
export type GlyphName = string

/** The colours a ledger can wear; amber is the HUD's own accent and the default. */
export const LEDGER_THEMES = ['amber', 'orange', 'coral', 'rose', 'magenta', 'indigo', 'blue', 'sky', 'teal', 'green', 'lime', 'slate'] as const
export type LedgerTheme = (typeof LEDGER_THEMES)[number]

export interface Ledger {
  id: Id
  name: string
  /** 2-4 uppercase letters, the callsign the HUD shows. */
  code: string
  /** Written inclusion criterion. The clerk files against this, not the name. */
  criterion: string
  glyph: GlyphName
  /** User-made ledgers are locked: the clerk may file into them, never rename, merge or delete. */
  handWritten: boolean
  createdAt: Epoch
  /**
   * Off for work you are paid for in money: tomatoes still ripen and count, no coin is minted
   * on ledger time or at the harvest, and nothing is charged. Missing means on.
   */
  pays?: boolean
  /** The ledger's colour on the pet, the shelf and the swap menu. Missing means amber. */
  theme?: LedgerTheme
  /** Hours of focus a week you would like it to have, in minutes. Shown, and nothing hangs on it. */
  aimMin?: number
  /** The headings its tasks can stand under, in their order (core/sections.ts). Missing where nobody made one; empty where the last one was taken off. */
  sections?: Section[]
}

/** A heading inside a ledger, and nothing else: it has no settings and no rules, and the flow does not know of it. */
export interface Section {
  /** Worked out from its ledger and the name it was made with, so two devices that make the same one have made one. A new name leaves it. */
  id: Id
  name: string
}

/** How much a task matters, 1 the most. None is the ordinary case. */
export type Level = 1 | 2 | 3

export interface Entry {
  id: Id
  title: string
  /** null means the entry is still in the mail tray, unfiled. */
  ledgerId: Id | null
  estimateMin: number | null
  /** Position in the flow. Lower runs first. */
  order: number
  createdAt: Epoch
  doneAt: Epoch | null
  /** Set when the AI clerk chose the ledger; cleared once you move it, which teaches the clerk a house rule. `unsure` shows as a question mark. */
  clerkFiled?: { ledgerId: Id | null; model: string; confidence: 'sure' | 'unsure' }
  /** What the AI clerk filled in of it, since its line left it out, and nobody has changed since (core/fill.ts). */
  filled?: FillKind[]
  /** Tomatoes grown on this entry and not yet harvested. They pay out as coins when the entry is cleared. */
  tomatoes: number
  /** When the entry was cleared and its tomatoes paid. */
  harvestedAt?: Epoch
  /** The quick drawer: a few lines of your own, and a checklist under the entry. */
  notes?: string
  subtasks?: Subtask[]
  /** Pictures and files on it, by name: the bytes are never in here (core/files.ts). */
  files?: FileRef[]
  /** Where you left off, or what comes next on it, in a line: the pet says it as the desk comes back to this. */
  next?: string
  /** Words that go across ledgers, without their #: phone, errand (core/facts.ts). */
  tags?: string[]
  /** Out of the flow until something happens, or for some day. */
  wait?: Wait
  /** Context switch rules, as on a couch item: cues, in your words, for when to leave this for something else. */
  cues?: string[]
  /** Whether Mayorly watches a stream for this task's rules (the streamer dies): on, off, or, when absent, by the rules' words. */
  watch?: boolean
  /** Clearing/reopening never erases earlier completions or their notes and checklist. */
  history?: EntryHistoryEvent[]
  /** Put back from the trash at this time; a merge lets it beat an older deletion. */
  restoredAt?: Epoch
  /** The calendar. due: finish by (the planner flags late when it cannot). notBefore: never placed earlier. Missing means none. */
  due?: Epoch | null
  notBefore?: Epoch | null
  /** Rings then, on every device (core/reminders.ts); asked for by hand, or put off from there. */
  remindAt?: Epoch | null
  /** Its reminder was answered at this moment, on whichever device: until then it may ring again (`again` in the settings). */
  heard?: Epoch
  /** What it rings by is an alarm: on an iPhone one that comes through silent mode and a Focus, on a computer one that rings on until it is answered. Kept only while it has a time to ring at. */
  alarm?: boolean
  /** It rings as an iPhone gets there, or leaves there (core/place.ts). Missing or null for nowhere. */
  place?: TaskPlace | null
  /** It rang at this minute of the day before it was put off: the next one rings then. */
  ringMin?: number
  /** How often it comes back (core/repeats.ts); missing or null for once. */
  repeat?: ChoreRepeat | null
  /** How often its day was moved to a later one, for the look back over a week alone (core/record.ts). */
  putOffs?: number
  /** Up next: placed ahead of every deadline. */
  rush?: boolean
  /**
   * How much it matters, by hand (core/levels.ts). It settles what the calendar takes first of two that are due alike, and
   * moves nothing in the flow or on the desk. Missing for none, and null where one was taken off: so that is told apart
   * from a task an app that does not know of levels wrote anew.
   */
  level?: Level | null
  /** The section of its ledger it stands in (core/sections.ts). Missing for none, and null where it was taken out of one. */
  sectionId?: Id | null
  /** Missing means true: the planner may cut it into chunks of minChunkMin or more. */
  splittable?: boolean
  /** Smallest and largest chunk, minutes. Missing means the calendar setting and no cap. */
  minChunkMin?: number
  maxChunkMin?: number
  /** True keeps the entry in the flow and off the calendar, estimate or not. */
  offCalendar?: boolean
  /** Who added it, by the name they gave: somebody the ledger is shared with by a link (shared/share.ts). Missing is the person themselves. */
  by?: string
  /** What was written under it on a shared ledger's list, the oldest first (core/talk.ts). */
  talk?: Said[]
  /** Of one that was cleared or deleted: where it stood, for the day it is brought back (core/stood.ts). */
  was?: Stood
}

/** Where a task stood as it was cleared or deleted, `at`: the two it was between in the flow, null where there was none. */
export interface Stood {
  at: Epoch
  above: Id | null
  under: Id | null
  /** Its places in supersets, which one that is deleted leaves. */
  slots?: { superset: Id; at: number; slot: SupersetSlot }[]
  /** What the clerk had pinned for it, which went with it, and which events of the person's own were its. */
  pins?: CalEvent[]
  events?: Id[]
}

/** A line under a task on a shared list: by whom (missing is the person whose list it is), and on which ledger's list, since a task may be moved to another. */
export interface Said {
  id: Id
  by?: string
  text: string
  at: Epoch
  list: Id
}

/** A picture or a file on a task. Its bytes lie beside the save and on the server, under its id, which is their sha256. */
export interface FileRef {
  id: string
  name: string
  /** What kind it is, such as image/jpeg. */
  type: string
  /** In bytes. */
  size: number
  /** When it was put there. */
  at: Epoch
  /** Of a picture, in pixels. */
  w?: number
  h?: number
}

/** Where a task rings. The iPhone watches the circle by itself, `radius` metres round the point, and tells nobody where it is. */
export interface TaskPlace {
  /** As the person calls it: Home, the garden centre. */
  name: string
  lat: number
  lng: number
  radius: number
  on: 'arrive' | 'leave'
}

/** What a task waits for: another task (`on`), which brings it back once it is done; words of your own; or nothing at all. Since `at`. */
export interface Wait {
  kind: 'waiting' | 'someday'
  on?: Id
  said?: string
  /** The ledger on whose shared list somebody took it: `said` is their name, and that list says it is theirs. */
  list?: Id
  at: Epoch
}

/** A task as another app or a pasted list had it, for `entry/import`. A checklist line that begins with "[x] " is ticked. */
export interface ImportItem {
  id: Id
  title: string
  ledgerId: Id | null
  notes: string
  due: Epoch | null
  notBefore: Epoch | null
  checklist: string[]
  estimateMin: number | null
  rush: boolean
  level?: Level | null
  /** One of its ledger's, made before this in the same breath. */
  sectionId?: Id | null
  repeat?: ChoreRepeat | null
  /** When it rings, where that is said beside the due, and where. */
  remindAt?: Epoch | null
  place?: TaskPlace | null
  tags?: string[]
  createdAt?: Epoch
  /** An open task already set aside in the other app starts in Someday. */
  someday?: boolean
  /** Done there already: it comes in cleared, and pays nothing. */
  doneAt?: Epoch
}

/** A deleted entry, everything it was and when it went. Kept thirty days, then gone for good. */
export interface TrashedEntry extends Entry {
  deletedAt: Epoch
}

export interface EntryHistoryEvent {
  id: Id
  at: Epoch
  kind: 'cleared' | 'reopened'
  snapshot?: Pick<Entry, 'title' | 'ledgerId' | 'notes' | 'subtasks'>
}

// ---------------------------------------------------------------- the calendar

/** Half-open [start, end) in epoch ms. */
export interface Interval {
  start: Epoch
  end: Epoch
}

/**
 * An event on the calendar that the planner routes around and never moves. `user`: made by
 * hand; no clerk command can name it. `clerk`: placed on the user's request; a later request
 * may move or remove it, and editing it by hand makes it `user`. With `entryId` set it is a
 * pin: its minutes count toward that entry's estimate.
 */
export interface CalEvent extends Interval {
  id: Id
  title: string
  origin: 'user' | 'clerk'
  entryId: Id | null
  createdAt: Epoch
  note?: string
  /** Rings so many minutes ahead; null never, and missing as the settings have it. */
  remindMin?: number | null
  /** Bumped when the event changes: the feed's SEQUENCE, and what a merge goes by. */
  seq: number
  /**
   * It comes back: how often, `start` and `end` being its first time (calevents.ts). The days are worked out, never kept.
   * One that was changed by itself is an event of its own whose id is the series' and its day, `<id>@2027-01-04`. Null once
   * it comes back no more; missing, no app that knows of series has said anything of it. A pin has none.
   */
  repeat?: ChoreRepeat | null
  /** The zone `start` and `end` were written in, whose clock says at what time of the day it comes. */
  tz?: string
  /** The last day it may come, YYYY-MM-DD. */
  until?: string | null
  /** Days of its own on which it does not come. */
  skip?: string[] | null
}

/** One occurrence from an outside calendar (Google), read as busy time, never written back. */
export interface ExternalEvent extends Interval {
  /** `${feedId}:${uid}:${start}` so a recurring series expands to stable ids. */
  id: Id
  feedId: Id
  /** The feed's own title, or "Busy" when the feed keeps titles out of the account. */
  title: string
  allDay: boolean
  /** TRANSP:TRANSPARENT in the feed: drawn, not busy. */
  free: boolean
}

/** A subscribed outside calendar. Its address lives sealed beside the save on the machine that added it, never here. */
export interface CalFeed {
  id: Id
  label: string
  /** Keep event titles in the account (they then sync and show on the grid) or only "Busy". */
  titles: boolean
  createdAt: Epoch
  lastFetchedAt: Epoch | null
  /** Plain words when the last fetch failed; null when fine. */
  error: string | null
  /** The Macs and iPhones that read it out of the calendars they have themselves, by device id (core/feeds.ts). */
  by?: Record<Id, FeedReader>
  /** Nobody but those gives it, so it goes with the last of them. Missing for one with an address or a sign-in. */
  own?: boolean
  /** Its colour on the device it came from, as #rrggbb. */
  color?: string
}

/** A device that reads a calendar of its own: when it last said so, its name, and which of its calendars it is, by the ids it has for them. None: it reads it no more. */
export interface FeedReader {
  at: Epoch
  from?: string
  cals: string[]
}

/** A chunk the planner placed. Derived: rewritten whole on every replan, never minted, never owed. */
export interface CalBlock extends Interval {
  /** `${entryId}#${chunk}`, stable per chunk so the feed's UID survives a move. */
  id: Id
  entryId: Id
  chunk: number
  of: number
  /** Ends after the entry's due. */
  late: boolean
  /** Ends after the day the entry is for, which had no room: nobody is late for that. */
  past?: boolean
  /** Bumped by the reducer when this id's times change: the feed's SEQUENCE. */
  seq: number
  /** The entry has no estimate; it was placed at the default length. */
  assumed: boolean
  /**
   * Placed at now only because the desk is on the entry and nothing else was planned there. The
   * calendar shows it; the scheduled key and the schedule's nudge do not count it as scheduled.
   */
  pulled?: boolean
}

export interface Overflow {
  entryId: Id
  /** past-due: placed, but finishing `minutes` after the due. no-room: `minutes` found no window inside the horizon. */
  kind: 'past-due' | 'no-room'
  minutes: number
}

export interface Calendar {
  /**
   * While the desk's session sits at now only for the desk (a `pulled` block), the plan as it goes on
   * without it, made each time from its own last placements, as the plan was before the desk left it:
   * what the scheduled key and the schedule's nudge go by. Null otherwise.
   */
  unpulled?: { entryId: Id; start: Epoch; end: Epoch; late: boolean; past?: boolean }[] | null
  events: CalEvent[]
  external: ExternalEvent[]
  feeds: CalFeed[]
  blocks: CalBlock[]
  overflow: Overflow[]
  /** When the blocks were last computed; null before the first replan. */
  plannedAt: Epoch | null
  /** Mode that produced these blocks; absent on saves made before modes existed. */
  plannedMode?: PlanMode
  /** Where the last plan stopped looking, so the grid knows where the plan ends. */
  horizonEnd: Epoch | null
  /** What the last plan was made with (mode, session lengths, work schedule); a change starts the future afresh. */
  plannedWith?: string
  /** The blocked hours inside the last plan's range, absolute: derived like the blocks, so the reducer can keep the clerk out of them. */
  workTime?: Interval[]
  /** Days you changed by hand: no work on a workday, or work back on. The latest mark for a day wins, here and in a merge. */
  workMarks?: WorkMark[]
}

/** One day's work, changed by hand. `day` is YYYY-MM-DD in the calendar's zone. */
export interface WorkMark {
  day: string
  off: boolean
  at: Epoch
}

/**
 * Hours kept clear of the plan, those of a job as a rule: whoever is at work cannot do anything else then. You can still
 * work on anything at any time. Every list empty: nothing is blocked.
 */
export interface WorkSchedule {
  /** Seven lists of windows, Sunday first. */
  hours: HoursWindow[][]
  /** What becomes of the tasks that are work. An app from before 2026-12-31 has none, and planned them `inside`. */
  tasks: WorkTasks
  /** The ledgers that are work. */
  ledgerIds: Id[]
  /** No work on US federal holidays (the observed day). */
  usHolidays: boolean
}

/** around: planned like all others, outside the blocked hours. inside: planned in them, and nothing else there. off: not planned. */
export type WorkTasks = 'around' | 'inside' | 'off'

/**
 * What the clerk may ask for, after main has turned the model's words into ids. The reducer
 * re-checks every id, time and overlap before applying. No command names a user event: the
 * fence against touching what you made by hand is the type itself.
 */
export type ClerkCommand =
  | { op: 'estimate'; entryId: Id; minutes: number }
  | { op: 'due'; entryId: Id; at: Epoch | null }
  | { op: 'notBefore'; entryId: Id; at: Epoch | null }
  | { op: 'rush'; entryId: Id; on: boolean }
  | { op: 'order'; entryId: Id; place: 'first' | 'last' | 'before' | 'after'; than?: Id }
  | { op: 'split'; entryId: Id; splittable: boolean; minChunkMin?: number; maxChunkMin?: number }
  | { op: 'off'; entryId: Id; on: boolean }
  /** Place the entry at a time: a clerk pin. Refused over any user event or outside busy time. Replaces the entry's other clerk pins. */
  | { op: 'place'; entryId: Id; start: Epoch; minutes: number }
  /** Remove the clerk's pins on the entry; the planner takes over again. */
  | { op: 'unplace'; entryId: Id }
  /** A block of your time with no entry, on your request ("block Friday afternoon for dance"): a clerk event. */
  | { op: 'block'; title: string; start: Epoch; minutes: number }

/** Minutes from midnight; a window ends at or before 24 * 60. */
export interface HoursWindow {
  start: number
  end: number
}

export interface CalendarSettings {
  /** The IANA zone the hours are written in. Every machine expands the windows in this zone, so two machines agree. Empty until the first launch fills it. */
  tz: string
  /** Seven lists of windows, Sunday first. An empty list is a day off. */
  hours: HoursWindow[][]
  /** Original hours and the automatic extension, by weekday. Empty means all extensions were settled. */
  hoursBeforeBlocked?: Record<string, { before: HoursWindow[]; after: HoursWindow[] }>
  /** Padding after every placed block, minutes. */
  breakMin: number
  /** Smallest chunk, minutes (25: one tomato). */
  minChunkMin: number
  /** Days the plan covers, today counted first: 1 is this day, 2 a day ahead, 7 the week ahead. It ends at the end of the last day. */
  horizonDays: number
  /** Keep placing past a due (flagged late) rather than reporting no room. */
  spill: boolean
  /** Minutes an entry without an estimate is placed at, so nothing waits for a number. */
  defaultMin: number
  /** done: earliest due first, the flow's order after. rotate: one entry from each ledger in turn. */
  mode: PlanMode
  /** The hours nothing is planned in, and what becomes of work. */
  work: WorkSchedule
  /** A planned session's shortest and longest length, minutes. The clerk picks each entry's length between them. */
  sessionMin: number
  sessionMax: number
  /** An estimate is planned at what the last tasks of its ledger really took of theirs (`usualTimes`): twice as long where they ran to twice as long. */
  asTaken: boolean
  /** The day a week begins on, for the calendar and the record: as each device's system or region has it, or this one everywhere. */
  weekBegins: WeekBegins
}

export type WeekBegins = 'system' | 'sunday' | 'monday' | 'saturday'

export type PlanMode = 'done' | 'rotate'

export interface Subtask {
  id: Id
  text: string
  done: boolean
}

/**
 * A standing instruction to the clerk, in the user's words. Most are learned: when
 * you move an entry the clerk filed, the correction becomes a rule the clerk reads
 * before every filing. Any rule can be edited or removed in Settings.
 */
export interface HouseRule {
  id: Id
  text: string
  createdAt: Epoch
  /** The correction this rule was learned from, if it was. */
  learnedFrom?: { title: string; fromLedgerId: Id | null; toLedgerId: Id | null; /** It is about a chore: that it is one, or none, or how often. One rule for each. */ chore?: true; /** It is about that part of a task, which the clerk had filled in otherwise. */ fill?: FillKind }
}

/**
 * How often a routine comes up (MAYOR-109). day: so many days after it was last done. week: on these
 * days (0 is Sunday), every nth week. month: on this day of the month, or the last one in a shorter month,
 * every nth month. `from`: a day it came up, which says which weeks or months those are; only where n is over 1.
 */
export type ChoreRepeat =
  | { every: 'day'; n: number }
  | { every: 'week'; n: number; days: number[]; from?: string }
  | { every: 'month'; n: number; day: number; from?: string }

/**
 * A chore (MAYOR-75): one line on a plain list that rests ask from (`core/chores.ts`). It has no
 * ledger, no estimate, no time and no coins. It is done once and off the list, unless it repeats.
 */
export interface Chore {
  id: Id
  title: string
  /** null: done once. Absent only in what an app from before routines wrote (`withRoutine`). */
  repeat?: ChoreRepeat | null
  /** The day it comes onto the list, `2026-12-27`, and it stays there until it is done; null: it is on it now. */
  due?: string | null
  /** Put off: not on the list until this day. What it is for (`due`) stays, and so does what is owed of it. */
  off?: string | null
  /**
   * Missed ones add up (MAYOR-112): `due` is then the oldest of its days not done yet, each done moves it on by one, and what
   * is owed is counted from it (`choreOwed`). false: however many were missed, once makes it good. Only with a repeat, and
   * absent there in what an app from before this wrote.
   */
  adds?: boolean
  /** The clerk put it here, and set how often: what you change about that, it learns. */
  byClerk?: true
  /** What `doneAt` and `due` were before it was last done, for an undo. */
  before?: { doneAt: Epoch | null; due: string | null; off?: string } | null
  createdAt: Epoch
  /** Bumped by every change of yours, so of two devices' copies the later change wins. */
  seq: number
  /** The last time a rest asked for it; in turn, the one asked longest ago is next. */
  askedAt: Epoch | null
  doneAt: Epoch | null
  /** Taken off the list: kept a month, so a device that has not heard yet does not bring it back. */
  removedAt: Epoch | null
}

/** Leads in minutes; null is never. */
export interface ReminderSettings {
  on: boolean
  /** Before an event of the calendar begins. */
  eventMin: number | null
  /** Before the time a task is due. */
  dueMin: number | null
  /** What the day holds, said once in the morning: minutes after midnight. Also when "remind me tomorrow" rings. */
  morningMin: number | null
  /** The events of outside calendars too. */
  outside: boolean
  /** As a session the calendar planned begins. */
  plan: boolean
  /** What nobody answered rings again after so many minutes, `AGAIN_MOST` times; null for once. Tasks alone: an event is over by then. */
  again: number | null
}

export interface ChoreSettings {
  /** A rest asks for a chore. With an empty list there is nothing to ask. */
  on: boolean
  /** Which one: each in turn, shuffled, or you choose when the rest starts. */
  pick: 'order' | 'random' | 'choose'
  /** The rest asks on: once one is done, for the next, until the list is empty or the rest is over. Off: for one a rest. */
  keep: boolean
  /** Before routines: when one that was done was asked for again. Only older apps still read it. */
  again: 'day' | 'turn'
}

export type SlotTarget = { kind: 'ledger'; ledgerId: Id } | { kind: 'entry'; entryId: Id }

export interface SupersetSlot {
  id: Id
  target: SlotTarget
  minutes: number
}

/** A rotation rule: the desk cycles through slots on its own, round after round. */
export interface Superset {
  id: Id
  name: string
  slots: SupersetSlot[]
  /** 0 means keep rotating until you stand down. */
  rounds: number
  restMin: number
  roundRestMin: number
  order: 'fixed' | 'shuffle'
  /** What happens when the block's entry is cleared before the block ends. */
  onClear: 'next-in-ledger' | 'next-slot'
}

/**
 * pomodoro: one entry, focus and rest cycles (Focus To-Do).
 * blitz: the flow, top to bottom, on the same cycles: an entry cleared goes on to the next on the list, whatever its ledger.
 * superset: rotate through a superset's slots automatically.
 */
export type Mode = 'pomodoro' | 'blitz' | 'superset' | 'couch'

export interface Block {
  kind: 'focus' | 'rest' | 'leisure'
  ledgerId: Id | null
  entryId: Id | null
  /** leisure: what is being consumed. */
  leisureId?: Id | null
  /** null counts up with no end: only what an app from before 2026-12-27 began, whose blitz had no timer (`timed` in the reducer gives it one). */
  durationMs: Ms | null
  /** How long a tomato in it is, where the sitting began with another length: on another device, or before Focus was changed. */
  tomatoMs?: Ms
  slotIndex: number | null
  round: number
  label: string
  /** rest: the chore it asks for and when it asked; `id` null means you choose. `did`: the one done just before, which it asked for then. Absent when there is none. */
  chore?: { id: Id | null; at: Epoch; did?: { id: Id; at: Epoch } }
  /** rest: you said not now, so it asks for nothing more. */
  quiet?: true
}

export interface Plan {
  mode: Mode
  supersetId: Id | null
  /** pomodoro and blitz: the entry the plan is anchored on. */
  anchorEntryId: Id | null
  /** pomodoro: the ledger to stay in when the anchor entry is cleared or absent. */
  anchorLedgerId: Id | null
  round: number
  /** Index into `sequence` for supersets. */
  step: number
  /** Slot order for the current round; shuffled per round when the superset asks. */
  sequence: number[]
  /** Focus blocks finished in this plan, drives the long-rest cadence. */
  focusCount: number
  /** couch: it took a task's place in the flow, which goes on with the next task picked. */
  flow?: true
  /** blitz: down today's tasks alone, and over once those are clear. */
  today?: true
  /** couch: the entertainment being consumed. */
  leisureId?: Id | null
}

export interface Sitting {
  id: Id
  startedAt: Epoch
  endedAt: Epoch | null
  /** How long a tomato is, as you sat down. A block that begins under another focus length says its own. */
  tomatoMs: Ms
  /** Focus time from closed segments. */
  focusMs: Ms
  tomatoes: number
  /** Whole tomatoes already settled on entry-free time, separately for each ledger. */
  ledgerTomatoes?: Record<string, number>
  tokens: number
}

export interface Segment {
  id: Id
  sittingId: Id
  kind: 'focus' | 'rest' | 'leisure'
  ledgerId: Id | null
  entryId: Id | null
  /** leisure segments: the entertainment being consumed. */
  leisureId?: Id | null
  /** How long a tomato in it is, as its block says; the sitting's when it says nothing. */
  tomatoMs?: Ms
  start: Epoch
  end: Epoch | null
}

/** ready = a block is queued and waiting for you to start it (auto-start off). */
export type DeskStatus = 'idle' | 'running' | 'paused' | 'ready'

/**
 * How a moment hits the screen: the edges breathe (edges), a tsunami rolls out from the tomato across
 * every screen (ripple), one hard ring and a jolt (shockwave), a band of colour crosses the screens
 * away from the tomato (sweep), the colour rises from the bottom and drains (tide), the dark closes over
 * everything and goes back into the tomato (silence), that dark breaks into pieces (shatter), a bolt crosses in the
 * dark (lightning), a blade of flame swings over (fire), a wave curls across and breaks (water), black flame climbs
 * from the foot of the screen (shadow), another space opens and falls away (domain), or nothing.
 */
export type ImpactStyle = 'off' | 'edges' | 'ripple' | 'shockwave' | 'sweep' | 'tide' | 'silence' | 'shatter' | 'lightning' | 'fire' | 'water' | 'shadow' | 'domain'

/** The moments that hit the screen, each with a style of its own. Voice falling asleep and waking are the only ones that are not the desk's. */
export type ImpactMoment = 'switch' | 'done' | 'rest' | 'work' | 'start' | 'pause' | 'resume' | 'stop' | 'tomato' | 'asleep' | 'awake'

export interface ImpactSettings {
  styles: Record<ImpactMoment, ImpactStyle>
  /** On every display, not only the tomato's; a tsunami crosses from one to the next. */
  everyScreen: boolean
  /** The moment in words, big in the middle of the tomato's screen: Switched to, Done, Rest. */
  words: boolean
  /** Which defaults these were last looked at under (MAYOR-110). 2: a switch on the glow or the tsunami was given lightning. 3: a start, a task done and a rest that were as they came were given shadow, fire and the great wave. Once each. */
  made?: 2 | 3
}

/** The task before a rest, including its place in a superset. Rest itself is never a swap target. */
export interface RestTask {
  plan: Plan
  block: Block
}

export interface Desk {
  status: DeskStatus
  sittingId: Id | null
  plan: Plan | null
  block: Block | null
  /** When the current run of the block began; null unless running. */
  runStartedAt: Epoch | null
  /** Block time banked before the current run (pauses split runs). */
  bankMs: Ms
  /** The previous session, parked by the quick switch, its clock stopped where it was. */
  holster: HeldSession | null
  /** The entry (or couch item) the desk was on before the last swap: the other half of the quick switch when nothing is parked. */
  previous: { entryId: Id | null; ledgerId: Id | null; leisureId?: Id | null } | null
  restTask?: RestTask | null
  /**
   * The active device: the computer a person last used, and when. Only it runs the clock; sync
   * keeps the desk claimed last. Null on a save from before devices, until someone acts.
   */
  device: DeskDevice | null
  /**
   * On a computer that is not the active one: when it held a desk that was running over there.
   * Taking over carries the clock on from here as if it never stopped. Null on the active device.
   */
  heldAt: Epoch | null
  /**
   * Where the AI prompt rule put the desk: the interval its last switch began, and the prompts that led there,
   * the latest last, nothing else having moved the desk in between. An agent answering one of them is asked about
   * the task it was typed on (beforePrompt). That interval still being the open one says the desk has not moved since.
   */
  prompted?: { segmentId: Id; sent: Prompted[] }
  /**
   * Since when nobody has been at the computer running this desk, its lid closed or its screen locked, with the
   * timer left going (settings.runWhenClosed): what runs goes to its end, a rest may follow it, and the next block
   * waits (awaySince). Gone once somebody is back there, or picks the desk up elsewhere.
   */
  away?: Epoch
}

/** A prompt that switched the desk: when, the AI it went to, the task it was typed on, and whether the clock was running. */
export interface Prompted {
  at: Epoch
  app: string
  on: { entryId: Id | null; ledgerId: Id | null; leisureId: Id | null }
  running: boolean
}

/**
 * A word the desk was given, when and on which device. Without a `kind` somebody told it something: a
 * task picked, a pause, a clear. `used`: somebody did something else there, which gives that device the desk
 * as it stands. `self`: a rule there moved it (a stream's death). `away`: the device went, or found that it
 * had been gone, and its clock stopped. `still`: another device that had been given it was gone again, or was
 * given it by mistake, and it had been running on this one all along. `asked`: an AI agent told it, for that device.
 */
export interface Word {
  at: Epoch
  by: Id
  kind?: 'used' | 'self' | 'away' | 'still'
  asked?: true
  /** Of `used`: the computer it ran on was taken to be gone since then, nothing having been heard of it. */
  gone?: Epoch
  /** Of `used`: the computer the desk ran on had not heard of it, and its clock went on until then. That time counts, whatever the one that took the desk did meanwhile. */
  until?: Epoch
  /** Read off the claim of an app from before there were words, which keeps its last one only: what it had heard until then it cannot say. */
  bare?: true
}

export interface DeskDevice {
  id: Id
  /** What a person calls the computer: its host name. */
  name: string
  /** The last thing a person did there. */
  at: Epoch
  /** It was an AI agent, asked to act for this computer (the connector), and nobody has done anything there since. */
  asked?: true
  /** The timer settings that device keeps to itself (scope.ts): its blocks go by them, whoever works them out. */
  own?: Partial<TimerSettings>
  /** Which settings that were made the same on every device it keeps to itself all the same: one asked of it (`settings/order`) is changed there alone. */
  keeps?: ScopedKey[]
}

/** What a computer says of its voice (MAYOR-82), for the others in the room, which hear the same (ears.ts). */
export interface Ear {
  /** When it last said so, by its own clock and only ever later: that it listens, that it stopped, that it heard a command. */
  at: Epoch
  /** It listens for commands. */
  on: boolean
  /**
   * `stranger`: the command it heard last was in a voice it does not know. `learning`: it is being taught one, and what is
   * said is for it alone. `talking`: it is asking something out loud, and what is heard is its own voice or the answer.
   * `playing`: it rests, since something plays out of its speakers, which the others in the room hear as well.
   */
  as?: 'stranger' | 'learning' | 'talking' | 'playing'
}

export interface TokenTx {
  id: Id
  at: Epoch
  /** Positive when earned, negative when spent. */
  amount: number
  reason: 'tomato' | 'harvest' | 'leisure' | 'purchase' | 'refund'
  /** Tomatoes this record stands for: one for a tomato, the crop for a harvest. Absent on older records and on spends. */
  tomatoes?: number
  sittingId: Id
  leisureId?: Id
  entryId?: Id
  /** A purchase in the market, and a refund of one: the item bought, and its title then. */
  marketId?: Id
  marketTitle?: string
  /** A refund: the purchase it undoes. */
  refundOf?: Id
}

/**
 * The market: actions bought with coins at a price you set, with no timer (empower the next game,
 * a night off). The couch sells time by the block; the market sells a thing, at once. A purchase
 * is a `purchase` record in `tokens`; undoing one adds a `refund`, since the coin log only grows.
 */
export interface MarketItem {
  id: Id
  title: string
  /** Whole coins, one per tomato. */
  price: number
  /** What it takes or what it allows, in your words: "after a LeetCode solved in time". */
  note?: string
  /** The suggestion it was added from, if any, so that suggestion is not offered again. */
  idea?: string
  createdAt: Epoch
  archivedAt: Epoch | null
}

/**
 * Entertainment: games, shows, streams, anything with no productive value. Outside
 * the ledgers, never earns, and is bought with coins by the minute on the couch.
 */
export interface LeisureItem {
  id: Id
  title: string
  createdAt: Epoch
  archivedAt: Epoch | null
  /** Finished (leisure/clear), and not only taken off the list. */
  doneAt?: Epoch
  /** The quick drawer, as on an entry. */
  notes?: string
  next?: string
  subtasks?: Subtask[]
  files?: FileRef[]
  /** Context switch rules: cues, in your words, for when to leave this and go do something else. No logic, just the reminder. */
  cues: string[]
  /** Whether Mayorly watches a stream for these rules (the streamer dies): on, off, or, when absent, by the rules' words. */
  watch?: boolean
}

/** A session parked by the quick switch: its plan, its block with the time already spent on it, and its sitting. */
export interface HeldSession {
  sittingId: Id
  plan: Plan
  block: Block
  bankMs: Ms
  /** Only older saves can hold a rest; kept here so it can be resolved to its task. */
  restTask?: RestTask | null
}

export interface ClerkLine {
  at: Epoch
  text: string
}

export type HotkeyAction = 'plus' | 'capture' | 'grab' | 'find' | 'palette' | 'undo' | 'ask' | 'deck' | 'pause' | 'skipRest' | 'hide' | 'switch' | 'clear' | 'chore' | 'move' | 'drawer' | 'schedule' | 'scheduled' | 'gaming' | 'switchLog' | 'immersive' | 'tipsForce' | 'tips' | 'voice' | 'voiceTalk' | 'webOff' | 'eyes' | RuleHotkey

/** An auto switch rule's own hotkey, which turns it on and off from anywhere; '' is no key. */
export type RuleHotkey = 'ruleAiPrompt' | 'ruleStreamDeath' | 'ruleStreamAd' | 'ruleStreamOpen' | 'ruleStreamMute' | 'ruleLeaguePlay' | 'ruleBg3Loading'

/**
 * Tips: a click on something a key does shows that key, big, in the middle of the screen. In force
 * mode the click does nothing, so the key is the way. Each has a global hotkey to turn it off.
 */
export interface TipSettings {
  on: boolean
  force: boolean
  /** The keys you press, echoed at the foot of the screen, with a combo for keys in a row. */
  echo: boolean
  /** Every field of a form wears the letter that goes to it. */
  letters: boolean
  /** How far it is to each row, beside it: while the keys are in use, always, or never. */
  rows: 'keys' | 'always' | 'off'
  /** What a number by itself is in the deck: a tab, or how far the next j or k goes, as in Vim. */
  digits: 'tabs' | 'rows'
}

/** Which of the tasks a view of the flow has, in which order. */
export type FlowView = 'all' | 'today' | 'coming' | 'none' | 'waiting'
export type FlowOrder = 'yours' | 'level' | 'due' | 'ledger' | 'new' | 'short'
/** A view of the flow kept: what is looked at, in which order, and the words it has to hold. Told apart by its name, capitals or not. */
export interface KeptView {
  name: string
  words: string
  view: FlowView
  order: FlowOrder
}

export interface Settings {
  /** Focus length, and the tomato interval. */
  focusMin: number
  shortRestMin: number
  longRestMin: number
  longRestEvery: number
  autoStartFocus: boolean
  autoStartRest: boolean
  sound: boolean
  /** How each moment hits the screen (a task switch, a task done, a rest ending...), on this machine. */
  impact: ImpactSettings
  /** Tips for the mouse, and force mode; on this machine. */
  tips: TipSettings
  alarms: Record<AlarmKind, AlarmChoice>
  hudSide: 'right' | 'left'
  hudScale: number
  /** Text size per area, 1 is the design size: the pet's task line, the deck, the swap menu. Per machine. */
  text: { pet: number; deck: number; plus: number }
  /** Immersive, on this machine: how much of what is behind the timer its dark ground covers, 0 (none) to 1 (all). */
  immersive: { ground: number }
  /** How the phone's Ledgers tab shows the ledgers: rows, or each one as a big open book. */
  ledgerView: 'list' | 'icons'
  /** Work hours and the planner's knobs. Syncs: the zone travels with it. */
  calendar: CalendarSettings
  /** macOS: the running block's clock beside the menu bar tomato. */
  trayTimer: boolean
  hotkeys: Record<HotkeyAction, string>
  /** A global shortcut of its own for anything else that can be done or set, by its id in shared/commands.ts: a setting, a page, a ledger, a task. */
  ownKeys: Record<string, string>
  /** On a Mac, when a shortcut made of Option, or Option and Shift, answers with Control added as well: while macOS guards the keyboard and holds it back (shared/accelerator.ts), always, or never. */
  controlToo: 'guarded' | 'always' | 'never'
  /** In-app keys the user changed, by action id, up to two keys each. Missing ids use the HUD's defaults; syncs with the account. */
  keymap: Record<string, string[]>
  openAtLogin: boolean
  /** Gaming mode, on this machine: every global shortcut but the one that turns it off is let go, so a game gets those keys. The desk runs on. */
  gaming: boolean
  /** How a time of day is said on this device: as its system says it, or as 5 PM or 17:00 whatever that is (shared/clock.ts). */
  clock: 'system' | '12' | '24'
  /** Closing or locking this computer leaves the timer going, on this machine: the block in progress runs to its end. Off, it pauses. */
  runWhenClosed: boolean
  /** A word from the pet before an AI plan's week resets with a good part of it unused, on this machine (shared/usage.ts). */
  unusedNotice: boolean
  /** How much of each AI plan is used, as small bars under the pet, on this machine. */
  planBars: boolean
  /** What this computer reads of the AI plans is shown on the account's phone too. A computer's own. */
  plansOnPhone: boolean
  /** With them, the titles of the AI sessions and of the work handed on there. A computer's own, and off until somebody turns it on: a title says what somebody works on. */
  titlesOnPhone: boolean
  /** Whether a report goes out when Mayorly breaks (shared/crash.ts). A computer's own, and only a person's to say: no agent, no voice and no other device sets it. */
  crashReports: 'ask' | 'always' | 'never'
  /** One AI leads the others (shared/team.ts). A computer's own: it is that computer's programs that do the work. */
  team: TeamSettings
  /** Rules that move the desk on their own, each on or off, on this machine. */
  autoSwitch: AutoSwitchRules
  /** The triggers of a browser turned off for a while (shared/weboff.ts), on this machine: until when each is, 0 for one that goes. */
  webOff: WebOff
  /** What the AI clerk may do to the shelf on its own. Syncs. */
  clerk: ClerkSettings
  /** The market's suggested items put away, by title, so they are not offered again. Syncs. */
  marketHidden: string[]
  /** Views of the flow kept under a name (shared/flowview.ts). Syncs. */
  views: KeptView[]
  /** What a rest asks for off the chore list, and how it chooses. Syncs. */
  chores: ChoreSettings
  /** What rings, and how far ahead (core/reminders.ts). Syncs. */
  reminders: ReminderSettings
  /** Read this computer's or phone's Contacts for the calendar's birthdays (a Mac, an iPhone). A computer's own. */
  birthdays: boolean
  /** The 20-20-20 eye break, on this machine. */
  eyes: EyeSettings
  /** Commands said out loud to this computer. Always its own: only somebody at it turns its microphone on. */
  voice: VoiceSettings
  /** The device each of the youngest settings was set on (YOUNG_SETTINGS in the reducer). A machine's own. */
  setOn?: Record<string, Id>
}

/** The settings a desk runs by. */
export type TimerSettings = Pick<Settings, 'focusMin' | 'shortRestMin' | 'longRestMin' | 'longRestEvery' | 'autoStartFocus' | 'autoStartRest' | 'chores'>

/** What a device keeps to itself about its settings (scope.ts). It never leaves the device. */
export interface Here {
  /** The settings that are this device's own by its person's choice. */
  kept: ScopedKey[]
  /** The account's value of each of those that is universal from the start: what this device sends of it. */
  account: Partial<Record<ScopedKey, unknown>>
  /** What this device had of its own of each it has from the account now, for the day it is its own again. */
  own: Partial<Record<ScopedKey, unknown>>
}

/** The eye break (shared/eyes.ts): after 20 minutes at the screen it goes black for 20 seconds. */
export interface EyeSettings {
  on: boolean
  /** When the 20 minutes count: in focus blocks running here, or whenever you are at this computer, rests and the couch aside. A phone counts focus blocks. */
  when: 'focus' | 'always'
  /** Every screen of this computer goes black, or only the tomato's. */
  everyScreen: boolean
  /** One ended early with Skip: the next is 20 minutes away all the same (full), or as far as the seconds it had gave back (part); or there is no Skip and nothing ends one early (never). A phone always has its Skip, and counts it in full. */
  skipped: 'full' | 'part' | 'never'
  /** Force mode, on a computer: 20 minutes by a clock of its own while the screen is on and unlocked, then black whatever you are doing, with the computer's sound off meanwhile. `when` says nothing then. */
  force: boolean
  /** On a computer: the video being watched waits for the break to be over, whatever plays it (main/media.ts, main/restline.ts). */
  video: boolean
  /** On a computer: nothing goes black. The pet says that it is time, waits for your hands to rest, so that a game can be paused first, and counts the 20 seconds. It goes before `force`. */
  tell: boolean
}

/** Voice (shared/voice.ts, main/voice): the microphone is on, and a whole command said near it is carried out. */
/**
 * Words of the person's own that reach outside Mayorly when they are said (MAYOR-89), "ask AI" the first of them. `ask`:
 * what is said after them goes to an AI, whose answer comes up in a window of Mayorly's own. `keys`: they are all that is
 * said, and a shortcut is pressed, whichever app has it. `type`: the shortcut, and then what is said after them is typed
 * where that led, and sent with Enter.
 */
export interface VoiceTrigger {
  id: Id
  words: string
  does: 'ask' | 'keys' | 'type'
  /** The shortcut, as the hotkeys are kept; empty until one is set. */
  keys: string
  /** Which key that is by its place on the keyboard (KeyboardEvent.code), where it was pressed and not written: the Y of a German keyboard is in the place of another's Z. */
  at?: string
  /** Enter behind what was typed. */
  enter: boolean
  /** Pressed by hand, what it opens gets the cursor where that app leaves it out, as Aside does. Only said when it is not to. */
  cursor?: false
  /** One of the AIs, asked by its name (`Asker`). Never kept: the words for those are made as they are listened for. */
  to?: string
}

/**
 * One of the AIs that "ask AI" goes to (shared/ai/round.ts): `claude`, `chatgpt`, `skydive` and `gemini`, which Mayorly
 * knows how to ask, and any other app that opens with a shortcut and has a box to write in.
 */
/** Orchestrator mode, on the AI tab: the lead is told of the others and may hand them work. */
export interface TeamSettings {
  on: boolean
  lead: 'claude' | 'chatgpt'
  /** What each is for, in the person's words; empty, as it comes (`ROLE`). */
  roles: { claude: string; chatgpt: string; gemini: string }
  /** The mode: what those on `auto` go by. */
  auto: TeamAuto
  /** Who is given work, each by itself. The lead's own counts once another one leads. */
  work: { claude: WorkMode; chatgpt: WorkMode; gemini: WorkMode }
}
/**
 * `balanced`: the lead works up to its limit, and each of the others for as long as its own plan is not past its mark, the
 * share of the week that is over. `wolf`, leader lone wolf: the lead works alone for as long as its own plan is not past its
 * mark, and only once it is do the others, as they do in `balanced`. `sweatshop`: nobody rests, each works until its plan
 * has run out, whatever its mark says.
 */
export type TeamAuto = 'balanced' | 'wolf' | 'sweatshop'
/** Whether one of the team is given work: `auto`, as the mode has it (`TeamAuto`); `on`, up to its limit; `off`, not at all. */
export type WorkMode = 'auto' | 'on' | 'off'

export interface Asker {
  id: string
  /** It may be asked by itself. Off, it can still be asked by its name. */
  on: boolean
  /** What another app is called. */
  name?: string
  /** What opens it, where it answers in its own window; `at` as a trigger's. */
  keys?: string
  at?: string
}

export interface VoiceSettings {
  on: boolean
  /** "Done" asks "Clear it?" and waits for a yes. */
  askBeforeClear: boolean
  /** Says its questions and choices out loud, in the system's voice; answered over it, it stops and listens. */
  talk: boolean
  /** Says its answers out loud too. */
  speak: boolean
  /** Listens in gaming mode too. */
  gaming: boolean
  /** How sure it has to be before it acts. */
  sure: 'eager' | 'steady' | 'careful'
  /** Any wording: what is no command by the book, but may be meant for it, is read by an AI of the person's own; and in a call as well. */
  any: boolean
  anyInCalls: boolean
  /** Acts on the voices it was taught only, once it was taught one. */
  mine: boolean
  /** A command counts only after this phrase; empty, none is needed. */
  phrase: string
  /** The microphone, by the name the system gives it; empty, the system's own choice. */
  mic: string
  /** Stops while the computer runs on its battery. */
  offOnBattery: boolean
  /** Stops while another app has the microphone: a call. */
  offInCalls: boolean
  /** While another app plays something into the room, whose words nobody can tell from the person's: it rests until that stops or somebody says "wake up", or until "wake up" alone, or it listens on. */
  playing: 'rest' | 'wake' | 'listen'
  /** Keeps the screen on while a task runs and somebody was here within the hour: a dark screen locks, and a locked computer does not listen. */
  awake: boolean
  /** The person's own words, and what each does. */
  triggers: VoiceTrigger[]
  /** What answers "ask AI" where no model was picked: the quickest one, or a better one, which takes a second or two more. */
  askWith: 'quick' | 'better'
  /** Who answers, and with which model (shared/ai/plans.ts, `pickOf`): `claude:sonnet`, `chatgpt:gpt-6.3-astra`, `keys:grok-4.7`. Empty: one of `askers`, and a key answers only where none of them can. */
  askModel: string
  /** The person's AIs, the first to be asked in front. The clerk goes by them too (shared/ai/service.ts). */
  askers: Asker[]
  /** Always the first of them that can, or by turns, the one with the most to use up most often. */
  askBy: 'order' | 'turns'
  /** That may look things up on the web, where whoever answers can. */
  askWeb: boolean
  /** A picture of the screen goes along with every question: of the one in use, or of the main one. */
  askScreen: 'off' | 'active' | 'main'
  /** Where it comes up: a line to write in that grows with the answer, or a panel down the side of the screen (`side`, until that was no longer how it starts). */
  askPlace: 'window' | 'panel'
  /** Takes out what this computer itself plays, so a stream cannot give it commands. Null: where that asks for nothing, so not on a Mac, where macOS has a question of its own for it. */
  ownSound: boolean | null
}

/**
 * The built-in auto switch rules. aiPrompt: a prompt you type an AI (Claude Code, Gemini CLI, Codex,
 * or ChatGPT, Claude or Gemini in its app or a browser) is Alt+Q, onto your recent task while it thinks; never during a rest
 * or from an idle desk, never for a scheduled or automatic prompt. streamDeath: on a task whose
 * context switch rule says the streamer dies, a League streamer's death seen in the stream's own
 * video is Alt+Q; never your own game, never during a rest (shared/streamdeath.ts). streamMute: that
 * switch also mutes the stream, and coming back to its task unmutes it. streamOpen: a live stream page
 * brought to the front while the desk is on another task switches to the task that watches streams.
 * streamAd: an ad break starting on the stream that task watches is Alt+Q too (and mutes it with
 * streamMute), once per break. leaguePlay: a League match of your own starting on this computer puts
 * the task named League on the desk, and while it runs an AI prompt or a stream brought to the front
 * leaves it there (shared/leagueplay.ts). bg3Loading: on Windows, a Baldur's Gate 3 loading screen
 * while the desk is on the task named Baldur's Gate 3 is Alt+Q, once per loading screen, known by the
 * game all but stopping its use of the graphics card, which Windows reports as it does for Task
 * Manager; nothing on the screen is read (shared/gameload.ts, main/gamewatch.ts, main/game-watch.ps1).
 */
/** What can move the desk from a browser: a prompt to an AI on a page, and the stream rules. */
export type WebTrigger = 'ai' | 'streamDeath' | 'streamAd' | 'streamOpen' | 'streamMute'
export type WebOff = Record<WebTrigger, Epoch>

export interface AutoSwitchRules {
  aiPrompt: boolean
  streamDeath: boolean
  streamMute: boolean
  streamOpen: boolean
  streamAd: boolean
  leaguePlay: boolean
  bg3Loading: boolean
}

/** What the clerk does with an instruction of that kind: do it (with Undo), ask first, or never. */
export type ClerkAllow = 'auto' | 'ask' | 'never'

/** What the clerk can fill in of a new task beside its ledger: how much it matters, the heading it stands under, the person's own tags, how long it takes, its steps. */
export type FillKind = 'level' | 'section' | 'tags' | 'estimate' | 'steps'

export interface ClerkSettings {
  /** Per kind of instruction typed into Alt+N: settings (work hours, days off, sessions) and recipes (daily entries, shortcuts). */
  allow: { settings: ClerkAllow; recipes: ClerkAllow }
  /** Start a ledger for a line no ledger fits, when it is sure enough and the shelf has room. */
  createLedgers: boolean
  /** Fold a ledger the clerk started into another that covers the same ground. Hand-written ledgers are never touched. */
  consolidate: boolean
  /** How sure it must be, 0.5 to 0.99, for either; null takes the level tuned by trial for its model. */
  minConfidence: number | null
  /** Fill in what a new task's line leaves out, of what `fills` says. What the line says itself always stands. */
  fill: boolean
  fills: Record<FillKind, boolean>
}

export type AlarmKind = 'work' | 'rest'
export type AlarmTone = 'classic' | 'bell' | 'chime' | 'pulse' | 'gentle' | 'silent' | 'custom'
export interface AlarmChoice {
  tone: AlarmTone
  customId?: string
  customName?: string
}

export interface MayorlyState {
  schema: 1
  ledgers: Ledger[]
  entries: Entry[]
  supersets: Superset[]
  sittings: Sitting[]
  segments: Segment[]
  tokens: TokenTx[]
  clerkLog: ClerkLine[]
  houseRules: HouseRule[]
  leisure: LeisureItem[]
  /** The market: actions for sale, priced in coins. */
  market: MarketItem[]
  /** Deleted entries, restorable for thirty days. */
  trash: TrashedEntry[]
  desk: Desk
  settings: Settings
  /** The account's value of each setting that starts as a device's own and was made universal (scope.ts). Syncs. */
  common?: Partial<Record<ScopedKey, unknown>>
  /** What this device keeps to itself about its settings. Never sent (accountCopy). */
  here?: Here
  calendar: Calendar
  /** Things the clerk does on its own, set up by asking it in plain words. Syncs. */
  recipes: Recipe[]
  /** The chore list rests ask from, those taken off it lately included (`choresOf`). Syncs. */
  chores: Chore[]
  /** Changes to one computer's own settings asked for from outside it (the connector). Each computer carries one out once, as it arrives. */
  deviceOrders: DeviceOrder[]
  /** The words the desk was given, oldest first, the last WORD_CAP. Two copies tell by them which has the desk as it is, and for how long each one's clock was timing it (handover.ts). */
  words?: Word[]
  /** Which computers listen for commands, and when each heard one last. Syncs. */
  ears?: Record<Id, Ear>
  /** The last push of each device that is in this document, by the name it syncs under: how a push whose answer was lost is known to have arrived (sync-client.ts). */
  pushes?: Record<string, string>
  /** Birthdays from Contacts: each Mac's or iPhone's own list, by its device id (`core/birthdays.ts`). Syncs. */
  birthdays: Record<string, BirthdayBook>
}

/**
 * A birthday read from a device's Contacts: the name on the card and the day, never the year.
 * `month` and `day` for one kept in the Gregorian calendar, every year; else `dates` (YYYY-MM-DD),
 * the days one kept in another calendar (a lunar birthday) falls on, worked out by the device that
 * read it from last year to the year after next.
 */
export interface Birthday {
  name: string
  month?: number
  day?: number
  dates?: string[]
}

/** One device's reading of its Contacts: when it was stamped, the device's name, and the birthdays (none once it stopped). */
export interface BirthdayBook {
  at: Epoch
  from?: string
  people: Birthday[]
}

/**
 * A computer's own settings (DEVICE_SETTINGS) never come from a sync, so the connector cannot just
 * write them. It leaves an order instead: the patch, and the computer it is for (null: every one).
 * A computer applies an order the first time a synced document brings it, never again.
 */
export interface DeviceOrder {
  id: Id
  at: Epoch
  device: Id | null
  /** Only what changes; nested groups are merged, not replaced. */
  patch: DeepPartial<Settings>
}

export type DeepPartial<T> = T extends unknown[] ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T

/**
 * A standing order: when it fires, the line is captured as if typed into Alt+N, `{date}` in
 * it becoming the day's month and day (the year too when that title is already taken). Each
 * day's run makes the entry `recipe:<id>:<day>`, so two computers running it make one entry.
 */
export interface Recipe {
  id: Id
  /** What it does, in plain words. */
  name: string
  when: RecipeWhen
  /** The line, with an optional ledger prefix: "PRO: REPORT {date}". */
  line: string
  estimateMin: number | null
  /** On a key: put the entry on the desk too. */
  start: boolean
  enabled: boolean
  createdAt: Epoch
  /** The notes and the checklist each entry it makes begins with. */
  notes?: string
  steps?: string[]
}

/**
 * daily: at a time of day; `workdays` follows the work schedule, or Monday to Friday without one. repeat: on any other days,
 * by the rule a task and an event repeat by, holidays too; `from` is the first it may be, which every other week and the
 * like count from. An app that does not know it leaves it alone. key: a global hotkey, on demand.
 */
export type RecipeWhen =
  | { kind: 'daily'; days: 'workdays' | 'weekdays' | 'everyday'; at: number; holidays: boolean }
  | { kind: 'repeat'; repeat: ChoreRepeat; from: string; at: number }
  | { kind: 'key'; key: string }

export type HudEvent =
  /** A tomato ripened. On an entry it is banked there (coins 0) until the entry is cleared; ledger time pays as it goes. */
  | { type: 'tomato'; at: Epoch; n: number; tokens: number; entryId: Id | null }
  /** An entry was cleared and its tomatoes paid out. */
  | { type: 'harvest'; at: Epoch; entryId: Id; title: string; tomatoes: number; tokens: number }
  /** A block on the couch completed and its coin was taken: the HUD shows the balance going down. */
  | { type: 'spend'; at: Epoch; tokens: number; leisureId: Id | null; marketId?: Id }
  /** A purchase undone: its coins came back. */
  | { type: 'refund'; at: Epoch; tokens: number; marketId: Id | null }
  | { type: 'block'; at: Epoch; block: Block; started: boolean }
  | { type: 'swap'; at: Epoch; ledgerId: Id | null; entryId: Id | null }
  | { type: 'cleared'; at: Epoch; entryId: Id | null; title: string; leisureId?: Id }
  | { type: 'sitting-end'; at: Epoch; reason: 'stood' | 'complete' | 'flow-clear'; /** It ran down today's tasks. */ today?: true; focusMs: Ms; tomatoes: number; tokens: number }
  | { type: 'notice'; at: Epoch; text: string }
  /** A chore was done, on this device. */
  | { type: 'chore'; at: Epoch; id: Id; title: string }
  /** The quick switch: now on `label`, the other session parked. */
  | { type: 'switch'; at: Epoch; label: string; parked: string | null }
  /** You corrected or confirmed a filing; the clerk may ask why, and the answer goes into the rule. */
  | { type: 'clerk-wonders'; at: Epoch; entryId: Id; ruleId: Id | null; title: string; ledgerId: Id | null; fromLedgerId: Id | null; reason: 'moved' | 'confirmed' }

/** Everything impure the reducer needs, passed in so the core stays deterministic. */
export interface Ctx {
  now: Epoch
  newId: () => Id
  random: () => number
  /** This computer's id, so the desk knows whether it is the active device. */
  device: Id
}
