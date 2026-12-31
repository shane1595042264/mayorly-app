import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WEEK, type UsageView } from '../shared/usage'

// The reader behind the AI tab, with stand-ins for whoever is asked.

vi.mock('./log', () => ({ log: { info: vi.fn(), warn: vi.fn() } }))
const { log } = await import('./log')
const { makePlans } = await import('./plans')
const { makeUsage } = await import('./usage')

const HOUR = 3_600_000
const T0 = new Date(2026, 11, 26, 11, 0).getTime()
const claude = (used: number, inMs: number) => ({ subscription_type: 'max', rate_limits_available: true, rate_limits: { seven_day: { utilization: used, resets_at: new Date(T0 + inMs).toISOString() } } })
const agy = (week: number, five: number) => ({ command: { data: { groups: [{ name: 'Gemini Models', buckets: [{ id: 'gemini-weekly', window: 'weekly', remaining_fraction: week / 100, reset_time: new Date(T0 + 160 * HOUR).toISOString() }, { id: 'gemini-5h', window: '5h', remaining_fraction: five / 100, reset_time: new Date(T0 + HOUR).toISOString() }] }] } } })
const chatgpt = (used: number, inMs: number) => ({ rateLimits: { planType: 'prolite', primary: { usedPercent: used, windowDurationMins: WEEK / 60_000, resetsAt: (T0 + inMs) / 1000 } } })

