import type { Calendar, HoursWindow } from './model'
import type { Asker, AutoSwitchRules, HotkeyAction, MayorlyState, RuleHotkey, Settings, TeamSettings } from './model'
import { DEFAULT_ALARMS, sanitiseAlarms } from './alarms'
import { blockedFrom } from './blocked'
import { focusFromLog, housed, reconcileTomatoes, settleCouch, settleLegacyCoins, untangle } from './accounting'
import { cleanChores, withRoutine } from './chores'
import { cleanBooks } from './birthdays'
import { REMINDERS } from './reminders-settings'
import { mergeEars } from './ears'
import { factsOf, released } from './facts'
import { filesOf } from './files'
import { cut } from './format'
import { talkOf } from './talk'
import { cleanHere, isGroup } from './scope'
import { cleanSections, rankOf } from './sections'

export const DEFAULT_HOTKEYS: Record<HotkeyAction, string> = {
  plus: 'Alt+T',
  capture: 'Alt+N',
  // What is selected in the app in use, as a task: beside Capture.
  grab: 'Alt+Shift+N',
  find: 'Alt+F',
  // Everything there is to do or set, in one box.
  palette: 'Alt+K',
  // What was done last by hand, taken back.
  undo: 'Alt+U',
  // Ask an AI, with the screen as it is (MAYOR-132).
  ask: 'Alt+O',
  deck: 'Alt+M',
  pause: 'Alt+P',
  skipRest: 'Alt+R',
  hide: 'Alt+H',
  switch: 'Alt+Q',
  clear: 'Alt+C',
  // Another chore than the one a rest asks for: beside the key that says it is done.
  chore: 'Alt+A',
  move: 'Alt+G',
  drawer: 'Alt+Shift+R',
  schedule: 'Alt+S',
  scheduled: 'Alt+I',
  gaming: 'Alt+Shift+G',
  switchLog: 'Alt+Shift+H',
  // The whole screen as the timer, and back: Z for zen, clear of the editors' Alt+Shift+F.
  immersive: 'Alt+Shift+Z',
  // Side by side, and clear of every Alt key above: force mode and tips.
  tipsForce: 'Ctrl+Alt+.',
  tips: 'Ctrl+Alt+,',
  // Voice asleep and awake, as "go to sleep" and "wake up". No key until you give it one.
  voice: '',
  // Voice's questions said out loud, or only shown (MAYOR-88).
  voiceTalk: 'Alt+Shift+V',
  // Every trigger of the browser off, and on again (MAYOR-106).
  webOff: 'Alt+Shift+X',
  // The eye break on, and off again.
  eyes: 'Alt+Shift+E',
  // The auto switch rules, each on and off from anywhere. The AI prompt rule is Alt+Q's own, with
  // Shift; the others wait for a key of your choosing.
  ruleAiPrompt: 'Alt+Shift+Q',
  ruleStreamDeath: '',
  ruleStreamAd: '',
  ruleStreamOpen: '',
  ruleStreamMute: '',
  ruleLeaguePlay: '',
  ruleBg3Loading: '',
}

/** Each auto switch rule's hotkey. */
export const RULE_HOTKEY: Record<keyof AutoSwitchRules, RuleHotkey> = {
  aiPrompt: 'ruleAiPrompt',
  streamDeath: 'ruleStreamDeath',
  streamAd: 'ruleStreamAd',
  streamOpen: 'ruleStreamOpen',
  streamMute: 'ruleStreamMute',
  leaguePlay: 'ruleLeaguePlay',
  bg3Loading: 'ruleBg3Loading',
}

/** Each auto switch rule in a few words, for the pet's notice when its key turns it on or off. */
export const RULE_NAME: Record<keyof AutoSwitchRules, string> = {
  aiPrompt: 'Auto switch on AI prompts',
  streamDeath: 'Auto switch when the streamer dies',
  streamAd: 'Auto switch on stream ads',
  streamOpen: 'Auto switch to a stream you bring to the front',
  streamMute: 'Muting the streams you leave',
  leaguePlay: 'Auto switch to League when you play',
  bg3Loading: "Auto switch on Baldur's Gate 3 loading screens",
}

/** Orchestrator mode as it is kept; off unless somebody turned it on. A mode or a word this version does not know is the usual one. */
export function teamOf(x: unknown): TeamSettings {
  const t = (x && typeof x === 'object' ? x : {}) as Partial<TeamSettings>
  const role = (id: keyof TeamSettings['roles']) => (typeof t.roles?.[id] === 'string' ? cut(t.roles[id], 200) : '')
  const work = (id: keyof TeamSettings['work']) => (t.work?.[id] === 'on' || t.work?.[id] === 'off' ? t.work[id] : 'auto')
  return {
    on: t.on === true, lead: t.lead === 'chatgpt' ? 'chatgpt' : 'claude',
    roles: { claude: role('claude'), chatgpt: role('chatgpt'), gemini: role('gemini') }, auto: t.auto === 'wolf' || t.auto === 'sweatshop' ? t.auto : 'balanced', work: { claude: work('claude'), chatgpt: work('chatgpt'), gemini: work('gemini') },
  }
}

