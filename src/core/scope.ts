import type { DeepPartial, DeskDevice, Here, MayorlyState, Settings, TimerSettings } from './model'
import type { Action } from './reducer'
import { sameValue } from './same'

// Where a setting's value comes from (MAYOR-79). Universal: the account's, the same on every device. This device: a
// value of its own here, which no other device hears of. A person turns each one round, on each device by itself.
//
// `settings` is always what holds on this device, so nothing that reads a setting asks where it is from. What a
// device keeps to itself about them is `here`, which never leaves it. The account's value of a setting that is
// universal from the start is in the document's own `settings`, as it always was; of one that starts as a device's
// own it is in `common`, from the day somebody made it universal.

export type Scope = 'universal' | 'device'

/** Settings that start as the machine's own: a sync never overwrites them, unless they were made universal. */
export const DEVICE_SETTINGS = ['hotkeys', 'ownKeys', 'hudSide', 'hudScale', 'openAtLogin', 'sound', 'impact', 'tips', 'alarms', 'trayTimer', 'text', 'gaming', 'autoSwitch', 'immersive', 'ledgerView', 'birthdays', 'eyes', 'runWhenClosed', 'voice', 'controlToo', 'webOff', 'setOn', 'unusedNotice', 'planBars', 'plansOnPhone', 'titlesOnPhone', 'crashReports', 'team', 'clock'] as const

/**
 * Those of them that are younger than some of the apps still in use. An app from before one does not know whose it
 * is: it takes another device's by sync, and its update would find it on. So each is kept with the device it was set
 * on (`setOn`), and what a launch finds of another device's goes back to how it starts (ownSettings in the reducer).
 */
export const YOUNG_SETTINGS = ['eyes', 'runWhenClosed', 'voice', 'controlToo', 'webOff', 'unusedNotice', 'planBars', 'plansOnPhone', 'titlesOnPhone', 'crashReports', 'team', 'ownKeys', 'clock'] as const satisfies readonly (keyof Settings)[]

/**
 * Every setting that can be turned round, and what it is until somebody does; a dot reaches into a group. Not here,
 * and always the same everywhere: the calendar (one plan for all of a person's devices) and the market's ideas put
 * away. Always a device's own: which side the pet sits on, gaming mode, the browser's triggers off for a while, how the phone lists the ledgers, whether
 * a report goes out when Mayorly breaks, since a yes is for the computer it was said at, and voice, since made universal
 * it would turn on the microphone of a computer nobody is at.
 */
export const SCOPES = {
  focusMin: 'universal', shortRestMin: 'universal', longRestMin: 'universal', longRestEvery: 'universal',
  autoStartFocus: 'universal', autoStartRest: 'universal', chores: 'universal', reminders: 'universal', keymap: 'universal',
  'clerk.allow': 'universal', 'clerk.createLedgers': 'universal', 'clerk.consolidate': 'universal', 'clerk.minConfidence': 'universal', 'clerk.fill': 'universal', 'clerk.fills': 'universal',
  sound: 'device', impact: 'device', alarms: 'device', 'eyes.on': 'device', 'eyes.when': 'device', 'eyes.everyScreen': 'device', 'eyes.skipped': 'device', 'eyes.force': 'device', 'eyes.video': 'device', 'eyes.tell': 'device', runWhenClosed: 'device', unusedNotice: 'device', planBars: 'device', plansOnPhone: 'device', titlesOnPhone: 'device', team: 'device',
  'autoSwitch.aiPrompt': 'device', 'autoSwitch.streamDeath': 'device', 'autoSwitch.streamMute': 'device', 'autoSwitch.streamOpen': 'device',
  'autoSwitch.streamAd': 'device', 'autoSwitch.leaguePlay': 'device', 'autoSwitch.bg3Loading': 'device',
  hudScale: 'device', text: 'device', immersive: 'device', openAtLogin: 'device', trayTimer: 'device',
  clock: 'device', tips: 'device', hotkeys: 'device', ownKeys: 'device', controlToo: 'device', birthdays: 'device',
} as const satisfies Record<string, Scope>
export type ScopedKey = keyof typeof SCOPES
const SCOPED = Object.keys(SCOPES) as ScopedKey[]

