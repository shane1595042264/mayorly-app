import { describe, expect, it, vi } from 'vitest'
import { asking, asNow, capture, clearEntry, coinsView, deskView, pauseDesk, resumeDesk, search, startNamed, startTask, ToolError } from './account.js'
import { controlDesk, createEntry, deleteEntry, deleteLedger, market, moveToCouch, removeCouchItem, startMode, updateEntry, updateLedger } from './edit.js'
import { balance, emptyState, onDeskId, reduce, unheld } from './core.js'
import { hold } from '../live.js'

type MayorlyState = ReturnType<typeof emptyState>
type Action = Parameters<typeof reduce>[1]

// What an AI agent's act on the desk starts from: the document is a little behind the computer that runs it,
// or a night behind one that was closed, and the prompt itself may just have switched it.

const T0 = Date.parse('2026-12-22T15:00:00Z')
const MIN = 60_000
let n = 0
const as = (device: string, s: MayorlyState, now: number, ...actions: Action[]) =>
  actions.reduce((x, a) => reduce(x, a, { now, newId: () => `a${++n}`, random: () => 0.5, device }).state, s)

/** A computer of its own for each test: what the server knows of one is kept for as long as it runs. */
function account({ coins = 0, id = `mac-${++n}` } = {}) {
  let s = as(id, emptyState(), T0 - 60 * MIN, { type: 'ledger/create', name: 'Work', criterion: 'The job' } as Action, { type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, autoStartFocus: true, autoStartRest: true } } as Action,
    { type: 'entry/capture', text: 'Write the report' }, { type: 'entry/capture', text: 'Letter to Ann' }, { type: 'entry/capture', text: '写周报' }, { type: 'leisure/add', title: 'Hades' })
  if (coins) s = { ...s, tokens: [{ id: 'gift', at: T0 - 60 * MIN, amount: coins, reason: 'harvest', tomatoes: coins, sittingId: 'old' }] }
  const find = (title: string) => (s.entries.find((e) => e.title === title) ?? s.leisure.find((x) => x.title === title))!.id
  const pick = (title: string): Action => (s.leisure.some((x) => x.title === title) ? { type: 'desk/select', leisureId: find(title) } : { type: 'desk/select', entryId: find(title) })
  return { id, s, find, pick, act: (x: MayorlyState, now: number, ...a: Action[]) => as(id, x, now, { type: 'desk/claim', name: 'MacBook' }, ...a) }
}
const minutes = (s: MayorlyState, id: string, now: number) => Math.round(s.segments.filter((x) => x.entryId === id || x.leisureId === id).reduce((ms, x) => ms + (x.end ?? now) - x.start, 0) / MIN)
/** The computer held a request until `from`, and none since; `ahead`: how far its clock runs ahead. */
function heardUntil(id: string, from: number, ahead = 0) {
  vi.useFakeTimers()
  vi.setSystemTime(from)
  hold('', 'mac', { computer: id, clock: from + ahead })!.end()
  vi.useRealTimers()
}
const docOf = (r: { doc: unknown }) => r.doc as MayorlyState
const refused = (fn: () => unknown) => {
  try {
    fn()
  } catch (e) {
    expect(e).toBeInstanceOf(ToolError)
    return (e as Error).message
  }
  throw new Error('it was not refused')
}

