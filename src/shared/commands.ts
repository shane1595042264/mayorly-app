import {
  ALARM_TONES, brief, dayAt, dayTime, foldSearch, initialPlan, lengthSaid, nearWord, peekNext, RULE_HOTKEY, RULE_NAME, searchWords,
  type Action, type AutoSwitchRules, type Block, type HotkeyAction, type MayorlyState, type Settings, type TeamAuto,
} from '../core/index'
import { IMPACT_MOMENTS, IMPACT_STYLES } from './impact'
import { WEB_FOR, WEB_FOREVER, webAllOff, webSet, webUntil } from './weboff'
import { linuxKey } from './linux'
import { byHand, teamBy } from './vacation'
import { dayKey, machineZone, workOn } from './windows'

// Everything that can be done or set, by name: the box that Option+K opens (capture/Palette.tsx), and a key of its own
// for any of it (`settings.ownKeys`). One list for the page, the shell and the browser build, so a setting is written
// here once and has all of it: a name to be found by, its value, a way to change it, a shortcut. The test beside this
// walks the settings and fails for one that is neither here nor named with why it is not (NOT_HERE). Pure.

/** A page of the deck. */
export type Tab = 'Flow' | 'Calendar' | 'Shelf' | 'Chores' | 'Leisure' | 'Record' | 'AI' | 'Settings'
/** An area of Settings. */
export type AreaId = 'timer' | 'switch' | 'voice' | 'sound' | 'pet' | 'calendar' | 'clerk' | 'keys' | 'account' | 'admin'

/** What a setting can be. A share is kept as a fraction and said in percent. */
export type Is =
  | { kind: 'on' }
  | { kind: 'one'; of: readonly Choice[] }
  | { kind: 'number'; min: number; max: number; step: number; unit: 'min' | '%' | '' }
export type Value = boolean | number | string
/** `also`: what else a whole line may call it, with commas between. */
export type Choice = readonly [value: Value, label: string, also?: string]

/** Which computer this is, for what only some have. */
export interface On {
  linux?: boolean
  mac: boolean
  /** The app, not the browser build. */
  app: boolean
}

interface Knob {
  title: string
  area: AreaId
  is: Is
  /** What else one would call it. */
  words: string
  /** Only on a Mac, or only in the app. */
  only?: 'mac' | 'app'
  /** Its shortcut has a place of its own already. */
  hotkey?: HotkeyAction
  /** Somebody it is about, who is turned on and off by name: "turn off ChatGPT", "ChatGPT off". */
  who?: string
  get?: (s: Settings, on: On) => Value
  put?: (s: Settings, v: Value, now: number) => Partial<Settings>
}

const on: Is = { kind: 'on' }
const one = (of: readonly Choice[]): Is => ({ kind: 'one', of })
const number = (min: number, max: number, step: number, unit: 'min' | '%' | '' = ''): Is => ({ kind: 'number', min, max, step, unit })
const percent = (min: number, max: number): Is => number(min, max, 5, '%')

/** So long ahead something rings, or never. */
const lead = (now: string): Is => one([[-1, 'Never'], [0, now], ...([[5, '5 min before'], [10, '10 min before'], [15, '15 min before'], [30, '30 min before'], [60, 'An hour before'], [1440, 'A day before']] as const)])
const leadOf = (k: 'eventMin' | 'dueMin'): Pick<Knob, 'get' | 'put'> => ({ get: (s) => s.reminders[k] ?? -1, put: (s, v) => ({ reminders: { ...s.reminders, [k]: Number(v) < 0 ? null : Number(v) } }) })
const rule = (r: keyof AutoSwitchRules, words: string): Knob => ({ title: RULE_NAME[r], area: 'switch', is: on, words: `auto switch, rule, trigger, ${words}`, only: 'app', hotkey: RULE_HOTKEY[r] })
const MODE_NAME = { focus: 'In focus', always: 'Any time' } as const
/** Whether one of the team is given work (shared/vacation.ts). */
const mate = (who: string): Knob => ({ title: `${who} on the team`, area: 'account', is: one([['auto', 'Auto'], ['on', 'Works'], ['off', 'Off', 'on vacation']]), words: 'vacation, rest, pause, pace, stop using, use, work, teammate, orchestrator mode', only: 'app', who })