/** The setting a key is in: `eyes` of `eyes.on`. */
export const groupOf = (key: ScopedKey) => key.split('.', 1)[0] as keyof Settings
type Group = Record<string, unknown>
export const isGroup = (v: unknown): v is Group => !!v && typeof v === 'object' && !Array.isArray(v)

export function settingOf(settings: Settings, key: ScopedKey): unknown {
  const [group, field] = key.split('.') as [keyof Settings, string?]
  return field ? (settings[group] as unknown as Group)[field] : settings[group]
}

export function withSetting(settings: Settings, key: ScopedKey, value: unknown): Settings {
  const [group, field] = key.split('.') as [keyof Settings, string?]
  return { ...settings, [group]: field ? { ...(settings[group] as unknown as Group), [field]: value } : value }
}

/** What a save says this device keeps to itself, of the settings there are. */
export function cleanHere(raw: Partial<Here> | undefined): { here: Here | undefined } {
  if (!isGroup(raw) || !Array.isArray(raw.kept)) return { here: undefined }
  const known = (x: unknown) => Object.fromEntries(Object.entries(isGroup(x) ? x : {}).filter(([k, v]) => k in SCOPES && v !== undefined))
  return { here: { kept: raw.kept.filter((k) => k in SCOPES), account: known(raw.account), own: known(raw.own) } }
}

/** Whether this device has a setting from the account, or keeps its own. */
export const scopeOf = (s: MayorlyState, key: ScopedKey): Scope =>
  s.here?.kept.includes(key) ? 'device' : SCOPES[key] === 'universal' || (!!s.common && key in s.common) ? 'universal' : 'device'

/** The settings as the account has them, without what this device keeps to itself. */
export function accountSettings({ settings, here }: Pick<MayorlyState, 'settings'> & { here?: Here }): Settings {
  return here ? (Object.keys(here.account) as ScopedKey[]).reduce((x, key) => withSetting(x, key, here.account[key]), settings) : settings
}

/** The state as the account has it: what is sent, compared and exported. What this device keeps to itself is not in it. */
export function accountCopy(s: MayorlyState): MayorlyState {
  if (!s.here) return s
  const { here: _, ...rest } = s
  return { ...rest, settings: accountSettings(s) }
}

/** The account's value of a setting that starts as a device's own, over what is here: another version may know fewer of its fields, or keep something else under its name. */
const commonOver = (mine: unknown, common: unknown) => (isGroup(mine) && isGroup(common) ? { ...mine, ...common } : typeof mine === typeof common ? common : mine)

/** The settings as every device has them that does not keep its own: a document's, for whoever reads it and is no device. */
export function commonSettings(s: MayorlyState): Settings {
  const common = s.common ?? {}
  return (Object.keys(common) as ScopedKey[]).filter((k) => k in SCOPES).reduce((x, key) => withSetting(x, key, commonOver(settingOf(x, key), common[key])), accountSettings(s))
}

/** A document just taken in, with this device's own settings back in it. `was`: its copy before. */
export function settleHere(next: MayorlyState, was: MayorlyState): MayorlyState {
  const kept = was.here?.kept ?? []
  const here: Here = { kept, account: {}, own: { ...was.here?.own } }
  let settings: Settings = { ...next.settings, ...Object.fromEntries(DEVICE_SETTINGS.map((k) => [k, was.settings[k]])) }
  for (const key of SCOPED) {
    const mine = settingOf(was.settings, key)
    if (SCOPES[key] === 'universal') {
      if (!kept.includes(key)) continue
      here.account[key] = settingOf(next.settings, key)
      settings = withSetting(settings, key, mine)
    } else if (next.common && key in next.common && !kept.includes(key)) {
      // Made universal since: what this device had is remembered, for the day it is its own again.
      if (!was.common || !(key in was.common)) here.own[key] = mine
      settings = withSetting(settings, key, commonOver(mine, next.common[key]))
    } else if (was.common && key in was.common && !kept.includes(key) && key in here.own) {
      // Whoever made it universal took that back at once: this device has again what it had.
      settings = withSetting(settings, key, here.own[key])
      delete here.own[key]
    }
  }
  return withHere({ ...next, settings }, here)
}

