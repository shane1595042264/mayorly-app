/**
 * A global hotkey as the system it is on takes it. They are kept as Electron spells them, and once Hotkeys are
 * Universal one set on a Mac reaches a PC (MAYOR-79), which has no Cmd: it is Ctrl there, as in every app. A PC's
 * Ctrl, Alt and Windows key are a Mac's Control, Option and Cmd by Electron itself.
 */
export function acceleratorHere(accelerator: string, mac: boolean): string {
  return mac ? accelerator : [...new Set(accelerator.split('+').map((t) => (/^(cmd|command)$/i.test(t) ? 'Ctrl' : t)))].join('+')
}

// On a Mac a shortcut made of Option, or Option and Shift, with a key that types something reaches nobody while any
// program has the cursor in a password box, one in a browser without a window included: macOS guards the keyboard then,
// and such a press could be a letter of the password (MAYOR-87; measured on macOS 27.2: Option+J, Option+Q, Option+5 and
// Option+point never came, with Control or Cmd added every one did, and F keys always do). Nothing may read keys around
// that. So each such shortcut has a twin, the same with Control added, which comes at any time. It is held only while the
// guard is up (hotkeys.ts), since Control+Option and a letter are other programs' keys: Google Docs opens its menus by them.

/** Punctuation and numpad keys by position, as Electron spells them in an accelerator. */
const PUNCTUATION: Record<string, string> = {
  Period: '.', Comma: ',', Slash: '/', Semicolon: ';', Quote: "'", Equal: '=', Minus: '-', BracketLeft: '[', BracketRight: ']', Backquote: '`', Backslash: '\\',
  NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec',
}

