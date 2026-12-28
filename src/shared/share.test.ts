import { describe, expect, it } from 'vitest'
import { baseOf, emptyState, reduce, zonedEpoch, type Action, type Entry, type MayorlyState } from '../core/index'
import {
  addedIn, addedLine, bySaid, GUEST, guestName, listOf, readAct, shareBook, shareRequest, shareSaid, sharesIn, SHOWN_MOST, sourceOf, stepsOf, tellAdded, TITLE_MOST, TOLD_EVERY_MS, UNDO_MS,
  type Added, type GuestAct, type ShareAsk, type ShareChoice, type ShareSaid,
} from './share'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const MIN = 60_000
const DAY = 86_400_000
let n = 0
const run = (s: MayorlyState, now: number, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const ledger = (name: string): Action => ({ type: 'ledger/create', name, criterion: `What is ${name}`, glyph: 'House' as never })
const world = (...lines: string[]) => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, NOW, ledger('Groceries'), ledger('Private'), ...lines.map((text): Action => ({ type: 'entry/capture', text })))
}
const idOf = (s: MayorlyState, name = 'Groceries') => s.ledgers.find((l) => l.name === name)!.id
const of = (s: MayorlyState, title: string): Entry => s.entries.find((e) => e.title === title)!
const EDIT: ShareChoice = { edit: true, notes: false }
const seen = (s: MayorlyState, choice = EDIT, now = NOW, name?: string) => listOf(sourceOf(s, idOf(s, name)), choice, now)
const key = (k: string) => `share-${k}`
const steps = (s: MayorlyState, a: GuestAct, { by = 'Sam', choice = EDIT, now = NOW } = {}) => stepsOf(s, idOf(s), choice, a, by, now)
/** Does it, and what the page was told. */
const does = (s: MayorlyState, a: GuestAct, how: { by?: string; choice?: ShareChoice; now?: number } = {}) => {
  const x = steps(s, a, how)
  return 'no' in x ? { s, no: x.no } : { s: run(s, how.now ?? NOW, ...x.steps), said: x.said, n: x.steps.length }
}

