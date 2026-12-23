import { globalShortcut } from 'electron'
import type { HotkeyAction } from '@core/index'
import { acceleratorHere } from '../shared/accelerator'

// Modifier-combo global shortcuts. Registration fails quietly in Electron when
// another app owns the combo, so failures are collected and shown on the HUD.
// macOS: these go through Carbon hot keys, which need no Accessibility permission.
// Never add media keys or an event tap here; both would trigger that prompt.

export function registerHotkeys(
  keys: Record<HotkeyAction, string>,
  handlers: Record<HotkeyAction, () => void>,
  /** Recipes on a key. A recipe's key wins over a built-in one with the same key on this computer. */
  extra: { key: string; run: () => void }[] = [],
): string[] {
  globalShortcut.unregisterAll()
  const mac = process.platform === 'darwin'
  const failed: string[] = []
  const recipes = extra.map((x) => ({ ...x, key: acceleratorHere(x.key, mac) }))
  const taken = new Set(recipes.map((x) => x.key.toLowerCase()))
  for (const x of recipes) {
    let ok = false
    try {
      ok = globalShortcut.register(x.key, x.run)
    } catch {
      ok = false
    }
    if (!ok) failed.push(x.key)
  }
  for (const action of Object.keys(handlers) as HotkeyAction[]) {
    const accel = acceleratorHere(keys[action] ?? '', mac)
    if (!accel || taken.has(accel.toLowerCase())) continue
    let ok = false
    try {
      ok = globalShortcut.register(accel, handlers[action])
    } catch {
      ok = false
    }
    if (!ok) failed.push(accel)
  }
  return failed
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
