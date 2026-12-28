import { describe, expect, it } from 'vitest'
import { emptyState, onDeskId, reduce, type Action, type MayorlyState } from '../core/index'
import { commandsOf } from './commands'
import { DECK_PLACE, PHONE_PLACE, PLACES, linkTo, parseLink, placeOf, stepOfLink, type LinkStep, type Place } from './deeplink'

const TZ = 'America/Chicago'
/** Monday 28 December 2026, 9 AM in Chicago. */
const NOW = Date.UTC(2026, 11, 28, 15, 0)
let n = 0
const ctx = () => ({ now: NOW, newId: () => `id${++n}`, random: () => 0.5, device: 'mac-1' })
const run = (s: MayorlyState, ...actions: Action[]) => actions.reduce((x, a) => reduce(x, a, ctx()).state, s)
const entry = (id: string, title: string, ledgerId: string | null = 'home') => ({ id, title, ledgerId, notes: '', due: null, notBefore: null, checklist: [], estimateMin: null, rush: false })
const base = run(
  emptyState(),
  { type: 'settings/update', patch: { calendar: { ...emptyState().settings.calendar, tz: TZ } } },
  { type: 'ledger/create', id: 'home', name: 'Errands', code: 'ERR', criterion: 'Around the house', glyph: 'house' },
  { type: 'entry/import', items: [entry('t1', 'Fix the tap'), entry('t2', 'Water the ferns'), entry('t3', 'Water the plants outside'), entry('t4', 'Old form')] },
  { type: 'entry/complete', id: 't4' },
  { type: 'leisure/add', title: 'Chess' },
)
const follow = (url: string, s = base): LinkStep | null => {
  const link = parseLink(url)
  return link && stepOfLink(s, link, NOW, () => 'new1')
}
const added = (url: string, s = base) => {
  const step = follow(url, s)
  if (step?.do !== 'add') throw new Error(JSON.stringify(step))
  return { step, e: reduce(s, step.action, ctx()).state.entries.find((x) => x.id === step.id)! }
}

describe('what a link is', () => {
  it('is Mayorly\'s, however its slashes stand, and nothing else is', () => {
    for (const url of ['mayorly://capture?text=dishes', 'mayorly:///capture?text=dishes', 'mayorly:capture?text=dishes', 'MAYORLY://Capture/?text=dishes']) expect(parseLink(url)).toEqual({ is: 'capture', text: 'dishes' })
    for (const url of ['https://capture?text=dishes', 'javascript:alert(1)', 'mayorlyx://deck', '', `mayorly://capture?text=${'a'.repeat(9000)}`]) expect(parseLink(url)).toBeNull()
  })
  it('is read as an address is, without what is no letter', () => {
    expect(parseLink('mayorly://capture?text=call+the%20dentist%0Afriday%07')).toEqual({ is: 'capture', text: 'call the dentist friday' })
    expect(parseLink('mayorly://add?title=a%E2%80%AEb&notes=one%0D%0Atwo%00')).toEqual({ is: 'add', title: 'ab', notes: 'one\ntwo', due: '', ledger: '', priority: '' })
  })
})

describe('the two links of the iPhone\'s widgets', () => {
  it('open the timer, and a task by its id, however that is written', () => {
    expect(follow('mayorly://desk')).toEqual({ do: 'show', what: 'deck' })
    expect(parseLink('mayorly://task/again%3At2%3A2026%2D12%2D28')).toEqual({ is: 'open', tab: '', task: 'again:t2:2026-12-28', ledger: '' })
    for (const url of ['mayorly://task/t2', 'mayorly:///task/t2', 'mayorly:task/t2', 'mayorly://task?id=t2', 'mayorly://Task/t2/']) expect(follow(url), url).toEqual({ do: 'openTask', kind: 'e', id: 't2' })
    expect(follow('mayorly://task/%E0')).toMatchObject({ do: 'no' })
    expect(follow('mayorly://task')).toMatchObject({ do: 'show', what: 'deck' })
  })
})