describe('what a link shows', () => {
  it('is the ledger, its open tasks with their days and checklists, and what was ticked off today', () => {
    let s = world('groceries: milk tomorrow', 'groceries: eggs', 'groceries: rice not before Friday', 'groceries: bread', 'private: call the dentist')
    s = run(s, NOW, { type: 'entry/subtask-add', id: of(s, 'eggs').id, text: 'brown ones' }, { type: 'entry/complete', id: of(s, 'bread').id })
    const list = seen(s)!
    expect(list).toMatchObject({ name: 'Groceries', edit: true, more: 0 })
    expect(list.open.map((t) => [t.title, t.due, t.lines?.map((l) => l.text)])).toEqual([['eggs', undefined, ['brown ones']], ['milk', 'tomorrow', undefined], ['rice', 'from Fri', undefined]])
    expect(list.done.map((t) => t.title)).toEqual(['bread'])
    // The next day that is over, by the account's clock.
    expect(seen(s, EDIT, NOW + DAY)!.done).toEqual([])
    expect(seen(s, EDIT, NOW + 3 * DAY)!.open.find((t) => t.title === 'milk')).toMatchObject({ due: 'late, since Tue', late: true })
  })
  it('says nothing else of the account, whatever a task has on it', () => {
    let s = world('groceries: milk #errand ~20', 'private: call the dentist')
    const id = of(s, 'milk').id
    s = run(s, NOW, { type: 'entry/note', id, text: 'the blue one' }, { type: 'entry/next', id, text: 'ask at the counter' }, { type: 'entry/cue-add', id, text: 'when it rings' },
      { type: 'entry/update', id, patch: { wait: { kind: 'waiting', on: of(s, 'call the dentist').id, at: NOW }, rush: true } }, { type: 'desk/deploy', mode: 'pomodoro', supersetId: null, entryId: id, ledgerId: idOf(s), leisureId: null } as Action)
    const list = seen(s)!
    expect(Object.keys(list).sort()).toEqual(['color', 'done', 'edit', 'more', 'name', 'open'])
    expect(list.open).toEqual([{ id, title: 'milk', free: true }])
    for (const word of ['dentist', 'Private', 'errand', 'counter', 'blue', 'rings', 'What is']) expect(JSON.stringify(list)).not.toContain(word)
  })
  it('says nothing of when it rings nor of where', () => {
    let s = world('groceries: milk')
    const id = of(s, 'milk').id
    s = run(s, NOW, { type: 'entry/update', id, patch: { remindAt: NOW + DAY, alarm: true, place: { name: 'Lake house', lat: 10.25, lng: -40.75, radius: 300, on: 'arrive' } } })
    expect(of(s, 'milk')).toMatchObject({ alarm: true, place: { name: 'Lake house' } })
    const list = seen(s)!
    expect(Object.keys(list.open[0]).filter((k) => ['alarm', 'place', 'remindAt'].includes(k))).toEqual([])
    expect(JSON.stringify(list)).not.toMatch(/Lake|40\.75|10\.25|alarm/)
  })
  it('has the headings of the ledger that something stands under, in their order, and how much a task matters as its number', () => {
    let s = world('groceries: milk', 'groceries: soap', 'groceries: eggs', 'groceries: sponge', 'groceries: ferns', 'private: call the dentist')
    const at = idOf(s)
    s = run(s, NOW, ...['Bath', 'Freezer', 'Kitchen'].map((name): Action => ({ type: 'section/add', ledgerId: at, name })), { type: 'section/add', ledgerId: idOf(s, 'Private'), name: 'Teeth' }, { type: 'section/rename', ledgerId: at, id: `section:${at}:bath`, name: 'Bathroom' })
    const [bath, , kitchen] = s.ledgers.find((l) => l.id === at)!.sections!
    s = run(s, NOW, { type: 'entry/batch', ids: [of(s, 'eggs').id], patch: { sectionId: kitchen.id, level: 1 } }, { type: 'entry/batch', ids: [of(s, 'soap').id, of(s, 'sponge').id], patch: { sectionId: bath.id } }, { type: 'entry/update', id: of(s, 'soap').id, patch: { notBefore: NOW + 2 * DAY } })
    const list = seen(s)!
    expect(list.sections).toEqual(['Bathroom', 'Kitchen'])
    // In each what is put off stands behind what is for now, as without headings.
    expect(list.open.map((t) => [t.title, t.under ?? null, t.level ?? null])).toEqual([['milk', null, null], ['ferns', null, null], ['sponge', 0, null], ['soap', 0, null], ['eggs', 1, 1]])
    // Neither an empty one, nor what one was called before, nor the ledger's own ids.
    for (const word of ['Freezer', 'Teeth', 'section:', at]) expect(JSON.stringify(list)).not.toContain(word)
    // What a guest adds stands above them, its words as they are written.
    const after = does(s, { act: 'add', text: 'bin bags p1', id: key('a') })
    expect(seen(after.s)!.open.find((t) => t.title === 'bin bags p1')).toEqual({ id: key('a'), title: 'bin bags p1', free: true })
    expect(seen(after.s, EDIT, NOW, 'Private')!.sections).toBeUndefined()
  })
  it('has notes only where the owner said so', () => {
    let s = world('groceries: milk')
    s = run(s, NOW, { type: 'entry/note', id: of(s, 'milk').id, text: 'the blue one' })
    expect(seen(s)!.open[0].notes).toBeUndefined()
    expect(seen(s, { edit: false, notes: true })).toMatchObject({ edit: false, open: [{ notes: 'the blue one' }] })
  })
  it(`shows ${SHOWN_MOST} open tasks at most and says how many more there are`, () => {
    const s = world(...Array.from({ length: SHOWN_MOST + 7 }, (_, i) => `groceries: thing ${i}`))
    const list = seen(s)!
    expect([list.open.length, list.more]).toEqual([SHOWN_MOST, 7])
  })
  it('is no list once the ledger is folded into another or deleted', () => {
    const s = world('groceries: milk')
    const at = idOf(s)
    const from = (x: MayorlyState) => listOf(sourceOf(x, at), EDIT, NOW)
    expect(from(run(s, NOW, { type: 'ledger/delete', id: at } as Action))).toBeNull()
    expect(from(s)).not.toBeNull()
  })
})