describe('an edit of what the desk is not on', () => {
  /** A Mac at work through a cut of its network from `T0 + 1`, an agent's `doc` written at 60, and the Mac back at 120. */
  function cutOff(a: ReturnType<typeof account>, mac: MayorlyState, edit: (doc: MayorlyState, now: number) => { doc: unknown }) {
    heardUntil(a.id, T0 + MIN)
    const wrote = docOf(edit(JSON.parse(JSON.stringify(mac)) as MayorlyState, T0 + 60 * MIN))
    let s = mac
    for (let t = T0 + MIN; t <= T0 + 120 * MIN; t += MIN) s = as(a.id, s, t, { type: 'desk/tick' })
    const back = reduce(s, { type: 'sync/merge', state: wrote, syncedAt: T0 + MIN, base: mac, agent: 'Claude', computer: true }, { now: T0 + 120 * MIN + 1000, newId: () => `a${++n}`, random: () => 0.5, device: a.id }).state
    return { wrote, back }
  }
  const nonstop = (a: ReturnType<typeof account>) => ({ ...a, s: as(a.id, a.s, T0 - MIN, { type: 'settings/update', patch: { shortRestMin: 0, longRestMin: 0 } }) })

  it('leaves the desk alone when the task it clears is only parked, and takes nothing from a Mac at work without a network', () => {
    const a = nonstop(account({ coins: 9 }))
    // The report for ten minutes, put aside for a sitting of its own on the letter.
    let mac = a.act(a.s, T0 - 10 * MIN, a.pick('Write the report'))
    mac = a.act(mac, T0, { type: 'desk/deploy', mode: 'couch', leisureId: a.find('Hades') })
    expect(mac.desk.holster?.block.entryId).toBe(a.find('Write the report'))
    const { wrote, back } = cutOff(a, mac, (doc, now) => clearEntry(doc, a.find('Write the report'), now))
    expect(wrote.desk).toEqual(mac.desk)
    expect(wrote.words).toEqual(mac.words)
    expect(back.entries.find((e) => e.title === 'Write the report')!.doneAt).toBe(T0 + 60 * MIN)
    expect(back.desk).toMatchObject({ status: 'running', block: { leisureId: a.find('Hades') } })
    expect(minutes(back, a.find('Hades'), T0 + 120 * MIN)).toBe(120)
  })

  it('nor when a ledger is folded into another while an entry of it is on the desk, which goes on in the other', () => {
    const a = nonstop(account())
    const s = as(a.id, a.s, T0 - MIN, { type: 'ledger/create', name: 'Garden', criterion: 'Plants' } as Action, { type: 'ledger/create', name: 'Fish', criterion: 'The tank' } as Action,
      { type: 'entry/capture', text: 'garden: Weed' }, { type: 'entry/capture', text: 'fish: Feed' })
    const id = (title: string) => s.entries.find((e) => e.title === title)!.id
    const fish = s.ledgers.find((l) => l.name === 'Fish')!
    const mac = a.act(s, T0, { type: 'desk/select', entryId: id('Weed') })
    expect(mac.desk.plan?.anchorLedgerId).toBe(s.ledgers.find((l) => l.name === 'Garden')!.id)
    const { wrote, back } = cutOff(a, mac, (doc, now) => deleteLedger(doc, 'Garden', 'Fish', now))
    expect(wrote.ledgers.some((l) => l.name === 'Garden')).toBe(false)
    expect(wrote.words).toEqual(mac.words)
    expect(back.desk).toMatchObject({ status: 'running', block: { entryId: id('Weed'), ledgerId: fish.id, label: 'Fish' }, plan: { anchorLedgerId: fish.id } })
    expect(minutes(back, id('Weed'), T0 + 120 * MIN)).toBe(120)
    // Done with it, the sitting stays where it now is.
    expect(onDeskId(as(a.id, back, T0 + 121 * MIN, { type: 'entry/complete', id: id('Weed') }))).toBe(id('Feed'))
  })

  it('but moves it, as that computer would, when the desk is on that ledger itself', () => {
    const a = account()
    const s = as(a.id, a.s, T0 - MIN, { type: 'ledger/create', name: 'Garden', criterion: 'Plants' } as Action, { type: 'ledger/create', name: 'Fish', criterion: 'The tank' } as Action)
    const mac = a.act(s, T0, { type: 'desk/select', entryId: null, ledgerId: s.ledgers.find((l) => l.name === 'Garden')!.id })
    heardUntil(a.id, T0 + 5 * MIN)
    const wrote = docOf(deleteLedger(mac, 'Garden', 'Fish', T0 + 5 * MIN))
    expect(wrote.desk).toMatchObject({ status: 'running', block: { ledgerId: s.ledgers.find((l) => l.name === 'Fish')!.id, label: 'Fish' }, device: { id: a.id, asked: true } })
  })
})

