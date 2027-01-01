import { LEDGER_THEMES, type DeepPartial, type DeviceOrder, type CalBlock, type CalendarSettings, type ClerkSettings, type CalEvent, type CalFeed, type ClerkCommand, type Wait, type Epoch, type ExternalEvent, type HoursWindow, type Interval, type LedgerTheme, type Overflow, type Calendar, type ClerkAllow, type Recipe, type RecipeWhen, type ImpactMoment, type ImpactSettings, type ImpactStyle, type Asker, type VoiceTrigger } from './model'
import { normalize, plan, subtract, type Placement, type PlanResult, type PlanTask } from './schedule'
import { blockedBack, blockedNow, cleanHoursBeforeBlocked } from './blocked'
import { ASKERS, DEFAULT_SETTINGS, hotkeysOf, teamOf } from './seed'
import { deriveCode, prefixClerk, type Clerk, type Fill, type Filing } from './clerk'
import type {
  Birthday, Block, Chore, ChoreRepeat, ChoreSettings, Ctx, Ear, Entry, FileRef, FillKind, GlyphName, HeldSession, HudEvent, Id, ImportItem, Ledger, LeisureItem, Level, MayorlyState, Mode, Plan, Section, Settings, Superset, TokenTx, TrashedEntry, VoiceSettings, WebOff, WebTrigger,
} from './model'
import { advance, entrySpentMs, firstBlock, firstOpenInLedger, focusForSlot, initialPlan, leisureBlock, nextInFlow, nextOfFlow, openFlow, type DeployOpts } from './planner'
import { CLERK_LOG_CAP, LEDGER_CAP, COUCH_COINS_PER_TOMATO, PROMPTS_KEPT, SLEEP_GAP_MS, tokensForTomato, WORD_CAP } from './rules'
import { migrate } from './seed'
import { deskWinner, mergeStates, replaceState, yielded, type SyncBase } from './merge'
import { accountCopy, commonSettings, DEVICE_SETTINGS, forgetOwn, groupOf, isGroup, joined, keptBy, ownPart, ownSays, patchWithout, rescoped, sayCommon, SCOPES, scopeOf, settingOf, settleHere, timersOf, withSetting, withOwn, YOUNG_SETTINGS, type Scope, type ScopedKey } from './scope'
import { awaySince, giveClaim, giveStop, giveWord, heldRun, isPhone, knownEnd, leftAt, meet, overlaps, stopsAt, toldOf, unheld, without, wordsOf } from './handover'
import { sanitiseAlarms } from './alarms'
import { couchCharges, couchCoin, harvestedTomatoes, housed, ledgerCoin, ledgerKey, ledgerPays, ledgerTomatoes, settleHarvests, unharvestedTomatoes, wholeTomatoes } from './accounting'
import { changeEvents, daysOf, dropEvents, eventsIn, leadOf, newEvent, putEvent, validSpan, withSeries, type EventPatch, type Reach } from './calevents'
import { completionHistory } from './history'
import { carry, everOn } from './logindex'
import { readBirthdays } from './birthdays'
import { mergeEars, tellEar } from './ears'
import { brief, cut, saidLike } from './format'
import { sameValue } from './same'
import { addDays, askedChore, CHORE_FORGET_MS, choreDay, choreDue, choreFinish, choreFor, choreId, choreNamed, choreOver, CHORES_CAP, choreSet, choresOf, choreTitle, choreToday, cleanChores, cleanDay, cleanRepeat, seeksChore, withRoutine } from './chores'
import { choreLine, repeatText } from './chorewords'
import { cleanReminders } from './reminders-settings'
import { cleanViews } from './keptviews'
import { cleanBy, saidLine, TALK_MOST, talkBack } from './talk'
import { movedAlong, reminderLine, ringable } from './reminders'
import { asWritten, cleanAsIs, stillThere } from './aswritten'
import { asMeant } from './lineparts'
import { firstFrom, movedOn, nextDays, nextRound, repeatLine, repeatSet, seriesOfTask, untouchedNext } from './repeats'
import { dayAt, dayOfDue, epochOf, levelIn, onItsDay, putOffTo, readLine, whenLine } from './when'
import { wallClock } from './zone'
import { dayMeant } from './day'
import { usualTimes } from './record'
import { NOTES_MAX, cleanTags, cleanWait, released, tagsIn, waitsInRound } from './facts'
import { cleanLevel } from './levels'
import { cleanFills, corrected, CORRECTS_MS, fillFor, fillRule, fillsNow, unfilled } from './fill'
import { cleanPlace } from './place'
import { cleanSections, foldedSections, movedSection, rankBack, sectionIn, sectionName, sectionRefused, sectionsBack, withSection } from './sections'
import { cleanReaders, FEEDS_CAP, isGiven, withReaders } from './feeds'
import { cleanFileName, cleanFiles, filesBack, withFiles } from './files'
import { forgetStood, stands, standsAgain, stoodBack, stoodOf } from './stood'

/** The settings with what `patch` changed of the young ones marked as this device's. */
function setHere(settings: Settings, patch: object, device: Id | undefined): Settings {
  const young = YOUNG_SETTINGS.filter((k) => k in patch)
  return young.length && device ? { ...settings, setOn: { ...settings.setOn, ...Object.fromEntries(young.map((k) => [k, device])) } } : settings
}

/**
 * A launch, after an app that did not know whose a setting is: one made universal elsewhere meanwhile holds here from
 * now on, and what another device set of the young ones goes back to how it starts, but for one the account has for all.
 */
export function ownSettings(s: MayorlyState, device: Id): MayorlyState {
  const now = joined(s)
  const others = YOUNG_SETTINGS.filter((y) => s.settings.setOn?.[y] !== device)
  const shared = (Object.keys(SCOPES) as ScopedKey[]).filter((k) => others.some((y) => y === groupOf(k)) && scopeOf(now, k) === 'universal')
  const fresh = { ...now.settings, ...Object.fromEntries(others.map((y) => [y, DEFAULT_SETTINGS[y]])) }
  const next = cleanSettings({ ...now, settings: shared.reduce((x, k) => withSetting(x, k, settingOf(now.settings, k)), fresh) })
  return sameValue(next.settings, s.settings) ? s : next
}

export type Action =
  /**
   * `filing` is the AI clerk's answer, when there is one; the reducer checks it and otherwise files by prefix.
   * `start` puts the new entry on the desk at once: a focus block swaps to it with the clock where it is
   * (and comes off hold), anything else deploys a pomodoro on it.
   */
  | { type: 'entry/capture'; text: string; filing?: Filing; start?: boolean; /** The day it is for where the line says none: written in today's list. */ day?: string; /** What it is about: the page or the app it was found in, with the address. */ notes?: string; /** Pictures and files that came with the line. */ files?: FileRef[]; /** Words of it that are meant as they are written, whatever they could be read as (aswritten.ts). */ asIs?: string[] }
  /** `by`: who added it, where that is somebody the ledger is shared with; `id`: given with it, so that the same line sent twice is one entry. */
  | { type: 'entry/add'; title: string; ledgerId: Id | null; estimateMin: number | null; id?: Id; by?: string; level?: Level | null; /** One of that ledger's. */ sectionId?: Id | null }
  /** The quick drawer: notes, a checklist and context switch rules (cues), the same under an entry and a couch item. */
  | { type: 'entry/note'; id: Id; text: string }
  /** Where you left off on it, or what comes next: a line; empty takes it away. */
  | { type: 'entry/next'; id: Id; text: string }
  /** A line under a task on its ledger's shared list: a guest's by their name, else the person's own. */
  | { type: 'entry/say'; id: Id; text: string; sayId?: Id; by?: string; /** When it was said, and on which list, for one that is put back. */ at?: Epoch; list?: Id }
  | { type: 'entry/unsay'; id: Id; sayId: Id }
  /** A picture or a file on an entry or a couch item: what it is called and the id of its bytes, which are kept elsewhere (core/files.ts). `to`: back at this place. */
  | { type: 'task/file-add'; id: Id; file: FileRef; to?: number }
  | { type: 'task/file-remove'; id: Id; fileId: string }
  | { type: 'task/file-rename'; id: Id; fileId: string; name: string }
  /** A copy right under it: the same words, days, notes, rules and checklist, unticked, with no time or coins on it. */
  | { type: 'entry/duplicate'; id: Id }
  /** `subId`: a line put back is the line it was. */
  | { type: 'entry/subtask-add'; id: Id; text: string; done?: boolean; subId?: Id }
  | { type: 'entry/subtask-edit'; id: Id; subId: Id; text: string }
  | { type: 'entry/subtask-toggle'; id: Id; subId: Id }
  | { type: 'entry/subtask-delete'; id: Id; subId: Id }
  /** To this place in the checklist. */
  | { type: 'entry/subtask-move'; id: Id; subId: Id; to: number }
  /** A step that grew: a task of its own, right under this one and in its ledger. */
  | { type: 'entry/subtask-promote'; id: Id; subId: Id }
  | { type: 'entry/cue-add'; id: Id; text: string }
  | { type: 'entry/cue-edit'; id: Id; index: number; text: string }
  | { type: 'entry/cue-delete'; id: Id; index: number }
  /** Watch a stream for this task's rules, or not; null goes back to its rules' words. */
  | { type: 'entry/watch'; id: Id; watch: boolean | null }
  /** The clerk filed an existing entry (a tray sweep): ledger, an estimate if it had none, its log line, and the day its words say where no reader here could make one out. */
  | { type: 'entry/file'; id: Id; ledgerId: Id | null; estimateMin: number | null; log: string; model?: string; confidence?: 'sure' | 'unsure'; sessionMin?: number | null; due?: Epoch | null; notBefore?: Epoch | null; fill?: Fill }
  /** What the clerk made of the rest of a task that was put into its ledger by hand. */
  | { type: 'entry/fill'; id: Id; fill: Fill; log: string }
  /** What the clerk filled in of a task, taken off again; what somebody changed since stays. */
  | { type: 'entry/unfill'; id: Id }
  /** You looked at an unsure filing and left it: the question mark goes, no rule is learned. */
  | { type: 'entry/confirm'; id: Id }
  | { type: 'rule/add'; text: string }
  | { type: 'rule/update'; id: Id; text: string }
  | { type: 'rule/delete'; id: Id }
  /** The chore list (`core/chores.ts`): each rest asks for one. Done once, unless it has a `repeat`; `due`: the day it comes onto the list, else now, or a routine's first. */
  | { type: 'chore/add'; title: string; repeat?: ChoreRepeat | null; due?: string | null; adds?: boolean }
  /**
   * `due`: the day it is for from here on, whatever was owed; with a `repeat` that one's first, which the repeat finds without it.
   * `off`: not on the list until this day, still owed for the day it was for. `adds`: whether missed ones add up.
   */
  | { type: 'chore/update'; id: Id; title?: string; repeat?: ChoreRepeat | null; due?: string | null; off?: string | null; adds?: boolean }
  | { type: 'chore/remove'; id: Id }
  /** One taken off by mistake is back where it was, with when it was last done. */
  | { type: 'chore/restore'; id: Id }
  /** Did it (`done` false: not after all). On the rest that asked for it, that is its answer. */
  /** `at`: when it had been done before somebody said by mistake that it was done now; that is no news. */
  | { type: 'chore/done'; id: Id; done?: boolean; at?: Epoch }
  /** This rest asks for `id`, or for the next in line. */
  | { type: 'chore/another'; id?: Id }
  /** Not now: this rest asks for nothing more. */
  | { type: 'chore/later' }
  /** It is no chore: an entry in this ledger, or in the tray. */
  | { type: 'chore/toEntry'; id: Id; ledgerId: Id | null }
  | { type: 'recipe/add'; recipe: Recipe }
  | { type: 'recipe/update'; id: Id; patch: Partial<Omit<Recipe, 'id' | 'createdAt'>> }
  | { type: 'recipe/remove'; id: Id }
  /** One day's run (YYYY-MM-DD in the calendar's zone): the entry is made once, here or on any computer; `start` puts it on the desk. */
  | { type: 'recipe/run'; id: Id; day: string; start?: boolean }
  /** Your answer to the clerk's question: appended to the rule it learned, or a new rule when it only confirmed. */
  | { type: 'rule/explain'; entryId: Id; ruleId: Id | null; text: string }
  | { type: 'entry/update'; id: Id; patch: EntryPatch }
  /** The same done to many at once, in the order given: a patch, cleared, deleted, on the couch list, or put off to a day (YYYY-MM-DD), a due that falls before it going along. */
  | { type: 'entry/batch'; ids: Id[]; patch?: EntryPatch; to?: 'clear' | 'delete' | 'couch' | { day: string } }
  /** Tasks from somewhere else, made here with their own ids, so a second copy of the same file makes none twice. */
  | { type: 'entry/import'; items: ImportItem[] }
  /** The calendar. Events are the user's (or the clerk's pins); the planner routes around them and never moves one. */
  /** `repeat`: it comes back, from its own day on or the first after it that is one of its days, up to the day `until`, or so many `times` (calevents.ts). */
  | { type: 'calendar/event-add'; title: string; start: Epoch; end: Epoch; entryId?: Id | null; note?: string; origin?: 'user' | 'clerk'; remindMin?: number | null; repeat?: ChoreRepeat | null; until?: string | null; times?: number }
  /** `id` is an event's, or that of a series on one of its days, `<id>@2027-01-04`: then only that one is changed, or with `scope` it and what comes after it, or all of them. */
  | { type: 'calendar/event-update'; id: Id; scope?: Reach; patch: EventPatch }
  /** `bare`: only what is kept under this very id, so one of a series that was changed is as the series has it again. For undo. */
  | { type: 'calendar/event-delete'; id: Id; scope?: Reach; bare?: boolean }
  /** An event as it was, under its own id: undo of what was done to a series or to one of it. */
  | { type: 'calendar/event-put'; event: Partial<CalEvent> & { id: Id } }
  /** Copy a planned block into a user event on its entry: a pin the planner will keep. */
  /** Pins the block where it is, or at `start` to `end` when given (a drag). */
  | { type: 'calendar/pin'; blockId: Id; start?: Epoch; end?: Epoch }
  /** Outside calendars: a feed and what was last read from it. The address stays on the machine. */
  /** `by`: a device read it out of a calendar of its own, and only such readings give it. */
  | { type: 'calendar/feed-add'; id: Id; label: string; titles: boolean; by?: CalFeed['by']; color?: string }
  /** `by`: what these devices say now; the others' word stays as it is. */
  | { type: 'calendar/feed-update'; id: Id; patch: Partial<Pick<CalFeed, 'label' | 'titles' | 'by' | 'own'>> }
  | { type: 'calendar/feed-remove'; id: Id }
  | { type: 'calendar/external'; feedId: Id; events: ExternalEvent[]; fetchedAt: Epoch; error: string | null }
  /** The planner runs: work hours as absolute windows (expanded outside core, in the calendar's zone) and where to stop. */
  /** `work`: your job's hours inside the range, absolute; only work-ledger entries are planned there, and nothing else. */
  | { type: 'schedule/replan'; windows: Interval[]; horizonEnd: Epoch; work?: Interval[] }
  /** No work on this day (YYYY-MM-DD in the calendar's zone), or work back on. */
  | { type: 'calendar/work-day'; day: string; off: boolean }
  /**
   * What this device read from its Contacts, replacing its own list of birthdays; an empty list takes
   * them back out (turned off, or Contacts refused). `from`: the device's name, for Settings. Never
   * touches the planner: birthdays are not busy time.
   */
  | { type: 'birthdays/read'; people: Birthday[]; from?: string }
  /** The clerk's proposal, resolved to ids by main. Each command is checked and applied on its own; a bad one is skipped and counted. */
  | { type: 'schedule/apply'; commands: ClerkCommand[]; log: string; model?: string }
  | { type: 'entry/complete'; id: Id }
  | { type: 'entry/reopen'; id: Id }
  /** One that comes back, not this time: it is on its next day, as if it had been cleared, with nothing in the history. */
  | { type: 'entry/skip'; id: Id }
  /** Back from the trash: into the flow's end, into its ledger if that still exists, with its tomatoes. */
  | { type: 'entry/restore'; id: Id }
  /** Out of the trash for good. */
  /** Gone for good; or, with `back`, in the trash again as it was: undo of that. */
  | { type: 'trash/drop'; id: Id; back?: TrashedEntry }
  | { type: 'trash/empty' }
  | { type: 'entry/delete'; id: Id }
  | { type: 'entry/move'; id: Id; toIndex: number }
  | { type: 'ledger/create'; /** Its own id, for one whose entries come in the same breath. */ id?: Id; name: string; code?: string; criterion: string; glyph: GlyphName; pays?: boolean; theme?: LedgerTheme; byClerk?: boolean; log?: string }
  /** The clerk folds a ledger it started into another; everything on it moves there. `asked`: the person said so, and it may be one of theirs. */
  | { type: 'ledger/merge'; from: Id; into: Id; log?: string; asked?: boolean }
  | { type: 'ledger/update'; id: Id; patch: Partial<Pick<Ledger, 'name' | 'code' | 'criterion' | 'glyph' | 'pays' | 'theme'>> & { /** Minutes of focus a week; null for none. */ aimMin?: number | null; /** All of them at once, in their order, each with the id it has: for an undo, and for whoever writes the whole list. Tasks under one that is not in it stand under none. */ sections?: Section[] } }
  /** A heading inside a ledger (sections.ts): last, or at the place `to`. One of that name is there already, or no room for another: nothing. `id` and `entries`: one that is put back, as what it was and with the tasks that stood in it. */
  | { type: 'section/add'; ledgerId: Id; name: string; to?: number; id?: Id; entries?: Id[] }
  /** Its new name; one another section of the ledger has is refused (`sectionRefused` says why). */
  | { type: 'section/rename'; ledgerId: Id; id: Id; name: string }
  /** To this place among the ledger's sections. */
  | { type: 'section/move'; ledgerId: Id; id: Id; to: number }
  /** The heading goes; its tasks stay in the ledger, with no section. */
  | { type: 'section/remove'; ledgerId: Id; id: Id }
  | { type: 'ledger/delete'; id: Id }
  | { type: 'superset/save'; superset: Superset }
  | { type: 'superset/delete'; id: Id }
  | { type: 'desk/deploy'; mode: Mode; supersetId?: Id | null; entryId?: Id | null; ledgerId?: Id | null; leisureId?: Id | null; /** blitz: today's tasks alone. */ today?: boolean }
  | { type: 'leisure/add'; title: string }
  | { type: 'leisure/update'; id: Id; patch: { title?: string } }
  | { type: 'leisure/delete'; id: Id }
  /** Done with a couch item (the show watched, the game finished): off the list, and the desk goes back to the task before it. */
  | { type: 'leisure/clear'; id: Id }
  /** Back on the list, taken off by mistake or by a word misheard. */
  | { type: 'leisure/restore'; id: Id }
  /** The market: an action for sale at a price in coins; buying it takes them at once. */
  | { type: 'market/add'; title: string; price: number; note?: string; idea?: string }
  | { type: 'market/update'; id: Id; patch: { title?: string; price?: number; note?: string } }
  | { type: 'market/delete'; id: Id }
  /** A removed item back on sale, as it was. */
  | { type: 'market/restore'; id: Id }
  | { type: 'market/buy'; id: Id }
  /** Undo a purchase made in the last MARKET_UNDO_MS: a refund record, since the coin log only grows. */
  | { type: 'market/undo'; txId?: Id; txIds?: Id[] }
  /**
   * The quick switch: park the current session with its clock where it is and pick up the parked one where it was.
   * `prompt`: made by the AI prompt rule, as you sent this AI a prompt (shared/aiswitch.ts).
   */
  | { type: 'desk/switch'; prompt?: string }
  /** The clerk says a tray entry is entertainment: it becomes a couch item and leaves the flow. */
  | { type: 'entry/toLeisure'; id: Id; log?: string; start?: boolean }
  /** The clerk read a tray entry as something at a set time: it becomes an event of yours, and the entry waits in the trash. */
  | { type: 'entry/toEvent'; id: Id; start: Epoch; end: Epoch; title?: string; log?: string }
  /** An entry nobody has worked on is a chore: it goes on the chore list. Without how often, the line says it (`choreLine`). `byClerk`: the clerk read it so. */
  | { type: 'entry/toChore'; id: Id; title?: string; repeat?: ChoreRepeat | null; due?: string | null; adds?: boolean; byClerk?: boolean; log?: string }
  | { type: 'desk/pause'; at?: number }
  | { type: 'desk/resume' }
  | { type: 'desk/skip' }
  /** Leave only a rest, returning to its task with a fresh running block. */
  /** Out of a rest, back to its task. `cut`: a rest that is taken back: the block it cut short goes on, this long and with so much of it spent. */
  | { type: 'desk/skipRest'; cut?: { durationMs: number | null; spentMs: number } }
  /** A rest that was left by mistake goes on, `spentMs` into it, before the task on the desk now (undo, by voice). */
  | { type: 'desk/rest'; block: Block; spentMs: number }
  | { type: 'desk/standDown' }
  | { type: 'desk/swap'; entryId?: Id | null; ledgerId?: Id | null }
  /** A final Plus menu choice, applied once when the menu closes against the current desk. */
  | { type: 'desk/select'; entryId?: Id | null; ledgerId?: Id | null; leisureId?: Id | null; mode?: Mode; supersetId?: Id | null }
  | { type: 'desk/tick' }
  /**
   * The computer running the desk closes, or its screen locks, at `at`: the desk pauses there, or with
   * settings.runWhenClosed runs on to the end of its block. `on`: it runs on whatever the setting says, for a
   * desk an AI agent starts on a computer nobody is at.
   */
  | { type: 'desk/leave'; at: Epoch; on?: boolean }
  /** Somebody is at this computer again: a desk left going is brought up to now, and goes on as usual from here. */
  | { type: 'desk/back' }
  /** This computer's voice listens now, or no longer, or it heard a command: said to the others in the room (ears.ts). */
  | { type: 'voice/ear'; on: boolean; as?: Ear['as'] }
  /**
   * A person did something on this computer: it becomes the active device. Sent ahead of every user action.
   * `asked`: an AI agent did, for this computer.
   */
  | { type: 'desk/claim'; name: string; asked?: boolean }
  | { type: 'settings/update'; patch: Partial<Settings> }
  /** A setting made Universal, or this device's own (scope.ts). `back`: what the account has again, for one changed here just now (rescoped). */
  | { type: 'settings/scope'; key: ScopedKey; scope: Scope; back?: { to?: unknown } }
  /** From outside the computer (the connector): its own settings, changed at its next sync. `device` null is every computer. */
  | { type: 'settings/order'; device: Id | null; patch: DeepPartial<Settings> }
  /**
   * The account's state arrived from the sync server and replaces this copy, or is merged with it.
   * `agent`: the name of the AI agent that wrote it last, through the connector. `computer`: this device
   * is one, so a desk an agent left running here while it was off or asleep stops at the end of its
   * block; a phone, locked through most of every block, runs on. `base`: the document the two last matched on.
   */
  | { type: 'sync/replace'; state: unknown; agent?: string; computer?: boolean }
  | { type: 'sync/merge'; state: unknown; syncedAt: number | null; base?: SyncBase | null; agent?: string; computer?: boolean }

/** What of an entry is changed by hand. */
export type EntryPatch = Partial<Pick<Entry, 'title' | 'ledgerId' | 'estimateMin' | 'due' | 'notBefore' | 'rush' | 'level' | 'sectionId' | 'splittable' | 'minChunkMin' | 'maxChunkMin' | 'offCalendar' | 'tags' | 'remindAt' | 'heard' | 'repeat' | 'alarm' | 'place'>> & { /** What it waits for; null and it is in the flow again. */ wait?: Wait | null }
/** So many at once: a list longer than this is a file, and comes in pieces. */
export const BATCH_MAX = 1000
/** The most a ledger's aim for a week can be, minutes. */
const AIM_MOST = 100 * 60
/** So many tasks a file may bring in at once. */
export const IMPORT_MAX = 5000

export interface Result {
  state: MayorlyState
  events: HudEvent[]
}

/** Another copy's entry, with who added it as it should be: nobody can take that off, so where it is missing an app that does not know of it left it out. */
function withBy<T extends Entry>(theirs: T, mine: string | undefined): T {
  const by = cleanBy(theirs.by) || mine
  if (by === theirs.by) return theirs
  const { by: _, ...rest } = theirs
  return (by ? { ...rest, by } : rest) as T
}

/** Older builds strip the new planner controls and clamp the day range. Keep our choices
 * when those fields are absent; documents from a current build still sync them normally. */
