import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HotkeyAction } from '@core/index'

/** Stands in for macOS: what is registered, and what another program holds. */
const held = new Map<string, () => void>()
const refused = new Set<string>()
vi.mock('electron', () => ({
  globalShortcut: {
    register: (k: string, run: () => void) => {
      if (k === 'throws') throw new Error('not an accelerator')
      if (held.has(k) || refused.has(k)) return false
      held.set(k, run)
      return true
    },
    unregister: (k: string) => void held.delete(k),
    unregisterAll: () => held.clear(),
  },
}))
const { dropHotkeys, hearAlso, holdTwins, registerHotkeys, shortcutFor } = await import('./hotkeys')

const did: string[] = []
const on = (platform: string) => Object.defineProperty(process, 'platform', { value: platform })
const set = (keys: Partial<Record<HotkeyAction, string>>, extra: { key: string; run: () => void }[] = []) =>
  registerHotkeys(keys as Record<HotkeyAction, string>, Object.fromEntries(Object.keys(keys).map((k) => [k, () => did.push(k)])) as unknown as Record<HotkeyAction, () => void>, extra)
/** The keyboard is guarded, with these programs running. */
const guarded = (...running: string[]) => holdTwins({ all: true, running })
const press = (k: string) => (held.get(k)?.(), did.splice(0))
beforeEach(() => {
  held.clear()
  refused.clear()
  did.length = 0
  on('darwin')
})

describe("shortcuts of other apps that Mayorly hears as well", () => {
  const hear = (...keys: string[]) => hearAlso(keys.map((key) => ({ key, run: () => did.push(key) })))
  it('are held beside its own on a Mac, never one of its own twice, and go with the rest', () => {
    set({ switch: 'Alt+Q' })
    hear('Alt+Space', 'Alt+Q', 'Alt+Space')
    expect([...held.keys()]).toEqual(['Alt+Q', 'Alt+Space'])
    expect([press('Alt+Space'), press('Alt+Q')]).toEqual([['Alt+Space'], ['switch']])
    // They are no shortcuts of Mayorly's: they get no twin.
    guarded()
    expect([...held.keys()]).not.toContain('Ctrl+Alt+Space')
    hear('Alt+K')
    expect([...held.keys()].filter((k) => !k.startsWith('Ctrl'))).toEqual(['Alt+Q', 'Alt+K'])
    dropHotkeys()
    expect([...held.keys()]).toEqual([])
  })
  it('are never asked for on Windows, which gives a shortcut to one program alone', () => {
    on('win32')
    set({ switch: 'Alt+Q' })
    hear('Alt+Space')
    expect([...held.keys()]).toEqual(['Alt+Q'])
  })
})