/** Every setting with a value one can say, by its place in the settings. */
export const KNOBS: Record<string, Knob> = {
  focusMin: { title: 'Focus length', area: 'timer', is: number(1, 180, 5, 'min'), words: 'pomodoro, tomato, block, work minutes, timer' },
  shortRestMin: { title: 'Rest length', area: 'timer', is: number(0, 60, 1, 'min'), words: 'break, short break, short rest, minutes, timer' },
  longRestMin: { title: 'Long rest length', area: 'timer', is: number(0, 120, 5, 'min'), words: 'long break, minutes, timer' },
  longRestEvery: { title: 'Focus blocks before a long rest', area: 'timer', is: number(1, 12, 1), words: 'long rest every, long break, rounds, cycle' },
  autoStartFocus: { title: 'Start the next block on its own', area: 'timer', is: on, words: 'auto start focus, autostart, couch block, automatically' },
  autoStartRest: { title: 'Start rests on their own', area: 'timer', is: on, words: 'auto start break, autostart, automatically' },
  runWhenClosed: { title: 'Keep the timer going when closed or locked', area: 'timer', is: on, words: 'sleep, lid, lock screen, run when closed', only: 'app' },
  'chores.on': { title: 'Ask for a chore when a rest starts', area: 'timer', is: on, words: 'chores, dishes, break, rest' },
  'chores.keep': { title: 'Ask for the next chore once one is done', area: 'timer', is: on, words: 'chores, keep asking, another' },
  'chores.pick': { title: 'Which chore a rest asks for', area: 'timer', is: one([['order', 'In turn'], ['random', 'Random'], ['choose', 'I pick']]), words: 'chores, choose, order' },
  'reminders.on': { title: 'Reminders', area: 'calendar', is: on, words: 'notifications, alerts, ring, remind me' },
  'reminders.eventMin': { title: 'Reminder before an event', area: 'calendar', is: lead('As it begins'), words: 'notification, alert, minutes before, meeting, appointment', ...leadOf('eventMin') },
  'reminders.dueMin': { title: 'Reminder before a task is due', area: 'calendar', is: lead('When it is due'), words: 'notification, alert, minutes before, deadline', ...leadOf('dueMin') },
  'reminders.morningMin': {
    // Said as it is asked for: how this device says an hour is known only once it runs.
    title: 'What the day holds, in the morning', area: 'calendar', get is() { return one([[-1, 'Never'], ...[6, 7, 8, 9, 10, 11].map((h) => [h * 60, dayTime(h * 60)] as Choice)]) }, words: 'daily summary, digest, notification, today',
    get: (s) => s.reminders.morningMin ?? -1, put: (s, v) => ({ reminders: { ...s.reminders, morningMin: Number(v) < 0 ? null : Number(v) } }),
  },
  clock: { title: '12 or 24 hour clock', area: 'calendar', is: one([['system', 'As the system'], ['12', '5:00 PM'], ['24', '17:00']]), words: 'time format, am pm, military time, hours, 24h, 12h' },
  'reminders.outside': { title: 'Reminders for outside calendars', area: 'calendar', is: on, words: 'google calendar, notifications' },
  'reminders.again': {
    title: 'Ring again until I answer', area: 'calendar', is: one([[-1, 'No'], [5, 'After 5 min'], [10, 'After 10 min'], [15, 'After 15 min'], [30, 'After 30 min']]), words: 'reminder, repeat, persistent, nag, snooze, alarm, keep ringing, constant, annoying',
    get: (s) => s.reminders.again ?? -1, put: (s, v) => ({ reminders: { ...s.reminders, again: Number(v) < 1 ? null : Number(v) } }),
  },
  'reminders.plan': { title: 'Reminder as a planned session begins', area: 'calendar', is: on, words: 'schedule, notification, time to start' },
  'eyes.on': { title: 'Eye break', area: 'timer', is: on, words: '20 20 20, eyes, black screen, look away, rest my eyes', hotkey: 'eyes' },
  'eyes.tell': { title: 'Eye break: when it is time', area: 'timer', is: one([[true, 'The tomato tells me'], [false, 'The screen goes black']]), words: '20 20 20, eyes, only tell me, notification, gentle, normal mode, pause my game, do not block the screen, black screen', only: 'app' },
  'eyes.force': {
    title: 'Eye break: force mode', area: 'timer', is: on, words: '20 20 20, eyes, strict, whatever I am doing', only: 'app',
    // With the break itself off it would be nothing: asked for, it turns that on, as its box does.
    put: (s, v) => ({ eyes: { ...s.eyes, force: v === true, on: s.eyes.on || v === true, tell: s.eyes.tell && v !== true } }),
  },
  'eyes.when': { title: 'Eye break: when it counts', area: 'timer', is: one([['focus', MODE_NAME.focus], ['always', MODE_NAME.always]]), words: '20 20 20, eyes, focus, always' },
  'eyes.everyScreen': { title: 'Eye break: which screens', area: 'timer', is: one([[true, 'Every screen'], [false, "The tomato's"]]), words: '20 20 20, eyes, monitors, displays' },
  'eyes.skipped': { title: 'Eye break: a skipped one counts', area: 'timer', is: one([['full', 'In full'], ['part', 'In part'], ['never', 'No skipping']]), words: '20 20 20, eyes, skip, no skipping' },
  'eyes.video': { title: 'Eye break: pause the video', area: 'timer', is: on, words: '20 20 20, eyes, youtube, film', only: 'app' },

  'autoSwitch.aiPrompt': rule('aiPrompt', 'claude, chatgpt, gemini, codex, prompt, ai'),
  'autoSwitch.streamDeath': rule('streamDeath', 'twitch, league, gta, death, dies, streamer'),
  'autoSwitch.streamAd': rule('streamAd', 'twitch, youtube, advert, commercial, ad break'),
  'autoSwitch.streamOpen': rule('streamOpen', 'twitch, youtube, watch, live'),
  'autoSwitch.streamMute': rule('streamMute', 'twitch, youtube, sound, quiet'),
  'autoSwitch.leaguePlay': rule('leaguePlay', 'league of legends, game, match, lol'),
  'autoSwitch.bg3Loading': rule('bg3Loading', 'bg3, game, loading screen, larian'),
  webOff: {
    title: 'Browser triggers', area: 'switch', is: one([[0, 'On'], ...WEB_FOR.map((w): Choice => [w.min ?? -1, w.min === null ? 'Off until I turn them on' : `Off for ${w.name}`])]),
    words: 'browser, chrome, twitch, youtube, chatgpt in the browser, off for a while, snooze', only: 'app',
    get: (s) => (webAllOff(s) ? -1 : 0),
    put: (s, v, now) => ({ webOff: webSet(s.webOff, v === 0 ? 0 : v === -1 ? WEB_FOREVER : webUntil(Number(v), now)) }),
  },

  'voice.on': { title: 'Voice: listen for commands', area: 'voice', is: on, words: 'microphone, mic, speech, hands free, hear', only: 'app' },
  'voice.any': { title: 'Voice: my AI works out what I mean', area: 'voice', is: on, words: 'any wording, understand, natural', only: 'app' },
  'voice.anyInCalls': { title: 'Voice: also while I am in a call', area: 'voice', is: on, words: 'meeting, zoom, teams, any wording', only: 'app' },
  'voice.talk': { title: 'Narration', area: 'voice', is: on, words: 'voice, speak, out loud, ask its questions out loud, shut up, quiet, silent', only: 'app', hotkey: 'voiceTalk' },
  'voice.speak': { title: 'Narrate its answers too', area: 'voice', is: on, words: 'voice, narration, speak, out loud', only: 'app' },
  'voice.askBeforeClear': { title: 'Voice: ask for a yes before it clears a task', area: 'voice', is: on, words: 'confirm, done', only: 'app' },
  'voice.gaming': { title: 'Voice: listen in gaming mode too', area: 'voice', is: on, words: 'game', only: 'app' },
  'voice.sure': { title: 'Voice: how sure before it acts', area: 'voice', is: one([['eager', 'Eager'], ['steady', 'Steady'], ['careful', 'Careful']]), words: 'sensitivity, strict, mistakes', only: 'app' },
  'voice.mine': { title: 'Voice: my voice only', area: 'voice', is: on, words: 'teach, recognise, other people', only: 'app' },
  'voice.playing': { title: 'Voice: while something plays', area: 'voice', is: one([['rest', 'Rest'], ['wake', 'Until wake up'], ['listen', 'Listen on']]), words: 'stream, film, music, speakers', only: 'app' },
  'voice.ownSound': { title: 'Voice: do not hear what this computer plays', area: 'voice', is: on, words: 'echo, speakers, own sound', only: 'app', get: (s, o) => s.voice.ownSound ?? !o.mac },
  'voice.awake': { title: 'Voice: keep the screen on while it listens', area: 'voice', is: on, words: 'awake, lock, sleep, display', only: 'app' },
  'voice.offOnBattery': { title: 'Voice: stop on battery', area: 'voice', is: on, words: 'power, laptop, unplugged', only: 'app' },
  'voice.offInCalls': { title: 'Voice: stop while I am in a call', area: 'voice', is: on, words: 'meeting, zoom, teams', only: 'app' },
  'voice.askBy': { title: 'Ask AI: who answers', area: 'voice', is: one([['order', 'The first that can'], ['turns', 'They take turns']]), words: 'claude, chatgpt, gemini, skydive, order, round robin', only: 'app' },
  'voice.askWith': { title: 'Ask AI: which model', area: 'voice', is: one([['better', 'The better model'], ['quick', 'The quickest']]), words: 'claude, chatgpt, fast, smart', only: 'app' },
  'voice.askScreen': { title: 'Ask AI: send a picture of my screen', area: 'voice', is: one([['off', 'No'], ['active', 'The one in use'], ['main', 'The main one']]), words: 'screenshot, see my screen', only: 'app' },
  'voice.askPlace': { title: 'Ask AI: where the answer comes up', area: 'voice', is: one([['window', 'In a small box'], ['panel', 'Down the side']]), words: 'panel, popup, window, bar, size, bigger, smaller', only: 'app' },
  'voice.askWeb': { title: 'Ask AI: let it look things up on the web', area: 'voice', is: on, words: 'search, internet, browse', only: 'app' },

  sound: { title: 'Sound cues', area: 'sound', is: on, words: 'mute, audio, quiet, silent, noise, effects' },
  'impact.everyScreen': { title: 'Impacts on every screen', area: 'sound', is: on, words: 'effects, monitors, displays, animation' },
  'impact.words': { title: 'Impacts say it big', area: 'sound', is: on, words: 'effects, switched to, words, text, animation' },
  ...Object.fromEntries(IMPACT_MOMENTS.map((m): [string, Knob] => [`impact.styles.${m.id}`, {
    title: `Impact: ${m.label.charAt(0).toLowerCase()}${m.label.slice(1)}`, area: 'sound', is: one(IMPACT_STYLES.map((x): Choice => [x.id, x.label])), words: 'effect, style, animation, lightning, fire, wave, screen',
  }])),
  'alarms.work.tone': { title: 'Alarm when work starts', area: 'sound', is: one(ALARM_TONES.map((t): Choice => [t.id, t.label])), words: 'sound, tone, ringtone, bell, rest ends' },
  'alarms.rest.tone': { title: 'Alarm when a rest starts', area: 'sound', is: one(ALARM_TONES.map((t): Choice => [t.id, t.label])), words: 'sound, tone, ringtone, bell, focus ends, break' },

  hudSide: { title: 'Pet: which corner', area: 'pet', is: one([['left', 'Bottom left'], ['right', 'Bottom right']]), words: 'tomato, side, move, position, place' },
  hudScale: { title: 'Pet size', area: 'pet', is: percent(70, 160), words: 'tomato, scale, bigger, smaller' },
  'text.pet': { title: 'Text size: pet', area: 'pet', is: percent(80, 160), words: 'font, zoom, bigger, smaller, tomato' },
  'text.deck': { title: 'Text size: deck', area: 'pet', is: percent(80, 160), words: 'font, zoom, bigger, smaller' },
  'text.plus': { title: 'Text size: swap menu', area: 'pet', is: percent(80, 160), words: 'font, zoom, bigger, smaller' },
  planBars: { title: 'AI plan bars under the tomato', area: 'pet', is: on, words: 'usage, limits, quota, claude, chatgpt, gemini', only: 'app' },
  unusedNotice: { title: 'Say when an AI plan is about to reset unused', area: 'pet', is: on, words: 'usage, limits, quota, claude, chatgpt, gemini, waste', only: 'app' },
  plansOnPhone: { title: 'Show the AI plans on my phone', area: 'account', is: on, words: 'usage, limits, iphone', only: 'app' },
  titlesOnPhone: { title: 'Show the titles of AI sessions on my phone', area: 'account', is: on, words: 'chats, claude, chatgpt, codex, work, reports, privacy, iphone', only: 'app' },
  'immersive.ground': { title: 'Immersive: how dark', area: 'pet', is: percent(0, 100), words: 'full screen, background, ground, opacity, dim' },
  openAtLogin: { title: 'Open at login', area: 'pet', is: on, words: 'startup, start with the computer, boot, launch', only: 'app' },
  trayTimer: { title: 'Timer in the menu bar', area: 'pet', is: on, words: 'clock, tray, top of the screen', only: 'mac' },

  'calendar.weekBegins': { title: 'The day a week begins on', area: 'calendar', is: one([['system', 'As the system'], ['sunday', 'Sunday'], ['monday', 'Monday'], ['saturday', 'Saturday']]), words: 'first day of the week, start of the week, week starts on, calendar' },
  'calendar.horizonDays': { title: 'How far ahead it plans', area: 'calendar', is: one([[1, 'This day'], [2, 'A day ahead'], [7, 'The week ahead'], [14, 'Two weeks']]), words: 'calendar, plan, horizon, range, schedule' },
  'calendar.mode': { title: 'How it plans', area: 'calendar', is: one([['done', 'Get it done'], ['rotate', 'Rotate']]), words: 'calendar, plan, order, mode, schedule' },
  'calendar.spill': { title: 'Keep planning work past its due', area: 'calendar', is: on, words: 'calendar, late, overdue, schedule' },
  'calendar.sessionMin': {
    title: 'Shortest session', area: 'calendar', is: number(5, 480, 5, 'min'), words: 'calendar, plan, chunk, block, schedule',
    put: (s, v) => ({ calendar: { ...s.calendar, sessionMin: Number(v), sessionMax: Math.max(Number(v), s.calendar.sessionMax) } }),
  },
  'calendar.sessionMax': {
    title: 'Longest session', area: 'calendar', is: number(5, 480, 5, 'min'), words: 'calendar, plan, chunk, block, schedule',
    put: (s, v) => ({ calendar: { ...s.calendar, sessionMax: Number(v), sessionMin: Math.min(Number(v), s.calendar.sessionMin) } }),
  },
  'calendar.asTaken': { title: 'Plan by how long things really take', area: 'calendar', is: on, words: 'calendar, estimate, usual length, longer than I think, twice as long, realistic, schedule' },
  'calendar.work.usHolidays': { title: 'US holidays off', area: 'calendar', is: on, words: 'calendar, work, federal, days off' },
  'calendar.work.tasks': { title: 'Planning tasks from work ledgers', area: 'calendar', is: one([['around', 'Around the blocked hours'], ['inside', 'In the blocked hours'], ['off', 'Not planned']]), words: 'calendar, job, work hours, blocked hours, schedule' },
  birthdays: { title: "Birthdays from this Mac's Contacts", area: 'calendar', is: on, words: 'calendar, contacts, address book', only: 'mac' },

  'clerk.createLedgers': { title: 'Clerk: may start a ledger', area: 'clerk', is: on, words: 'ai, new ledger, list' },
  'clerk.consolidate': { title: 'Clerk: may fold ledgers that overlap', area: 'clerk', is: on, words: 'ai, merge, tidy, list' },
  'clerk.minConfidence': {
    title: 'Clerk: how sure before it starts a ledger', area: 'clerk', is: one([[0, 'By its own trial'], [0.5, '50%'], [0.6, '60%'], [0.7, '70%'], [0.8, '80%'], [0.9, '90%'], [0.95, '95%']]), words: 'ai, confidence, new ledger',
    get: (s) => s.clerk.minConfidence ?? 0,
    put: (s, v) => ({ clerk: { ...s.clerk, minConfidence: Number(v) || null } }),
  },
  'clerk.fill': { title: 'AI fills in new tasks', area: 'clerk', is: on, words: 'ai, clerk, auto, automatic, automation, configure, set up, priority, tags, estimate, section, steps' },
  'clerk.fills.level': { title: 'AI fills in: priority', area: 'clerk', is: on, words: 'clerk, automatic, important, urgent, p1' },
  'clerk.fills.section': { title: 'AI fills in: section', area: 'clerk', is: on, words: 'clerk, automatic, heading' },
  'clerk.fills.tags': { title: 'AI fills in: tags you use', area: 'clerk', is: on, words: 'clerk, automatic, label, hashtag' },
  'clerk.fills.estimate': { title: 'AI fills in: how long it takes', area: 'clerk', is: on, words: 'clerk, automatic, estimate, duration, minutes' },
  'clerk.fills.steps': { title: 'AI fills in: steps', area: 'clerk', is: on, words: 'clerk, automatic, checklist, subtasks, break down' },
  'clerk.allow.settings': { title: 'Clerk: change settings when I write so', area: 'clerk', is: one([['auto', 'Do it'], ['ask', 'Ask first'], ['never', 'Never']]), words: 'ai, instructions, allow' },
  'clerk.allow.recipes': { title: 'Clerk: make recipes when I write so', area: 'clerk', is: one([['auto', 'Do it'], ['ask', 'Ask first'], ['never', 'Never']]), words: 'ai, instructions, allow, daily' },

  'tips.on': { title: 'Tips for the mouse', area: 'keys', is: on, words: 'hints, learn the shortcuts', hotkey: 'tips' },
  'tips.force': { title: 'Force mode: a click waits for its key', area: 'keys', is: on, words: 'tips, learn the shortcuts, strict', hotkey: 'tipsForce' },
  'tips.echo': { title: 'Echo the keys I press', area: 'keys', is: on, words: 'tips, combo, show keys' },
  'tips.letters': { title: 'A letter on every field', area: 'keys', is: on, words: 'marks, hints, jump to a field, form, vim, vimium' },
  'tips.rows': { title: 'Numbers beside the rows', area: 'keys', is: one([['keys', 'With the keys'], ['always', 'Always'], ['off', 'Never']]), words: 'line numbers, relative numbers, count, jump, vim' },
  'tips.digits': { title: 'A number by itself', area: 'keys', is: one([['tabs', 'Goes to a tab'], ['rows', 'Is how far j and k go']]), words: 'count, digits, 4j, vim' },
  gaming: { title: 'Gaming mode', area: 'keys', is: on, words: 'game, shortcuts off, let go of the keys', hotkey: 'gaming' },
  controlToo: { title: 'Shortcuts with Control added', area: 'keys', is: one([['guarded', 'Beside a password box'], ['always', 'Always'], ['never', 'Never']]), words: 'option, secure input, password, twin', only: 'mac' },

  crashReports: { title: 'Send a report when Mayorly breaks', area: 'account', is: one([['ask', 'Ask me'], ['always', 'Always'], ['never', 'Never']]), words: 'crash, error, bug, privacy, diagnostics', only: 'app' },
  'team.on': { title: 'Orchestrator mode', area: 'account', is: on, words: 'one ai leads, team, agents, claude, chatgpt, gemini, delegate', only: 'app' },
  'team.lead': { title: 'Orchestrator mode: who leads', area: 'account', is: one([['claude', 'Claude'], ['chatgpt', 'ChatGPT']]), words: 'team, cto, agents, leader', only: 'app' },
  'team.auto': {
    title: 'Team mode', area: 'account', words: 'orchestrator, agents, claude, chatgpt, gemini, alone, by itself, pace, mark, who works, rest, nonstop, until they run out', only: 'app',
    is: one([['balanced', 'Balanced', 'balanced, balanced mode, balanced auto'], ['wolf', 'Leader lone wolf', 'lone wolf, lone wolf mode, leader lone wolf mode'], ['sweatshop', 'Sweatshop', 'sweatshop, sweatshop mode, sweat shop, sweat shop mode']]),
    // None of them, where none counts: the key then goes to the first, as on the AI tab.
    get: (s) => (byHand(s) ? '' : s.team.auto), put: (s, v) => ({ team: teamBy(s.team, v as TeamAuto) }),
  },
  'team.work.claude': mate('Claude'), 'team.work.chatgpt': mate('ChatGPT'), 'team.work.gemini': mate('Gemini'),
}

