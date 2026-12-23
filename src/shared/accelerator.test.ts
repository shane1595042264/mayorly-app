import { expect, it } from 'vitest'
import { acceleratorHere } from './accelerator'

it('a hotkey set on a Mac with Cmd is Ctrl on a PC, and any other stays as it is', () => {
  expect(['Cmd+K', 'Cmd+Shift+num1', 'Command+Ctrl+J', 'Alt+T', 'Super+Alt+F', 'Alt+=', ''].map((a) => acceleratorHere(a, false))).toEqual(['Ctrl+K', 'Ctrl+Shift+num1', 'Ctrl+J', 'Alt+T', 'Super+Alt+F', 'Alt+=', ''])
  expect(acceleratorHere('Cmd+K', true)).toBe('Cmd+K')
})
