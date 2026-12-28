import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./platform', () => ({ native: false }))

import type { FoundTask } from './outside'
import { pocketOf, type PocketPlugin } from './pocket'

// The page and what its native part did while it was closed.

const ferns: FoundTask = { id: 'e1', title: 'Water the ferns', place: 'Garden' }
const dishes: FoundTask = { id: 'e2', title: 'Do the dishes', place: 'Tray' }

function world() {
  const calls: string[] = []
  const w = {
    calls, tasks: [ferns], mark: null as { revision?: number; device?: string } | null, set: undefined as number | undefined, on: true,
    /** What the account has, once it can be asked. */
    account: null as number | null, again: 0, broken: false,
  }
  const plugin: PocketPlugin = {
    account: async ({ writer }) => void calls.push(`account ${writer ?? ''}`.trim()),
    since: async () => {
      const revision = w.set
      w.set = undefined
      return revision === undefined ? {} : { revision }
    },
    found: async ({ tasks }) => {
      if (w.broken) throw new Error('no index')
      calls.push(`found ${tasks.map((t) => t.title).join(', ')}`)
    },
    search: async () => ({ on: w.on }),
    setSearch: async ({ on }) => {
      calls.push(`search ${on ? 'on' : 'off'}`)
      return { on: (w.on = on) }
    },
  }
  const pocket = pocketOf({ plugin, tasks: () => w.tasks, mark: () => w.mark, fresh: async () => void (w.account !== null && (w.mark = { ...w.mark, revision: w.account })), again: () => { w.again += 1 } })
  return Object.assign(w, { pocket })
}

describe('what rings and shows, once Mayorly is looked at again', () => {
  it('is set anew by the page where its native part has set it meanwhile, and only there', async () => {
    const w = world()
    w.mark = { revision: 4 }
    await w.pocket.seen()
    expect(w.again).toBe(0)
    ;[w.set, w.account] = [6, 6]
    await w.pocket.seen()
    expect(w.again).toBe(1)
    await w.pocket.seen()
    w.pocket.changed()
    expect(w.again).toBe(1)
  })

  it('stays as it was set until the page knows as much: with no network its own is the older', async () => {
    const w = world()
    w.mark = { revision: 4 }
    w.set = 6
    await w.pocket.seen()
    w.pocket.changed()
    expect(w.again).toBe(0)
    w.mark = { revision: 7 }
    w.pocket.changed()
    expect(w.again).toBe(1)
  })
})

describe('the server is told', () => {
  it('of a sign-in, a sign-out and the name this page writes under, as soon as it has one', async () => {
    const w = world()
    await w.pocket.account()
    w.pocket.changed()
    w.mark = { revision: 1, device: 'ios-1a2b' }
    w.pocket.changed()
    w.pocket.changed()
    w.mark = null
    await w.pocket.account()
    expect(w.calls).toEqual(['account', 'account ios-1a2b', 'account'])
  })
})

describe("the phone's own search", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('hears of the open tasks once they rest, and only of others than before', async () => {
    const w = world()
    w.pocket.changed()
    w.tasks = [ferns, dishes]
    w.pocket.changed()
    await vi.advanceTimersByTimeAsync(4000)
    w.pocket.changed()
    await vi.advanceTimersByTimeAsync(4000)
    expect(w.calls).toEqual(['found Water the ferns, Do the dishes'])
    // Closed before they rest.
    w.tasks = [dishes]
    w.pocket.changed()
    await w.pocket.left()
    await vi.advanceTimersByTimeAsync(4000)
    expect(w.calls).toEqual(['found Water the ferns, Do the dishes', 'found Do the dishes'])
  })

  it('is told once more where it failed, and all of it once it is turned on again', async () => {
    const w = world()
    w.broken = true
    await w.pocket.left()
    w.broken = false
    await w.pocket.left()
    expect(w.calls).toEqual(['found Water the ferns'])
    expect(await w.pocket.setSearch(false)).toBe(false)
    expect(await w.pocket.setSearch(true)).toBe(true)
    expect(w.calls.slice(1)).toEqual(['search off', 'search on', 'found Water the ferns'])
  })
})

describe('the native part', () => {
  const swift = (name: string) => readFileSync(`mobile/ios/App/App/${name}.swift`, 'utf8')

  it('has the calls the page makes, and reads what the server answers by its names', () => {
    const plugin = swift('PocketPlugin')
    for (const name of ['account', 'since', 'found', 'search', 'setSearch'] satisfies (keyof PocketPlugin)[]) expect(plugin).toContain(`CAPPluginMethod(name: "${name}"`)
    const [refresh, server] = [swift('Refresh'), readFileSync('server/src/pocket.ts', 'utf8')]
    const outside = /export interface Outside \{([\s\S]*?)\n\}/.exec(server)![1]
    for (const [, key] of outside.matchAll(/^ {2}(\w+)\??:/gm)) expect(refresh).toMatch(new RegExp(`let ${key}: `))
    const bell = /export interface Bell \{([\s\S]*?)\n\}/.exec(readFileSync('src/phone/outside.ts', 'utf8'))![1]
    const alarm = /struct Alarm:[\s\S]*?\n    \}/.exec(swift('SiriServer'))![0]
    for (const [, key] of bell.matchAll(/^ {2}(\w+)\??:/gm)) expect(alarm).toMatch(new RegExp(`(let|var) ${key}: `))
    for (const key of Object.keys(ferns)) expect(swift('Found')).toMatch(new RegExp(`let ${key}: String`))
  })

  it('may wake up as Info.plist says, by the name it asks under', () => {
    const plist = readFileSync('mobile/ios/App/App/Info.plist', 'utf8')
    const task = /static let task = "([^"]+)"/.exec(swift('Refresh'))![1]
    expect(plist).toMatch(new RegExp(`<key>BGTaskSchedulerPermittedIdentifiers</key>\\s*<array>\\s*<string>${task}</string>`))
    for (const mode of ['fetch', 'remote-notification']) expect(plist).toContain(`<string>${mode}</string>`)
  })
})