/** The settings that are no switch, choice or number, and where each is changed. A name covers what is under it. */
export const NOT_HERE: Record<string, string> = {
  hotkeys: 'the shortcuts themselves: Tab on a row, or Settings, Hotkeys',
  ownKeys: 'the same',
  keymap: 'the Keymap',
  setOn: 'nobody sets it',
  ledgerView: "the phone's own",
  marketHidden: 'the market',
  views: 'the flow: Keep this view',
  'impact.made': 'nobody sets it',
  'chores.again': 'read by nothing',
  'calendar.hoursBeforeBlocked': 'Original hours before automatic extensions',
  'calendar.tz': 'Settings, Calendar', 'calendar.hours': 'Settings, Calendar', 'calendar.work.hours': 'Settings, Calendar', 'calendar.work.ledgerIds': 'Settings, Calendar',
  'calendar.breakMin': 'read by nothing', 'calendar.minChunkMin': 'read by nothing', 'calendar.defaultMin': 'read by nothing',
  'voice.phrase': 'Settings, Voice', 'voice.mic': 'Settings, Voice', 'voice.triggers': 'Settings, Voice', 'voice.askers': 'the AI tab', 'voice.askModel': 'Settings, Voice',
  'team.roles': 'the AI tab',
}

// ---- The shortcuts there are ----

