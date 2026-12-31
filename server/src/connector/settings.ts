import { ALARM_TONES, commonSettings, keptBy, patchWithout, scopeOf, type MayorlyState, type ScopedKey, type Settings } from './core.js'
import * as z from 'zod/v4'
import { ACCELERATOR, accountPatch, calendarOut, choresOut, remindersOut, clean, clerkOut, computerOut, computerPatch, DAYS, HOTKEY_NAMES, timerOut } from '../../../src/shared/settingsform'
import { ToolError } from './account.js'
import { change } from './edit.js'

// Settings through the connector, in the names and units of src/shared/settingsform.ts: hours as "09:00-17:00", ledgers
// by code. The account's settings are written where they are and sync. A computer keeps some to itself (DEVICE_SETTINGS:
// hotkeys, sound, the auto switch rules); those go as a settings/order, which that computer carries out once when its
// next sync brings it. A person can make one of those the same on every device, or keep an account's to one device
// (core/scope.ts); the answers say which.

const IMPACTS = ['off', 'edges', 'ripple', 'shockwave', 'sweep', 'tide', 'silence', 'shatter', 'lightning', 'fire', 'water', 'shadow', 'domain'] as const
const TONES = ALARM_TONES.map((t) => t.id) as [string, ...string[]]

const windows = z.array(z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/)).max(6)
const week = z.strictObject(Object.fromEntries(DAYS.map((d) => [d, windows.optional()])) as Record<(typeof DAYS)[number], z.ZodOptional<typeof windows>>)
const min = (lo: number, hi: number) => z.number().int().min(lo).max(hi).optional()
const on = z.boolean().optional()
const allow = z.enum(['auto', 'ask', 'never']).optional()
const size = z.number().min(0.8).max(1.6).optional()
const accel = z.string().regex(ACCELERATOR)

