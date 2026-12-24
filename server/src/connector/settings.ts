import { ALARM_TONES, commonSettings, keptBy, mergeSettings, patchWithout, scopeOf, type CalendarSettings, type ClerkSettings, type DeepPartial, type HoursWindow, type MayorlyState, type ScopedKey, type Settings, type TimerSettings } from './core.js'
import * as z from 'zod/v4'
import { ToolError, findLedger, ledgerOf, zoneOf } from './account.js'
import { change, HOTKEY_NAMES } from './edit.js'

// Settings through the connector, in names and units an agent can write: hours as "09:00-17:00",
// ledgers by code. The account's settings are written where they are and sync. A computer keeps some
// to itself (DEVICE_SETTINGS: hotkeys, sound, the auto switch rules); those go as a settings/order,
// which that computer carries out once when its next sync brings it. A person can make one of those the
// same on every device, or keep an account's to one device (core/scope.ts); the answers say which.

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const
const IMPACTS = ['off', 'edges', 'ripple', 'shockwave', 'sweep', 'tide'] as const
const TONES = ALARM_TONES.map((t) => t.id) as [string, ...string[]]

const windows = z.array(z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/)).max(6)
const week = z.strictObject(Object.fromEntries(DAYS.map((d) => [d, windows.optional()])) as Record<(typeof DAYS)[number], z.ZodOptional<typeof windows>>)
const min = (lo: number, hi: number) => z.number().int().min(lo).max(hi).optional()
const on = z.boolean().optional()
const allow = z.enum(['auto', 'ask', 'never']).optional()
const size = z.number().min(0.8).max(1.6).optional()
/** An Electron accelerator with at least one modifier; '' is no key. */
const accel = z.string().regex(/^$|^((Ctrl|Alt|Shift|Super|Cmd|CmdOrCtrl)\+)+([A-Z0-9]|F\d{1,2}|[.,;'/\\[\]`=-]|Space|Tab|Up|Down|Left|Right)$/i)

export const settingsShape = {
  timer: z.strictObject({
    focus_min: min(1, 180).describe('Focus length, which is also one tomato.'), short_rest_min: min(0, 60), long_rest_min: min(0, 120), long_rest_every: min(1, 12).describe('A long rest after this many focus blocks.'),
    auto_start_focus: on, auto_start_rest: on,
  }).optional().describe('The pomodoro timer.'),
  chores: z.strictObject({
    on: on.describe('Each rest asks for one of the chores.'),
    pick: z.enum(['order', 'random', 'choose']).optional().describe('order: the one asked longest ago. random: shuffled. choose: the person picks from the list.'),
    again: z.enum(['day', 'turn']).optional().describe('A chore that was done is asked for again: day, not until the next day; turn, when its turn comes round.'),
  }).optional().describe('Chores asked for during rests.'),
  calendar: z.strictObject({
    time_zone: z.string().max(64).optional().describe('An IANA zone, such as America/Chicago.'),
    your_hours: week.optional().describe('When tasks may be planned, by day: {"monday": ["09:00-12:00","13:00-17:00"], "sunday": []}. Days left out stay as they are; [] is a day off.'),
    work_hours: week.optional().describe('The hours of the job, in the same form. Only entries of the work ledgers are planned there.'),
    work_ledgers: z.array(z.string().max(100)).max(20).optional().describe('The ledgers that are work, by code. Replaces the list.'),
    us_holidays_off: on, days_ahead: min(1, 28).describe('Days the plan covers, today included.'),
    order: z.enum(['done', 'rotate']).optional().describe('done: earliest due first. rotate: one entry per ledger in turn.'),
    plan_past_due: on.describe('Keep planning an entry after its due time, marked late.'),
    session_min: min(5, 480).describe('Shortest planned session, minutes.'), session_max: min(5, 480).describe('Longest planned session, minutes.'),
  }).optional().describe('Hours and how the planner works.'),
  clerk: z.strictObject({
    may_start_ledgers: on, may_fold_ledgers: on, min_confidence: z.number().min(0.5).max(0.99).nullable().optional().describe('How sure it must be; null lets Mayorly tune it.'),
    instructions_settings: allow, instructions_recipes: allow,
  }).optional().describe('What the AI clerk may do on its own.'),
  keymap: z.record(z.string().regex(/^[a-z]+\.[A-Za-z]+$/), z.array(z.string().max(30)).max(2)).optional().describe('Keys inside the app by action id, such as {"list.down": ["j"]}; [] puts that action back to its default. Ids are on the Keymap screen in the app.'),
  hidden_market_ideas: z.array(z.string().max(120)).max(50).optional(),
  computer: z.strictObject({
    sound: on, gaming_mode: on.describe('Lets go of every global shortcut but its own.'), open_at_login: on,
    run_when_closed: on.describe('Closing or locking that computer leaves the timer going: the block in progress runs to its end and the next one waits. Off, it pauses.'), menu_bar_timer: on.describe('Mac: the clock beside the menu bar icon.'),
    side: z.enum(['left', 'right']).optional(), scale: z.number().min(0.7).max(1.6).optional().describe('Size of the tomato.'),
    text_size: z.strictObject({ pet: size, deck: size, plus: size }).optional(),
    immersive_ground: z.number().min(0).max(1).optional().describe('How dark the immersive screen is behind the timer.'),
    alarms: z.strictObject({ work: z.enum(TONES).optional(), rest: z.enum(TONES).optional() }).optional(),
    impact: z.strictObject({
      styles: z.strictObject(Object.fromEntries(['switch', 'done', 'rest', 'work', 'start', 'pause', 'resume', 'stop', 'tomato'].map((k) => [k, z.enum(IMPACTS).optional()]))).optional(),
      every_screen: on, words: on,
    }).optional().describe('How each moment hits the screen.'),
    tips: z.strictObject({ on, force: on, echo: on }).optional(),
    auto_switch: z.strictObject({ aiPrompt: on, streamDeath: on, streamAd: on, streamOpen: on, streamMute: on, leaguePlay: on, bg3Loading: on }).optional().describe('The rules that move the desk on their own.'),
    eye_break: z.strictObject({
      on, when: z.enum(['focus', 'always']).optional().describe('focus: the 20 minutes count in focus blocks that computer runs. always: whenever someone is at it, rests and the couch aside.'), every_screen: on,
      skipped: z.enum(['full', 'part', 'never']).optional().describe('A break ended early with Skip. full: the next is 20 minutes away all the same. part: sooner, by the seconds that were missing. never: no Skip and no Esc.'),
      force: on.describe('Force mode: the 20 minutes run by a clock of their own whenever that computer is on and unlocked, whatever its desk does, and the black comes in a call, a game or a film too, with the computer\'s sound off meanwhile. Off: a break waits for a pause in typing and never comes in those.'),
    }).optional().describe('The 20-20-20 eye break: every 20 minutes that computer\'s screen goes black for 20 seconds, never in a call, a game or a full screen film unless force is on. Off unless asked for.'),
    hotkeys: z.strictObject(Object.fromEntries(HOTKEY_NAMES.map((k) => [k, accel.optional()]))).optional().describe('Global shortcuts, such as {"capture": "Alt+N"}; "" turns one off. On a Mac Alt is Option.'),
    hotkeys_with_control: z.enum(['guarded', 'always', 'never']).optional().describe('On a Mac macOS holds back each shortcut made of Option, or Option and Shift, while any program has the cursor in a password box. guarded: then, and for half a minute after, the same with Control added works. always: it works at any time, and no other program gets it. never: it does not.'),
  }).optional().describe('Settings each computer keeps to itself, but for those the person made the same on every device (same_on_every_device in mayorly_get_settings): changed on one, those change on all. Voice, which uses the microphone, is not here: it is turned on at the computer itself, in Settings, Voice.'),
  apply_computer_to: z.enum(['active_computer', 'every_computer']).default('active_computer').describe('Where the computer settings go: the one that last ran the desk, or all of them and the phone.'),
}
export type SettingsEdit = z.infer<z.ZodObject<typeof settingsShape>>

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

const two = (n: number) => String(n).padStart(2, '0')
const hhmm = (m: number) => `${two(Math.floor(m / 60))}:${two(m % 60)}`
const weekOut = (hours: HoursWindow[][]) => Object.fromEntries(DAYS.map((d, i) => [d, (hours[i] ?? []).map((w) => `${hhmm(w.start)}-${hhmm(w.end)}`)]))

function weekIn(base: HoursWindow[][], given: Partial<Record<(typeof DAYS)[number], string[]>>): HoursWindow[][] {
  return DAYS.map((d, i) => given[d]?.map((w) => {
    const [start, end] = w.split('-').map((t) => {
      const [h, m] = t.split(':').map(Number)
      if (m > 59 || h * 60 + m > 1440) throw new ToolError(`"${w}" is not a time range. Use 09:00-17:00.`)
      return h * 60 + m
    })
    if (end <= start) throw new ToolError(`"${w}" ends before it starts. Split hours past midnight over two days.`)
    return { start, end }
  }) ?? base[i] ?? [])
}

const timerOut = (x: Partial<TimerSettings>) => ({ focus_min: x.focusMin, short_rest_min: x.shortRestMin, long_rest_min: x.longRestMin, long_rest_every: x.longRestEvery, auto_start_focus: x.autoStartFocus, auto_start_rest: x.autoStartRest })
const choresOut = (x: Settings['chores']) => ({ on: x.on, pick: x.pick, again: x.again })

/** The names here of the computer settings a person can make the same on every device. */
const NAMES: Partial<Record<ScopedKey, string>> = {
  sound: 'sound', openAtLogin: 'open_at_login', runWhenClosed: 'run_when_closed', trayTimer: 'menu_bar_timer', hudScale: 'scale', text: 'text_size', immersive: 'immersive_ground', alarms: 'alarms', impact: 'impact',
  tips: 'tips', 'eyes.on': 'eye_break.on', 'eyes.when': 'eye_break.when', 'eyes.everyScreen': 'eye_break.every_screen', 'eyes.skipped': 'eye_break.skipped', 'eyes.force': 'eye_break.force', hotkeys: 'hotkeys', controlToo: 'hotkeys_with_control', 'autoSwitch.aiPrompt': 'auto_switch.aiPrompt', 'autoSwitch.streamDeath': 'auto_switch.streamDeath', 'autoSwitch.streamMute': 'auto_switch.streamMute',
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
  const c = x.calendar
  const own = ownOf(s)
  const shared = Object.entries(NAMES).filter(([key]) => s.common && key in s.common).map(([, name]) => name)
  return {
    summary: `Settings of the account, and the computer settings as ${s.desk.device?.name ?? 'the last computer'} or another computer last synced them.${own ? ` ${own.device}, which runs the desk, keeps some of them to itself (kept_to_itself).` : ''}`,
    timer: timerOut(x),
    chores: choresOut(x.chores),
    ...(own ? { kept_to_itself: own } : {}),
    calendar: {
      time_zone: c.tz || zoneOf(s), your_hours: weekOut(c.hours), work_hours: weekOut(c.work.hours), work_ledgers: c.work.ledgerIds.map((id) => ledgerOf(s, id)?.code).filter((v): v is string => !!v),
      us_holidays_off: c.work.usHolidays, days_ahead: c.horizonDays, order: c.mode, plan_past_due: c.spill, session_min: c.sessionMin, session_max: c.sessionMax,
    },
    days_changed_by_hand: (s.calendar.workMarks ?? []).slice(-20).map((m) => ({ day: m.day, off: m.off })),
    outside_calendars: s.calendar.feeds.map((f) => ({ id: f.id, label: f.label, keep_titles: f.titles, problem: f.error })),
    clerk: { may_start_ledgers: x.clerk.createLedgers, may_fold_ledgers: x.clerk.consolidate, min_confidence: x.clerk.minConfidence, instructions_settings: x.clerk.allow.settings, instructions_recipes: x.clerk.allow.recipes },
    keymap: x.keymap,
    hidden_market_ideas: x.marketHidden,
    computer: {
      sound: x.sound, gaming_mode: x.gaming, open_at_login: x.openAtLogin, run_when_closed: x.runWhenClosed, menu_bar_timer: x.trayTimer, side: x.hudSide, scale: x.hudScale, text_size: x.text, immersive_ground: x.immersive.ground,
      alarms: { work: x.alarms.work.tone, rest: x.alarms.rest.tone }, impact: { styles: x.impact.styles, every_screen: x.impact.everyScreen, words: x.impact.words }, tips: x.tips, auto_switch: x.autoSwitch,
      eye_break: { on: x.eyes.on, when: x.eyes.when, every_screen: x.eyes.everyScreen, skipped: x.eyes.skipped, force: x.eyes.force }, hotkeys: x.hotkeys, hotkeys_with_control: x.controlToo,
    },
    ...(shared.length ? { same_on_every_device: shared } : {}),
  }
}

export function updateSettings(raw: unknown, p: SettingsEdit, now: number) {
  return change(raw, now, (d) => {
    const x = d.s.settings
    const patch: Partial<Settings> = {}
    if (p.timer) {
      const t = p.timer
      Object.assign(patch, clean({ focusMin: t.focus_min, shortRestMin: t.short_rest_min, longRestMin: t.long_rest_min, longRestEvery: t.long_rest_every, autoStartFocus: t.auto_start_focus, autoStartRest: t.auto_start_rest }))
    }
    if (p.chores && Object.keys(clean(p.chores)).length) patch.chores = { ...x.chores, ...clean(p.chores) }
    if (p.calendar) {
      const c = p.calendar
      if (c.time_zone !== undefined) {
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: c.time_zone || 'nowhere' })
        } catch {
          throw new ToolError(`"${c.time_zone}" is not a time zone. Use an IANA name, such as America/Chicago.`)
        }
      }
      const next = mergeSettings<CalendarSettings>(x.calendar, clean({
        tz: c.time_zone, horizonDays: c.days_ahead, mode: c.order, spill: c.plan_past_due, sessionMin: c.session_min, sessionMax: c.session_max,
        hours: c.your_hours && weekIn(x.calendar.hours, c.your_hours),
        work: clean({
          hours: c.work_hours && weekIn(x.calendar.work.hours, c.work_hours),
          usHolidays: c.us_holidays_off,
          ledgerIds: c.work_ledgers?.map((name) => {
            const l = findLedger(d.s, name)
            if (!l || l === 'tray') throw new ToolError(`No ledger is called "${name}". mayorly_list_ledgers lists them.`)
            return l.id
          }),
        }),
      }) as DeepPartial<CalendarSettings>)
      if (next.sessionMax < next.sessionMin) throw new ToolError(`session_max (${next.sessionMax}) is shorter than session_min (${next.sessionMin}).`)
      patch.calendar = next
    }
    if (p.clerk) {
      const c = p.clerk
      patch.clerk = mergeSettings<ClerkSettings>(x.clerk, clean({ createLedgers: c.may_start_ledgers, consolidate: c.may_fold_ledgers, minConfidence: c.min_confidence, allow: clean({ settings: c.instructions_settings, recipes: c.instructions_recipes }) }) as DeepPartial<ClerkSettings>)
    }
    if (p.keymap) patch.keymap = Object.fromEntries(Object.entries({ ...x.keymap, ...p.keymap }).filter(([, keys]) => keys.length > 0))
    if (p.hidden_market_ideas) patch.marketHidden = p.hidden_market_ideas
    const changed = Object.keys(patch).length > 0
    if (changed) d.do({ type: 'settings/update', patch })

    /** Whose own settings are asked to change; those the person made the same on every device change for all of them. */
    let ordered: string | null = null
    let shared: string[] = []
    if (p.computer && Object.keys(p.computer).length) {
      const c = p.computer
      const order = clean({
        sound: c.sound, gaming: c.gaming_mode, openAtLogin: c.open_at_login, runWhenClosed: c.run_when_closed, trayTimer: c.menu_bar_timer, hudSide: c.side, hudScale: c.scale, text: c.text_size,
        immersive: c.immersive_ground === undefined ? undefined : { ground: c.immersive_ground },
        alarms: c.alarms && clean({ work: c.alarms.work && { tone: c.alarms.work }, rest: c.alarms.rest && { tone: c.alarms.rest } }),
        impact: c.impact && clean({ styles: c.impact.styles, everyScreen: c.impact.every_screen, words: c.impact.words }),
        tips: c.tips, autoSwitch: c.auto_switch, hotkeys: c.hotkeys, controlToo: c.hotkeys_with_control,
        // Force mode with the break itself off would be nothing: asked for, it turns that on, as its box does.
        eyes: c.eye_break && clean({ on: c.eye_break.on ?? (c.eye_break.force || undefined), when: c.eye_break.when, everyScreen: c.eye_break.every_screen, skipped: c.eye_break.skipped, force: c.eye_break.force }),
      }) as DeepPartial<Settings>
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
      ...(p.calendar ? { calendar: now_.calendar } : {}),
      ...(p.clerk ? { clerk: now_.clerk } : {}),
      ...(p.keymap ? { keymap: now_.keymap } : {}),
      ...(p.hidden_market_ideas ? { hidden_market_ideas: now_.hidden_market_ideas } : {}),
      ...(ordered || shared.length ? { asked_of: ordered ?? 'every device', computer: p.computer } : {}),
    }
  })
}