describe('what a guest may ask for', () => {
  const K = 'k'.repeat(22)
  it('is read out of what came, and nothing else is', () => {
    expect(readAct({ act: 'add', text: '  oat \n milk\u202e  ', key: K }, key)).toEqual({ act: 'add', text: 'oat milk', id: key(K) })
    expect(readAct({ act: 'line', id: 'a', line: 'b', done: true }, key)).toEqual({ act: 'line', id: 'a', line: 'b', done: true })
    for (const x of [null, 3, 'add', {}, { act: 'add', text: '', key: K }, { act: 'add', text: 'x' }, { act: 'add', text: 'x', key: 'short' }, { act: 'tick' }, { act: 'tick', id: {} }, { act: 'delete', id: 'a' }, { act: 'line', id: 'a', line: 'b' }, { act: 'entry/update', id: 'a' }]) expect(readAct(x, key)).toBeNull()
  })
  it('has its name cut, and never through the middle of an emoji', () => {
    const a = readAct({ act: 'add', text: `${'x'.repeat(TITLE_MOST - 1)}🍓🍓`, key: K }, key)
    expect(a).toMatchObject({ text: 'x'.repeat(TITLE_MOST - 1) })
  })
  it('gives a name that is one line and no dress', () => {
    expect([guestName(' Sam '), guestName('<b>Sam</b>\n'), guestName(''), guestName(null), guestName('🎉'), guestName('小明'), guestName('x'.repeat(200)).length]).toEqual(['Sam', 'b Sam b', GUEST, GUEST, GUEST, '小明', 40])
  })
})