/**
 * A save's hotkeys over the defaults. A hotkey new since the save takes its default only when the
 * save does not already use that combo for something else, so an update never takes a key from you.
 */
export function hotkeysOf(saved: Partial<Record<HotkeyAction, string>> | undefined): Record<HotkeyAction, string> {
  const out = { ...DEFAULT_HOTKEYS, ...saved }
  if (!saved) return out
  const used = new Set(Object.values(saved).filter((v): v is string => typeof v === 'string' && !!v).map((v) => v.toLowerCase()))
  for (const a of Object.keys(DEFAULT_HOTKEYS) as HotkeyAction[]) {
    if (!(a in saved) && out[a] && used.has(out[a].toLowerCase())) out[a] = ''
  }
  return out
}

/** Nine to five, minutes from midnight. */
const WORKDAY: HoursWindow[] = [{ start: 9 * 60, end: 17 * 60 }]

/** The AIs Mayorly knows how to ask. Skydive opens with Option+Space, unless that was changed there. */
export const ASKERS: Asker[] = [{ id: 'gemini', on: true }, { id: 'chatgpt', on: true }, { id: 'claude', on: true }, { id: 'skydive', on: true, keys: 'Alt+Space' }]

export const DEFAULT_SETTINGS: Settings = {
  focusMin: 25,
  shortRestMin: 5,
  longRestMin: 15,
  longRestEvery: 4,
  autoStartFocus: true,
  autoStartRest: true,
  sound: true,
  impact: {
    styles: { switch: 'lightning', done: 'fire', rest: 'water', work: 'sweep', start: 'shadow', pause: 'edges', resume: 'edges', stop: 'tide', tomato: 'edges', asleep: 'silence', awake: 'shatter' },
    everyScreen: false,
    words: true,
    made: 3,
  },
  // Force mode is for whoever turns it on: a first click that does nothing reads as a broken app. A save from before that
  // had it on keeps it (sanitiseSettings).
  tips: { on: true, force: false, echo: true, letters: true, rows: 'keys', digits: 'tabs' },
  alarms: DEFAULT_ALARMS,
  hudSide: 'right',
  hudScale: 1,
  text: { pet: 1, deck: 1, plus: 1 },
  immersive: { ground: 0.6 },
  // Off until asked for: a screen that goes black unasked reads as a crash.
  eyes: { on: false, when: 'focus', everyScreen: true, skipped: 'full', force: false, video: true, tell: true },
  // Once it is turned on, as eager as it gets (docs/voice.md, Decided).
  voice: { on: false, askBeforeClear: false, talk: true, speak: false, gaming: true, sure: 'eager', any: true, anyInCalls: false, mine: true, phrase: '', mic: '', offOnBattery: false, offInCalls: false, playing: 'rest', awake: true, ownSound: null, triggers: [{ id: 'ask', words: 'ask AI', does: 'ask', keys: '', enter: true }], askWith: 'better', askModel: '', askers: ASKERS, askBy: 'order', askWeb: true, askScreen: 'off', askPlace: 'window' },
  ledgerView: 'list',
  calendar: { tz: '', hoursBeforeBlocked: {}, hours: [[], WORKDAY, WORKDAY, WORKDAY, WORKDAY, WORKDAY, []], breakMin: 0, minChunkMin: 25, horizonDays: 7, spill: true, defaultMin: 30, mode: 'done', work: { hours: [[], [], [], [], [], [], []], tasks: 'around', ledgerIds: [], usHolidays: true }, sessionMin: 30, sessionMax: 120, asTaken: false, weekBegins: 'system' },
  trayTimer: false,
  hotkeys: DEFAULT_HOTKEYS,
  ownKeys: {},
  controlToo: 'guarded',
  keymap: {},
  openAtLogin: false,
  gaming: false,
  clock: 'system',
  runWhenClosed: false,
  unusedNotice: true,
  planBars: true,
  plansOnPhone: true,
  titlesOnPhone: false,
  crashReports: 'ask',
  team: { on: false, lead: 'claude', roles: { claude: '', chatgpt: '', gemini: '' }, auto: 'balanced', work: { claude: 'auto', chatgpt: 'auto', gemini: 'auto' } },
  autoSwitch: { aiPrompt: true, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true },
  webOff: { ai: 0, streamDeath: 0, streamAd: 0, streamOpen: 0, streamMute: 0 },
  clerk: { createLedgers: true, consolidate: true, minConfidence: null, allow: { settings: 'ask', recipes: 'ask' }, fill: true, fills: { level: true, section: true, tags: true, estimate: true, steps: false } },
  marketHidden: [],
  views: [],
  chores: { on: true, pick: 'order', keep: true, again: 'day' },
  reminders: REMINDERS,
  birthdays: true,
}