describe('a desk on a computer that went away with the clock on', () => {
  it('stopped when it was last heard from, and an act begins there', () => {
    const a = account()
    const doc = a.act(a.s, T0, a.pick('Write the report'))
    heardUntil(a.id, T0 + 7 * MIN)
    const now = T0 + 10 * 60 * MIN
    const view = deskView(doc, now)
    expect(view).toMatchObject({ status: 'paused', elapsed_min: 7, task: { title: 'Write the report' } })
    expect(view.summary).toContain('MacBook is not connected')
    const r = startTask(doc, a.find('Letter to Ann'), now)
    const after = r.doc as unknown as MayorlyState
    expect(minutes(after, a.find('Write the report'), now)).toBe(7)
    expect(after.desk).toMatchObject({ status: 'running', device: { id: a.id, asked: true } })
    expect(onDeskId(after)).toBe(a.find('Letter to Ann'))
    // A pause asked for is already so, and written: the document had it running through the night.
    const paused = pauseDesk(doc, now)
    expect(paused.result).toMatchObject({ changed: true, desk: { status: 'paused' } })
    expect((paused.doc as unknown as MayorlyState).desk.status).toBe('paused')
  })

  it('and what was asked for it meanwhile runs to the end of its block', () => {
    const a = account()
    const doc = a.act(a.s, T0, a.pick('Write the report'))
    heardUntil(a.id, T0 + 7 * MIN)
    const asked = startTask(doc, a.find('Letter to Ann'), T0 + 60 * MIN).doc as unknown as MayorlyState
    // The block goes on from the seven minutes it had, as after any switch.
    expect(deskView(asked, T0 + 70 * MIN)).toMatchObject({ status: 'running', elapsed_min: 17 })
    const late = asNow(asked, T0 + 600 * MIN)
    expect(late.desk.status).not.toBe('running')
    expect(minutes(late, a.find('Letter to Ann'), T0 + 600 * MIN)).toBe(18)
  })

  it('or, never heard from since this server started, ran a while past the end of its block and then had not', () => {
    // An app from before it said so, or a deploy a moment ago.
    const a = account()
    const doc = a.act(a.s, T0, a.pick('Write the report'))
    const at = (min: number) => asNow(doc, T0 + min * MIN)
    expect([20, 33].map((min) => [at(min).desk.status, minutes(at(min), a.find('Write the report'), T0 + min * MIN)])).toEqual([['running', 20], ['running', 28]])
    expect([at(36), at(600)].map((s) => [s.desk.status, minutes(s, a.find('Write the report'), T0 + 600 * MIN)])).toEqual([['paused', 0], ['paused', 0]])
  })

  it('but a phone runs on in the pocket, its blocks counted', () => {
    const a = account({ id: 'phone-1' })
    const doc = a.act(a.s, T0, a.pick('Write the report'))
    const view = deskView(doc, T0 + 40 * MIN)
    expect(view).toMatchObject({ status: 'running', block: 'focus', elapsed_min: 10 })
    expect(view.summary).not.toContain('not connected')
  })

  it('for weeks if need be, but one nobody opened for months was left behind: its next block waits', () => {
    const a = account({ id: `phone-${++n}` })
    // A block and its rest take half an hour.
    const doc = a.act(as(a.id, a.s, T0 - MIN, { type: 'settings/update', patch: { longRestMin: 5 } }), T0, a.pick('Write the report'))
    const later = (days: number) => deskView(doc, T0 + days * 24 * 60 * MIN)
    expect(later(14)).toMatchObject({ status: 'running', block: 'focus', elapsed_min: 0 })
    const left = later(120)
    expect(left).toMatchObject({ status: 'ready', elapsed_min: 0, block_min: 25 })
    expect(left.summary).toContain('Waiting to start: focus on "Write the report", 0 of 25 minutes')
    const s = asNow(doc, T0 + 120 * 24 * 60 * MIN)
    expect(s.segments.at(-1)!.end).toBeLessThan(T0 + 24 * 24 * 60 * MIN)
    expect(s.segments.length).toBe(2000)
  })

  it('and one that is up is taken as it runs, a held copy of it too', () => {
    const a = account()
    const doc = a.act(a.s, T0, a.pick('Write the report'))
    const now = T0 + 12 * MIN
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const held = hold('', 'mac', { computer: a.id })!
    // As another computer that watched it had sent it, before this version: stopped where it heard of it.
    const watched = as('pc', { ...emptyState() }, T0 + 5 * MIN, { type: 'sync/replace', state: doc } as Action)
    expect(watched.desk.status).toBe('paused')
    for (const x of [doc, watched]) expect(deskView(x, now)).toMatchObject({ status: 'running', elapsed_min: 12 })
    expect(unheld(watched).desk.status).toBe('running')
    held.end()
    vi.useRealTimers()
    // And it stopped when that computer went, not when the other one heard of the run.
    for (const x of [doc, watched]) expect(deskView(x, T0 + 600 * MIN)).toMatchObject({ status: 'paused', elapsed_min: 12 })
    expect(minutes(startTask(watched, a.find('Letter to Ann'), T0 + 600 * MIN).doc as unknown as MayorlyState, a.find('Write the report'), T0 + 600 * MIN)).toBe(12)
  })

  it('and one whose clock runs ahead of this server is not stopped before it began', () => {
    const a = account()
    const ahead = 3 * MIN
    const doc = a.act(a.s, T0 + ahead, a.pick('Write the report'))
    const now = T0 + MIN
    expect(deskView(doc, now)).toMatchObject({ status: 'running', elapsed_min: 0 })
    const after = startTask(doc, a.find('Letter to Ann'), now).doc as unknown as MayorlyState
    for (const x of after.segments) expect(x.end ?? Infinity).toBeGreaterThanOrEqual(x.start)
    // The next run begins where the last one ended, by that computer's clock, not two minutes before it.
    const run = after.segments.find((x) => x.end === null)!
    expect(run.start).toBeGreaterThanOrEqual(T0 + ahead)
    expect(run.start - after.desk.runStartedAt!).toBeLessThanOrEqual(1)
    // The computer that ran it takes the act as the later one.
    const there = as(a.id, doc, T0 + ahead + MIN + 1000, { type: 'sync/replace', state: after } as Action)
    expect(onDeskId(there)).toBe(a.find('Letter to Ann'))
    expect(there.desk.status).toBe('running')
    // Nor before a block its own clock has begun since it was last used.
    const on = as(a.id, doc, T0 + ahead + 31 * MIN, { type: 'desk/tick' })
    expect(on.desk.runStartedAt).toBe(T0 + ahead + 30 * MIN)
    const next = docOf(startTask(on, a.find('Letter to Ann'), T0 + 31 * MIN))
    expect(minutes(next, a.find('Write the report'), 0)).toBe(25)
    expect(next.segments.find((x) => x.end === null)?.start).toBe(T0 + ahead + 30 * MIN)
  })
})

describe('a desk on a computer whose clock is off', () => {
  it('is worked on by that clock, so each task keeps the time it had', () => {
    for (const ahead of [10 * MIN, -10 * MIN]) {
      const a = account()
      const doc = a.act(a.s, T0 + ahead, a.pick('Write the report'))
      heardUntil(a.id, T0 + 18 * MIN, ahead)
      const now = T0 + 18 * MIN + 1000
      const after = docOf(startTask(doc, a.find('Letter to Ann'), now))
      // Seven minutes later, by that computer's clock too.
      const there = as(a.id, doc, now + ahead + 1000, { type: 'sync/replace', state: after } as Action)
      const later = as(a.id, there, now + ahead + 7 * MIN, { type: 'desk/tick' })
      expect([minutes(later, a.find('Write the report'), 0), minutes(later, a.find('Letter to Ann'), now + ahead + 7 * MIN)]).toEqual([18, 7])
      expect(deskView(doc, now)).toMatchObject({ status: 'running', elapsed_min: 18 })
    }
  })
})

