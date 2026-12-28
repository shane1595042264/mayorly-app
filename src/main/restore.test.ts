import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountCopy } from '../core/index'
import { Engine } from './engine'
import { copyKeeper } from './restore'
import { Store } from './store'

// The copies by hand: the list, a look into one, and one put back, over the real store and engine in a folder of their own.

let dir: string
const NOW = Date.UTC(2026, 11, 22, 15)
const titles = (e: Engine) => e.state.entries.map((x) => x.title).sort()

function on(ask: (path: string) => Promise<unknown> = async () => { throw new Error('not signed in') }, account = false) {
  const store = new Store(dir)
  const engine = new Engine(store, { id: 'mac', name: 'mac' })
  const asked: string[] = []
  const copies = copyKeeper({
    backups: store.backups, names: () => store.list(), state: () => engine.state, account: () => account,
    ask: (path) => (asked.push(path), ask(path)),
    keep: () => engine.snapshot('before-restore'),
    take: (state) => void engine.dispatch({ type: 'sync/replace', state }),
  })
  return { store, engine, copies, asked }
}

describe('the copies by hand', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    dir = mkdtempSync(join(tmpdir(), 'mayorly-copies-'))
    for (const m of ['error', 'warn', 'info', 'log'] as const) vi.spyOn(console, m).mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })

  it('lists what there is, the newest first, with how many tasks and how many open, and says so of one that is no copy', async () => {
    const { engine, copies, store } = on()
    engine.act({ type: 'entry/capture', text: 'water the ferns' })
    engine.act({ type: 'entry/capture', text: 'call the dentist' })
    engine.act({ type: 'entry/complete', id: engine.state.entries[0].id })
    engine.snapshot('before-sync')
    writeFileSync(join(store.backups, 'mayorly-day-2026-12-20.json'), '{"state": {"entr')
    const at = new Date(NOW - 2 * 86_400_000)
    utimesSync(join(store.backups, 'mayorly-day-2026-12-20.json'), at, at)
    const { here, account } = await copies.list()
    expect(account).toBeNull()
    expect(here.find((c) => c.why === 'before-sync')).toMatchObject({ from: 'here', tasks: 2, open: 1, bytes: expect.any(Number) })
    expect(here.at(-1)).toMatchObject({ id: 'mayorly-day-2026-12-20.json', why: 'day', tasks: null, open: null })
    await expect(copies.look('mayorly-day-2026-12-20.json')).rejects.toThrow()
    // Only what is in the list is a file of ours.
    await expect(copies.look('../mayorly.json')).rejects.toThrow('no longer there')
  })

  it('says what putting it back would come to, and puts it back with a copy of what was there', async () => {
    const { engine, copies, store } = on()
    engine.act({ type: 'entry/capture', text: 'water the ferns' })
    engine.act({ type: 'entry/capture', text: 'call the dentist' })
    const [ferns, dentist] = engine.state.entries
    engine.snapshot('before-sync')
    const old = store.list().find((n) => n.includes('before-sync'))!
    engine.act({ type: 'entry/delete', id: ferns.id })
    engine.act({ type: 'entry/complete', id: dentist.id })
    engine.act({ type: 'entry/capture', text: 'buy stamps' })
    engine.dispatch({ type: 'settings/update', patch: { hudScale: 1.3 } })
    const look = await copies.look(old)
    expect(look).toMatchObject({ tasks: 2, open: 2, of: { back: 1, gone: 1, reopened: 1 } })
    expect([look.back[0], look.gone[0].title, look.reopened[0].title]).toEqual([{ id: ferns.id, title: 'water the ferns', what: 'task', note: 'in the trash now' }, 'buy stamps', 'call the dentist'])

    const { tasks, was } = await copies.putBack(old)
    expect([tasks, titles(engine)]).toEqual([2, ['call the dentist', 'water the ferns']])
    expect(engine.state.entries.every((e) => e.doneAt === null)).toBe(true)
    expect(engine.state.trash).toEqual([])
    // What is this computer's own is not a copy's to say.
    expect(engine.state.settings.hudScale).toBe(1.3)
    expect(JSON.parse(readFileSync(join(store.backups, was!), 'utf8')).state.entries.map((e: { title: string }) => e.title).sort()).toEqual(['buy stamps', 'call the dentist'])
    // And back again, by the same way.
    await copies.putBack(was!)
    expect(titles(engine)).toEqual(['buy stamps', 'call the dentist'])
  })

  it('changes nothing when no copy of what is here can be made first', async () => {
    const { engine, copies, store } = on()
    engine.act({ type: 'entry/capture', text: 'water the ferns' })
    engine.snapshot('before-sync')
    const old = store.list().find((n) => n.includes('before-sync'))!
    engine.act({ type: 'entry/capture', text: 'buy stamps' })
    vi.spyOn(engine, 'snapshot').mockReturnValue(null)
    await expect(copies.putBack(old)).rejects.toThrow('Nothing was changed')
    expect(titles(engine)).toEqual(['buy stamps', 'water the ferns'])
  })

  it('has the account\'s too, asks for one only as it is looked into, and still shows its own when the server does not answer', async () => {
    const other = on().engine
    other.act({ type: 'entry/capture', text: 'wash the dishes' })
    const doc = accountCopy(other.state)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir)
    let down = false
    const { engine, copies, asked } = on(async (path) => {
      if (down) throw new Error('The server answered 503')
      return path === '/sync/history' ? { copies: [{ revision: 41, writtenAt: '2026-12-20T09:00:00.000Z', bytes: 900, why: 'day' }] } : { revision: 41, state: doc }
    }, true)
    engine.act({ type: 'entry/capture', text: 'buy stamps' })
    const list = await copies.list()
    expect(list.account).toEqual([{ id: 'account:41', from: 'account', at: Date.UTC(2026, 11, 20, 9), why: 'day', bytes: 900, tasks: null, open: null }])
    expect(asked).toEqual(['/sync/history'])
    expect((await copies.look('account:41')).back.map((x) => x.title)).toContain('wash the dishes')
    await copies.putBack('account:41')
    // Asked for once: what was looked at is what goes in.
    expect([asked, titles(engine)]).toEqual([['/sync/history', '/sync/history/41'], ['wash the dishes']])
    down = true
    expect(await copies.list()).toMatchObject({ account: [], error: 'The server answered 503' })
    expect(readdirSync(join(dir, 'backups')).some((n) => n.includes('before-restore'))).toBe(true)
  })
})