export const HOTKEY_LABELS: readonly (readonly [HotkeyAction, string])[] = [
  ['plus', 'Swap menu'],
  ['capture', 'Capture'],
  ['grab', 'Selected text as a task: what is selected in the app you are in, with where it came from'],
  ['find', 'Find a task, or start a new one'],
  ['palette', 'Do anything: every action, setting and task in one box'],
  ['ask', 'Ask AI: type or say it, with a picture of your screen'],
  ['deck', 'Deck'],
  ['pause', 'Hold and resume'],
  ['skipRest', 'Skip rest and return to the task'],
  ['hide', 'Hide the tomato'],
  ['switch', 'Switch tasks: tap for the last one, hold for the list'],
  ['clear', 'Clear what is on the desk, a task or a couch item; in a rest, its chore is done'],
  ['chore', 'Another chore than the one a rest asks for'],
  ['undo', 'Undo what was done last: a task cleared, deleted, moved or changed'],
  ['move', 'Move the tomato by keyboard'],
  ['drawer', 'Quick drawer for what is on the desk'],
  ['schedule', 'The schedule: the deck on the Calendar'],
  ['scheduled', 'Switch to what the schedule says now'],
  ['gaming', 'Gaming mode: every other shortcut off, and on again'],
  ['switchLog', 'Switch log: what moved the desk, and why'],
  ['immersive', 'Immersive: this screen becomes the timer, and back'],
  ['tipsForce', 'Force mode: a click a key does waits for the key, on and off'],
  ['tips', 'Tips for the mouse, on and off'],
  ['voice', 'Voice asleep and awake, while it is on'],
  ['voiceTalk', 'Narration: voice asks out loud, on and off'],
  ['webOff', "The browser's triggers, off and on again"],
  ['eyes', 'Eye break, on and off'],
  // Each auto switch rule, set beside its switch under Settings, Auto switch.
  ...(Object.keys(RULE_HOTKEY) as (keyof AutoSwitchRules)[]).map((r): readonly [HotkeyAction, string] => [RULE_HOTKEY[r], `${RULE_NAME[r]}, on and off`]),
]

/** What else one would call them. */
const HOTKEY_WORDS: Partial<Record<HotkeyAction, string>> = {
  grab: 'clip, selection, highlight, quote, from a web page, email to task', plus: 'wheel, change task, pick', capture: 'add a task, new task, inbox, quick add, write down', find: 'search, look for', ask: 'claude, chatgpt, gemini, question', deck: 'open mayorly, main window, dashboard',
  pause: 'pause, stop the timer, continue, unpause', skipRest: 'break, back to work', hide: 'hide the tomato, show, disappear', switch: 'last task, go back, alt tab, previous', clear: 'done, finish, complete, check off',
  chore: 'next chore, different', undo: 'take back, bring back, restore, mistake, oops', move: 'drag, position', drawer: 'notes, subtasks, checklist, details', schedule: 'calendar, plan, week', scheduled: 'what now, what should I do, next',
  switchLog: 'history, why did it switch', immersive: 'full screen, zen, focus mode', voice: 'sleep, wake up, microphone, mute me', webOff: 'browser, chrome, extension', palette: 'command palette, commands, anything',
}

// ---- What can be done ----

/** What only the shell of a computer can do. */
export type Shell = 'sync' | 'update' | 'export' | 'export-tasks' | 'export-markdown' | 'export-time' | 'folder' | 'quit' | 'eyes' | 'sort' | 'redo' | 'corner-1' | 'corner-2' | 'corner-3' | 'corner-4'
/** Somewhere in the deck, a key pressed once it is there, and a section of Settings looked for by its title. */
export interface Page { tab: Tab; area?: AreaId; press?: string; title?: string; card?: 'keymap' | 'news' | 'feedback' | 'help' | 'welcome' }

interface Deed {
  title: string
  group: string
  words: string
  only?: 'mac' | 'app'
  /** Said before it is done, and a second Enter does it. */
  sure?: string
  /** What it does to the desk or the lists; words where there is nothing to do. */
  act?: (s: MayorlyState, now: number) => Action | string
  /** What that comes to right now, small in its line: "5 min", "Water the ferns". Where there is nothing to do, `act` says why. */
  now?: (s: MayorlyState, now: number) => string
  page?: Page
  shell?: Shell
}

const go = (title: string, page: Page, words: string, group = 'Go to'): Deed => ({ title, group, words, page })
const area = (title: string, id: AreaId, words: string, only?: 'app'): Deed => ({ title: `Settings: ${title}`, group: 'Go to', words: `preferences, options, ${words}`, page: { tab: 'Settings', area: id }, ...(only ? { only } : {}) })
/** A section of Settings that is more than a value: the box opens there. */
const spot = (title: string, id: AreaId, words: string, only?: 'app' | 'mac'): Deed => ({ title, group: 'Settings', words, page: { tab: 'Settings', area: id, title }, ...(only ? { only } : {}) })
const running = (s: MayorlyState) => s.desk.status !== 'idle'
/** What a block or a plan is on, by its name. */
const onto = (s: MayorlyState, x: { entryId?: string | null; leisureId?: string | null; ledgerId?: string | null }): string =>
  brief(s.entries.find((e) => e.id === x.entryId)?.title ?? s.leisure.find((l) => l.id === x.leisureId)?.title ?? s.ledgers.find((l) => l.id === x.ledgerId)?.name ?? 'Desk time', 32)
const blockSaid = (s: MayorlyState, b: Block) => (b.kind === 'rest' ? `Rest${b.durationMs ? `, ${lengthSaid(Math.round(b.durationMs / 60_000))}` : ''}` : onto(s, b))
/** The rest that comes after the block on the desk, or why none does. One that waits to be started is that rest. */
function restNow(s: MayorlyState, now: number): Block | string {
  const { block, status } = s.desk
  if (!block || status === 'idle') return 'Nothing is running to take a rest from'
  if (block.kind === 'rest') return status === 'running' ? 'This is a rest already' : block
  const next = peekNext(s, now)
  return next?.kind === 'rest' ? next : next ? `No rest comes next here: ${onto(s, next)} does` : 'No rest comes next here: the sitting ends'
}
/** What the flow begins with. */
function flowFrom(s: MayorlyState, now: number, today = false): string {
  const plan = initialPlan(s, { mode: 'blitz', ...(today ? { today } : {}) }, () => 0.5, now)
  return plan ? `From ${onto(s, { entryId: plan.anchorEntryId })}` : today ? 'Nothing is for today' : 'Nothing is open in it'
}