export function emptyState(): MayorlyState {
  return {
    schema: 1,
    ledgers: [],
    entries: [],
    supersets: [],
    sittings: [],
    segments: [],
    tokens: [],
    clerkLog: [],
    houseRules: [],
    recipes: [],
    chores: [],
    deviceOrders: [],
    birthdays: {},
    leisure: [],
    market: [],
    trash: [],
    desk: { status: 'idle', sittingId: null, plan: null, block: null, runStartedAt: null, bankMs: 0, holster: null, previous: null, device: null, heldAt: null },
    settings: { ...DEFAULT_SETTINGS, hotkeys: { ...DEFAULT_HOTKEYS }, calendar: { ...DEFAULT_SETTINGS.calendar, hours: DEFAULT_SETTINGS.calendar.hours.map((d) => d.map((w) => ({ ...w }))), work: { hours: [[], [], [], [], [], [], []], tasks: 'around', ledgerIds: [], usHolidays: true } } },
    calendar: emptyCalendar(),
  }
}

export function emptyCalendar(): Calendar {
  return { events: [], external: [], feeds: [], blocks: [], overflow: [], plannedAt: null, horizonEnd: null }
}

/** A new install: an empty shelf and a tray. The ledgers are the user's to write. */
export function firstRunState(now: number, _newId: () => string): MayorlyState {
  const s = emptyState()
  s.clerkLog = [{ at: now, text: 'Mayorly started here' }]
  return s
}

/** Three ledgers, a rotation and a log line: the demo and the tests start here. */
export function sampleState(now: number, newId: () => string): MayorlyState {
  const s = emptyState()
  const legal = newId()
  const dance = newId()
  const career = newId()
  s.ledgers = [
    { id: legal, name: 'Legal', code: 'LGL', criterion: 'Contracts, filings, immigration, anything with a lawyer or a form.', glyph: 'scales', handWritten: true, createdAt: now },
    { id: dance, name: 'Dance', code: 'DNC', criterion: 'Practice, drills, choreography, battle prep.', glyph: 'music', handWritten: true, createdAt: now },
    { id: career, name: 'Career', code: 'CAR', criterion: 'Job applications, resume, interview prep, networking.', glyph: 'briefcase', handWritten: true, createdAt: now },
  ]
  s.supersets = [
    {
      id: newId(),
      name: 'Daily rotation',
      slots: [
        { id: newId(), target: { kind: 'ledger', ledgerId: legal }, minutes: 25 },
        { id: newId(), target: { kind: 'ledger', ledgerId: dance }, minutes: 25 },
        { id: newId(), target: { kind: 'ledger', ledgerId: career }, minutes: 25 },
      ],
      rounds: 3,
      restMin: 5,
      roundRestMin: 15,
      order: 'fixed',
      onClear: 'next-in-ledger',
    },
  ]
  s.clerkLog = [{ at: now, text: 'shelf opened: LGL DNC CAR (hand-written, locked)' }]
  return s
}

/**
 * The auto switch rules of a save. 0.1.66 kept the Claude rule as `claudeSwitch`, 0.1.67 and 0.1.68
 * as `autoSwitch.claude`, 0.1.69 and 0.1.70 as `autoSwitch.aiBreak`; turned off there, it starts off.
 */
function autoSwitchOf(s: Partial<Settings> | undefined): Settings['autoSwitch'] {
  const rules = s?.autoSwitch as (Partial<Settings['autoSwitch']> & { aiBreak?: unknown; claude?: unknown }) | undefined
  const old = rules?.aiBreak ?? rules?.claude ?? (s as { claudeSwitch?: unknown } | undefined)?.claudeSwitch
  return { aiPrompt: typeof rules?.aiPrompt === 'boolean' ? rules.aiPrompt : old !== false, streamDeath: rules?.streamDeath !== false, streamMute: rules?.streamMute !== false, streamOpen: rules?.streamOpen !== false, streamAd: rules?.streamAd !== false, leaguePlay: rules?.leaguePlay !== false, bg3Loading: rules?.bg3Loading !== false }
}

/**
 * From before "ask AI" went round them all (MAYOR-125): set to type into whatever one shortcut opened, it asked that one
 * alone, and nobody once another app had the shortcut. That is changed once, and the shortcut stays as the one that opens
 * Skydive, which it does unless somebody changed it there.
 */
