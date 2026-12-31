import { keyLabel } from './keymap'
import { MODIFIER_KEYS } from './keys'
import { FRAME } from './combo'

const MOVES = new Set(['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])
export interface EchoKey { code: string; label: string }

type Press = Pick<KeyboardEvent, 'key' | 'code' | 'repeat' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>

// A synthetic shortcut or a panel opened midway through a chord may have only
// the modifier flags. Use the left key unless we actually saw the right one.
export function echo(e: Press, typing: boolean, right: ReadonlySet<string>, mac: boolean, linux: boolean): EchoKey[] {
  if (e.repeat || MODIFIER_KEYS.has(e.key) || (typing && !MOVES.has(e.key))) return []
  const keys: EchoKey[] = []
  const add = (name: string, label: string) => keys.push({ code: name + (right.has(name) ? 'Right' : 'Left'), label })
  if (e.ctrlKey) add('Control', mac ? 'Control' : 'Ctrl')
  if (e.altKey) add('Alt', mac ? 'Option' : 'Alt')
  if (e.metaKey) add('Meta', linux ? 'Super' : 'Cmd')
  if (e.shiftKey) add('Shift', 'Shift')
  // Option composes a character on a Mac. keyLabel treats an uppercase letter
  // as another Shift, so use the plain letter for the face.
  const key = e.altKey && e.code.startsWith('Key') ? e.code.slice(3) : e.key
  keys.push({ code: e.code, label: key === ' ' ? 'Space' : key.length === 1 ? key.toUpperCase() : keyLabel(key) })
  return keys
}

export const waitsForUp = (mac: boolean, meta: boolean) => !(mac && meta)

export function overlap(gap: number, held: ReadonlySet<string>, keys: readonly EchoKey[], code: string) {
  if (keys.some((key) => key.code === code)) return 'again'
  if (gap < FRAME && held.size) return 'together'
  return 'separate'
}
