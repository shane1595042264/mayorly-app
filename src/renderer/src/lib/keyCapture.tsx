import { useEffect, useRef, useState } from 'react'
import type { HotkeyAction } from '@core/index'
import { keyTaken, withKey, keyOfCommand, type Command, type On } from '../../../shared/commands'
import { bridge } from '../bridge'
import { current, dispatch, useMayorly } from '../store'
import { awaitKey } from './keymap'
import { acceleratorOf, hotkeyLabel, hotkeyRefusal, IS_MAC, IS_LINUX, MODIFIER_KEYS, modifiersOf } from './keys'
import { sfx } from './sound'

// A shortcut set by pressing it, wherever one can be: a hotkey in Settings, the key of a setting, a line of the box with
// everything in it.

/** This computer, for what only some have (shared/commands.ts). */
export const HERE: On = { mac: IS_MAC, linux: IS_LINUX, app: bridge.kind === 'electron' }

/** A label's first word in lower case, unless it is an acronym: "Auto switch" is "auto switch", "AI" stays. */
export const lowerFirst = (t: string) => (/^[A-Z][a-z]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t)

/**
 * Listening for a global hotkey: click the box (or Enter on it), press the new combo, and it is
 * kept. While the box listens the shell lets go of every global shortcut (`holdHotkeys`), so a combo
 * already in use reaches the box instead of running. Esc, or a click away, keeps the old one;
 * Backspace or Delete leaves the action without a key. Returns the box's props and the line under it.
 */
export function useKeyCapture({ value, taken, onCommit }: { value: string; taken: (accel: string) => string | null; onCommit: (v: string) => void }) {
  const [listening, setListening] = useState(false)
  const [held, setHeld] = useState('')
  const [say, setSay] = useState<string | null>(null)
  // The keys are read through a ref, so the listener (and the shell's hold) lasts the whole press.
  const now = useRef({ value, taken, onCommit })
  now.current = { value, taken, onCommit }
  useEffect(() => {
    if (!listening) return
    const over = awaitKey()
    bridge.holdHotkeys?.(true)
    const stop = () => {
      setListening(false)
      setHeld('')
    }
    const onKey = (e: KeyboardEvent) => {
      // Nothing else in the app hears these keys while the box listens.
      e.preventDefault()
      e.stopImmediatePropagation()
      // The modifiers held so far show in the box as they go down and up.
      if (MODIFIER_KEYS.has(e.key)) {
        // A modifier let go is no longer held, whatever its own keyup event says.
        const gone = e.type === 'keyup' ? ({ Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: IS_MAC ? 'Cmd' : 'Super' } as Record<string, string>)[e.key] : undefined
        setHeld(modifiersOf(e).split('+').filter((m) => m && m !== gone).join('+'))
        return
      }
      if (e.type === 'keyup') return
      const bare = !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        setSay(null)
        stop()
        return
      }
      const { value: was, taken: whose, onCommit: commit } = now.current
      if (bare && (e.key === 'Backspace' || e.key === 'Delete')) {
        setSay(null)
        stop()
        if (was) {
          sfx.tick()
          commit('')
        }
        return
      }
      const accel = acceleratorOf(e)
      if (!accel) {
        setSay(hotkeyRefusal(e))
        return
      }
      const other = whose(accel)
      if (other) {
        setSay(`${hotkeyLabel(accel)} is already ${lowerFirst(other)}. Press another`)
        return
      }
      setSay(null)
      stop()
      if (accel !== was) {
        sfx.tick()
        commit(accel)
      }
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
      over()
      bridge.holdHotkeys?.(false)
    }
  }, [listening])
  const box = {
    className: `hotkey-box mono ${listening ? 'is-listening' : ''} ${say ? 'invalid' : ''} ${!value && !listening ? 'is-empty' : ''}`,
    onClick: () => {
      setSay(null)
      setHeld('')
      setListening((on) => !on)
    },
    onBlur: () => {
      setListening(false)
      setHeld('')
      setSay(null)
    },
    children: listening ? (held ? `${hotkeyLabel(held)}+` : 'Press the new keys') : value ? hotkeyLabel(value) : 'No key',
  }
  const note = say ? (
    <span className="field-error">{say}</span>
  ) : listening ? (
    <span className="field-help">{value ? `Esc keeps ${hotkeyLabel(value)}, Backspace leaves it without a key` : 'Esc leaves it without a key'}</span>
  ) : null
  return { value, listening, listen: setListening, held, say, box, note }
}

/** The same for one thing of the list of everything, kept where its shortcut belongs. */
export function useCommandKey(c: Pick<Command, 'id' | 'hotkey'>) {
  const s = useMayorly()
  return useKeyCapture({
    value: s ? keyOfCommand(s.settings, c) : '',
    taken: (accel) => { const now = current(); return now && keyTaken(now, accel, c, HERE) },
    onCommit: (accel) => { const now = current(); if (now) void dispatch({ type: 'settings/update', patch: withKey(now.settings, c, accel) }) },
  })
}
/** The same for one of the shortcuts there are by nature. */
export const useHotkeyCapture = (action: HotkeyAction) => useCommandKey({ id: `key:${action}`, hotkey: action })