describe('adding', () => {
  it('makes the task as it is written, in its ledger, with its notes and its day', () => {
    const { step, e } = added('mayorly://add?title=Renew%20the%20passport%2030m&notes=https%3A%2F%2Fexample.com%2Fform&due=fri%205pm&ledger=err')
    // Nothing is read out of a title given as one: "30m" is a part of it.
    expect([e.title, e.notes, e.ledgerId, e.due, e.estimateMin]).toEqual(['Renew the passport 30m', 'https://example.com/form', 'home', Date.UTC(2027, 0, 1, 23, 0), null])
    expect([step.says, step.tray]).toEqual(["Added 'Renew the passport 30m' to Errands, due Fri 5 PM", false])
  })
  it('takes a day as a calendar writes it, the whole of it where it has no time, and a time with its offset', () => {
    const due = (d: string) => added(`mayorly://add?title=x&due=${d}`).e.due
    expect(due('2026-12-30')).toBe(Date.UTC(2026, 11, 31, 5, 59))
    expect(due('2026-12-30T17:00')).toBe(Date.UTC(2026, 11, 30, 23, 0))
    // As it is, and with the plus an address turns into a space.
    for (const d of ['2026-12-30T17:00%2B02:00', '2026-12-30T17:00+02:00', '2026-12-30T15:00Z']) expect(due(d)).toBe(Date.UTC(2026, 11, 30, 15, 0))
  })
  it('never loses the task for a day or a ledger it cannot make out, and says so', () => {
    const { step, e } = added('mayorly://add?title=Bins&due=someday&ledger=garage')
    expect([e.title, e.due ?? null, e.ledgerId]).toEqual(['Bins', null, null])
    expect([step.says, step.tray]).toEqual(["Added 'Bins' to the tray. There is no day in 'someday', and no ledger called 'garage'", false])
    expect(added('mayorly://add?title=Bins&due=2026-13-45').step.says).toContain('no day in')
    expect(added('mayorly://add?title=Bins').step.tray).toBe(true)
  })
  it('puts it under a heading of its ledger, and says how much it matters', () => {
    const s = run(base, { type: 'section/add', ledgerId: 'home', name: 'Garden shed' })
    const id = s.ledgers[0].sections![0].id
    const { step, e } = added('mayorly://add?title=Oil the hinge p3&ledger=errands/garden%20shed&priority=1', s)
    expect([e.title, e.ledgerId, e.sectionId, e.level]).toEqual(['Oil the hinge p3', 'home', id, 1])
    expect(step.says).toBe("Added 'Oil the hinge p3' to Errands, Garden shed, priority 1")
    // What is not there never costs the task.
    const no = added('mayorly://add?title=Bins&ledger=errands/attic&priority=soon', s)
    expect([no.e.ledgerId, no.e.sectionId ?? null, no.e.level ?? null]).toEqual(['home', null, null])
    expect(no.step.says).toBe("Added 'Bins' to Errands. There is no section called 'attic', and no priority in 'soon'")
    expect(added('mayorly://add?title=Bins&ledger=garage/attic', s).step.says).toBe("Added 'Bins' to the tray. There is no ledger called 'garage/attic'")
    expect(added('mayorly://add?title=Bins&priority=p4', s).e.level ?? null).toBeNull()
  })
  it('adds nothing without a title', () => {
    expect(follow('mayorly://add?notes=x')).toEqual({ do: 'no', why: 'That link has no title, so nothing was added' })
  })
})

