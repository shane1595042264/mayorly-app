import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const layer = vi.hoisted(() => ({ key: vi.fn(), stop: vi.fn() }))
const listen = vi.hoisted(() => vi.fn(() => layer))
vi.mock('./keylayer', () => ({ listen }))
vi.mock('./platform', () => ({ web: true }))

const computer = Object.assign(new EventTarget(), { matches: false })
const kept = new Map<string, string>()
let stop: () => void

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  computer.matches = false
  kept.clear()
  vi.stubGlobal('matchMedia', () => computer)
  vi.stubGlobal('window', { setTimeout })
  vi.stubGlobal('document', new EventTarget())
  vi.stubGlobal('Element', class {})
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k), setItem: (k: string, v: string) => kept.set(k, v) })
})
afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks() })

function send(type = 'keydown', key = 'j', extra = {}) {
  const e = Object.assign(new Event(type, { cancelable: true }), { key, code: 'KeyJ', ...extra })
  document.dispatchEvent(e)
  return e
}

it('leaves a finger alone and keeps even the first step, digits and release while loading', async () => {
  const { keyboard, onWebKey } = await import('./webkeys')
  stop = onWebKey(vi.fn())
  await vi.advanceTimersByTimeAsync(6000)
  expect(keyboard()).toBe(false)
  expect(listen).not.toHaveBeenCalled()
  const events = [send(), send('keydown', '4', { code: 'Digit4' }), send('keyup')]
  await vi.dynamicImportSettled()
  expect(keyboard()).toBe(true)
  expect(listen).toHaveBeenCalledOnce()
  expect(layer.key.mock.calls.flat()).toEqual(events)
})

it('waits for idle on a computer and never takes a modified key or part of a composition', async () => {
  computer.matches = true
  const { onWebKey } = await import('./webkeys')
  stop = onWebKey(vi.fn())
  expect(listen).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(5000)
  await vi.dynamicImportSettled()
  expect(listen).toHaveBeenCalledOnce()
  for (const held of ['ctrlKey', 'altKey', 'metaKey', 'isComposing']) send('keydown', 'j', { [held]: true })
  send('keydown', 'j', { keyCode: 229 })
  expect(layer.key).not.toHaveBeenCalled()
})

it('keeps Keys in this browser and lets the settings row open help with the keys off', async () => {
  const { setKeys, onWebKey, openKeys } = await import('./webkeys')
  const command = vi.fn()
  kept.set('mayorly.keys', 'off')
  stop = onWebKey(command)
  send()
  openKeys()
  expect(command).toHaveBeenCalledWith('keys')
  expect(listen).not.toHaveBeenCalled()
  setKeys(true)
  await vi.dynamicImportSettled()
  send()
  setKeys(false)
  send()
  expect(layer.key).toHaveBeenCalledOnce()
  expect(kept.get('mayorly.keys')).toBe('off')
})
