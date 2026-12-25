import { describe, expect, it } from 'vitest'
import { DEFAULT_HOTKEYS } from '@core/index'
import { acceleratorHere, acceleratorKey, answering, comboOf, pressOf, shortcutOf, takenBy, twinOf } from './accelerator'

it('a hotkey set on a Mac with Cmd is Ctrl on a PC, and any other stays as it is', () => {
  expect(['Cmd+K', 'Cmd+Shift+num1', 'Command+Ctrl+J', 'Alt+T', 'Super+Alt+F', 'Alt+=', ''].map((a) => acceleratorHere(a, false))).toEqual(['Ctrl+K', 'Ctrl+Shift+num1', 'Ctrl+J', 'Alt+T', 'Super+Alt+F', 'Alt+=', ''])
  expect(acceleratorHere('Cmd+K', true)).toBe('Cmd+K')
})

describe('a shortcut macOS holds back beside a password box', () => {
  it('has a twin with Control added', () => {
    expect(['Alt+Q', 'Alt+Shift+R', 'Option+5', 'alt+.', 'Shift+Alt+q'].map(twinOf)).toEqual(['Ctrl+Alt+Q', 'Ctrl+Alt+Shift+R', 'Ctrl+Alt+5', 'Ctrl+Alt+.', 'Ctrl+Alt+Shift+q'])
  })
  it('is none that has Control or Cmd, a key that types nothing, or a twin macOS uses', () => {
    expect(['Ctrl+Alt+.', 'Cmd+Alt+Q', 'CommandOrControl+Shift+K', 'Ctrl+Q', 'Alt+F5', 'Alt+Space', '', 'Alt+'].map(twinOf)).toEqual(Array(8).fill(null))
  })
  it('is every default but the two with Control already', () => {
    const without = Object.entries(DEFAULT_HOTKEYS).filter(([, a]) => a && !twinOf(a)).map(([k]) => k)
    expect(without.sort()).toEqual(['tips', 'tipsForce'])
    const twins = Object.values(DEFAULT_HOTKEYS).flatMap((a) => twinOf(a) ?? [])
    // No two alike, and none that is another default.
    expect(new Set([...twins, ...Object.values(DEFAULT_HOTKEYS).filter(Boolean)].map(comboOf)).size).toBe(twins.length + Object.values(DEFAULT_HOTKEYS).filter(Boolean).length)
  })
})

describe('one press under two spellings', () => {
  it('is one combo', () => {
    expect(new Set(['Alt+Ctrl+q', 'Ctrl+Alt+Q', 'Control+Option+Q'].map(comboOf)).size).toBe(1)
    expect(comboOf('Ctrl+Q')).not.toBe(comboOf('Alt+Q'))
  })
})

describe('the keys of a window manager', () => {
  const rectangle = ['com.knollsoft.Rectangle']
  it('stay its own while it runs', () => {
    expect(['Ctrl+Alt+C', 'Ctrl+Alt+F', 'Ctrl+Alt+Left', 'Ctrl+Alt+Shift+Up'].map((t) => takenBy(t, rectangle))).toEqual(Array(4).fill('Rectangle'))
    expect(['Ctrl+Alt+Q', 'Ctrl+Alt+P', 'Ctrl+Alt+5', 'Ctrl+Alt+Shift+R'].map((t) => takenBy(t, rectangle))).toEqual(Array(4).fill(null))
    expect(takenBy('Ctrl+Alt+C', [])).toBe(null)
    expect(takenBy('Ctrl+Alt+C', ['com.example.other'])).toBe(null)
  })
  it('are all of them for VoiceOver', () => expect(takenBy('Ctrl+Alt+Shift+Q', ['voiceover'])).toBe('VoiceOver'))
})

