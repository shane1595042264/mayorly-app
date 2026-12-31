import { ALARM_TONES, cleanViews, DEFAULT_HOTKEYS, mergeSettings, REMINDERS, type CalendarSettings, type ClerkSettings, type DeepPartial, type HotkeyAction, type HoursWindow, type MayorlyState, type Settings, type TimerSettings, type WeekBegins, type WorkTasks } from '../core/index'
import { findLedger, ledgerOf, ToolError, zoneOf } from './views'
import { webAllOff, webSet, webUntil } from './weboff'

// The settings in names and units that can be said from outside the app: hours as "09:00-17:00", ledgers by their code.
// The connector's settings tool (server/src/connector/settings.ts) and a longer request said out loud (more.ts) read and
// write them in this one form. Pure.

export const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const
export type Week = Partial<Record<(typeof DAYS)[number], string[]>>
const IMPACTS = ['off', 'edges', 'ripple', 'shockwave', 'sweep', 'tide', 'silence', 'shatter', 'lightning', 'fire', 'water', 'shadow', 'domain'] as const
const MOMENTS = ['switch', 'done', 'rest', 'work', 'start', 'pause', 'resume', 'stop', 'tomato', 'asleep', 'awake'] as const
export const HOTKEY_NAMES = Object.keys(DEFAULT_HOTKEYS) as HotkeyAction[]

export interface AccountEdit {
  timer?: { focus_min?: number; short_rest_min?: number; long_rest_min?: number; long_rest_every?: number; auto_start_focus?: boolean; auto_start_rest?: boolean }
  chores?: { on?: boolean; pick?: Settings['chores']['pick']; keep_asking?: boolean }
  reminders?: { on?: boolean; events?: boolean; event_min?: number; due?: boolean; due_min?: number; morning?: boolean; morning_at?: string; outside_events?: boolean; planned_sessions?: boolean; again_min?: number }
  calendar?: {
    time_zone?: string; your_hours?: Week; work_hours?: Week; work_tasks?: WorkTasks; work_ledgers?: string[]; us_holidays_off?: boolean; week_begins?: WeekBegins; days_ahead?: number
    order?: CalendarSettings['mode']; plan_past_due?: boolean; plan_by_real_length?: boolean; session_min?: number; session_max?: number
  }
  clerk?: { may_start_ledgers?: boolean; may_fold_ledgers?: boolean; min_confidence?: number | null; instructions_settings?: ClerkSettings['allow']['settings']; instructions_recipes?: ClerkSettings['allow']['recipes']; fill_in?: { on?: boolean; priority?: boolean; section?: boolean; tags?: boolean; estimate?: boolean; steps?: boolean } }
  keymap?: Record<string, string[]>
  hidden_market_ideas?: string[]
  /** Views of the flow kept: the whole list, as it is to be. */
  flow_views?: { name: string; words?: string; view?: string; order?: string }[]
}

export interface ComputerEdit {
  sound?: boolean; gaming_mode?: boolean; clock?: Settings['clock']; open_at_login?: boolean; run_when_closed?: boolean; unused_plan_notice?: boolean; plan_bars?: boolean; plans_on_phone?: boolean; ai_titles_on_phone?: boolean; menu_bar_timer?: boolean
  side?: Settings['hudSide']; scale?: number; text_size?: Partial<Settings['text']>; immersive_ground?: number
  alarms?: { work?: string; rest?: string }
  impact?: { styles?: Partial<Record<(typeof MOMENTS)[number], string>>; every_screen?: boolean; words?: boolean }
  tips?: Partial<Settings['tips']>
  auto_switch?: Partial<Settings['autoSwitch']>
  eye_break?: { on?: boolean; when?: Settings['eyes']['when']; every_screen?: boolean; skipped?: Settings['eyes']['skipped']; force?: boolean; pause_video?: boolean; only_tells?: boolean }
  browser_triggers?: { on?: boolean; off_for_min?: number }
  hotkeys?: Partial<Record<HotkeyAction, string>>
  hotkeys_with_control?: Settings['controlToo']
}

export const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

// ---- As they stand ----

