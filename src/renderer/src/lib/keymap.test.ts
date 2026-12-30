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

describe('the letters of the fields', () => {
  it('are one each, and none is a key that goes on working over a sheet', async () => {
    const { KEYS, keysFor } = await import('./keymap')
    const fields = KEYS.filter((k) => k.scope === 'field')
    expect(fields.length).toBeGreaterThan(20)
    const letters = fields.map((k) => k.keys)
    for (const keys of letters) expect(keys).toEqual([expect.stringMatching(/^[a-zA-Z]$/)])
    expect(new Set(letters.flat()).size).toBe(fields.length)
    // j and k go on through the list, f puts letters on everything, and the row under the sheet is still cleared, deleted and put off.
    for (const id of ['list.down', 'list.up', 'deck.letters', 'list.clear', 'list.delete', 'list.later', 'list.restore', 'list.mark', 'list.copy']) for (const k of keysFor(id, settings())) expect(letters.flat(), id).not.toContain(k)
  })
  it('take no key from a list, which has its own on the same letters', async () => {
    const { actionFor } = await import('./keymap')
    const x = press('x', 'KeyX')
    expect([actionFor(x, 'list', settings()), actionFor(x, 'field', settings())]).toEqual(['list.delete', null])
  })
})