describe('starting', () => {
  it('goes to the one task its name or its id settles', () => {
    for (const task of ['t1', 'entry:t1', 'fix the tap', 'Water the ferns']) {
      const step = follow(`mayorly://start?task=${encodeURIComponent(task)}`)
      if (step?.do !== 'start' || !step.action) throw new Error(JSON.stringify(step))
      expect(onDeskId(run(base, step.action))).toBe(step.id)
      expect(step.id).toBe(task.startsWith('Water') ? 't2' : 't1')
    }
  })
  it('changes nothing where the name fits several, none, or one that is done', () => {
    const why = (task: string) => ((x) => (x?.do === 'no' ? x.why : JSON.stringify(x)))(follow(`mayorly://start?task=${encodeURIComponent(task)}`))
    expect(why('water the')).toBe("2 tasks go by 'water the': the link has to say more of the name")
    expect(why('paint the fence')).toBe("No open task is called 'paint the fence'")
    expect(why('t4')).toBe("'Old form' is cleared already")
    expect(why('')).toBe('That link names no task')
  })
  it('never spends a coin: what is on the couch is the person\'s to sit down to', () => {
    expect(follow('mayorly://start?task=chess')).toEqual({ do: 'no', why: "'Chess' is on the couch, which costs coins: sit down yourself" })
  })
  it('goes on with a paused one, and leaves one that runs', () => {
    const on = run(base, { type: 'desk/select', entryId: 't1' })
    expect(follow('mayorly://start?task=t1', on)).toEqual({ do: 'start', action: null, id: 't1', says: "The desk is on 'Fix the tap' already" })
    expect(follow('mayorly://start?task=t1', run(on, { type: 'desk/pause' }))).toMatchObject({ action: { type: 'desk/resume' } })
  })
})

describe('opening', () => {
  it('knows its pages by what people call them, and each is one the app has', () => {
    expect([placeOf('Flow'), placeOf('ledgers'), placeOf('leisure'), placeOf("what's new"), placeOf('whats new'), placeOf('nowhere')]).toEqual(['flow', 'shelf', 'couch', null, 'news', null])
    const real = new Set(commandsOf(base, { app: true, mac: true }).map((c) => c.id))
    for (const [p, id] of Object.entries(DECK_PLACE)) if (id) expect([p, real.has(id)]).toEqual([p, true])
    expect(Object.keys(PHONE_PLACE)).toEqual(Object.keys(PLACES))
    const words = (Object.keys(PLACES) as Place[]).flatMap((p) => [p, ...PLACES[p]])
    expect(new Set(words).size).toBe(words.length)
  })
  it('opens a page, a task, a ledger, or the window where it was', () => {
    expect(follow('mayorly://open?tab=today')).toEqual({ do: 'open', place: 'today' })
    expect(follow('mayorly://open?ledger=errands')).toEqual({ do: 'openLedger', id: 'home' })
    expect(follow(linkTo('t2'))).toEqual({ do: 'openTask', kind: 'e', id: 't2' })
    expect(follow('mayorly://open?task=chess')).toMatchObject({ do: 'openTask', kind: 'c' })
    for (const url of ['mayorly://open', 'mayorly://deck', 'mayorly://open?tab=desk']) expect(follow(url)).toEqual({ do: 'show', what: 'deck' })
    expect(follow('mayorly://open?tab=attic')).toEqual({ do: 'no', why: "Mayorly has no page called 'attic'" })
  })
})

describe('what a link may not do', () => {
  it('says so and does nothing', () => {
    for (const url of ['mayorly://clear', 'mayorly://switch', 'mayorly://delete?task=t1', 'mayorly://', 'mayorly://settings/update']) expect(follow(url)?.do).toBe('no')
  })
  it('changes nothing that is there, whatever is asked of it', () => {
    const urls = ['capture?text=x', 'capture', 'deck', 'plus', 'pause', 'add?title=x&ledger=err', 'start?task=t1', 'open?task=t1', 'open?tab=market', 'clear', 'switch']
    for (const step of urls.map((u) => follow(`mayorly://${u}`)!)) {
      const action = step.do === 'add' || step.do === 'start' ? step.action : null
      if (action) expect(['entry/import', 'desk/select', 'desk/switch', 'desk/resume', 'desk/skipRest']).toContain(action.type)
    }
  })
})