describe('what it comes to', () => {
  it('adds to the shared ledger alone, with the day read out of the words and who it was', () => {
    let s = world()
    s = does(s, { act: 'add', text: 'Milk by Friday', id: 'share-a' }).s
    expect(of(s, 'Milk')).toMatchObject({ id: 'share-a', ledgerId: idOf(s), by: 'Sam', due: zonedEpoch(TZ, 2027, 1, 1, 23 * 60 + 59) })
    // A code in front, a tag and "remind me" are only words here: a guest reaches no other list, and rings on nobody's phone.
    for (const [text, title] of [['private: a secret', 'private: a secret'], ['couch: a film', 'couch: a film'], ['chore: dishes', 'chore: dishes'], ['ferns #private', 'ferns #private'], ['remind me to buy tea', 'remind me to buy tea']]) {
      const x = does(s, { act: 'add', text, id: `share-${title}` }).s
      expect(of(x, title)).toMatchObject({ ledgerId: idOf(s), by: 'Sam' })
      expect([of(x, title).tags, of(x, title).remindAt, x.leisure.length, x.chores.length]).toEqual([undefined, undefined, s.leisure.length, s.chores.length])
    }
    expect(does(s, { act: 'add', text: 'Water the ferns every Sunday', id: 'share-w' })).toMatchObject({ said: 'Added Water the ferns, every Sunday, first Sun' })
    expect(of(does(s, { act: 'add', text: 'Water the ferns every Sunday', id: 'share-w' }).s, 'Water the ferns').repeat).toMatchObject({ every: 'week' })
  })
  it('is one task however often the same line is sent', () => {
    const add: GuestAct = { act: 'add', text: 'Milk', id: 'share-a' }
    let s = does(world(), add).s
    expect(does(s, add)).toMatchObject({ n: 0, said: 'Added Milk' })
    // Taken back meanwhile, it does not come again.
    s = does(s, { act: 'undo', id: 'share-a' }).s
    expect(does(s, add).n).toBe(0)
    expect(s.trash.map((e) => e.title)).toEqual(['Milk'])
  })
  it('ticks and unticks a task and the lines of its checklist, each to how it was asked for', () => {
    let s = world('groceries: eggs')
    const id = of(s, 'eggs').id
    s = run(s, NOW, { type: 'entry/subtask-add', id, text: 'brown ones' })
    const line = of(s, 'eggs').subtasks![0].id
    s = does(s, { act: 'line', id, line, done: true }).s
    expect(of(s, 'eggs').subtasks![0].done).toBe(true)
    expect(does(s, { act: 'line', id, line, done: true }).n).toBe(0)
    s = does(s, { act: 'tick', id }).s
    expect(of(s, 'eggs').doneAt).toBe(NOW)
    expect(does(s, { act: 'tick', id }).n).toBe(0)
    // Of another day it is history, and not a guest's to open.
    expect(does(s, { act: 'untick', id }, { now: NOW + DAY }).no).toBeTruthy()
    expect(of(does(s, { act: 'untick', id }).s, 'eggs').doneAt).toBeNull()
  })
  it('takes back only what was just added, and not once somebody made something of it', () => {
    const s = does(world('groceries: eggs'), { act: 'add', text: 'Milk', id: 'share-a' }).s
    const undo: GuestAct = { act: 'undo', id: 'share-a' }
    expect(does(s, undo).s.entries.map((e) => e.title)).toEqual(['eggs'])
    expect(does(s, undo, { now: NOW + UNDO_MS + MIN }).no).toBeTruthy()
    expect(does(run(s, NOW, { type: 'entry/note', id: 'share-a', text: 'oat' }), undo).no).toBeTruthy()
    expect(does(run(s, NOW, { type: 'entry/complete', id: 'share-a' }), undo).no).toBeTruthy()
    expect(does(run(s, NOW, { type: 'entry/update', id: 'share-a', patch: { ledgerId: idOf(s, 'Private') } }), undo).no).toBeTruthy()
    const on = run(s, NOW, { type: 'desk/select', entryId: 'share-a' } as Action)
    expect(does(on, undo).no).toBeTruthy()
    // What the owner wrote is never a guest's to take away.
    expect(does(s, { act: 'undo', id: of(s, 'eggs').id }).no).toBeTruthy()
  })
  it('refuses everything where the link is only to look at, and all that is not in its ledger', () => {
    const s = world('groceries: eggs', 'private: call the dentist')
    const [eggs, dentist] = [of(s, 'eggs').id, of(s, 'call the dentist').id]
    const look = { choice: { edit: false, notes: false } }
    for (const a of [{ act: 'add', text: 'x', id: 'share-x' }, { act: 'tick', id: eggs }, { act: 'untick', id: eggs }, { act: 'undo', id: 'share-x' }] as GuestAct[]) expect(does(s, a, look).no).toBe('This list can only be looked at.')
    for (const a of [{ act: 'tick', id: dentist }, { act: 'untick', id: dentist }, { act: 'undo', id: dentist }, { act: 'line', id: dentist, line: 'x', done: true }] as GuestAct[]) expect(does(s, a).no).toBeTruthy()
  })
})

