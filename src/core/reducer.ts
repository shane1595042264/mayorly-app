import { LEDGER_THEMES, type DeepPartial, type DeviceOrder, type CalBlock, type CalendarSettings, type ClerkSettings, type CalEvent, type CalFeed, type ClerkCommand, type Epoch, type ExternalEvent, type HoursWindow, type Interval, type LedgerTheme, type Overflow, type Calendar, type ClerkAllow, type Recipe, type RecipeWhen, type ImpactMoment, type ImpactSettings, type ImpactStyle } from './model'
import { normalize, plan, subtract, type Placement, type PlanResult, type PlanTask } from './schedule'
import { DEFAULT_SETTINGS } from './seed'
import { deriveCode, prefixClerk, type Clerk, type Filing } from './clerk'
import type {
  Birthday, Block, Ctx, Entry, GlyphName, HeldSession, HudEvent, Id, Ledger, LeisureItem, MayorlyState, Mode, Settings, Superset,
} from './model'
import { advance, blitzBlock, entrySpentMs, firstBlock, firstOpenInLedger, focusForSlot, initialPlan, leisureBlock, nextInFlow, openFlow, type DeployOpts } from './planner'
import { CLERK_LOG_CAP, LEDGER_CAP, COUCH_COINS_PER_TOMATO, tokensForTomato } from './rules'
import { migrate } from './seed'
import { deskWinner, mergeStates, replaceState } from './merge'
import { sanitiseAlarms } from './alarms'
import { couchCharges, couchCoin, ledgerKey, ledgerTomatoes, unharvestedTomatoes, wholeTomatoes } from './accounting'
import { completionHistory } from './history'
import { readBirthdays } from './birthdays'

/** Settings that belong to the machine, not the account: a sync never overwrites them. */
export const DEVICE_SETTINGS = ['hotkeys', 'hudSide', 'hudScale', 'openAtLogin', 'sound', 'impact', 'tips', 'alarms', 'trayTimer', 'text', 'gaming', 'autoSwitch', 'immersive', 'ledgerView', 'birthdays'] as const

/** Only settings that belong to this computer: changing them says nothing about who is at the desk. */
export const isDeviceOnly = (a: Action): boolean =>
  a.type === 'settings/update' && Object.keys(a.patch).every((k) => (DEVICE_SETTINGS as readonly string[]).includes(k))

export type Action =
  /**
   * `filing` is the AI clerk's answer, when there is one; the reducer checks it and otherwise files by prefix.
   * `start` puts the new entry on the desk at once: a focus block swaps to it with the clock where it is
   * (and comes off hold), anything else deploys a pomodoro on it.
   */
  | { type: 'entry/capture'; text: string; filing?: Filing; start?: boolean }
  | { type: 'entry/add'; title: string; ledgerId: Id | null; estimateMin: number | null }
  /** The quick drawer: notes, a checklist and context switch rules (cues), the same under an entry and a couch item. */
  | { type: 'entry/note'; id: Id; text: string }
  | { type: 'entry/subtask-add'; id: Id; text: string }
  | { type: 'entry/subtask-edit'; id: Id; subId: Id; text: string }
  | { type: 'entry/subtask-toggle'; id: Id; subId: Id }
  | { type: 'entry/subtask-delete'; id: Id; subId: Id }
  | { type: 'entry/cue-add'; id: Id; text: string }
  | { type: 'entry/cue-edit'; id: Id; index: number; text: string }
  | { type: 'entry/cue-delete'; id: Id; index: number }
  /** Watch a stream for this task's rules, or not; null goes back to its rules' words. */
  | { type: 'entry/watch'; id: Id; watch: boolean | null }
  /** The clerk filed an existing entry (a tray sweep): ledger, an estimate if it had none, and its log line. */
  | { type: 'entry/file'; id: Id; ledgerId: Id | null; estimateMin: number | null; log: string; model?: string; confidence?: 'sure' | 'unsure'; sessionMin?: number | null }
  /** You looked at an unsure filing and left it: the question mark goes, no rule is learned. */
  | { type: 'entry/confirm'; id: Id }
  | { type: 'rule/add'; text: string }
  | { type: 'rule/update'; id: Id; text: string }
  | { type: 'rule/delete'; id: Id }
  | { type: 'recipe/add'; recipe: Recipe }
  | { type: 'recipe/update'; id: Id; patch: Partial<Pick<Recipe, 'enabled' | 'name' | 'line' | 'estimateMin' | 'start'>> }
  | { type: 'recipe/remove'; id: Id }
  /** One day's run (YYYY-MM-DD in the calendar's zone): the entry is made once, here or on any computer; `start` puts it on the desk. */
  | { type: 'recipe/run'; id: Id; day: string; start?: boolean }
  /** Your answer to the clerk's question: appended to the rule it learned, or a new rule when it only confirmed. */
  | { type: 'rule/explain'; entryId: Id; ruleId: Id | null; text: string }
  | { type: 'entry/update'; id: Id; patch: Partial<Pick<Entry, 'title' | 'ledgerId' | 'estimateMin' | 'due' | 'notBefore' | 'rush' | 'splittable' | 'minChunkMin' | 'maxChunkMin' | 'offCalendar'>> }
  /** The calendar. Events are the user's (or the clerk's pins); the planner routes around them and never moves one. */
  | { type: 'calendar/event-add'; title: string; start: Epoch; end: Epoch; entryId?: Id | null; note?: string; origin?: 'user' | 'clerk' }
  | { type: 'calendar/event-update'; id: Id; patch: Partial<Pick<CalEvent, 'title' | 'start' | 'end' | 'note' | 'entryId'>> }
  | { type: 'calendar/event-delete'; id: Id }
  /** Copy a planned block into a user event on its entry: a pin the planner will keep. */
  /** Pins the block where it is, or at `start` to `end` when given (a drag). */
  | { type: 'calendar/pin'; blockId: Id; start?: Epoch; end?: Epoch }
  /** Outside calendars: a feed and what was last read from it. The address stays on the machine. */
  | { type: 'calendar/feed-add'; id: Id; label: string; titles: boolean }
  | { type: 'calendar/feed-update'; id: Id; patch: Partial<Pick<CalFeed, 'label' | 'titles'>> }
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
  /** Back from the trash: into the flow's end, into its ledger if that still exists, with its tomatoes. */
  | { type: 'entry/restore'; id: Id }
  /** Out of the trash for good. */
  | { type: 'trash/drop'; id: Id }
  | { type: 'trash/empty' }
  | { type: 'entry/delete'; id: Id }
  | { type: 'entry/move'; id: Id; toIndex: number }
  | { type: 'ledger/create'; name: string; code?: string; criterion: string; glyph: GlyphName; pays?: boolean; theme?: LedgerTheme; byClerk?: boolean; log?: string }
  /** The clerk folds a ledger it started into another; everything on it moves there. */
  | { type: 'ledger/merge'; from: Id; into: Id; log?: string }
  | { type: 'ledger/update'; id: Id; patch: Partial<Pick<Ledger, 'name' | 'code' | 'criterion' | 'glyph' | 'pays' | 'theme'>> }
  | { type: 'ledger/delete'; id: Id }
  | { type: 'superset/save'; superset: Superset }
  | { type: 'superset/delete'; id: Id }
  | { type: 'desk/deploy'; mode: Mode; supersetId?: Id | null; entryId?: Id | null; ledgerId?: Id | null; leisureId?: Id | null }
  | { type: 'leisure/add'; title: string }
  | { type: 'leisure/update'; id: Id; patch: { title?: string } }
  | { type: 'leisure/delete'; id: Id }
  /** Done with a couch item (the show watched, the game finished): off the list, and the desk goes back to the task before it. */
  | { type: 'leisure/clear'; id: Id }
  /** The market: an action for sale at a price in coins; buying it takes them at once. */
  | { type: 'market/add'; title: string; price: number; note?: string; idea?: string }
  | { type: 'market/update'; id: Id; patch: { title?: string; price?: number; note?: string } }
  | { type: 'market/delete'; id: Id }
  /** A removed item back on sale, as it was. */
  | { type: 'market/restore'; id: Id }
  | { type: 'market/buy'; id: Id }
  /** Undo a purchase made in the last MARKET_UNDO_MS: a refund record, since the coin log only grows. */
  | { type: 'market/undo'; txId?: Id; txIds?: Id[] }
  /** The quick switch: park the current session with its clock where it is and pick up the parked one where it was. */
  | { type: 'desk/switch' }
  /** The clerk says a tray entry is entertainment: it becomes a couch item and leaves the flow. */
  | { type: 'entry/toLeisure'; id: Id; log?: string; start?: boolean }
  /** The clerk read a tray entry as something at a set time: it becomes an event of yours, and the entry waits in the trash. */
  | { type: 'entry/toEvent'; id: Id; start: Epoch; end: Epoch; title?: string; log?: string }
  | { type: 'desk/pause'; at?: number }
  | { type: 'desk/resume' }
  | { type: 'desk/skip' }
  /** Leave only a rest, returning to its task with a fresh running block. */
  | { type: 'desk/skipRest' }
  | { type: 'desk/standDown' }
  | { type: 'desk/swap'; entryId?: Id | null; ledgerId?: Id | null }
  /** A final Plus menu choice, applied once when the menu closes against the current desk. */
  | { type: 'desk/select'; entryId?: Id | null; ledgerId?: Id | null; leisureId?: Id | null; mode?: Mode; supersetId?: Id | null }
  | { type: 'desk/tick' }
  /** A person did something on this computer: it becomes the active device. Sent ahead of every user action. */
  | { type: 'desk/claim'; name: string }
  | { type: 'settings/update'; patch: Partial<Settings> }
  /** From outside the computer (the connector): its own settings, changed at its next sync. `device` null is every computer. */
  | { type: 'settings/order'; device: Id | null; patch: DeepPartial<Settings> }
  /** The account's state arrived from the sync server and replaces this copy. */
  | { type: 'sync/replace'; state: unknown }
  | { type: 'sync/merge'; state: unknown; syncedAt: number | null }