export const settingsShape = {
  timer: z.strictObject({
    focus_min: min(1, 180).describe('Focus length, which is also one tomato.'), short_rest_min: min(0, 60), long_rest_min: min(0, 120), long_rest_every: min(1, 12).describe('A long rest after this many focus blocks.'),
    auto_start_focus: on, auto_start_rest: on,
  }).optional().describe('The pomodoro timer.'),
  chores: z.strictObject({
    on: on.describe('Each rest asks for one of the chores.'), keep_asking: on.describe('Once that one is done, the rest asks for the next, until it is over or the list is empty.'),
    pick: z.enum(['order', 'random', 'choose']).optional().describe('order: the one asked longest ago. random: shuffled. choose: the person picks from the list.'),
  }).optional().describe('Chores asked for during rests.'),
  reminders: z.strictObject({
    on: on.describe('Whether anything rings.'), events: on.describe('Before an event begins.'), event_min: min(0, 10_080).describe('So many minutes before it.'),
    due: on.describe('Before the time a task is due.'), due_min: min(0, 10_080).describe('So many minutes before it.'), morning: on.describe('Once in the morning, what is due that day.'),
    morning_at: z.string().max(64).optional().describe('When that is, such as 09:00.'), outside_events: on.describe('Events of outside calendars ring too.'), planned_sessions: on.describe('As a session the calendar planned begins.'),
    again_min: min(0, 60).describe('A reminder of a task that nobody answers rings again after so many minutes, three times at most. 0: it rings once.'),
  }).optional().describe('What rings, and how far ahead.'),
  calendar: z.strictObject({
    time_zone: z.string().max(64).optional().describe('An IANA zone, such as America/Chicago.'),
    your_hours: week.optional().describe('When tasks may be planned, by day: {"monday": ["09:00-12:00","13:00-17:00"], "sunday": []}. Days left out stay as they are; [] is a day off.'),
    work_hours: week.optional().describe('Blocked hours, such as those of a job, in the same form. Nothing is planned in them, unless work_tasks is inside.'),
    work_tasks: z.enum(['around', 'inside', 'off']).optional().describe('What becomes of the entries of the work ledgers. around: planned like all others, outside the blocked hours. inside: planned in the blocked hours, and nothing else is. off: not planned.'),
    work_ledgers: z.array(z.string().max(100)).max(20).optional().describe('The ledgers that are work, by code. Replaces the list.'),
    us_holidays_off: on,
    week_begins: z.enum(['system', 'sunday', 'monday', 'saturday']).optional().describe('The day a week begins on, on the calendar and in the record. system: as each device has it.'),
    days_ahead: min(1, 28).describe('Days the plan covers, today included.'),
    order: z.enum(['done', 'rotate']).optional().describe('done: earliest due first. rotate: one entry per ledger in turn.'),
    plan_past_due: on.describe('Keep planning an entry after its due time, marked late.'),
    plan_by_real_length: on.describe('An estimate is planned at what the last tasks of that ledger really took of theirs, so 30 minutes where they ran to twice as long is an hour. The estimate itself stays.'),
    session_min: min(5, 480).describe('Shortest planned session, minutes.'), session_max: min(5, 480).describe('Longest planned session, minutes.'),
  }).optional().describe('Hours and how the planner works.'),
  clerk: z.strictObject({
    may_start_ledgers: on, may_fold_ledgers: on, min_confidence: z.number().min(0.5).max(0.99).nullable().optional().describe('How sure it must be; null lets Mayorly tune it.'),
    instructions_settings: allow, instructions_recipes: allow,
    fill_in: z.strictObject({ on, priority: on, section: on, tags: on, estimate: on, steps: on }).optional().describe('What the AI fills in of a new task where its line leaves it out; on: any of it at all.'),
  }).optional().describe('What the AI clerk may do on its own.'),
  keymap: z.record(z.string().regex(/^[a-z]+\.[A-Za-z]+$/), z.array(z.string().max(30)).max(2)).optional().describe('Keys inside the app by action id, such as {"list.down": ["j"]}; [] puts that action back to its default. Ids are on the Keymap screen in the app.'),
  hidden_market_ideas: z.array(z.string().max(120)).max(50).optional(),
  flow_views: z.array(z.strictObject({ name: z.string().min(1).max(30), words: z.string().max(80).optional(), view: z.enum(['all', 'today', 'coming', 'none', 'waiting']).optional(), order: z.enum(['yours', 'due', 'level', 'ledger', 'new', 'short']).optional() })).max(20).optional()
    .describe('Views of the flow kept under a name: the whole list, so read it first. words: what a task has to hold, a #tag, a ledger or a section among them; -word is without it, ~15 is fifteen minutes or less, p1 is priority 1. order level is by priority.'),
  computer: z.strictObject({
    sound: on, gaming_mode: on.describe('Lets go of every global shortcut but its own.'), open_at_login: on,
    clock: z.enum(['system', '12', '24']).optional().describe('How a time of day is shown there: as that system says it, 5 PM, or 17:00.'),
    run_when_closed: on.describe('Closing or locking that computer leaves the timer going: the block in progress runs to its end and the next one waits. Off, it pauses.'), unused_plan_notice: on.describe('A word from the tomato before the week of an AI plan (Claude, ChatGPT, Gemini) resets with a good part of it unused.'), plan_bars: on.describe('Small bars under the tomato: how much of each AI plan is used.'), plans_on_phone: on.describe('What this computer reads of the AI plans is shown on the phone too.'), ai_titles_on_phone: on.describe('With plans_on_phone, also the titles of the AI sessions there and of the work they hand on, by way of the server. Off until the person asks for it.'), menu_bar_timer: on.describe('Mac: the clock beside the menu bar icon.'),
    side: z.enum(['left', 'right']).optional(), scale: z.number().min(0.7).max(1.6).optional().describe('Size of the tomato.'),
    text_size: z.strictObject({ pet: size, deck: size, plus: size }).optional(),
    immersive_ground: z.number().min(0).max(1).optional().describe('How dark the immersive screen is behind the timer.'),
    alarms: z.strictObject({ work: z.enum(TONES).optional(), rest: z.enum(TONES).optional() }).optional(),
    impact: z.strictObject({
      styles: z.strictObject(Object.fromEntries(['switch', 'done', 'rest', 'work', 'start', 'pause', 'resume', 'stop', 'tomato', 'asleep', 'awake'].map((k) => [k, z.enum(IMPACTS).optional()]))).optional(),
      every_screen: on, words: on,
    }).optional().describe('How each moment hits the screen.'),
    tips: z.strictObject({
      on, force: on, echo: on, letters: on.describe('Every field of a form wears the letter that goes to it.'),
      rows: z.enum(['keys', 'always', 'off']).optional().describe('How many steps it is to each row, beside it: while the keys are in use, always, or never.'),
      digits: z.enum(['tabs', 'rows']).optional().describe('What a number by itself is in the deck: a tab, or how far the next j or k goes, as in Vim.'),
    }).optional(),
    auto_switch: z.strictObject({ aiPrompt: on, streamDeath: on, streamAd: on, streamOpen: on, streamMute: on, leaguePlay: on, bg3Loading: on }).optional().describe('The rules that move the desk on their own.'),
    eye_break: z.strictObject({
      on, when: z.enum(['focus', 'always']).optional().describe('focus: the 20 minutes count in focus blocks that computer runs. always: whenever someone is at it, rests and the couch aside.'), every_screen: on,
      skipped: z.enum(['full', 'part', 'never']).optional().describe('A break ended early with Skip. full: the next is 20 minutes away all the same. part: sooner, by the seconds that were missing. never: no Skip and no Esc.'),
      force: on.describe('Force mode: the 20 minutes run by a clock of their own whenever that computer is on and unlocked, whatever its desk does, and the black comes in a call, a game or a film too, with the computer\'s sound off meanwhile. Off: a break waits for a pause in typing and never comes in those.'),
      pause_video: on.describe('The video being watched waits for the break to be over, in any app or browser.'),
      only_tells: on.describe('Nothing goes black: the tomato says that it is time, waits until the hands rest, so that a game can be paused first, and counts the 20 seconds. It goes before force; focus and always then say when the 20 minutes count, always meaning any time the screen is on, a game and the couch too.'),
    }).optional().describe('The 20-20-20 eye break: every 20 minutes 20 seconds to look at something far away. The tomato says so (only_tells), or that computer\'s screen goes black, then never in a call, a game or a full screen film unless force is on. Off unless asked for.'),
    browser_triggers: z.strictObject({ on: on.describe('false: off until turned on again.'), off_for_min: min(1, 1440).describe('Off for so many minutes, then on by themselves.') }).optional().describe('All that moves the desk by what a web page does, off for a while: a prompt to an AI on a page, the stream rules. The rules in auto_switch stay as they are set.'),
    hotkeys: z.strictObject(Object.fromEntries(HOTKEY_NAMES.map((k) => [k, accel.optional()]))).optional().describe('Global shortcuts, such as {"capture": "Alt+N"}; "" turns one off. On a Mac Alt is Option.'),
    hotkeys_with_control: z.enum(['guarded', 'always', 'never']).optional().describe('On a Mac macOS holds back each shortcut made of Option, or Option and Shift, while any program has the cursor in a password box. guarded: then, and for half a minute after, the same with Control added works. always: it works at any time, and no other program gets it. never: it does not.'),
  }).optional().describe('Settings each computer keeps to itself, but for those the person made the same on every device (same_on_every_device in mayorly_get_settings): changed on one, those change on all. Voice, which uses the microphone, is not here: it is turned on at the computer itself, in Settings, Voice.'),
  apply_computer_to: z.enum(['active_computer', 'every_computer']).default('active_computer').describe('Where the computer settings go: the one that last ran the desk, or all of them and the phone.'),
}
export type SettingsEdit = z.infer<z.ZodObject<typeof settingsShape>>