describe('a desk claimed right after a computer whose clock is wrong', () => {
  /** A PC, `ahead` by its clock, starts the report at `T0`; the Mac, whose clock is right, hears of it and picks the letter a minute later. */
  function taken(ahead: number) {
    const a = account()
    const pc = as('pc', a.s, T0 + ahead, { type: 'desk/claim', name: 'PC' }, a.pick('Write the report'))
    const heard = reduce(a.s, { type: 'sync/replace', state: pc }, { now: T0 + 1000, newId: () => `a${++n}`, random: () => 0.5, device: a.id }).state
    return { a, mac: a.act(heard, T0 + MIN, a.pick('Letter to Ann')) }
  }

  it('is worked on by the time it is, not by the claim\'s stamp: no minutes and no coins that never were', () => {
    for (const ahead of [2, 60, 6 * 60]) {
      const { a, mac } = taken(ahead * MIN)
      // Claimed after the PC, so by its stamp in the future.
      expect(mac.desk.device!.at).toBeGreaterThan(T0 + ahead * MIN)
      const now = T0 + 2 * MIN
      heardUntil(a.id, now)
      const r = pauseDesk(mac, now)
      // The block has gone on since the PC began it.
      expect(r.result.desk).toMatchObject({ status: 'paused', task: { title: 'Letter to Ann' }, elapsed_min: 2 })
      expect(minutes(docOf(r), a.find('Letter to Ann'), now)).toBe(1)
      expect(clearEntry(mac, a.find('Letter to Ann'), now).result.coins_earned).toBe(0)
      // And on the Mac as it hears of it a second later, taken whole or merged with a line typed there meanwhile.
      const ctx = { now: now + 1000, newId: () => `a${++n}`, random: () => 0.5, device: a.id }
      const typed = as(a.id, mac, now, { type: 'entry/capture', text: 'Milk' })
      for (const after of [
        reduce(mac, { type: 'sync/replace', state: docOf(r), agent: 'Claude', computer: true }, ctx).state,
        reduce(typed, { type: 'sync/merge', state: docOf(r), syncedAt: T0 + MIN, base: mac, agent: 'Claude', computer: true }, ctx).state,
      ]) {
        expect(after.desk).toMatchObject({ status: 'paused', bankMs: 2 * MIN - 1000 })
        expect(minutes(after, a.find('Letter to Ann'), ctx.now)).toBe(1)
      }
    }
  })

  it('stopped when its computer went away, not at the stamp', () => {
    const { a, mac } = taken(60 * MIN)
    heardUntil(a.id, T0 + 3 * MIN)
    const view = deskView(mac, T0 + 40 * MIN)
    expect(view).toMatchObject({ status: 'paused', elapsed_min: 3, task: { title: 'Letter to Ann' } })
    expect(minutes(asNow(mac, T0 + 40 * MIN), a.find('Letter to Ann'), T0 + 40 * MIN)).toBe(2)
  })
})

describe('a computer somebody used after it was last heard from', () => {
  it('is there: an older app runs on it again, which never says so, or it was cut off and is only just back', () => {
    const a = account()
    const first = a.act(a.s, T0, a.pick('Letter to Ann'))
    heardUntil(a.id, T0 + 10 * MIN)
    // An hour on, the report was started at it by hand.
    const at = T0 + 60 * MIN
    const doc = a.act(as(a.id, first, T0 + 11 * MIN, { type: 'desk/standDown' }), at, a.pick('Write the report'))
    const now = at + 20 * MIN
    expect(deskView(doc, now)).toMatchObject({ status: 'running', elapsed_min: 20, task: { title: 'Write the report' } })
    expect(deskView(doc, now).summary).not.toContain('not connected')
    const after = startNamed(doc, 'letter to ann', now).doc as unknown as MayorlyState
    expect(minutes(after, a.find('Write the report'), now)).toBe(20)
    // Used only a moment after it was last heard from, it is one that went (the power, twenty seconds in).
    heardUntil(a.id, at - 20_000)
    expect(deskView(doc, now)).toMatchObject({ status: 'paused' })
    expect(deskView(doc, now).summary).toContain('not connected')
  })
})