export interface Result {
  state: MayorlyState
  events: HudEvent[]
}

/** Older builds strip the new planner controls and clamp the day range. Keep our choices
 * when those fields are absent; documents from a current build still sync them normally. */
function migrateSync(raw: unknown, local: MayorlyState): MayorlyState | null {
  const incoming = migrate(raw)
  if (!incoming) return null
  const calendar = (raw as Partial<MayorlyState>).settings?.calendar
  if (calendar?.mode === undefined) {
    incoming.settings.calendar.mode = local.settings.calendar.mode
    incoming.settings.calendar.horizonDays = local.settings.calendar.horizonDays
    // An old planner always uses deadline order, even if it carried our last mode stamp.
    incoming.calendar.plannedMode = 'done'
  }
  if (calendar?.defaultMin === undefined) incoming.settings.calendar.defaultMin = local.settings.calendar.defaultMin
  return incoming
}

export function reduce(state: MayorlyState, action: Action, ctx: Ctx, clerk: Clerk = prefixClerk): Result {
  if (action.type === 'desk/skipRest' && state.desk.block?.kind !== 'rest') return { state, events: [] }
  // The heartbeat runs every second; only pay for a copy when something is due.
  if (action.type === 'desk/tick' && !tickDue(state, ctx.now)) return { state, events: [] }

  // The server's document: taken whole (nothing changed here since the last sync) or merged.
  // Either way the desk is the active device's, the computer a person used last (deskWinner).
  if (action.type === 'sync/merge' || action.type === 'sync/replace') {
    const incoming = migrateSync(action.state, state)
    if (!incoming) return { state, events: [] }
    const winner = deskWinner(state, incoming, ctx.device)
    const taker = incoming.desk.device
    // Someone used another computer since: this one's run ends the moment that one took over.
    const local = winner === 'incoming' && taker !== null && taker.id !== ctx.device && state.desk.status === 'running'
      ? reduce(state, { type: 'desk/pause', at: taker.at }, ctx, clerk).state
      : state
    const next = action.type === 'sync/merge' ? mergeStates(local, incoming, action.syncedAt, ctx.device) : replaceState(local, incoming, ctx.device)
    next.settings = sanitiseSettings({ ...next.settings, ...Object.fromEntries(DEVICE_SETTINGS.map((k) => [k, state.settings[k]])) })
    next.settings = carryOut(next.settings, state.deviceOrders, incoming.deviceOrders, ctx)
    if (winner === 'local' || next.desk.status !== 'running' || taker?.id === ctx.device) return { state: next, events: [] }
    // A desk running on the active device is held here, where it stands as it arrives: only that
    // computer runs the clock, mints and rings. Anything a person does here takes it over.
    const s = structuredClone(next)
    closeSegment(s, ctx.now)
    s.desk.bankMs += Math.max(0, ctx.now - (s.desk.runStartedAt ?? ctx.now))
    s.desk.runStartedAt = null
    s.desk.status = 'paused'
    s.desk.heldAt = ctx.now
    return { state: s, events: [] }
  }

  // Contacts are read again and again and seldom change: copy only for a list that did, one due a fresh stamp,
  // or another device's list gone quiet.
  if (action.type === 'birthdays/read') {
    const next = readBirthdays(state.birthdays, ctx.device, action.people, action.from, ctx.now)
    return { state: next ? { ...state, birthdays: next } : state, events: [] }
  }

  // The planner runs often and usually changes nothing: compute first, copy only when it did.
  if (action.type === 'schedule/replan') {
    const next = replanned(state, action.windows, action.horizonEnd, ctx.now, action.work ?? [])
    return { state: next ?? state, events: [] }
  }

  const s = structuredClone(state)
  const ev: HudEvent[] = []
  const now = ctx.now

  switch (action.type) {
    case 'entry/capture': {
      const text = action.text.trim()
      if (!text) break
      const byClerk = !!(action.filing && validFiling(s, action.filing))
      const filing = byClerk ? action.filing! : clerk.file(text, s.ledgers)
      if (!filing.title) break
      // Something at a set time: an event of yours on the calendar, never an entry in a ledger.
      if (filing.event) {
        s.calendar.events.push({ id: ctx.newId(), title: filing.title.slice(0, 160), origin: 'user', entryId: null, start: filing.event.start, end: filing.event.end, createdAt: now, seq: 0 })
        log(s, now, filing.log)
        break
      }
      if (filing.leisure) {
        // Entertainment never enters the flow: it goes straight to the couch list.
        const item = couchItem(s, ctx, filing.title)
        log(s, now, filing.log)
        if (action.start && sharesClock(s)) {
          if (s.desk.block?.leisureId === item.id) { if (s.desk.status !== 'running') resumeDesk(s, ctx, ev) }
          else swapAcross(s, ctx, ev, { entryId: null, ledgerId: null, leisureId: item.id })
        } else if (action.start) deploy(s, ctx, ev, { mode: 'couch', supersetId: null, entryId: null, ledgerId: null, leisureId: item.id })
        break
      }
      const e = addEntry(s, ctx, filing.title, filing.ledgerId, filing.estimateMin)
      if (byClerk) {
        e.clerkFiled = { ledgerId: filing.ledgerId, model: filing.model ?? 'clerk', confidence: filing.confidence ?? 'sure' }
        clerkSession(e, filing.sessionMin)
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
      if (!title) break
      addEntry(s, ctx, title, validLedger(s, action.ledgerId), clampEstimate(action.estimateMin))
      break
    }
    case 'entry/note': {
      const e = taskOf(s, action.id)
      if (!e) break
      const text = action.text.trim().slice(0, 2000)
      if (text) e.notes = text
      else delete e.notes
      break
    }
    case 'entry/subtask-add': {
      const e = taskOf(s, action.id)
      const text = action.text.trim().slice(0, 160)
      if (!e || !text) break
      e.subtasks = [...(e.subtasks ?? []), { id: ctx.newId(), text, done: false }]
      break
    }
    case 'entry/subtask-edit': {
      const e = taskOf(s, action.id)
      const text = action.text.trim().slice(0, 160)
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
      const text = action.text.trim().slice(0, 160)
      if (!it || !text) break
      it.cues = [...(it.cues ?? []), text]
      break
    }
    case 'entry/cue-edit': {
      const it = taskOf(s, action.id)
      const text = action.text.trim().slice(0, 160)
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
      if (action.ledgerId === e.ledgerId) break
      e.ledgerId = action.ledgerId
      e.clerkFiled = { ledgerId: action.ledgerId, model: action.model ?? 'clerk', confidence: action.confidence ?? 'sure' }
      if (e.estimateMin === null && action.estimateMin !== null) e.estimateMin = clampEstimate(action.estimateMin)
      // Filed while on the desk (captured and started): the block follows it to its ledger.
      if (s.desk.block?.entryId === e.id) {
        s.desk.block.ledgerId = e.ledgerId
        s.desk.block.label = ledgerLabel(s, e.ledgerId)
        if (s.desk.plan?.mode === 'pomodoro') s.desk.plan.anchorLedgerId = e.ledgerId
      }
      if (typeof action.log === 'string' && action.log.trim()) log(s, now, action.log)
      break
    }
    case 'entry/confirm': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e?.clerkFiled) break
      e.clerkFiled.confidence = 'sure'
      ev.push({ type: 'clerk-wonders', at: now, entryId: e.id, ruleId: null, title: e.title, ledgerId: e.ledgerId, fromLedgerId: e.ledgerId, reason: 'confirmed' })
      break
    }
    case 'rule/explain': {
      const text = action.text.trim().slice(0, 400)
      if (!text) break
      const rule = action.ruleId ? s.houseRules.find((r) => r.id === action.ruleId) : undefined
      if (rule) {
        rule.text = `${rule.text} ${text}`.slice(0, 600)
      } else {
        const e = s.entries.find((x) => x.id === action.entryId)
        if (!e) break
        s.houseRules.push({ id: ctx.newId(), text: `"${e.title}" belongs in ${ledgerName(s, e.ledgerId)}: ${text}`.slice(0, 600), createdAt: now, learnedFrom: { title: e.title, fromLedgerId: e.ledgerId, toLedgerId: e.ledgerId } })
      }
      log(s, now, `clerk told: ${text.length > 60 ? text.slice(0, 59) + '…' : text}`)
      break
    }
    case 'rule/add': {
      const text = action.text.trim()
      if (!text) break
      s.houseRules.push({ id: ctx.newId(), text: text.slice(0, 300), createdAt: now })
      break
    }
    case 'rule/update': {
      const r = s.houseRules.find((x) => x.id === action.id)
      if (!r) break
      const text = action.text.trim()
      if (text) r.text = text.slice(0, 300)
      break
    }
    case 'rule/delete':
      s.houseRules = s.houseRules.filter((x) => x.id !== action.id)
      break
    case 'recipe/add': {
      const r = cleanRecipe(action.recipe, now)
      if (!r || s.recipes.length >= RECIPE_CAP) break
      s.recipes = [...s.recipes.filter((x) => x.id !== r.id), r]
      log(s, now, `recipe added: ${r.name}`)
      break
    }
    case 'recipe/update': {
      const r = s.recipes.find((x) => x.id === action.id)
      if (!r) break
      const next = cleanRecipe({ ...r, ...action.patch }, r.createdAt)
      if (next) Object.assign(r, next)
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
        const f = clerk.file(recipeLine(s, r.line, action.day), s.ledgers)
        if (!f.title || f.leisure) break
        e = addEntry(s, ctx, f.title, f.ledgerId, clampEstimate(r.estimateMin ?? f.estimateMin))
        e.id = id
        log(s, now, `recipe ${r.name}: ${f.title}`)
      }
      if (action.start && e.doneAt === null && s.desk.block?.entryId !== e.id) {
        const d = s.desk
        if (d.block && d.block.kind === 'focus' && d.status !== 'idle') swapTo(s, ctx, ev, e.id, e.ledgerId, true)
        else deploy(s, ctx, ev, { mode: 'pomodoro', supersetId: null, entryId: e.id, ledgerId: e.ledgerId, leisureId: null })
      }
      break
    }
    case 'entry/update': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e) break
      const p = action.patch
      if (p.title !== undefined && p.title.trim()) e.title = p.title.trim()
      planPatch(e, p)
      if (p.ledgerId !== undefined) {
        const to = validLedger(s, p.ledgerId)
        // Moving an entry the clerk filed is a correction: it becomes a house rule.
        if (e.clerkFiled && to !== e.clerkFiled.ledgerId) {
          const ruleId = learnRule(s, ctx, e.title, e.clerkFiled.ledgerId, to)
          log(s, now, `house rule learned: '${e.title.length > 40 ? e.title.slice(0, 39) + '…' : e.title}' -> ${ledgerCode(s, to)}, not ${ledgerCode(s, e.clerkFiled.ledgerId)}`)
          ev.push({ type: 'clerk-wonders', at: now, entryId: e.id, ruleId, title: e.title, ledgerId: to, fromLedgerId: e.clerkFiled.ledgerId, reason: 'moved' })
        }
        delete e.clerkFiled
        e.ledgerId = to
      }
      if (p.estimateMin !== undefined) e.estimateMin = clampEstimate(p.estimateMin)
      const b = s.desk.block
      if (b?.entryId === e.id) {
        b.ledgerId = e.ledgerId
        b.label = ledgerLabel(s, e.ledgerId)
      }
      break
    }
    case 'entry/complete':
      completeEntry(s, ctx, ev, action.id)
      tidyCalendar(s, action.id)
      break
    case 'entry/reopen': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e || e.doneAt === null) break
      e.history = [...completionHistory(s, e), { id: ctx.newId(), at: now, kind: 'reopened' }]
      e.doneAt = null
      e.order = maxOrder(s) + 1
      break
    }
    case 'entry/delete': {
      const e = s.entries.find((x) => x.id === action.id)
      if (!e) break
      if (s.desk.block?.entryId === e.id) {
        const next = s.desk.plan?.mode === 'superset' || s.desk.plan?.mode === 'pomodoro'
          ? firstOpenInLedger(s, e.ledgerId, e.id) ?? null
          : null
        swapTo(s, ctx, ev, next?.id ?? null, next?.ledgerId ?? s.desk.block.ledgerId)
      }
      s.entries = s.entries.filter((x) => x.id !== e.id)
      tidyCalendar(s, e.id)
      for (const ss of s.supersets) {
        ss.slots = ss.slots.filter((sl) => !(sl.target.kind === 'entry' && sl.target.entryId === e.id))
      }
      // Into the trash, not gone: its time and tomatoes wait with it for thirty days.
      s.trash = [...purgedTrash(s, now).filter((t) => t.id !== e.id), { ...e, deletedAt: now }]
      break
    }
    case 'entry/restore': {
      const t = s.trash.find((x) => x.id === action.id)
      if (!t || s.entries.some((x) => x.id === t.id)) break
      s.trash = purgedTrash(s, now).filter((x) => x.id !== t.id)
      const { deletedAt: _gone, ...e } = t
      e.ledgerId = e.ledgerId !== null && s.ledgers.some((l) => l.id === e.ledgerId) ? e.ledgerId : null
      e.order = maxOrder(s) + 1
      e.restoredAt = now
      e.tomatoes = unharvestedTomatoes(s, e.id, now)
      s.entries.push(e)
      break
    }
    case 'trash/drop':
      s.trash = s.trash.filter((x) => x.id !== action.id)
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
        id: ctx.newId(),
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
      if (!from || !into || from.id === into.id || from.handWritten) break
      for (const e of s.entries) {
        if (e.ledgerId === from.id) e.ledgerId = into.id
        if (e.clerkFiled?.ledgerId === from.id) e.clerkFiled.ledgerId = into.id
      }
      for (const t of s.trash) if (t.ledgerId === from.id) t.ledgerId = into.id
      for (const ss of s.supersets) for (const sl of ss.slots) if (sl.target.kind === 'ledger' && sl.target.ledgerId === from.id) sl.target.ledgerId = into.id
      const d = s.desk
      for (const b of [d.block, d.holster?.block, d.restTask?.block, d.holster?.restTask?.block]) {
        if (!b || b.ledgerId !== from.id) continue
        b.ledgerId = into.id
        if (b.kind === 'focus') b.label = into.name
      }
      for (const p of [d.plan, d.holster?.plan, d.restTask?.plan, d.holster?.restTask?.plan]) if (p && p.anchorLedgerId === from.id) p.anchorLedgerId = into.id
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
      if (p.code !== undefined) {
        const c = normaliseCode(p.code)
        if (c && !s.ledgers.some((o) => o.id !== l.id && o.code === c)) l.code = c
      }
      if (s.desk.block?.ledgerId === l.id) s.desk.block.label = l.name
      // Only a person edits a ledger: one the clerk started becomes theirs, and the clerk leaves it be.
      l.handWritten = true
      break
    }
    case 'ledger/delete': {
      const id = action.id
      if (!s.ledgers.some((l) => l.id === id)) break
      s.ledgers = s.ledgers.filter((l) => l.id !== id)
      // Nothing is lost: entries go back to the tray.
      for (const e of s.entries) if (e.ledgerId === id) e.ledgerId = null
      for (const ss of s.supersets) {
        ss.slots = ss.slots.filter((sl) => !(sl.target.kind === 'ledger' && sl.target.ledgerId === id))
      }
      if (s.desk.block?.ledgerId === id) {
        s.desk.block.ledgerId = null
        s.desk.block.label = ledgerLabel(s, null)
      }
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
      deploy(s, ctx, ev, { mode: action.mode, supersetId: action.supersetId, entryId: action.entryId, ledgerId: action.ledgerId, leisureId: action.leisureId })
      break
    case 'market/add': {
      const title = action.title.trim().slice(0, 120)
      const price = clampPrice(action.price)
      if (!title || price === null) break
      const note = action.note?.trim().slice(0, 200)
      const idea = action.idea?.trim().slice(0, 120)
      s.market.push({ id: ctx.newId(), title, price, ...(note ? { note } : {}), ...(idea ? { idea } : {}), createdAt: now, archivedAt: null })
      break
    }
    case 'market/update': {
      const it = s.market.find((x) => x.id === action.id && x.archivedAt === null)
      if (!it) break
      const title = action.patch.title?.trim().slice(0, 120)
      if (title) it.title = title
      const price = action.patch.price === undefined ? null : clampPrice(action.patch.price)
      if (price !== null) it.price = price
      if (action.patch.note !== undefined) {
        const note = action.patch.note.trim().slice(0, 200)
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
        s.tokens.push({ id: ctx.newId(), at: now, amount: -tx.amount, reason: 'refund', sittingId: tx.sittingId, marketId: tx.marketId, refundOf: tx.id })
        back += -tx.amount
        marketId = tx.marketId ?? null
      }
      if (back > 0) ev.push({ type: 'refund', at: now, tokens: back, marketId })
      break
    }
    case 'leisure/add': {
      const title = action.title.trim().slice(0, 120)
      if (!title) break
      s.leisure.push({ id: ctx.newId(), title, createdAt: now, archivedAt: null, cues: [] })
      break
    }
    case 'desk/switch': {
      // The switch is between the last two places the desk was: the entry before the last swap
      // first, like a primary and a secondary weapon, else the session parked by a redeploy.
      // Swapping to a third entry drops the oldest, parked or not.
      const back = switchBack(s)
      if (back) {
        leaveRest(s, ctx, ev, false)
        if (back.leisureId || s.desk.block?.kind === 'leisure') swapAcross(s, ctx, ev, back)
        else swapTo(s, ctx, ev, back.entryId, back.ledgerId, true)
        ev.push({ type: 'switch', at: now, label: s.desk.block?.label ?? '', parked: null })
        break
      }
      const held = switchSession(s)
      if (held) {
        bringBack(s, ctx, ev, held)
        break
      }
      if (restSession(s)) {
        leaveRest(s, ctx, ev, true)
        break
      }
      ev.push({ type: 'notice', at: now, text: 'Nothing to switch back to' })
      break
    }
    case 'leisure/update': {
      const it = s.leisure.find((x) => x.id === action.id)
      if (!it) break
      if (action.patch.title?.trim()) it.title = action.patch.title.trim().slice(0, 120)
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
        log(s, now, action.log?.trim() || `couch '${e.title.length > 40 ? e.title.slice(0, 39) + '…' : e.title}': entertainment, not a ledger`)
        break
      }
      // Elsewhere (a superset, blitz): the desk goes back to what it was on, so that is what the couch parks.
      const back = action.start ? s.desk.previous : null
      if (onDesk && action.start && !back) endSitting(s, now, ev, 'stood')
      else if (onDesk) swapTo(s, ctx, ev, back?.entryId ?? null, back?.ledgerId ?? s.desk.block?.ledgerId ?? null)
      dropForCouch(s, e, now)
      log(s, now, action.log?.trim() || `couch '${e.title.length > 40 ? e.title.slice(0, 39) + '…' : e.title}': entertainment, not a ledger`)
      if (onDesk && action.start) deploy(s, ctx, ev, { mode: 'couch', supersetId: null, entryId: null, ledgerId: null, leisureId: item.id })
      break
    }
    case 'entry/toEvent': {
      const e = s.entries.find((x) => x.id === action.id)
      // Only a line nobody has worked on: time on the desk stays with a task.
      if (!e || e.doneAt !== null || !validSpan(action.start, action.end)) break
      if (deskHolds(s, e.id) || s.segments.some((seg) => seg.entryId === e.id)) break
      s.entries = s.entries.filter((x) => x.id !== e.id)
      tidyCalendar(s, e.id)
      for (const ss of s.supersets) {
        ss.slots = ss.slots.filter((sl) => !(sl.target.kind === 'entry' && sl.target.entryId === e.id))
      }
      // In the trash, as a delete leaves it: a merge keeps it out, and Restore brings the task back.
      s.trash = [...purgedTrash(s, now).filter((t) => t.id !== e.id), { ...e, deletedAt: now }]
      s.calendar.events.push({ id: ctx.newId(), title: action.title?.trim().slice(0, 160) || e.title, origin: 'user', entryId: null, start: action.start, end: action.end, createdAt: now, seq: 0 })
      log(s, now, action.log?.trim() || `calendar '${e.title.length > 40 ? e.title.slice(0, 39) + '…' : e.title}': an event, not an entry`)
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
      leaveRest(s, ctx, ev, true)
      break
    case 'desk/skip': {
      const { block, plan, status } = s.desk
      if (!block || !plan || status === 'idle') break
      if (status === 'running') closeSegment(s, now)
      mint(s, now, ev)
      const next = advanceDesk(s, ctx, now)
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
            const entryId = e ? e.id : ledgerId ? firstOpenInLedger(s, ledgerId)?.id ?? null : null
            if (!entryId && !ledgerId) break
            swapAcross(s, ctx, ev, { entryId, ledgerId, leisureId: null })
          }
          break
        }
        if (action.mode || action.leisureId || s.desk.block?.kind !== 'focus') {
          deploy(s, ctx, ev, { ...action, mode: action.leisureId ? 'couch' : action.mode ?? 'pomodoro' })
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
        entryId = firstOpenInLedger(s, ledgerId)?.id ?? null
      } else break
      swapTo(s, ctx, ev, entryId, ledgerId, true)
      break
    }
    case 'desk/tick':
      tick(s, ctx, ev)
      break
    case 'desk/claim': {
      const d = s.desk
      // Held while the other computer ran it: the clock carries on here as if it never stopped,
      // never past the end of the block. That computer's run closes at this moment when it hears.
      if (d.heldAt !== null && d.status === 'paused' && d.block) {
        const banked = d.bankMs + Math.max(0, now - d.heldAt)
        d.bankMs = d.block.durationMs === null ? banked : Math.min(d.block.durationMs, banked)
        d.status = 'running'
        d.runStartedAt = now
        openSegment(s, ctx, now)
      }
      d.heldAt = null
      d.device = { id: ctx.device, name: action.name, at: now }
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
      const line = action.log.trim().slice(0, 200) || `clerk arranged ${applied} ${applied === 1 ? 'thing' : 'things'}`
      log(s, now, `${line}${refused ? `, ${refused} refused` : ''}`)
      break
    }
    case 'calendar/event-add': {
      const title = action.title.trim().slice(0, 160)
      const entryId = action.entryId && s.entries.some((e) => e.id === action.entryId && e.doneAt === null) ? action.entryId : null
      const t = title || (entryId ? s.entries.find((e) => e.id === entryId)!.title : '')
      if (!t || !validSpan(action.start, action.end)) break
      if (entryId && action.end <= now) break
      s.calendar.events.push({ id: ctx.newId(), title: t, origin: action.origin === 'clerk' ? 'clerk' : 'user', entryId, start: action.start, end: action.end, createdAt: now, note: action.note?.trim().slice(0, 400) || undefined, seq: 0 })
      break
    }
    case 'calendar/event-update': {
      const e = s.calendar.events.find((x) => x.id === action.id)
      if (!e) break
      const p = action.patch
      const start = p.start ?? e.start
      const end = p.end ?? e.end
      if (!validSpan(start, end)) break
      const was = JSON.stringify([e.entryId, e.title, e.note, e.start, e.end])
      if (p.entryId !== undefined) e.entryId = p.entryId && s.entries.some((x) => x.id === p.entryId && x.doneAt === null) ? p.entryId : null
      if (p.title !== undefined && p.title.trim()) e.title = p.title.trim().slice(0, 160)
      if (p.note !== undefined) e.note = p.note.trim().slice(0, 400) || undefined
      e.start = start
      e.end = end
      // Any change counts: a merge keeps the copy with the higher seq, and the feed's readers look again.
      if (JSON.stringify([e.entryId, e.title, e.note, e.start, e.end]) !== was) e.seq += 1
      // Your hand is on it now.
      e.origin = 'user'
      break
    }
    case 'calendar/event-delete':
      s.calendar.events = s.calendar.events.filter((x) => x.id !== action.id)
      break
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
      const label = action.label.trim().slice(0, 60)
      if (!label || !action.id || s.calendar.feeds.some((f) => f.id === action.id) || s.calendar.feeds.length >= 8) break
      s.calendar.feeds.push({ id: action.id, label, titles: !!action.titles, createdAt: now, lastFetchedAt: null, error: null })
      break
    }
    case 'calendar/feed-update': {
      const f = s.calendar.feeds.find((x) => x.id === action.id)
      if (!f) break
      if (action.patch.label !== undefined && action.patch.label.trim()) f.label = action.patch.label.trim().slice(0, 60)
      if (action.patch.titles !== undefined) {
        f.titles = !!action.patch.titles
        if (!f.titles) for (const x of s.calendar.external) if (x.feedId === f.id) x.title = 'Busy'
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
        .map((x) => ({ id: x.id, feedId: f.id, title: f.titles ? String(x.title ?? 'Busy').slice(0, 120) : 'Busy', start: x.start, end: x.end, allDay: !!x.allDay, free: !!x.free }))
      s.calendar.external = [...s.calendar.external.filter((x) => x.feedId !== f.id), ...fresh]
      f.lastFetchedAt = action.fetchedAt
      f.error = action.error
      break
    }
    case 'settings/update':
      s.settings = sanitiseSettings({ ...s.settings, ...action.patch })
      break
    case 'settings/order': {
      const patch = deviceOnly(action.patch)
      if (Object.keys(patch).length === 0) break
      s.deviceOrders = [...s.deviceOrders.filter((o) => now - o.at < ORDER_KEEP_MS), { id: ctx.newId(), at: now, device: action.device, patch }].slice(-ORDER_CAP)
      break
    }
  }
  return { state: s, events: ev }
}