function shell(more: Partial<Parameters<typeof makeUsage>[0]> = {}, dataDir = mkdtempSync(join(tmpdir(), 'usage-'))) {
  const said: string[] = []
  const views: UsageView[] = []
  const answers = { claude: claude(40, 60 * HOUR) as unknown, chatgpt: chatgpt(10, 100 * HOUR) as unknown, gemini: null as unknown }
  const ask = vi.fn(async (id: 'claude' | 'chatgpt' | 'gemini') => {
    const a = answers[id]
    if (a instanceof Error) throw a
    return a
  })
  const gemini = vi.fn(async () => ({ text: 'Usage limits\nPRO\nCurrent usage\n0% used\nResets at 2:00 PM\nWeekly limit\nResets Dec 30 at 7:50 PM\n30% used' }))
  let ear: ((mic: string[] | null) => void) | null = null
  const u = makeUsage({ dataDir, ask, gemini, changed: (v) => void views.push(v), free: () => true, wants: () => true, battery: () => false, say: (t) => void said.push(t), listen: (f) => ((ear = f), () => (ear = null)), ...more })
  open.push(u)
  return { u, said, views, answers, ask, gemini, dataDir, hear: (mic: string[] | null) => ear?.(mic), deaf: () => ear === null }
}
const open: { stop(): void }[] = []
beforeEach(() => {
  vi.useFakeTimers({ now: T0 })
  vi.clearAllMocks()
})
afterEach(() => {
  open.splice(0).forEach((u) => u.stop())
  vi.useRealTimers()
})
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('what is left of the plans', () => {
  it('is read when the tab opens, and again only once it is old', async () => {
    const s = shell()
    const v = await s.u.look()
    expect(v.plans.map((p) => [p.id, p.is, p.limits[0].used])).toEqual([['claude', 'ready', 40], ['chatgpt', 'ready', 10], ['gemini', 'ready', 30]])
    await s.u.look()
    expect([s.ask.mock.calls.length, s.gemini.mock.calls.length]).toEqual([3, 1])
    await pass(2 * 60_000)
    await s.u.look()
    expect(s.ask.mock.calls.map(([id]) => id)).toEqual(['claude', 'chatgpt', 'gemini', 'chatgpt', 'gemini'])
    // Its page opens a tab, so that is looked at less.
    expect([s.gemini.mock.calls.length, s.u.view().plans[2].limits[0].used]).toEqual([1, 30])
    // Read again, by hand: all of them; pressed twice, once.
    await pass(10_000)
    await Promise.all([s.u.look(true), s.u.look(true)])
    await s.u.look(true)
    expect([s.ask.mock.calls.length, s.gemini.mock.calls.length]).toEqual([8, 2])
    // A plan came to its limit: they are asked again, and no tab is opened for it.
    await pass(60_000)
    await s.u.look('plans')
    expect([s.ask.mock.calls.length, s.gemini.mock.calls.length]).toEqual([11, 2])
  })
  it("has Gemini from Google's program, and the app's own allowance beside it", async () => {
    const s = shell()
    s.answers.gemini = agy(82, 30)
    const [, , g] = (await s.u.look()).plans
    expect([g.is, g.plan]).toEqual(['ready', 'Pro'])
    expect(g.limits.map((l) => [l.name, Math.round(l.used)])).toEqual([['Week', 18], ['5 hours', 70], ['Week, Gemini app', 30], ['5 hours, Gemini app', 0]])
    s.answers.gemini = agy(70, 10)
    s.gemini.mockRejectedValue(new Error('Aside fell over'))
    await pass(11 * 60_000)
    expect((await s.u.look()).plans[2].limits.map((l) => Math.round(l.used))).toEqual([30, 90, 30, 0])
  })
  it('is kept over a restart, and a reading that fails leaves the last one', async () => {
    const s = shell()
    await s.u.look()
    s.u.stop()
    const again = shell({}, s.dataDir)
    expect(again.u.view().plans[0]).toMatchObject({ is: 'ready', at: T0 })
    again.answers.claude = { subscription_type: null, rate_limits_available: false, rate_limits: null }
    again.answers.chatgpt = new Error('it stopped')
    await pass(HOUR)
    const [c, x] = (await again.u.look()).plans
    expect(c).toMatchObject({ is: 'out', plan: 'Max', at: T0 })
    expect(c.limits).toHaveLength(1)
    expect(x).toMatchObject({ is: 'failed', why: 'it stopped', at: T0 })
  })
  it('survives a file that is no more than half there', async () => {
    const s = shell()
    writeFileSync(join(s.dataDir, 'usage.json'), '{"plans":[{')
    expect(shell({}, s.dataDir).u.view().plans.map((p) => p.is)).toEqual(['unknown', 'unknown', 'unknown'])
  })
  it('keeps an early reset on disk and over a restart, and logs it just once', async () => {
    const s = shell()
    s.answers.chatgpt = chatgpt(36, WEEK)
    await s.u.look()
    const saved = (): UsageView['plans'] => JSON.parse(readFileSync(join(s.dataDir, 'usage.json'), 'utf8')).plans
    expect(saved()[1].limits[0].early).toBeUndefined()
    s.answers.chatgpt = new Error('no network')
    await pass(HOUR)
    await s.u.look()
    s.answers.chatgpt = chatgpt(0, WEEK)
    await pass(HOUR)
    await s.u.look()
    const early = { at: T0 + 2 * HOUR, after: T0, used: 36 }
    expect(saved()[1].limits[0].early).toEqual(early)
    expect(log.info).toHaveBeenCalledWith('[usage]', "ChatGPT's week began anew early, 36% was used.")
    s.u.stop()
    const again = shell({}, s.dataDir)
    expect(again.u.view().plans[1].limits[0].early).toEqual(early)
    again.answers.chatgpt = chatgpt(5, WEEK)
    await pass(HOUR)
    await again.u.look()
    expect(saved()[1].limits[0].early).toEqual(early)
    vi.setSystemTime(T0 + WEEK)
    again.answers.chatgpt = chatgpt(0, 2 * WEEK)
    await again.u.look()
    expect(saved()[1].limits[0].early).toBeUndefined()
    expect(vi.mocked(log.info).mock.calls.filter(([, text]) => String(text).includes('began anew early'))).toHaveLength(1)
  })
  it('says where there is nobody to ask', async () => {
    const s = shell({ ask: async () => null, gemini: async () => null, listen: undefined })
    const v = await s.u.look()
    expect([v.plans.map((p) => p.is), v.spells]).toEqual([['missing', 'missing', 'missing'], null])
  })
})