describe('a computer signed in to another account', () => {
  it('is there for that one alone', () => {
    const a = account()
    const doc = a.act(a.s, T0, a.pick('Write the report'))
    vi.useFakeTimers()
    try {
      // The Mac on account A until 15:05, on account B since.
      vi.setSystemTime(T0 + 5 * MIN)
      hold('account-a', 'mac', { computer: a.id, clock: T0 + 5 * MIN })!.end()
      vi.setSystemTime(T0 + 6 * MIN)
      const held = hold('account-b', 'mac', { computer: a.id, clock: T0 + 6 * MIN })!
      const now = T0 + 20 * MIN
      vi.setSystemTime(now)
      const on = (user: string) => asking.run({ user }, () => deskView(doc, now))
      expect(on('account-a')).toMatchObject({ status: 'paused', elapsed_min: 5 })
      expect(on('account-a').summary).toContain('MacBook is not connected')
      expect(on('account-b')).toMatchObject({ status: 'running', elapsed_min: 20 })
      expect(on('account-b').summary).not.toContain('not connected')
      held.end()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a prompt that switched the desk itself', () => {
  /** On the report, come from the letter: sending the prompt went to the letter. */
  function prompted() {
    const a = account({ coins: 3 })
    let s = a.act(a.s, T0, a.pick('Letter to Ann'))
    s = a.act(s, T0 + 5 * MIN, a.pick('Write the report'))
    s = as(a.id, s, T0 + 15 * MIN, { type: 'desk/switch', prompt: 'claude' })
    expect(onDeskId(s)).toBe(a.find('Letter to Ann'))
    return { a, s, now: T0 + 15 * MIN + 20_000 }
  }

  it('is taken back before the act: pause pauses what it was typed on, and says so', () => {
    const { a, s, now } = prompted()
    const view = deskView(s, now)
    expect(view.task?.title).toBe('Write the report')
    expect(view.summary).toContain('sending it switched the desk to "Letter to Ann"')
    const r = pauseDesk(s, now)
    expect(r.result).toMatchObject({ changed: true, desk: { status: 'paused', task: { title: 'Write the report' } } })
    // The switch asked for comes from there, and Alt+Q goes back there.
    const after = startNamed(s, 'hades', now).doc as unknown as MayorlyState
    expect(onDeskId(after)).toBe(a.find('Hades'))
    expect(after.desk.previous?.entryId).toBe(a.find('Write the report'))
    expect(minutes(after, a.find('Letter to Ann'), now)).toBe(5)
  })

  it('clears the one it was typed on with the desk moving on, not the other', () => {
    const { a, s, now } = prompted()
    const r = clearEntry(s, a.find('Write the report'), now)
    const after = r.doc as unknown as MayorlyState
    expect(after.entries.find((e) => e.title === 'Write the report')!.doneAt).toBe(now)
    expect(r.result).toMatchObject({ desk: { status: 'running' } })
    expect(after.desk.device?.asked).toBe(true)
  })

  it('is that agent\'s own: one sent to another AI since is not what it answers', () => {
    const { a, s, now } = prompted()
    // A prompt to ChatGPT from the letter: the desk is on the report again.
    const two = as(a.id, s, now, { type: 'desk/switch', prompt: 'chatgpt-web' })
    expect(onDeskId(two)).toBe(a.find('Write the report'))
    const by = (agent: string) => asking.run({ agent }, () => docOf(pauseDesk(two, now + 10_000)))
    expect(onDeskId(by('Claude'))).toBe(a.find('Write the report'))
    expect(onDeskId(by('ChatGPT'))).toBe(a.find('Letter to Ann'))
    expect(asking.run({ agent: 'Claude' }, () => deskView(two, now + 10_000)).summary).not.toContain('when this prompt was sent')
  })

  it('goes by the later of two to the same agent, and says there is a doubt', () => {
    const { a, s, now } = prompted()
    // "Clear this" typed on the letter, to Claude too, a minute and a half after the one typed on the report.
    const two = as(a.id, s, now + 90_000, { type: 'desk/switch', prompt: 'claude-app' })
    expect(onDeskId(two)).toBe(a.find('Write the report'))
    const said = <T,>(fn: () => T) => asking.run({ agent: 'Claude' }, fn)
    const view = said(() => deskView(two, now + 96_000))
    expect(view.task?.title).toBe('Letter to Ann')
    expect(view.summary).toMatch(/Prompts were sent to you from different tasks.*"this" may mean "Write the report"/)
    expect(said(() => pauseDesk(two, now + 96_000)).result.desk).toMatchObject({ status: 'paused', task: { title: 'Letter to Ann' } })
    expect(docOf(said(() => clearEntry(two, a.find('Letter to Ann'), now + 96_000))).entries.find((e) => e.title === 'Letter to Ann')!.doneAt).toBe(now + 96_000)
    // Of one prompt there is no doubt.
    expect(said(() => deskView(s, now)).summary).not.toContain('Prompts were sent')
  })

  it('leaves an edit of the task the prompt went to where the desk is', () => {
    const { a, s, now } = prompted()
    const work = s.ledgers[0]
    const edits = [
      updateEntry(s, a.find('Letter to Ann'), { ledger: work.code }, now),
      updateEntry(s, a.find('Letter to Ann'), { title: 'Letter to Anna' }, now),
      updateLedger(updateEntry(s, a.find('Letter to Ann'), { ledger: work.code }, now).doc, work.name, { name: 'Job' }, now + 1000),
    ]
    for (const r of edits) {
      expect(onDeskId(docOf(r))).toBe(a.find('Letter to Ann'))
      expect(docOf(r).desk.status).toBe('running')
    }
  })

  it('goes back to it for an edit that puts another task on the desk', () => {
    const { a, s, now } = prompted()
    // The one the prompt went to deleted: the desk is where you typed, not on the next in its ledger.
    expect(onDeskId(docOf(deleteEntry(s, a.find('Letter to Ann'), now)))).toBe(a.find('Write the report'))
    // A new one started: Alt+Q goes back to where you typed.
    const made = docOf(createEntry(s, { title: 'Order chairs' }, true, now))
    expect(made.entries.find((e) => e.id === onDeskId(made))?.title).toBe('Order chairs')
    expect(made.desk.previous?.entryId).toBe(a.find('Write the report'))
  })

  it('finishes a couch item it was typed on as that computer would, so it shows and sounds the same', () => {
    const a = account({ coins: 3 })
    let s = a.act(a.s, T0, a.pick('Write the report'))
    s = a.act(s, T0 + 5 * MIN, a.pick('Hades'))
    s = as(a.id, s, T0 + 10 * MIN, { type: 'desk/switch', prompt: 'claude' })
    expect(onDeskId(s)).toBe(a.find('Write the report'))
    const now = T0 + 10 * MIN + 15_000
    const after = docOf(removeCouchItem(s, a.find('Hades'), true, now))
    expect(after.leisure[0]).toMatchObject({ archivedAt: now, doneAt: now })
    expect(after.desk.device?.asked).toBe(true)
    const { events } = reduce(s, { type: 'sync/replace', state: after }, { now: now + 1000, newId: () => `a${++n}`, random: () => 0.5, device: a.id })
    expect(events[0]).toMatchObject({ type: 'cleared', leisureId: a.find('Hades'), title: 'Hades' })
    // Only taken off the list, it is the connector's own edit.
    expect(docOf(removeCouchItem(s, a.find('Hades'), false, now)).desk).toEqual(s.desk)
  })

  it('writes the way back even when the desk is then just as asked', () => {
    const { a, s, now } = prompted()
    const r = startNamed(s, 'write the report', now)
    expect(r.result).toMatchObject({ changed: true, desk: { task: { title: 'Write the report' }, status: 'running' } })
    expect(onDeskId(r.doc as unknown as MayorlyState)).toBe(a.find('Write the report'))
  })
})

describe('an account as its devices wrote it', () => {
  it('is left so where nothing changed, a newer app\'s fields and what an older one never had', () => {
    const a = account()
    const { market: _none, ...old } = a.act(a.s, T0, a.pick('Write the report'))
    const raw = { ...old, orchard: { trees: 3 } }
    const out = docOf(capture(raw, 'Buy milk', false, T0 + MIN)) as MayorlyState & { orchard?: unknown }
    expect(out.entries.at(-1)?.title).toBe('Buy milk')
    expect([out.orchard, 'market' in out]).toEqual([{ trees: 3 }, false])
  })

  it('takes edits before any desk has run on it', () => {
    const a = account()
    expect(a.s.desk.device ?? null).toBeNull()
    const out = docOf(updateEntry(a.s, a.find('Letter to Ann'), { title: 'Letter to Anna' }, T0))
    expect(out.entries.map((e) => e.title)).toContain('Letter to Anna')
    expect(refused(() => startTask(a.s, a.find('Letter to Ann'), T0))).toContain('Start something once in the Mayorly app')
  })
})

describe('an account on a locked phone', () => {
  it('buys nothing with coins the couch has taken since', () => {
    const a = account({ id: 'phone-2', coins: 6 })
    const s = as('phone-2', a.act(a.s, T0, a.pick('Hades')), T0, { type: 'market/add', title: 'Coffee', price: 2 })
    const coffee = { action: 'buy' as const, item_id: s.market[0].id }
    const soon = market(s, coffee, T0 + 30 * MIN)
    // One tomato on the couch, and the coffee; written as an edit, which tells the phone's desk nothing.
    expect(soon.result).toMatchObject({ coins: 3 })
    expect(docOf(soon).desk).toEqual(as('phone-2', s, T0 + 30 * MIN, { type: 'desk/tick' }).desk)
    expect(docOf(soon).words).toEqual(s.words)
    const now = T0 + 6 * 60 * MIN
    expect(coinsView(asNow(s, now)).coins).toBe(0)
    expect(refused(() => market(s, coffee, now))).toContain('0')
  })

  it('buys with what ledger time has earned since', () => {
    const a = account({ id: 'phone-4' })
    let s = as('phone-4', a.s, T0, { type: 'ledger/create', name: 'Plants', criterion: 'The plants' } as Action, { type: 'market/add', title: 'Coffee', price: 2 })
    s = a.act(s, T0, { type: 'desk/select', ledgerId: s.ledgers.at(-1)!.id })
    expect(balance(s)).toBe(0)
    const r = market(s, { action: 'buy', item_id: s.market[0].id }, T0 + 70 * MIN)
    expect(r.result).toMatchObject({ coins: 0 })
    expect(docOf(r).tokens.map((t) => t.amount)).toEqual([1, 1, -2])
    expect(docOf(r).desk).toMatchObject({ status: 'running', device: { id: 'phone-4' } })
  })

  /** Two tasks in turn on a phone since T0, the report first; by `now` its superset has come to the letter. */
  function inTurn() {
    const a = account({ id: 'phone-3' })
    const slots = ['Write the report', 'Letter to Ann'].map((t) => ({ id: t, target: { kind: 'entry' as const, entryId: a.find(t) }, minutes: 25 }))
    let s = a.act(a.s, T0, { type: 'superset/save', superset: { id: 'two', name: 'Two', slots, rounds: 3, restMin: 5, roundRestMin: 5, order: 'fixed', onClear: 'next-in-ledger' } })
    s = a.act(s, T0, { type: 'desk/deploy', mode: 'superset', supersetId: 'two' })
    expect(onDeskId(s)).toBe(a.find('Write the report'))
    return { a, s, now: T0 + 40 * MIN }
  }

  it('clears the task a superset has gone on from since with the tomato it grew, the desk where it is', () => {
    const { a, s, now } = inTurn()
    const r = clearEntry(s, a.find('Write the report'), now)
    expect(r.result).toMatchObject({ coins_earned: 1, desk: { status: 'running', task: { title: 'Letter to Ann' } } })
    expect([minutes(docOf(r), a.find('Write the report'), now), minutes(docOf(r), a.find('Letter to Ann'), now)]).toEqual([25, 10])
  })

  it('has run its blocks on the lists as they were before an edit changes them, for whoever replays them later', () => {
    // Two rounds of the superset: the letter is done and over by now, and cleared for the block it got.
    const { a, s } = inTurn()
    const cleared = clearEntry(s, a.find('Letter to Ann'), T0 + 70 * MIN)
    expect(cleared.result).toMatchObject({ coins_earned: 1 })
    expect(docOf(cleared).words).toEqual(s.words)
    const [r, l] = ['Write the report', 'Letter to Ann'].map(a.find)
    expect(onDeskId(docOf(cleared))).toBe(r)
    expect([r, l].map((id) => minutes(docOf(cleared), id, T0 + 70 * MIN))).toEqual([35, 25])

    // Time on a ledger with nothing in it, for two hours; then something is put there, which gets no minute of them.
    let g = as('phone-3', a.s, T0, { type: 'ledger/create', name: 'Garden', criterion: 'Plants' } as Action)
    const garden = g.ledgers.at(-1)!
    g = a.act(g, T0, { type: 'desk/select', ledgerId: garden.id })
    const now = T0 + 130 * MIN
    const edits = {
      filed: updateEntry(g, l, { ledger: 'Garden' }, now),
      captured: capture(g, `${garden.code.toLowerCase()}: Water them`, false, now),
      made: createEntry(g, { title: 'Water them', ledger: 'Garden' }, false, now),
    }
    for (const [how, x] of Object.entries(edits)) {
      const doc = docOf(x)
      const it = doc.entries.find((e) => e.ledgerId === garden.id)!
      const later = as('phone-3', doc, now + 60 * MIN, { type: 'desk/tick' })
      expect(minutes(later, it.id, now + 60 * MIN), how).toBeGreaterThan(20)
      expect(Math.min(...later.segments.filter((y) => y.entryId === it.id).map((y) => y.start)), how).toBeGreaterThan(now)
      expect(doc.words, how).toEqual(g.words)
    }
    // An edit that changes nothing writes nothing.
    expect(updateEntry(g, l, { title: 'Letter to Ann' }, now).doc).toBeNull()
  })

  it('moves on from a task deleted or sent to the couch when a superset has come to it by now', () => {
    const { a, s, now } = inTurn()
    expect(deskView(s, now).task?.title).toBe('Letter to Ann')
    for (const r of [deleteEntry(s, a.find('Letter to Ann'), now), moveToCouch(s, a.find('Letter to Ann'), now)]) {
      expect(onDeskId(docOf(r))).not.toBe(a.find('Letter to Ann'))
      expect(docOf(r).desk.device).toMatchObject({ id: 'phone-3', asked: true })
    }
  })

  it('says of a rest what comes after it, and of a couch without a coin that nothing does', () => {
    const a = account({ id: 'phone-4', coins: 1 })
    const rest = (s: MayorlyState, at: number) => as('phone-4', s, at, { type: 'desk/claim', name: 'iPhone' }, { type: 'desk/skip' })
    expect(deskView(rest(a.act(a.s, T0, a.pick('Write the report')), T0 + MIN), T0 + 2 * MIN).summary).toContain('a rest (then "Write the report")')
    const ledger = docOf(startMode(a.act(a.s, T0, a.pick('Write the report')), 'ledger', { ledger: 'Work' }, T0 + MIN))
    expect(deskView(rest(ledger, T0 + 2 * MIN), T0 + 3 * MIN).summary).toContain('a rest (then "Work")')
    // Of a superset, its next slot, and back to the first after a round.
    const slots = ['Write the report', 'Letter to Ann'].map((t) => ({ id: t, target: { kind: 'entry' as const, entryId: a.find(t) }, minutes: 25 }))
    let two = a.act(a.s, T0, { type: 'superset/save', superset: { id: 'two', name: 'Two', slots, rounds: 3, restMin: 5, roundRestMin: 5, order: 'fixed', onClear: 'next-in-ledger' } })
    two = a.act(two, T0, { type: 'desk/deploy', mode: 'superset', supersetId: 'two' })
    expect(deskView(two, T0 + 27 * MIN).summary).toContain('(then "Letter to Ann")')
    expect(deskView(two, T0 + 57 * MIN).summary).toContain('(then "Write the report")')
    const couch = as('phone-4', a.act(a.s, T0, a.pick('Hades')), T0 + 25 * MIN, { type: 'desk/tick' })
    expect([couch.desk.block?.kind, balance(couch)]).toEqual(['rest', 0])
    expect(deskView(couch, T0 + 26 * MIN).summary).toContain('no coin for the couch')
  })

  it('tells when somebody last used it, not when an agent did', () => {
    const a = account({ id: 'phone-5' })
    const s = a.act(a.s, T0, a.pick('Write the report'))
    const asked = docOf(startTask(s, a.find('Letter to Ann'), T0 + 60 * MIN))
    for (const x of [s, asked]) expect(deskView(x, T0 + 90 * MIN).running_on).toEqual({ name: 'MacBook', last_used: 'Tue, Dec 22, 15:00' })
  })

  it('switches back to no couch it has no coin for, and says why', () => {
    const a = account({ id: 'phone-6', coins: 1 })
    let s = a.act(a.s, T0, a.pick('Hades'))
    s = a.act(s, T0 + MIN, a.pick('Write the report'))
    expect(controlDesk(s, 'switch_back', T0 + 2 * MIN).result).toMatchObject({ desk: { task: { title: 'Hades' } } })
    const broke = { ...s, tokens: [...s.tokens, { id: 'spent', at: T0 + MIN, amount: -1, reason: 'purchase' as const, tomatoes: 0, sittingId: 'old' }] }
    expect(refused(() => controlDesk(broke, 'switch_back', T0 + 2 * MIN))).toMatch(/"Hades".*no coins/)
  })
})

describe('a task by name or by id', () => {
  it('takes an id as search and fetch give it, and refuses what is gone in words that help', () => {
    const a = account({ coins: 3 })
    const s = a.act(a.s, T0, a.pick('Write the report'))
    const now = T0 + MIN
    expect(startTask(s, `entry:${a.find('Letter to Ann')}`, now).result).toMatchObject({ desk: { task: { title: 'Letter to Ann' } } })
    expect(startNamed(s, `couch:${a.find('Hades')}`, now).result).toMatchObject({ desk: { task: { title: 'Hades', kind: 'couch' } } })
    expect(startNamed(s, '周报', now).result).toMatchObject({ desk: { task: { title: '写周报' } } })
    const cleared = clearEntry(s, a.find('Letter to Ann'), now).doc as unknown as MayorlyState
    const why = refused(() => startNamed(cleared, 'the letter to Ann', now + MIN))
    expect(why).toContain('"Letter to Ann" was cleared')
    expect(why).toContain(`mayorly_restore_entry with entry_id ${a.find('Letter to Ann')}`)
    expect(refused(() => startTask(cleared, a.find('Letter to Ann'), now + MIN))).toContain('is cleared')
    // Of two called that, the one cleared last.
    const again = as(a.id, cleared, now + MIN, { type: 'entry/capture', text: 'Letter to Ann' })
    const both = as(a.id, again, now + 2 * MIN, { type: 'entry/complete', id: again.entries.at(-1)!.id })
    expect(refused(() => startNamed(both, 'the letter to Ann', now + 3 * MIN))).toContain(`entry_id ${again.entries.at(-1)!.id}`)
    const dropped = as(a.id, s, now, { type: 'entry/delete', id: a.find('Letter to Ann') })
    expect(refused(() => startNamed(dropped, 'letter to ann', now + MIN))).toContain('was deleted')
  })

  it('is found by search in Chinese too, with or without a space before the number, and once cleared', () => {
    const a = account()
    const s = as(a.id, a.s, T0, { type: 'leisure/add', title: '博德之门3' }, { type: 'entry/complete', id: a.find('写周报') })
    const names = (q: string) => search(s, q, (id) => id).results.map((r) => r.title)
    expect(names('博德之门 3')).toEqual(['Couch: 博德之门3'])
    expect(names('周报')).toEqual(['写周报 (cleared)'])
    expect(names('report')).toEqual(['Write the report'])
  })

  it('starts nothing that is only somewhat like the name, and says what is near', () => {
    const a = account()
    const s = a.act(a.s, T0, a.pick('Write the report'))
    const r = startNamed(s, 'Leter to Ann', T0 + MIN)
    expect(r).toMatchObject({ doc: null, result: { changed: false, choices: [{ title: 'Letter to Ann' }] } })
    expect((r.result as { summary: string }).summary).toContain('Nothing open is called "Leter to Ann"')
    // One word it is about is enough to be offered, never to be started; a name like nothing at all is refused.
    expect(startNamed(s, 'the letter to Bob', T0 + MIN)).toMatchObject({ doc: null, result: { choices: [{ title: 'Letter to Ann' }] } })
    expect(refused(() => startNamed(s, 'the moon landing', T0 + MIN))).toContain('No open entry or couch item is called "the moon landing"')
  })

  it('takes a ledger\'s name for the ledger, and says how to start either', () => {
    const a = account()
    const s = as(a.id, a.act(a.s, T0, a.pick('Write the report')), T0, { type: 'entry/capture', text: 'WRK: Invoice' }, { type: 'entry/capture', text: 'Back to work letter' })
    const code = s.ledgers[0].code
    for (const name of ['Work', code, 'back to work', 'ledger time in Work', 'the work ledger']) {
      const r = startNamed(s, name, T0 + MIN)
      expect(r, name).toMatchObject({ doc: null, result: { changed: false } })
      expect(r.result.summary, name).toContain(`mayorly_start_mode with mode "ledger" and ledger "${code}"`)
    }
    // A task of that very name is the task.
    const named = as(a.id, s, T0, { type: 'entry/capture', text: 'Work' })
    expect(startNamed(named, 'work', T0 + MIN).result).toMatchObject({ changed: true, desk: { task: { title: 'Work' } } })
  })

  it('ends a rest for the task it waits on, and starts a paused one', () => {
    const a = account()
    let s = a.act(a.s, T0, a.pick('Write the report'))
    s = a.act(s, T0 + MIN, { type: 'desk/skip' })
    expect(s.desk.block?.kind).toBe('rest')
    expect(startNamed(s, 'write the report', T0 + 2 * MIN).result).toMatchObject({ changed: true, desk: { status: 'running', block: 'focus', task: { title: 'Write the report' } } })
    const paused = a.act(s, T0 + 2 * MIN, { type: 'desk/skipRest' }, { type: 'desk/pause' })
    expect(startNamed(paused, 'write the report', T0 + 3 * MIN).result).toMatchObject({ changed: true, desk: { status: 'running' } })
  })

  it('gives the couch nothing on credit, whether started or resumed', () => {
    const a = account()
    const s = a.act(a.s, T0, a.pick('Write the report'))
    expect(refused(() => startNamed(s, 'Hades', T0 + MIN))).toContain('No coins')
    const b = account({ coins: 1 })
    let t = b.act(b.s, T0, b.pick('Hades'))
    t = b.act(t, T0 + MIN, { type: 'desk/pause' })
    const broke = { ...t, tokens: [...t.tokens, { id: 'spent', at: T0 + MIN, amount: -1, reason: 'purchase' as const, tomatoes: 0, sittingId: 'old' }] }
    expect(balance(broke)).toBe(0)
    expect(refused(() => resumeDesk(broke, T0 + 2 * MIN))).toContain('No coins')
  })
})
