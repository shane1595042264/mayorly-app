import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// What a power cut would find: a system puts names and what is in the files on the disk when it likes, and in an order
// of its own, but for what it was told to finish first. So the order of the calls is what there is to hold.

const did: string[] = []
const open = new Map<number, string>()
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return {
    ...fs,
    writeFileSync: (file: string, text: string) => {
      fs.writeFileSync(file, text)
      did.push(`write ${basename(file)}`)
    },
    copyFileSync: (from: string, to: string) => {
      fs.copyFileSync(from, to)
      did.push(`copy ${basename(to).replace(/\d{4}-.*?Z|\d{4}-\d\d-\d\d/, 'then')}`)
    },
    openSync: (file: string, how: string) => {
      const fd = fs.openSync(file, how)
      open.set(fd, basename(file).replace(/\d{4}-.*?Z|\d{4}-\d\d-\d\d/, 'then').replace(/^mayorly-disk-.*/, 'the folder'))
      return fd
    },
    fsyncSync: (fd: number) => {
      fs.fsyncSync(fd)
      did.push(`onto the disk: ${open.get(fd)}`)
    },
    renameSync: (from: string, to: string) => {
      fs.renameSync(from, to)
      did.push(`rename to ${basename(to).replace(/\d{4}-.*?Z|\d{4}-\d\d-\d\d/, 'then')}`)
    },
  }
})
const { Store } = await import('./store')
const { firstRunState, reduce } = await import('@core/index')

let dir = ''
let n = 0
const state = () => firstRunState(Date.now(), () => `id${++n}`)
const folder = (name: string) => (process.platform === 'win32' ? [] : [`onto the disk: ${name}`])

describe('a save as the power goes', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 28, 9) })
    dir = mkdtempSync(join(tmpdir(), 'mayorly-disk-'))
    did.length = 0
  })
  afterEach(() => {
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })

  it('is on the disk whole before it takes the place of the last one, and so is the copy of the day', () => {
    const store = new Store(dir)
    store.save(state(), 1)
    expect(store.flush()).toBe(true)
    expect(did).toEqual([
      'write mayorly.json.tmp', 'onto the disk: mayorly.json.tmp', 'rename to mayorly.json', ...folder('the folder'),
      'copy mayorly-day-then.json.tmp', 'onto the disk: mayorly-day-then.json.tmp', 'rename to mayorly-day-then.json', ...folder('backups'),
    ])
    did.length = 0
    store.backup('before-sync')
    expect(did.slice(0, 3)).toEqual(['copy mayorly-before-sync-then.json.tmp', 'onto the disk: mayorly-before-sync-then.json.tmp', 'rename to mayorly-before-sync-then.json'])
    expect(store.list()).toHaveLength(2)
  })

  it('waits for no disk over a heartbeat, which is no loss', () => {
    const store = new Store(dir)
    const ctx = { now: Date.now(), newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }
    const running = reduce(state(), { type: 'entry/capture', text: 'water the ferns', start: true }, ctx).state
    store.save(running, 1)
    store.flush()
    did.length = 0
    store.save(running, Date.now())
    expect(did).toEqual(['write beat.json.tmp', 'rename to beat.json'])
    // One that came back empty is not gone by, and the save is.
    writeFileSync(join(dir, 'beat.json'), '')
    const again = new Store(dir)
    expect(again.load(() => 'id')).toMatchObject({ lastBeat: 1, state: { desk: { status: 'running' } } })
    expect(readFileSync(join(dir, 'mayorly.json'), 'utf8')).toContain('water the ferns')
  })
})
