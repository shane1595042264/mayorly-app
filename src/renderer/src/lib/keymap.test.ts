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


describe('a key that came with an update', () => {
  it('stays with what somebody had given it to, and is the new action\'s for everybody else', async () => {
    const { YOUNG, keysFor } = await import('./keymap')
    for (const id of YOUNG) for (const key of keysFor(id, settings({}))) {
      const mine = settings({ 'list.clear': [key] })
      expect(keysFor(id, mine), id).not.toContain(key)
      expect(keysFor('list.clear', mine), id).toEqual([key])
      // Given to both on purpose, it is for the Keymap to say so.
      expect(keysFor(id, settings({ [id]: [key], 'list.clear': [key] })), id).toEqual([key])
      // Somewhere the two are never heard together it takes nothing from anybody.
      expect(keysFor(id, settings({ 'immersive.hold': [key] })), id).toContain(key)
    }
    expect(keysFor('list.down', settings({ 'list.clear': ['j'] }))).toContain('j')
  })

  it('is one of an action that is known as new: without that it would take a key from somebody', async () => {
    const { KEYS, YOUNG } = await import('./keymap')
    // What was there on 1 January 2027. Nothing is added here: a new action goes into YOUNG.
    const there: Record<string, string> = {
    immersive: 'hold chore another close',
    plus: 'ledger entry mode orders prev next pick couch apply deck close',
    capture: 'file start keep',
    find: 'start add down up',
    palette: 'run stay key down up more less',
    switcher: 'down up pick',
    deck: 'close prevTab nextTab tab keymap help undo redo',
    list: 'down up left right count top bottom go clear delete rename mark markDown markUp markAll due often tags wait estimate rush level twin copy print link file ledgerNext ledgerPrev moveDown moveUp new section market cues later blitz sort history restore trash view order byPlan keep plan close refresh search',
    field: 'title note step next file level section due from remind often tags wait takes sitting piece cue place alarm skip off recipe usual unfill watch talk',
    day: 'yes today tomorrow week leave done delete rest undo back',
    shelf: 'left right up down open edit new share couch back',
    cal: 'prevWeek nextWeek today pin new ask off dayOff longer shorter later all settings',
    move: 'left down up right bigger smaller corner done',
    keymap: 'search move bind reset remove close',
    }
    const known = new Set(Object.entries(there).flatMap(([scope, names]) => names.split(' ').map((n) => `${scope}.${n}`)))
    expect(KEYS.map((k) => k.id).filter((id) => !known.has(id) && !YOUNG.has(id))).toEqual([])
  })
})