describe('who added it', () => {
  const s = does(world(), { act: 'add', text: 'Milk', id: 'share-a' }, { by: `  Sam \n of  the ${'long '.repeat(20)}name` }).s
  it('is one line of 40 characters, and said on the row', () => {
    expect(of(s, 'Milk').by).toHaveLength(40)
    expect([bySaid({ by: 'Sam' }), bySaid({ by: GUEST }), bySaid({}), bySaid({ by: 7 })]).toEqual(['by Sam', 'by a guest', '', ''])
  })
  it('stands through an app that knows nothing of it, and through a merge', () => {
    const theirs = structuredClone(s) as { entries: Partial<Entry>[] } & MayorlyState
    delete theirs.entries.find((e) => e.id === 'share-a')!.by
    theirs.entries.find((e) => e.id === 'share-a')!.title = 'Oat milk'
    for (const a of [{ type: 'sync/replace', state: theirs }, { type: 'sync/merge', state: theirs, syncedAt: NOW, base: baseOf(s) }] as Action[]) expect(run(s, NOW + MIN, a).entries.find((e) => e.id === 'share-a')).toMatchObject({ title: 'Oat milk', by: of(s, 'Milk').by })
    // Deleted there, and put back: still Sam's.
    const gone = structuredClone(run(s, NOW + MIN, { type: 'entry/delete', id: 'share-a' }))
    delete (gone.trash[0] as Partial<Entry>).by
    const back = run(run(s, NOW + 2 * MIN, { type: 'sync/replace', state: gone }), NOW + 3 * MIN, { type: 'entry/restore', id: 'share-a' })
    expect(back.entries[0].by).toBe(of(s, 'Milk').by)
  })
  it('is no word of anything else', () => {
    const odd = structuredClone(s) as unknown as { entries: { by: unknown }[] }
    odd.entries[0].by = { a: 1 }
    expect(run(world(), NOW, { type: 'sync/replace', state: odd }).entries[0]).not.toHaveProperty('by')
  })
  it('is not on a copy the owner makes, nor on the next one of a task that comes back', () => {
    const twice = run(s, NOW, { type: 'entry/duplicate', id: 'share-a' })
    expect(twice.entries.map((e) => !!e.by)).toEqual([true, false])
    const weekly = does(world(), { act: 'add', text: 'Water the ferns every Monday', id: 'share-w' }).s
    expect(run(weekly, NOW, { type: 'entry/complete', id: 'share-w' }).entries.map((e) => !!e.by)).toEqual([true, false])
  })
})

describe('what the owner hears', () => {
  const x = (title: string, by = 'Sam', name = 'Groceries'): Added => ({ id: title, by, title, ledger: name })
  it('is what a guest added and was not here, never what was ticked, nor a whole account that has only just come', () => {
    const before = world('groceries: eggs')
    const after = does(does(before, { act: 'add', text: 'Milk', id: 'share-a' }).s, { act: 'tick', id: of(before, 'eggs').id }).s
    expect(addedIn(before, after, NOW)).toEqual([{ id: 'share-a', by: 'Sam', title: 'Milk', ledger: 'Groceries' }])
    expect(addedIn(after, after, NOW)).toEqual([])
    expect(addedIn(emptyState(), after, NOW)).toEqual([])
    expect(addedIn(before, after, NOW + 2 * DAY)).toEqual([])
    // Taken back here, and put back by a sync that had not heard of that: no news.
    expect(addedIn(run(after, NOW, { type: 'entry/delete', id: 'share-a' }), after, NOW)).toEqual([])
  })
  it('is one plain line', () => {
    expect(addedLine([x('Milk')])).toBe('Sam added Milk to Groceries')
    expect(addedLine([x('Milk'), x('Eggs'), x('Tea')])).toBe('Sam added 3 to Groceries')
    expect(addedLine([x('Milk'), x('Eggs', 'Kim')])).toBe('Guests added 2 to Groceries')
    expect(addedLine([x('Milk'), x('Paint', 'Sam', 'House')])).toBe('Sam added 2 to your shared lists')
  })
  it('comes once a minute at most, the others of that minute together, without those taken back', () => {
    let now = 0
    const due: { at: number; fn: () => void }[] = []
    const lines: string[] = []
    const gone = new Set<string>()
    const hear = tellAdded((l) => lines.push(l), (id) => !gone.has(id), { now: () => now, later: (fn, ms) => due.push({ at: now + ms, fn }) })
    const to = (t: number) => { now = t; for (const d of due.splice(0)) if (d.at <= t) d.fn(); else due.push(d) }
    hear([x('Milk')])
    expect(lines).toEqual(['Sam added Milk to Groceries'])
    to(10_000); hear([x('Eggs')]); hear([])
    to(20_000); hear([x('Tea'), x('Salt')])
    gone.add('Salt')
    expect(lines).toHaveLength(1)
    to(TOLD_EVERY_MS)
    expect(lines).toEqual(['Sam added Milk to Groceries', 'Sam added 2 to Groceries'])
    // The minute after that line counts from it.
    to(TOLD_EVERY_MS + 1000); hear([x('Bread')])
    expect(lines).toHaveLength(2)
    to(2 * TOLD_EVERY_MS + 1000)
    expect(lines.at(-1)).toBe('Sam added Bread to Groceries')
    to(10 * TOLD_EVERY_MS); hear([x('Jam')])
    expect(lines.at(-1)).toBe('Sam added Jam to Groceries')
  })
})