function migrateSync(raw: unknown, local: MayorlyState, now: Epoch): MayorlyState | null {
  const migrated = migrate(raw)
  if (!migrated) return null
  // An app from before routines took their repeat and their day out of what it sent on.
  const mine = new Map(local.chores.map((c) => [c.id, c]))
  migrated.chores = cleanChores((raw as Partial<MayorlyState>).chores).map((c) => withRoutine(c, mine.get(c.id), migrated.settings.calendar.tz))
  // The same for an event that comes back, by an app from before events did.
  if (local.calendar.events.some((e) => e.repeat !== undefined)) {
    const here = new Map(local.calendar.events.map((e) => [e.id, e]))
    migrated.calendar = { ...migrated.calendar, events: migrated.calendar.events.map((e) => withSeries(e, here.get(e.id))) }
  }
  // And for what becomes of work on the plan: what an app from before that sends has the hours as they are kept here.
  const sent = (raw as Partial<MayorlyState>).settings?.calendar
  if (sent?.work && !sent.work.tasks) migrated.settings.calendar = { ...migrated.settings.calendar, ...(Array.isArray(sent.hours) ? { hours: sent.hours } : {}), work: { ...migrated.settings.calendar.work, tasks: local.settings.calendar.work.tasks } }
  // And for who added a task.
  const added = new Map([...local.entries, ...local.trash].flatMap((e) => (e.by ? [[e.id, e.by] as const] : [])))
  migrated.entries = migrated.entries.map((e) => withBy(e, added.get(e.id)))
  migrated.trash = migrated.trash.map((e) => withBy(e, added.get(e.id)))
  // And for what was said under one on a shared list.
  const said = new Map([...local.entries, ...local.trash].flatMap((e) => (e.talk ? [[e.id, e] as const] : [])))
  if (said.size) {
    migrated.entries = migrated.entries.map((e) => talkBack(e, said.get(e.id)))
    migrated.trash = migrated.trash.map((e) => talkBack(e, said.get(e.id)))
  }
  // And for where one stood that was cleared or deleted.
  const stood = new Map([...local.entries, ...local.trash].flatMap((e) => (e.was ? [[e.id, e] as const] : [])))
  if (stood.size) {
    migrated.entries = migrated.entries.map((e) => stoodBack(e, stood.get(e.id), now))
    migrated.trash = migrated.trash.map((e) => stoodBack(e, stood.get(e.id), now))
  }
  // And for files on a task, by an app from before those: of what it wrote anew it left them out.
  if ([local.entries, local.leisure, local.trash].some((list) => list.some((x) => x.files !== undefined))) {
    const back = <T extends { id: Id; files?: FileRef[] }>(theirs: T[], here: T[]) => {
      const mine = new Map(here.flatMap((x) => (x.files ? [[x.id, x]] : [])))
      return mine.size ? theirs.map((x) => filesBack(x, mine.get(x.id))) : theirs
    }
    migrated.entries = back(migrated.entries, [...local.trash, ...local.entries])
    migrated.trash = back(migrated.trash, [...local.entries, ...local.trash] as typeof migrated.trash)
    migrated.leisure = back(migrated.leisure, local.leisure)
  }
  // And for the sections of a ledger, how much a task matters and which section it stands in.
  const ranked = [...local.trash, ...local.entries].filter((e) => e.level !== undefined || e.sectionId !== undefined)
  if (ranked.length) {
    const here = new Map(ranked.map((e) => [e.id, e]))
    // The next one of a series was written anew by that app as the one before it was cleared there: it is like that one. So
    // only one never seen here, and only where the one before it came without them: with them, whoever sent it knows of both.
    const known = new Set([...local.trash, ...local.entries].map((e) => e.id))
    const lost = new Set([...migrated.trash, ...migrated.entries].flatMap((e) => (e.level === undefined && e.sectionId === undefined ? [e.id] : [])))
    const series = new Map(ranked.flatMap((e) => (e.repeat && lost.has(e.id) ? [[seriesOfTask(e.id), e] as const] : [])))
    const mine = (e: Entry) => here.get(e.id) ?? (e.repeat && !known.has(e.id) ? series.get(seriesOfTask(e.id)) : undefined)
    migrated.entries = migrated.entries.map((e) => rankBack(e, mine(e)))
    migrated.trash = migrated.trash.map((e) => rankBack(e, mine(e)))
  }
  if (local.ledgers.some((l) => l.sections !== undefined)) {
    const here = new Map(local.ledgers.map((l) => [l.id, l]))
    migrated.ledgers = migrated.ledgers.map((l) => sectionsBack(l, here.get(l.id)))
  }
  // A device's own choices are never another's: from a save somebody imports, the account's come, not what it kept.
  const incoming = accountCopy(migrated)
  const calendar = (raw as Partial<MayorlyState>).settings?.calendar
  if (calendar?.mode === undefined) {
    incoming.settings.calendar.mode = local.settings.calendar.mode
    incoming.settings.calendar.horizonDays = local.settings.calendar.horizonDays
    // An old planner always uses deadline order, even if it carried our last mode stamp.
    incoming.calendar.plannedMode = 'done'
  }
  if (calendar?.defaultMin === undefined) incoming.settings.calendar.defaultMin = local.settings.calendar.defaultMin
  if (calendar?.weekBegins === undefined) incoming.settings.calendar.weekBegins = local.settings.calendar.weekBegins
  if (calendar?.asTaken === undefined) incoming.settings.calendar.asTaken = local.settings.calendar.asTaken
  if (calendar?.hoursBeforeBlocked === undefined) incoming.settings.calendar = blockedBack(local.settings.calendar, { ...incoming.settings.calendar, hoursBeforeBlocked: undefined })
  return incoming
}

/**
 * What an act made for this computer elsewhere did to its desk: its task cleared and paid, a switch, a
 * start, a block begun or a sitting ended, in the events the act would have made here, so it looks and
 * sounds the same. A pause or a resume shows in the desk's status alone, as it does here.
 */
function actedFor(before: MayorlyState, after: MayorlyState, at: number): HudEvent[] {
  // The task behind a rest is the desk's too; ledger time is its ledger.
  const task = (s: MayorlyState) => restSession(s)?.block ?? s.desk.block
  const on = (s: MayorlyState) => { const b = task(s); return b?.leisureId ?? b?.entryId ?? b?.ledgerId ?? null }
  const was = task(before)
  const ev: HudEvent[] = []

  // "Clear this", typed here to an agent, is about the task Enter itself just switched away from (beforePrompt).
  const p = before.desk.prompted
  const left = p && before.segments.some((x) => x.id === p.segmentId && x.end === null) ? p.sent.at(-1)?.on : null

  const entry = [was?.entryId, left?.entryId].flatMap((id) => (before.entries.some((e) => e.id === id && e.doneAt === null) ? after.entries.filter((e) => e.id === id && e.doneAt !== null) : []))[0]
  if (entry) {
    ev.push({ type: 'cleared', at, entryId: entry.id, title: entry.title })
    const paid = after.tokens.filter((t) => t.reason === 'harvest' && t.entryId === entry.id && !before.tokens.some((x) => x.id === t.id))
    const sum = (n: (t: TokenTx) => number) => paid.reduce((total, t) => total + n(t), 0)
    if (paid.length) ev.push({ type: 'harvest', at, entryId: entry.id, title: entry.title, tomatoes: sum((t) => t.tomatoes ?? 0), tokens: sum((t) => t.amount) })
  }
  // Finished, not only taken off the list.
  const item = [was?.leisureId, left?.leisureId].flatMap((id) => (before.leisure.some((x) => x.id === id && x.archivedAt === null) ? after.leisure.filter((x) => x.id === id && x.archivedAt !== null && x.doneAt !== undefined) : []))[0]
  if (item) ev.push({ type: 'cleared', at, entryId: null, leisureId: item.id, title: item.title })

  const block = after.desk.block
  const started = after.desk.status === 'running'
  const over = before.desk.sittingId ? after.sittings.find((x) => x.id === before.desk.sittingId && x.endedAt !== null) : undefined
  // The sitting ended, and what is there now is nothing, or the session parked before it, waiting.
  if (over && !started) {
    ev.push({ type: 'sitting-end', at, reason: 'stood', focusMs: over.focusMs, tomatoes: over.tomatoes, tokens: over.tokens })
    return ev
  }
  if (!block) return ev
  // Ledger time whose ledger was merged into another, or deleted: the same time under another name.
  const renamed = !!was && !was.entryId && !was.leisureId && !!was.ledgerId && !after.ledgers.some((l) => l.id === was.ledgerId) && !block.entryId && !block.leisureId
  const moved = on(before) !== on(after) && !renamed
  // Into a rest, or out of one, a block begins: focus is done, or it is back to work.
  const rested = (before.desk.block?.kind === 'rest') !== (block.kind === 'rest')
  // A sitting just begun (a superset asked for) starts a block; one that was parked and is back is a switch.
  const fresh = !before.sittings.some((x) => x.id === after.desk.sittingId)
  const same = before.desk.block?.kind === block.kind && before.desk.sittingId === after.desk.sittingId
  // It waited for somebody, and still does: no block begins. A task cleared has said enough, and a rest stays a rest.
  const waits = same && before.desk.status === 'ready' && after.desk.status === 'ready'
  // The same block let go at its very start: it was waiting, or paused before a second of it ran.
  const goes = same && !moved && started && before.desk.status !== 'running' && before.desk.bankMs === 0
  if (waits ? moved && block.kind !== 'rest' && !ev.length : started && was && moved && !over && !rested && !fresh) ev.push({ type: 'switch', at, label: block.label, parked: after.desk.holster?.block.label ?? null })
  else if (!waits && (goes || ((started || after.desk.status === 'ready') && (!same || moved)))) ev.push({ type: 'block', at, block, started })
  return ev
}

/**
 * A running desk stopped at `at`, when the computer running it went away (leftAt). At the end of a block the
 * next one waits at its start: to stop in a block that is over would end whatever is started next at once.
 */
export function leave(state: MayorlyState, at: number, ctx: Ctx, clerk: Clerk = prefixClerk): MayorlyState {
  // What is worked out about a device is no word of its own.
  const then = { ...ctx, now: at, device: '' }
  const end = blockEndsAt(state)
  const s = end !== null && at >= end ? reduce(state, { type: 'desk/tick' }, then, clerk).state : state
  return reduce(s, { type: 'desk/pause', at }, then, clerk).state
}

/** The blocks the desk holds: on it, parked, and behind a rest of either. */
const heldBlocks = (d: MayorlyState['desk']) => [d.block, d.holster?.block, d.restTask?.block, d.holster?.restTask?.block].filter((b): b is Block => !!b)

/** The plans the desk holds: the one it runs, the parked one's, and those behind a rest of either. */
const heldPlans = (d: MayorlyState['desk']) => [d.plan, d.holster?.plan, d.restTask?.plan, d.holster?.restTask?.plan].filter((p): p is Plan => !!p)

/** What the desk holds under the names its things have now, and in the ledgers they are filed in: renamed or moved elsewhere, the desk stays where it is. */
export function relabelled(state: MayorlyState): MayorlyState {
  const named = (b: Block): Pick<Block, 'label' | 'ledgerId'> => {
    const item = b.leisureId && state.leisure.find((x) => x.id === b.leisureId)
    if (item) return { label: item.title, ledgerId: b.ledgerId }
    const e = b.entryId && state.entries.find((x) => x.id === b.entryId)
    const ledgerId = e ? e.ledgerId : b.ledgerId
    // Time in a ledger that is gone stays that ledger's.
    if (b.kind !== 'focus' || (ledgerId && !validLedger(state, ledgerId))) return b
    return { label: ledgerLabel(state, ledgerId), ledgerId }
  }
  // The ledger a sitting goes on in, and the one Alt+Q goes back to, when that is gone: where its entry is now, if anywhere.
  const still = (entryId: Id | null | undefined, ledgerId: Id | null) =>
    !ledgerId || validLedger(state, ledgerId) ? ledgerId : state.entries.find((x) => x.id === entryId)?.ledgerId ?? null
  const desk = structuredClone(state.desk)
  for (const b of heldBlocks(desk)) Object.assign(b, { label: named(b).label, ledgerId: named(b).ledgerId })
  for (const p of heldPlans(desk)) p.anchorLedgerId = still(p.anchorEntryId, p.anchorLedgerId)
  if (desk.previous?.entryId) desk.previous.ledgerId = still(desk.previous.entryId, desk.previous.ledgerId)
  return sameValue(desk, state.desk) ? state : { ...state, desk }
}

/** A desk that ran elsewhere as it stands at `at`, nothing having been heard of it since: a phone's blocks went on turning over, a computer may have gone. */
function ranOn(on: MayorlyState, at: number, ctx: Ctx, clerk: Clerk): MayorlyState {
  const stop = isPhone(on.desk.device?.id) ? null : leftAt(on, at, null)
  return stop === null ? reduce(on, { type: 'desk/tick' }, { ...ctx, now: at }, clerk).state : leave(on, stop, ctx, clerk)
}

/**
 * Until when a computer ran on by its own log, without a break, from the moment an agent asked for something there that it
 * was on itself; null where it was on something else. Cut off, it could not say so, and nobody has to guess whether it was up.
 */
function stayedOn(s: MayorlyState, asked: MayorlyState['desk']): number | null {
  const [at, block] = [asked.device?.asked ? asked.device.at : NaN, asked.block]
  const i = s.segments.findLastIndex((x) => x.start <= at && (x.end ?? Infinity) > at)
  const was = s.segments[i]
  if (!was || !block || was.kind === 'rest' || was.kind !== block.kind || (was.leisureId ?? was.entryId ?? was.ledgerId) !== (block.leisureId ?? block.entryId ?? block.ledgerId)) return null
  return s.segments.slice(i + 1).reduce((end, x) => (x.start >= end && x.start - end <= 2_000 ? x.end ?? Infinity : end), was.end ?? Infinity)
}

/**
 * A desk of this very computer, as it knows itself whether somebody is there: until `away`, by its own word, or to this day.
 * The account may have it closed since yesterday, and never have heard that it was opened with no line.
 */
function attended(s: MayorlyState, away: number | undefined, ctx: Ctx, clerk: Clerk): MayorlyState {
  const { away: _, ...desk } = s.desk
  const there = { ...s, desk }
  if (away === undefined) return there
  const then = reduce(there, { type: 'desk/tick' }, { ...ctx, now: Math.min(away, ctx.now) }, clerk).state
  return { ...then, desk: { ...then.desk, away } }
}

/**
 * The copy an action writes on. What is small is copied through and through; the long lists are not, or every note typed
 * would cost the years before it. They are new arrays. In them an interval that has ended, a coin and an entry in the
 * trash are the very ones of the state before, since nothing writes on those again; one still open, each entry and each
 * sitting is a copy to write on. What hangs on an entry (its checklist, cues, history, what the clerk said of it) is
 * shared as well, so it is replaced, never changed. The tests hold all of it to that: the state that goes in is frozen.
 */
function draft(state: MayorlyState): MayorlyState {
  const { segments, tokens, sittings, entries, trash, ...rest } = state
  const s: MayorlyState = {
    // First, so what is saved keeps its order.
    ...state,
    ...structuredClone(rest),
    segments: segments.map((x) => (x.end === null ? { ...x } : x)),
    tokens: [...tokens],
    sittings: sittings.map((x) => (x.ledgerTomatoes ? { ...x, ledgerTomatoes: { ...x.ledgerTomatoes } } : { ...x })),
    entries: entries.map((x) => ({ ...x })),
    trash: [...trash],
  }
  carry(state, s)
  return s
}