export const DEEDS: Record<string, Deed> = {
  'do:flow': { title: 'Start the flow', group: 'Desk', words: 'pomodoro, go down the list, down the list, begin, start working, work, blitz', act: () => ({ type: 'desk/deploy', mode: 'blitz' }), now: (s, now) => flowFrom(s, now) },
  'do:today': { title: 'Start on today', group: 'Desk', words: 'todays tasks, down the list, begin, work, due', act: () => ({ type: 'desk/deploy', mode: 'blitz', today: true }), now: (s, now) => flowFrom(s, now, true) },
  'do:pomodoro': { title: 'Start a pomodoro', group: 'Desk', words: 'focus, timer, begin, work', act: () => ({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: null }) },
  'do:rest': {
    title: 'Rest now', group: 'Desk', words: 'break, take a break, take five, pause for a rest, breather, short break, stop for a bit',
    act: (s, now) => { const rest = restNow(s, now); return typeof rest === 'string' ? rest : { type: s.desk.block?.kind === 'rest' ? 'desk/resume' : 'desk/skip' } },
    now: (s, now) => { const rest = restNow(s, now); return typeof rest === 'string' || !rest.durationMs ? '' : lengthSaid(Math.round(rest.durationMs / 60_000)) },
  },
  'do:skip': { title: 'Skip to the next block', group: 'Desk', words: 'next, end this block', act: (s) => (running(s) ? { type: 'desk/skip' } : 'Nothing on the desk to skip'), now: (s, now) => { const next = peekNext(s, now); return next ? blockSaid(s, next) : 'The sitting ends' } },
  'do:back': { title: 'Switch back to the last task', group: 'Desk', words: 'previous, alt tab, swap', act: () => ({ type: 'desk/switch' }) },
  'do:stand': { title: 'Stand down', group: 'Desk', words: 'stop, stop working, end the sitting, finish work, stop the timer, done for the day', act: (s) => (running(s) ? { type: 'desk/standDown' } : 'The desk is idle already'), now: (s, now) => { const [since, back] = [s.sittings.find((x) => x.id === s.desk.sittingId)?.startedAt, s.desk.holster]; return back ? `Back to ${onto(s, back.block)}, on hold` : since === undefined ? '' : `Ends the sitting, ${lengthSaid(Math.max(0, Math.floor((now - since) / 60_000)))} in` } },
  'do:dayoff': {
    title: 'Take today off, or work after all', group: 'Desk', words: 'holiday, vacation, sick, day off, work day',
    act: (s, now) => {
      const cal = { ...s.settings.calendar, tz: s.settings.calendar.tz || machineZone() }
      const is = workOn(cal, s.calendar.workMarks, now)
      // A day with none of its own, such as a Saturday, is worked by the usual ones.
      return is.scheduled || is.off || cal.work.hours.some((d) => d.length) ? { type: 'calendar/work-day', day: dayKey(now, cal.tz), off: is.scheduled && !is.off } : 'No hours are blocked'
    },
  },
  'do:sort': { title: 'Sort the tray', group: 'Desk', words: 'clerk, inbox, file, auto-classify, ai', shell: 'sort' },
  'do:eyes': { title: 'Eye break now', group: 'Desk', words: '20 20 20, look away, black screen, try', shell: 'eyes' },
  'do:redo': { title: 'Do again what was undone', group: 'Desk', words: 'redo, undo the undo', shell: 'redo' },
  'do:trash': { title: 'Empty the trash', group: 'Lists', words: 'delete for good', sure: 'Everything in the trash goes for good. Enter again.', act: (s) => (s.trash.length ? { type: 'trash/empty' } : 'The trash is empty') },

  'new:event': go('New event', { tab: 'Calendar', press: 'cal.new' }, 'calendar, meeting, appointment, add', 'New'),
  'new:chore': go('New chore', { tab: 'Chores', press: 'list.new' }, 'dishes, routine, repeat, add', 'New'),
  'new:couch': go('New couch item', { tab: 'Leisure', press: 'list.new' }, 'game, show, leisure, add', 'New'),
  'new:ledger': go('New ledger', { tab: 'Shelf', press: 'shelf.new' }, 'list, project, category, add', 'New'),
  'new:section': { title: 'New section', group: 'New', words: 'heading in a ledger, divider, group tasks, sub list, add', act: () => 'No ledger to put it in yet' },
  'ask:calendar': go('Ask the clerk about the calendar', { tab: 'Calendar', press: 'cal.ask' }, 'move, reschedule, plan', 'Go to'),

  'go:Flow': go('Flow', { tab: 'Flow' }, 'tasks, list, everything open, to do'),
  'go:today': go('Today', { tab: 'Flow', press: 'list.trash' }, 'due, late, overdue, agenda, what now, my day'),
  'go:plan': go('Plan the day', { tab: 'Flow', press: 'list.plan' }, 'morning, triage, review, what to do today, daily planning'),
  'go:close': go('Close the day', { tab: 'Flow', press: 'list.close' }, 'evening, shut down, end of the day, wrap up, tomorrow'),
  'go:supersets': go('Supersets', { tab: 'Flow', press: 'list.market' }, 'rotation, rounds, interleave'),
  'go:Calendar': go('Calendar', { tab: 'Calendar' }, 'schedule, plan, week'),
  'go:Shelf': go('Shelf', { tab: 'Shelf' }, 'ledgers, lists, projects'),
  'go:Chores': go('Chores', { tab: 'Chores' }, 'routines, dishes, home'),
  'go:Leisure': go('Couch', { tab: 'Leisure' }, 'leisure, games, shows, sofa, play'),
  'go:market': go('Market', { tab: 'Leisure', press: 'list.market' }, 'shop, store, buy, coins, rewards, spend'),
  'go:Record': go('Record', { tab: 'Record' }, 'statistics, stats, history, how much'),
  'go:lookback': go('Look back over the week', { tab: 'Record', press: 'list.market' }, 'weekly review, review, late, overdue, what comes up, what waits'),
  'go:history': go('Cleared tasks and the trash', { tab: 'Record', press: 'list.history' }, 'history, done, completed, deleted, restore, bring back'),
  'go:AI': go('AI plans', { tab: 'AI' }, 'usage, limits, claude, chatgpt, gemini, sessions, orchestrator'),
  'go:help': go('Help', { tab: 'Flow', card: 'help' }, 'how to, what the words mean, glossary, manual, tutorial, docs, guide, privacy policy, where is my data'),
  'go:welcome': go('Show the welcome again', { tab: 'Flow', card: 'welcome' }, 'first run, tour, introduction, set up, start over, onboarding'),
  'go:keymap': go('Keymap', { tab: 'Flow', card: 'keymap' }, 'every key, shortcuts, controls, cheat sheet, help'),
  'go:news': go('What changed', { tab: 'Settings', area: 'account', card: 'news' }, 'release notes, new, version, update'),
  'go:feedback': go('Send feedback', { tab: 'Settings', card: 'feedback' }, 'bug, idea, report, jira, ticket, contact, help'),

  'at:timer': area('Timer', 'timer', 'pomodoro, lengths, rests, eye break, chores'),
  'at:switch': area('Auto switch', 'switch', 'rules, triggers', 'app'),
  'at:voice': area('Voice', 'voice', 'microphone, ask ai', 'app'),
  'at:sound': area('Sound and impact', 'sound', 'alarms, effects'),
  'at:pet': area('Pet and text', 'pet', 'size, corner, font'),
  'at:calendar': area('Calendar', 'calendar', 'hours, planning'),
  'at:clerk': area('Clerk', 'clerk', 'ai, keys, rules, recipes'),
  'at:keys': area('Hotkeys', 'keys', 'shortcuts, tips'),
  'at:account': area('Account and data', 'account', 'sign in, sync, export, version'),

  'spot:work': spot('Blocked hours', 'calendar', 'work, work hours, job, schedule, office hours, work ledgers, busy, do not schedule, nothing planned, keep free'),
  'spot:hours': spot('Your hours', 'calendar', 'available, free time, evenings, weekend'),
  'spot:feed': spot('Your plan in Google Calendar', 'calendar', 'subscribe, address, ics, export the plan', 'app'),
  'spot:outside': spot('Outside calendars', 'calendar', 'google calendar, connect, sign in, ics, ical, outlook', 'app'),
  'spot:owncal': spot('Calendars on this Mac', 'calendar', 'apple calendar, icloud, exchange, outlook, allow calendars, busy', 'mac'),
  'spot:reminders': { ...spot('From another app', 'account', 'apple reminders, reminders app, move in, import', 'mac'), title: 'Bring in Apple Reminders' },
  'spot:gcalout': { ...spot('Outside calendars', 'calendar', 'google calendar, two way sync, both ways, export the plan, see my plan in google', 'app'), title: 'Put my plan into Google Calendar' },
  'spot:rules': spot('House rules', 'clerk', 'clerk, ai, filing, teach'),
  'spot:recipes': spot('Recipes', 'clerk', 'daily task, repeat every day, automatic'),
  'spot:premium': spot('Premium', 'account', 'subscribe, subscription, pay, price, upgrade, billing, cancel, receipt, free version', 'app'),
  'spot:keys': spot('AI keys', 'clerk', 'api key, claude, openai, gemini, grok'),
  'spot:library': spot('Sound library', 'sound', 'find a sound, alarm, freesound'),
  'spot:add': spot('Add from anywhere', 'account', 'email to task, gmail, api, webhook, zapier, ifttt, shortcuts, form, script, address', 'app'),
  'spot:account': spot('Account', 'account', 'google, sign in, sign out, link a phone, iphone', 'app'),
  'spot:about': spot('About this Mayorly', 'account', 'version, build, update, what changed, privacy policy'),

  'do:sync': { title: 'Sync now', group: 'App', words: 'refresh, account, devices', only: 'app', shell: 'sync' },
  'do:update': { title: 'Check for updates', group: 'App', words: 'an update, version, upgrade, newest, latest, new build, restart into it', only: 'app', shell: 'update' },
  'do:export': { title: 'Export my data', group: 'App', words: 'backup, download, save, json', shell: 'export' },
  'do:import': { title: 'Import tasks', group: 'App', words: 'move in, restore, backup, json, csv, todoist, ticktick, things, outlook, microsoft to do, google tasks, reminders, mayorly export', page: { tab: 'Settings', area: 'account', title: 'From another app' } },
  'do:exportTasks': { title: 'Export my tasks as CSV', group: 'App', words: 'spreadsheet, excel, numbers, download, move out', shell: 'export-tasks' },
  'do:exportMarkdown': { title: 'Export my tasks as Markdown', group: 'App', words: 'text, notes, obsidian, download, move out', shell: 'export-markdown' },
  'do:exportTime': { title: 'Export the time log as CSV', group: 'App', words: 'timesheet, hours, spreadsheet, excel, download', shell: 'export-time' },
  'do:folder': { title: 'Open the data folder', group: 'App', words: 'files, backups, logs', only: 'app', shell: 'folder' },
  'do:quit': { title: 'Quit Mayorly', group: 'App', words: 'close, exit', only: 'app', sure: 'The desk pauses and Mayorly closes. Enter again.', shell: 'quit' },
  'pet:1': { title: 'Pet to the top left', group: 'Pet', words: 'tomato, corner, move', shell: 'corner-1' },
  'pet:2': { title: 'Pet to the top right', group: 'Pet', words: 'tomato, corner, move', shell: 'corner-2' },
  'pet:3': { title: 'Pet to the bottom left', group: 'Pet', words: 'tomato, corner, move', shell: 'corner-3' },
  'pet:4': { title: 'Pet to the bottom right', group: 'Pet', words: 'tomato, corner, move', shell: 'corner-4' },
}