const two = (n: number) => String(n).padStart(2, '0')
const hhmm = (m: number) => `${two(Math.floor(m / 60))}:${two(m % 60)}`
export const weekOut = (hours: HoursWindow[][]) => Object.fromEntries(DAYS.map((d, i) => [d, (hours[i] ?? []).map((w) => `${hhmm(w.start)}-${hhmm(w.end)}`)]))
export const timerOut = (x: Partial<TimerSettings>) => ({ focus_min: x.focusMin, short_rest_min: x.shortRestMin, long_rest_min: x.longRestMin, long_rest_every: x.longRestEvery, auto_start_focus: x.autoStartFocus, auto_start_rest: x.autoStartRest })
export const choresOut = (x: Settings['chores']) => ({ on: x.on, pick: x.pick, keep_asking: x.keep })
/** A lead of its own and whether there is one apart, since a "never" is hard to say as a number. */
export const remindersOut = (x: Settings['reminders']) => ({
  on: x.on, events: x.eventMin !== null, event_min: x.eventMin ?? REMINDERS.eventMin!, due: x.dueMin !== null, due_min: x.dueMin ?? REMINDERS.dueMin!,
  morning: x.morningMin !== null, morning_at: hhmm(x.morningMin ?? REMINDERS.morningMin!), outside_events: x.outside, planned_sessions: x.plan, again_min: x.again ?? 0,
})
function remindersPatch(x: Settings['reminders'], p: NonNullable<AccountEdit['reminders']>): Settings['reminders'] {
  const lead = (on: boolean | undefined, min: number | undefined, is: number | null, usual: number | null) => (on === false ? null : min ?? (on ? is ?? usual : is))
  const at = p.morning_at === undefined ? undefined : /^(\d{1,2}):(\d{2})$/.exec(p.morning_at.trim())
  if (at === null || (at && (Number(at[1]) > 23 || Number(at[2]) > 59))) throw new ToolError('morning_at is a time of the day, such as 09:00')
  return {
    on: p.on ?? x.on, outside: p.outside_events ?? x.outside, plan: p.planned_sessions ?? x.plan, again: p.again_min === undefined ? x.again : p.again_min || null,
    eventMin: lead(p.events, p.event_min, x.eventMin, REMINDERS.eventMin), dueMin: lead(p.due, p.due_min, x.dueMin, REMINDERS.dueMin),
    morningMin: lead(p.morning, at ? Number(at[1]) * 60 + Number(at[2]) : undefined, x.morningMin, REMINDERS.morningMin),
  }
}
export function calendarOut(s: MayorlyState, x: Settings) {
  const c = x.calendar
  return {
    time_zone: c.tz || zoneOf(s), your_hours: weekOut(c.hours), work_hours: weekOut(c.work.hours), work_tasks: c.work.tasks, work_ledgers: c.work.ledgerIds.map((id) => ledgerOf(s, id)?.code).filter((v): v is string => !!v),
    us_holidays_off: c.work.usHolidays, week_begins: c.weekBegins, days_ahead: c.horizonDays, order: c.mode, plan_past_due: c.spill, plan_by_real_length: c.asTaken, session_min: c.sessionMin, session_max: c.sessionMax,
  }
}
export const clerkOut = (x: Settings['clerk']) => ({ may_start_ledgers: x.createLedgers, may_fold_ledgers: x.consolidate, min_confidence: x.minConfidence, instructions_settings: x.allow.settings, instructions_recipes: x.allow.recipes, fill_in: { on: x.fill, priority: x.fills.level, section: x.fills.section, tags: x.fills.tags, estimate: x.fills.estimate, steps: x.fills.steps } })
export const computerOut = (x: Settings) => ({
  sound: x.sound, gaming_mode: x.gaming, clock: x.clock, open_at_login: x.openAtLogin, run_when_closed: x.runWhenClosed, unused_plan_notice: x.unusedNotice, plan_bars: x.planBars, plans_on_phone: x.plansOnPhone, ai_titles_on_phone: x.titlesOnPhone, menu_bar_timer: x.trayTimer, side: x.hudSide, scale: x.hudScale, text_size: x.text, immersive_ground: x.immersive.ground,
  alarms: { work: x.alarms.work.tone, rest: x.alarms.rest.tone }, impact: { styles: x.impact.styles, every_screen: x.impact.everyScreen, words: x.impact.words }, tips: x.tips, auto_switch: x.autoSwitch,
  eye_break: { on: x.eyes.on, when: x.eyes.when, every_screen: x.eyes.everyScreen, skipped: x.eyes.skipped, force: x.eyes.force, pause_video: x.eyes.video, only_tells: x.eyes.tell }, browser_triggers: { on: !webAllOff(x) }, hotkeys: x.hotkeys, hotkeys_with_control: x.controlToo,
})

// ---- Changed ----

function weekIn(base: HoursWindow[][], given: Week): HoursWindow[][] {
  return DAYS.map((d, i) => given[d]?.map((w) => {
    const [start, end] = w.split('-').map((t) => {
      const [h, m] = t.split(':').map(Number)
      if (!Number.isFinite(h) || !Number.isFinite(m) || m > 59 || h * 60 + m > 1440) throw new ToolError(`"${w}" is not a time range. Use 09:00-17:00.`)
      return h * 60 + m
    })
    if (!(end > start)) throw new ToolError(`"${w}" ends before it starts. Split hours past midnight over two days.`)
    return { start, end }
  }) ?? base[i] ?? [])
}

