import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyState, migrate, reduce, type Action, type MayorlyState } from '@core/index'
import { IMPORT_BYTES, planOf, read } from '../shared/import'

const here = vi.hoisted(() => ({ native: false }))
vi.mock('./platform', () => ({ get native() { return here.native } }))
import { ACCEPT, fileOf, filesOf, handOver, ownIn, toOf, waysFor, wordOf } from './movein'

const NOW = Date.parse('2026-12-28T10:30:00-05:00')
const HERE = { today: '2026-12-28', tz: 'America/New_York' }
let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: NOW, newId: () => `n${++n}`, random: () => 0.5, device: 'phone-1' }).state, s)
const world = (...titles: string[]) => run(emptyState(), { type: 'ledger/create', name: 'Home', criterion: '', glyph: 'house' }, ...titles.map((t): Action => ({ type: 'entry/capture', text: `home: ${t}` })))
const phone = (s: MayorlyState) => ({ state: s, deviceId: 'phone-1', kept: 0, async snapshot() { this.kept++ }, dispatch(a: Action) { this.state = run(this.state, a); return [] as never } })
const open = (s: MayorlyState) => s.entries.filter((e) => !e.doneAt).map((e) => e.title).sort()

describe('a file out of the phone', () => {
  it('is what a computer writes, and is taken back whole', () => {
    const s = world('Clean the oven')
    const all = fileOf(s, 'all', NOW)
    expect([all.name, all.type]).toEqual(['Mayorly-2026-12-28.json', 'application/json'])
    const back = JSON.parse(all.text)
    expect(back.app).toBe('mayorly')
    expect(open(migrate(back.state ?? back)!)).toEqual(['Clean the oven'])
    // What only this device keeps to itself never leaves it.
    expect(back.state.here ?? null).toBeNull()
  })
  it('as a table and as a list, by their own names', () => {
    const s = world('Clean the oven')
    expect(fileOf(s, 'tasks', NOW).text).toContain('Clean the oven')
    expect(fileOf(s, 'markdown', NOW)).toMatchObject({ type: 'text/markdown', name: expect.stringMatching(/\.md$/), text: expect.stringContaining('- [ ] Clean the oven') })
    expect(fileOf(s, 'time', NOW)).toMatchObject({ type: 'text/csv', name: expect.stringMatching(/\.csv$/) })
  })
  describe('handed over', () => {
    afterEach(() => { vi.unstubAllGlobals(); here.native = false })
    const file = { name: 'a.csv', text: 'x', type: 'text/csv' }
    const nav = (share: () => Promise<void>, can = true) => {
      const wrote: string[] = []
      vi.stubGlobal('navigator', { canShare: () => can, share, clipboard: { writeText: async (t: string) => void wrote.push(t) } })
      return wrote
    }
    it("to iOS's own sheet, and a no there is no error", async () => {
      here.native = true
      const shared: unknown[] = []
      nav(async (...a: unknown[]) => void shared.push(...a))
      expect(await handOver(file)).toBe('shared')
      expect((shared[0] as { files: File[] }).files[0].name).toBe('a.csv')
      nav(async () => { throw Object.assign(new Error('no'), { name: 'AbortError' }) })
      expect(await handOver(file)).toBe('left')
    })
    it('as text where a phone shares no files', async () => {
      here.native = true
      const wrote = nav(async () => {}, false)
      expect([await handOver(file), wrote]).toEqual(['copied', ['x']])
    })
    it("into the downloads of a computer's browser", async () => {
      vi.stubGlobal('matchMedia', () => ({ matches: false }))
      nav(async () => { throw new Error('not asked') })
      const a = { href: '', download: '', click: vi.fn() }
      vi.stubGlobal('document', { createElement: () => a })
      vi.stubGlobal('URL', { createObjectURL: () => 'blob:1', revokeObjectURL: () => {} })
      expect([await handOver(file), a.download, a.click.mock.calls.length]).toEqual(['saved', 'a.csv', 1])
    })
  })
})

describe('files and lists into the phone', () => {
  it('reads what was picked as text, and not a film', async () => {
    const f = (name: string, text: string, size = text.length) => ({ name, size, arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer })
    expect(await filesOf([f('list.md', '- [ ] Clean the oven')])).toEqual([{ name: 'list.md', text: '- [ ] Clean the oven' }])
    await expect(filesOf([f('film.csv', 'x', IMPORT_BYTES + 1)])).rejects.toThrow('film.csv is too big')
    expect(ACCEPT).toContain('.csv')
    expect(ACCEPT).not.toMatch(/image|video|\*/)
  })
  it('offers each project a ledger, a new one, the tray, or to stay out', () => {
    const s = world()
    const plan = planOf(s, read('# Garden\n- [ ] Water the ferns\n', 'list.md', HERE), {}, NOW)
    const ways = waysFor(s, plan, plan.groups[0])
    expect(ways.map((w) => w.label)).toEqual(['Home', 'A new ledger', 'The tray', 'Leave them out'])
    for (const w of ways) expect(wordOf(toOf(w.word))).toBe(w.word)
  })
})

describe("Mayorly's own data into the phone", () => {
  // As the sheet does it: the file read by what is in it, and its state handed on.
  const other = () => read(fileOf(world('Water the ferns'), 'all', NOW).text, 'Mayorly-2026-12-28.json', HERE).state
  it('put together with what is here, with the way back', () => {
    const engine = phone(world('Clean the oven'))
    const { message, back } = ownIn(engine, other(), 'merge')
    expect([open(engine.state), message, engine.kept]).toEqual([['Clean the oven', 'Water the ferns'], 'Merged: 1 task was not here.', 1])
    back!()
    expect(open(engine.state)).toEqual(['Clean the oven'])
  })
  it('in the place of it, with the way back: tasks, ledgers and coins', () => {
    const was = run(world('Clean the oven', 'Fix the tap'), { type: 'desk/deploy', mode: 'pomodoro' })
    was.tokens.push({ id: 'c1', at: NOW, source: 'tomato', ledgerId: was.ledgers[0].id } as never)
    const engine = phone(was)
    const { message, back } = ownIn(engine, other(), 'replace')
    expect([open(engine.state), message]).toEqual([['Water the ferns'], 'Replaced: 1 task and 1 ledger now.'])
    back!()
    expect([open(engine.state), engine.state.ledgers.map((l) => l.id), engine.state.tokens.length]).toEqual([['Clean the oven', 'Fix the tap'], was.ledgers.map((l) => l.id), 1])
  })
  it('anything else is refused in words, and nothing is touched', () => {
    const engine = phone(world('Clean the oven'))
    const was = engine.state
    expect(ownIn(engine, { hello: 1 }, 'replace')).toEqual({ message: 'That file is not a Mayorly export.' })
    expect(engine.state).toBe(was)
  })
})
