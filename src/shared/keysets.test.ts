import { describe, expect, it } from 'vitest'
import { DEFAULT_HOTKEYS, type HotkeyAction } from '@core/index'
import { comboOf, twinOf } from './accelerator'
import { keySets, lossesOf, planSet, setOf, type Hotkeys, type KeySetId } from './keysets'

const BOTH = [true, false]
const set = (id: KeySetId, mac: boolean) => keySets(mac).find((x) => x.id === id)!.keys
/** What the shell holds for a moment beside them: a reminder's two. */
const RINGS = ['Alt+Shift+Enter', 'Alt+Shift+Backspace']
const used = (keys: Hotkeys) => Object.values(keys).filter(Boolean).map(comboOf)

describe('the sets', () => {
  it('has every action in each of them, and no key twice', () => {
    for (const mac of BOTH) for (const { id, keys } of keySets(mac)) {
      expect(Object.keys(keys).sort(), id).toEqual(Object.keys(DEFAULT_HOTKEYS).sort())
      const all = [...used(keys), ...RINGS.map(comboOf)]
      expect(new Set(all).size, `${id} ${mac ? 'mac' : 'pc'}`).toBe(all.length)
    }
  })
  it("has today's keys as the first, and the same actions on keys in the second", () => {
    for (const mac of BOTH) {
      expect(set('option', mac)).toEqual(DEFAULT_HOTKEYS)
      for (const a of Object.keys(DEFAULT_HOTKEYS) as HotkeyAction[]) expect(!!set('control', mac)[a], a).toBe(!!DEFAULT_HOTKEYS[a])
    }
  })
  it('keeps the essentials to five: the box with everything among them, and the way out of gaming mode', () => {
    for (const mac of BOTH) expect(Object.entries(set('few', mac)).filter(([, k]) => k).map(([a]) => a).sort()).toEqual(['capture', 'deck', 'gaming', 'palette', 'pause'])
  })
  it('puts nothing beside a password box out of reach on a Mac', () => {
    // Control is in each already, so none needs a twin.
    for (const k of Object.values(set('control', true)).filter(Boolean)) expect(twinOf(k), k).toBeNull()
  })
})

describe('what a keyboard could not type with them', () => {
  it("says which letters today's take on a Mac", () => {
    const by = Object.fromEntries(lossesOf(DEFAULT_HOTKEYS, true).map((l) => [l.name, l.keys]))
    expect(by.Polish.map((k) => k.types)).toEqual(['ą', 'ć', 'Ę', 'ń', 'Ń', 'ó', 'ś', 'Ź', 'Ż'])
    expect(by.Polish.find((k) => k.types === 'ń')!.key).toBe('Alt+N')
    expect(by.German.map((k) => k.types)).toEqual(['ñ'])
    expect(by['US and British'].map((k) => k.types)).toContain('ü')
  })
  it('takes no letter with Option on a PC, where AltGr types', () => {
    expect(lossesOf(DEFAULT_HOTKEYS, false)).toEqual([])
  })
  it('takes none on any Mac in the other two', () => {
    expect(lossesOf(set('control', true), true)).toEqual([])
    expect(lossesOf(set('few', true), true)).toEqual([])
    expect(lossesOf(set('few', false), false)).toEqual([])
  })
  it('takes none on a PC but from the two that type nearly every letter so', () => {
    expect(lossesOf(set('control', false), false).map((l) => l.name)).toEqual(['Czech, Slovak, Hungarian and Croatian', 'US International'])
  })
  it('hears of a key the person set too', () => {
    expect(lossesOf({ ...set('few', true), find: 'Option+L' }, true)).toEqual([{ name: 'Polish', keys: [{ key: 'Option+L', types: 'ł' }] }, { name: 'German', keys: [{ key: 'Option+L', types: '@' }] }])
    expect(lossesOf({ ...set('few', false), find: 'Control+Alt+Q' }, false).map((l) => l.name)).toContain('German')
  })
})

describe('taking one on', () => {
  it('knows which one somebody is on, with a few of their own among it', () => {
    for (const mac of BOTH) for (const { id, keys } of keySets(mac)) {
      expect(setOf(keys, mac).id).toBe(id)
      expect(setOf({ ...keys, find: 'Alt+Shift+9', eyes: '' }, mac).id).toBe(id)
    }
  })
  it('changes what is another key, and nothing on the set one has', () => {
    for (const mac of BOTH) {
      expect(planSet(DEFAULT_HOTKEYS, 'option', mac)).toEqual({ next: DEFAULT_HOTKEYS, changes: [], own: [], without: [] })
      const p = planSet(DEFAULT_HOTKEYS, 'few', mac)
      expect(p.next).toEqual(set('few', mac))
      expect(p.changes.find((c) => c.action === 'capture')).toEqual({ action: 'capture', from: 'Alt+N', to: 'Alt+J' })
      expect(p.changes.find((c) => c.action === 'deck')).toBeUndefined()
      // And back.
      expect(planSet(p.next, 'option', mac).next).toEqual(DEFAULT_HOTKEYS)
    }
  })
  it('leaves what the person set, a key they took away too, and says so', () => {
    const mine = { ...DEFAULT_HOTKEYS, find: 'F7', chore: '' }
    const p = planSet(mine, 'control', true)
    expect(p.own).toEqual([{ action: 'find', key: 'F7' }, { action: 'chore', key: '' }])
    expect(p.next).toMatchObject({ find: 'F7', chore: '', plus: 'Ctrl+Alt+T' })
    const all = planSet(mine, 'control', true, { all: true })
    expect(all.own).toEqual([])
    expect(all.next).toEqual(set('control', true))
    expect(all.changes.find((c) => c.action === 'find')).toEqual({ action: 'find', from: 'F7', to: 'Ctrl+Alt+F' })
  })
  it('gives no key twice: what is on one of theirs stays there, and the other keeps the one it has', () => {
    const p = planSet({ ...DEFAULT_HOTKEYS, find: 'Option+J' }, 'few', true)
    expect(p.without).toEqual([{ action: 'capture', key: 'Alt+J', by: 'find' }])
    expect(p.next).toMatchObject({ find: 'Option+J', capture: 'Alt+N' })
    const line = planSet(DEFAULT_HOTKEYS, 'few', true, { others: [{ key: 'alt+j', title: 'Focus on Garden' }] })
    expect(line.without).toEqual([{ action: 'capture', key: 'Alt+J', by: { title: 'Focus on Garden' } }])
    expect(line.next.capture).toBe('Alt+N')
    for (const keys of [p.next, line.next]) expect(new Set(used(keys)).size).toBe(used(keys).length)
  })
  it('never ends with two on one key, whatever somebody has set', () => {
    // Every shortcut of theirs put on every key of every set, one at a time.
    for (const mac of BOTH) for (const { keys } of keySets(mac)) for (const to of ['option', 'control', 'few'] as const) for (const k of new Set(Object.values(keys))) for (const a of ['find', 'eyes'] as const) {
      const now = { ...DEFAULT_HOTKEYS, [a]: k }
      if (new Set(used(now)).size !== used(now).length) continue
      const { next } = planSet(now, to, mac)
      expect(used(next).length, `${a} on ${k} to ${to}`).toBe(new Set(used(next)).size)
      if (k !== DEFAULT_HOTKEYS[a]) expect(next[a]).toBe(k)
    }
  })
})