/** The account's settings that were named, as Mayorly has them: whole groups, as settings/update takes them. `x`: what they are changed from. */
export function accountPatch(s: MayorlyState, x: Settings, p: AccountEdit): Partial<Settings> {
  const patch: Partial<Settings> = {}
  if (p.timer) {
    const t = p.timer
    Object.assign(patch, clean({ focusMin: t.focus_min, shortRestMin: t.short_rest_min, longRestMin: t.long_rest_min, longRestEvery: t.long_rest_every, autoStartFocus: t.auto_start_focus, autoStartRest: t.auto_start_rest }))
  }
  if (p.chores && Object.keys(clean(p.chores)).length) patch.chores = { ...x.chores, ...(clean({ on: p.chores.on, pick: p.chores.pick, keep: p.chores.keep_asking }) as Partial<Settings['chores']>) }
  if (p.reminders && Object.keys(clean(p.reminders)).length) patch.reminders = remindersPatch(x.reminders, clean(p.reminders))
  if (p.calendar && Object.keys(clean(p.calendar)).length) {
    const c = p.calendar
    if (c.time_zone !== undefined) {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: c.time_zone || 'nowhere' })
      } catch {
        throw new ToolError(`"${c.time_zone}" is not a time zone. Use an IANA name, such as America/Chicago.`)
      }
    }
    const next = mergeSettings<CalendarSettings>(x.calendar, clean({
      tz: c.time_zone, weekBegins: c.week_begins, horizonDays: c.days_ahead, mode: c.order, spill: c.plan_past_due, asTaken: c.plan_by_real_length, sessionMin: c.session_min, sessionMax: c.session_max,
      hours: c.your_hours && weekIn(x.calendar.hours, c.your_hours),
      work: clean({
        hours: c.work_hours && weekIn(x.calendar.work.hours, c.work_hours),
        tasks: c.work_tasks,
        usHolidays: c.us_holidays_off,
        ledgerIds: c.work_ledgers?.map((name) => {
          const l = findLedger(s, name)
          if (!l || l === 'tray') throw new ToolError(`No ledger is called "${name}". mayorly_list_ledgers lists them.`)
          return l.id
        }),
      }),
    }) as DeepPartial<CalendarSettings>)
    if (next.sessionMax < next.sessionMin) throw new ToolError(`session_max (${next.sessionMax}) is shorter than session_min (${next.sessionMin}).`)
    patch.calendar = next
  }
  if (p.clerk && Object.keys(clean(p.clerk)).length) {
    const c = p.clerk
    patch.clerk = mergeSettings<ClerkSettings>(x.clerk, clean({ createLedgers: c.may_start_ledgers, consolidate: c.may_fold_ledgers, minConfidence: c.min_confidence, allow: clean({ settings: c.instructions_settings, recipes: c.instructions_recipes }), fill: c.fill_in?.on, fills: clean({ level: c.fill_in?.priority, section: c.fill_in?.section, tags: c.fill_in?.tags, estimate: c.fill_in?.estimate, steps: c.fill_in?.steps }) }) as DeepPartial<ClerkSettings>)
  }
  if (p.keymap) patch.keymap = Object.fromEntries(Object.entries({ ...x.keymap, ...p.keymap }).filter(([, keys]) => keys.length > 0))
  if (p.hidden_market_ideas) patch.marketHidden = p.hidden_market_ideas
  if (p.flow_views) patch.views = cleanViews(p.flow_views)
  return patch
}

/** What was named of the settings a computer keeps to itself, and nothing beside it. */
export function computerPatch(c: ComputerEdit, now: number): DeepPartial<Settings> {
  const web = c.browser_triggers
  return clean({
    sound: c.sound, gaming: c.gaming_mode, clock: c.clock, openAtLogin: c.open_at_login, runWhenClosed: c.run_when_closed, unusedNotice: c.unused_plan_notice, planBars: c.plan_bars, plansOnPhone: c.plans_on_phone, titlesOnPhone: c.ai_titles_on_phone, trayTimer: c.menu_bar_timer, hudSide: c.side, hudScale: c.scale, text: c.text_size,
    immersive: c.immersive_ground === undefined ? undefined : { ground: c.immersive_ground },
    alarms: c.alarms && clean({ work: c.alarms.work && { tone: c.alarms.work }, rest: c.alarms.rest && { tone: c.alarms.rest } }),
    impact: c.impact && clean({ styles: c.impact.styles, everyScreen: c.impact.every_screen, words: c.impact.words }),
    tips: c.tips, autoSwitch: c.auto_switch, hotkeys: c.hotkeys, controlToo: c.hotkeys_with_control,
    // Force mode with the break itself off would be nothing: asked for, it turns that on, as its box does. And one that only tells forces nothing.
    eyes: c.eye_break && clean({ tell: c.eye_break.only_tells ?? (c.eye_break.force ? false : undefined), on: c.eye_break.on ?? (c.eye_break.force || undefined), when: c.eye_break.when, everyScreen: c.eye_break.every_screen, skipped: c.eye_break.skipped, force: c.eye_break.force, video: c.eye_break.pause_video }),
    webOff: web && (web.on !== undefined || web.off_for_min !== undefined) ? webSet({} as Settings['webOff'], web.on === true ? 0 : webUntil(web.off_for_min ?? null, now)) : undefined,
  }) as DeepPartial<Settings>
}