export function reduce(state: MayorlyState, action: Action, ctx: Ctx, clerk: Clerk = prefixClerk): Result {
  // Outside a rest there is nothing to skip. Pressed by somebody, it is their word on the desk all the same.
  if (action.type === 'desk/skipRest' && state.desk.block?.kind !== 'rest' && state.words?.at(-1)?.kind !== 'used') return { state, events: [] }
  // The heartbeat runs every second; only pay for a copy when something is due.
  if (action.type === 'desk/tick' && !tickDue(state, ctx.now)) return { state, events: [] }

  if (action.type === 'desk/leave') {
    const d = state.desk
    if (d.status !== 'running' || awaySince(d) !== null) return { state, events: [] }
    if (!action.on && !state.settings.runWhenClosed) {
      const s = { ...leave(state, action.at, ctx, clerk) }
      giveWord(state, s, ctx, action.at, false)
      return { state: s, events: [] }
    }
    // Never earlier than the claim it follows, by whichever clock that was made: it says nobody is there since.
    return { state: { ...state, desk: { ...d, away: Math.max(action.at, d.device?.at ?? 0) } }, events: [] }
  }
  if (action.type === 'desk/back') {
    if (state.desk.away === undefined || state.desk.heldAt !== null) return { state, events: [] }
    const { state: then, events } = reduce(state, { type: 'desk/tick' }, ctx, clerk)
    const { away: _, ...desk } = then.desk
    return { state: { ...then, desk }, events }
  }
  if (action.type === 'voice/ear') return { state: { ...state, ears: tellEar(state, ctx.device, ctx.now, action.on, action.as) }, events: [] }

  // The server's document: taken whole (nothing changed here since the last sync) or merged.
  // Either way the desk is the copy's that has the last word it was given (deskWinner).
  if (action.type === 'sync/merge' || action.type === 'sync/replace') {
    let incoming = migrateSync(action.state, state, ctx.now)
    if (!incoming) return { state, events: [] }
    // An app from before this may send on its own view of a desk it holds.
    incoming = unheld(incoming)
    const winner = deskWinner(state, incoming, ctx.device)
    const taker = winner === 'incoming' ? incoming.desk.device : null
    const { words: said, mine, theirs } = meet(state, incoming, ctx.device)
    // One that is running still has got as far as now.
    const words = said.map((w) => (w.until !== undefined && w.until > ctx.now ? { ...w, until: Math.max(w.at, ctx.now) } : w))
    // Each clock counts for as long as its copy had heard what the desk was told last. This device's own may not
    // have caught up with the time it slept through; of another's, what it sent is all there is.
    let local = state
    // What is held here is a view of a run elsewhere: a copy of that run says more, and news without it says it never was.
    const view = heldRun(state)
    const seen = view && incoming.segments.filter((x) => x.id === view.id)
    if (seen?.length || (seen && winner === 'incoming' && view!.end === Math.max(view!.start, state.desk.heldAt!))) local = { ...state, segments: state.segments.flatMap((x) => (x === view ? seen : [x])) }
    if (mine.since !== null && state.desk.heldAt === null && (state.desk.device?.id ?? ctx.device) === ctx.device) {
      const until = mine.off.find(([, to]) => to === Infinity)?.[0] ?? ctx.now
      local = reduce(state, { type: 'desk/tick' }, { ...ctx, now: Math.min(until, ctx.now) }, clerk).state
    }
    let known: MayorlyState['segments'][number] | null = null
    if (theirs.since !== null && incoming.desk.status === 'running') {
      const run = incoming.segments.find((x) => x.end === null)
      // A run both have was ended here, knowing more: unless somebody had it since on a device this one had not heard of.
      if (run && state.segments.some((x) => x.id === run.id) && ![...mine.off, ...mine.twice].some(([, to]) => to > run.start)) known = run
      else {
        // The desk went on elsewhere: this run of it ended there and then, or as far as it is known to have gone.
        const at = Math.min(theirs.since, ctx.now)
        // Of one an agent began here, where this computer was on that itself and went on, its own log says that it was there all along.
        const here = incoming.desk.device?.id === ctx.device && (stayedOn(state, incoming.desk) ?? 0) >= at
        const then = here ? reduce(attended(incoming, undefined, ctx, clerk), { type: 'desk/tick' }, { ...ctx, now: at }, clerk).state : ranOn(incoming, at, ctx, clerk)
        incoming = { ...then, segments: then.segments.map((x) => (x.end === null ? { ...x, end: Math.max(x.start, at, Math.min(knownEnd(then, x), ctx.now)) } : x)) }
      }
    }
    local = without(local, incoming, mine.off, ctx.now)
    const theirRuns = incoming.segments.filter((x) => x !== known)
    incoming = without(incoming, state, theirs.off, ctx.now)
    // That run is here as it ended. Only now: the coins it took past that end, on the server's own replay, are told by it.
    if (known) {
      const [from, had] = [known.start, new Set(theirRuns.map((x) => x.id))]
      incoming = { ...incoming, segments: incoming.segments.filter((x) => x.start < from || had.has(x.id)) }
    }
    // Where one desk ran on two devices, each not hearing of the other, it is counted once, as the one that had it did.
    local = without(local, incoming, overlaps(mine.twice, local, incoming, { one: ctx.device }), ctx.now)
    incoming = without(incoming, local, overlaps(theirs.twice, incoming, local, { other: ctx.device }), ctx.now)
    const [less, fewer] = yielded(local, incoming, winner, action.type === 'sync/replace', ctx.device)
    local = without(local, incoming, less, ctx.now)
    incoming = without(incoming, local, fewer, ctx.now)
    // The desk is another device's from here on, and what ran here went as far as now.
    if (winner === 'incoming' && state.desk.heldAt === null && state.desk.device?.id === ctx.device) local = { ...local, segments: local.segments.map((x) => (x.end === null ? { ...x, end: Math.max(x.start, ctx.now) } : x)) }
    let next = action.type === 'sync/merge' ? mergeStates(local, incoming, action.syncedAt, ctx.device, action.base) : replaceState(local, incoming, ctx.device)
    next = cleanSettings(settleHere(next, state))
    next = withOwn({ ...next, settings: carryOut(next, state.deviceOrders, incoming.deviceOrders, ctx) }, ctx.device)
    next.words = words
    next.ears = mergeEars(state.ears, incoming.ears)
    next = relabelled(next)
    if (winner === 'local') {
      // Somebody used another device that had not heard of this desk. An app from before there were words goes by claims alone: this one is made again.
      const [d, used] = [state.desk.device, incoming.desk.device]
      if (d && used && d.id === ctx.device && used.id !== d.id && used.at >= d.at) {
        const at = Math.max(used.at, words.at(-1)?.at ?? 0) + 1
        next.desk = { ...next.desk, device: { ...d, at } }
        next.words = [...words, { at, by: d.id, kind: 'still' as const }].slice(-WORD_CAP)
      }
      return { state: offGone(next, ctx, clerk), events: [] }
    }
    if (taker?.id === ctx.device) {
      // An agent acted for this computer, and it runs what was asked from here on, whoever sent it along.
      next = unheld(next)
      // It was running this very block itself until now, so it never went away: only one that had begun without it has an end it did not see.
      const running = state.desk.status === 'running' && state.desk.heldAt === null && state.desk.device?.id === ctx.device
      const ran = running && toldOf(state) === toldOf(next)
      // Nor did it when it was on that very thing itself as it was asked for, and has been running since: cut off, it could not say so.
      const onIt = running && stayedOn(state, next.desk) !== null
      const stop = action.computer && !onIt ? leftAt(next, ctx.now, taker.asked ? (ran ? ctx.now : 0) : null) : null
      if (stop !== null) next = leave(next, stop, ctx, clerk)
      if (onIt) next = attended(next, state.desk.away, ctx, clerk)
      next = offGone(next, ctx, clerk)
      // Said as the same act made here would be, unless this device was not there to hear of it in time.
      const said = taker.asked && state.desk.device?.id === ctx.device && ctx.now - taker.at <= SLEEP_GAP_MS
      return { state: next, events: said ? actedFor(state, next, ctx.now) : [] }
    }
    if (next.desk.status !== 'running') return { state: next, events: [] }
    // A desk running on the active device is held here, where it stands as it arrives: only that
    // computer runs the clock, mints and rings. Anything a person does here takes it over.
    const s = draft(next)
    closeSegment(s, ctx.now, true)
    s.desk.bankMs += Math.max(0, ctx.now - (s.desk.runStartedAt ?? ctx.now))
    s.desk.runStartedAt = null
    s.desk.status = 'paused'
    s.desk.heldAt = ctx.now
    return { state: s, events: [] }
  }

  // A desk held here is taken over as it stands by now where it ran: the clock carries on, never past the
  // end of the block, unless a phone ran it, whose blocks go on turning over. That device's own copy closes
  // its run at this moment when it hears, so both come out the same.
  let gone: number | null = null
  if (action.type === 'desk/claim' && state.desk.heldAt !== null) {
    const there = unheld(state)
    gone = isPhone(there.desk.device?.id) ? null : leftAt(there, ctx.now, null)
    state = ranOn(there, ctx.now, ctx, clerk)
    // One left going with nobody there has come to its end by now, unless somebody has been back at it: only its own copy knows.
    if (!isPhone(there.desk.device?.id) && awaySince(there.desk) !== null && state.desk.status !== 'running') gone = ctx.now
  }
  // Somebody sat down at a computer left going: what it did meanwhile comes before what they do.
  if (action.type === 'desk/claim' && !action.asked) state = reduce(state, { type: 'desk/back' }, ctx, clerk).state
  // And off a task that is gone by now, before anything is done here. Alt+Q still goes where it showed it would.
  if (action.type === 'desk/claim' && !action.asked && onGone(state)) {
    const { previous } = state.desk
    state = movedOff(state, ctx)
    if (previous && state.desk.block) state = { ...state, desk: { ...state.desk, previous } }
  }

  // Contacts are read again and again and seldom change: copy only for a list that did, one due a fresh stamp,
  // or another device's list gone quiet.
  if (action.type === 'birthdays/read') {
    const next = readBirthdays(state.birthdays, ctx.device, action.people, action.from, ctx.now)
    return { state: next ? { ...state, birthdays: next } : state, events: [] }
  }

  // The planner runs often and usually changes nothing: compute first, copy only when it did.
  if (action.type === 'schedule/replan') {
    // One that comes back and was missed is for the latest of its days by now, before anything is planned by it.
    const entries = movedOn(state.entries, ctx.now, state.settings.calendar.tz)
    if (entries !== state.entries) state = { ...state, entries }
    const next = replanned(state, action.windows, action.horizonEnd, ctx.now, action.work ?? [])
    return { state: next ?? state, events: [] }
  }

  const s = draft(state)
  const ev: HudEvent[] = []
  const now = ctx.now

  switch (action.type) {
    case 'entry/capture': {
      const line = action.text.trim()
      if (!line) break
      const byClerk = !!(action.filing && validFiling(s, action.filing))
      // Words meant as they are written are hidden from every reader below, and put back into what is made of the rest.
      const asIs = cleanAsIs(action.asIs).filter((w) => stillThere(line, w))
      const kept = asWritten(asIs)
      const text = kept.hide(line)
      const filing = byClerk ? (asIs.length ? asMeant(action.filing!, line, asIs, s.ledgers, now, s.settings.calendar.tz, s.settings.reminders.morningMin) : action.filing!) : ((f) => ({ ...f, title: kept.back(f.title), log: kept.back(f.log) }))(clerk.file(text, s.ledgers))
      if (!filing.title) break
      const notes = cut((action.notes ?? '').trim(), 2000)
      const files = cleanFiles(action.files)
      // Something at a set time: an event of yours on the calendar, never an entry in a ledger. An event holds no picture and is no alarm, so what has one or is one stays a task.
      if (filing.event && !files.length && !asksAlarm(s, text, now)) {
        s.calendar.events.push({ id: ctx.newId(), title: cut(filing.title, 160), origin: 'user', entryId: null, start: filing.event.start, end: filing.event.end, createdAt: now, ...(remindsOf(s, text, now) ? { remindMin: 0 } : {}), seq: 0 })
        log(s, now, filing.log)
        break
      }
      if (filing.leisure) {
        // Entertainment never enters the flow: it goes straight to the couch list.
        const item = couchItem(s, ctx, filing.title)
        if (notes) item.notes = item.notes?.trim() && !item.notes.includes(notes) ? cut(`${item.notes.trimEnd()}\n${notes}`, 2000) : item.notes?.trim() ? item.notes : notes
        if (files.length) item.files = withFiles(item.files, files)
        log(s, now, filing.log)
        if (action.start && sharesClock(s)) {
          if (s.desk.block?.leisureId === item.id) { if (s.desk.status !== 'running') resumeDesk(s, ctx, ev) }
          else swapAcross(s, ctx, ev, { entryId: null, ledgerId: null, leisureId: item.id })
        } else if (action.start) deploy(s, ctx, ev, { mode: 'couch', supersetId: null, entryId: null, ledgerId: null, leisureId: item.id })
        break
      }
      // A chore has no notes: what came with a page or an address stays a task, unless a person said chore. What came with a picture stays one in any case.
      if (filing.chore && !files.length && !(byClerk && notes)) {
        // Read by the clerk, how often is its pick; `chore:` typed by hand is what the line says, and nothing is guessed.
        const it = byClerk ? { title: filing.title, ...filing.chore } : ((c) => ({ ...c, title: kept.back(c.title) }))(saidChore(s, kept.hide(filing.title), now))
        if (addChore(s, ctx, it, byClerk) || choreNamed(choresOf(s), choreTitle(it.title))) {
          log(s, now, filing.log)
          break
        }
        // The list is full: a task, so the line is kept.
      }
      // When it is to be done, read out of the words: what the clerk calls it may have left them out.
      const when = byClerk && !asIs.length ? readWhen(s, filing.title, text, now) : { ...filing, ...readLine(line, s.ledgers, now, s.settings.calendar.tz, s.settings.reminders.morningMin, asIs) }
      // Tags are read off the line itself: the clerk may have left them out of what it calls it.
      const { rest, tags } = ((t) => ({ ...t, rest: kept.back(t.rest) }))(tagsIn(kept.hide(when.title), s.ledgers))
      const words = byClerk ? tagsIn(text, s.ledgers).tags : tags
      const e = addEntry(s, ctx, rest || when.title, filing.ledgerId, filing.estimateMin ?? when.estimateMin)
      if (words.length && rest) e.tags = words
      planPatch(e, { due: when.due, notBefore: when.notBefore, ...(when.remindAt ? { remindAt: when.remindAt } : {}) }, s.settings.calendar.tz)
      if (byClerk && !when.repeat) clerksDay(e, filing, s.settings.calendar.tz, now)
      if (when.repeat) e.repeat = when.repeat
      if (when.alarm) e.alarm = true
      if (when.level) e.level = when.level
      // Named by hand with its ledger: the clerk may have thought of another one, and then it is none of its sections.
      const under = sectionIn(s.ledgers, e.ledgerId, byClerk ? clerk.file(text, s.ledgers).sectionId : filing.sectionId)
      if (under) e.sectionId = under
      if (notes) e.notes = notes
      if (files.length) e.files = files
      if (action.day && cleanDay(action.day) && !e.due && !e.notBefore && !e.remindAt) planPatch(e, putOffTo(e, action.day, s.settings.calendar.tz), s.settings.calendar.tz)
      if (byClerk) {
        e.clerkFiled = { ledgerId: filing.ledgerId, model: filing.model ?? 'clerk', confidence: filing.confidence ?? 'sure' }
        clerkSession(e, filing.sessionMin)
        fillIn(s, e, filing.fill)
      }
      log(s, now, filing.log)
      if (action.start) {
        const d = s.desk
        if (d.block && d.block.kind === 'focus' && d.status !== 'idle') swapTo(s, ctx, ev, e.id, e.ledgerId, true)
        // On the couch, a new task takes the block where it stands, as a picked one does.
        else if (d.block?.kind === 'leisure' && sharesClock(s)) swapAcross(s, ctx, ev, { entryId: e.id, ledgerId: e.ledgerId, leisureId: null })
        else deploy(s, ctx, ev, { mode: 'pomodoro', supersetId: null, entryId: e.id, ledgerId: e.ledgerId, leisureId: null })
      }
      break
    }
    case 'entry/add': {
      const title = action.title.trim()
      if (!title || (action.id && [...s.entries, ...s.trash].some((x) => x.id === action.id))) break
      const e = addEntry(s, ctx, title, validLedger(s, action.ledgerId), clampEstimate(action.estimateMin))
      if (action.id) e.id = action.id
      rankPatch(s, e, action)
      const by = cleanBy(action.by)
      if (by) e.by = by
      break
    }
    case 'entry/note': {
      const e = taskOf(s, action.id)
      if (!e) break
      const text = cut(action.text.trim(), NOTES_MAX)
      if (text) e.notes = text
      else delete e.notes
      break
    }
    case 'entry/say': {
      const e = s.entries.find((x) => x.id === action.id)
      const text = saidLine(action.text)
      const list = action.list ?? e?.ledgerId
      if (!e || !text || !list || (e.talk?.length ?? 0) >= TALK_MOST || e.talk?.some((x) => x.id === action.sayId)) break
      const by = cleanBy(action.by)
      e.talk = [...(e.talk ?? []), { id: action.sayId ?? ctx.newId(), text, at: action.at ?? ctx.now, list, ...(by ? { by } : {}) }].sort((a, b) => a.at - b.at)
      break
    }
    case 'entry/unsay': {
      const e = s.entries.find((x) => x.id === action.id)
      // The list stays though it is empty: a task with none at all is one an older app wrote (talkBack).
      if (e?.talk?.some((x) => x.id === action.sayId)) e.talk = e.talk.filter((x) => x.id !== action.sayId)
      break
    }
    case 'entry/next': {
      const e = taskOf(s, action.id)
      if (!e) break
      const text = cut(action.text.replace(/\s+/g, ' ').trim(), 160)
      if (text) e.next = text
      else delete e.next
      break
    }
    case 'task/file-add': {
      const e = taskOf(s, action.id)
      const to = e && withFiles(e.files, [action.file], action.to)
      if (to && to.length > (e.files?.length ?? 0)) e.files = to
      break
    }
    case 'task/file-remove': {
      const e = taskOf(s, action.id)
      // The list stays though it is empty: a task with none at all is one an older app wrote (filesBack).
      if (e?.files?.some((f) => f.id === action.fileId)) e.files = e.files.filter((f) => f.id !== action.fileId)
      break
    }
    case 'task/file-rename': {
      const e = taskOf(s, action.id)
      const name = cleanFileName(action.name)
      if (name && e?.files?.some((f) => f.id === action.fileId && f.name !== name)) e.files = e.files.map((f) => (f.id === action.fileId ? { ...f, name } : f))
      break
    }
    case 'entry/duplicate': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e) break
      const { id: _id, history: _h, harvestedAt: _p, restoredAt: _r, clerkFiled: _c, filled: _f, putOffs: _o, ringMin: _m, next: _n, by: _b, talk: _t, was: _w, ...same } = e
      under(s, e, {
        ...same, id: ctx.newId(), createdAt: now, doneAt: null, tomatoes: 0,
        ...(e.subtasks ? { subtasks: e.subtasks.map((t) => ({ ...t, id: ctx.newId(), done: false })) } : {}),
        // What has rung has rung.
        ...(e.remindAt ? { remindAt: e.remindAt > now ? e.remindAt : null } : {}),
      })
      quietAlarm(s.entries.at(-1), s.settings.calendar.tz)
      break
    }
    case 'entry/subtask-move': {
      const e = taskOf(s, action.id)
      const from = e?.subtasks?.findIndex((t) => t.id === action.subId) ?? -1
      if (!e || from < 0 || !Number.isFinite(action.to)) break
      const steps = [...e.subtasks!]
      const [t] = steps.splice(from, 1)
      steps.splice(Math.max(0, Math.min(steps.length, Math.round(action.to))), 0, t)
      e.subtasks = steps
      break
    }
    case 'entry/subtask-promote': {
      const e = s.entries.find((x) => x.id === action.id && x.doneAt === null)
      const t = e?.subtasks?.find((x) => x.id === action.subId && !x.done)
      if (!e || !t) break
      e.subtasks = e.subtasks!.filter((x) => x !== t)
      under(s, e, { id: ctx.newId(), title: t.text, ledgerId: e.ledgerId, estimateMin: null, order: 0, createdAt: now, doneAt: null, tomatoes: 0, ...(e.tags?.length ? { tags: e.tags } : {}), ...(e.sectionId ? { sectionId: e.sectionId } : {}) })
      break
    }
    case 'entry/subtask-add': {
      const e = taskOf(s, action.id)
      const text = cut(action.text.trim(), 160)
      if (!e || !text) break
      e.subtasks = [...(e.subtasks ?? []), { id: action.subId && !e.subtasks?.some((t) => t.id === action.subId) ? action.subId : ctx.newId(), text, done: action.done === true }]
      break
    }
    case 'entry/subtask-edit': {
      const e = taskOf(s, action.id)
      const text = cut(action.text.trim(), 160)
      if (!e || !text) break
      e.subtasks = (e.subtasks ?? []).map((t) => (t.id === action.subId ? { ...t, text } : t))
      break
    }
    case 'entry/subtask-toggle': {
      const e = taskOf(s, action.id)
      if (!e) break
      e.subtasks = (e.subtasks ?? []).map((t) => (t.id === action.subId ? { ...t, done: !t.done } : t))
      break
    }
    case 'entry/subtask-delete': {
      const e = taskOf(s, action.id)
      if (!e) break
      e.subtasks = (e.subtasks ?? []).filter((t) => t.id !== action.subId)
      break
    }
    case 'entry/cue-add': {
      const it = taskOf(s, action.id)
      const text = cut(action.text.trim(), 160)
      if (!it || !text) break
      it.cues = [...(it.cues ?? []), text]
      break
    }
    case 'entry/cue-edit': {
      const it = taskOf(s, action.id)
      const text = cut(action.text.trim(), 160)
      if (!it || !text || !(it.cues ?? [])[action.index]) break
      it.cues = (it.cues ?? []).map((c, i) => (i === action.index ? text : c))
      break
    }
    case 'entry/cue-delete': {
      const it = taskOf(s, action.id)
      if (!it) break
      it.cues = (it.cues ?? []).filter((_, i) => i !== action.index)
      if (!it.cues.length && 'ledgerId' in it) delete it.cues
      break
    }
    case 'entry/watch': {
      const it = taskOf(s, action.id)
      if (!it) break
      if (typeof action.watch === 'boolean') it.watch = action.watch
      else delete it.watch
      break
    }
    case 'entry/file': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e || e.doneAt !== null) break
      if (action.ledgerId !== null && !s.ledgers.some((l) => l.id === action.ledgerId)) break
      clerkSession(e, action.sessionMin)
      // A day that can still be read in its title was left there on purpose: the words were meant as they are written.
      if (!e.repeat && !readLine(e.title, [], now, s.settings.calendar.tz, s.settings.reminders.morningMin).said) clerksDay(e, action, s.settings.calendar.tz, now)
      if (action.ledgerId === e.ledgerId) {
        if (fillIn(s, e, action.fill)) log(s, now, action.log)
        break
      }
      moveInto(s, e, action.ledgerId)
      e.clerkFiled = { ledgerId: action.ledgerId, model: action.model ?? 'clerk', confidence: action.confidence ?? 'sure' }
      if (e.estimateMin === null && action.estimateMin !== null) e.estimateMin = clampEstimate(action.estimateMin)
      fillIn(s, e, action.fill)
      // Filed while on the desk (captured and started): the block follows it to its ledger.
      if (s.desk.block?.entryId === e.id) {
        s.desk.block.ledgerId = e.ledgerId
        s.desk.block.label = ledgerLabel(s, e.ledgerId)
        if (cycles(s.desk.plan)) s.desk.plan.anchorLedgerId = e.ledgerId
      }
      if (typeof action.log === 'string' && action.log.trim()) log(s, now, action.log)
      break
    }
    case 'entry/fill': {
      const e = s.entries.find((x) => x.id === action.id && x.doneAt === null)
      if (e && fillIn(s, e, action.fill)) log(s, now, action.log)
      break
    }
    case 'entry/unfill': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e?.filled) break
      Object.assign(e, unfilled(e))
      for (const k of ['filled', 'tags', 'subtasks'] as const) if (e[k] === undefined) delete e[k]
      break
    }
    case 'entry/confirm': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e?.clerkFiled) break
      e.clerkFiled = { ...e.clerkFiled, confidence: 'sure' }
      ev.push({ type: 'clerk-wonders', at: now, entryId: e.id, ruleId: null, title: e.title, ledgerId: e.ledgerId, fromLedgerId: e.ledgerId, reason: 'confirmed' })
      break
    }
    case 'rule/explain': {
      const text = cut(action.text.trim(), 400)
      if (!text) break
      const rule = action.ruleId ? s.houseRules.find((r) => r.id === action.ruleId) : undefined
      if (rule) {
        rule.text = cut(`${rule.text} ${text}`, 600)
      } else {
        const e = s.entries.find((x) => x.id === action.entryId)
        if (!e) break
        s.houseRules.push({ id: ctx.newId(), text: cut(`"${e.title}" belongs in ${ledgerName(s, e.ledgerId)}: ${text}`, 600), createdAt: now, learnedFrom: { title: e.title, fromLedgerId: e.ledgerId, toLedgerId: e.ledgerId } })
      }
      log(s, now, `clerk told: ${brief(text, 60)}`)
      break
    }
    case 'rule/add': {
      const text = action.text.trim()
      if (!text) break
      s.houseRules.push({ id: ctx.newId(), text: cut(text, 300), createdAt: now })
      break
    }
    case 'rule/update': {
      const r = s.houseRules.find((x) => x.id === action.id)
      if (!r) break
      const text = action.text.trim()
      if (text) r.text = cut(text, 300)
      break
    }
    case 'rule/delete':
      s.houseRules = s.houseRules.filter((x) => x.id !== action.id)
      break
    case 'chore/add':
      addChore(s, ctx, action)
      break
    case 'chore/update': {
      const c = choresOf(s).find((x) => x.id === action.id)
      if (!c) break
      const title = action.title === undefined ? c.title : choreTitle(action.title)
      if (!title || choreNamed(choresOf(s), title, c.id)) break
      const today = choreToday(s, now)
      const day = action.due === undefined ? undefined : cleanDay(action.due)
      // The same repeat again is no change of its day.
      const same = action.repeat === undefined || sameValue({ ...cleanRepeat(action.repeat), from: 0 }, { ...c.repeat, from: 0 })
      const next = !same ? choreSet(action.repeat, day, today, c.doneAt === null ? null : choreToday(s, c.doneAt)) : { repeat: c.repeat ?? null, due: day === undefined ? c.due ?? null : c.repeat ? day ?? today : day === today ? null : day }
      const ahead = (d: string | null | undefined) => (d && d > today ? d : null)
      const off = ahead(action.off !== undefined ? cleanDay(action.off) : !same || day !== undefined ? null : c.off)
      const adds = action.adds ?? c.adds ?? false
      const { off: _off, adds: _adds, ...rest } = c
      const is: Chore = {
        ...rest, title, repeat: next.repeat ?? null, due: next.due ?? null, ...(off ? { off } : {}), ...(next.repeat ? { adds } : {}),
        // A routine that is one to do once from here on is still to be done.
        ...(c.repeat && !next.repeat ? { doneAt: null, before: null } : {}),
      }
      if (sameValue(is, { ...rest, repeat: c.repeat ?? null, due: c.due ?? null, ...(ahead(c.off) ? { off: c.off } : {}), ...(c.repeat ? { adds: c.adds ?? false } : {}) })) break
      const asked = askedChore(s)
      is.seq++
      s.chores = s.chores.map((x) => (x.id === c.id ? is : x))
      // How often, or what a missed one comes to, set by the clerk and changed by you: it learns that.
      if (c.byClerk && (!same || adds !== (c.adds ?? false))) learnChore(s, ctx, title, choreRule(is))
      // Put off while the rest on the desk asks for it: the rest asks for another one.
      if (asked?.chore?.id === c.id && !asked.done && !choreDue(is, today) && s.desk.block) {
        const next = timersOf(s).chores.pick === 'choose' ? null : asked.others[0] ?? null
        if (asked.others.length) s.desk.block.chore = { id: next?.id ?? null, at: asked.at }
        else delete s.desk.block.chore
        if (next) next.askedAt = Math.max(now, asked.at)
      }
      break
    }
    case 'chore/toEntry': {
      const c = choresOf(s).find((x) => x.id === action.id)
      if (!c) break
      const to = validLedger(s, action.ledgerId)
      c.removedAt = now
      c.seq++
      const made = addEntry(s, ctx, c.title, to, null)
      if (c.repeat) {
        const at = c.due ? { due: epochOf({ day: c.due, min: null }, s.settings.calendar.tz), notBefore: epochOf({ day: c.due, min: null }, s.settings.calendar.tz, 'start') } : {}
        Object.assign(made, at, repeatSet({ ...made, ...at }, c.repeat, now, s.settings.calendar.tz))
      }
      if (c.byClerk) {
        learnChore(s, ctx, c.title, `"${c.title}" is not a chore: it goes to ${ledgerName(s, to)}.`, null, to)
        log(s, now, `house rule learned: '${brief(c.title)}' -> ${ledgerCode(s, to)}, not a chore`)
      } else log(s, now, `filed '${brief(c.title)}' -> ${ledgerCode(s, to)}: no longer a chore`)
      break
    }
    case 'chore/remove': {
      const c = choresOf(s).find((x) => x.id === action.id)
      if (!c) break
      c.removedAt = now
      c.seq++
      break
    }
    case 'chore/restore': {
      const c = s.chores.find((x) => x.id === action.id && x.removedAt !== null)
      const list = choresOf(s)
      if (!c || (!choreOver(c) && (list.length >= CHORES_CAP || choreNamed(list, c.title)))) break
      c.removedAt = null
      c.seq++
      break
    }
    case 'chore/done': {
      const c = s.chores.find((x) => x.id === action.id && x.removedAt === null)
      if (!c || (choreOver(c) && action.done !== false)) break
      const asked = s.desk.block?.chore
      if (action.done === false) {
        const list = choresOf(s)
        // One done for good comes back onto the list, unless another has taken its name since.
        if (c.doneAt === null || (choreOver(c) && (list.length >= CHORES_CAP || choreNamed(list, c.title)))) break
        // As it was before: a routine is due again, and when it was last done is the time before this one.
        c.due = c.before ? c.before.due : c.due ?? null
        if (c.before?.off) c.off = c.before.off
        c.doneAt = c.repeat ? c.before?.doneAt ?? null : null
        c.before = null
        // The rest has gone on to the next one by now: it asks for this one again.
        const did = s.desk.block?.chore?.did
        if (did?.id === c.id) s.desk.block!.chore = { id: c.id, at: did.at }
      } else if (action.at !== undefined) {
        c.doneAt = Math.min(now, action.at)
      } else {
        // A clock behind the one that began the rest still answers that rest.
        const did = choreFinish(c, Math.max(now, asked?.id === c.id ? asked.at : 0), s.settings.calendar.tz)
        delete c.off
        Object.assign(c, did)
        ev.push({ type: 'chore', at: now, id: c.id, title: c.title })
      }
      c.seq++
      break
    }
    case 'chore/another': {
      const asked = askedChore(s)
      if (!asked || !s.desk.block) break
      const next = action.id !== undefined ? choresOf(s).find((c) => c.id === action.id) : timersOf(s).chores.pick === 'choose' && asked.chore ? null : asked.others[0]
      if (next === undefined || next?.id === asked.chore?.id) break
      s.desk.block.chore = { id: next?.id ?? null, at: asked.at }
      if (next) next.askedAt = Math.max(now, asked.at)
      break
    }
    case 'chore/later': {
      const b = s.desk.block
      if (b?.kind !== 'rest') break
      delete b.chore
      b.quiet = true
      break
    }
    case 'recipe/add': {
      const r = cleanRecipe(action.recipe, now)
      // One under its own id again is that one, as it is now, in its place.
      if (!r || (s.recipes.length >= RECIPE_CAP && !s.recipes.some((x) => x.id === r.id))) break
      s.recipes = s.recipes.some((x) => x.id === r.id) ? s.recipes.map((x) => (x.id === r.id ? r : x)) : [...s.recipes, r]
      log(s, now, `recipe added: ${r.name}`)
      break
    }
    case 'recipe/update': {
      const r = s.recipes.find((x) => x.id === action.id)
      if (!r) break
      const next = cleanRecipe({ ...r, ...action.patch, id: r.id }, r.createdAt)
      // Turned on again it goes on with its next day, and makes up for none it was off on.
      if (next?.enabled && !r.enabled && next.when.kind === 'repeat') {
        const today = dayAt(now, s.settings.calendar.tz)
        next.when.from = daysOf(next.when.repeat, next.when.from, today, addDays(today, 4 * 366))[0] ?? next.when.from
      }
      if (next) s.recipes = s.recipes.map((x) => (x === r ? next : x))
      break
    }
    case 'recipe/remove':
      s.recipes = s.recipes.filter((x) => x.id !== action.id)
      break
    case 'recipe/run': {
      const r = s.recipes.find((x) => x.id === action.id)
      if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(action.day)) break
      const id = `recipe:${r.id}:${action.day}`
      let e = s.entries.find((x) => x.id === id)
      // Deleted that day: it stays deleted. Already made: a key run puts it on the desk.
      if (!e && s.trash.some((x) => x.id === id)) break
      if (!e) {
        const line = recipeLine(s, r.line, action.day)
        const lv = levelIn(line, s.ledgers, now, s.settings.calendar.tz, s.settings.reminders.morningMin)
        const f = clerk.file(lv?.text ?? line, s.ledgers)
        if (!f.title || f.leisure) break
        e = addEntry(s, ctx, f.title, f.ledgerId, clampEstimate(r.estimateMin ?? f.estimateMin))
        e.id = id
        rankPatch(s, e, { level: lv?.level, sectionId: f.sectionId })
        if (r.notes) e.notes = r.notes
        // Named by the entry: two computers that each made it make one checklist.
        if (r.steps?.length) e.subtasks = r.steps.map((text, i) => ({ id: `${id}:${i}`, text, done: false }))
        log(s, now, `recipe ${r.name}: ${f.title}`)
      }
      if (action.start && e.doneAt === null && s.desk.block?.entryId !== e.id) {
        const d = s.desk
        if (d.block && d.block.kind === 'focus' && d.status !== 'idle') swapTo(s, ctx, ev, e.id, e.ledgerId, true)
        else deploy(s, ctx, ev, { mode: 'pomodoro', supersetId: null, entryId: e.id, ledgerId: e.ledgerId, leisureId: null })
      }
      break
    }
    case 'entry/update':
      updateEntry(s, ctx, ev, action.id, action.patch)
      break
    case 'entry/batch':
      for (const id of [...new Set(action.ids)].slice(0, BATCH_MAX)) {
        const e = s.entries.find((x) => x.id === id && x.doneAt === null)
        if (!e) continue
        if (action.patch) updateEntry(s, ctx, ev, id, action.patch)
        if (typeof action.to === 'object') {
          if (cleanDay(action.to.day)) planPatch(e, putOffTo(e, action.to.day, s.settings.calendar.tz), s.settings.calendar.tz)
        } else if (action.to === 'delete') deleteEntry(s, ctx, ev, id)
        else if (action.to === 'clear') {
          completeEntry(s, ctx, ev, id)
          tidyCalendar(s, id)
        } else if (action.to === 'couch' && s.desk.block?.entryId !== id) {
          couchItem(s, ctx, e.title, e)
          dropForCouch(s, e, now)
        }
      }
      break
    case 'entry/import': {
      const had = new Set(s.entries.map((e) => e.id))
      const thrown = new Map(s.trash.map((t) => [t.id, t]))
      const back = new Set<Id>()
      let order = maxOrder(s)
      for (const it of action.items.slice(0, IMPORT_MAX)) {
        const title = cut(it.title.replace(/\s+/g, ' ').trim(), 500)
        if (!title || !it.id || had.has(it.id)) continue
        had.add(it.id)
        const born = it.createdAt && Number.isFinite(it.createdAt) && it.createdAt < now ? it.createdAt : now
        const e: Entry = {
          id: it.id, title, ledgerId: validLedger(s, it.ledgerId ?? null), estimateMin: clampEstimate(it.estimateMin ?? null), order: ++order,
          // Done there already: in the history, and it pays nothing.
          createdAt: born, doneAt: it.doneAt && Number.isFinite(it.doneAt) ? Math.min(now, it.doneAt) : null, tomatoes: 0,
        }
        // Brought in before and thrown away since: it was asked for again.
        const gone = thrown.get(it.id)
        if (gone) back.add(it.id)
        // A merge keeps what was made here since the last one, so an old task counts as made as it comes in.
        if (gone || born < now) e.restoredAt = Math.max(now, (gone?.deletedAt ?? 0) + 1)
        planPatch(e, { due: it.due ?? null, notBefore: it.notBefore ?? null, ...(it.rush ? { rush: true } : {}) }, s.settings.calendar.tz)
        if (it.repeat && e.doneAt === null) Object.assign(e, repeatSet(e, it.repeat, now, s.settings.calendar.tz))
        // What would have rung before it came here is over; of one that comes back it is the time the next ones ring at.
        if (it.remindAt && (it.remindAt > now || e.repeat) && e.doneAt === null) e.remindAt = Math.round(it.remindAt)
        const place = e.doneAt === null ? cleanPlace(it.place) : null
        if (place) e.place = place
        const notes = cut((it.notes ?? '').trim(), NOTES_MAX)
        if (notes) e.notes = notes
        const tags = cleanTags(it.tags)
        if (tags.length) e.tags = tags
        if (it.someday && e.doneAt === null) e.wait = { kind: 'someday', at: now }
        rankPatch(s, e, it)
        const steps = (it.checklist ?? []).map((t) => ({ text: cut(t.replace(/^\[x\] /, '').trim(), 160), done: t.startsWith('[x] ') })).filter((t) => t.text).slice(0, 200)
        if (steps.length) e.subtasks = steps.map((t) => ({ id: ctx.newId(), ...t }))
        s.entries.push(e)
      }
      if (back.size) s.trash = s.trash.filter((t) => !back.has(t.id))
      break
    }
    case 'entry/complete':
      completeEntry(s, ctx, ev, action.id)
      tidyCalendar(s, action.id)
      break
    case 'entry/reopen': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e || e.doneAt === null) break
      // The next one, which came as this was cleared, goes again with it.
      const next = untouchedNext(s, e)
      if (next) s.entries = s.entries.filter((x) => x.id !== next.id)
      e.history = [...completionHistory(s, e), { id: ctx.newId(), at: now, kind: 'reopened' }]
      const was = stoodOf(e)
      e.doneAt = null
      standsAgain(s, e, was, now)
      break
    }
    case 'entry/skip': {
      const e = s.entries.find((x) => x.id === action.id && x.doneAt === null)
      const to = e && nextDays(e, now, s.settings.calendar.tz)
      if (!e || !to) break
      Object.assign(e, { due: to.due, notBefore: to.notBefore, ...(to.remindAt ? { remindAt: to.remindAt } : {}) })
      delete e.ringMin
      if (e.subtasks?.length) e.subtasks = e.subtasks.map((t) => ({ ...t, done: false }))
      tidyCalendar(s, e.id)
      break
    }
    case 'entry/delete':
      deleteEntry(s, ctx, ev, action.id)
      break
    case 'entry/restore': {
      const t = s.trash.find((x) => x.id === action.id)
      if (!t || s.entries.some((x) => x.id === t.id)) break
      s.trash = purgedTrash(s, now).filter((x) => x.id !== t.id)
      const { deletedAt: _gone, ...e } = t
      e.ledgerId = e.ledgerId !== null && s.ledgers.some((l) => l.id === e.ledgerId) ? e.ledgerId : null
      if (e.sectionId) e.sectionId = sectionIn(s.ledgers, e.ledgerId, e.sectionId)
      // After the deletion, whatever the clock of the device that made that says: a merge goes by the later.
      e.restoredAt = Math.max(now, t.deletedAt + 1)
      e.tomatoes = unharvestedTomatoes(s, e.id, now)
      s.entries.push(e)
      standsAgain(s, e, stoodOf(t), now)
      break
    }
    case 'trash/drop':
      s.trash = s.trash.filter((x) => x.id !== action.id)
      // The last two copies agreed on has it nowhere by then, or still has it there: a merge keeps it either way.
      if (action.back?.id === action.id && Number.isFinite(action.back.deletedAt) && !s.entries.some((x) => x.id === action.id)) s.trash = [...s.trash, action.back]
      break
    case 'trash/empty':
      s.trash = []
      break
    case 'entry/move': {
      const flow = openFlow(s)
      const from = flow.findIndex((e) => e.id === action.id)
      if (from < 0) break
      const [moved] = flow.splice(from, 1)
      flow.splice(Math.max(0, Math.min(flow.length, action.toIndex)), 0, moved)
      flow.forEach((e, i) => (e.order = i))
      break
    }
    case 'ledger/create': {
      const name = action.name.trim()
      if (!name) break
      if (s.ledgers.length >= LEDGER_CAP) {
        ev.push({ type: 'notice', at: now, text: `Shelf is full: ${LEDGER_CAP} ledgers` })
        break
      }
      const taken = s.ledgers.map((l) => l.code)
      const wanted = normaliseCode(action.code ?? '')
      const code = wanted && !taken.includes(wanted) ? wanted : deriveCode(name, taken)
      s.ledgers.push({
        id: action.id && !s.ledgers.some((l) => l.id === action.id) ? action.id : ctx.newId(),
        name,
        code,
        criterion: action.criterion.trim(),
        glyph: action.glyph,
        // A ledger the clerk starts stays the clerk's: it may fold it away later. Yours are locked.
        handWritten: !action.byClerk,
        pays: action.pays !== false,
        theme: validTheme(action.theme),
        createdAt: now,
      })
      if (action.byClerk) log(s, now, `new ledger ${name} (${code})${action.log?.trim() ? ` ${action.log.trim()}` : ''}`)
      break
    }
    case 'ledger/merge': {
      const from = s.ledgers.find((l) => l.id === action.from)
      const into = s.ledgers.find((l) => l.id === action.into)
      // The clerk may fold only a ledger it started: a hand-written one is the user's.
      if (!from || !into || from.id === into.id || (from.handWritten && !action.asked)) break
      // Its sections come along, those of a name that is there already as one, and its tasks stay under theirs.
      if (from.sections?.length) into.sections = foldedSections(into.sections ?? [], from.sections)
      for (const e of s.entries) {
        if (e.ledgerId === from.id) moveInto(s, e, into.id)
        if (e.clerkFiled?.ledgerId === from.id) e.clerkFiled = { ...e.clerkFiled, ledgerId: into.id }
      }
      s.trash = s.trash.map((t) => (t.ledgerId === from.id ? { ...t, ledgerId: into.id, ...(t.sectionId ? { sectionId: sectionIn(s.ledgers, into.id, t.sectionId) } : {}) } : t))
      for (const ss of s.supersets) for (const sl of ss.slots) if (sl.target.kind === 'ledger' && sl.target.ledgerId === from.id) sl.target.ledgerId = into.id
      const d = s.desk
      for (const b of heldBlocks(d)) {
        if (b.ledgerId !== from.id) continue
        b.ledgerId = into.id
        if (b.kind === 'focus') b.label = into.name
      }
      for (const p of heldPlans(d)) if (p.anchorLedgerId === from.id) p.anchorLedgerId = into.id
      if (d.previous?.ledgerId === from.id) d.previous.ledgerId = into.id
      s.ledgers = s.ledgers.filter((l) => l.id !== from.id)
      log(s, now, action.log?.trim() || `folded ${from.name} into ${into.name}`)
      break
    }
    case 'ledger/update': {
      const l = s.ledgers.find((x) => x.id === action.id)
      if (!l) break
      const p = action.patch
      if (p.name !== undefined && p.name.trim()) l.name = p.name.trim()
      if (p.criterion !== undefined) l.criterion = p.criterion.trim()
      if (p.glyph !== undefined) l.glyph = p.glyph
      if (p.pays !== undefined) l.pays = !!p.pays
      if (p.theme !== undefined) l.theme = validTheme(p.theme)
      if (p.aimMin !== undefined) {
        const min = Math.round(Number(p.aimMin))
        if (Number.isFinite(min) && min > 0) l.aimMin = Math.min(AIM_MOST, min)
        else delete l.aimMin
      }
      if (p.sections !== undefined) setSections(s, l, cleanSections(p.sections))
      if (p.code !== undefined) {
        const c = normaliseCode(p.code)
        if (c && !s.ledgers.some((o) => o.id !== l.id && o.code === c)) l.code = c
      }
      if (s.desk.block?.ledgerId === l.id) s.desk.block.label = l.name
      // Only a person edits a ledger: one the clerk started becomes theirs, and the clerk leaves it be.
      l.handWritten = true
      break
    }
    case 'section/add': {
      const l = s.ledgers.find((x) => x.id === action.ledgerId)
      if (!l || sectionRefused(l, action.name)) break
      const had = l.sections ?? []
      const to = withSection(l, action.name, action.to, s.ledgers.some((x) => x.sections?.some((o) => o.id === action.id)) ? undefined : action.id)
      setSections(s, l, to)
      const made = to.find((x) => !had.some((o) => o.id === x.id))!
      const back = new Set(action.entries ?? [])
      if (back.size) for (const e of s.entries) if (back.has(e.id) && e.ledgerId === l.id && !e.sectionId) e.sectionId = made.id
      break
    }
    case 'section/rename': {
      const l = s.ledgers.find((x) => x.id === action.ledgerId)
      if (!l?.sections?.some((x) => x.id === action.id) || sectionRefused(l, action.name, action.id)) break
      setSections(s, l, l.sections.map((x) => (x.id === action.id ? { ...x, name: sectionName(action.name) } : x)))
      break
    }
    case 'section/move': {
      const l = s.ledgers.find((x) => x.id === action.ledgerId)
      if (l?.sections?.some((x) => x.id === action.id)) setSections(s, l, movedSection(l.sections, action.id, action.to))
      break
    }
    case 'section/remove': {
      const l = s.ledgers.find((x) => x.id === action.ledgerId)
      if (l?.sections?.some((x) => x.id === action.id)) setSections(s, l, l.sections.filter((x) => x.id !== action.id))
      break
    }
    case 'ledger/delete': {
      const id = action.id
      if (!s.ledgers.some((l) => l.id === id)) break
      s.ledgers = s.ledgers.filter((l) => l.id !== id)
      Object.assign(s, housed(s))
      if (s.desk.block?.ledgerId === id) {
        s.desk.block.ledgerId = null
        s.desk.block.label = ledgerLabel(s, null)
      }
      // A sitting that stayed in it follows the flow from here.
      for (const p of heldPlans(s.desk)) if (p.anchorLedgerId === id) p.anchorLedgerId = null
      break
    }
    case 'superset/save': {
      const ss = sanitiseSuperset(s, action.superset)
      const i = s.supersets.findIndex((x) => x.id === ss.id)
      if (i >= 0) s.supersets[i] = ss
      else s.supersets.push(ss)
      // Saving the superset that is running: the plan keeps only the slots that still exist.
      const plan = s.desk.plan
      if (plan && plan.supersetId === ss.id) {
        const sequence = plan.sequence.filter((x) => x < ss.slots.length)
        if (sequence.length === 0) endSitting(s, now, ev, 'stood')
        else {
          plan.sequence = sequence
          plan.step = Math.min(plan.step, sequence.length - 1)
        }
      }
      break
    }
    case 'superset/delete':
      if (s.desk.plan?.supersetId === action.id) endSitting(s, now, ev, 'stood')
      s.supersets = s.supersets.filter((x) => x.id !== action.id)
      break
    case 'desk/deploy':
      deploy(s, ctx, ev, { mode: action.mode, supersetId: action.supersetId, entryId: action.entryId, ledgerId: action.ledgerId, leisureId: action.leisureId, today: action.today === true })
      break
    case 'market/add': {
      const title = cut(action.title.trim(), 120)
      const price = clampPrice(action.price)
      if (!title || price === null) break
      const note = cut(action.note?.trim(), 200)
      const idea = cut(action.idea?.trim(), 120)
      s.market.push({ id: ctx.newId(), title, price, ...(note ? { note } : {}), ...(idea ? { idea } : {}), createdAt: now, archivedAt: null })
      break
    }
    case 'market/update': {
      const it = s.market.find((x) => x.id === action.id && x.archivedAt === null)
      if (!it) break
      const title = cut(action.patch.title?.trim(), 120)
      if (title) it.title = title
      const price = action.patch.price === undefined ? null : clampPrice(action.patch.price)
      if (price !== null) it.price = price
      if (action.patch.note !== undefined) {
        const note = cut(action.patch.note.trim(), 200)
        if (note) it.note = note
        else delete it.note
      }
      break
    }
    case 'market/delete': {
      const it = s.market.find((x) => x.id === action.id)
      if (it) it.archivedAt = now
      break
    }
    case 'market/restore': {
      const it = s.market.find((x) => x.id === action.id)
      if (it) it.archivedAt = null
      break
    }
    case 'market/buy': {
      const it = s.market.find((x) => x.id === action.id && x.archivedAt === null)
      // Never on credit: a purchase needs the coins.
      if (!it || balanceOf(s) < it.price) break
      s.tokens.push({ id: ctx.newId(), at: now, amount: -it.price, reason: 'purchase', sittingId: s.desk.sittingId ?? '', marketId: it.id, marketTitle: it.title })
      ev.push({ type: 'spend', at: now, tokens: it.price, leisureId: null, marketId: it.id })
      break
    }
    case 'market/undo': {
      // One purchase, or several undone together: one refund record each, and one event for the sum.
      let back = 0
      let marketId: Id | null = null
      for (const txId of action.txIds ?? (action.txId ? [action.txId] : [])) {
        const tx = s.tokens.find((t) => t.id === txId && t.reason === 'purchase')
        if (!tx || now - tx.at > MARKET_UNDO_MS || s.tokens.some((t) => t.refundOf === tx.id)) continue
        // Undone on two devices that had not heard of each other, it is one refund.
        s.tokens.push({ id: `refund:${tx.id}`, at: now, amount: -tx.amount, reason: 'refund', sittingId: tx.sittingId, marketId: tx.marketId, refundOf: tx.id })
        back += -tx.amount
        marketId = tx.marketId ?? null
      }
      if (back > 0) ev.push({ type: 'refund', at: now, tokens: back, marketId })
      break
    }
    case 'leisure/add': {
      const title = cut(action.title.trim(), 120)
      if (!title) break
      s.leisure.push({ id: ctx.newId(), title, createdAt: now, archivedAt: null, cues: [] })
      break
    }
    case 'desk/switch': {
      const { block: b, prompted: p } = s.desk
      const led = p && s.segments.some((x) => x.id === p.segmentId && x.end === null) ? p.sent : []
      const typed = action.prompt && b && { at: now, app: action.prompt, on: { entryId: b.entryId, ledgerId: b.ledgerId, leisureId: b.leisureId ?? null }, running: s.desk.status === 'running' }
      quickSwitchDesk(s, ctx, ev)
      const began = s.segments.find((x) => x.end === null && x.start === now)
      if (typed && began) s.desk.prompted = { segmentId: began.id, sent: [...led, typed].slice(-PROMPTS_KEPT) }
      break
    }
    case 'leisure/update': {
      const it = s.leisure.find((x) => x.id === action.id)
      if (!it) break
      if (action.patch.title?.trim()) it.title = cut(action.patch.title.trim(), 120)
      if (s.desk.block?.leisureId === it.id) s.desk.block.label = it.title
      break
    }
    case 'leisure/delete': {
      const it = s.leisure.find((x) => x.id === action.id)
      if (!it) break
      if (s.desk.plan?.mode === 'couch' && s.desk.plan.leisureId === it.id) endSitting(s, now, ev, 'stood')
      it.archivedAt = now
      break
    }
    case 'leisure/clear':
      clearLeisure(s, ctx, ev, action.id)
      break
    case 'leisure/restore': {
      const it = s.leisure.find((x) => x.id === action.id)
      if (!it) break
      it.archivedAt = null
      delete it.doneAt
      break
    }
    case 'entry/toLeisure': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e || e.doneAt !== null) break
      const item = couchItem(s, ctx, e.title, e)
      const onDesk = s.desk.block?.entryId === e.id
      // Started a moment ago and only now read as entertainment: the block moves to the couch on
      // the same clock, and the swap-back stays where it was before this line was started.
      if (onDesk && action.start && sharesClock(s)) {
        const keep = s.desk.previous
        swapAcross(s, ctx, ev, { entryId: null, ledgerId: null, leisureId: item.id })
        s.desk.previous = keep
        dropForCouch(s, e, now)
        log(s, now, action.log?.trim() || `couch '${brief(e.title)}': entertainment, not a ledger`)
        break
      }
      // Behind a rest: the desk goes back to what it was on, so that is what the couch parks.
      const back = action.start ? s.desk.previous : null
      if (onDesk && action.start && !back) endSitting(s, now, ev, 'stood')
      else if (onDesk) swapTo(s, ctx, ev, back?.entryId ?? null, back?.ledgerId ?? s.desk.block?.ledgerId ?? null)
      dropForCouch(s, e, now)
      log(s, now, action.log?.trim() || `couch '${brief(e.title)}': entertainment, not a ledger`)
      if (onDesk && action.start) deploy(s, ctx, ev, { mode: 'couch', supersetId: null, entryId: null, ledgerId: null, leisureId: item.id })
      break
    }
    case 'entry/toEvent': {
      const e = s.entries.find((x) => x.id === action.id)
      // Only a line nobody has worked on: time on the desk stays with a task.
      if (!e || e.doneAt !== null || !validSpan(action.start, action.end)) break
      if (workedOn(s, e.id)) break
      // And no event has a picture or a file, rings as an alarm or rings at a place: with one of those it stays what it is.
      if (e.files?.length || e.alarm || e.place) break
      putAway(s, e, now)
      s.calendar.events.push({ id: ctx.newId(), title: cut(action.title?.trim(), 160) || e.title, origin: 'user', entryId: null, start: action.start, end: action.end, createdAt: now, ...(e.remindAt ? { remindMin: 0 } : {}), seq: 0 })
      log(s, now, action.log?.trim() || `calendar '${brief(e.title)}': an event, not an entry`)
      break
    }
    case 'entry/toChore': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e || e.doneAt !== null || workedOn(s, e.id) || (action.byClerk && e.files?.length)) break
      const said = action.repeat === undefined && action.due === undefined && e.repeat ? { title: action.title || e.title, repeat: e.repeat, due: e.due ? dayAt(e.due, s.settings.calendar.tz) : null } : action.repeat === undefined && action.due === undefined ? saidChore(s, action.title || e.title, now) : { title: action.title || e.title, repeat: action.repeat, due: action.due }
      if (!addChore(s, ctx, { ...said, adds: action.adds }, action.byClerk) && !choreNamed(choresOf(s), choreTitle(said.title))) break
      putAway(s, e, now)
      // Filed as something else by the clerk, and a chore to you.
      if (!action.byClerk && e.clerkFiled) learnChore(s, ctx, e.title, `Things like "${e.title}" are chores${e.clerkFiled.ledgerId ? `, not ${ledgerName(s, e.clerkFiled.ledgerId)}` : ''}.`, e.clerkFiled.ledgerId)
      log(s, now, action.log?.trim() || `chore '${brief(said.title)}': moved by hand`)
      break
    }
    case 'desk/pause': {
      const at = Math.min(action.at ?? now, now)
      if (s.desk.status !== 'running' || s.desk.runStartedAt === null) break
      const runFrom = s.desk.runStartedAt
      const t = Math.max(at, runFrom)
      closeSegment(s, t)
      mint(s, t, ev)
      s.desk.bankMs += t - runFrom
      s.desk.runStartedAt = null
      s.desk.status = 'paused'
      break
    }
    case 'desk/resume': {
      resumeDesk(s, ctx, ev)
      break
    }
    case 'desk/skipRest':
      leaveRest(s, ctx, ev, true, action.cut)
      break
    case 'desk/rest': {
      const d = s.desk
      // A superset's rest leads to another slot than the one it came from.
      if (!d.block || !d.plan || d.plan.mode === 'superset' || d.block.kind === 'rest' || action.block.kind !== 'rest') break
      if (d.status === 'running') closeSegment(s, now)
      mint(s, now, ev)
      d.restTask = { plan: structuredClone(d.plan), block: d.block }
      d.block = structuredClone(action.block)
      d.bankMs = Math.max(0, action.spentMs)
      d.status = 'running'
      d.runStartedAt = now
      openSegment(s, ctx, now)
      break
    }
    case 'desk/skip': {
      const { block, plan, status } = s.desk
      if (!block || !plan || status === 'idle') break
      if (status === 'running') closeSegment(s, now)
      mint(s, now, ev)
      const next = advanceDesk(s, ctx)
      if (!next) endSitting(s, now, ev, plan.mode === 'blitz' ? 'flow-clear' : 'complete')
      else startBlock(s, ctx, ev, next, now, true)
      break
    }
    case 'desk/standDown':
      if (s.desk.status !== 'idle') endSitting(s, now, ev, 'stood')
      break
    case 'desk/select':
    case 'desk/swap': {
      if (action.type === 'desk/select') {
        if (action.entryId && !s.entries.some(e => e.id === action.entryId && e.doneAt === null)) break
        if (action.ledgerId && !s.ledgers.some(l => l.id === action.ledgerId)) break
        if (action.leisureId && !s.leisure.some(x => x.id === action.leisureId && x.archivedAt === null)) break
        // A task and the couch run on one clock: picking one while the other runs changes only what the block is on.
        if (!action.mode && sharesClock(s) && (action.leisureId || s.desk.block?.kind === 'leisure')) {
          if (action.leisureId && s.desk.block?.leisureId === action.leisureId) {
            if (s.desk.status !== 'running') resumeDesk(s, ctx, ev)
            break
          }
          if (action.leisureId) swapAcross(s, ctx, ev, { entryId: null, ledgerId: null, leisureId: action.leisureId })
          else {
            const e = action.entryId ? s.entries.find((x) => x.id === action.entryId && x.doneAt === null) : undefined
            const ledgerId = e ? e.ledgerId : action.ledgerId ?? null
            const entryId = e ? e.id : ledgerId ? firstOpenInLedger(s, ledgerId, undefined, ctx.now)?.id ?? null : null
            if (!entryId && !ledgerId) break
            swapAcross(s, ctx, ev, { entryId, ledgerId, leisureId: null })
          }
          break
        }
        if (action.mode || action.leisureId || s.desk.block?.kind !== 'focus') {
          // A task picked in a rest of the flow goes on in the flow.
          deploy(s, ctx, ev, { ...action, mode: action.leisureId ? 'couch' : action.mode ?? (s.desk.plan?.mode === 'blitz' && action.entryId ? 'blitz' : 'pomodoro') })
          break
        }
      }
      const { block } = s.desk
      if (!block || block.kind !== 'focus') break
      let entryId = action.entryId ?? null
      let ledgerId = action.ledgerId ?? null
      if (entryId) {
        const e = s.entries.find((x) => x.id === entryId && x.doneAt === null)
        if (!e) break
        ledgerId = e.ledgerId
      } else if (ledgerId) {
        if (!s.ledgers.some((l) => l.id === ledgerId)) break
        entryId = firstOpenInLedger(s, ledgerId, undefined, ctx.now)?.id ?? null
      } else break
      swapTo(s, ctx, ev, entryId, ledgerId, true)
      break
    }
    case 'desk/tick':
      tick(s, ctx, ev)
      break
    case 'desk/claim': {
      const d = s.desk
      d.heldAt = null
      // Always later than the claim it follows: a computer whose clock runs ahead would otherwise go on
      // winning over everyone who acts after it.
      const words = wordsOf(s)
      const at = Math.max(now, (d.device?.at ?? 0) + 1, (words.at(-1)?.at ?? 0) + 1)
      // An agent acts by the settings that device last ran by; a person there, by what they are now.
      const { own, keeps }: ReturnType<typeof ownSays> = !action.asked ? ownSays(s) : d.device?.id === ctx.device ? d.device : {}
      d.device = { id: ctx.device, name: action.name, at, ...(action.asked ? { asked: true as const } : {}), ...(own ? { own } : {}), ...(keeps ? { keeps } : {}) }
      giveClaim(s, words, gone)
      break
    }
    case 'schedule/apply': {
      const commands = Array.isArray(action.commands) ? action.commands.slice(0, 10) : []
      let applied = 0
      let refused = 0
      for (const c of commands) {
        if (applyClerkCommand(s, ctx, c)) applied++
        else refused++
      }
      if (applied === 0 && refused === 0) break
      const line = cut(action.log.trim(), 200) || `clerk arranged ${applied} ${applied === 1 ? 'thing' : 'things'}`
      log(s, now, `${line}${refused ? `, ${refused} refused` : ''}`)
      break
    }
    case 'calendar/event-add': {
      const title = cut(action.title.trim(), 160)
      const entryId = action.entryId && s.entries.some((e) => e.id === action.entryId && e.doneAt === null) ? action.entryId : null
      const t = title || (entryId ? s.entries.find((e) => e.id === entryId)!.title : '')
      if (entryId && action.end <= now) break
      // It has that very pin: one that a task brought back with it, which an undo would make once more.
      if (entryId && s.calendar.events.some((x) => x.entryId === entryId && x.start === action.start && x.end === action.end)) break
      const e = newEvent({
        id: ctx.newId(), title: t, origin: action.origin === 'clerk' ? 'clerk' : 'user', entryId, start: action.start, end: action.end, createdAt: now, note: cut(action.note?.trim(), 400),
        ...(action.remindMin === undefined ? {} : { remindMin: leadOf(action.remindMin) }),
      }, action, s.settings.calendar.tz)
      if (e) s.calendar.events.push(e)
      break
    }
    case 'calendar/event-update': {
      const { entryId, ...p } = action.patch
      // A pin is of an open task.
      const held = entryId === undefined ? {} : { entryId: entryId && s.entries.some((x) => x.id === entryId && x.doneAt === null) ? entryId : null }
      s.calendar.events = changeEvents(s.calendar.events, action.id, { ...p, ...held }, action.scope, { tz: s.settings.calendar.tz, now, newId: ctx.newId }) ?? s.calendar.events
      break
    }
    case 'calendar/event-delete':
      s.calendar.events = dropEvents(s.calendar.events, action.id, action.scope, s.settings.calendar.tz, action.bare)
      break
    case 'calendar/event-put': {
      const { event } = action
      const entryId = event.entryId && s.entries.some((x) => x.id === event.entryId && x.doneAt === null) ? event.entryId : null
      s.calendar.events = putEvent(s.calendar.events, { ...event, entryId }, { tz: s.settings.calendar.tz, now, newId: ctx.newId }) ?? s.calendar.events
      break
    }
    case 'calendar/work-day': {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(action.day)) break
      const marks = (s.calendar.workMarks ?? []).filter((m) => m.day !== action.day)
      s.calendar.workMarks = [...marks, { day: action.day, off: !!action.off, at: now }].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-WORK_MARKS_KEEP)
      break
    }
    case 'calendar/pin': {
      const b = s.calendar.blocks.find((x) => x.id === action.blockId)
      if (!b || b.end <= now) break
      const e = s.entries.find((x) => x.id === b.entryId && x.doneAt === null)
      if (!e) break
      let start = Math.max(b.start, now)
      let end = b.end
      if (action.start !== undefined && action.end !== undefined && action.end > action.start && action.end > now) {
        start = Math.max(action.start, now)
        end = action.end
      }
      s.calendar.events.push({ id: ctx.newId(), title: e.title, origin: 'user', entryId: e.id, start, end, createdAt: now, seq: 0 })
      break
    }
    case 'calendar/feed-add': {
      const label = cut(action.label.trim(), 60)
      if (!label || !action.id || s.calendar.feeds.some((f) => f.id === action.id) || s.calendar.feeds.length >= FEEDS_CAP) break
      const feed: CalFeed = { id: action.id, label, titles: !!action.titles, createdAt: now, lastFetchedAt: null, error: null }
      if (action.by) Object.assign(feed, { by: cleanReaders(action.by), own: true })
      if (action.color && /^#[0-9a-f]{6}$/.test(action.color)) feed.color = action.color
      if (isGiven(feed)) s.calendar.feeds.push(feed)
      break
    }
    case 'calendar/feed-update': {
      const f = s.calendar.feeds.find((x) => x.id === action.id)
      if (!f) break
      if (action.patch.label !== undefined && action.patch.label.trim()) f.label = cut(action.patch.label.trim(), 60)
      if (action.patch.titles !== undefined) {
        f.titles = !!action.patch.titles
        if (!f.titles) for (const x of s.calendar.external) if (x.feedId === f.id) x.title = 'Busy'
      }
      if (action.patch.own !== undefined) f.own = !!action.patch.own
      if (action.patch.by) f.by = withReaders(f.by, cleanReaders(action.patch.by))
      // The last device that read it reads it no more.
      if (!isGiven(f)) {
        s.calendar.feeds = s.calendar.feeds.filter((x) => x !== f)
        s.calendar.external = s.calendar.external.filter((x) => x.feedId !== f.id)
      }
      break
    }
    case 'calendar/feed-remove':
      s.calendar.feeds = s.calendar.feeds.filter((x) => x.id !== action.id)
      s.calendar.external = s.calendar.external.filter((x) => x.feedId !== action.id)
      break
    case 'calendar/external': {
      const f = s.calendar.feeds.find((x) => x.id === action.feedId)
      if (!f) break
      const lo = now - 86_400_000
      const hi = now + 60 * 86_400_000
      const fresh = (Array.isArray(action.events) ? action.events : [])
        .filter((x) => x && typeof x.id === 'string' && x.id.startsWith(`${f.id}:`) && Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start && x.end > lo && x.start < hi)
        .slice(0, 500)
        .map((x) => ({ id: x.id, feedId: f.id, title: f.titles ? cut(String(x.title ?? 'Busy'), 120) : 'Busy', start: x.start, end: x.end, allDay: !!x.allDay, free: !!x.free }))
      s.calendar.external = [...s.calendar.external.filter((x) => x.feedId !== f.id), ...fresh]
      f.lastFetchedAt = action.fetchedAt
      f.error = action.error
      break
    }
    case 'settings/update': {
      const was = s.settings
      const settings = sanitiseSettings(setHere({ ...was, ...action.patch }, action.patch, ctx.device))
      if (action.patch.calendar) settings.calendar = blockedNow(was.calendar, settings.calendar)
      return { state: withOwn(forgetOwn(sayCommon({ ...s, settings }, was), was), ctx.device), events: ev }
    }
    case 'settings/scope': {
      let next = rescoped(s, action.key, action.scope, action.back)
      // This device's own from now on, so what it is here stays through a launch.
      if (next !== s && action.scope === 'device') next = { ...next, settings: setHere(next.settings, { [groupOf(action.key)]: true }, ctx.device) }
      return { state: withOwn(cleanSettings(next), ctx.device), events: ev }
    }
    case 'settings/order': {
      const patch = deviceOnly(action.patch)
      if (Object.keys(patch).length === 0) break
      s.deviceOrders = [...s.deviceOrders.filter((o) => now - o.at < ORDER_KEEP_MS), { id: ctx.newId(), at: now, device: action.device, patch }].slice(-ORDER_CAP)
      // What the account has for all is changed here and now, once, and every device that follows it hears so: but for
      // what the one device asked keeps to itself, which is changed there alone. The order is for that, and for an app
      // from before there was a choice (carryOut).
      const keeps = keptBy(s, action.device)
      const was = sanitiseSettings(commonSettings(s))
      const { common } = sayCommon({ ...s, settings: sanitiseSettings(mergeSettings(was, patchWithout(patch, (key) => keeps.includes(key)))) }, was)
      if (common) s.common = common
      break
    }
  }
  seekChore(s, ctx)
  if (action.type !== 'desk/claim' && action.type !== 'desk/tick') giveWord(state, s, ctx, action.type === 'desk/pause' ? Math.min(action.at ?? now, now) : now, action.type.startsWith('desk/'))
  return { state: s, events: ev }
}