// ---------------------------------------------------------------- desk

function deploy(s: MayorlyState, ctx: Ctx, ev: HudEvent[], opts: DeployOpts) {
  const now = ctx.now
  const plan = initialPlan(s, opts, ctx.random)
  if (!plan) {
    ev.push({ type: 'notice', at: now, text: opts.mode === 'blitz' ? 'Flow is empty' : opts.mode === 'couch' ? 'Pick something from the couch list' : 'Superset has no slots' })
    return
  }
  const next = firstBlock(s, plan, now)
  const d = s.desk
  const samePlan = (p: typeof plan | null) => p?.mode === plan.mode && p.supersetId === plan.supersetId
  const resting = restSession(s)
  if (resting && samePlan(resting.plan) && sameTask(resting.block, next)) {
    leaveRest(s, ctx, ev, true)
    return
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
    s.sittings.push({ id: sittingId, startedAt: now, endedAt: null, tomatoMs: s.settings.focusMin * 60_000, focusMs: 0, tomatoes: 0, ledgerTomatoes: {}, tokens: 0 })
    s.desk.sittingId = sittingId
    s.desk.plan = plan
    const block = firstBlock(s, plan, now)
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
      tomatoMs: s.settings.focusMin * 60_000,
      focusMs: 0,
      tomatoes: 0,
      ledgerTomatoes: {},
      tokens: 0,
    })
    s.desk.sittingId = id
  }
  s.desk.plan = plan
  const block = firstBlock(s, plan, now)
  if (!block) {
    endSitting(s, now, ev, 'complete')
    return
  }
  startBlock(s, ctx, ev, block, now, true)
}

