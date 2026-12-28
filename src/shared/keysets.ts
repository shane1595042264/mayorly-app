import { DEFAULT_HOTKEYS, type HotkeyAction } from '@core/index'
import { acceleratorHere, comboOf } from './accelerator'

// Whole sets of global shortcuts to pick from (Keymap, at its top). Option and a letter is quick under the hand, and is
// also how a Mac types the letters its keyboard has no key for: with today's keys nobody types ń on a Polish keyboard
// while Mayorly runs. So there are three sets: today's, one that no Mac types anything with, and the few one needs.
// Pure: what each set has on each system, what it takes from whom, and what taking one on would change.

export type Hotkeys = Record<HotkeyAction, string>
export type KeySetId = 'option' | 'control' | 'few'

const none = (): Hotkeys => Object.fromEntries(Object.keys(DEFAULT_HOTKEYS).map((a) => [a, ''])) as Hotkeys

/** Control beside every Option of today's, on the same letters: Control+Option types nothing on any Mac. */
const CONTROL_MAC = Object.fromEntries(Object.entries(DEFAULT_HOTKEYS).map(([a, k]) => [a, /^Alt\+/.test(k) ? `Ctrl+${k}` : k])) as Hotkeys

/**
 * On a PC Ctrl+Alt is AltGr, which types the third sign of a key. These twelve letters have none on a German, Polish,
 * French, Spanish, Italian, Portuguese, Nordic, Turkish or British keyboard; each stands twice, the second time with
 * Shift. Where a letter could be kept or be the first of its word it is, for the hand that knows today's.
 */
const CONTROL_PC: Hotkeys = {
  ...none(),
  plus: 'Ctrl+Alt+W', // swap
  capture: 'Ctrl+Alt+J', // jot
  // The twelve letters are all taken twice: beside the two of the tips.
  grab: 'Ctrl+Alt+Shift+.',
  find: 'Ctrl+Alt+F',
  palette: 'Ctrl+Alt+K',
  undo: 'Ctrl+Alt+Y',
  deck: 'Ctrl+Alt+D',
  pause: 'Ctrl+Alt+P',
  skipRest: 'Ctrl+Alt+R',
  hide: 'Ctrl+Alt+H',
  switch: 'Ctrl+Alt+B', // back
  clear: 'Ctrl+Alt+V', // a tick
  move: 'Ctrl+Alt+G',
  ask: 'Ctrl+Alt+Shift+K',
  chore: 'Ctrl+Alt+Shift+J', // a job
  drawer: 'Ctrl+Alt+Shift+R',
  schedule: 'Ctrl+Alt+Shift+D', // the day
  scheduled: 'Ctrl+Alt+Shift+B', // its block
  gaming: 'Ctrl+Alt+Shift+G',
  switchLog: 'Ctrl+Alt+Shift+H',
  immersive: 'Ctrl+Alt+Shift+F', // full screen
  tipsForce: 'Ctrl+Alt+.',
  tips: 'Ctrl+Alt+,',
  voiceTalk: 'Ctrl+Alt+Shift+V',
  webOff: 'Ctrl+Alt+Shift+W',
  eyes: 'Ctrl+Alt+Shift+Y',
  ruleAiPrompt: 'Ctrl+Alt+Shift+P',
}

/**
 * Five keys, none of which types a letter on the keyboards below. J is for jot: Option+N is Polish ń, and the way to ñ on
 * most Macs. Gaming mode keeps its own, since every other key is off in it: with none there would be no way back.
 */
const FEW: Hotkeys = { ...none(), palette: 'Alt+K', capture: 'Alt+J', deck: 'Alt+M', pause: 'Alt+P', gaming: DEFAULT_HOTKEYS.gaming }

export interface KeySet {
  id: KeySetId
  title: string
  /** What it is for, in a line. */
  says: string
  keys: Hotkeys
}

/** The sets as the system it is on has them, today's first. */
export function keySets(mac: boolean): KeySet[] {
  const alt = mac ? 'Option' : 'Alt'
  return [
    { id: 'option', title: `${alt} and a letter`, keys: { ...DEFAULT_HOTKEYS }, says: mac ? 'What Mayorly comes with, the quickest under the hand. While it runs, these letters type nothing else with Option.' : 'What Mayorly comes with, the quickest under the hand. A menu another app opens with one of these letters stays shut while it runs.' },
    { id: 'control', title: mac ? 'Control, Option and a letter' : 'Ctrl, Alt and a letter', keys: { ...(mac ? CONTROL_MAC : CONTROL_PC) }, says: mac ? 'The same letters with Control held as well, so every letter types again. Rectangle, Magnet and VoiceOver use some of these themselves.' : 'Letters no German, Polish, French, Spanish, Italian, Nordic, Turkish or British keyboard types with AltGr.' },
    { id: 'few', title: 'Only the essentials', keys: { ...FEW }, says: `Capture, the deck, start or pause, gaming mode, and the box with everything else in it (${alt}+K). Any line there can be given a key of its own.` },
  ]
}

// ---- What a keyboard types with them ----

/** A keyboard, and what its letters type with Option on a Mac or AltGr (Ctrl+Alt) on a PC. `shift`: the same with Shift, as the capital. */
interface Layout { name: string; types: Record<string, string>; shift?: boolean }