// ---- The list ----

/** One line of the box. `id` is what a key of its own is kept under. */
export interface Command {
  id: string
  title: string
  /** Where it belongs, small beside it. */
  group: string
  words: string
  /** A setting, and what it can be. */
  is?: Is
  /** The shortcut it has by nature. */
  hotkey?: HotkeyAction
  who?: string
  sure?: string
}

const AREA_NAME: Record<AreaId, string> = { timer: 'Timer', switch: 'Auto switch', voice: 'Voice', sound: 'Sound and impact', pet: 'Pet and text', calendar: 'Calendar', clerk: 'Clerk', keys: 'Hotkeys', account: 'Account and data', admin: 'Admin' }
const here = (x: { only?: 'mac' | 'app' }, o: On) => !x.only || (x.only === 'mac' ? o.mac && o.app : o.app)
/** The shortcuts that turn a setting: it stands for them. */
const knobHere = (path: string, k: Knob, o: On) =>
  here(k, o) && (!o.linux || (!['voice.offInCalls', 'voice.playing', 'voice.speak'].includes(path) && (!k.hotkey || linuxKey(k.hotkey))))
const SETS = new Set(Object.values(KNOBS).flatMap((k) => k.hotkey ?? []))

/** Everything there is to do or to set, this account's ledgers and supersets among it. Its tasks are found as ever (`findTasks`). */
export function commandsOf(s: MayorlyState, o: On): Command[] {
  return [
    ...HOTKEY_LABELS.filter(([a]) => a !== 'palette' && (!o.linux || linuxKey(a)) && !SETS.has(a) && (o.app || a !== 'voice')).map(([a, label]): Command => {
      const [title, ...rest] = label.split(/[,:] /)
      return { id: `key:${a}`, title, group: 'Anywhere', words: [rest.join(', '), HOTKEY_WORDS[a]].filter(Boolean).join(', '), hotkey: a }
    }),
    ...Object.entries(DEEDS).filter(([, d]) => here(d, o)).map(([id, d]): Command => ({ id, title: d.title, group: d.group, words: d.words, ...(d.sure ? { sure: d.sure } : {}) })),
    ...Object.entries(KNOBS).filter(([path, k]) => knobHere(path, k, o)).map(([path, k]): Command => ({ id: `set:${path}`, title: k.title, group: AREA_NAME[k.area], words: k.words, is: k.is, ...(k.hotkey ? { hotkey: k.hotkey } : {}), ...(k.who ? { who: k.who } : {}) })),
    ...s.ledgers.flatMap((l): Command[] => [
      { id: `start:l:${l.id}`, title: `Focus on ${l.name}`, group: 'Ledger', words: `${l.code}, ledger, start, pomodoro` },
      { id: `open:l:${l.id}`, title: `Open ${l.name}`, group: 'Ledger', words: `${l.code}, ledger, list, tasks` },
      { id: `share:l:${l.id}`, title: `Share ${l.name}`, group: 'Ledger', words: `${l.code}, link, invite, family, others, together, collaborate, groceries` },
      ...(l.sections ?? []).map((x): Command => ({ id: `open:h:${x.id}`, title: `Open ${l.name}, ${x.name}`, group: 'Section', words: `${l.code}, section, heading` })),
    ]),
    ...s.settings.views.map((v): Command => ({ id: `look:${v.name}`, title: `Flow: ${v.name}`, group: 'View', words: `view, filter, smart list, ${v.words}` })),
    ...s.supersets.map((x): Command => ({ id: `start:s:${x.id}`, title: `Start ${x.name}`, group: 'Superset', words: 'superset, rotation, rounds' })),
    ...s.recipes.map((r): Command => ({ id: `make:${r.id}`, title: `Make: ${r.name}`, group: 'Recipe', words: 'recipe, template, checklist, add, new' })),
  ]
}

const TASK = /^start:([ec]):(.+)$/
/** The command of an id, a task's among them; null once what it was about is gone. */
export function commandOf(s: MayorlyState, id: string, o: On): Command | null {
  const task = TASK.exec(id)
  if (!task) return commandsOf(s, o).find((c) => c.id === id) ?? null
  const x = task[1] === 'e' ? s.entries.find((e) => e.id === task[2] && !e.doneAt) : s.leisure.find((l) => l.id === task[2] && !l.archivedAt)
  return x ? { id, title: `Switch to ${x.title}`, group: task[1] === 'e' ? 'Task' : 'Couch', words: '' } : null
}

// ---- What a setting is, and changing it ----

type Group = Record<string, unknown>
const at = (x: unknown, path: string[]): unknown => path.reduce<unknown>((v, k) => (v as Group | undefined)?.[k], x)
const put = (x: unknown, [k, ...rest]: string[], v: unknown): Group => ({ ...(x as Group), [k]: rest.length ? put((x as Group)[k], rest, v) : v })