// ---------------------------------------------------------------- desk

function deploy(s: MayorlyState, ctx: Ctx, ev: HudEvent[], opts: DeployOpts) {
  const now = ctx.now
  const plan = initialPlan(s, opts, ctx.random, ctx.now)
  if (!plan) {
    ev.push({ type: 'notice', at: now, text: opts.mode === 'blitz' ? (opts.today ? 'Nothing for today' : 'Flow is empty') : opts.mode === 'couch' ? 'Pick something from the couch list' : 'Superset has no slots' })
    return
  }
  const next = firstBlock(s, plan, ctx.now)
  const d = s.desk
  const samePlan = (p: typeof plan | null) => p?.mode === plan.mode && p.supersetId === plan.supersetId
  const resting = restSession(s)
  if (resting && samePlan(resting.plan) && sameTask(resting.block, next)) {
    leaveRest(s, ctx, ev, true)
    return
  }
  // In the flow already: from here on it goes down today's alone, or all of it again.
  if (d.plan?.mode === 'blitz' && plan.mode === 'blitz') {
    if (plan.today) d.plan.today = true
    else delete d.plan.today
  }
  // Picking a task again is a resume, not a second copy with a fresh clock.
  if (d.status !== 'idle' && samePlan(d.plan) && sameTask(d.block, next)) {
    resumeDesk(s, ctx, ev)
    return
  }
  const held = switchSession(s)
  if (held && samePlan(held.plan) && sameTask(held.block, next)) {
    bringBack(s, ctx, ev, held)
    return
  }
  if (plan.mode === 'couch') {
    // Each whole tomato of couch time costs a coin, so sitting down needs one. Nothing is earned on the couch.
    if (balanceOf(s) < COUCH_COINS_PER_TOMATO) {
      ev.push({ type: 'notice', at: now, text: 'No coins: a tomato at the desk buys a tomato on the couch' })
      return
    }
    // The couch is its own sitting; whatever was running is parked for the quick switch.
    park(s, now, ev)
    const sittingId = ctx.newId()
    s.sittings.push({ id: sittingId, startedAt: now, endedAt: null, tomatoMs: timersOf(s).focusMin * 60_000, focusMs: 0, tomatoes: 0, ledgerTomatoes: {}, tokens: 0 })
    s.desk.sittingId = sittingId
    s.desk.plan = plan
    const block = firstBlock(s, plan, ctx.now)
    if (!block) {
      endSitting(s, now, ev, 'complete')
      return
    }
    startBlock(s, ctx, ev, block, now, true)
    return
  }
  // Whatever was running is parked for the quick switch; the new plan is a sitting of its own.
  park(s, now, ev)
  if (!s.desk.sittingId) {
    const id = ctx.newId()
    s.sittings.push({
      id,
      startedAt: now,
      endedAt: null,
      tomatoMs: timersOf(s).focusMin * 60_000,
      focusMs: 0,
      tomatoes: 0,
      ledgerTomatoes: {},
      tokens: 0,
    })
    s.desk.sittingId = id
  }
  s.desk.plan = plan
  const block = firstBlock(s, plan, ctx.now)
  if (!block) {
    endSitting(s, now, ev, 'complete')
    return
  }
  startBlock(s, ctx, ev, block, now, true)
}