function startBlock(s: MayorlyState, ctx: Ctx, ev: HudEvent[], block: Block, at: number, force: boolean) {
  if (block.kind === 'leisure' && (!s.desk.sittingId || balanceOf(s) < COUCH_COINS_PER_TOMATO)) {
    // A leisure block needs a coin in hand to start; each tomato of it is charged as it completes.
    ev.push({ type: 'notice', at, text: 'Out of coins: back to the desk' })
    endSitting(s, at, ev, 'complete')
    return
  }
  const auto = force || (block.kind === 'rest' ? s.settings.autoStartRest : s.settings.autoStartFocus)
  s.desk.block = block
  if (block.kind !== 'rest') s.desk.restTask = null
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

function resumeDesk(s: MayorlyState, ctx: Ctx, ev: HudEvent[]) {
  const d = s.desk
  if ((d.status !== 'paused' && d.status !== 'ready') || !d.block) return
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
 * it is on changes. In a superset the slot keeps its place in the round. Blitz times the entry
 * itself, so it deploys the couch apart.
 */
export function sharesClock(s: MayorlyState): boolean {
  const { plan, block, status } = s.desk
  return status !== 'idle' && !!plan && !!block && plan.mode !== 'blitz' && (block.kind === 'focus' || block.kind === 'leisure')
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
    // A pomodoro becomes the couch's cadence and back; a superset keeps its round and slot.
    if (plan.mode !== 'superset') {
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
      plan.mode = 'pomodoro'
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

function swapTo(s: MayorlyState, ctx: Ctx, ev: HudEvent[], entryId: Id | null, ledgerId: Id | null, resume = false) {
  const d = s.desk
  const block = d.block
  if (!block) return
  const now = ctx.now
  const running = d.status === 'running'
  const starting = !running && resume && (d.status === 'paused' || d.status === 'ready')
  if (running) closeSegment(s, now)
  mint(s, now, ev)
  // What the desk leaves is what the quick switch brings back.
  if (block.entryId !== entryId || block.ledgerId !== ledgerId) {
    d.previous = block.entryId || block.ledgerId ? { entryId: block.entryId, ledgerId: block.ledgerId } : null
  }
  block.entryId = entryId
  block.ledgerId = ledgerId
  block.label = ledgerLabel(s, ledgerId)
  if (d.plan?.mode === 'pomodoro') {
    d.plan.anchorEntryId = entryId
    d.plan.anchorLedgerId = ledgerId
  }
  if (d.plan?.mode === 'blitz' && entryId) {
    // In blitz the timer belongs to the entry, so a swap re-arms it.
    const e = s.entries.find((x) => x.id === entryId)!
    d.plan.anchorEntryId = entryId
    block.durationMs = blitzBlock(s, e, now).durationMs
    d.bankMs = 0
    if (running) d.runStartedAt = now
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
  // Settle the last interval before marking the entry cleared or changing the desk.
  if (s.desk.block?.entryId === id && s.desk.status === 'running') closeSegment(s, now)
  mint(s, now, ev)
  e.tomatoes = unharvestedTomatoes(s, id, now)
  e.history = [...completionHistory(s, e), {
    id: ctx.newId(), at: now, kind: 'cleared',
    snapshot: { title: e.title, ledgerId: e.ledgerId, notes: e.notes, subtasks: structuredClone(e.subtasks ?? []) },
  }]
  e.doneAt = now
  ev.push({ type: 'cleared', at: now, entryId: e.id, title: e.title })
  // The harvest: every tomato grown on the entry pays out now.
  const grown = e.tomatoes ?? 0
  if (grown > 0) {
    // The ledger it is cleared from decides whether the crop pays.
    const amount = ledgerPays(s, e.ledgerId) ? grown * tokensForTomato(1) : 0
    const sittingId = s.desk.sittingId ?? e.id
    s.tokens.push({ id: `${e.id}:harvest:${now}`, at: now, amount, reason: 'harvest', tomatoes: grown, sittingId, entryId: e.id })
    const sitting = s.sittings.find((x) => x.id === s.desk.sittingId)
    if (sitting) sitting.tokens += amount
    e.tomatoes = 0
    e.harvestedAt = now
    ev.push({ type: 'harvest', at: now, entryId: e.id, title: e.title, tomatoes: grown, tokens: amount })
  }

  const d = s.desk
  if (!d.block || d.block.entryId !== id || !d.plan) return
  const mode = d.plan.mode

  if (mode === 'blitz') {
    if (d.status === 'running') closeSegment(s, now)
    mint(s, now, ev)
    const next = advanceDesk(s, ctx, now)
    if (!next) endSitting(s, now, ev, 'flow-clear')
    else startBlock(s, ctx, ev, next, now, false)
    return
  }
  if (mode === 'superset') {
    const ss = s.supersets.find((x) => x.id === d.plan!.supersetId)
    if (ss?.onClear === 'next-slot') {
      if (d.status === 'running') closeSegment(s, now)
      mint(s, now, ev)
      const next = advanceDesk(s, ctx, now)
      if (!next) endSitting(s, now, ev, 'complete')
      else startBlock(s, ctx, ev, next, now, false)
      return
    }
    const next = firstOpenInLedger(s, d.block.ledgerId)
    swapTo(s, ctx, ev, next?.id ?? null, d.block.ledgerId)
    return
  }
  // Pomodoro stays in the ledger you were working; only a ledger-less plan follows the flow.
  const stay = d.plan.anchorLedgerId
  const next = stay ? firstOpenInLedger(s, stay) : nextInFlow(s, id)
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
  const d = s.desk
  const live = d.block?.kind === 'leisure' && d.block.leisureId === id
  const resting = !live && restSession(s)?.block.leisureId === id
  const back = live ? switchBack(s) : null
  ev.push({ type: 'cleared', at: ctx.now, entryId: null, leisureId: id, title: it.title })
  if (live && back && (back.entryId || back.ledgerId)) {
    swapAcross(s, ctx, ev, { entryId: back.entryId, ledgerId: back.ledgerId, leisureId: null })
    s.desk.previous = null
  } else if (live || resting || (d.plan?.mode === 'couch' && d.plan.leisureId === id)) endSitting(s, ctx.now, ev, 'stood')
  it.archivedAt = ctx.now
}

function endSitting(s: MayorlyState, at: number, ev: HudEvent[], reason: 'stood' | 'complete' | 'flow-clear') {
  const d = s.desk
  if (d.status === 'running') closeSegment(s, at)
  mint(s, at, ev)
  const sitting = s.sittings.find((x) => x.id === d.sittingId)
  if (sitting) {
    sitting.endedAt = at
    ev.push({ type: 'sitting-end', at, reason, focusMs: sitting.focusMs, tomatoes: sitting.tomatoes, tokens: sitting.tokens })
  }
  const held = d.holster ? taskSession(s, d.holster) : null
  s.desk = { status: 'idle', sittingId: null, plan: null, block: null, runStartedAt: null, bankMs: 0, holster: null, previous: null, device: s.desk.device, heldAt: null }
  // The parked session comes back, paused where it was.
  if (held) restore(s, null, held, at, false)
}

/** Whether desk time in this ledger mints coins; the tray and a missing ledger do. */
export function ledgerPays(s: MayorlyState, ledgerId: Id | null): boolean {
  const l = ledgerId ? s.ledgers.find((x) => x.id === ledgerId) : null
  return !l || l.pays !== false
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
  const oneClock = !!d.plan && d.plan.mode !== 'blitz' && (block.kind === 'focus' || block.kind === 'leisure')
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
  const bankMs = d.bankMs + (d.status === 'running' && d.runStartedAt !== null ? Math.max(0, at - d.runStartedAt) : 0)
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

/** Brings a parked session back as the current one, running (the switch) or paused (after a stand down). */
function restore(s: MayorlyState, ctx: Ctx | null, held: HeldSession, at: number, run: boolean) {
  const d = s.desk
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
function advanceDesk(s: MayorlyState, ctx: Ctx, at: number): Block | null {
  const d = s.desk
  if (!d.plan || !d.block) return null
  const task = d.block.kind !== 'rest' ? { plan: structuredClone(d.plan), block: structuredClone(d.block) } : null
  const next = advance(s, d.plan, d.block, at, ctx.random)
  if (next?.kind === 'rest' && task) {
    // The completed block still counts toward cadence and has already paid its coin, if any.
    task.plan.focusCount = d.plan.focusCount
    if (task.plan.mode === 'couch' || task.plan.mode === 'pomodoro') task.block.round = d.plan.focusCount + 1
    d.restTask = task
  }
  return next
}

/** Resolve a saved rest to its last actual task, with a fresh task clock. Pure, also used by labels. */
function taskSession(s: MayorlyState, held: HeldSession): HeldSession | null {
  if (held.block.kind !== 'rest') return held
  const plan = structuredClone(held.restTask?.plan ?? held.plan)
  let block = held.restTask?.block ? structuredClone(held.restTask.block) : null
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
    } else if (plan.mode === 'pomodoro') {
      if (last) { plan.anchorEntryId = last.entryId; plan.anchorLedgerId = last.ledgerId }
      block = firstBlock(s, plan, 0)
      if (block) block.round = plan.focusCount + 1
    }
  }
  if (!block || block.kind === 'rest') return null
  if (block.kind === 'leisure') {
    const item = s.leisure.find(x => x.id === block!.leisureId && x.archivedAt === null)
    if (!item) return null
    block.label = item.title
  } else {
    const ledger = s.ledgers.find(l => l.id === block!.ledgerId)
    const entry = s.entries.find(e => e.id === block!.entryId && e.doneAt === null) ?? firstOpenInLedger(s, ledger?.id ?? null)
    block.entryId = entry?.id ?? null
    block.ledgerId = entry?.ledgerId ?? ledger?.id ?? null
    block.label = ledgerLabel(s, block.ledgerId)
    if (plan.mode === 'pomodoro') {
      plan.anchorEntryId = block.entryId
      plan.anchorLedgerId = block.ledgerId
    }
  }
  return { sittingId: held.sittingId, plan, block, bankMs: 0 }
}

export function restSession(s: MayorlyState): HeldSession | null {
  const d = s.desk
  if (d.block?.kind !== 'rest' || !d.plan || !d.sittingId) return null
  return taskSession(s, { sittingId: d.sittingId, plan: d.plan, block: d.block, bankMs: 0, restTask: d.restTask })
}

function leaveRest(s: MayorlyState, ctx: Ctx, ev: HudEvent[], run: boolean) {
  const held = restSession(s)
  if (!held) return
  if (held.block.kind === 'leisure' && balanceOf(s) < COUCH_COINS_PER_TOMATO) {
    ev.push({ type: 'notice', at: ctx.now, text: 'No coins: a tomato at the desk buys a tomato on the couch' })
    return
  }
  if (s.desk.status === 'running') closeSegment(s, ctx.now)
  restore(s, ctx, held, ctx.now, run)
  if (run) ev.push({ type: 'block', at: ctx.now, block: held.block, started: true })
}

function tickDue(s: MayorlyState, now: number): boolean {
  const d = s.desk
  if (d.status !== 'running' || !d.block || d.runStartedAt === null) return false
  const end = blockEndsAt(s)
  if (end !== null && now >= end) return true
  const sitting = s.sittings.find((x) => x.id === d.sittingId)
  if (!sitting) return false
  if (d.block.kind === 'leisure') return !!d.block.leisureId && (balanceOf(s) < COUCH_COINS_PER_TOMATO || couchCharges(s, d.block.leisureId, now).length > 0)
  if (d.block.kind !== 'focus') return false
  const entry = s.entries.find(e => e.id === d.block!.entryId && e.doneAt === null)
  if (entry) return unharvestedTomatoes(s, entry.id, now) !== entry.tomatoes
  return wholeTomatoes(ledgerTomatoes(s, sitting.id, d.block.ledgerId, now)) > (sitting.ledgerTomatoes?.[ledgerKey(d.block.ledgerId)] ?? 0)
}

/** Absolute end of the running block, or null when it counts up or never auto-ends. */
export function blockEndsAt(s: MayorlyState): number | null {
  const d = s.desk
  if (!d.block || d.runStartedAt === null || d.block.durationMs === null) return null
  // A blitz entry is finished by you, not by the clock; past its estimate it runs into overtime.
  if (d.plan?.mode === 'blitz' && d.block.kind === 'focus') return null
  return d.runStartedAt + (d.block.durationMs - d.bankMs)
}

function tick(s: MayorlyState, ctx: Ctx, ev: HudEvent[]) {
  const now = ctx.now
  for (let guard = 0; guard < 64; guard++) {
    const d = s.desk
    if (d.status !== 'running' || !d.block || !d.plan) return
    const end = blockEndsAt(s)
    if (end === null || now < end) {
      mint(s, now, ev)
      // The couch runs on a coin in hand: with none left for the next tomato, it is back to the desk.
      if (d.block.kind === 'leisure' && balanceOf(s) < COUCH_COINS_PER_TOMATO) {
        ev.push({ type: 'notice', at: now, text: 'Out of coins: back to the desk' })
        endSitting(s, now, ev, 'complete')
      }
      return
    }
    closeSegment(s, end)
    mint(s, end, ev)
    const next = advanceDesk(s, ctx, end)
    if (!next) {
      endSitting(s, end, ev, 'complete')
      return
    }
    startBlock(s, { ...ctx, now: end }, ev, next, end, false)
  }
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
    const amount = ledgerPays(s, block.ledgerId) ? tokensForTomato(n) : 0
    sitting.tokens += amount
    s.tokens.push({ id: `${sitting.id}:ledger:${key}:${n}`, at, amount, reason: 'tomato', tomatoes: 1, sittingId: sitting.id })
    ev.push({ type: 'tomato', at, n: sitting.tomatoes, tokens: amount, entryId: null })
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
  // One clock: anything still open (a stray a merge brought) ends where this begins.
  closeSegment(s, at)
  s.segments.push({
    id: ctx.newId(),
    sittingId,
    kind: block.kind,
    ledgerId: block.ledgerId,
    entryId: block.entryId,
    ...(block.kind === 'leisure' ? { leisureId: block.leisureId ?? null } : {}),
    start: at,
    end: null,
  })
}

/** What the drawer writes under: an entry or a couch item, the same notes, checklist and cues. */
const taskOf = (s: MayorlyState, id: Id) => s.entries.find((x) => x.id === id) ?? s.leisure.find((x) => x.id === id)

/** The couch list's item with this title, made if there is none. */
/**
 * An entry that became a couch item leaves the flow, its calendar and its superset slots. One with
 * time on it goes to the trash, so its intervals and tomatoes wait there as a deleted entry's do and
 * a move made by mistake can be undone; a line nobody worked on is simply gone.
 */
function dropForCouch(s: MayorlyState, e: Entry, now: number) {
  s.entries = s.entries.filter((x) => x.id !== e.id)
  tidyCalendar(s, e.id)
  for (const ss of s.supersets) {
    ss.slots = ss.slots.filter((sl) => !(sl.target.kind === 'entry' && sl.target.entryId === e.id))
  }
  if (s.segments.some((seg) => seg.entryId === e.id)) {
    s.trash = [...purgedTrash(s, now).filter((t) => t.id !== e.id), { ...e, deletedAt: now }]
  }
}

function couchItem(s: MayorlyState, ctx: Ctx, title: string, from?: Entry): LeisureItem {
  const key = title.toLowerCase()
  const have = s.leisure.find((x) => x.archivedAt === null && x.title.toLowerCase() === key)
  if (have) return have
  const item: LeisureItem = { id: ctx.newId(), title, createdAt: ctx.now, archivedAt: null, cues: from?.cues ?? [], notes: from?.notes, subtasks: from?.subtasks }
  if (typeof from?.watch === 'boolean') item.watch = from.watch
  s.leisure.push(item)
  return item
}

/** Ends the desk's run. Every open interval ends, not only the first: one left open kept counting through every switch after it. */
function closeSegment(s: MayorlyState, at: number) {
  for (const seg of s.segments) {
    if (seg.end !== null) continue
    seg.end = Math.max(seg.start, at)
    if (seg.kind === 'focus') {
      const sitting = s.sittings.find((x) => x.id === seg.sittingId)
      if (sitting) sitting.focusMs += seg.end - seg.start
    }
  }
}

// ---------------------------------------------------------------- helpers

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
  const dup = s.houseRules.find((r) => r.learnedFrom && r.learnedFrom.title.toLowerCase() === title.toLowerCase() && r.learnedFrom.toLedgerId === to)
  if (dup) return dup.id
  const id = ctx.newId()
  const text = `Entries like "${title}" go to ${ledgerName(s, to)}, not ${ledgerName(s, from)}.`
  s.houseRules.push({ id, text, createdAt: ctx.now, learnedFrom: { title, fromLedgerId: from, toLedgerId: to } })
  return id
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
  if (f.ledgerId !== null && !s.ledgers.some((l) => l.id === f.ledgerId)) return false
  if (f.estimateMin !== null && (!Number.isFinite(f.estimateMin) || f.estimateMin <= 0 || f.estimateMin > 24 * 60)) return false
  return true
}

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
    text: { pet: textSize(x.text?.pet), deck: textSize(x.text?.deck), plus: textSize(x.text?.plus) },
    calendar: sanitiseCalendar(x.calendar),
    alarms: sanitiseAlarms(x.alarms),
    clerk: sanitiseClerk(x.clerk),
    gaming: x.gaming === true,
    impact: sanitiseImpact(x.impact, switchPulse),
    tips: { on: x.tips?.on !== false, force: x.tips?.force !== false, echo: x.tips?.echo !== false },
    autoSwitch: { aiPrompt: x.autoSwitch?.aiPrompt !== false, streamDeath: x.autoSwitch?.streamDeath !== false, streamMute: x.autoSwitch?.streamMute !== false, streamOpen: x.autoSwitch?.streamOpen !== false, streamAd: x.autoSwitch?.streamAd !== false, leaguePlay: x.autoSwitch?.leaguePlay !== false, bg3Loading: x.autoSwitch?.bg3Loading !== false },
    marketHidden: Array.isArray(x.marketHidden) ? [...new Set(x.marketHidden.filter((t): t is string => typeof t === 'string'))].slice(0, 50) : [],
    birthdays: x.birthdays !== false,
  }
}

/** An order nobody has carried out by now is stale: the computer it was for has been off for a month. */
const ORDER_KEEP_MS = 30 * 86_400_000
const ORDER_CAP = 50

/** Only the settings a computer keeps to itself; the rest sync as they are and need no order. */
const deviceOnly = (patch: DeepPartial<Settings>): DeepPartial<Settings> =>
  Object.fromEntries(Object.entries(patch ?? {}).filter(([k, v]) => v !== undefined && (DEVICE_SETTINGS as readonly string[]).includes(k)))

const isGroup = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** `patch` over `base`, group by group, so changing one switch leaves its neighbours. */
export function mergeSettings<T>(base: T, patch: DeepPartial<NoInfer<T>>): T {
  const out = { ...base } as Record<string, unknown>
  for (const [k, v] of Object.entries(patch as object)) if (v !== undefined) out[k] = isGroup(v) && isGroup(out[k]) ? mergeSettings(out[k], v) : v
  return out as T
}

/** The orders this computer has not seen yet and that are for it, oldest first. Seen means they were in its copy before this sync. */
function carryOut(settings: Settings, had: DeviceOrder[], incoming: DeviceOrder[], ctx: Ctx): Settings {
  const seen = new Set(had.map((o) => o.id))
  const mine = incoming
    .filter((o) => o && !seen.has(o.id) && (o.device === null || o.device === ctx.device) && ctx.now - o.at < ORDER_KEEP_MS && isGroup(o.patch))
    .sort((a, b) => a.at - b.at)
  return mine.length ? sanitiseSettings(mine.reduce<Settings>((x, o) => mergeSettings(x, deviceOnly(o.patch)), settings)) : settings
}

const IMPACT_STYLES: readonly ImpactStyle[] = ['off', 'edges', 'ripple', 'shockwave', 'sweep', 'tide']

function sanitiseImpact(c: Partial<ImpactSettings> | undefined, switchPulse: boolean | undefined): ImpactSettings {
  const base = DEFAULT_SETTINGS.impact
  const styles = { ...base.styles }
  // The edge glow turned off before there were styles: the switch stays quiet.
  if (!c && switchPulse === false) styles.switch = 'off'
  for (const k of Object.keys(styles) as ImpactMoment[]) {
    const v = c?.styles?.[k]
    if (v && IMPACT_STYLES.includes(v)) styles[k] = v
  }
  return { styles, everyScreen: c?.everyScreen === true, words: c?.words !== false }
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
    breakMin: step5(c?.breakMin, 0, 60, base.breakMin),
    minChunkMin: step5(c?.minChunkMin, 5, 240, base.minChunkMin),
    horizonDays: Math.min(28, Math.max(1, Math.round(Number(c?.horizonDays)) || base.horizonDays)),
    spill: c?.spill === undefined ? base.spill : !!c.spill,
    defaultMin: step5(c?.defaultMin, 5, 240, base.defaultMin),
    mode: c?.mode === 'rotate' || c?.mode === 'done' ? c.mode : base.mode,
    work: {
      hours: cleanHours(Array.isArray(w?.hours) ? w!.hours : base.work.hours),
      ledgerIds: Array.isArray(w?.ledgerIds) ? [...new Set(w!.ledgerIds.filter((x) => typeof x === 'string'))].slice(0, 20) : [],
      usHolidays: w?.usHolidays === undefined ? base.work.usHolidays : !!w.usHolidays,
    },
    sessionMin,
    sessionMax: Math.max(sessionMin, step5(c?.sessionMax, 5, 480, base.sessionMax)),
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

const RECIPE_CAP = 40

/** A recipe as the reducer keeps it, every field checked; null when it cannot run. */
function cleanRecipe(r: Partial<Recipe> | undefined, now: Epoch): Recipe | null {
  if (!r || typeof r.id !== 'string' || !r.id) return null
  const line = String(r.line ?? '').trim().slice(0, 160)
  const w = r.when
  let when: RecipeWhen | null = null
  if (w?.kind === 'daily') {
    const at = Math.round(Number(w.at))
    if (Number.isFinite(at) && at >= 0 && at < 1440) when = { kind: 'daily', days: w.days === 'weekdays' || w.days === 'everyday' ? w.days : 'workdays', at, holidays: !!w.holidays }
  } else if (w?.kind === 'key' && typeof w.key === 'string' && /^((Ctrl|Alt|Shift|Super|Meta|CmdOrCtrl)\+)+[A-Z0-9]$/i.test(w.key.trim())) {
    when = { kind: 'key', key: w.key.trim() }
  }
  if (!line || !when) return null
  const est = Number(r.estimateMin)
  return {
    id: r.id,
    name: String(r.name ?? '').trim().slice(0, 120) || line,
    when,
    line,
    estimateMin: Number.isFinite(est) && est > 0 ? Math.min(1440, Math.round(est)) : null,
    start: !!r.start,
    enabled: r.enabled !== false,
    createdAt: Number.isFinite(r.createdAt) ? r.createdAt! : now,
  }
}

/** A recipe's line for a day: {date} is the month and day, with the year only when that title is already taken by another entry. */
export function recipeLine(s: MayorlyState, line: string, day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const short = line.replace(/\{date\}/gi, `${m}/${d}`)
  if (short === line) return line
  const title = prefixClerk.file(short, s.ledgers).title.toLowerCase()
  const taken = [...s.entries, ...s.trash].some((e) => e.title.toLowerCase() === title && !e.id.endsWith(`:${day}`))
  return taken ? line.replace(/\{date\}/gi, `${m}/${d}/${y}`) : short
}

/** The clerk's session length, only where nobody set one: a length you chose stays yours. */
function clerkSession(e: Entry, n: unknown) {
  if (e.maxChunkMin !== undefined || typeof n !== 'number' || !Number.isFinite(n) || n < 5) return
  e.maxChunkMin = Math.min(480, Math.round(n / 5) * 5)
}

/** The calendar knobs on an entry, each checked; a bad value is left as it was. */
function planPatch(e: Entry, p: Partial<Pick<Entry, 'due' | 'notBefore' | 'rush' | 'splittable' | 'minChunkMin' | 'maxChunkMin' | 'offCalendar'>>) {
  const epochOrNull = (v: unknown): Epoch | null | undefined => (v === null ? null : typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined)
  if (p.due !== undefined) {
    const v = epochOrNull(p.due)
    if (v !== undefined) e.due = v
  }
  if (p.notBefore !== undefined) {
    const v = epochOrNull(p.notBefore)
    if (v !== undefined) e.notBefore = v
  }
  if (e.due !== null && e.due !== undefined && e.notBefore !== null && e.notBefore !== undefined && e.notBefore > e.due) e.notBefore = null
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
    const title = String(c.title ?? '').trim().slice(0, 160)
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
      planPatch(e, { due: Math.round(c.at) })
      return true
    }
    case 'notBefore': {
      if (c.at === null) {
        e.notBefore = null
        return true
      }
      const t = future(c.at)
      if (t === null) return false
      planPatch(e, { notBefore: t })
      return true
    }
    case 'rush':
      e.rush = !!c.on
      return true
    case 'off':
      e.offCalendar = !!c.on
      return true
    case 'split':
      planPatch(e, { splittable: !!c.splittable, minChunkMin: c.minChunkMin, maxChunkMin: c.maxChunkMin })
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
      // Work time holds work: anything else the clerk places there is refused.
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
  for (const x of s.calendar.events) if (x.origin === 'user' && x.start < end && x.end > start) return true
  for (const x of s.calendar.external) if (!x.allDay && !x.free && x.start < end && x.end > start) return true
  return false
}

/** True when [start, end) crosses work time in the last plan's range. */
function overlapsWork(s: MayorlyState, start: number, end: number): boolean {
  return (s.calendar.workTime ?? []).some((w) => w.start < end && w.end > start)
}

const isWorkEntry = (s: MayorlyState, e: Entry) => e.ledgerId !== null && s.settings.calendar.work.ledgerIds.includes(e.ledgerId)

function validSpan(start: unknown, end: unknown): boolean {
  return typeof start === 'number' && typeof end === 'number' && Number.isFinite(start) && Number.isFinite(end) && end > start && end - start <= 86_400_000
}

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
    ...cal.events.map((e) => ({ start: e.start, end: e.end })),
    ...cal.external.filter((x) => !x.allDay && !x.free).map((x) => ({ start: x.start, end: x.end })),
  ]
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
  for (const e of openFlow(state)) {
    if (e.offCalendar) continue
    // No estimate: one shortest session, so the plan never waits for a number.
    const estimate = e.estimateMin || sMin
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
      rush: !!e.rush,
      order: e.order,
      splittable: e.splittable !== false,
      minChunkMin: minChunk,
      maxChunkMin: e.splittable === false ? null : Math.max(minChunk, session(e.maxChunkMin, sMax)),
      group: e.ledgerId,
    })
  }
  // A change in how the plan is made (the mode, the session lengths, your hours, the work schedule
  // and the days marked off or on) releases future placements, but keeps the current block and the
  // old blocks below so moved feed items retain their ids and increment their sequences.
  const plannedWith = JSON.stringify([PLAN_VERSION, settings.mode, sMin, sMax, settings.work, settings.hours, cal.workMarks ?? []])
  const changed = (cal.plannedMode ?? 'done') !== settings.mode || cal.plannedWith !== plannedWith
  const kept = (b: { start: number; end: number }) => !changed || (b.start < now && now < b.end)
  // Once the desk has left the entry shown at now for its sake (for another task, or standing down),
  // the plan is the one that went on without that session, so the entry it left goes back where the
  // plan had it instead of landing at now in front of the next.
  const left = !!cal.unpulled && cal.blocks.some((b) => b.pulled && b.start <= now && now < b.end && b.entryId !== workingId)
  const last: { entryId: Id; start: number; end: number; late: boolean; pulled?: boolean }[] = left ? cal.unpulled! : cal.blocks
  const previous: Placement[] = last
    .filter(kept)
    .map((b) => ({ taskId: b.entryId, start: b.start, end: b.end, late: b.late, ...(b.pulled ? { pulled: true } : {}) }))
  // What last time's plan held beyond those blocks: what it had no room for, and the blocks ahead a
  // change released. The session in progress counts them as owed, not as time fallen behind.
  const owed: Record<Id, number> = {}
  const owe = (id: Id, n: number) => void (owed[id] = (owed[id] ?? 0) + n)
  for (const o of cal.overflow) if (o.kind === 'no-room') owe(o.entryId, o.minutes)
  for (const b of last) if (!kept(b) && b.start >= now) owe(b.entryId, Math.round((b.end - b.start) / 60_000))
  // Work time holds the work ledgers' entries and nothing else; everything else goes in your
  // own hours outside it. Without a work schedule there is one plan, as before.
  const work = normalize(workIn).filter((w) => w.end > now - 86_400_000 && w.start < horizonEnd)
  const hasWork = settings.work.hours.some((d) => d.length > 0)
  const workLedgers = new Set(settings.work.ledgerIds)
  const isWork = (t: PlanTask) => hasWork && t.group !== null && workLedgers.has(t.group)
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
    if (!hasWork) runs = [part(tasks, windowsIn)]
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
    ? plans(false, (cal.unpulled ?? cal.blocks.filter((b) => !b.pulled)).filter((b) => !changed || (b.start < now && now < b.end)).map((b) => ({ taskId: b.entryId, start: b.start, end: b.end, late: b.late })))
        .placements.map((p) => ({ entryId: p.taskId, start: p.start, end: p.end, late: p.late }))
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
      blocks.push({ id, entryId, chunk: i + 1, of: ps.length, start: p.start, end: p.end, late: p.late, seq, assumed: assumedIds.has(entryId), ...(p.pulled ? { pulled: true } : {}) })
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
