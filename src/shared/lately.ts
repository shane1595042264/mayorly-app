import { accountSettings, sanitiseSettings, SCOPES, scopeOf, settingOf, type Action, type MayorlyState, type ScopedKey } from '../core/index'
import { sameValue } from '../core/same'

// What the account had of a setting before somebody changed it here a moment ago (MAYOR-79). Most people turn the
// switch first and the word beside it after: off, and only here. The other devices must not keep what was meant for
// this one, nor what somebody tried out and took back. Each platform's engine keeps it in memory: it hears every change
// made here, by a box in Settings, a rule's own key or the tray.

/** That long after the change, "only here" was what it was for. */
export const LATELY_MS = 5 * 60_000

/** The account's value of a setting again; without `to` it had none, and each device its own. */
type Back = { to?: unknown }
const accounts = (s: MayorlyState, key: ScopedKey): Back =>
  SCOPES[key] === 'universal' ? { to: settingOf(accountSettings(s), key) } : s.common && key in s.common ? { to: s.common[key] } : {}

export function lately() {
  const changed = new Map<ScopedKey, { at: number; put: unknown; back: Back }>()
  /** Still as it was put here: nobody changed it on another device since. What was sent a moment ago may not have come back yet. */
  const stands = (s: MayorlyState, key: ScopedKey, now: number) => {
    const was = changed.get(key)
    const is = accounts(s, key).to
    return was && now - was.at < LATELY_MS && (sameValue(is, was.put) || sameValue(is, was.back.to)) ? was : undefined
  }
  // Several changes in a row, a stepper tapped five times, are one.
  const note = (s: MayorlyState, key: ScopedKey, put: unknown, now: number) => changed.set(key, { at: now, put, back: stands(s, key, now)?.back ?? accounts(s, key) })

  /** What to send for something a person does: a setting kept here right after its change says what the others go back to. */
  return (s: MayorlyState, a: Action, now: number): Action => {
    if (a.type === 'settings/update') {
      const after = sanitiseSettings({ ...s.settings, ...a.patch })
      for (const key of Object.keys(SCOPES) as ScopedKey[]) {
        if (key.split('.', 1)[0] in a.patch && scopeOf(s, key) === 'universal' && !sameValue(settingOf(s.settings, key), settingOf(after, key))) note(s, key, settingOf(after, key), now)
      }
    }
    if (a.type !== 'settings/scope') return a
    if (a.scope === 'universal') {
      // The first to make it universal gives it to all; joining the others changes nothing for them.
      if (scopeOf(s, a.key) === 'device' && !('to' in accounts(s, a.key))) note(s, a.key, settingOf(s.settings, a.key), now)
      return a
    }
    const back = stands(s, a.key, now)?.back
    changed.delete(a.key)
    return back ? { ...a, back } : a
  }
}