/** `force`: it starts whatever the settings say; `waits`: it does not, whatever they say. */
function startBlock(s: MayorlyState, ctx: Ctx, ev: HudEvent[], block: Block, at: number, force: boolean, waits = false) {
  if (block.kind === 'leisure' && (!s.desk.sittingId || balanceOf(s) < COUCH_COINS_PER_TOMATO)) {
    // A leisure block needs a coin in hand to start; each tomato of it is charged as it completes.
    ev.push({ type: 'notice', at, text: 'Out of coins: back to the desk' })
    endSitting(s, at, ev, 'complete')
    return
  }
  // With nobody at the computer a rest may run, and nothing after it: work and the couch wait for somebody to be there.
  const timers = timersOf(s)
  const auto = !waits && (force || (block.kind === 'rest' ? timers.autoStartRest : timers.autoStartFocus && awaySince(s.desk) === null))
  s.desk.block = block
  if (block.kind !== 'rest') {
    s.desk.restTask = null
    ripens(s, s.desk.sittingId, block)
  } else askChore(s, block, at)
  s.desk.bankMs = 0
  if (auto) {
    s.desk.status = 'running'
    s.desk.runStartedAt = at
    openSegment(s, ctx, at)
  } else {
    s.desk.status = 'ready'
    s.desk.runStartedAt = null
  }
  ev.push({ type: 'block', at, block, started: auto })
}

/**
 * A tomato is as long as the focus block it grows in. A block that begins says so when the sitting began under another
 * length: a phone's 25 minutes carried on at a computer with 50, or Focus changed since. What ran before keeps its own.
 */
function ripens(s: MayorlyState, sittingId: Id | null, block: Block) {
  const tomatoMs = timersOf(s).focusMin * 60_000
  delete block.tomatoMs
  if (tomatoMs !== (s.sittings.find((x) => x.id === sittingId)?.tomatoMs ?? tomatoMs)) block.tomatoMs = tomatoMs
}

/** A rest asks for a chore as it gets on the desk, whether it starts by itself or waits for you. */
function askChore(s: MayorlyState, block: Block, at: number) {
  const chore = choreFor(s, at)
  if (chore === undefined) return
  block.chore = { id: chore?.id ?? null, at }
  if (chore) chore.askedAt = at
}

/**
 * And goes on asking (MAYOR-112): for the next one once it is done or gone from the list, and for one that came onto the list
 * after it began with nothing to ask. Only on the device the rest is on, whoever changed the list.
 */
function seekChore(s: MayorlyState, ctx: Ctx) {
  const { block, device } = s.desk
  if (!block || (device && device.id !== ctx.device) || !seeksChore(s, ctx.now)) return
  const a = askedChore(s)
  const did = a?.done ? { id: a.chore!.id, at: a.chore!.doneAt! } : null
  // Later than the last one was done, so one that is owed twice is asked for anew.
  askChore(s, block, Math.max(ctx.now, (did?.at ?? 0) + 1))
  if (did && block.chore) block.chore.did = did
}

/** A chore on the list: a new one, or one that was taken off or done and is wanted again, at its end. Null when it is on it already, or the list is full. */
function addChore(s: MayorlyState, ctx: Ctx, it: { title: string; repeat?: ChoreRepeat | null; due?: string | null; adds?: boolean }, byClerk = false): Chore | null {
  const now = ctx.now
  const title = choreTitle(it.title)
  const list = choresOf(s)
  if (!title || list.length >= CHORES_CAP || choreNamed(list, title)) return null
  // Taken off before, or done, it is the same one again. A chore that was given another name since keeps the id.
  const id = choreId(title)
  const was = s.chores.find((c) => c.id === id)
  const again = was && (was.removedAt !== null || choreOver(was)) ? was : null
  const doneAt = cleanRepeat(it.repeat) ? again?.doneAt ?? null : null
  const tz = s.settings.calendar.tz
  const set = choreSet(it.repeat, it.due, choreDay(now, tz), doneAt === null ? null : choreDay(doneAt, tz))
  const chore: Chore = {
    id: was && !again ? ctx.newId() : id, title, ...set, ...(set.repeat ? { adds: it.adds === true } : {}), ...(byClerk ? { byClerk: true as const } : {}), before: null,
    createdAt: now, seq: (again?.seq ?? 0) + 1, askedAt: again?.askedAt ?? null, doneAt, removedAt: null,
  }
  const kept = (c: Chore) => now - (c.removedAt ?? (choreOver(c) ? c.doneAt! : now)) < CHORE_FORGET_MS
  s.chores = [...s.chores.filter((c) => c.id !== chore.id && kept(c)), chore]
  return chore
}

/** A chore out of a line somebody wrote: when it comes up is what the line says, and otherwise it is done once. */
const saidChore = (s: MayorlyState, line: string, now: number) => (({ title, when }) => ({ title, repeat: when?.repeat, due: when?.due }))(choreLine(line, choreToday(s, now)))

/** Time on the desk stays with a task: one like this can be no event and no chore any more. */
export const workedOn = (s: MayorlyState, id: Id): boolean => deskHolds(s, id) || everOn(s, id)

/** An entry that is something else from here on: in the trash, as a delete leaves it, so a merge keeps it out and Restore brings the task back. */
function putAway(s: MayorlyState, e: Entry, now: number) {
  const was = stands(s, e, now, true)
  s.entries = released(s.entries.filter((x) => x.id !== e.id))
  tidyCalendar(s, e.id)
  for (const ss of s.supersets) ss.slots = ss.slots.filter((sl) => !(sl.target.kind === 'entry' && sl.target.entryId === e.id))
  s.trash = [...purgedTrash(s, now).filter((t) => t.id !== e.id), { ...e, was, deletedAt: now }]
}

/** How long the block on the desk has run by `at`. */
const spent = (d: MayorlyState['desk'], at: number) => d.bankMs + (d.status === 'running' && d.runStartedAt !== null ? Math.max(0, at - d.runStartedAt) : 0)

/**
 * Every block has an end. One an app from before 2026-12-27 began in a blitz may have none, or be past it (it counted
 * up, or ran over its estimate): as somebody next does something there it ends with the focus block it has got to.
 */
function timed(s: MayorlyState, block: Block, spentMs: number) {
  if (block.durationMs !== null && block.durationMs >= spentMs) return
  const focus = timersOf(s).focusMin * 60_000
  block.durationMs = focus * (Math.floor(spentMs / focus) + 1)
}

function resumeDesk(s: MayorlyState, ctx: Ctx, ev: HudEvent[]) {
  const d = s.desk
  if ((d.status !== 'paused' && d.status !== 'ready') || !d.block) return
  timed(s, d.block, d.bankMs)
  d.status = 'running'
  d.runStartedAt = ctx.now
  openSegment(s, ctx, ctx.now)
  if (d.bankMs === 0) ev.push({ type: 'block', at: ctx.now, block: d.block, started: true })
}

/**
 * Moves the running block to another entry or ledger, the clock where it is. `resume` is for
 * a swap you asked for: a desk on hold or waiting comes back running on the new task, one
 * act instead of two. Swaps the desk makes on its own (the next entry after a clear) leave
 * a hold alone.
 */
/**
 * Tasks and the couch share one clock. While a block is on (not a rest), a couch item can take a
 * task's place, or the other way round, without a new block: the time already run stays, only what
 * it is on changes. In a superset the slot keeps its place in the round, and the flow its place in the list.
 */
export function sharesClock(s: MayorlyState): boolean {
  const { plan, block, status } = s.desk
  return status !== 'idle' && !!plan && !!block && (block.kind === 'focus' || block.kind === 'leisure')
}

/**
 * The block changes between a task and a couch item where it stands, the clock untouched. The
 * plan follows, so the next block after a rest is the same kind of thing. A block that finishes
 * on the couch costs its coin as any couch block does; one left before the end costs nothing.
 */
function swapAcross(s: MayorlyState, ctx: Ctx, ev: HudEvent[], to: { entryId: Id | null; ledgerId: Id | null; leisureId?: Id | null }) {
  const d = s.desk
  const block = d.block
  const plan = d.plan
  if (!block || !plan) return
  const item = to.leisureId ? s.leisure.find((x) => x.id === to.leisureId && x.archivedAt === null) : undefined
  if (to.leisureId && !item) return
  if (item && balanceOf(s) < COUCH_COINS_PER_TOMATO) {
    ev.push({ type: 'notice', at: ctx.now, text: 'No coins: a tomato at the desk buys a tomato on the couch' })
    return
  }
  const now = ctx.now
  const running = d.status === 'running'
  const starting = !running && (d.status === 'paused' || d.status === 'ready')
  timed(s, block, spent(d, now))
  if (running) closeSegment(s, now)
  mint(s, now, ev)
  d.previous = block.kind === 'leisure'
    ? { entryId: null, ledgerId: null, leisureId: block.leisureId ?? null }
    : block.entryId || block.ledgerId ? { entryId: block.entryId, ledgerId: block.ledgerId } : null
  if (item) {
    block.kind = 'leisure'
    block.leisureId = item.id
    block.entryId = null
    block.ledgerId = null
    block.label = item.title
    // A pomodoro or the flow becomes the couch's cadence and back; a superset keeps its round and slot.
    if (plan.mode !== 'superset') {
      if (plan.mode === 'blitz') plan.flow = true
      plan.mode = 'couch'
      plan.leisureId = item.id
    }
  } else {
    block.kind = 'focus'
    delete block.leisureId
    block.entryId = to.entryId
    block.ledgerId = to.ledgerId
    block.label = ledgerLabel(s, to.ledgerId)
    if (plan.mode !== 'superset') {
      plan.mode = plan.flow ? 'blitz' : 'pomodoro'
      delete plan.flow
      plan.leisureId = null
      plan.anchorEntryId = to.entryId
      plan.anchorLedgerId = to.ledgerId
    }
  }
  if (starting) {
    d.status = 'running'
    d.runStartedAt = now
  }
  if (running || starting) openSegment(s, ctx, now)
  ev.push({ type: 'swap', at: now, ledgerId: block.ledgerId, entryId: block.entryId })
}

/** One entry at a time on focus and rest: a pomodoro, which stays in its ledger, and the flow, which goes down the list. */
const cycles = (plan: Plan | null | undefined): plan is Plan => plan?.mode === 'pomodoro' || plan?.mode === 'blitz'

function swapTo(s: MayorlyState, ctx: Ctx, ev: HudEvent[], entryId: Id | null, ledgerId: Id | null, resume = false) {
  const d = s.desk
  const block = d.block
  if (!block) return
  const now = ctx.now
  const running = d.status === 'running'
  const starting = !running && resume && (d.status === 'paused' || d.status === 'ready')
  timed(s, block, spent(d, now))
  if (running) closeSegment(s, now)
  mint(s, now, ev)
  // What the desk leaves is what the quick switch brings back.
  if (block.entryId !== entryId || block.ledgerId !== ledgerId) {
    d.previous = block.entryId || block.ledgerId ? { entryId: block.entryId, ledgerId: block.ledgerId } : null
  }
  block.entryId = entryId
  block.ledgerId = ledgerId
  block.label = ledgerLabel(s, ledgerId)
  if (cycles(d.plan)) {
    d.plan.anchorEntryId = entryId
    d.plan.anchorLedgerId = ledgerId
  }
  if (starting) {
    d.status = 'running'
    d.runStartedAt = now
  }
  if (running || starting) openSegment(s, ctx, now)
  ev.push({ type: 'swap', at: now, ledgerId, entryId })
}

function completeEntry(s: MayorlyState, ctx: Ctx, ev: HudEvent[], id: Id) {
  const now = ctx.now
  const e = s.entries.find((x) => x.id === id)
  if (!e || e.doneAt !== null) return
  // Settle the last interval before marking the entry cleared or changing the desk. Off the desk it has none, and
  // what the desk is on is settled by its own clock: the connector clears on a copy whose open run may be hours old.
  if (s.desk.block?.entryId === id) {
    if (s.desk.status === 'running') closeSegment(s, now)
    mint(s, now, ev)
  }
  e.tomatoes = unharvestedTomatoes(s, id, now)
  e.history = [...completionHistory(s, e), {
    id: ctx.newId(), at: now, kind: 'cleared',
    snapshot: { title: e.title, ledgerId: e.ledgerId, notes: e.notes, subtasks: structuredClone(e.subtasks ?? []) },
  }]
  forgetStood(s, now)
  e.was = stands(s, e, now)
  e.doneAt = now
  ev.push({ type: 'cleared', at: now, entryId: e.id, title: e.title })
  // The harvest: every tomato grown on the entry pays out now.
  const grown = e.tomatoes ?? 0
  if (grown > 0) {
    // The ledger it is cleared from decides whether the crop pays.
    const amount = ledgerPays(s, e.ledgerId) ? grown * tokensForTomato(1) : 0
    const sittingId = s.desk.sittingId ?? e.id
    // Named by the tomatoes it pays for, not by when: an entry cleared here and by an agent before
    // either copy heard of the other is one harvest.
    s.tokens.push({ id: `${e.id}:harvest:${harvestedTomatoes(s, e.id)}`, at: now, amount, reason: 'harvest', tomatoes: grown, sittingId, entryId: e.id })
    const sitting = s.sittings.find((x) => x.id === s.desk.sittingId)
    if (sitting) sitting.tokens += amount
    e.tomatoes = 0
    e.harvestedAt = now
    ev.push({ type: 'harvest', at: now, entryId: e.id, title: e.title, tomatoes: grown, tokens: amount })
  }
  comeAgain(s, e, now)
  // What waited for this one is in the flow again, and may be what the desk goes on with.
  s.entries = released(s.entries)
  if (s.desk.block?.entryId === id) moveOn(s, ctx, ev)
}

/** Cleared, one that comes back leaves the next in its place, put off until its day. */
function comeAgain(s: MayorlyState, e: Entry, now: Epoch) {
  const next = e.repeat ? nextRound(e, now, s.settings.calendar.tz) : null
  if (!next || s.entries.some((x) => x.id === next.id)) return
  // It was there before, and went as this one was opened again, or by hand.
  const gone = s.trash.find((t) => t.id === next.id)
  if (gone) {
    s.trash = s.trash.filter((t) => t.id !== next.id)
    next.restoredAt = Math.max(now, gone.deletedAt + 1)
  }
  s.entries.push(next)
}

/** What somebody changed of an entry. Moving one the clerk filed teaches it. */
function updateEntry(s: MayorlyState, ctx: Ctx, ev: HudEvent[], id: Id, p: EntryPatch) {
  const now = ctx.now
  const e = s.entries.find((x) => x.id === id)
  if (!e) return
  if (p.title !== undefined && p.title.trim()) e.title = p.title.trim()
  if (typeof p.heard === 'number' && p.heard <= now) e.heard = Math.max(e.heard ?? 0, p.heard)
  const had = { level: e.level, sectionId: e.sectionId, tags: e.tags, estimateMin: e.estimateMin }
  const rang = e.remindAt && e.remindAt <= now ? wallClock(e.remindAt, s.settings.calendar.tz).minutes : null
  planPatch(e, p, s.settings.calendar.tz)
  if (p.repeat !== undefined) Object.assign(e, repeatSet(e, p.repeat, now, s.settings.calendar.tz, p.due !== undefined))
  // Put off once it has rung, it rings later this time alone; a time set ahead of that is the time from now on.
  if (p.remindAt !== undefined) {
    if (e.repeat && p.remindAt && rang !== null) e.ringMin ??= rang
    else delete e.ringMin
  }
  if (p.ledgerId !== undefined) {
    const to = validLedger(s, p.ledgerId)
    // On its way through the ledgers with ] it has taught the first one it came to: what is meant is where it ends.
    const taught = e.clerkFiled ? undefined : s.houseRules.find((r) => r.learnedFrom && !r.learnedFrom.chore && !r.learnedFrom.fill && r.learnedFrom.title === e.title && r.learnedFrom.toLedgerId === e.ledgerId && now - r.createdAt < STILL_MOVING_MS)
    // Moving an entry the clerk filed is a correction: it becomes a house rule.
    if (e.clerkFiled && to !== e.clerkFiled.ledgerId) {
      const ruleId = learnRule(s, ctx, e.title, e.clerkFiled.ledgerId, to)
      log(s, now, `house rule learned: '${brief(e.title)}' -> ${ledgerCode(s, to)}, not ${ledgerCode(s, e.clerkFiled.ledgerId)}`)
      ev.push({ type: 'clerk-wonders', at: now, entryId: e.id, ruleId, title: e.title, ledgerId: to, fromLedgerId: e.clerkFiled.ledgerId, reason: 'moved' })
    } else if (taught && to !== e.ledgerId) {
      const from = taught.learnedFrom!.fromLedgerId
      s.houseRules = s.houseRules.filter((r) => r !== taught)
      if (to !== from) learnRule(s, ctx, e.title, from, to)
    }
    delete e.clerkFiled
    moveInto(s, e, to)
  }
  rankPatch(s, e, p)
  if (p.alarm !== undefined) {
    if (p.alarm === true) e.alarm = true
    else delete e.alarm
  }
  quietAlarm(e, s.settings.calendar.tz)
  if (p.place !== undefined) {
    const place = cleanPlace(p.place)
    if (place) e.place = place
    else delete e.place
  }
  if (p.estimateMin !== undefined) e.estimateMin = clampEstimate(p.estimateMin)
  if (p.tags !== undefined) {
    const tags = cleanTags(p.tags)
    if (tags.length) e.tags = tags
    else delete e.tags
  }
  // In another ledger it stands under another heading: that corrects nothing, and is the person's from here on.
  if (p.ledgerId !== undefined && e.filled) e.filled = e.filled.filter((k) => k !== 'section')
  if (e.filled) correctFill(s, ctx, e, corrected(had, e, e.filled))
  const b = s.desk.block
  if (b?.entryId === e.id) {
    b.ledgerId = e.ledgerId
    b.label = ledgerLabel(s, e.ledgerId)
  }
  if (p.wait !== undefined) {
    const wait = cleanWait(p.wait, now)
    const other = wait?.on ? s.entries.find((x) => x.id === wait.on && x.doneAt === null) : undefined
    if (!wait) delete e.wait
    // One that is done, gone or itself, or that waits for this one: there is nothing to wait for there.
    else if (!wait.on || (other && !waitsInRound(s, e.id, other.id))) {
      e.wait = wait
      // Out of the flow, it is off the desk too, which goes on as when one is deleted. Its time stays with it.
      if (s.desk.block?.entryId === e.id) leaveDeleted(s, ctx, ev, e.id, e.ledgerId)
    }
  }
}
/** An entry into another ledger, or the tray: under the section of the same name there, else under none. How much it matters stays as it is. */
function moveInto(s: MayorlyState, e: Entry, to: Id | null) {
  e.ledgerId = to
  if (e.sectionId) e.sectionId = sectionIn(s.ledgers, to, e.sectionId)
}
/** How much an entry matters and the section it stands in, each checked; a section its ledger does not have changes nothing. Taken off, either is there and null, or this would look like an app that knows of neither (rankBack). */
function rankPatch(s: MayorlyState, e: Entry, p: Pick<EntryPatch, 'level' | 'sectionId'>) {
  if (p.level !== undefined) {
    const level = cleanLevel(p.level)
    if (level) e.level = level
    else if (e.level && p.level === null) e.level = null
  }
  if (p.sectionId !== undefined) {
    const to = sectionIn(s.ledgers, e.ledgerId, p.sectionId)
    if (to) e.sectionId = to
    else if (e.sectionId && p.sectionId === null) e.sectionId = null
  }
}
/** A ledger's sections as they are now. The tasks under one that went stand under none, those that were cleared as well. */
function setSections(s: MayorlyState, l: Ledger, to: Section[]) {
  const [had, has] = [l.sections ?? [], new Set(to.map((x) => x.id))]
  if (sameValue(had, to)) return
  l.sections = to
  if (had.some((x) => !has.has(x.id))) for (const e of s.entries) if (e.sectionId && e.ledgerId === l.id && !has.has(e.sectionId)) e.sectionId = null
  // As any other change of a ledger: one the clerk started is the person's from here on.
  l.handWritten = true
}
/** With no time left to ring at it is no alarm: one put there later must not wake anybody who only asked to be reminded. */
function quietAlarm(e: Entry | undefined, tz: string) {
  if (e?.alarm && !ringable(e, tz)) delete e.alarm
}
/** Moved again so soon after it taught a rule, it is one correction still being made. */
const STILL_MOVING_MS = 5 * 60_000