describe('the one shortcut to name', () => {
  it('is one whose twin answers', () => {
    expect(answering(['Alt+Q', 'Alt+T'], ['Alt+Q', 'Alt+T'], [])).toBe('Alt+Q')
    // Another of yours has that press, or a window manager has.
    expect(answering(['Alt+Q', 'Alt+T'], ['Alt+Q', 'Alt+T', 'Control+Option+q'], [])).toBe('Alt+T')
    expect(answering(['Alt+E', 'Alt+Q'], ['Alt+E', 'Alt+Q'], ['com.knollsoft.Rectangle'])).toBe('Alt+Q')
    expect(answering(['Alt+Q', 'Alt+T'], ['Alt+Q', 'Alt+T'], ['voiceover'])).toBe(null)
    expect(answering(['', 'Cmd+K'], ['', 'Cmd+K'], [])).toBe(null)
  })
})

describe('the key of a press', () => {
  it('is named by its place, whatever Option makes of it', () => {
    expect([{ code: 'KeyQ', key: '\u0153' }, { code: 'KeyN', key: 'Dead' }, { code: 'Digit5', key: '\u221e' }, { code: 'Period', key: '\u2265' }, { code: 'Space', key: '\u00a0' }, { code: 'ArrowLeft', key: 'ArrowLeft' }, { code: 'Numpad3', key: '3' }, { code: 'F5', key: 'F5' }, { code: 'Enter', key: 'Enter' }].map(acceleratorKey)).toEqual(['Q', 'N', '5', '.', 'Space', 'Left', 'num3', 'F5', 'Enter'])
    expect([{ code: 'AltLeft', key: 'Alt' }, { code: 'CapsLock', key: 'CapsLock' }].map(acceleratorKey)).toEqual([null, null])
  })
  it('is the letter typed, on a keyboard laid out otherwise', () => expect(acceleratorKey({ code: 'KeyQ', key: 'a' })).toBe('A'))
})

describe('a shortcut somebody writes down, for words of their own', () => {
  it('is read in every usual way of writing one', () => {
    for (const [text, is] of [
      ['Option+Space', 'Alt+Space'], ['option space', 'Alt+Space'], ['\u2325Space', 'Alt+Space'], ['alt - space', 'Alt+Space'], ['Cmd+Shift+A', 'Shift+Cmd+A'], ['cmd-shift-5', 'Shift+Cmd+5'], ['\u2318\u21e7M', 'Shift+Cmd+M'],
      ['Ctrl+Alt+Delete', 'Ctrl+Alt+Backspace'], ['control option k', 'Ctrl+Alt+K'], ['right arrow', 'Right'], ['the right arrow key', 'Right'], ['Page Down', 'PageDown'], ['f5', 'F5'], ['k', 'K'],
      ['ctrl+-', 'Ctrl+-'], ['cmd++', 'Cmd+='], ['cmd plus', 'Cmd+='], ['ctrl + alt + .', 'Ctrl+Alt+.'], ['esc', 'Escape'],
    ] as const) expect(shortcutOf(text, true), text).toBe(is)
    expect(shortcutOf('win+shift+s', false)).toBe('Shift+Super+S')
    expect(shortcutOf('cmd+k', false)).toBe('Ctrl+K')
    expect(shortcutOf('ctrl+alt+delete', false)).toBe('Ctrl+Alt+Delete')
    for (const none of ['', 'option', 'open claude', 'option space bar chart', 'a b', 'f25', 'k option']) expect(shortcutOf(none, true), none).toBeNull()
  })

  it('is taken apart for whoever presses it, on the system it is on', () => {
    expect(pressOf('Alt+Space', true)).toEqual({ mods: ['alt'], key: 'Space' })
    expect(pressOf('CommandOrControl+Shift+M', true)).toEqual({ mods: ['shift', 'cmd'], key: 'M' })
    // Set on a Mac and Universal: a PC has no Cmd.
    expect(pressOf('Cmd+Shift+M', false)).toEqual({ mods: ['ctrl', 'shift'], key: 'M' })
    expect(pressOf('Super+Shift+S', false)).toEqual({ mods: ['shift', 'cmd'], key: 'S' })
    expect(pressOf('Right', true)).toEqual({ mods: [], key: 'Right' })
    expect([pressOf('', true), pressOf('Hyper+K', true)]).toEqual([null, null])
  })
})
