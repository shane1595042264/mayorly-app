import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, DEFAULT_HOTKEYS, firstRunState, migrate, ownSettings, type Settings } from '@core/index'
import { describeTip, pressesTip, tip } from './tips'
import { hotkeyLabel } from './keys'

const settings: Settings = { ...DEFAULT_SETTINGS, hotkeys: { ...DEFAULT_HOTKEYS } }
const el = (attrs: Record<string, string>) => {
  const dataset: Record<string, string> = {}
  for (const [k, v] of Object.entries(attrs)) dataset[k.replace(/^data-/, '').replace(/-(\w)/g, (_, c: string) => c.toUpperCase())] = v
  return { dataset } as unknown as HTMLElement
}
const key = (k: string, more: Partial<KeyboardEvent> = {}) => ({ key: k, code: '', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...more }) as KeyboardEvent

describe('tips', () => {
  it('names the key a control also does, as bound now', () => {
    expect(describeTip(el(tip('deck.tab', 'open Shelf', '3')), settings)).toMatchObject({ keys: ['3'], does: 'open Shelf', hotkey: null })
    expect(describeTip(el(tip('deck.close')), settings)).toMatchObject({ does: 'close the deck', raw: ['Escape'] })
    const changed = { ...settings, keymap: { ...settings.keymap, 'deck.nextTab': ['l'] } }
    expect(describeTip(el(tip('deck.nextTab')), changed)?.raw).toEqual(['l'])
  })

  it('a global hotkey shows as its accelerator, and is known as one', () => {
    expect(describeTip(el(tip('hotkey:plus', 'open the swap menu')), settings)).toMatchObject({ raw: ['Alt+T'], hotkey: 'plus', does: 'open the swap menu' })
  })

  it('an auto switch rule shows its own key, and nothing while it has none', () => {
    // The label says Option on a Mac (the release build's tests run there), so the key is checked as stored.
    expect(describeTip(el(tip('hotkey:ruleAiPrompt')), settings)).toMatchObject({ raw: ['Alt+Shift+Q'], keys: [hotkeyLabel('Alt+Shift+Q')], hotkey: 'ruleAiPrompt', does: 'auto switch on AI prompts, on and off' })
    expect(describeTip(el(tip('hotkey:ruleStreamAd')), settings)).toBeNull()
    expect(describeTip(el(tip('hotkey:ruleStreamAd')), { ...settings, hotkeys: { ...settings.hotkeys, ruleStreamAd: 'Ctrl+Alt+A' } })?.raw).toEqual(['Ctrl+Alt+A'])
  })

  it('names nothing for an id it does not know', () => {
    expect(describeTip(el(tip('no.such.key')), settings)).toBeNull()
  })

  it('knows the key the tip asked for when it is pressed', () => {
    expect(pressesTip(key('3'), ['3'])).toBe(true)
    expect(pressesTip(key('4'), ['3'])).toBe(false)
    expect(pressesTip(key('Enter'), ['Enter'])).toBe(true)
    expect(pressesTip(key('Enter', { shiftKey: true }), ['Enter'])).toBe(false)
    expect(pressesTip(key('Enter', { shiftKey: true }), ['Shift+Enter'])).toBe(true)
    expect(pressesTip(key('G', { shiftKey: true }), ['G'])).toBe(true)
    expect(pressesTip(key('g'), ['G'])).toBe(false)
    expect(pressesTip(key('k'), ['j', 'k'])).toBe(true)
  })

  it('tips and the key echo are on by default and force mode waits to be asked for, each on its own key', () => {
    expect(settings.tips).toEqual({ on: true, force: false, echo: true, letters: true, rows: 'keys', digits: 'tabs' })
    expect(settings.hotkeys.tipsForce).toBe('Ctrl+Alt+.')
    expect(settings.hotkeys.tips).toBe('Ctrl+Alt+,')
  })
  it('a save from before the letters has them, and what nobody can choose is as at first', () => {
    const read = (tips: unknown) => migrate({ ...structuredClone(firstRunState(0, () => 'x')), settings: { ...settings, tips } })!
    // As a launch does it.
    const was = (tips: unknown) => ownSettings(read(tips), 'mac').settings.tips
    expect(read({ on: false, force: false, echo: true }).settings.tips.letters).toBe(true)
    expect(was({ on: false, force: false, echo: true })).toEqual({ on: false, force: false, echo: true, letters: true, rows: 'keys', digits: 'tabs' })
    expect(was({ on: true, force: false, echo: true, letters: false, rows: 'always', digits: 'rows' })).toMatchObject({ letters: false, rows: 'always', digits: 'rows' })
    expect(was({ on: true, force: false, echo: true, rows: 'sideways', digits: 4 })).toMatchObject({ letters: true, rows: 'keys', digits: 'tabs' })
  })
})