function deleteEntry(s: MayorlyState, ctx: Ctx, ev: HudEvent[], id: Id) {
  const e = s.entries.find((x) => x.id === id)
  if (!e) return
  if (s.desk.block?.entryId === e.id) leaveDeleted(s, ctx, ev, e.id, e.ledgerId)
  const was = stands(s, e, ctx.now, true)
  s.entries = released(s.entries.filter((x) => x.id !== e.id))
  tidyCalendar(s, e.id)
  for (const ss of s.supersets) ss.slots = ss.slots.filter((sl) => !(sl.target.kind === 'entry' && sl.target.entryId === e.id))
  // Into the trash, not gone: its time and tomatoes wait with it for thirty days.
  s.trash = [...purgedTrash(s, ctx.now).filter((t) => t.id !== e.id), { ...e, was, deletedAt: ctx.now }]
}

/** A lead in whole minutes, a week at most; null is never. */
/** The line asks to be reminded, so what it became rings as it begins. */
const remindsOf = (s: MayorlyState, line: string, now: number) => !!reminderLine(line, now, s.settings.calendar.tz, s.settings.reminders.morningMin)

/** The line asks for an alarm, which only a task can be. */
const asksAlarm = (s: MayorlyState, line: string, now: number) => !!readLine(line, s.ledgers, now, s.settings.calendar.tz, s.settings.reminders.morningMin).alarm

/** When a captured line is to be done: out of the title it was given, else out of the words as they were typed. */
function readWhen(s: MayorlyState, called: string, line: string, now: number): Pick<Filing, 'title' | 'estimateMin' | 'due' | 'notBefore' | 'remindAt' | 'repeat' | 'alarm' | 'level'> {
  const tz = s.settings.calendar.tz
  const typed = readLine(line, s.ledgers, now, tz, s.settings.reminders.morningMin)
  // How much it matters is out of the title too, where the clerk left it in.
  const title = (typed.level !== undefined && levelIn(called, s.ledgers, now, tz, s.settings.reminders.morningMin)?.text) || called
  return { ...whenRead(s, title, typed, now), ...(typed.level !== undefined ? { level: typed.level } : {}) }
}
function whenRead(s: MayorlyState, title: string, typed: Filing & { said?: string }, now: number): Pick<Filing, 'title' | 'estimateMin' | 'due' | 'notBefore' | 'remindAt' | 'repeat' | 'alarm'> {
  const tz = s.settings.calendar.tz
  const own = reminderLine(title, now, tz, s.settings.reminders.morningMin) ?? whenLine(title, now, tz)
  // What comes back says so in the words as they were typed; a title may still have them.
  if (typed.repeat) return { title: repeatLine(title, now, tz)?.title ?? own.title, estimateMin: typed.estimateMin, due: typed.due ?? null, notBefore: typed.notBefore ?? null, repeat: typed.repeat, ...(typed.remindAt ? { remindAt: typed.remindAt } : {}), ...(typed.alarm ? { alarm: true } : {}) }
  // Asked to be reminded of: the words as they were typed say when, whatever the clerk made of them.
  if (typed.remindAt) return { title: own.title, estimateMin: typed.estimateMin, due: typed.due ?? null, notBefore: typed.notBefore ?? null, remindAt: typed.remindAt, ...(typed.alarm ? { alarm: true } : {}) }
  return { title: own.title, estimateMin: typed.estimateMin, due: own.said ? own.due ?? null : typed.due ?? null, notBefore: own.said ? own.notBefore ?? null : typed.notBefore ?? null }
}

/** The desk leaves an entry that is deleted, for the next in its ledger, or in the flow, or that ledger's own time. */
function leaveDeleted(s: MayorlyState, ctx: Ctx, ev: HudEvent[], id: Id, ledgerId: Id | null) {
  const { plan, block } = s.desk
  const next = plan?.mode === 'blitz' ? nextOfFlow(s, id, ctx.now, plan) : plan?.mode === 'superset' || plan?.mode === 'pomodoro' ? firstOpenInLedger(s, ledgerId, id, ctx.now) : null
  swapTo(s, ctx, ev, next?.id ?? null, next?.ledgerId ?? block?.ledgerId ?? null)
}

/** The desk leaves an entry that is cleared, for what its plan has next. */
function moveOn(s: MayorlyState, ctx: Ctx, ev: HudEvent[]) {
  const now = ctx.now
  const d = s.desk
  if (!d.block?.entryId || !d.plan) return
  const id = d.block.entryId
  const mode = d.plan.mode

  if (mode === 'blitz') {
    // The block goes on where it is, on the next of the flow.
    const next = nextOfFlow(s, id, ctx.now, d.plan)
    if (next) swapTo(s, ctx, ev, next.id, next.ledgerId)
    else endSitting(s, now, ev, 'flow-clear')
    return
  }
  if (mode === 'superset') {
    const ss = s.supersets.find((x) => x.id === d.plan!.supersetId)
    if (ss?.onClear === 'next-slot') {
      if (d.status === 'running') closeSegment(s, now)
      mint(s, now, ev)
      const next = advanceDesk(s, ctx)
      if (!next) endSitting(s, now, ev, 'complete')
      else startBlock(s, ctx, ev, next, now, false)
      return
    }
    const next = firstOpenInLedger(s, d.block.ledgerId, undefined, ctx.now)
    swapTo(s, ctx, ev, next?.id ?? null, d.block.ledgerId)
    return
  }
  // Pomodoro stays in the ledger you were working; only a ledger-less plan follows the flow.
  const stay = d.plan.anchorLedgerId
  const next = stay ? firstOpenInLedger(s, stay, undefined, ctx.now) : nextInFlow(s, id, undefined, ctx.now)
  swapTo(s, ctx, ev, next?.id ?? null, next?.ledgerId ?? stay ?? null)
}

/**
 * A couch item cleared, as Alt+C clears a task: done with it, so it leaves the list. On the desk, the
 * block goes back to the task the couch was swapped in from, on the same clock (the couch time so
 * far is charged as any swap charges it); with no task to go back to, or during a rest, you stand up.
 */
function clearLeisure(s: MayorlyState, ctx: Ctx, ev: HudEvent[], id: Id) {
  const it = s.leisure.find((x) => x.id === id && x.archivedAt === null)
  if (!it) return
  ev.push({ type: 'cleared', at: ctx.now, entryId: null, leisureId: id, title: it.title })
  leaveCouch(s, ctx, ev, id)
  it.archivedAt = ctx.now
  it.doneAt = ctx.now
}

/** The desk leaves a couch item that is done with. */
function leaveCouch(s: MayorlyState, ctx: Ctx, ev: HudEvent[], id: Id) {
  const d = s.desk
  const live = d.block?.kind === 'leisure' && d.block.leisureId === id
  const back = live ? switchBack(s) : null
  if (live && back && (back.entryId || back.ledgerId)) {
    swapAcross(s, ctx, ev, { entryId: back.entryId, ledgerId: back.ledgerId, leisureId: null })
    s.desk.previous = null
  } else if (live || onCouch(s) === id) endSitting(s, ctx.now, ev, 'stood')
}

/**
 * This device's desk after a sync, off a task that is no longer there to do: cleared or deleted on one device while
 * another put it on the desk, before either had heard. It moves on as it does when that is done at the desk itself.
 */
function offGone(state: MayorlyState, ctx: Ctx, clerk: Clerk): MayorlyState {
  const { device, heldAt } = state.desk
  if (heldAt !== null || device?.id !== ctx.device || !onGone(state)) return state
  // Its blocks up to now first: a phone's have gone on turning over unseen.
  const ran = reduce(state, { type: 'desk/tick' }, ctx, clerk).state
  if (!onGone(ran)) return ran
  const s = movedOff(ran, ctx)
  giveWord(ran, s, ctx, ctx.now, false)
  return s
}

/** The desk on what comes after the task it is on, which is gone. One that stood still goes on standing. */
function movedOff(state: MayorlyState, ctx: Ctx): MayorlyState {
  const s = draft(state)
  const { entryId, ledgerId } = s.desk.block!
  const leisureId = onCouch(s)
  if (leisureId) leaveCouch(s, ctx, [], leisureId)
  else if (s.entries.some((x) => x.id === entryId)) moveOn(s, ctx, [])
  else leaveDeleted(s, ctx, [], entryId!, ledgerId)
  if (state.desk.status !== 'running' && s.desk.status === 'running') {
    s.segments = s.segments.filter((x) => x.end !== null)
    s.desk = { ...s.desk, status: state.desk.status, runStartedAt: null }
  }
  return s
}

/** The couch item the desk is on, or goes back to after the rest it is in. */
const onCouch = ({ desk: { block, restTask, plan } }: MayorlyState): Id | null | undefined =>
  block?.kind === 'rest' ? (restTask ? restTask.block.leisureId : plan?.leisureId) : block?.leisureId

/** The desk is on an entry that is cleared or gone, or a couch item off the list. A rest finds the next entry by itself. */
function onGone(s: MayorlyState): boolean {
  const [entryId, leisureId] = [s.desk.block?.entryId, onCouch(s)]
  return (!!entryId && !s.entries.some((x) => x.id === entryId && x.doneAt === null))
    || (!!leisureId && !s.leisure.some((x) => x.id === leisureId && x.archivedAt === null))
}

function endSitting(s: MayorlyState, at: number, ev: HudEvent[], reason: 'stood' | 'complete' | 'flow-clear') {
  const d = s.desk
  if (d.status === 'running') closeSegment(s, at)
  mint(s, at, ev)
  const sitting = s.sittings.find((x) => x.id === d.sittingId)
  if (sitting) {
    sitting.endedAt = at
    ev.push({ type: 'sitting-end', at, reason, ...(d.plan?.today ? { today: true as const } : {}), focusMs: sitting.focusMs, tomatoes: sitting.tomatoes, tokens: sitting.tokens })
  }
  const held = d.holster ? taskSession(s, d.holster) : null
  s.desk = { status: 'idle', sittingId: null, plan: null, block: null, runStartedAt: null, bankMs: 0, holster: null, previous: null, device: s.desk.device, heldAt: null, ...(s.desk.away !== undefined ? { away: s.desk.away } : {}) }
  // The parked session comes back, paused where it was.
  if (held) restore(s, null, held, at, false)
}

function validTheme(t: unknown): LedgerTheme {
  return (LEDGER_THEMES as readonly string[]).includes(String(t)) ? (t as LedgerTheme) : 'amber'
}

/** Where a swap-back would go: the entry before the last swap, or its ledger when that entry is gone. Null when there is none. */
export function switchBack(s: MayorlyState): { entryId: Id | null; ledgerId: Id | null; leisureId?: Id | null } | null {
  const d = s.desk
  const p = d.previous ?? null
  const block = restSession(s)?.block ?? d.block
  if (!p || !block) return null
  // The couch and a task trade places on one clock (sharesClock); a rest resolves to its task first.
  const oneClock = !!d.plan && (block.kind === 'focus' || block.kind === 'leisure')
  if (p.leisureId) {
    const item = s.leisure.find((x) => x.id === p.leisureId && x.archivedAt === null)
    return oneClock && item && block.leisureId !== item.id ? { entryId: null, ledgerId: null, leisureId: item.id } : null
  }
  if (block.kind !== 'focus' && !(oneClock && block.kind === 'leisure')) return null
  let entryId: Id | null = null
  let ledgerId: Id | null = null
  const e = p.entryId ? s.entries.find((x) => x.id === p.entryId && x.doneAt === null) : undefined
  if (e) {
    entryId = e.id
    ledgerId = e.ledgerId
  } else if (p.ledgerId && s.ledgers.some((l) => l.id === p.ledgerId)) {
    // The entry is gone: its ledger, on the next open entry there if that is not where we are.
    ledgerId = p.ledgerId
    const next = firstOpenInLedger(s, p.ledgerId)
    entryId = next && next.id !== block.entryId ? next.id : null
  }
  if ((!entryId && !ledgerId) || (entryId === block.entryId && ledgerId === block.ledgerId)) return null
  return { entryId, ledgerId }
}

/** Task identity ignores a session's clock and mode. Rest handling belongs to its plan. */
function sameTask(a: Block | null, b: Block | null): boolean {
  if (!a || !b || a.kind !== b.kind || a.kind === 'rest') return false
  if (a.kind === 'leisure') return !!a.leisureId && a.leisureId === b.leisureId
  return a.entryId ? a.entryId === b.entryId : !b.entryId && a.ledgerId === b.ledgerId
}

/** An old save can contain a parked copy of the current task. It is not a switch target. */
export function switchSession(s: MayorlyState): HeldSession | null {
  const held = s.desk.holster ? taskSession(s, s.desk.holster) : null
  const current = restSession(s)?.block ?? s.desk.block
  return held && !sameTask(current, held.block) ? held : null
}

function bringBack(s: MayorlyState, ctx: Ctx, ev: HudEvent[], held: HeldSession) {
  if (held.block.kind === 'leisure' && balanceOf(s) < COUCH_COINS_PER_TOMATO) {
    ev.push({ type: 'notice', at: ctx.now, text: 'No coins: a tomato at the desk buys a tomato on the couch' })
    return
  }
  // This sitting is coming back, not being discarded by park().
  s.desk.holster = null
  const parked = park(s, ctx.now, ev)
  restore(s, ctx, held, ctx.now, true)
  ev.push({ type: 'switch', at: ctx.now, label: s.desk.block?.label ?? '', parked: parked?.block.label ?? null })
}

/**
 * Parks the current session: its segment closes, the time run so far banks on the block,
 * and it waits in the holster with its own sitting. A session already parked there is let
 * go first; its sitting ends. Returns what was parked.
 */
function park(s: MayorlyState, at: number, ev: HudEvent[]): HeldSession | null {
  const d = s.desk
  if (d.status === 'idle' || !d.block || !d.plan || !d.sittingId) {
    d.holster = d.holster ?? null
    return null
  }
  if (d.holster) {
    const old = s.sittings.find((x) => x.id === d.holster!.sittingId)
    if (old && old.endedAt === null) old.endedAt = at
  }
  if (d.status === 'running') closeSegment(s, at)
  mint(s, at, ev)
  const bankMs = spent(d, at)
  const held = taskSession(s, { sittingId: d.sittingId, plan: d.plan, block: d.block, bankMs, restTask: d.restTask })
  d.holster = held
  d.previous = null
  d.status = 'idle'
  d.sittingId = null
  d.plan = null
  d.block = null
  d.runStartedAt = null
  d.bankMs = 0
  d.restTask = null
  return held
}

/**
 * The quick switch is between the last two places the desk was: the entry before the last swap first,
 * like a primary and a secondary weapon, else the session parked by a redeploy. Swapping to a third
 * entry drops the oldest, parked or not.
 */
function quickSwitchDesk(s: MayorlyState, ctx: Ctx, ev: HudEvent[]) {
  const back = switchBack(s)
  if (back) {
    leaveRest(s, ctx, ev, false)
    if (back.leisureId || s.desk.block?.kind === 'leisure') swapAcross(s, ctx, ev, back)
    else swapTo(s, ctx, ev, back.entryId, back.ledgerId, true)
    ev.push({ type: 'switch', at: ctx.now, label: s.desk.block?.label ?? '', parked: null })
    return
  }
  const held = switchSession(s)
  if (held) return bringBack(s, ctx, ev, held)
  if (restSession(s)) return leaveRest(s, ctx, ev, true)
  ev.push({ type: 'notice', at: ctx.now, text: 'Nothing to switch back to' })
}

/** Brings a parked session back as the current one, running (the switch) or paused (after a stand down). */
function restore(s: MayorlyState, ctx: Ctx | null, held: HeldSession, at: number, run: boolean) {
  const d = s.desk
  timed(s, held.block, held.bankMs)
  if (d.holster === held) d.holster = null
  d.sittingId = held.sittingId
  d.plan = held.plan
  d.block = held.block
  d.bankMs = held.bankMs
  d.restTask = null
  if (run && ctx) {
    d.status = 'running'
    d.runStartedAt = at
    openSegment(s, ctx, at)
  } else {
    d.status = 'paused'
    d.runStartedAt = null
  }
}

/** Preserve the task before advance changes its plan to point past a rest. */
function advanceDesk(s: MayorlyState, ctx: Ctx): Block | null {
  const d = s.desk
  if (!d.plan || !d.block) return null
  const task = d.block.kind !== 'rest' ? { plan: structuredClone(d.plan), block: structuredClone(d.block) } : null
  const next = advance(s, d.plan, d.block, ctx.random, ctx.now)
  if (next?.kind === 'rest' && task) {
    // The completed block still counts toward cadence and has already paid its coin, if any.
    task.plan.focusCount = d.plan.focusCount
    if (task.plan.mode !== 'superset') task.block.round = d.plan.focusCount + 1
    d.restTask = task
  }
  return next
}

/**
 * Resolve a saved rest to its last actual task, with a fresh task clock; and one parked on a task that was cleared or
 * deleted since to the next in its ledger, its clock as it was. Pure, also used by labels.
 */
function taskSession(s: MayorlyState, held: HeldSession): HeldSession | null {
  const rest = held.block.kind === 'rest'
  if (!rest && (held.block.kind === 'leisure'
    ? s.leisure.some(x => x.id === held.block.leisureId && x.archivedAt === null)
    : !held.block.entryId || s.entries.some(e => e.id === held.block.entryId && e.doneAt === null))) return held
  const plan = structuredClone((rest && held.restTask?.plan) || held.plan)
  const task = rest ? held.restTask?.block : held.block
  let block = task ? structuredClone(task) : null
  if (!block) {
    // Before restTask was saved, segments were the record of which task actually ran.
    const last = s.segments.findLast(x => x.sittingId === held.sittingId && x.kind !== 'rest')
    if (plan.mode === 'couch') {
      const id = last?.leisureId ?? plan.leisureId
      if (!id) return null
      plan.leisureId = id
      block = leisureBlock(s, id, plan.focusCount + 1)
    } else if (plan.mode === 'superset') {
      const ss = s.supersets.find(x => x.id === plan.supersetId)
      if (!ss) return null
      let slot = last ? ss.slots.findIndex(x => x.target.kind === 'entry' ? x.target.entryId === last.entryId : x.target.ledgerId === last.ledgerId) : -1
      if (slot < 0) slot = plan.sequence[Math.max(0, plan.step - 1)] ?? 0
      plan.step = Math.max(0, plan.sequence.indexOf(slot))
      block = focusForSlot(s, ss, slot, plan.round)
      if (last) { block.entryId = last.entryId; block.ledgerId = last.ledgerId }
    } else {
      if (last) { plan.anchorEntryId = last.entryId; plan.anchorLedgerId = last.ledgerId }
      block = firstBlock(s, plan)
      if (block) block.round = plan.focusCount + 1
    }
  }
  if (!block || block.kind === 'rest') return null
  // A fresh block is as long as the one the clock would begin after the rest: the timers may have changed, or be another device's.
  if (rest && plan.mode !== 'superset') block.durationMs = timersOf(s).focusMin * 60_000
  if (rest) ripens(s, held.sittingId, block)
  if (block.kind === 'leisure') {
    const item = s.leisure.find(x => x.id === block!.leisureId && x.archivedAt === null)
    if (!item) return null
    block.label = item.title
  } else {
    const ledger = s.ledgers.find(l => l.id === block!.ledgerId)
    const open = s.entries.find(e => e.id === block!.entryId && e.doneAt === null)
    // The flow goes on with the next one on it, or is over.
    const next = !open && plan.mode === 'blitz' && block.entryId ? nextOfFlow(s, block.entryId, undefined, plan) : null
    if (!open && !next && plan.mode === 'blitz' && block.entryId) return null
    const entry = open ?? next ?? firstOpenInLedger(s, ledger?.id ?? null)
    block.entryId = entry?.id ?? null
    block.ledgerId = entry?.ledgerId ?? ledger?.id ?? null
    block.label = ledgerLabel(s, block.ledgerId)
    if (cycles(plan)) {
      plan.anchorEntryId = block.entryId
      plan.anchorLedgerId = block.ledgerId
    }
  }
  return { sittingId: held.sittingId, plan, block, bankMs: rest ? 0 : held.bankMs }
}

export function restSession(s: MayorlyState): HeldSession | null {
  const d = s.desk
  if (d.block?.kind !== 'rest' || !d.plan || !d.sittingId) return null
  return taskSession(s, { sittingId: d.sittingId, plan: d.plan, block: d.block, bankMs: 0, restTask: d.restTask })
}

function leaveRest(s: MayorlyState, ctx: Ctx, ev: HudEvent[], run: boolean, cut?: { durationMs: number | null; spentMs: number }) {
  const held = restSession(s)
  if (!held) {
    // The last of the flow was cleared in its own rest.
    if (s.desk.block?.kind === 'rest' && s.desk.plan?.mode === 'blitz') endSitting(s, ctx.now, ev, 'flow-clear')
    return
  }
  if (held.block.kind === 'leisure' && balanceOf(s) < COUCH_COINS_PER_TOMATO) {
    ev.push({ type: 'notice', at: ctx.now, text: 'No coins: a tomato at the desk buys a tomato on the couch' })
    return
  }
  if (cut) {
    // That rest never was, so its block counts toward a long one only once it is over.
    held.plan.focusCount = Math.max(0, held.plan.focusCount - 1)
    if (held.plan.mode !== 'superset') held.block.round = held.plan.focusCount + 1
    held.block.durationMs = cut.durationMs
    held.bankMs = Math.max(0, cut.spentMs)
  }
  if (s.desk.status === 'running') closeSegment(s, ctx.now)
  restore(s, ctx, held, ctx.now, run)
  if (run) ev.push({ type: 'block', at: ctx.now, block: held.block, started: true })
}

function tickDue(s: MayorlyState, now: number): boolean {
  const d = s.desk
  if (d.status !== 'running' || !d.block || d.runStartedAt === null) return false
  if (seeksChore(s, now)) return true
  const end = stopsAt(s)
  if (end !== null && now >= end) return true
  const sitting = s.sittings.find((x) => x.id === d.sittingId)
  if (!sitting) return false
  if (d.block.kind === 'leisure') return !!d.block.leisureId && (balanceOf(s) < COUCH_COINS_PER_TOMATO || couchCharges(s, d.block.leisureId, now).length > 0)
  if (d.block.kind !== 'focus') return false
  const entry = s.entries.find(e => e.id === d.block!.entryId && e.doneAt === null)
  if (entry) return unharvestedTomatoes(s, entry.id, now) !== entry.tomatoes
  return wholeTomatoes(ledgerTomatoes(s, sitting.id, d.block.ledgerId, now)) > (sitting.ledgerTomatoes?.[ledgerKey(d.block.ledgerId)] ?? 0)
}

/** Absolute end of the running block, or null when it has none (`timed`). */
export function blockEndsAt(s: MayorlyState): number | null {
  const d = s.desk
  if (!d.block || d.runStartedAt === null || d.block.durationMs === null) return null
  return d.runStartedAt + Math.max(0, d.block.durationMs - d.bankMs)
}

/**
 * Blocks one tick turns over at most: three weeks of 25 minutes and 5. A phone runs on in a pocket for a night or for days,
 * and whatever comes in the same step, an act there or an agent's, is on the desk as it is by now: all of them are
 * counted first. One nobody opened in all that time was left behind, and the next block waits for somebody.
 */
const TICK_BLOCKS = 2000

function tick(s: MayorlyState, ctx: Ctx, ev: HudEvent[]) {
  const now = ctx.now
  for (let turned = 1; ; turned++) {
    const d = s.desk
    if (d.status !== 'running' || !d.block || !d.plan) return
    const end = stopsAt(s)
    // The couch runs on a coin in hand: with none left for the next tomato, it is back to the desk. The last
    // one going as the block ends is that block's, and its rest follows.
    const broke = brokeAt(s, end === null ? now : Math.min(now, end))
    if (broke !== null && (end === null || broke < end)) {
      closeSegment(s, broke)
      mint(s, broke, ev)
      ev.push({ type: 'notice', at: broke, text: 'Out of coins: back to the desk' })
      endSitting(s, broke, ev, 'complete')
      return
    }
    if (end === null || now < end) {
      mint(s, now, ev)
      return
    }
    // A block with no end of its own (`timed`): nobody is there, and it goes no further until somebody is.
    const open = blockEndsAt(s) === null
    closeSegment(s, end)
    mint(s, end, ev)
    if (open) {
      d.bankMs += Math.max(0, end - d.runStartedAt!)
      d.runStartedAt = null
      d.status = 'paused'
      // Whoever had not heard that nobody was there took it to be going on.
      giveStop(s, ctx.device, end)
      return
    }
    // By the clock of then: what was put off as this block ended is not what came next, though its day has come by now.
    const next = advanceDesk(s, { ...ctx, now: end })
    if (!next) {
      endSitting(s, end, ev, d.plan.mode === 'blitz' ? 'flow-clear' : 'complete')
      return
    }
    // The clock's own block, not anybody's: every copy that replays this run gives it the same id, so a merge finds one.
    const run = s.segments.findLast((x) => x.end === end)
    // One that was over as it began (taken over with more behind it than it lasts) has that very name already.
    const id = run && `${run.id.split(':')[0]}:${end}`
    startBlock(s, { ...ctx, now: end, newId: () => (!id ? ctx.newId() : run.id.startsWith(id) ? `${run.id}+` : id) }, ev, next, end, false, turned >= TICK_BLOCKS)
  }
}

/**
 * When the couch ran out by `at`, or null while there is a coin for the next tomato: as the last coin went.
 * A phone is locked for hours of it, and an AI agent finds a desk nobody watched, so that can be long ago.
 */
function brokeAt(s: MayorlyState, at: number): number | null {
  const { block, runStartedAt } = s.desk
  if (block?.kind !== 'leisure' || runStartedAt === null) return null
  let left = balanceOf(s)
  // Spent on something else: at the market, or on another device.
  if (left < COUCH_COINS_PER_TOMATO) return Math.min(at, Math.max(runStartedAt, ...s.tokens.map((t) => t.at)))
  for (const c of block.leisureId ? couchCharges(s, block.leisureId, at) : []) {
    left -= COUCH_COINS_PER_TOMATO
    if (left < COUCH_COINS_PER_TOMATO) return Math.max(runStartedAt, c.at)
  }
  return null
}

const balanceOf = (s: MayorlyState) => s.tokens.reduce((n, t) => n + t.amount, 0)

