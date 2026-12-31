import { describe, expect, it } from 'vitest'
import { ASKERS, DEFAULT_HOTKEYS, DEFAULT_SETTINGS } from '@core/seed'
import { board, fitBoard, neighbours, place } from './keyboard'
import { KEYS } from './keymap'

// The defaults use US key names. Include the modifiers and the shifted punctuation.
const codes: Record<string, string> = {
  Ctrl: 'ControlLeft', Cmd: 'MetaLeft', Shift: 'ShiftLeft', Alt: 'AltLeft',
  '!': 'Digit1', '#': 'Digit3', '/': 'Slash', '?': 'Slash', ',': 'Comma', '<': 'Comma', '.': 'Period', '>': 'Period',
  '[': 'BracketLeft', ']': 'BracketRight', '-': 'Minus', '_': 'Minus', '=': 'Equal', '+': 'Equal',
}
function codeOf(k: string) {
  if (/^[a-z]$/i.test(k)) return 'Key' + k.toUpperCase()
  if (/^[0-9]$/.test(k)) return 'Digit' + k
  return codes[k] ?? k
}

for (const mac of [true, false]) describe(mac ? 'MacBook' : 'full PC keyboard', () => {
  const b = board(mac)
  const key = (code: string) => place(b, code)

  it('has one place per key, including the ISO split and a spare spot at the edge', () => {
    expect(b.keys.size).toBe(mac ? 79 : 105)
    expect(key('IntlBackslash').x).toBe(key('ShiftLeft').w)
    expect(key('IntlBackslash').x + 1).toBe(key('KeyZ').x)
    expect(key('')).toEqual(key('AudioVolumeUp'))
    expect(key('').x + key('').w).toBe(b.width)
    const places = [...b.keys.values(), key('')]
    for (const [i, a] of places.entries()) {
      expect(a.w > 0 && a.h > 0 && a.x >= 0 && a.y >= 0 && a.x + a.w <= b.width && a.y + a.h <= b.height).toBe(true)
      expect(places.slice(i + 1).filter((p) => p.x < a.x + a.w && p.x + p.w > a.x && p.y < a.y + a.h && p.y + p.h > a.y)).toEqual([])
    }
  })

  it('covers every default key without the spare spot', () => {
    const defaults = [
      ...KEYS.flatMap((d) => d.keys), ...Object.values(DEFAULT_HOTKEYS),
      ...ASKERS.map((a) => a.keys), ...DEFAULT_SETTINGS.voice.triggers.map((t) => t.keys),
    ]
    for (const chord of new Set(defaults)) {
      if (!chord) continue
      for (const part of chord === '+' ? ['+'] : chord.split('+')) expect(b.keys.has(codeOf(part)), chord).toBe(true)
    }
    for (const group of ['Alt', 'Meta', 'Shift']) for (const side of ['Left', 'Right']) expect(b.keys.has(group + side)).toBe(true)
    for (let n = 1; n <= 12; n++) expect(key('F' + n).y).toBe(0)
  })

  it('ripples from the nearest caps and bounds even the space bar ripple', () => {
    expect(neighbours(b, 'KeyJ').slice(0, 2)).toEqual([key('KeyH'), key('KeyK')])
    expect(neighbours(b, 'Escape')).toContain(key('Backquote'))
    for (const code of b.keys.keys()) {
      const near = neighbours(b, code)
      expect(near.length).toBeGreaterThan(0)
      expect(near.length).toBeLessThanOrEqual(8)
      expect(near).not.toContain(key(code))
    }
  })

  it('centres a wide board above the hand, even on an unusually short screen', () => {
    for (const [w, h, span] of [[1512, 945, 1512 * 0.78], [2560, 1440, 1500], [1080, 1920, 1080 * 0.92], [1920, 480, 0]]) {
      const { left, top, unit } = fitBoard(b, w, h)
      if (span) expect(unit * b.width).toBeCloseTo(span)
      expect(left + unit * b.width / 2).toBeCloseTo(w / 2)
      expect(top + unit * b.height / 2).toBeCloseTo(h * 0.44)
      expect(top).toBeGreaterThan(unit)
      expect(top + unit * b.height).toBeLessThan(h * 0.75)
    }
  })
})

it('keeps the small inverted T in the bottom row on a Mac', () => {
  const b = board(true)
  for (const code of ['ArrowLeft', 'ArrowDown', 'ArrowRight']) {
    expect(place(b, code)).toMatchObject({ y: b.height - 0.5, h: 0.5 })
  }
  expect(place(b, 'ArrowUp')).toEqual({ x: place(b, 'ArrowDown').x, y: b.height - 1, w: 1, h: 0.5 })
  expect(place(b, 'ArrowRight').x + 1).toBe(b.width)
})

it('separates the function row, editing block, arrows and full number pad on a PC', () => {
  const b = board(false)
  const key = (s: string) => place(b, s)
  expect(key('Digit1').y).toBeGreaterThan(key('F1').h)
  expect(key('Insert').x).toBeGreaterThan(key('Backspace').x + key('Backspace').w)
  expect(key('PageDown').x).toBe(key('Insert').x + 2)
  expect(key('ArrowUp').y).toBeGreaterThan(key('PageDown').y + 1)
  expect(key('ArrowUp').x).toBe(key('ArrowDown').x)
  for (let n = 0; n < 10; n++) expect(b.keys.get('Numpad' + n)!.x).toBeGreaterThan(key('PageDown').x + 1)
  expect(key('Numpad0').w).toBe(2)
  expect(key('NumpadEnter').h).toBe(2)
})