describe('for whoever has to pick one now', () => {
  it('those are read again that were read too long ago, once for all who ask, and no tab opens for it', async () => {
    const s = shell()
    await s.u.look()
    s.answers.chatgpt = chatgpt(44, 100 * HOUR)
    await s.u.fresh(['chatgpt', 'gemini'], 2 * 60_000)
    expect(s.ask).toHaveBeenCalledTimes(3)
    await pass(3 * 60_000)
    await Promise.all([s.u.fresh(['chatgpt', 'gemini'], 2 * 60_000), s.u.fresh(['chatgpt'], 2 * 60_000)])
    expect(s.ask.mock.calls.slice(3).map(([id]) => id)).toEqual(['chatgpt', 'gemini'])
    expect(s.u.view().plans[1].limits[0].used).toBe(44)
    expect(s.gemini).toHaveBeenCalledTimes(1)
  })
})

describe('by itself', () => {
  it('reads oftener who works for another one, and nobody else for it', async () => {
    let busy: ('chatgpt' | 'gemini')[] = ['chatgpt', 'gemini']
    const s = shell({ busy: () => busy })
    s.u.start()
    await pass(21 * 60_000)
    const times = (id: string) => s.ask.mock.calls.filter(([x]) => x === id).length
    expect([times('claude'), times('chatgpt'), times('gemini'), s.gemini.mock.calls.length]).toEqual([1, 5, 5, 1])
    busy = []
    await pass(20 * 60_000)
    expect([times('claude'), times('chatgpt')]).toEqual([2, 5])
  })
  it("reads every half hour, the Gemini app's page seldom, and not at all with nobody there", async () => {
    let there = true
    const s = shell({ free: () => there })
    s.u.start()
    await pass(1000)
    expect([s.ask.mock.calls.length, s.gemini.mock.calls.length]).toEqual([3, 1])
    await pass(61 * 60_000)
    expect([s.ask.mock.calls.length, s.gemini.mock.calls.length]).toEqual([9, 1])
    there = false
    await pass(10 * HOUR)
    expect(s.ask.mock.calls.length).toBe(9)
  })
  it('reads a lone wolf with nobody there too, for as long as it goes on being used, and often as it comes near its mark', async () => {
    let near = false
    const s = shell({ free: () => false, wolf: () => ({ id: 'claude', near }) })
    const asked = (id: string) => s.ask.mock.calls.filter(([x]) => x === id).length
    s.u.start()
    await pass(61 * 60_000)
    // Every half hour, and nobody else: they wait for it.
    expect([asked('claude'), asked('chatgpt'), asked('gemini'), s.gemini.mock.calls.length]).toEqual([3, 0, 0, 0])
    near = true
    await pass(30 * 60_000)
    expect(asked('claude')).toBe(9)
    // Two hours in which it did not move: nothing works there any more.
    await pass(31 * 60_000)
    const last = asked('claude')
    await pass(8 * HOUR)
    expect(asked('claude') - last).toBeLessThan(2)
  })
  it('goes on with it for as long as more of it is used', async () => {
    const s = shell({ free: () => false, wolf: () => ({ id: 'claude', near: false }) })
    s.u.start()
    for (let h = 1; h <= 6; h++) {
      await pass(HOUR)
      s.answers.claude = claude(40 + h, 60 * HOUR)
    }
    expect(s.u.view().plans[0].limits[0].used).toBe(45)
    expect(s.ask.mock.calls.every(([id]) => id === 'claude')).toBe(true)
  })
  it('reads half as often on a battery', async () => {
    const s = shell({ battery: () => true })
    s.u.start()
    await pass(1000)
    await pass(3 * HOUR)
    expect(s.ask.mock.calls.length).toBe(4 * 3)
  })
  it('says once a day before a week ends unused, and once more four hours before', async () => {
    const s = shell()
    s.answers.claude = claude(40, 30 * HOUR)
    s.u.start()
    await pass(5 * HOUR)
    expect(s.said).toEqual([])
    await pass(2 * HOUR)
    expect(s.said).toEqual(['Claude resets tomorrow 5 PM with 60% unused'])
    await pass(16 * HOUR)
    expect(s.said).toHaveLength(1)
    await pass(4 * HOUR)
    expect(s.said.slice(1)).toEqual(['Claude resets today 5 PM with 60% unused'])
    // A restart remembers it.
    s.u.stop()
    const again = shell({}, s.dataDir)
    again.answers.claude = s.answers.claude
    again.u.start()
    await pass(2 * HOUR)
    expect(again.said).toEqual([])
  })
  it('says nothing where it is turned off, or of a reading that is hours old', async () => {
    const off = shell({ wants: () => false })
    off.answers.claude = claude(40, 20 * HOUR)
    off.u.start()
    await pass(HOUR)
    expect(off.said).toEqual([])
    const s = shell()
    s.answers.claude = claude(40, 30 * HOUR)
    s.u.start()
    await pass(HOUR)
    s.answers.claude = new Error('no network')
    await pass(8 * HOUR)
    expect(s.said).toEqual([])
  })
})