/** The key of a global hotkey, by its position, as Electron spells it; null for one it cannot register. */
export function acceleratorKey({ code, key }: { code: string; key: string }): string | null {
  if (code.startsWith('Key') || code.startsWith('Digit')) return (/^[a-z0-9]$/i.test(key) ? key : code.replace(/^(?:Key|Digit)/, '')).toUpperCase()
  if (/^Numpad\d$/.test(code)) return `num${code.slice(6)}`
  if (code === 'Space') return 'Space'
  if (PUNCTUATION[code]) return PUNCTUATION[code]
  if (/^F\d{1,2}$/.test(key)) return key
  if (key.startsWith('Arrow')) return key.slice(5)
  if (['Enter', 'Tab', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown'].includes(key)) return key
  return null
}

/** Every spelling Electron takes of a modifier, as a Mac has it, in the order they are written here. */
const MODIFIERS: Record<string, string> = { ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', shift: 'Shift', cmd: 'Cmd', command: 'Cmd', super: 'Cmd', meta: 'Cmd', commandorcontrol: 'Cmd', cmdorctrl: 'Cmd' }
const ORDER = ['Ctrl', 'Alt', 'Shift', 'Cmd']

function partsOf(accelerator: string): { mods: string[]; key: string } {
  const all = accelerator.split('+')
  const key = all.pop() ?? ''
  return { mods: [...new Set(all.map((m) => MODIFIERS[m.toLowerCase()] ?? m))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)), key }
}

/** One name for every accelerator a Mac takes for the same press. */
export const comboOf = (accelerator: string): string => {
  const { mods, key } = partsOf(accelerator)
  return [...mods, key.toLowerCase()].join('+')
}

/** Keys macOS never holds back, and the one whose twin is its own: Control+Option+Space turns to the next input source. */
const NO_TWIN = /^(f\d{1,2}|space)$/i

/** The same shortcut with Control added, for one macOS holds back beside a password box; null for any other. */
export function twinOf(accelerator: string): string | null {
  const { mods, key } = partsOf(accelerator)
  if (!key || NO_TWIN.test(key) || !mods.includes('Alt') || mods.some((m) => m !== 'Alt' && m !== 'Shift')) return null
  return ['Ctrl', ...mods, key].join('+')
}

/** Window managers use Control and Option with these: Rectangle's defaults, as its source has them (WindowAction.swift), which Magnet's are the model of. */
const WINDOW_KEYS = new Set('left right up down enter return backspace = - c d e f g i j k r t u'.split(' '))
const ARROWS = new Set(['left', 'right', 'up', 'down'])

/**
 * Programs with shortcuts of Control and Option, by bundle id, and the keys; null for every key, as VoiceOver has it,
 * which is no app and goes by its name. macOS gives a press to every program that asked for it (CarbonEvents.h), so
 * while one of them runs a twin on its key would move a window and clear a task at once.
 */
export const CONTROL_OPTION_APPS: Record<string, { name: string; keys: Set<string> | null }> = {
  'com.knollsoft.Rectangle': { name: 'Rectangle', keys: WINDOW_KEYS },
  'com.knollsoft.Hookshot': { name: 'Rectangle Pro', keys: WINDOW_KEYS },
  'com.crowdcafe.windowmagnet': { name: 'Magnet', keys: WINDOW_KEYS },
  voiceover: { name: 'VoiceOver', keys: null },
}

/** The first of these shortcuts whose twin answers, or null: none that is another shortcut of yours (`mine`, all of them), nor one of a program running now. */
export function answering(accelerators: readonly string[], mine: readonly string[], running: readonly string[]): string | null {
  const own = new Set(mine.filter(Boolean).map(comboOf))
  return accelerators.find((a) => ((twin) => !!twin && !own.has(comboOf(twin)) && !takenBy(twin, running))(twinOf(a))) ?? null
}

/** The name of a program running now that uses this twin itself, or null. */
export function takenBy(twin: string, running: readonly string[]): string | null {
  const { mods, key } = partsOf(twin)
  const k = key.toLowerCase()
  for (const id of running) {
    const app = CONTROL_OPTION_APPS[id]
    // With Shift they have only the arrows.
    if (app && (!app.keys || (app.keys.has(k) && (!mods.includes('Shift') || ARROWS.has(k))))) return app.name
  }
  return null
}

/** A shortcut taken apart for the helper that presses it (main/press.ts), on the system it is on; null for none. */
export function pressOf(accelerator: string, mac: boolean): { mods: string[]; key: string } | null {
  const { mods, key } = partsOf(acceleratorHere(accelerator, mac))
  return key && mods.every((m) => ORDER.includes(m)) ? { mods: mods.map((m) => m.toLowerCase()), key } : null
}

/** What people call the keys of a shortcut when they write one down. */
const WRITTEN: Record<string, string> = {
  opt: 'Alt', option: 'Alt', alt: 'Alt', '⌥': 'Alt', ctrl: 'Ctrl', ctl: 'Ctrl', control: 'Ctrl', '⌃': 'Ctrl', shift: 'Shift', '⇧': 'Shift',
  space: 'Space', spacebar: 'Space', enter: 'Enter', return: 'Enter', '↩': 'Enter', '⏎': 'Enter', tab: 'Tab', '⇥': 'Tab', esc: 'Escape', escape: 'Escape', '⎋': 'Escape', backspace: 'Backspace', '⌫': 'Backspace', del: 'Delete', '⌦': 'Delete', insert: 'Insert', ins: 'Insert',
  home: 'Home', end: 'End', pageup: 'PageUp', pgup: 'PageUp', pagedown: 'PageDown', pgdn: 'PageDown', pgdown: 'PageDown',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right', '↑': 'Up', '↓': 'Down', '←': 'Left', '→': 'Right',
  comma: ',', period: '.', dot: '.', point: '.', slash: '/', semicolon: ';', quote: "'", equals: '=', equal: '=', minus: '-', dash: '-', plus: '=', backslash: '\\', backtick: '`',
}

/** "option space", "Cmd-Shift-5", "⌥Space", "right arrow": a shortcut as somebody writes it, or a single key, as it is kept; null when it is none. */
export function shortcutOf(text: string, mac: boolean): string | null {
  const cmd = mac ? 'Cmd' : 'Super'
  const words = text.toLowerCase().trim().replace(/\bpage[ -]?(up|down)\b/g, 'page$1').replace(/([⌥⌃⇧⌘↩⏎⇥⎋⌫⌦↑↓←→])/g, ' $1 ')
    // The last one of "ctrl+-" and "cmd++" is the key, the others stand between two.
    .replace(/(^|[+\-\s])([+-])$/, (_, before: string, last: string) => `${before} ${last === '+' ? 'plus' : 'minus'}`).replace(/[+-]/g, ' ')
    .split(/\s+/).filter((w) => w && !['key', 'arrow', 'the', 'and', 'then', 'button'].includes(w))
  const mods = new Set<string>()
  let key: string | null = null
  for (const w of words) {
    const is = ['cmd', 'command', '⌘'].includes(w) ? (mac ? 'Cmd' : 'Ctrl') : ['win', 'windows', 'super', 'meta'].includes(w) ? cmd
      : WRITTEN[w] ?? (w === 'delete' ? (mac ? 'Backspace' : 'Delete') : /^f(?:[1-9]|1\d|2[0-4])$/.test(w) ? w.toUpperCase() : /^[a-z0-9.,/;'=[\]`\\]$/.test(w) ? w.toUpperCase() : null)
    if (!is) return null
    if (['Alt', 'Ctrl', 'Shift', 'Cmd', 'Super'].includes(is)) {
      if (key) return null
      mods.add(is)
    } else if (key) return null
    else key = is
  }
  return key && [...[...mods].sort((a, b) => ORDER.indexOf(MODIFIERS[a.toLowerCase()]) - ORDER.indexOf(MODIFIERS[b.toLowerCase()])), key].join('+')
}