/** The names here of the computer settings a person can make the same on every device. */
const NAMES: Partial<Record<ScopedKey, string>> = {
  sound: 'sound', openAtLogin: 'open_at_login', runWhenClosed: 'run_when_closed', unusedNotice: 'unused_plan_notice', planBars: 'plan_bars', plansOnPhone: 'plans_on_phone', titlesOnPhone: 'ai_titles_on_phone', trayTimer: 'menu_bar_timer', hudScale: 'scale', text: 'text_size', immersive: 'immersive_ground', alarms: 'alarms', impact: 'impact',
  clock: 'clock', tips: 'tips', 'eyes.on': 'eye_break.on', 'eyes.when': 'eye_break.when', 'eyes.everyScreen': 'eye_break.every_screen', 'eyes.skipped': 'eye_break.skipped', 'eyes.force': 'eye_break.force', 'eyes.video': 'eye_break.pause_video', 'eyes.tell': 'eye_break.only_tells', hotkeys: 'hotkeys', controlToo: 'hotkeys_with_control', 'autoSwitch.aiPrompt': 'auto_switch.aiPrompt', 'autoSwitch.streamDeath': 'auto_switch.streamDeath', 'autoSwitch.streamMute': 'auto_switch.streamMute',
  'autoSwitch.streamOpen': 'auto_switch.streamOpen', 'autoSwitch.streamAd': 'auto_switch.streamAd', 'autoSwitch.leaguePlay': 'auto_switch.leaguePlay', 'autoSwitch.bg3Loading': 'auto_switch.bg3Loading',
}

/**
 * What the device that runs the desk keeps to itself, as far as its claim says: its timer settings, which the account's
 * do not reach, and which of those made the same on every device.
 */
function ownOf(s: MayorlyState) {
  const { id = null, name, own } = s.desk.device ?? {}
  const settings = keptBy(s, id).map((key) => NAMES[key]).filter((x): x is string => !!x)
  if (!own && !settings.length) return null
  const { chores, ...timers } = own ?? {}
  const timer = clean(timerOut(timers))
  return {
    device: name ?? 'the device that ran the desk last',
    ...(Object.keys(timer).length ? { timer } : {}), ...(chores ? { chores: choresOut(chores) } : {}), ...(settings.length ? { computer_settings: settings } : {}),
  }
}