function asksAll(v: Settings['voice'], before: boolean): Settings['voice'] {
  const typed = before ? (Array.isArray(v.triggers) ? v.triggers : []).find((t) => t?.does === 'type' && !!t.keys && /^\s*ask\s+ai\s*$/i.test(t.words ?? '')) : undefined
  if (!typed) return v
  return {
    ...v,
    triggers: v.triggers.map((t) => (t === typed ? { id: t.id, words: t.words, does: 'ask', keys: '', enter: true } : t)),
    askers: ASKERS.map((a) => (a.id === 'skydive' ? { ...a, keys: typed.keys, ...(typed.at ? { at: typed.at } : {}) } : a)),
  }
}

/** Before their order said anything they stood in another one: they are put into the one they have to begin with, once, and those of the person's own after them. */
const inOrder = (v: Settings['voice'], before: boolean): Settings['voice'] => {
  if (!before || !Array.isArray(v.askers)) return v
  const at = (a: Asker) => ((i) => (i < 0 ? ASKERS.length : i))(ASKERS.findIndex((x) => x.id === a?.id))
  return { ...v, askers: [...v.askers].sort((a, b) => at(a) - at(b)) }
}

/** The panel down the side was how it came until 2026-12-29, chosen by nobody, and the height of the screen: a save from then has the small window (MAYOR-146). */
const small = (v: Settings['voice']): Settings['voice'] => (v.askPlace === 'panel' ? v : { ...v, askPlace: 'window' })

/** Bring older or partial saves up to the current shape. Never drops user data. */
export function migrate(raw: unknown): MayorlyState | null {
  if (!raw || typeof raw !== 'object') return null
  const x = raw as Partial<MayorlyState>
  if (x.schema !== 1) return null
  const base = emptyState()
  return focusFromLog(reconcileTomatoes(settleCouch(untangle(settleLegacyCoins(housed({
    ...base,
    ...x,
    desk: { ...base.desk, ...x.desk },
    ledgers: (x.ledgers ?? []).map((l) => (l.sections === undefined ? l : { ...l, sections: cleanSections(l.sections) })),
    leisure: (x.leisure ?? []).map((it) => ({ ...it, ...filesOf(it), cues: Array.isArray(it.cues) ? it.cues : [] })),
    entries: released((x.entries ?? []).map((e) => ({ ...e, ...factsOf(e), ...rankOf(e), ...filesOf(e), ...talkOf(e), tomatoes: Number.isFinite(e.tomatoes) ? e.tomatoes : 0 }))),
    trash: (Array.isArray(x.trash) ? x.trash : []).filter((t) => t && typeof t.id === 'string' && Number.isFinite(t.deletedAt)).map((t) => ({ ...t, ...rankOf(t), ...filesOf(t), ...talkOf(t), tomatoes: Number.isFinite(t.tomatoes) ? t.tomatoes : 0 })),
    settings: { ...base.settings, ...x.settings, autoSwitch: autoSwitchOf(x.settings), alarms: sanitiseAlarms(x.settings?.alarms), hotkeys: hotkeysOf(x.settings?.hotkeys), immersive: { ...base.settings.immersive, ...x.settings?.immersive }, eyes: { ...base.settings.eyes, tell: x.settings?.eyes?.on !== true && x.settings?.eyes?.force !== true, ...x.settings?.eyes }, tips: { ...base.settings.tips, ...x.settings?.tips }, calendar: blockedFrom({ ...base.settings.calendar, ...x.settings?.calendar }), clerk: { ...base.settings.clerk, ...x.settings?.clerk, allow: { ...base.settings.clerk.allow, ...x.settings?.clerk?.allow } }, chores: { ...base.settings.chores, ...x.settings?.chores }, team: teamOf(x.settings?.team), voice: small(inOrder(asksAll({ ...base.settings.voice, ...x.settings?.voice }, !x.settings?.voice?.askers), !x.settings?.voice?.askBy)) },
    calendar: { ...emptyCalendar(), ...x.calendar },
    recipes: Array.isArray(x.recipes) ? x.recipes : [],
    chores: cleanChores(x.chores).map((c) => withRoutine(c, undefined, x.settings?.calendar?.tz ?? '')),
    deviceOrders: Array.isArray(x.deviceOrders) ? x.deviceOrders : [],
    market: (Array.isArray(x.market) ? x.market : []).filter((m) => m && typeof m.id === 'string' && Number.isFinite(m.price)),
    birthdays: cleanBooks(x.birthdays),
    ...cleanHere(x.here),
    // Another version may know of settings this one does not: theirs stay as they came.
    common: isGroup(x.common) ? x.common : undefined,
    ears: mergeEars(undefined, x.ears),
    ...(x.words === undefined ? {} : { words: (Array.isArray(x.words) ? x.words : []).filter((w) => w && Number.isFinite(w.at) && typeof w.by === 'string') }),
  } as MayorlyState))))))
}