describe('the request an app makes', () => {
  it('goes by what was asked, and its answer is read with care', () => {
    expect(shareRequest({ do: 'list' })).toEqual({ path: '/shares', method: 'GET' })
    expect(shareRequest({ do: 'set', ledgerId: 'a/b', edit: true, notes: false })).toEqual({ path: '/shares/a%2Fb', method: 'PUT', body: '{"edit":true,"notes":false}' })
    expect([shareRequest({ do: 'renew', ledgerId: 'x' }), shareRequest({ do: 'stop', ledgerId: 'x' })]).toEqual([{ path: '/shares/x/renew', method: 'POST' }, { path: '/shares/x', method: 'DELETE' }])
    expect(sharesIn({ shares: [{ ledgerId: 'a', url: 'https://x.test/list#t', edit: true, more: 1 }, { ledgerId: 3 }, null] })).toEqual([{ ledgerId: 'a', url: 'https://x.test/list#t', edit: true, notes: false }])
    expect([sharesIn(null), sharesIn({ error: 'x' })]).toEqual([null, null])
  })
})

describe('the links as the screens have them', () => {
  const link = (ledgerId: string) => ({ ledgerId, url: `https://x.test/list#${ledgerId}`, edit: true, notes: false })
  it('says why not in the server’s own words, and in plain ones where it has none', () => {
    expect(shareSaid(200, { shares: [link('a')] })).toEqual({ shares: [link('a')] })
    expect(shareSaid(409, { error: '60 ledgers are shared already. Stop sharing one first.' })).toEqual({ error: '60 ledgers are shared already. Stop sharing one first.' })
    for (const [status, raw] of [[500, { error: 'boom' }], [404, null], [200, { ok: true }]] as const) expect(shareSaid(status, raw)).toEqual({ error: `The server answered ${status}. Try again in a moment.` })
  })
  it('go by the answer asked for last, are looked at again after half a minute, and are gone with the account', async () => {
    const asked: { a: ShareAsk; answer: (r: ShareSaid) => void }[] = []
    const book = shareBook((a) => new Promise((answer) => asked.push({ a, answer })))
    let told = 0
    book.on(() => told++)
    book.look(0)
    book.look(20_000)
    expect(asked).toHaveLength(1)
    // Shared while the first look is still on its way, whose answer comes later and knows nothing of it.
    const set = book.run({ do: 'set', ledgerId: 'a', edit: true, notes: false })
    asked[1].answer({ shares: [link('a')] })
    expect(await set).toBeNull()
    asked[0].answer({ shares: [] })
    await Promise.resolve()
    expect([book.all(), told]).toEqual([[link('a')], 1])
    // What went wrong is said and leaves what there is.
    const stop = book.run({ do: 'stop', ledgerId: 'a' })
    asked[2].answer({ error: 'No.' })
    expect([await stop, book.all().length]).toEqual(['No.', 1])
    book.look(31_000)
    book.forget()
    asked[3].answer({ shares: [link('a')] })
    await Promise.resolve()
    expect(book.all()).toEqual([])
    book.look(32_000)
    expect(asked).toHaveLength(5)
  })
})
