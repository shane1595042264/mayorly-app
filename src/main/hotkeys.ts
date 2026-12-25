import { globalShortcut } from 'electron'
import type { HotkeyAction } from '@core/index'
import { acceleratorHere, comboOf, takenBy, twinOf } from '../shared/accelerator'

// Modifier-combo global shortcuts. Registration fails quietly in Electron when
// another app owns the combo, so failures are collected and shown on the HUD.
// macOS: these go through Carbon hot keys, which need no Accessibility permission.
// Never add media keys or an event tap here; both would trigger that prompt.

interface Shortcut {
  key: string
  run: () => void
  /** The system gave it to Mayorly. */
  got: boolean
}

/** Every shortcut of yours, as it was last registered. */
let mine: Shortcut[] = []
/** Their twins with Control held now, by the press (comboOf). */
const twins = new Map<string, { key: string; twin: string }>()
let used: (() => void) | undefined
/** Shortcuts of other apps that Mayorly hears as well (hearAlso). */
let others: string[] = []

function register(key: string, run: () => void): boolean {
  try {
    return globalShortcut.register(key, run)
  } catch {
    return false
  }
}

/** Every shortcut is let go: Settings listens for a new one. */
export function dropHotkeys(): void {
  globalShortcut.unregisterAll()
  mine = []
  others = []
  twins.clear()
}

/** Registers them all afresh, their twins aside. Which could not be had comes back. */
export function registerHotkeys(
  keys: Record<HotkeyAction, string>,
  handlers: Record<HotkeyAction, () => void>,
  /** Recipes on a key. A recipe's key wins over a built-in one with the same key on this computer. */
  extra: { key: string; run: () => void }[] = [],
): string[] {
  dropHotkeys()
  const mac = process.platform === 'darwin'
  const failed: string[] = []
  const had = new Set<string>()
  const add = (key: string, run: () => void) => {
    const got = register(key, run)
    if (!got) failed.push(key)
    // Of two that are one press the first has it.
    if (!had.has(comboOf(key))) mine.push({ key, run, got })
    had.add(comboOf(key))
  }
  for (const x of extra) add(acceleratorHere(x.key, mac), x.run)
  const taken = new Set(mine.map((x) => x.key.toLowerCase()))
  for (const action of Object.keys(handlers) as HotkeyAction[]) {
    const accel = acceleratorHere(keys[action] ?? '', mac)
    if (accel && !taken.has(accel.toLowerCase())) add(accel, handlers[action])
  }
  return failed
}

/**
 * On a Mac: shortcuts of other apps that Mayorly hears as well, from now on these. macOS gives a press to every program
 * that asked for it, so the app still has it; Windows gives a shortcut to one program alone, and never one of these is
 * asked for there. None that is Mayorly's own too.
 */
export function hearAlso(keys: { key: string; run: () => void }[]): void {
  for (const key of others) globalShortcut.unregister(key)
  others = []
  if (process.platform !== 'darwin') return
  const had = new Set([...mine.map((x) => comboOf(x.key)), ...twins.keys()])
  for (const { key, run } of keys) {
    if (had.has(comboOf(key)) || !register(key, run)) continue
    had.add(comboOf(key))
    others.push(key)
  }
}

/**
 * On a Mac: the shortcuts that macOS holds back beside a password box answer with Control added too, from now on, and
 * those that answered so and are not among them any more no longer do. The shortcuts whose twin is held come back.
 */
export function holdTwins(t: {
  /** The programs running now that have shortcuts of Control and Option themselves (CONTROL_OPTION_APPS). Null while nobody can say: then none is held, or one press would do two things. */
  running: readonly string[] | null
  /** Each of them; else only one the system refused itself, as macOS 15.0 and 15.1 refuse all that are made of Option. */
  all: boolean
  /** One was pressed. */
  used?: () => void
} | null): string[] {
  const own = new Set(mine.map((x) => comboOf(x.key)))
  const want = new Map<string, Shortcut & { twin: string }>()
  const running = process.platform === 'darwin' ? t?.running : null
  for (const x of running ? mine : []) {
    const twin = x.got && !t!.all ? null : twinOf(x.key)
    // A shortcut you set yourself has its place before any of them.
    if (twin && !own.has(comboOf(twin)) && !want.has(comboOf(twin)) && !takenBy(twin, running!)) want.set(comboOf(twin), { ...x, twin })
  }
  used = t?.used
  for (const [combo, { twin }] of twins) {
    if (want.has(combo)) continue
    globalShortcut.unregister(twin)
    twins.delete(combo)
  }
  for (const [combo, { key, twin, run }] of want) {
    const both = () => {
      used?.()
      run()
    }
    if (!twins.has(combo) && register(twin, both)) twins.set(combo, { key, twin })
  }
  return [...twins.values()].map((x) => x.key)
}

/**
 * What a shortcut does that was pressed in a window of Mayorly's own; null for any other press. While macOS guards the
 * keyboard it gives such a press to the window in front, like any key. `withControl`: a twin counts, held now or not.
 */
export function shortcutFor(accelerator: string, withControl: boolean): (() => void) | null {
  const combo = comboOf(accelerator)
  const twin = ({ key }: Shortcut) => ((t) => !!t && comboOf(t) === combo)(twinOf(key))
  return (mine.find((x) => comboOf(x.key) === combo) ?? (withControl ? mine.find(twin) : undefined))?.run ?? null
}

/**
 * macOS 15.0 and 15.1 refused every hot key whose only modifiers were Option and Shift;
 * 15.2 relaxed it. When that is the whole story, the HUD should not blame another app.
 */
export function refusedAsOptionOnly(failed: string[]): boolean {
  if (process.platform !== 'darwin' || failed.length === 0) return false
  const [major, minor] = process.getSystemVersion().split('.').map(Number)
  if (major !== 15 || minor > 1) return false
  return failed.every((a) => /^((Alt|Option|Shift)\+)+[^+]+$/i.test(a))
}