describe('shortcuts on a Mac', () => {
  it('answer with Control added while the keyboard is guarded, by the same command, and not a moment longer', () => {
    const used: number[] = []
    expect(set({ switch: 'Alt+Q', drawer: 'Alt+Shift+R', tips: 'Ctrl+Alt+,', pause: '' })).toEqual([])
    expect([...held.keys()]).toEqual(['Alt+Q', 'Alt+Shift+R', 'Ctrl+Alt+,'])
    expect(holdTwins({ all: true, running: [], used: () => used.push(1) })).toEqual(['Alt+Q', 'Alt+Shift+R'])
    expect([...held.keys()]).toEqual(['Alt+Q', 'Alt+Shift+R', 'Ctrl+Alt+,', 'Ctrl+Alt+Q', 'Ctrl+Alt+Shift+R'])
    expect([press('Alt+Q'), press('Ctrl+Alt+Q'), press('Ctrl+Alt+Shift+R')]).toEqual([['switch'], ['switch'], ['drawer']])
    expect(used.length).toBe(2)
    // Yours are never let go meanwhile, not for a moment.
    const plain = held.get('Alt+Q')
    expect(holdTwins({ all: false, running: [] })).toEqual([])
    expect([[...held.keys()], held.get('Alt+Q') === plain]).toEqual([['Alt+Q', 'Alt+Shift+R', 'Ctrl+Alt+,'], true])
  })
  it('that you set yourself win over a twin, however they are spelled', () => {
    set({ switch: 'Alt+Q', deck: 'Option+Control+q' })
    expect(guarded()).toEqual([])
    expect([...held.keys()]).toEqual(['Alt+Q', 'Option+Control+q'])
    expect(press('Option+Control+q')).toEqual(['deck'])
  })
  it('of a recipe have one as well, and its key is the recipe\'s alone', () => {
    set({ switch: 'Alt+Q' }, [{ key: 'Alt+Q', run: () => did.push('recipe') }])
    guarded()
    expect([press('Alt+Q'), press('Ctrl+Alt+Q')]).toEqual([['recipe'], ['recipe']])
  })
  it('leave a window manager its keys while it runs, also one that starts meanwhile, and VoiceOver all of them', () => {
    set({ clear: 'Alt+C', switch: 'Alt+Q' })
    expect(guarded()).toEqual(['Alt+C', 'Alt+Q'])
    expect(guarded('com.knollsoft.Rectangle')).toEqual(['Alt+Q'])
    expect([...held.keys()]).toEqual(['Alt+C', 'Alt+Q', 'Ctrl+Alt+Q'])
    expect(guarded('voiceover')).toEqual([])
    expect(guarded()).toEqual(['Alt+C', 'Alt+Q'])
  })
  it('have none while nobody can say what runs', () => {
    set({ clear: 'Alt+C' })
    expect(holdTwins({ all: true, running: null })).toEqual([])
    expect([...held.keys()]).toEqual(['Alt+C'])
  })
  it('have a twin at any time where macOS refused them, and a twin refused is no failure of yours', () => {
    refused.add('Alt+Q').add('Ctrl+Alt+P')
    expect(set({ switch: 'Alt+Q', pause: 'Alt+P' })).toEqual(['Alt+Q'])
    expect(holdTwins({ all: false, running: [] })).toEqual(['Alt+Q'])
    expect(guarded()).toEqual(['Alt+Q'])
    expect([...held.keys()]).toEqual(['Alt+P', 'Ctrl+Alt+Q'])
  })
  it('that are two on one press have the twin of the first', () => {
    set({ switch: 'Alt+Q', pause: 'Option+q' })
    expect(guarded()).toEqual(['Alt+Q'])
    expect(press('Ctrl+Alt+Q')).toEqual(['switch'])
  })
  it('have none with that turned off, nor while Settings listens for a new one', () => {
    set({ switch: 'Alt+Q' })
    guarded()
    expect(holdTwins(null)).toEqual([])
    expect([...held.keys()]).toEqual(['Alt+Q'])
    dropHotkeys()
    expect([guarded(), held.size, shortcutFor('Alt+Q', true)]).toEqual([[], 0, null])
  })
  it('run from a window of Mayorly\'s own, where macOS sends the press while it guards the keyboard', () => {
    set({ switch: 'Alt+Q', deck: 'Ctrl+Alt+P', pause: 'Alt+P' })
    const does = (accelerator: string, withControl = true) => (shortcutFor(accelerator, withControl)?.(), did.splice(0))
    expect([does('Alt+Q'), does('Ctrl+Alt+Q'), does('Ctrl+Alt+Q', false), does('Alt+E'), does('Alt+Shift+Q')]).toEqual([['switch'], ['switch'], [], [], []])
    // One of yours before another's twin.
    expect(does('Ctrl+Alt+P')).toEqual(['deck'])
  })
})

describe('shortcuts elsewhere', () => {
  it('have no twins: Windows holds nothing back', () => {
    on('win32')
    expect(set({ switch: 'Alt+Q', find: 'Cmd+Alt+F' })).toEqual([])
    expect(guarded()).toEqual([])
    expect([...held.keys()]).toEqual(['Alt+Q', 'Ctrl+Alt+F'])
  })
  it('say which could not be had', () => {
    on('win32')
    refused.add('Alt+Q')
    expect(set({ switch: 'Alt+Q', pause: 'throws' })).toEqual(['Alt+Q', 'throws'])
  })
})
