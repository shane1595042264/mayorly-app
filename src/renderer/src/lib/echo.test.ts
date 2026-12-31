import { describe, expect, it } from 'vitest'
import { echo, overlap, waitsForUp } from './echo'

const key = { code: 'KeyK', key: 'k', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, repeat: false }
const left = new Set<string>()
const press = (change: Partial<typeof key>, typing = false) => echo({ ...key, ...change }, typing, left, true, false)

describe('echoing a chord', () => {
  it('ignores repeats, modifiers alone and the contents of a box', () => {
    expect(press({ repeat: true })).toEqual([])
    for (const k of ['Shift', 'Control', 'Alt', 'Meta']) expect(press({ key: k })).toEqual([])
    for (const k of ['k', ' ', 'Backspace', 'Delete', 'Dead']) expect(press({ key: k }, true)).toEqual([])
    for (const k of ['Escape', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']) {
      expect(press({ key: k }, true)).toHaveLength(1)
    }
  })
  it('uses the physical position even if a different letter was typed', () => {
    expect(press({ key: 'v' })).toEqual([{ code: 'KeyK', label: 'V' }])
    expect(press({ key: ' ' })[0].label).toBe('Space')
    expect(press({ key: 'Escape' })[0].label).toBe('Esc')
    expect(press({ key: '˚', altKey: true })).toEqual([{ code: 'AltLeft', label: 'Option' }, { code: 'KeyK', label: 'K' }])
  })
  it('keeps modifier order, side and local names', () => {
    const e = { ...key, ctrlKey: true, altKey: true, metaKey: true, shiftKey: true, key: 'K' }
    const caps = echo(e, false, new Set(['Alt', 'Shift']), true, false)
    expect(caps.map((k) => k.code)).toEqual(['ControlLeft', 'AltRight', 'MetaLeft', 'ShiftRight', 'KeyK'])
    expect(caps.map((k) => k.label)).toEqual(['Control', 'Option', 'Cmd', 'Shift', 'K'])
    expect(echo(e, false, left, false, true).map((k) => k.label)).toEqual(['Ctrl', 'Alt', 'Super', 'Shift', 'K'])
  })
  it('collects two keys held in the same frame but keeps separate taps separate', () => {
    const held = new Set(['KeyJ'])
    const keys = press({ code: 'KeyJ', key: 'J', shiftKey: true })
    expect(overlap(7, held, keys, 'KeyK')).toBe('together')
    expect(overlap(7, held, keys, 'KeyJ')).toBe('again')
    expect(overlap(33, held, keys, 'KeyK')).toBe('separate')
    expect(overlap(7, left, keys, 'KeyK')).toBe('separate')
    expect(overlap(33, left, keys, 'KeyJ')).toBe('again')
  })
  it('releases a Cmd chord on its own only on a Mac', () => {
    expect(waitsForUp(true, true)).toBe(false)
    expect(waitsForUp(true, false)).toBe(true)
    expect(waitsForUp(false, true)).toBe(true)
  })
})