function mint(s: MayorlyState, at: number, ev: HudEvent[]) {
  const sitting = s.sittings.find(x => x.id === s.desk.sittingId)
  const block = s.desk.block
  if (block?.kind === 'leisure' && block.leisureId) return chargeCouch(s, block.leisureId, at, ev)
  if (!sitting || block?.kind !== 'focus') return
  const entry = s.entries.find(e => e.id === block.entryId && e.doneAt === null)
  if (entry) {
    const due = unharvestedTomatoes(s, entry.id, at)
    const gained = Math.max(0, due - (entry.tomatoes ?? 0))
    entry.tomatoes = due
    for (let i = 0; i < gained; i++) {
      sitting.tomatoes++
      ev.push({ type: 'tomato', at, n: sitting.tomatoes, tokens: 0, entryId: entry.id })
    }
    return
  }
  // Entry-free time cannot borrow an entry's partial tomato (or another ledger's).
  const key = ledgerKey(block.ledgerId)
  const paid = sitting.ledgerTomatoes ??= {}
  const due = wholeTomatoes(ledgerTomatoes(s, sitting.id, block.ledgerId, at))
  while ((paid[key] ?? 0) < due) {
    const n = paid[key] = (paid[key] ?? 0) + 1
    sitting.tomatoes++
    const coin = ledgerCoin(s, sitting.id, block.ledgerId, n, at)
    sitting.tokens += coin.amount
    s.tokens.push(coin)
    ev.push({ type: 'tomato', at, n: sitting.tomatoes, tokens: coin.amount, entryId: null })
  }
}

/**
 * Each whole tomato of couch time on an item takes its coin as it completes, counted over all of the
 * item's time, so switching in and out changes nothing. Called wherever tomatoes are minted: on the
 * tick, and before a switch, a park or a stand down.
 */
function chargeCouch(s: MayorlyState, leisureId: Id, at: number, ev: HudEvent[]) {
  const due = couchCharges(s, leisureId, at)
  if (!due.length) return
  for (const c of due) s.tokens.push(couchCoin(leisureId, c))
  ev.push({ type: 'spend', at, tokens: due.length * COUCH_COINS_PER_TOMATO, leisureId })
}

function openSegment(s: MayorlyState, ctx: Ctx, at: number) {
  const { block, sittingId } = s.desk
  if (!block || !sittingId) return
  // Started, it no longer waits.
  const on = block.entryId && s.entries.find((e) => e.id === block.entryId)
  if (on && on.wait) delete on.wait
  // One clock: anything still open (a stray a merge brought) ends where this begins.
  closeSegment(s, at)
  s.segments.push({
    id: ctx.newId(),
    sittingId,
    kind: block.kind,
    ledgerId: block.ledgerId,
    entryId: block.entryId,
    ...(block.kind === 'leisure' ? { leisureId: block.leisureId ?? null } : {}),
    ...(block.tomatoMs ? { tomatoMs: block.tomatoMs } : {}),
    start: at,
    end: null,
  })
}

/** What the drawer writes under: an entry or a couch item, the same notes, checklist and cues. */
const taskOf = (s: MayorlyState, id: Id) => s.entries.find((x) => x.id === id) ?? s.leisure.find((x) => x.id === id)

/** The couch list's item with this title, made if there is none. */
/**
 * An entry that became a couch item leaves the flow, its calendar and its superset slots. It goes to the
 * trash, so its intervals and tomatoes wait there as a deleted entry's do and a move made by mistake can be
 * undone: those too of somebody who is on it at another computer, not having heard.
 */
function dropForCouch(s: MayorlyState, e: Entry, now: number) {
  const was = stands(s, e, now, true)
  s.entries = released(s.entries.filter((x) => x.id !== e.id))
  tidyCalendar(s, e.id)
  for (const ss of s.supersets) {
    ss.slots = ss.slots.filter((sl) => !(sl.target.kind === 'entry' && sl.target.entryId === e.id))
  }
  s.trash = [...purgedTrash(s, now).filter((t) => t.id !== e.id), { ...e, was, deletedAt: now }]
}

function couchItem(s: MayorlyState, ctx: Ctx, title: string, from?: Entry): LeisureItem {
  const key = title.toLowerCase()
  const have = s.leisure.find((x) => x.archivedAt === null && x.title.toLowerCase() === key)
  if (have) {
    if (from?.files?.length) have.files = withFiles(have.files, from.files)
    return have
  }
  const item: LeisureItem = { id: ctx.newId(), title, createdAt: ctx.now, archivedAt: null, cues: from?.cues ?? [], notes: from?.notes, subtasks: from?.subtasks }
  if (from?.files) item.files = from.files
  if (typeof from?.watch === 'boolean') item.watch = from.watch
  s.leisure.push(item)
  return item
}

/**
 * Ends the desk's run. Every open interval ends, not only the first: one left open kept counting through every switch
 * after it. `view`: only seen to stand here, going on where it runs.
 */
function closeSegment(s: MayorlyState, at: number, view = false) {
  const open = s.segments.filter((x) => x.end === null)
  // On a task that was cleared elsewhere meanwhile, what it grew here is paid for as it ends: nobody clears it again.
  const cleared = !view && open.some((x) => s.entries.some((e) => e.id === x.entryId && e.doneAt !== null))
  const was = cleared ? { ...s, segments: s.segments.map((x) => ({ ...x })) } : null
  for (const seg of open) {
    seg.end = Math.max(seg.start, at)
    if (seg.kind === 'focus') {
      const sitting = s.sittings.find((x) => x.id === seg.sittingId)
      if (sitting) sitting.focusMs += seg.end - seg.start
    }
  }
  if (was) Object.assign(s, settleHarvests(s, was, was))
}

// ---------------------------------------------------------------- helpers

/** Puts a new entry right under another in the flow. */
function under(s: MayorlyState, e: Entry, made: Entry) {
  s.entries.push(made)
  const flow = s.entries.filter((x) => x.doneAt === null && x !== made).sort((a, b) => a.order - b.order)
  const at = flow.indexOf(e)
  if (at < 0) made.order = maxOrder(s) + 1
  else [...flow.slice(0, at + 1), made, ...flow.slice(at + 1)].forEach((x, i) => { x.order = i })
}
function addEntry(s: MayorlyState, ctx: Ctx, title: string, ledgerId: Id | null, estimateMin: number | null): Entry {
  const e: Entry = {
    id: ctx.newId(),
    title,
    ledgerId,
    estimateMin,
    order: maxOrder(s) + 1,
    createdAt: ctx.now,
    doneAt: null,
    tomatoes: 0,
  }
  s.entries.push(e)
  return e
}

const ledgerCode = (s: MayorlyState, id: Id | null) => s.ledgers.find((l) => l.id === id)?.code ?? 'the tray'
const ledgerName = (s: MayorlyState, id: Id | null) => s.ledgers.find((l) => l.id === id)?.name ?? 'the tray'

/** One correction, one rule, in plain words the clerk can read back. The same correction twice does not make two. */
function learnRule(s: MayorlyState, ctx: Ctx, title: string, from: Id | null, to: Id | null): Id {
  const dup = s.houseRules.find((r) => r.learnedFrom && !r.learnedFrom.fill && r.learnedFrom.title.toLowerCase() === title.toLowerCase() && r.learnedFrom.toLedgerId === to)
  if (dup) return dup.id
  const id = ctx.newId()
  const text = `Entries like "${title}" go to ${ledgerName(s, to)}, not ${ledgerName(s, from)}.`
  s.houseRules.push({ id, text, createdAt: ctx.now, learnedFrom: { title, fromLedgerId: from, toLedgerId: to } })
  return id
}

/** Somebody changed what the clerk had filled in: from here on it is theirs, and said soon after the task was written down it teaches the clerk, one rule for each part of it. */
function correctFill(s: MayorlyState, ctx: Ctx, e: Entry, kinds: FillKind[]) {
  const left = e.filled!.filter((k) => !kinds.includes(k))
  if (left.length) e.filled = left
  else delete e.filled
  if (ctx.now - e.createdAt > CORRECTS_MS) return
  for (const fill of kinds) {
    const text = cut(fillRule(s, e, fill), 300)
    const was = s.houseRules.find((r) => r.learnedFrom?.fill === fill && r.learnedFrom.title.toLowerCase() === e.title.toLowerCase())
    if (was) was.text = text
    else s.houseRules.push({ id: ctx.newId(), text, createdAt: ctx.now, learnedFrom: { title: e.title, fromLedgerId: e.ledgerId, toLedgerId: e.ledgerId, fill } })
    log(s, ctx.now, `house rule learned: ${brief(text, 80)}`)
  }
}

/** What the AI clerk made of the rest of a line, where the person lets it and the task has none. */
function fillIn(s: MayorlyState, e: Entry, fill: Fill | undefined): boolean {
  const patch = fillFor(e, fill, s.ledgers, fillsNow(s.settings.clerk))
  if (patch) Object.assign(e, patch)
  return !!patch
}

/** What a chore's rule says of how often it is done. */
const choreRule = (c: Chore) => `"${c.title}" is a chore${c.repeat ? `: ${lower(repeatText(c.repeat))}, and missed ones ${c.adds ? 'add up' : 'do not add up'}` : ' to do one time'}.`
const lower = (text: string) => text[0].toLowerCase() + text.slice(1)

/** What you made of a chore the clerk set up, or of a line it took for one or did not: one rule for each, which says how it is now. */
function learnChore(s: MayorlyState, ctx: Ctx, title: string, text: string, from: Id | null = null, to: Id | null = null) {
  const was = s.houseRules.find((r) => r.learnedFrom?.chore && r.learnedFrom.title.toLowerCase() === title.toLowerCase())
  const learnedFrom = { title, fromLedgerId: from, toLedgerId: to, chore: true as const }
  if (was) Object.assign(was, { text: cut(text, 300), learnedFrom })
  else s.houseRules.push({ id: ctx.newId(), text: cut(text, 300), createdAt: ctx.now, learnedFrom })
}

function maxOrder(s: MayorlyState): number {
  return s.entries.reduce((m, e) => Math.max(m, e.order), -1)
}

/** Thirty days in the trash, then gone for good. */
export const TRASH_KEEP_MS = 30 * 86_400_000
function purgedTrash(s: MayorlyState, now: number) {
  return s.trash.filter((t) => now - t.deletedAt < TRASH_KEEP_MS)
}

function log(s: MayorlyState, at: number, text: string) {
  s.clerkLog.push({ at, text })
  if (s.clerkLog.length > CLERK_LOG_CAP) s.clerkLog.splice(0, s.clerkLog.length - CLERK_LOG_CAP)
}

function ledgerLabel(s: MayorlyState, id: Id | null): string {
  return s.ledgers.find((l) => l.id === id)?.name ?? 'Free focus'
}

function validLedger(s: MayorlyState, id: Id | null | undefined): Id | null {
  return id && s.ledgers.some((l) => l.id === id) ? id : null
}

/** A purchase can be undone this long after it was made. */
export const MARKET_UNDO_MS = 10 * 60_000

/** A market price: whole coins, 1 to 999; null for anything else. */
function clampPrice(n: number | null | undefined): number | null {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null
  const p = Math.round(n)
  return p >= 1 ? Math.min(999, p) : null
}

function clampEstimate(n: number | null | undefined): number | null {
  if (n === null || n === undefined || !Number.isFinite(n) || n <= 0) return null
  return Math.min(24 * 60, Math.round(n))
}

function normaliseCode(c: string): string {
  return c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
}

const clampInt = (n: unknown, lo: number, hi: number, dflt: number) => {
  const v = Math.round(Number(n))
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt
}

export function sanitiseSuperset(s: MayorlyState, ss: Superset): Superset {
  const slots = ss.slots.filter((sl) =>
    sl.target.kind === 'ledger'
      ? s.ledgers.some((l) => l.id === (sl.target as { ledgerId: Id }).ledgerId)
      : s.entries.some((e) => e.id === (sl.target as { entryId: Id }).entryId),
  )
  return {
    id: ss.id,
    name: ss.name.trim() || 'Superset',
    slots: slots.slice(0, 12).map((sl) => ({ ...sl, minutes: clampInt(sl.minutes, 1, 240, 25) })),
    rounds: clampInt(ss.rounds, 0, 24, 3),
    restMin: clampInt(ss.restMin, 0, 120, 5),
    roundRestMin: clampInt(ss.roundRestMin, 0, 180, 15),
    order: ss.order === 'shuffle' ? 'shuffle' : 'fixed',
    onClear: ss.onClear === 'next-slot' ? 'next-slot' : 'next-in-ledger',
  }
}

/** A filing from outside the core is trusted only if it names a real ledger and a real title. */
/** Whether the desk has this entry anywhere: its block or plan, the parked session, the swap-back, the task behind a rest. */
function deskHolds(s: MayorlyState, id: Id): boolean {
  const d = s.desk
  return [d.block?.entryId, d.plan?.anchorEntryId, d.holster?.block.entryId, d.holster?.plan.anchorEntryId, d.previous?.entryId, d.restTask?.block.entryId, d.restTask?.plan.anchorEntryId].includes(id)
}

function validFiling(s: MayorlyState, f: Filing): boolean {
  if (!f || typeof f.title !== 'string' || !f.title.trim() || typeof f.log !== 'string') return false
  if (f.event !== undefined && (!f.event || !validSpan(f.event.start, f.event.end))) return false
  if (f.chore !== undefined && (!f.chore || typeof f.chore !== 'object')) return false
  if (f.ledgerId !== null && !s.ledgers.some((l) => l.id === f.ledgerId)) return false
  if (f.estimateMin !== null && (!Number.isFinite(f.estimateMin) || f.estimateMin <= 0 || f.estimateMin > 24 * 60)) return false
  return true
}

/** What came in from elsewhere, or was put away here long ago, may be another version's. */
const cleanSettings = (s: MayorlyState): MayorlyState => ({ ...s, settings: sanitiseSettings(s.settings) })

export function sanitiseSettings(x: Settings): Settings {
  // 0.1.66 kept the Claude rule as `claudeSwitch`; `migrate` carried it into the auto switch rules, and it goes.
  // 0.1.97's one switch effect, `switchPulse`, became the switch's style in `impact`.
  const { claudeSwitch: _old, switchPulse, ...rest } = x as Settings & { claudeSwitch?: boolean; switchPulse?: boolean }
  return {
    ...rest,
    focusMin: clampInt(x.focusMin, 1, 180, 25),
    shortRestMin: clampInt(x.shortRestMin, 0, 60, 5),
    longRestMin: clampInt(x.longRestMin, 0, 120, 15),
    longRestEvery: clampInt(x.longRestEvery, 1, 12, 4),
    hudScale: Math.min(1.6, Math.max(0.7, Number(x.hudScale) || 1)),
    hudSide: x.hudSide === 'left' ? 'left' : 'right',
    hotkeys: hotkeysOf(x.hotkeys),
    ownKeys: ownKeysOf(x.ownKeys),
    controlToo: x.controlToo === 'always' || x.controlToo === 'never' ? x.controlToo : 'guarded',
    text: { pet: textSize(x.text?.pet), deck: textSize(x.text?.deck), plus: textSize(x.text?.plus) },
    calendar: sanitiseCalendar(x.calendar),
    alarms: sanitiseAlarms(x.alarms),
    clerk: sanitiseClerk(x.clerk),
    gaming: x.gaming === true,
    clock: x.clock === '12' || x.clock === '24' ? x.clock : 'system',
    runWhenClosed: x.runWhenClosed === true,
    unusedNotice: x.unusedNotice !== false,
    planBars: x.planBars !== false,
    plansOnPhone: x.plansOnPhone !== false,
    titlesOnPhone: x.titlesOnPhone === true,
    crashReports: x.crashReports === 'always' || x.crashReports === 'never' ? x.crashReports : 'ask',
    team: teamOf(x.team),
    impact: sanitiseImpact(x.impact, switchPulse),
    tips: {
      on: x.tips?.on !== false, force: x.tips?.force !== false, echo: x.tips?.echo !== false, letters: x.tips?.letters !== false,
      rows: x.tips?.rows === 'always' || x.tips?.rows === 'off' ? x.tips.rows : 'keys', digits: x.tips?.digits === 'rows' ? 'rows' : 'tabs',
    },
    autoSwitch: { aiPrompt: x.autoSwitch?.aiPrompt !== false, streamDeath: x.autoSwitch?.streamDeath !== false, streamMute: x.autoSwitch?.streamMute !== false, streamOpen: x.autoSwitch?.streamOpen !== false, streamAd: x.autoSwitch?.streamAd !== false, leaguePlay: x.autoSwitch?.leaguePlay !== false, bg3Loading: x.autoSwitch?.bg3Loading !== false },
    chores: sanitiseChores(x.chores),
    reminders: cleanReminders(x.reminders),
    marketHidden: Array.isArray(x.marketHidden) ? [...new Set(x.marketHidden.filter((t): t is string => typeof t === 'string'))].slice(0, 50) : [],
    views: cleanViews(x.views),
    birthdays: x.birthdays !== false,
    eyes: { on: x.eyes?.on === true, when: x.eyes?.when === 'always' ? 'always' : 'focus', everyScreen: x.eyes?.everyScreen !== false, skipped: x.eyes?.skipped === 'part' || x.eyes?.skipped === 'never' ? x.eyes.skipped : 'full', force: x.eyes?.force === true, video: x.eyes?.video !== false, tell: x.eyes?.tell === true },
    webOff: Object.fromEntries(Object.keys(DEFAULT_SETTINGS.webOff).map((k) => [k, Math.max(0, Number(x.webOff?.[k as WebTrigger]) || 0)])) as WebOff,
    voice: sanitiseVoice(x.voice),
  }
}

/** The shortcuts of a person's own: a modifier or an F key in each, a hundred at most. */
function ownKeysOf(x: unknown): Record<string, string> {
  if (!isGroup(x)) return {}
  return Object.fromEntries(Object.entries(x).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1] && e[1].length <= 60 && !!e[0] && e[0].length <= 200).slice(0, 100))
}

function sanitiseVoice(v: Partial<VoiceSettings> | undefined): VoiceSettings {
  const line = (x: unknown, most: number) => (typeof x === 'string' ? cut(x.replace(/\s+/g, ' ').trim(), most) : '')
  // The recognizer writes English: a wake phrase it can never write would shut every command out.
  const written = (x: string) => (/[a-z0-9]/i.test(x) && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\p{M}\p{Cf}\s]/u.test(x) ? x : '')
  const at = (t: { at?: unknown; keys?: unknown }) => (typeof t.at === 'string' && /^[A-Z][A-Za-z0-9]{1,20}$/.test(t.at) && line(t.keys, 60) ? { at: t.at } : {})
  // None is a choice as well: "ask AI" taken off stays off.
  const triggers: VoiceTrigger[] = Array.isArray(v?.triggers) ? v.triggers.slice(0, TRIGGERS_MOST).flatMap((t) => (t && typeof t.id === 'string' && t.id ? [{ id: t.id, words: written(line(t.words, 40)), does: t.does === 'keys' || t.does === 'type' ? t.does : 'ask' as const, keys: line(t.keys, 60), ...at(t), enter: t.enter !== false, ...(t.cursor === false ? { cursor: false as const } : {}) }] : [])) : DEFAULT_SETTINGS.voice.triggers
  return {
    on: v?.on === true, askBeforeClear: v?.askBeforeClear === true, talk: v?.talk !== false, speak: v?.speak === true, gaming: v?.gaming !== false,
    sure: v?.sure === 'steady' || v?.sure === 'careful' ? v.sure : 'eager',
    any: v?.any !== false, anyInCalls: v?.anyInCalls === true, mine: v?.mine !== false, phrase: written(line(v?.phrase, 40)), mic: line(v?.mic, 200),
    offOnBattery: v?.offOnBattery === true, offInCalls: v?.offInCalls === true, playing: v?.playing === 'wake' || v?.playing === 'listen' ? v.playing : 'rest', awake: v?.awake !== false, ownSound: typeof v?.ownSound === 'boolean' ? v.ownSound : null,
    triggers, askers: cleanAskers(v?.askers), askBy: v?.askBy === 'turns' ? 'turns' : 'order',
    askWith: v?.askWith === 'quick' ? 'quick' : 'better', askModel: line(v?.askModel, 120), askWeb: v?.askWeb !== false,
    askScreen: v?.askScreen === 'active' || v?.askScreen === 'main' ? v.askScreen : 'off', askPlace: v?.askPlace === 'panel' ? 'panel' : 'window',
  }
}
/** The AIs Mayorly knows how to ask, always, and those of one's own, in the order they are in. */
function cleanAskers(list: unknown): Asker[] {
  const text = (x: unknown, most: number) => (typeof x === 'string' ? cut(x.replace(/\s+/g, ' ').trim(), most) : '')
  const keysOf = (a: Partial<Asker>) => (text(a.keys, 60) ? { keys: text(a.keys, 60), ...(typeof a.at === 'string' && /^[A-Z][A-Za-z0-9]{1,20}$/.test(a.at) ? { at: a.at } : {}) } : {})
  const out: Asker[] = []
  let own = 0
  for (const a of Array.isArray(list) ? (list as Partial<Asker>[]) : []) {
    if (!a || typeof a.id !== 'string' || !a.id || out.some((x) => x.id === a.id)) continue
    const known = ASKERS.find((x) => x.id === a.id)
    if (known) out.push({ id: a.id, on: a.on !== false, ...(known.keys ? keysOf(a) : {}) })
    else if (own++ < ASKERS_MOST) out.push({ id: a.id, on: a.on !== false, name: text(a.name, 30), ...keysOf(a) })
  }
  return [...out, ...ASKERS.filter((k) => !out.some((x) => x.id === k.id)).map((k) => ({ ...k }))]
}
/** As many AIs of one's own. */
const ASKERS_MOST = 8
/** As many words of their own as anybody can keep in mind. */
const TRIGGERS_MOST = 20

function sanitiseChores(c: Partial<ChoreSettings> | undefined): ChoreSettings {
  return { on: c?.on !== false, pick: c?.pick === 'random' || c?.pick === 'choose' ? c.pick : 'order', keep: c?.keep !== false, again: c?.again === 'turn' ? 'turn' : 'day' }
}

/** An order nobody has carried out by now is stale: the computer it was for has been off for a month. */
const ORDER_KEEP_MS = 30 * 86_400_000
const ORDER_CAP = 50

/** Only the settings a computer keeps to itself; the rest sync as they are and need no order. Never its microphone: that is for somebody at it to turn on. */
const deviceOnly = (patch: DeepPartial<Settings>): DeepPartial<Settings> =>
  Object.fromEntries(Object.entries(patch ?? {}).filter(([k, v]) => v !== undefined && k !== 'voice' && (DEVICE_SETTINGS as readonly string[]).includes(k)))

/** `patch` over `base`, group by group, so changing one switch leaves its neighbours. */
export function mergeSettings<T>(base: T, patch: DeepPartial<NoInfer<T>>): T {
  const out = { ...base } as Record<string, unknown>
  for (const [k, v] of Object.entries(patch as object)) if (v !== undefined) out[k] = isGroup(v) && isGroup(out[k]) ? mergeSettings(out[k], v) : v
  return out as T
}

/**
 * The orders this computer has not seen yet and that are for it, oldest first, as far as they are about what it keeps
 * to itself. Seen means they were in its copy before this sync. A setting it has from the account was changed in the
 * document as the order was given: carried out here as well, an old one would undo what somebody has chosen since.
 */
function carryOut(s: MayorlyState, had: DeviceOrder[], incoming: DeviceOrder[], ctx: Ctx): Settings {
  const seen = new Set(had.map((o) => o.id))
  const mine = incoming
    .filter((o) => o && !seen.has(o.id) && (o.device === null || o.device === ctx.device) && ctx.now - o.at < ORDER_KEEP_MS && isGroup(o.patch))
    .sort((a, b) => a.at - b.at)
  const patches = mine.map((o) => ownPart(s, deviceOnly(o.patch))).filter((p) => Object.keys(p).length > 0)
  return patches.length ? sanitiseSettings(patches.reduce<Settings>((x, p) => setHere(mergeSettings(x, p), p, ctx.device), s.settings)) : s.settings
}

const IMPACT_STYLES: readonly ImpactStyle[] = ['off', 'edges', 'ripple', 'shockwave', 'sweep', 'tide', 'silence', 'shatter', 'lightning', 'fire', 'water', 'shadow', 'domain']

function sanitiseImpact(c: Partial<ImpactSettings> | undefined, switchPulse: boolean | undefined): ImpactSettings {
  const base = DEFAULT_SETTINGS.impact
  const styles = { ...base.styles }
  // The edge glow turned off before there were styles: the switch stays quiet.
  if (!c && switchPulse === false) styles.switch = 'off'
  for (const k of Object.keys(styles) as ImpactMoment[]) {
    const v = c?.styles?.[k]
    if (v && IMPACT_STYLES.includes(v)) styles[k] = v
  }
  // A switch began as the edges' glow, then as the tsunami. Either becomes lightning, once: picked again, it stays.
  if (c && !c.made && (styles.switch === 'ripple' || styles.switch === 'edges')) styles.switch = base.styles.switch
  // The same for a start, a task done and a rest that nobody changed from what they came with.
  if (c && c.made !== 3) for (const [k, was] of [['start', 'edges'], ['done', 'shockwave'], ['rest', 'tide']] as const) if (styles[k] === was) styles[k] = base.styles[k]
  return { styles, everyScreen: c?.everyScreen === true, words: c?.words !== false, made: 3 }
}

function sanitiseClerk(c: Partial<ClerkSettings> | undefined): ClerkSettings {
  const base = DEFAULT_SETTINGS.clerk
  const n = Number(c?.minConfidence)
  const level = (v: unknown, dflt: ClerkAllow): ClerkAllow => (v === 'auto' || v === 'ask' || v === 'never' ? v : dflt)
  return {
    allow: { settings: level(c?.allow?.settings, base.allow.settings), recipes: level(c?.allow?.recipes, base.allow.recipes) },
    createLedgers: typeof c?.createLedgers === 'boolean' ? c.createLedgers : base.createLedgers,
    consolidate: typeof c?.consolidate === 'boolean' ? c.consolidate : base.consolidate,
    minConfidence: c?.minConfidence === null || c?.minConfidence === undefined || !Number.isFinite(n) ? null : Math.min(0.99, Math.max(0.5, Math.round(n * 100) / 100)),
    fill: typeof c?.fill === 'boolean' ? c.fill : base.fill,
    fills: cleanFills(c?.fills, base.fills),
  }
}

