import { dayTime } from '../core/format'
import type { AutoSwitchRules, Settings, WebOff, WebTrigger } from '../core/index'
import type { AgentApp } from './aiswitch'

// The triggers that come from a browser, turned off for a while or until you turn them on again (MAYOR-106): from the
// extension's popup, Settings, a shortcut or your voice. Beside the rules themselves, which stay as they are set and so
// come back by themselves. `webOff` says of each until when; the shell takes out what has run out (webOver), so whoever
// asks whether one goes needs no clock. Pure.

/** Off until somebody turns it on again: the last moment there is, which JSON keeps as it is. */
export const WEB_FOREVER = 8_640_000_000_000_000

export const WEB_TRIGGERS: readonly { id: WebTrigger; rule: keyof AutoSwitchRules; name: string }[] = [
  { id: 'ai', rule: 'aiPrompt', name: 'You prompt an AI in the browser' },
  { id: 'streamDeath', rule: 'streamDeath', name: 'The streamer dies' },
  { id: 'streamAd', rule: 'streamAd', name: 'The stream plays an ad' },
  { id: 'streamOpen', rule: 'streamOpen', name: 'You bring a live stream to the front' },
  { id: 'streamMute', rule: 'streamMute', name: 'Mute the streams you leave' },
]
const RULE = Object.fromEntries(WEB_TRIGGERS.map((t) => [t.id, t.rule])) as Record<WebTrigger, keyof AutoSwitchRules>
/** The one a rule's row in Settings has beside it. */
export const webOf = (rule: keyof AutoSwitchRules): WebTrigger | null => WEB_TRIGGERS.find((t) => t.rule === rule)?.id ?? null

/** Where a prompt was typed into a page: those the browser's switch stops. The apps' and the hooks' go on. */
export const inBrowser = (app: AgentApp): boolean => app.endsWith('-web') || app === 'browser' || app === 'aside'

type Rules = Pick<Settings, 'autoSwitch' | 'webOff'>

/** Whether a trigger goes: its rule is on, and nobody has it off for now. */
export const webOn = (s: Rules, id: WebTrigger): boolean => s.autoSwitch[RULE[id]] && !s.webOff[id]

/** Every one that would go is off for now: what the shortcut turns on again, and the toolbar button says OFF for. */
export function webAllOff(s: Rules): boolean {
  const theirs = WEB_TRIGGERS.filter((t) => s.autoSwitch[t.rule])
  return theirs.length > 0 && theirs.every((t) => s.webOff[t.id])
}

/** Some of them, or all with no `ids`, off until then; `until` 0 turns them on. */
export function webSet(off: WebOff, until: number, ids: readonly WebTrigger[] = WEB_TRIGGERS.map((t) => t.id)): WebOff {
  return { ...off, ...Object.fromEntries(ids.map((id) => [id, until])) }
}

/** What has run out, taken out; null when nothing has. */
export function webOver(off: WebOff, now: number): WebOff | null {
  const over = WEB_TRIGGERS.filter((t) => off[t.id] && off[t.id] <= now)
  return over.length ? webSet(off, 0, over.map((t) => t.id)) : null
}

/** The next moment one runs out; null when none does by itself. */
export function webNext(off: WebOff): number | null {
  const at = WEB_TRIGGERS.map((t) => off[t.id]).filter((x) => x && x < WEB_FOREVER)
  return at.length ? Math.min(...at) : null
}

/** Until when, in words: "until 3:40 PM", "until tomorrow at 9:10 AM", "until you turn it on". */
export function untilText(until: number, now: number, it: 'it' | 'them' = 'it'): string {
  if (until >= WEB_FOREVER) return `until you turn ${it} on`
  const at = new Date(until)
  const time = dayTime(at.getHours() * 60 + at.getMinutes(), true)
  return at.toDateString() === new Date(now).toDateString() ? `until ${time}` : `until ${at.toLocaleDateString('en-US', { weekday: 'long' })} at ${time}`
}

/** How long, as the popup and Settings offer it; null is until it is turned on again. */
export const WEB_FOR: readonly { min: number | null; name: string }[] = [
  { min: 15, name: '15 min' },
  { min: 60, name: '1 hour' },
  { min: 180, name: '3 hours' },
  { min: null, name: 'Until I turn it on' },
]
export const webUntil = (min: number | null, now: number) => (min === null ? WEB_FOREVER : now + min * 60_000)

/** What the extension's popup shows. `on`: the trigger goes. `until`: when it comes back by itself, in words; null for one whose rule is off. */
export interface WebView {
  off: boolean
  /** The shortcut that turns them all off and on, as it is written here; '' for none. */
  key: string
  triggers: { id: WebTrigger; name: string; on: boolean; says: string | null }[]
}
export function webView(s: Rules, now: number, key: string): WebView {
  return {
    off: webAllOff(s),
    key,
    triggers: WEB_TRIGGERS.map((t) => ({
      id: t.id, name: t.name, on: webOn(s, t.id),
      says: s.webOff[t.id] && s.autoSwitch[t.rule] ? `Off ${untilText(s.webOff[t.id], now)}` : s.autoSwitch[t.rule] ? null : 'Off in Settings',
    })),
  }
}

/**
 * What the popup asks: one trigger (`id`) or all of them, `on` or off, and off for how many minutes (`min`; none is until
 * it is turned on again). One whose rule is off in Settings and is turned on here has its rule turned on: that is what
 * was asked. Null for what is no such ask, as opening the popup is.
 */
export function webAsked(s: Rules, raw: unknown, now: number): Partial<Rules> | null {
  const m = (raw && typeof raw === 'object' ? raw : {}) as { id?: unknown; on?: unknown; min?: unknown }
  if (typeof m.on !== 'boolean') return null
  const one = WEB_TRIGGERS.find((t) => t.id === m.id)
  if (m.id !== undefined && !one) return null
  const min = typeof m.min === 'number' && Number.isFinite(m.min) && m.min > 0 ? Math.min(m.min, 7 * 24 * 60) : null
  const webOff = webSet(s.webOff, m.on ? 0 : webUntil(min, now), one && [one.id])
  return m.on && one && !s.autoSwitch[one.rule] ? { webOff, autoSwitch: { ...s.autoSwitch, [one.rule]: true } } : { webOff }
}

/** The shortcut: all of them off until it is pressed again, or on. */
export function webToggled(s: Rules): { webOff: WebOff; off: boolean } {
  const off = !webAllOff(s)
  return { webOff: webSet(s.webOff, off ? WEB_FOREVER : 0), off }
}
