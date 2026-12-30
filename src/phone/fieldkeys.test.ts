import { expect, it, vi } from 'vitest'
import { acts, CLOSES, fieldKeys, fields, screenKeys } from './fieldkeys'

const things = (n: number) => Array.from({ length: n }, (_, i) => ({ name: ['Add', 'Add', 'Today', '明天', 'File'][i % 5] }))
function distinct(keys: string[]) {
  expect(keys.every((k) => /^[a-zA-Z]{1,2}$/.test(k) && !/[jkf]/i.test(k))).toBe(true)
  expect(new Set(keys).size).toBe(keys.length)
  expect(keys.some((k, i) => keys.some((x, j) => i !== j && x.startsWith(k)))).toBe(false)
}

it('keeps the little table in step with every desktop field', async () => {
  vi.stubGlobal('navigator', { platform: 'MacIntel' })
  const { KEYS } = await import('../renderer/src/lib/keymap')
  expect(Object.fromEntries(KEYS.filter((x) => x.scope === 'field').map((x) => [x.id.slice(6), x.keys[0]]))).toEqual(fields)
  // And what is done to a row there, on its sheet here.
  for (const [act, key] of Object.entries(acts)) expect(KEYS.find((x) => x.id === `list.${act}`)?.keys[0], act).toBe(key)
  vi.unstubAllGlobals()
})

it('gives the field its own key before using any of a name, including when a key was changed', () => {
  const form = Object.keys(fields).map((field) => ({ name: field, field }))
  const all = [...things(40), ...form]
  const fixed = fieldKeys(all, {}, false)
  distinct(fixed)
  expect(fixed.slice(40)).toEqual(Object.values(fields))
  const changed = fieldKeys(all, { 'field.title': ['n'], 'field.due': ['j'] }, false)
  expect(changed[40]).toBe('n')
  expect(changed[41]).not.toBe('n')
  distinct(changed)
})

it('keeps the other letters through a change of words, insertion and removal', () => {
  const list = things(42)
  const first = fieldKeys(list, {}, true)
  const next = list.map((x, i) => ({ name: i === 2 ? 'Tomorrow' : x.name, was: first[i] }))
  const changed = fieldKeys([{ name: 'Soon' }, ...next.slice(1)], {}, true)
  expect(changed.slice(1)).toEqual(first.slice(1))
  expect(changed.every((k) => !/^[gczx]/.test(k))).toBe(true)
  distinct(changed)
})

it.each([23, 44, 104, 180])('keeps every field reachable in a sheet of %i choices', (n) => {
  const list = things(n)
  const first = fieldKeys(list, {}, false)
  distinct(first)
  expect(fieldKeys(list.map((x, i) => ({ ...x, was: first[i] })), {}, false)).toEqual(first)
})

it.each([1, 13, 22, 23, 24, 90, 180])('labels all %i things under F, including names that repeat', (n) => {
  const list = things(n)
  const first = screenKeys(list)
  distinct(first)
  expect(first.every((k) => k.length === (n > 23 ? 2 : 1))).toBe(true)
  const next = list.map((_, i) => ({ name: 'Another', was: first[i] })).reverse()
  expect(screenKeys(next)).toEqual([...first].reverse())
})

it('has Enter for the main button, Esc on the one that closes, and the keys of a row for what they do to it', () => {
  const sheet = [{ name: 'Done', field: CLOSES }, { name: 'Start now', field: 'go' }, { name: 'Clear', field: 'clear' }, { name: 'Tomorrow', field: 'later' }, { name: 'Delete', field: 'delete' }, { name: 'Cancel' }, { name: 'Every day' }, { name: 'Edit' }]
  const keys = fieldKeys(sheet, {}, false)
  expect(keys.slice(0, 5)).toEqual(['Escape', 'Enter', 'c', 'z', 'x'])
  // No E and no letter begins either of the two.
  distinct(keys.slice(2))
  expect(keys[6]).toBe('e')
})

it('leaves every letter of a sheet as it is when F gives the rest some', () => {
  const fixed = things(18)
  const first = fieldKeys(fixed, {}, false)
  const all = fieldKeys([...fixed.map((x, i) => ({ ...x, was: first[i] })), ...things(30)], {}, false)
  expect(all.slice(0, 18)).toEqual(first)
  distinct(all)
})