export function settingsView(s: MayorlyState) {
  const x = commonSettings(s)
  const own = ownOf(s)
  const shared = Object.entries(NAMES).filter(([key]) => s.common && key in s.common).map(([, name]) => name)
  return {
    summary: `Settings of the account, and the computer settings as ${s.desk.device?.name ?? 'the last computer'} or another computer last synced them.${own ? ` ${own.device}, which runs the desk, keeps some of them to itself (kept_to_itself).` : ''}`,
    timer: timerOut(x),
    chores: choresOut(x.chores),
    reminders: remindersOut(x.reminders),
    ...(own ? { kept_to_itself: own } : {}),
    calendar: calendarOut(s, x),
    days_changed_by_hand: (s.calendar.workMarks ?? []).slice(-20).map((m) => ({ day: m.day, off: m.off })),
    outside_calendars: s.calendar.feeds.map((f) => ({ id: f.id, label: f.label, keep_titles: f.titles, problem: f.error })),
    clerk: clerkOut(x.clerk),
    keymap: x.keymap,
    hidden_market_ideas: x.marketHidden,
    flow_views: x.views,
    computer: computerOut(x),
    ...(shared.length ? { same_on_every_device: shared } : {}),
  }
}

export function updateSettings(raw: unknown, p: SettingsEdit, now: number) {
  return change(raw, now, (d) => {
    const patch = accountPatch(d.s, d.s.settings, p)
    const changed = Object.keys(patch).length > 0
    if (changed) d.do({ type: 'settings/update', patch })

    /** Whose own settings are asked to change; those the person made the same on every device change for all of them. */
    let ordered: string | null = null
    let shared: string[] = []
    if (p.computer && Object.keys(p.computer).length) {
      const order = computerPatch(p.computer, now)
      const active = p.apply_computer_to === 'active_computer' ? d.s.desk.device : null
      const kept = keptBy(d.s, active?.id ?? null)
      const forAll = (key: ScopedKey) => scopeOf(d.s, key) === 'universal' && !kept.includes(key)
      shared = Object.entries(NAMES).filter(([key]) => {
        const [group, field] = key.split('.') as [keyof Settings, string?]
        return forAll(key as ScopedKey) && group in order && (!field || field in (order[group] as object))
      }).map(([, name]) => name)
      if (p.apply_computer_to === 'active_computer' && !active) throw new ToolError('No computer has run the desk yet, so there is no active one. Use apply_computer_to="every_computer".')
      d.do({ type: 'settings/order', device: active?.id ?? null, patch: order })
      if (Object.keys(patchWithout(order, forAll)).length) ordered = active?.name ?? 'every computer and phone'
    }
    if (!changed && !ordered && !shared.length) throw new ToolError('Nothing to change was given. Name at least one setting.')
    const now_ = settingsView(d.s)
    // What was asked for and does not reach the desk: the device running it keeps its own.
    const own = ownOf(d.s)
    const missed = own ? [...Object.keys(own.timer ?? {}).filter((k) => (p.timer as Record<string, unknown> | undefined)?.[k] !== undefined), ...(own.chores && p.chores ? ['chores'] : [])] : []
    return {
      summary: [changed ? 'Updated the account\'s settings.' : '', missed.length ? `${own!.device} keeps ${missed.join(', ')} to itself, so nothing changes there. That is set in Mayorly's Settings on ${own!.device}.` : '', ordered ? `Asked ${ordered} to change its own settings; it does at its next sync, usually within a minute, if its Mayorly is up to date.` : '', shared.length ? `The same on every device, so changed for all of them at their next sync, but for one that keeps its own: ${shared.join(', ')}.` : ''].filter(Boolean).join(' '),
      ...(p.timer ? { timer: now_.timer } : {}),
      ...(p.chores ? { chores: now_.chores } : {}),
      ...(p.reminders ? { reminders: now_.reminders } : {}),
      ...(p.calendar ? { calendar: now_.calendar } : {}),
      ...(p.clerk ? { clerk: now_.clerk } : {}),
      ...(p.keymap ? { keymap: now_.keymap } : {}),
      ...(p.hidden_market_ideas ? { hidden_market_ideas: now_.hidden_market_ideas } : {}),
      ...(p.flow_views ? { flow_views: now_.flow_views } : {}),
      ...(ordered || shared.length ? { asked_of: ordered ?? 'every device', computer: p.computer } : {}),
    }
  })
}
