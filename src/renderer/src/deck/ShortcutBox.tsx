import { useEffect, useState } from 'react'
import { acceleratorKey, shortcutOf } from '../../../shared/accelerator'
import { isEnter } from '../../../shared/ime'
import { bridge } from '../bridge'
import { hotkeyLabel, IS_MAC, MODIFIER_KEYS, modifiersOf } from '../lib/keys'
import { useLeave } from '../lib/useLeave'

// The box for a shortcut of another app, for words of one's own (OwnWords.tsx) and the AIs (Askers.tsx).

/** Which letter each key has on the keyboard in use: one pressed on a German keyboard is shown as it is written there. */
export function useKeyboard(): Map<string, string> | null {
  const [keys, setKeys] = useState<Map<string, string> | null>(null)
  useEffect(() => {
    const k = (navigator as Navigator & { keyboard?: { getLayoutMap?(): Promise<Map<string, string>> } }).keyboard
    k?.getLayoutMap?.().then(setKeys, () => {})
  }, [])
  return keys
}
export const keysOf = (t: { keys: string; at?: string }, keyboard: Map<string, string> | null): string => {
  const key = t.at && keyboard?.get(t.at)
  return hotkeyLabel(key && key !== '+' ? [...t.keys.split('+').slice(0, -1), key.toUpperCase()].join('+') : t.keys)
}

/**
 * A shortcut of another app, pressed into the box or written there: one that app has taken for the whole computer, as
 * Option+Space is as often as not, opens it and never reaches a box.
 */
export function Shortcut({ label, value, onChange }: { label: string; value: string; onChange: (keys: string, at?: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  const [no, setNo] = useState(false)
  // Mayorly's own shortcuts reach the box as well, meanwhile.
  const [here, setHere] = useState(false)
  useEffect(() => {
    if (!here) return
    bridge.holdHotkeys?.(true)
    return () => bridge.holdHotkeys?.(false)
  }, [here])
  const keep = () => {
    setHere(false)
    if (text === null) return
    const is = text.trim() ? shortcutOf(text, IS_MAC) : ''
    if (is === null) return setNo(true)
    setText(null)
    setNo(false)
    if (is !== value) onChange(is)
  }
  useLeave(keep)
  return (
    <label className="field">
      <span className="field-label caps">Shortcut</span>
      <input
        className={`mono ${no ? 'invalid' : ''}`}
        aria-invalid={no}
        value={text ?? label}
        placeholder="Press or write it"
        maxLength={60}
        spellCheck={false}
        onFocus={(e) => (setHere(true), e.target.select())}
        onChange={(e) => (setText(e.target.value), setNo(false))}
        onBlur={keep}
        onKeyDown={(e) => {
          if (isEnter(e)) return (e.target as HTMLInputElement).blur()
          const n = e.nativeEvent
          if (MODIFIER_KEYS.has(n.key) || n.isComposing) return
          // One with Control, Option or Cmd is the shortcut itself, and so is an F key; copying and pasting go on as ever.
          const own = n.ctrlKey || n.altKey || n.metaKey
          if (!own && !/^F\d{1,2}$/.test(n.key)) return
          if ((IS_MAC ? n.metaKey && !n.ctrlKey : n.ctrlKey && !n.metaKey) && !n.altKey && !n.shiftKey && /^[acvxz]$/i.test(n.key)) return
          const key = acceleratorKey(n)
          if (!key) return
          e.preventDefault()
          e.stopPropagation()
          setText(null)
          setNo(false)
          const mods = modifiersOf(n)
          onChange(mods ? `${mods}+${key}` : key, n.code || undefined)
        }}
      />
      {no && <span className="field-error" role="alert">Write it as {IS_MAC ? 'option space or cmd shift M' : 'alt space or ctrl shift M'}.</span>}
    </label>
  )
}