export function valueOf(s: Settings, path: string, o: On): Value {
  const k = KNOBS[path]
  const v = k.get ? k.get(s, o) : (at(s, path.split('.')) as Value)
  return k.is.kind === 'number' && k.is.unit === '%' ? Math.round((v as number) * 100) : v
}
/** The value as it is said: On, 25 min, 120%, In turn. */
export function saidOf(is: Is, v: Value): string {
  if (is.kind === 'on') return v ? 'On' : 'Off'
  if (is.kind === 'number') return is.unit === '%' ? `${v}%` : is.unit ? `${v} ${is.unit}` : String(v)
  return is.of.find(([x]) => x === v)?.[1] ?? 'Your own'
}
/** The next one: the other way round, the next of a choice, a step up or down; a number stays within what it may be. */
export function stepped(is: Is, v: Value, by: 1 | -1): Value {
  if (is.kind === 'on') return !v
  if (is.kind === 'number') return Math.min(is.max, Math.max(is.min, (by > 0 ? Math.floor(Number(v) / is.step) + 1 : Math.ceil(Number(v) / is.step) - 1) * is.step))
  const i = is.of.findIndex(([x]) => x === v)
  return is.of[i < 0 ? 0 : (i + by + is.of.length) % is.of.length][0]
}
/** Something typed or said as a value of it, or null where it is none. */
export function valueFrom(is: Is, v: unknown): Value | null {
  if (is.kind === 'on') return typeof v === 'boolean' ? v : null
  if (is.kind === 'number') return typeof v === 'number' && Number.isFinite(v) ? Math.min(is.max, Math.max(is.min, Math.round(v))) : null
  return is.of.find(([x]) => x === v)?.[0] ?? null
}
/** The settings with this one so: whole groups, as `settings/update` takes them. */
export function patchOf(s: Settings, path: string, v: Value, now: number): Partial<Settings> {
  const k = KNOBS[path]
  const kept = k.is.kind === 'number' && k.is.unit === '%' ? Number(v) / 100 : v
  if (k.put) return k.put(s, kept, now)
  const [group, ...rest] = path.split('.')
  return { [group]: rest.length ? put(s[group as keyof Settings], rest, kept) : kept } as Partial<Settings>
}

// ---- Doing it ----

export type Step =
  /** To the reducer. `says`: what the pet says of it; without, the desk shows it. */
  | { do: 'act'; action: Action; says?: string }
  /** As its shortcut. */
  | { do: 'key'; action: HotkeyAction }
  | { do: 'page'; page: Page }
  /** The page of a ledger: at one of its sections, or with the box for a new one open (null). */
  | { do: 'ledger'; id: string; share?: boolean; section?: string | null }
  /** The flow in a view that was kept. */
  | { do: 'view'; name: string }
  /** Onto that task, as a pick in Find is. */
  | { do: 'task'; kind: 'e' | 'c'; id: string }
  | { do: 'shell'; shell: Shell }
  /** The box opens on it: a number wants one, a new section its ledger. */
  | { do: 'ask'; id: string }
  /** Why not. */
  | { do: 'no'; why: string }

/** What a command does now. `value`: what a setting should be; without one, the other way round or the next. */
export function stepOf(s: MayorlyState, id: string, o: On, now: number, value?: unknown): Step | null {
  if (id.startsWith('set:')) {
    const path = id.slice(4)
    const k = Object.hasOwn(KNOBS, path) ? KNOBS[path] : null
    if (!k || !knobHere(path, k, o)) return null
    const was = valueOf(s.settings, path, o)
    if (value === undefined && k.is.kind === 'number') return { do: 'ask', id }
    const v = value === undefined ? stepped(k.is, was, 1) : valueFrom(k.is, value)
    if (v === null) return null
    // The corner is a place the shell puts the pet in; the setting follows it.
    if (path === 'hudSide') return { do: 'shell', shell: v === 'left' ? 'corner-3' : 'corner-4' }
    return { do: 'act', action: { type: 'settings/update', patch: patchOf(s.settings, path, v, now) }, says: `${k.title}: ${saidOf(k.is, v).replace(/^O(?=n$|ff$)/, 'o')}` }
  }
  if (id.startsWith('key:')) {
    const a = id.slice(4) as HotkeyAction
    return (!o.linux || linuxKey(a)) && HOTKEY_LABELS.some(([x]) => x === a) ? { do: 'key', action: a } : null
  }
  const task = TASK.exec(id)
  if (task) return commandOf(s, id, o) ? { do: 'task', kind: task[1] as 'e' | 'c', id: task[2] } : { do: 'no', why: 'That task is off your list' }
  const of = /^(start|open|share):([ls]):(.+)$/.exec(id)
  if (of) {
    const [, how, kind, x] = of
    if (kind === 's') return s.supersets.some((y) => y.id === x) ? { do: 'act', action: { type: 'desk/deploy', mode: 'superset', supersetId: x } } : { do: 'no', why: 'That superset is gone' }
    if (!s.ledgers.some((l) => l.id === x)) return { do: 'no', why: 'That ledger is gone' }
    return how !== 'start' ? { do: 'ledger', id: x, ...(how === 'share' ? { share: true } : {}) } : { do: 'act', action: { type: 'desk/select', entryId: null, ledgerId: x } }
  }
  if (id.startsWith('open:h:')) {
    const l = s.ledgers.find((y) => y.sections?.some((x) => x.id === id.slice(7)))
    return l ? { do: 'ledger', id: l.id, section: id.slice(7) } : { do: 'no', why: 'That section is gone' }
  }
  // Whoever knows which ledger is open says it as the value; with one ledger there is nothing to ask.
  if (id === 'new:section' && s.ledgers.length) {
    const l = value === undefined ? (s.ledgers.length === 1 ? s.ledgers[0] : null) : s.ledgers.find((x) => x.id === value)
    return l ? { do: 'ledger', id: l.id, section: null } : value === undefined ? { do: 'ask', id } : { do: 'no', why: 'That ledger is gone' }
  }
  if (id.startsWith('look:')) return s.settings.views.some((v) => v.name === id.slice(5)) ? { do: 'view', name: id.slice(5) } : { do: 'no', why: 'That view is gone' }
  if (id.startsWith('make:')) {
    const r = s.recipes.find((x) => x.id === id.slice(5))
    if (!r) return { do: 'no', why: 'That recipe is gone' }
    const day = dayAt(now, s.settings.calendar.tz)
    // One a day, on every computer (recipe/run): what is there is there, and one thrown away stays away.
    const made = `recipe:${r.id}:${day}`
    const start = r.when.kind === 'key' && r.start
    if (s.trash.some((x) => x.id === made)) return { do: 'no', why: 'Today\'s one is in the trash' }
    if (!start && s.entries.some((x) => x.id === made)) return { do: 'no', why: 'Today\'s one is there already' }
    return { do: 'act', action: { type: 'recipe/run', id: r.id, day, ...(start ? { start } : {}) }, says: `Made: ${r.name}` }
  }
  const d = Object.hasOwn(DEEDS, id) ? DEEDS[id] : null
  if (!d || !here(d, o)) return null
  if (d.shell) return { do: 'shell', shell: d.shell }
  if (d.page) return { do: 'page', page: d.page }
  const action = d.act!(s, now)
  return typeof action === 'string' ? { do: 'no', why: action } : { do: 'act', action }
}

/** What doing it comes to right now, or why there is nothing to do; '' where its name says it all. */
export function nowOf(s: MayorlyState, id: string, now: number): string {
  const d = Object.hasOwn(DEEDS, id) ? DEEDS[id] : null
  if (!d?.act || !d.now) return ''
  const is = d.act(s, now)
  return typeof is === 'string' ? is : d.now(s, now)
}

// ---- Finding it ----

/** What was typed, taken apart: "turn off sound", "focus 45", "pet size to 120%", "eye break on". */
export interface Asked { words: string; on?: boolean; n?: number }
export function askedOf(typed: string): Asked {
  let q = typed.trim().replace(/\s+/g, ' ')
  let turned: boolean | undefined
  const verb = /^(?:turn|switch|put) (on|off) (?:the |my )?(.+)$/i.exec(q) ?? /^(enable|disable|mute|unmute) (?:the |my )?(.+)$/i.exec(q)
  const tail = /^(?:(?:turn|switch|put) )?(?:the |my )?(.+?)[ :=]+(on|off)$/i.exec(q)
  if (verb) {
    turned = /^(?:on|enable|unmute)$/i.test(verb[1])
    q = verb[2]
  } else if (tail) {
    turned = /^on$/i.test(tail[2])
    q = tail[1]
  }
  const num = /^(?:(?:set|make|change) )?(?:the |my )?(.+?)(?: to|[:=])? ?(\d{1,4}) ?(?:%|m|min|mins|minutes?|percent)?$/i.exec(q)
  return { words: q.replace(/^(?:set|change) (?:the |my )?/i, '').trim(), ...(turned === undefined ? {} : { on: turned }), ...(num && num[1].trim() ? { n: Number(num[2]) } : {}) }
}
/** What goes in front of the number, for a setting that takes one: "focus" of "focus 45". */
export const beforeNumber = (words: string) => words.replace(/^(?:make) (?:the |my )?/i, '').replace(/(?: to|[:=])? ?\d{1,4} ?(?:%|m|min|mins|minutes?|percent)?$/i, '').trim()

