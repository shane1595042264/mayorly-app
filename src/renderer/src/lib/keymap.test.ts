import { beforeAll, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '@core/index'

vi.stubGlobal('navigator', { platform: 'MacIntel' })
let actionFor: typeof import('./keymap').actionFor
beforeAll(async () => void ({ actionFor } = await import('./keymap')))

const press = (key: string, code: string, held: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) => ({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held }) as KeyboardEvent
const settings = (keymap: Settings['keymap'] = {}): Settings => ({ ...DEFAULT_SETTINGS, keymap })
const both = { ctrlKey: true, altKey: true }

describe('keys pressed while the shortcut that opened a list is still held, on a Mac', () => {
  const inList = (e: KeyboardEvent, keymap?: Settings['keymap']) => actionFor(e, 'switcher', settings(keymap), { ignoreAlt: true })
  it('mean what they do by themselves, with Control added as well', () => {
    for (const held of [{}, { altKey: true }, both]) expect([inList(press('ArrowDown', 'ArrowDown', held)), inList(press('ArrowUp', 'ArrowUp', held)), inList(press('Enter', 'Enter', held))]).toEqual(['switcher.down', 'switcher.up', 'switcher.pick'])
    expect(inList(press('ArrowDown', 'ArrowDown', { ctrlKey: true }))).toBe(null)
  })
  it('are your own first, one with Control in it too', () => {
    const mine = { 'switcher.down': ['Ctrl+n'] }
    expect([inList(press('n', 'KeyN', both), mine), inList(press('n', 'KeyN', { ctrlKey: true }), mine), inList(press('Dead', 'KeyN', { altKey: true }), mine)]).toEqual(['switcher.down', 'switcher.down', null])
  })
})