// ---- What each may be ----

/** One setting: on or off, a range of numbers, one of these words, a week of hours, a list of names, a key, or text. */
export type Field = 'on' | 'week' | 'names' | 'key' | 'text' | readonly [number, number] | readonly string[]
export interface Form { [name: string]: Field | Form }
const SIZE = [0.8, 1.6] as const
const TONES = ALARM_TONES.map((t) => t.id)
const ALLOW = ['auto', 'ask', 'never'] as const
const each = <K extends string, const V>(keys: readonly K[], v: V) => Object.fromEntries(keys.map((k) => [k, v])) as Record<K, V>

/** The same as the connector's tool takes (server/src/connector/settings.test.ts holds the two together). */
export const SETTINGS_FORM = {
  timer: { focus_min: [1, 180], short_rest_min: [0, 60], long_rest_min: [0, 120], long_rest_every: [1, 12], auto_start_focus: 'on', auto_start_rest: 'on' },
  chores: { on: 'on', pick: ['order', 'random', 'choose'], keep_asking: 'on' },
  reminders: { on: 'on', events: 'on', event_min: [0, 10_080], due: 'on', due_min: [0, 10_080], morning: 'on', morning_at: 'text', outside_events: 'on', planned_sessions: 'on', again_min: [0, 60] },
  calendar: { time_zone: 'text', your_hours: 'week', work_hours: 'week', work_tasks: ['around', 'inside', 'off'], work_ledgers: 'names', us_holidays_off: 'on', week_begins: ['system', 'sunday', 'monday', 'saturday'], days_ahead: [1, 28], order: ['done', 'rotate'], plan_past_due: 'on', plan_by_real_length: 'on', session_min: [5, 480], session_max: [5, 480] },
  clerk: { may_start_ledgers: 'on', may_fold_ledgers: 'on', min_confidence: [0.5, 0.99], instructions_settings: ALLOW, instructions_recipes: ALLOW, fill_in: each(['on', 'priority', 'section', 'tags', 'estimate', 'steps'], 'on') },
  computer: {
    sound: 'on', gaming_mode: 'on', clock: ['system', '12', '24'], open_at_login: 'on', run_when_closed: 'on', unused_plan_notice: 'on', plan_bars: 'on', plans_on_phone: 'on', ai_titles_on_phone: 'on', menu_bar_timer: 'on', side: ['left', 'right'], scale: [0.7, 1.6], text_size: { pet: SIZE, deck: SIZE, plus: SIZE }, immersive_ground: [0, 1],
    alarms: { work: TONES, rest: TONES }, impact: { styles: each(MOMENTS, IMPACTS), every_screen: 'on', words: 'on' }, tips: { on: 'on', force: 'on', echo: 'on', letters: 'on', rows: ['keys', 'always', 'off'], digits: ['tabs', 'rows'] },
    auto_switch: each(['aiPrompt', 'streamDeath', 'streamAd', 'streamOpen', 'streamMute', 'leaguePlay', 'bg3Loading'], 'on'),
    eye_break: { on: 'on', when: ['focus', 'always'], every_screen: 'on', skipped: ['full', 'part', 'never'], force: 'on', pause_video: 'on', only_tells: 'on' },
    browser_triggers: { on: 'on', off_for_min: [1, 1440] },
    hotkeys: each(HOTKEY_NAMES, 'key'), hotkeys_with_control: ['guarded', 'always', 'never'],
  },
} as const satisfies Form

/** An Electron accelerator with at least one modifier; '' is no key. */
export const ACCELERATOR = /^$|^((Ctrl|Alt|Shift|Super|Cmd|CmdOrCtrl)\+)+([A-Z0-9]|F\d{1,2}|[.,;'/\\[\]`=-]|Space|Tab|Up|Down|Left|Right)$/i