function sanitiseCalendar(c: Partial<CalendarSettings> | undefined): CalendarSettings {
  const base = DEFAULT_SETTINGS.calendar
  const step5 = (v: unknown, lo: number, hi: number, dflt: number) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n / 5) * 5)) : dflt
  }
  const sessionMin = step5(c?.sessionMin, 5, 480, base.sessionMin)
  const w = c?.work
  return {
    tz: typeof c?.tz === 'string' ? c.tz.slice(0, 64) : base.tz,
    hours: cleanHours(Array.isArray(c?.hours) ? c!.hours : base.hours),
    ...(c?.hoursBeforeBlocked === undefined ? {} : { hoursBeforeBlocked: cleanHoursBeforeBlocked(c.hoursBeforeBlocked) }),
    breakMin: step5(c?.breakMin, 0, 60, base.breakMin),
    minChunkMin: step5(c?.minChunkMin, 5, 240, base.minChunkMin),
    horizonDays: Math.min(28, Math.max(1, Math.round(Number(c?.horizonDays)) || base.horizonDays)),
    spill: c?.spill === undefined ? base.spill : !!c.spill,
    defaultMin: step5(c?.defaultMin, 5, 240, base.defaultMin),
    mode: c?.mode === 'rotate' || c?.mode === 'done' ? c.mode : base.mode,
    work: {
      hours: cleanHours(Array.isArray(w?.hours) ? w!.hours : base.work.hours),
      tasks: w?.tasks === 'inside' || w?.tasks === 'off' ? w.tasks : base.work.tasks,
      ledgerIds: Array.isArray(w?.ledgerIds) ? [...new Set(w!.ledgerIds.filter((x) => typeof x === 'string'))].slice(0, 20) : [],
      usHolidays: w?.usHolidays === undefined ? base.work.usHolidays : !!w.usHolidays,
    },
    sessionMin,
    sessionMax: Math.max(sessionMin, step5(c?.sessionMax, 5, 480, base.sessionMax)),
    asTaken: c?.asTaken === true,
    weekBegins: c?.weekBegins === 'sunday' || c?.weekBegins === 'monday' || c?.weekBegins === 'saturday' ? c.weekBegins : 'system',
  }
}

const WORK_MARKS_KEEP = 200

/** Seven days of windows, Sunday first: each clamped to the day, sorted, overlaps merged. */
function cleanHours(days: HoursWindow[][]): HoursWindow[][] {
  const hours: HoursWindow[][] = []
  for (let d = 0; d < 7; d++) {
    const list = Array.isArray(days[d]) ? days[d] : []
    const clean = list
      .map((w) => ({ start: Math.max(0, Math.min(1440, Math.round(Number(w?.start)))), end: Math.max(0, Math.min(1440, Math.round(Number(w?.end)))) }))
      .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start)
      .sort((a, b) => a.start - b.start)
    const merged: HoursWindow[] = []
    for (const w of clean) {
      const last = merged[merged.length - 1]
      if (last && w.start <= last.end) last.end = Math.max(last.end, w.end)
      else merged.push(w)
    }
    hours.push(merged)
  }
  return hours
}

export const RECIPE_CAP = 40
/** Lines of a recipe's checklist at most. */
const RECIPE_STEPS = 60

/** A recipe as the reducer keeps it, every field checked; null when it cannot run. */
function cleanRecipe(r: Partial<Recipe> | undefined, now: Epoch): Recipe | null {
  if (!r || typeof r.id !== 'string' || !r.id) return null
  const line = cut(String(r.line ?? '').trim(), 160)
  const w = r.when
  let when: RecipeWhen | null = null
  if (w?.kind === 'daily') {
    const at = Math.round(Number(w.at))
    if (Number.isFinite(at) && at >= 0 && at < 1440) when = { kind: 'daily', days: w.days === 'weekdays' || w.days === 'everyday' ? w.days : 'workdays', at, holidays: !!w.holidays }
  } else if (w?.kind === 'repeat') {
    const [repeat, from, at] = [cleanRepeat(w.repeat), cleanDay(w.from), Math.round(Number(w.at))]
    // From the first of its days on, which every other week and the like count from.
    const first = repeat && from && firstFrom(repeat, from)
    if (first && Number.isFinite(at) && at >= 0 && at < 1440) when = { kind: 'repeat', repeat: first.repeat, from: first.day, at }
  } else if (w?.kind === 'key' && typeof w.key === 'string' && /^((Ctrl|Alt|Shift|Super|Meta|CmdOrCtrl)\+)+[A-Z0-9]$/i.test(w.key.trim())) {
    when = { kind: 'key', key: w.key.trim() }
  }
  if (!line || !when) return null
  const est = Number(r.estimateMin)
  const notes = cut(String(r.notes ?? '').trim(), 2000)
  const steps = (Array.isArray(r.steps) ? r.steps : []).map((x) => cut(String(x ?? '').trim(), 160)).filter(Boolean).slice(0, RECIPE_STEPS)
  return {
    id: r.id,
    name: cut(String(r.name ?? '').trim(), 120) || line,
    when,
    line,
    estimateMin: Number.isFinite(est) && est > 0 ? Math.min(1440, Math.round(est)) : null,
    start: !!r.start,
    enabled: r.enabled !== false,
    createdAt: Number.isFinite(r.createdAt) ? r.createdAt! : now,
    ...(notes ? { notes } : {}),
    ...(steps.length ? { steps } : {}),
  }
}

/** A recipe's line for a day: {date} is the month and day, in the order this device writes them, with the year only when that title is already taken by another entry. */
export function recipeLine(s: MayorlyState, line: string, day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const date = saidLike().dayFirst ? `${d}/${m}` : `${m}/${d}`
  const short = line.replace(/\{date\}/gi, date)
  if (short === line) return line
  const title = prefixClerk.file(short, s.ledgers).title.toLowerCase()
  const taken = [...s.entries, ...s.trash].some((e) => e.title.toLowerCase() === title && !e.id.endsWith(`:${day}`))
  return taken ? line.replace(/\{date\}/gi, `${date}/${y}`) : short
}

/** The clerk's session length, only where nobody set one: a length you chose stays yours. */
function clerkSession(e: Entry, n: unknown) {
  if (e.maxChunkMin !== undefined || typeof n !== 'number' || !Number.isFinite(n) || n < 5) return
  e.maxChunkMin = Math.min(480, Math.round(n / 5) * 5)
}

/** The day the AI clerk read in words no reader here knows ("before the end of the quarter"): only where nothing said one, and never a day gone by. */
function clerksDay(e: Entry, by: { due?: unknown; notBefore?: unknown }, tz: string, now: number) {
  if (e.due || e.notBefore || e.remindAt) return
  const ahead = (v: unknown): Epoch | undefined => (typeof v === 'number' && Number.isFinite(v) && v > now ? Math.round(v) : undefined)
  const [due, notBefore] = [ahead(by.due), ahead(by.notBefore)]
  if (due || notBefore) planPatch(e, { ...(due ? { due } : {}), ...(notBefore && (!due || notBefore <= due) ? { notBefore } : {}) }, tz)
}

/** The calendar knobs on an entry, each checked; a bad value is left as it was. */
function planPatch(e: Entry, p: Partial<Pick<Entry, 'remindAt' | 'due' | 'notBefore' | 'rush' | 'splittable' | 'minChunkMin' | 'maxChunkMin' | 'offCalendar'>>, tz: string) {
  const epochOrNull = (v: unknown): Epoch | null | undefined => (v === null ? null : typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined)
  const was = { due: e.due, notBefore: e.notBefore }
  if (p.due !== undefined) {
    const v = epochOrNull(p.due)
    // One to be done on its day is, on another day, to be done on that.
    if (v !== undefined && p.notBefore === undefined && onItsDay(e, tz)) e.notBefore = v && dayOfDue(v, tz)
    if (v !== undefined) e.due = v
  }
  if (p.notBefore !== undefined) {
    const v = epochOrNull(p.notBefore)
    if (v !== undefined) e.notBefore = v
  }
  if (e.due !== null && e.due !== undefined && e.notBefore !== null && e.notBefore !== undefined && e.notBefore > e.due) e.notBefore = null
  const [day, is] = [was.notBefore ?? was.due, e.notBefore ?? e.due]
  if (day && is && is > day) e.putOffs = (e.putOffs ?? 0) + 1
  if (p.remindAt !== undefined) {
    const v = epochOrNull(p.remindAt)
    if (v !== undefined) e.remindAt = v
  } else if (e.remindAt) {
    // Put to another day, it rings on that one, at its time.
    const [from, to] = was.due && e.due && was.due !== e.due ? [was.due, e.due] : was.notBefore && e.notBefore && was.notBefore !== e.notBefore ? [was.notBefore, e.notBefore] : e.notBefore && e.notBefore > e.remindAt ? [e.remindAt, e.notBefore] : []
    if (from && to) e.remindAt = movedAlong(e, from, to, tz)
  }
  if (p.rush !== undefined) e.rush = !!p.rush
  if (p.splittable !== undefined) e.splittable = !!p.splittable
  if (p.offCalendar !== undefined) e.offCalendar = !!p.offCalendar
  if (p.minChunkMin !== undefined) {
    const n = Number(p.minChunkMin)
    e.minChunkMin = Number.isFinite(n) && n >= 5 ? Math.min(1440, Math.round(n / 5) * 5) : undefined
  }
  if (p.maxChunkMin !== undefined) {
    const n = Number(p.maxChunkMin)
    e.maxChunkMin = Number.isFinite(n) && n >= 5 ? Math.min(1440, Math.round(n / 5) * 5) : undefined
  }
  if (e.minChunkMin !== undefined && e.maxChunkMin !== undefined && e.maxChunkMin < e.minChunkMin) e.maxChunkMin = e.minChunkMin
}

/** One clerk command against the draft state: true when applied, false when refused. */
function applyClerkCommand(s: MayorlyState, ctx: Ctx, c: ClerkCommand): boolean {
  const now = ctx.now
  const horizon = now + 60 * 86_400_000
  const minutes = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 5 && n <= 1440 ? Math.round(n / 5) * 5 : null)
  const future = (t: unknown) => (typeof t === 'number' && Number.isFinite(t) && t >= now - 60_000 && t <= horizon ? Math.round(t) : null)
  if (c.op === 'block') {
    const title = cut(String(c.title ?? '').trim(), 160)
    const start = future(c.start)
    const len = minutes(c.minutes)
    if (!title || start === null || len === null) return false
    const end = start + len * 60_000
    if (overlapsFixed(s, start, end) || overlapsWork(s, start, end)) return false
    s.calendar.events.push({ id: ctx.newId(), title, origin: 'clerk', entryId: null, start, end, createdAt: now, seq: 0 })
    return true
  }
  const e = s.entries.find((x) => x.id === c.entryId && x.doneAt === null)
  if (!e) return false
  switch (c.op) {
    case 'estimate': {
      const n = minutes(c.minutes)
      if (n === null) return false
      e.estimateMin = n
      return true
    }
    case 'due': {
      if (c.at === null) {
        e.due = null
        return true
      }
      // A due in the past is allowed: it is what makes something late.
      if (typeof c.at !== 'number' || !Number.isFinite(c.at) || c.at > horizon) return false
      planPatch(e, { due: Math.round(c.at) }, s.settings.calendar.tz)
      return true
    }
    case 'notBefore': {
      if (c.at === null) {
        e.notBefore = null
        return true
      }
      const t = future(c.at)
      if (t === null) return false
      planPatch(e, { notBefore: t }, s.settings.calendar.tz)
      return true
    }
    case 'rush':
      e.rush = !!c.on
      return true
    case 'off':
      e.offCalendar = !!c.on
      return true
    case 'split':
      planPatch(e, { splittable: !!c.splittable, minChunkMin: c.minChunkMin, maxChunkMin: c.maxChunkMin }, s.settings.calendar.tz)
      return true
    case 'order': {
      const flow = openFlow(s)
      const from = flow.findIndex((x) => x.id === e.id)
      if (from < 0) return false
      const [moved] = flow.splice(from, 1)
      let to: number
      if (c.place === 'first') to = 0
      else if (c.place === 'last') to = flow.length
      else {
        const i = flow.findIndex((x) => x.id === c.than)
        if (i < 0) return false
        to = c.place === 'before' ? i : i + 1
      }
      flow.splice(to, 0, moved)
      flow.forEach((x, i) => (x.order = i))
      return true
    }
    case 'place': {
      const start = future(c.start)
      const len = minutes(c.minutes)
      if (start === null || len === null) return false
      const end = start + len * 60_000
      if (overlapsFixed(s, start, end)) return false
      // Nothing goes into blocked hours, but for work where that is planned in them.
      if (!isWorkEntry(s, e) && overlapsWork(s, start, end)) return false
      s.calendar.events = s.calendar.events.filter((x) => !(x.entryId === e.id && x.origin === 'clerk'))
      s.calendar.events.push({ id: ctx.newId(), title: e.title, origin: 'clerk', entryId: e.id, start, end, createdAt: now, seq: 0 })
      return true
    }
    case 'unplace':
      s.calendar.events = s.calendar.events.filter((x) => !(x.entryId === e.id && x.origin === 'clerk'))
      return true
    default:
      return false
  }
}

/** True when [start, end) crosses anything the clerk may not touch: a user event, or outside busy time. */
function overlapsFixed(s: MayorlyState, start: number, end: number): boolean {
  if (eventsIn(s, start, end).some((x) => x.origin === 'user')) return true
  for (const x of s.calendar.external) if (!x.allDay && !x.free && x.start < end && x.end > start) return true
  return false
}

/** True when [start, end) crosses blocked hours in the last plan's range. */
function overlapsWork(s: MayorlyState, start: number, end: number): boolean {
  return (s.calendar.workTime ?? []).some((w) => w.start < end && w.end > start)
}

const isWorkEntry = (s: MayorlyState, e: Entry) => e.ledgerId !== null && s.settings.calendar.work.tasks === 'inside' && s.settings.calendar.work.ledgerIds.includes(e.ledgerId)

/** A cleared or deleted entry leaves the calendar: its blocks go now (the replan would drop them anyway), its clerk pins go, its user events lose the link. */
function tidyCalendar(s: MayorlyState, entryId: Id) {
  const cal = s.calendar
  cal.blocks = cal.blocks.filter((b) => b.entryId !== entryId)
  cal.overflow = cal.overflow.filter((o) => o.entryId !== entryId)
  cal.events = cal.events.filter((e) => !(e.entryId === entryId && e.origin === 'clerk'))
  for (const e of cal.events) if (e.entryId === entryId) e.entryId = null
}

/** Bumped when the planner's unit changes, so the next plan starts afresh. 2: sessions instead of pomodoros, no gaps. */
const PLAN_VERSION = 2

/** The planner, against the state as it is: the new state when the plan changed, null when it is the same. */
/**
 * The entry the desk is on, as the calendar plans it. A rest keeps the task it came from; paused,
 * waiting to start, or held while another computer runs it, the desk is still on it, so every
 * computer plans it alike. Null when idle, on the couch, or on a ledger's time with no entry. A tick
 * that changes it (a superset's next slot, a rest's end) is a reason to plan again.
 */
export function deskEntry(state: MayorlyState): Id | null {
  const desk = state.desk
  const block = desk.block?.kind === 'rest' ? desk.restTask?.block ?? null : desk.block
  return desk.status !== 'idle' && block?.kind === 'focus' ? block.entryId ?? null : null
}

function replanned(state: MayorlyState, windowsIn: Interval[], horizonEndIn: number, now: number, workIn: Interval[]): MayorlyState | null {
  if (!Array.isArray(windowsIn) || windowsIn.length > 400 || !Array.isArray(workIn) || workIn.length > 400 || !Number.isFinite(horizonEndIn)) return null
  const horizonEnd = Math.min(horizonEndIn, now + 60 * 86_400_000)
  if (horizonEnd <= now) return null
  const cal = state.calendar
  const settings = state.settings.calendar
  const busy: Interval[] = [
    // One that comes back is busy each time it comes.
    ...eventsIn(state, now - 86_400_000, horizonEnd).map((e) => ({ start: e.start, end: e.end })),
    ...cal.external.filter((x) => !x.allDay && !x.free).map((x) => ({ start: x.start, end: x.end })),
  ]
  // The blocked hours, and the ledgers whose tasks go another way than all others because of them.
  const hasWork = settings.work.hours.some((d) => d.length > 0)
  const workLedgers = new Set(hasWork && settings.work.tasks !== 'around' ? settings.work.ledgerIds : [])
  const forWork = (ledgerId: Id | null) => ledgerId !== null && workLedgers.has(ledgerId)
  const tasks: PlanTask[] = []
  const assumedIds = new Set<Id>()
  // The entry the desk is on, and the minutes it really has left: the planner counts what it has
  // after its session in progress from these, so its later blocks stay where they are as the clock
  // runs.
  const desk = state.desk
  const workingId = deskEntry(state)
  let working: { id: Id; left: number } | null = null
  // Held here while another computer runs it, the focus block runs on there: its time is counted as
  // that computer counts it, as if the clock ran on from the hold to the end of the block, so both
  // plan the desk's sessions alike between syncs.
  const held = desk.heldAt !== null && desk.status === 'paused' && desk.block?.kind === 'focus' && desk.block.entryId ? desk.block : null
  const heldMs = held ? Math.max(0, Math.min(now - desk.heldAt!, held.durationMs === null ? Infinity : held.durationMs - desk.bankMs)) : 0
  // The unit of planned time is a session, not a pomodoro: as long as the entry wants between
  // the calendar's shortest and longest (the clerk picks it when it files the entry), back to
  // back with no gap, on the five-minute grid.
  const sMin = settings.sessionMin
  const sMax = settings.sessionMax
  const session = (n: number | undefined, dflt: number) => Math.min(sMax, Math.max(sMin, n ?? dflt))
  // What an estimate comes to, where the plan goes by how long things really take: once a plan, for every ledger.
  const times = settings.asTaken ? usualTimes(state) : null
  for (const e of openFlow(state)) {
    if (e.offCalendar || (settings.work.tasks === 'off' && forWork(e.ledgerId))) continue
    // No estimate: one shortest session, so the plan never waits for a number.
    const estimate = e.estimateMin ? Math.round(e.estimateMin * (times?.get(e.ledgerId) ?? 1)) : sMin
    if (!e.estimateMin) assumedIds.add(e.id)
    const spentMs = entrySpentMs(state, e.id, now) + (held?.entryId === e.id ? heldMs : 0)
    const spent = Math.floor(spentMs / 60_000)
    let pinned = 0
    for (const ev of cal.events) {
      if (ev.entryId !== e.id || ev.end <= now) continue
      pinned += Math.round((ev.end - Math.max(ev.start, now)) / 60_000)
    }
    // A real estimate is a budget desk time uses up; an assumed one is only a length, so an
    // entry without a number stays on the plan until it is cleared.
    const raw = e.estimateMin ? estimate - spent - pinned : estimate - pinned
    if (raw <= 0) continue
    const needMin = Math.ceil(raw / 5) * 5
    if (e.id === workingId) working = { id: e.id, left: e.estimateMin ? estimate - spentMs / 60_000 - pinned : estimate - pinned }
    const minChunk = session(e.minChunkMin, sMin)
    tasks.push({
      id: e.id,
      needMin,
      due: e.due ?? null,
      notBefore: e.notBefore ?? null,
      wish: dayMeant(e, now, settings.tz),
      rush: !!e.rush,
      level: e.level ?? null,
      order: e.order,
      splittable: e.splittable !== false,
      minChunkMin: minChunk,
      maxChunkMin: e.splittable === false ? null : Math.max(minChunk, session(e.maxChunkMin, sMax)),
      group: e.ledgerId,
    })
  }
  // A change in how the plan is made (the mode, the session lengths, your hours, the blocked ones
  // and the days marked off or on) releases future placements, but keeps the current block and the
  // old blocks below so moved feed items retain their ids and increment their sequences.
  const plannedWith = JSON.stringify([PLAN_VERSION, settings.mode, sMin, sMax, settings.work, settings.hours, cal.workMarks ?? [], ...(settings.asTaken ? ['as taken'] : [])])
  const changed = (cal.plannedMode ?? 'done') !== settings.mode || cal.plannedWith !== plannedWith
  const kept = (b: { start: number; end: number }) => !changed || (b.start < now && now < b.end)
  // Once the desk has left the entry shown at now for its sake (for another task, or standing down),
  // the plan is the one that went on without that session, so the entry it left goes back where the
  // plan had it instead of landing at now in front of the next.
  const left = !!cal.unpulled && cal.blocks.some((b) => b.pulled && b.start <= now && now < b.end && b.entryId !== workingId)
  const last: { entryId: Id; start: number; end: number; late: boolean; past?: boolean; pulled?: boolean }[] = left ? cal.unpulled! : cal.blocks
  const previous: Placement[] = last
    .filter(kept)
    .map((b) => ({ taskId: b.entryId, start: b.start, end: b.end, late: b.late, ...(b.past ? { past: true } : {}), ...(b.pulled ? { pulled: true } : {}) }))
  // What last time's plan held beyond those blocks: what it had no room for, and the blocks ahead a
  // change released. The session in progress counts them as owed, not as time fallen behind.
  const owed: Record<Id, number> = {}
  const owe = (id: Id, n: number) => void (owed[id] = (owed[id] ?? 0) + n)
  for (const o of cal.overflow) if (o.kind === 'no-room') owe(o.entryId, o.minutes)
  for (const b of last) if (!kept(b) && b.start >= now) owe(b.entryId, Math.round((b.end - b.start) / 60_000))
  // Nothing goes into the blocked hours: one plan, in your own hours around them. Where work is planned in them it is
  // two, since they hold that and nothing else, and it goes nowhere else.
  const work = normalize(workIn).filter((w) => w.end > now - 86_400_000 && w.start < horizonEnd)
  const inside = hasWork && settings.work.tasks === 'inside'
  const isWork = (t: PlanTask) => forWork(t.group)
  // A superset moves the desk from slot to slot by itself: the session at now of an entry this sitting
  // has worked and moved on from is the desk's doing, not the plan's, and gives way to the desk's.
  const sitting = desk.plan?.mode === 'superset' && desk.sittingId
    ? [...new Set(state.segments.flatMap((g) => (g.sittingId === desk.sittingId && g.kind === 'focus' && g.entryId ? [g.entryId] : [])))]
    : []
  const base = { now, horizonEnd, minChunkMin: sMin, gridMin: 5, breakMin: 0, spill: settings.spill, mode: settings.mode, working, owed, sitting }
  const plans = (pull: boolean, prev: Placement[]): PlanResult => {
    const part = (ts: PlanTask[], windows: Interval[], taken: Placement[] = []): PlanResult => {
      const ids = new Set(ts.map((t) => t.id))
      return plan({ ...base, busy: [...busy, ...taken], windows, tasks: ts, previous: prev.filter((p) => ids.has(p.taskId)), pull })
    }
    // The desk's entry may be shown at now outside its own time, so the other part is planned first
    // and is busy to it: the two never overlap, and the desk never moves the other part's blocks.
    let runs: PlanResult[]
    if (!inside) runs = [part(tasks, hasWork ? subtract(normalize(windowsIn), work) : windowsIn)]
    else {
      const jobs = tasks.filter(isWork)
      const mine = tasks.filter((t) => !isWork(t))
      const own = subtract(normalize(windowsIn), work)
      if (working && mine.some((t) => t.id === working!.id)) {
        const first = part(jobs, work)
        runs = [first, part(mine, own, first.placements)]
      } else {
        const first = part(mine, own)
        runs = [part(jobs, work, first.placements), first]
      }
    }
    return {
      placements: runs.flatMap((x) => x.placements).sort((a, b) => a.start - b.start || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0)),
      overflow: runs.flatMap((x) => x.overflow),
    }
  }
  const r = plans(true, previous)
  // While the desk's session sits at now only for the desk, the plan without it goes on beside it,
  // from its own last placements (at first, the plan as it was before the desk left it), so the
  // scheduled key and the schedule's nudge answer as if the desk had never moved the plan.
  const unpulled: Calendar['unpulled'] = r.placements.some((p) => p.pulled && p.start <= now && now < p.end)
    ? plans(false, (cal.unpulled ?? cal.blocks.filter((b) => !b.pulled)).filter((b) => !changed || (b.start < now && now < b.end)).map((b) => ({ taskId: b.entryId, start: b.start, end: b.end, late: b.late, ...(b.past ? { past: true } : {}) })))
        .placements.map((p) => ({ entryId: p.taskId, start: p.start, end: p.end, late: p.late, ...(p.past ? { past: true } : {}) }))
    : null
  // Chunks numbered per entry by start; ids stable per chunk number so a moved chunk keeps its feed UID.
  const byTask = new Map<Id, Placement[]>()
  for (const p of r.placements) byTask.set(p.taskId, [...(byTask.get(p.taskId) ?? []), p])
  const old = new Map(cal.blocks.map((b) => [b.id, b]))
  const blocks: CalBlock[] = []
  for (const [entryId, ps] of byTask) {
    ps.forEach((p, i) => {
      const id = `${entryId}#${i + 1}`
      const was = old.get(id)
      const seq = was ? (was.start !== p.start || was.end !== p.end ? was.seq + 1 : was.seq) : 0
      blocks.push({ id, entryId, chunk: i + 1, of: ps.length, start: p.start, end: p.end, late: p.late, seq, assumed: assumedIds.has(entryId), ...(p.past ? { past: true } : {}), ...(p.pulled ? { pulled: true } : {}) })
    })
  }
  blocks.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))
  const overflow: Overflow[] = r.overflow.map((o) => ({ entryId: o.taskId, kind: o.kind, minutes: o.minutes }))
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (same(blocks, cal.blocks) && same(overflow, cal.overflow) && same(unpulled, cal.unpulled ?? null) && same(work, cal.workTime ?? []) && cal.horizonEnd === horizonEnd && cal.plannedAt !== null && cal.plannedMode === settings.mode && cal.plannedWith === plannedWith) return null
  return { ...state, calendar: { ...cal, blocks, overflow, unpulled, plannedAt: now, horizonEnd, plannedMode: settings.mode, plannedWith, workTime: work } }
}

export const TEXT_MIN = 0.8
export const TEXT_MAX = 1.6
const textSize = (v: unknown) => Math.min(TEXT_MAX, Math.max(TEXT_MIN, Number(v) || 1))