/**
 * A launch. One made universal while an app from before all this ran here holds here from now on: that app carried the
 * account's value along unread. What this device had is remembered, as if it had heard of it now.
 */
export function joined(s: MayorlyState): MayorlyState {
  const { common, settings } = s
  if (!common) return s
  const here: Here = { kept: s.here?.kept ?? [], account: s.here?.account ?? {}, own: { ...s.here?.own } }
  let next = settings
  for (const key of SCOPED) {
    if (SCOPES[key] !== 'device' || !(key in common) || here.kept.includes(key)) continue
    const mine = settingOf(settings, key)
    const theirs = commonOver(mine, common[key])
    if (sameValue(mine, theirs)) continue
    if (!(key in here.own)) here.own[key] = mine
    next = withSetting(next, key, theirs)
  }
  return next === settings ? s : withHere({ ...s, settings: next }, here)
}

/** What somebody asks to change, but for the settings `not` names. */
export function patchWithout(patch: DeepPartial<Settings>, not: (key: ScopedKey) => boolean): DeepPartial<Settings> {
  const rest = structuredClone(patch) as Group
  for (const key of SCOPED) {
    if (!not(key)) continue
    const [group, field] = key.split('.')
    const at = rest[group]
    if (!field) delete rest[group]
    else if (isGroup(at)) {
      delete at[field]
      if (!Object.keys(at).length) delete rest[group]
    }
  }
  return rest as DeepPartial<Settings>
}

/** Of what an agent asks a device to change, what this one keeps to itself: a setting it has from the account is changed there, for every device. */
export const ownPart = (s: MayorlyState, patch: DeepPartial<Settings>) => patchWithout(patch, (key) => scopeOf(s, key) === 'universal')

function withHere(s: MayorlyState, here: Here): MayorlyState {
  const { here: _, ...rest } = s
  return here.kept.length || Object.keys(here.own).length ? { ...rest, here } : rest
}

/**
 * One turned round. To This device: it goes on as it is, or as it was here the last time. To Universal: this device
 * joins the others, so the account's value holds here and nothing changes for them; one the account has no value of
 * yet starts with this device's, and every device that does not keep its own takes it.
 *
 * `back`: it was changed here just now, for this device alone as it turns out, so the account gets back what it had,
 * or none without `to` (shared/lately.ts).
 */
export function rescoped(s: MayorlyState, key: ScopedKey, scope: Scope, back?: { to?: unknown }): MayorlyState {
  if (!(key in SCOPES) || scopeOf(s, key) === scope) return s
  const { kept, account, own } = s.here ?? { kept: [], account: {}, own: {} }
  const now = settingOf(s.settings, key)
  const without = <T extends object>(x: T) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== key)) as T
  if (scope === 'device') {
    const theirs = back && 'to' in back ? back.to : now
    const here: Here = { kept: [...kept, key], account: SCOPES[key] === 'universal' ? { ...account, [key]: theirs } : account, own: without(own) }
    if (!back) return withHere({ ...s, settings: key in own ? withSetting(s.settings, key, own[key]) : s.settings }, here)
    if (SCOPES[key] === 'universal') return withHere(s, here)
    const common = { ...without(s.common ?? {}), ...('to' in back ? { [key]: back.to } : {}) }
    return withHere({ ...s, common: Object.keys(common).length ? common : undefined }, { ...here, kept: 'to' in back ? here.kept : kept })
  }
  const here: Here = { kept: kept.filter((k) => k !== key), account: without(account), own: { ...own, [key]: now } }
  if (key in account) return withHere({ ...s, settings: withSetting(s.settings, key, account[key]) }, here)
  if (s.common && key in s.common) return withHere({ ...s, settings: withSetting(s.settings, key, commonOver(now, s.common[key])) }, here)
  return withHere({ ...s, common: { ...s.common, [key]: now } }, here)
}