describe('Skydive', () => {
  it('is counted for as long as it has the microphone, and nobody else', async () => {
    const s = shell()
    s.u.start()
    for (let i = 0; i < 12; i++) {
      s.hear(i < 6 ? ['app.mayorly.helper', 'com.openai.sky.dive'] : ['us.zoom.xos'])
      await pass(10_000)
    }
    s.hear(null)
    expect(s.u.view().spells).toEqual([[T0 - 10_000, T0 + 50_000]])
    s.u.stop()
    expect(s.deaf()).toBe(true)
    expect(JSON.parse(readFileSync(join(s.dataDir, 'usage.json'), 'utf8')).spells).toEqual([[T0 - 10_000, T0 + 50_000]])
  })
})

// The stand-ins are scripts, which Windows does not start by themselves.
describe.skipIf(process.platform === 'win32')("the makers' own programs", () => {
  function program(body: string) {
    const dir = mkdtempSync(join(tmpdir(), 'usage-'))
    const file = join(dir, 'it.cjs')
    writeFileSync(file, `#!${process.execPath}\nconst fs = require('node:fs'), dir = ${JSON.stringify(dir)}, say = (x) => console.log(JSON.stringify(x))\nrequire('node:readline').createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); fs.appendFileSync(dir + '/asked', l + '\\n'); ${body} }).on('close', () => setTimeout(() => { fs.writeFileSync(dir + '/ended', process.argv.slice(2).join(' ')); process.exit(0) }, 150))\n`)
    chmodSync(file, 0o755)
    mkdirSync(join(dir, 'ask'))
    return { dir, file }
  }
  const plansOf = (dir: string, claude: string | null, codex: string | null) => makePlans({ dir: join(dir, 'ask'), changed: () => {}, version: '0', find: { claude: async () => claude, chatgpt: async () => codex } })

  it('are asked for the figures alone, and Claude Code is left to end by itself', async () => {
    vi.useRealTimers()
    const c = program("say({ type: 'system' }); say({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { rate_limits_available: true } } })")
    const p = plansOf(c.dir, c.file, null)
    expect(await p.usage('claude')).toEqual({ rate_limits_available: true })
    expect(JSON.parse(readFileSync(join(c.dir, 'asked'), 'utf8'))).toEqual({ type: 'control_request', request_id: 'usage', request: { subtype: 'get_usage', skip_behaviors: true } })
    // It may be putting a renewed sign-in away: its answer is no reason to stop it.
    await vi.waitFor(() => expect(existsSync(join(c.dir, 'ended'))).toBe(true), 3000)
    expect(readFileSync(join(c.dir, 'ended'), 'utf8')).toContain('--safe-mode')
    expect(await p.usage('chatgpt')).toBeNull()
  })
  it('say why where they will not', async () => {
    vi.useRealTimers()
    const c = program("say({ type: 'control_response', response: { subtype: 'error', request_id: 'usage', error: 'Unsupported control request subtype' } })")
    await expect(plansOf(c.dir, c.file, null).usage('claude')).rejects.toThrow('Unsupported')
    const gone = program('process.exit(1)')
    await expect(plansOf(gone.dir, gone.file, null).usage('claude')).rejects.toThrow('did not say')
  })
  it("ask Google's for its figures only where it is signed in", async () => {
    vi.useRealTimers()
    const dir = mkdtempSync(join(tmpdir(), 'usage-'))
    const file = join(dir, 'agy.cjs')
    writeFileSync(file, `#!${process.execPath}\nconst fs = require('node:fs'), a = process.argv.slice(2).join(' '); fs.appendFileSync(${JSON.stringify(join(dir, 'asked'))}, a + '\\n')\nif (a === 'login --status') process.exit(fs.existsSync(${JSON.stringify(join(dir, 'in'))}) ? 0 : 1)\nconsole.error('a word of its own')\nconsole.log(fs.existsSync(${JSON.stringify(join(dir, 'odd'))}) ? 'Something else' : JSON.stringify({ status: 'SUCCESS', command: { name: 'usage' } }))\n`)
    chmodSync(file, 0o755)
    const p = makePlans({ dir, changed: () => {}, version: '0', find: { claude: async () => null, chatgpt: async () => null, gemini: async () => file } })
    expect(await p.usage('gemini')).toEqual({ signed: false })
    writeFileSync(join(dir, 'in'), '')
    expect(await p.usage('gemini')).toEqual({ status: 'SUCCESS', command: { name: 'usage' } })
    writeFileSync(join(dir, 'odd'), '')
    await expect(p.usage('gemini')).rejects.toThrow('did not say')
    expect(readFileSync(join(dir, 'asked'), 'utf8').trim().split('\n')).toEqual(['login --status', 'login --status', 'usage --json', 'login --status', 'usage --json'])
    p.end()
  })
  it('ask Codex once more where it went in the middle, as one does that was up for something else', async () => {
    vi.useRealTimers()
    const x = program("if (m.method === 'account/rateLimits/read') { if (!fs.existsSync(dir + '/fell')) { fs.writeFileSync(dir + '/fell', ''); process.exit(0) } say({ id: m.id, result: { rateLimits: 2 } }) } else if (m.id) say({ id: m.id, result: { account: null, data: [] } })")
    const p = plansOf(x.dir, null, x.file)
    expect(await p.usage('chatgpt')).toEqual({ rateLimits: 2 })
    p.end()
  })
  it('keep a Codex that is up for a look from going before it has said it', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const x = program("if (m.method === 'initialize') fs.appendFileSync(dir + '/starts', 'x'); if (m.method === 'account/rateLimits/read') say({ id: m.id, result: { rateLimits: 3 } }); else if (m.id) say({ id: m.id, result: { account: { type: 'chatgpt', planType: 'plus' }, data: [] } })")
    const p = plansOf(x.dir, null, x.file)
    await p.look()
    // Looked at, it goes after thirty seconds; asked in the last of them, it has thirty more.
    vi.advanceTimersByTime(29_000)
    const said = p.usage('chatgpt')
    vi.advanceTimersByTime(2_000)
    expect(await said).toEqual({ rateLimits: 3 })
    expect(readFileSync(join(x.dir, 'starts'), 'utf8')).toBe('x')
    p.end()
  })
  it('go through Codex the same way as a question does', async () => {
    vi.useRealTimers()
    const x = program("if (m.method === 'account/rateLimits/read') say({ id: m.id, result: { rateLimits: 1 } }); else if (m.id) say({ id: m.id, result: { account: null, data: [] } })")
    const p = plansOf(x.dir, null, x.file)
    expect(await p.usage('chatgpt')).toEqual({ rateLimits: 1 })
    p.end()
  })
})