/** What people call a setting beside its title. Only words that are no thing in a room: "the microphone" may be one to switch off. */
export const CALLED: Record<string, RegExp> = {
  sound: /^(?:sounds?|sound (?:cues?|effects?)|audio)$/,
  'voice.on': /^(?:voice|voice (?:control|commands?)|listening)$/,
  'voice.talk': /^(?:narration|narrating|talking)$/,
  'eyes.on': /^(?:20 20 20|eye breaks?)$/,
  'reminders.on': /^(?:reminders?|notifications?)$/,
  gaming: /^(?:gaming|gaming mode|game mode)$/,
  'tips.on': /^(?:tips|the tips|mouse tips)$/,
  focusMin: /^(?:(?:focus|work) (?:blocks?|time|length|sessions?)|blocks?|focus|pomodoros?|tomato(?:es)?)$/,
  shortRestMin: /^(?:rests?|breaks?|short (?:rests?|breaks?)|rest (?:length|time))$/,
  longRestMin: /^long (?:rests?|breaks?)$/,
}

/** A line of the box as it was found. `value`: what Enter makes of the setting, where the line said so. */
export interface Hit { command: Command; value?: Value; rank: number }

const starts = (text: string, w: string) => text.startsWith(w) || text.includes(` ${w}`)
const choicesOf = (c: Command): readonly Choice[] => (c.is?.kind === 'one' ? c.is.of : [])
const bare = (text: string) => foldSearch(text).replace(/^the /, '')
const last = (text: string) => text.split(' ').at(-1)
/**
 * The choice a whole line names, "the tomato tells me", "ChatGPT on vacation", which Enter then makes it. One word alone may
 * mean anything, unless it is written down as that choice's own: "sweatshop".
 */
const named = (c: Command, line: string) => {
  const q = bare(line)
  const many = q.includes(' ')
  const of = c.who && q.startsWith(`${foldSearch(c.who)} `) ? last(q) : null
  return choicesOf(c).find(([, label, also]) => {
    const names = also?.split(', ') ?? []
    return names.includes(q) || (many && bare(label) === q) || (of !== null && [bare(label), ...names].some((x) => last(x) === of))
  })
}
/** How well a line fits the words: 0 the best, null not at all. Its name counts for more than what else it is called. */
function fit(c: Command, words: string[], q: string): number | null {
  const title = foldSearch(c.title)
  // A teammate's bare name asks AI; its general words do not outrank the things already called those.
  if (c.who && !q.includes(' ') && (foldSearch(c.who) === q || c.words.split(', ').includes(q))) return 3
  if (title === q) return 0
  if (title.startsWith(q)) return 1
  // All of what it is called as well: "take a break" is Rest now before it is anything about the eye break.
  if (c.words.split(', ').some((w) => foldSearch(w) === q)) return 1.5
  if (words.every((w) => starts(title, w))) return 2
  const all = `${title} ${foldSearch(`${c.group} ${c.words} ${choicesOf(c).map(([, label]) => label).join(' ')}`)}`
  if (words.every((w) => starts(all, w))) return words.some((w) => starts(title, w)) ? 3 : 4
  // One slip of a finger in a word of the name.
  if (words.every((w) => starts(all, w) || (w.length > 3 && nearWord(title, w)))) return 5
  return null
}

/**
 * What fits what was typed, the best first; `uses` lifts what this computer does often. A number or an "on" at the end is
 * the value of what stands before it, and those lines come first: "focus 45" is not a search for 45.
 */
export function searchCommands(list: Command[], typed: string, uses: (id: string) => number = () => 0): Hit[] {
  const asked = askedOf(typed)
  /** "Mute the stream" turns the setting on that does it, where there is one, and what makes a sound off. */
  const mutes = /^(?:un)?mute /i.test(typed.trim()) ? (c: Command) => /^mut/i.test(c.title) : () => false
  const by = (text: string, of: Command[], value?: (c: Command) => Value | null): Hit[] => {
    const q = foldSearch(text)
    const words = searchWords(q)
    if (!words.length) return []
    return of.flatMap((command) => {
      const fits = fit(command, words, q)
      const rank = !value ? fits : command.who && words.includes(foldSearch(command.who)) ? 1 : CALLED[command.id.slice(4)]?.test(q) || (fits !== null && mutes(command)) ? 0 : fits
      const v = value?.(command)
      return rank === null || v === null ? [] : [{ command, rank, ...(v === undefined ? {} : { value: v }) }]
    })
  }
  const knobs = list.filter((c) => c.is)
  const names = (c: Command) => !!c.who && searchWords(foldSearch(asked.words)).includes(foldSearch(c.who))
  const said = asked.n !== undefined
    ? by(beforeNumber(asked.words), knobs.filter((c) => c.is!.kind === 'number'), (c) => (c.is!.kind === 'number' && asked.n! >= c.is!.min && asked.n! <= c.is!.max ? valueFrom(c.is!, asked.n) : null))
    : asked.on !== undefined ? by(asked.words, knobs.filter((c) => c.is!.kind === 'on' || names(c)), (c) => (c.who ? (asked.on ? 'on' : 'off') : mutes(c) ? !asked.on : asked.on!)) : []
  const q = foldSearch(asked.words)
  const words = searchWords(q)
  const called = (c: Command) => (fit(c, words, q) ?? Infinity) <= 2
  for (const command of knobs) {
    if (command.who && !names(command)) continue
    const choice = named(command, asked.words)
    // A generic choice such as Every screen may already name a different command.
    if (choice && (called(command) || !list.some(called))) said.push({ command, rank: 1.5, value: choice[0] })
  }
  // What is called just what was typed is that, whatever the line could be taken apart into: "day off" turns nothing off.
  const whole = asked.on === undefined ? [] : by(typed, list).filter((h) => h.rank <= 1.5 && !h.command.who).map((h) => (h.command.is?.kind === 'on' ? { ...h, value: true } : h))
  const ids = new Set([...whole, ...said].map((h) => h.command.id))
  const often = (h: Hit) => Math.min(3, Math.log2(1 + uses(h.command.id)))
  const sorted = (hits: Hit[]) => hits.sort((a, b) => a.rank - b.rank || often(b) - often(a) || a.command.title.length - b.command.title.length)
  const plain = sorted(by(asked.on === undefined ? asked.words : typed, list).concat(asked.on === undefined ? [] : by(asked.words, list))).filter((h) => !ids.has(h.command.id) && ids.add(h.command.id))
  return [...sorted(whole), ...sorted(said).filter((h) => !whole.some((w) => w.command.id === h.command.id)), ...plain]
}

// ---- Keys of its own ----

/** The shortcut of a command: its own by nature, or one a person gave it; '' for none. */
export const keyOfCommand = (s: Settings, c: Pick<Command, 'id' | 'hotkey'>): string => (c.hotkey ? s.hotkeys[c.hotkey] : s.ownKeys[c.id]) ?? ''
/** The settings with that shortcut on it, or none with ''. */
export function withKey(s: Settings, c: Pick<Command, 'id' | 'hotkey'>, accel: string): Partial<Settings> {
  if (c.hotkey) return { hotkeys: { ...s.hotkeys, [c.hotkey]: accel } }
  const { [c.id]: _, ...rest } = s.ownKeys
  return { ownKeys: accel ? { ...rest, [c.id]: accel } : rest }
}
/** What has that shortcut already, in words; null when it is free. */
export function keyTaken(s: MayorlyState, accel: string, but: Pick<Command, 'id' | 'hotkey'>, o: On): string | null {
  const same = (x: string | undefined) => !!x && x.toLowerCase() === accel.toLowerCase()
  const mine = HOTKEY_LABELS.find(([a]) => a !== but.hotkey && same(s.settings.hotkeys[a]))
  if (mine) return mine[1].split(/[,:]/)[0]
  const own = Object.entries(s.settings.ownKeys).find(([id, k]) => id !== but.id && same(k) && commandOf(s, id, o))
  if (own) return commandOf(s, own[0], o)!.title
  return s.recipes.find((r) => r.enabled && r.when.kind === 'key' && same(r.when.key))?.name ?? null
}
/** The shortcuts of a person's own, of what is still there. */
export const ownKeysOf = (s: MayorlyState, o: On): { id: string; key: string; title: string }[] =>
  Object.entries(s.settings.ownKeys).flatMap(([id, key]) => {
    const c = key ? commandOf(s, id, o) : null
    return c ? [{ id, key, title: c.title }] : []
  })