/** A change made here to a setting the account has for all, where that value is in `common`, said there too. `was`: the settings before it. */
export function sayCommon(s: MayorlyState, was: Settings): MayorlyState {
  const news = SCOPED.filter((key) => SCOPES[key] === 'device' && scopeOf(s, key) === 'universal' && !sameValue(settingOf(was, key), settingOf(s.settings, key)))
  return news.length ? { ...s, common: { ...s.common, ...Object.fromEntries(news.map((key) => [key, settingOf(s.settings, key)])) } } : s
}

/** A setting changed here for all: what this device once had of its own is not what it goes back to. `was`: the settings before it. */
export function forgetOwn(s: MayorlyState, was: Settings): MayorlyState {
  if (!s.here) return s
  const own = Object.entries(s.here.own).filter(([k]) => scopeOf(s, k as ScopedKey) === 'device' || sameValue(settingOf(was, k as ScopedKey), settingOf(s.settings, k as ScopedKey)))
  return own.length === Object.keys(s.here.own).length ? s : withHere(s, { ...s.here, own: Object.fromEntries(own) })
}

// ---- The desk's ----

/** The settings the desk runs by. */
const TIMERS = ['focusMin', 'shortRestMin', 'longRestMin', 'longRestEvery', 'autoStartFocus', 'autoStartRest', 'chores'] as const satisfies readonly (keyof TimerSettings)[]

/** Those of them this device keeps to itself. They go with its claim: whoever works out what its desk did needs them. */
export function ownTimers(s: MayorlyState): Partial<TimerSettings> | undefined {
  const own = TIMERS.filter((k) => s.here?.kept.includes(k)).map((k) => [k, s.settings[k]])
  return own.length ? Object.fromEntries(own) : undefined
}

/** What this desk runs by: the account's settings, and what the device running it keeps to itself. Not what this one keeps, when the desk is another's. */
export const timersOf = (s: MayorlyState): TimerSettings => (s.desk.device ? { ...accountSettings(s), ...s.desk.device.own } : s.settings)

/** What a device's claim says of what it keeps to itself. */
type Says = Pick<DeskDevice, 'own' | 'keeps'>
export function ownSays(s: MayorlyState): Says {
  const own = ownTimers(s)
  const keeps = s.here?.kept.filter((k) => SCOPES[k] === 'device')
  return { ...(own ? { own } : {}), ...(keeps?.length ? { keeps } : {}) }
}

/** Of the settings made the same on every device, those the device that runs the desk keeps to itself, when it is this one. */
export const keptBy = (s: MayorlyState, device: string | null): ScopedKey[] => {
  const d = s.desk.device
  return d && d.id === device && Array.isArray(d.keeps) ? d.keeps : []
}

/** A desk this device runs, going by what the device keeps to itself now. */
export function withOwn(s: MayorlyState, device: string): MayorlyState {
  const d = s.desk.device
  // An agent acts for the device on a copy that does not say what the device keeps: what its desk last said stands.
  if (!d || d.id !== device || (d.asked && !s.here)) return s
  const says = ownSays(s)
  if (sameValue(d.own, says.own) && sameValue(d.keeps, says.keeps)) return s
  const { own: _own, keeps: _keeps, ...rest } = d
  return { ...s, desk: { ...s.desk, device: { ...rest, ...says } } }
}

/** Only about this device's own settings: it says nothing about who is at the desk. */
export function isDeviceOnly(a: Action, s: MayorlyState): boolean {
  if (a.type === 'settings/scope') return true
  if (a.type !== 'settings/update') return false
  const after = { ...s.settings, ...a.patch }
  return Object.keys(a.patch).every((k) => {
    const keys = SCOPED.filter((key) => key.split('.')[0] === k)
    return keys.length ? keys.every((key) => scopeOf(s, key) === 'device' || sameValue(settingOf(s.settings, key), settingOf(after, key))) : (DEVICE_SETTINGS as readonly string[]).includes(k)
  })
}