// Only what is known for sure, and only what somebody writes with: Option types a sign on nearly every key of a Mac.
const MAC: Layout[] = [
  { name: 'US and British', types: { N: 'ñ', E: 'é', I: 'î', U: 'ü', C: 'ç', O: 'ø', S: 'ß', A: 'å', Q: 'œ' } },
  { name: 'Polish', types: { A: 'ą', C: 'ć', E: 'ę', L: 'ł', N: 'ń', O: 'ó', S: 'ś', X: 'ź', Z: 'ż' }, shift: true },
  { name: 'German', types: { L: '@', E: '€', N: 'ñ' } },
  { name: 'French', types: { A: 'æ', E: 'ê', N: 'ñ', O: 'œ' } },
]
const PC: Layout[] = [
  { name: 'Polish', types: { A: 'ą', C: 'ć', E: 'ę', L: 'ł', N: 'ń', O: 'ó', S: 'ś', U: '€', X: 'ź', Z: 'ż' }, shift: true },
  { name: 'German', types: { Q: '@', E: '€', M: 'µ' } },
  { name: 'French, Spanish, Italian and Portuguese', types: { E: '€' } },
  { name: 'Nordic', types: { E: '€', M: 'µ' } },
  { name: 'British', types: { A: 'á', E: 'é', I: 'í', O: 'ó', U: 'ú' }, shift: true },
  { name: 'Turkish', types: { Q: '@', E: '€', T: '₺', A: 'æ', S: 'ß' } },
  { name: 'Czech, Slovak, Hungarian and Croatian', types: { Q: '\\', W: '|', E: '€', F: '[', G: ']', B: '{', N: '}', V: '@', K: 'ł', L: 'Ł', S: 'đ', D: 'Đ' } },
  { name: 'US International', types: { A: 'á', C: '©', D: 'ð', E: 'é', I: 'í', L: 'ø', M: 'µ', N: 'ñ', O: 'ó', P: 'ö', Q: 'ä', R: '®', S: 'ß', T: 'þ', U: 'ú', W: 'å', Y: 'ü', Z: 'æ' }, shift: true },
]

export interface Loss { name: string; keys: { key: string; types: string }[] }

/** Whose keyboard could not type what while these shortcuts are held, keyboard by keyboard; none, and it is not there. */
export function lossesOf(keys: Hotkeys, mac: boolean): Loss[] {
  const typed = new Map<string, string>()
  for (const k of Object.values(keys)) {
    const m = /^(?:(ctrl)\+)?alt\+(?:(shift)\+)?([a-z])$/i.exec(comboOf(acceleratorHere(k, mac)))
    // On a Mac Option alone types, on a PC Ctrl and Alt together: the others are only a shortcut there.
    if (m && !!m[1] !== mac) typed.set(`${m[2] ? 'Shift+' : ''}${m[3].toUpperCase()}`, k)
  }
  return (mac ? MAC : PC).flatMap(({ name, types, shift }) => {
    const lost = Object.entries(types).flatMap(([letter, t]) => [
      ...(typed.has(letter) ? [{ key: typed.get(letter)!, types: t }] : []),
      ...(shift && typed.has(`Shift+${letter}`) && t.toUpperCase() !== t ? [{ key: typed.get(`Shift+${letter}`)!, types: t.toUpperCase() }] : []),
    ])
    return lost.length ? [{ name, keys: lost }] : []
  })
}

// ---- Taking one on ----

const ACTIONS = Object.keys(DEFAULT_HOTKEYS) as HotkeyAction[]
const same = (a: string, b: string) => (a && b ? comboOf(a) === comboOf(b) : a === b)

/** The set somebody is on: the one most of their keys are of, today's where it is even. */
export function setOf(keys: Hotkeys, mac: boolean): KeySet {
  const like = (x: KeySet) => ACTIONS.filter((a) => same(keys[a], x.keys[a])).length
  return keySets(mac).reduce((best, x) => (like(x) > like(best) ? x : best))
}

export interface SetChange { action: HotkeyAction; from: string; to: string }
export interface SetPlan {
  /** The shortcuts as they would be. */
  next: Hotkeys
  /** What is another key than now, or none. */
  changes: SetChange[]
  /** What the person set by hand, which stays as it is; with `all` none of it does, and it is among the changes. */
  own: { action: HotkeyAction; key: string }[]
  /** What could not have the set's key, since something of the person's has it: a shortcut, or a line of theirs by its title. */
  without: { action: HotkeyAction; key: string; by: HotkeyAction | { title: string } }[]
}

/**
 * What taking a set on comes to. A shortcut the person set by hand, or took away, stays unless they say `all`; and no key
 * is given twice: one that something of theirs has (`others`: a key of its own on a line of Do anything, a recipe) is not
 * the set's to give, and what should have had it keeps the key it has now, where that is free.
 */
export function planSet(now: Hotkeys, id: KeySetId, mac: boolean, { all = false, others = [] }: { all?: boolean; others?: { key: string; title: string }[] } = {}): SetPlan {
  const set = keySets(mac).find((x) => x.id === id)!.keys
  const from = setOf(now, mac).keys
  const own = all ? [] : ACTIONS.filter((a) => !same(now[a], from[a]) && !same(now[a], set[a])).map((action) => ({ action, key: now[action] }))
  const has = (key: string): HotkeyAction | { title: string } | undefined => own.find((o) => same(o.key, key))?.action ?? others.find((o) => same(o.key, key))
  const next = { ...now }
  const without: SetPlan['without'] = []
  for (const a of ACTIONS) {
    if (own.some((o) => o.action === a)) continue
    const by = set[a] ? has(set[a]) : undefined
    next[a] = by ? '' : set[a]
    if (by) without.push({ action: a, key: set[a], by: typeof by === 'string' ? by : { title: by.title } })
  }
  for (const { action } of without) if (now[action] && !has(now[action]) && !ACTIONS.some((a) => same(next[a], now[action]))) next[action] = now[action]
  return { next, own, without, changes: ACTIONS.filter((a) => !same(now[a], next[a])).map((a) => ({ action: a, from: now[a], to: next[a] })) }
}
