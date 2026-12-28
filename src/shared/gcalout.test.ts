import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '../core/index'
import { answersOf, batchOf, goneEvent, notice, outEvent, outId, ownOf, planOut, SESSION_NOTE, takeBack, writeOut, writerOf, type GEvent, type Noticed, type OutOp } from './gcalout'
import { replanAction } from './windows'

const NOW = Date.UTC(2026, 11, 28, 9)
const MIN = 60_000
const at = (day: number, h: number, m = 0) => Date.UTC(2026, 11, 28 + day, h, m)
const ctx = (now = NOW) => ({ now, newId: () => `n${Math.round(Math.random() * 1e9)}`, random: () => 0.5, device: 'mac' })

function plan(...acts: Action[]): MayorlyState {
  let s = emptyState()
  s.ledgers = [{ id: 'home', name: 'Home', code: 'HOM', criterion: 'The house.', glyph: 'house', handWritten: true, createdAt: NOW }]
  s.settings.calendar = { ...s.settings.calendar, tz: 'America/Chicago', horizonDays: 2, hours: Array.from({ length: 7 }, () => [{ start: 0, end: 1440 }]) }
  for (const a of acts) s = reduce(s, a, ctx()).state
  return reduce(s, replanAction(s, NOW), ctx()).state
}
/** What Google has once it has taken all of these. */
function taken(ops: OutOp[], had = new Map<string, GEvent>(), when = NOW): Map<string, GEvent> {
  const have = new Map(had)
  for (const o of ops) {
    if (o.do === 'delete') have.set(o.id, { ...have.get(o.id)!, gone: true })
    else {
      const was = had.get(o.id)
      const raw = { id: o.id, etag: `"${o.say}"`, updated: new Date(when).toISOString(), ...(was ? { summary: was.title, description: was.note, start: { dateTime: new Date(was.start).toISOString() }, end: { dateTime: new Date(was.end).toISOString() } } : {}), ...o.body }
      have.set(o.id, outEvent(raw)!)
    }
  }
  return have
}
const look = (have: Map<string, GEvent>, more: { alive?: string[]; took?: Map<string, string>; noticed?: Noticed } = {}) => ({ have, alive: new Set(more.alive ?? []), took: more.took ?? new Map<string, string>(), noticed: more.noticed ?? new Map() })
const DENTIST: Action = { type: 'calendar/event-put', event: { id: 'dentist', title: 'Dentist', start: at(1, 10), end: at(1, 11), note: 'The old card' } }

describe('names at Google', () => {
  it('are the same each time, in the letters Google takes, and read back', () => {
    for (const id of ['a', '4f2c0b1e-7d6a-4f0e-9b0e-6d1c2b3a4f5e', 'again:x:2026-12-28', 'series/2026-12-30@2027-01-04', 'ferns#12', 'recipe:Gie\u00dfen \ud83c\udf3f:2026-12-28']) {
      for (const kind of ['b', 'e'] as const) {
        const gid = outId(kind, id)
        expect(gid).toMatch(/^[a-v0-9]{5,1024}$/)
        expect(ownOf(gid)).toEqual({ kind, id })
      }
    }
    expect(outId('b', 'x')).not.toBe(outId('e', 'x'))
  })
  it('one made there keeps the name it has, and none that Google gives is taken for ours', () => {
    expect(outId('e', 'goo:4q1m8h2k3v5t6r7p8n9m0l1k2j')).toBe('4q1m8h2k3v5t6r7p8n9m0l1k2j')
    expect(ownOf('4q1m8h2k3v5t6r7p8n9m0l1k2j')).toBe(null)
    expect(ownOf('_6tlnaqrle5p6cpb4dhmjd0')).toBe(null)
    // One of a series, and what a series was cut into, are not that event of Google's.
    expect(ownOf(outId('e', 'goo:abcdef@2027-01-04'))).toEqual({ kind: 'e', id: 'goo:abcdef@2027-01-04' })
    expect(ownOf(outId('e', 'goo:abcdef/2027-01-04'))).toEqual({ kind: 'e', id: 'goo:abcdef/2027-01-04' })
  })
})

describe('what stands there', () => {
  it('is the sessions and your events up to the end of the range, never an outside one or a birthday', () => {
    let s = plan({ type: 'entry/add', id: 'sink', title: 'Fix the sink', ledgerId: 'home', estimateMin: 180 }, DENTIST, { type: 'calendar/event-put', event: { id: 'far', title: 'Far off', start: at(20, 10), end: at(20, 11) } }, { type: 'calendar/feed-add', id: 'f', label: 'Work', titles: true })
    s = reduce(s, { type: 'calendar/external', feedId: 'f', events: [{ id: 'f:1', feedId: 'f', title: 'Standup of theirs', start: at(0, 20), end: at(0, 21), allDay: false, free: false }], fetchedAt: NOW, error: null }, ctx()).state
    expect(planOut(s, NOW).map((x) => [x.title, x.note])).toEqual([['Fix the sink (1 of 2)', SESSION_NOTE], ['Fix the sink (2 of 2)', SESSION_NOTE], ['Dentist', 'The old card']])
    const ops = writeOut(s, look(new Map()), new Map(), NOW)
    expect(ops.map((o) => o.do)).toEqual(['insert', 'insert', 'insert'])
    expect(ops[2]).toMatchObject({ body: { summary: 'Dentist', start: { dateTime: '2026-12-29T10:00:00.000Z', timeZone: 'America/Chicago' } } })
    expect(JSON.stringify(ops[2])).not.toContain('"date"')
    expect(writeOut(s, look(taken(ops)), new Map(), NOW)).toEqual([])
  })

  it('is written as a difference: what is new, what is another and only that of it, and what is gone', () => {
    const s = plan(DENTIST, { type: 'calendar/event-put', event: { id: 'tea', title: 'Tea', start: at(1, 15), end: at(1, 16) } })
    const have = taken(writeOut(s, look(new Map()), new Map(), NOW))
    let t = reduce(s, { type: 'calendar/event-update', id: 'dentist', patch: { title: 'Dentist, upstairs' } }, ctx()).state
    t = reduce(t, { type: 'calendar/event-delete', id: 'tea' }, ctx()).state
    t = reduce(t, { type: 'calendar/event-put', event: { id: 'soup', title: 'Soup', start: at(1, 18), end: at(1, 19) } }, ctx()).state
    const ops = writeOut(t, look(have), new Map(), NOW)
    expect(ops.map((o) => [o.do, ownOf(o.id)!.id, o.do === 'delete' ? null : Object.keys(o.body)])).toEqual([
      ['delete', 'tea', null], ['patch', 'dentist', ['summary', 'extendedProperties']], ['insert', 'soup', ['id', 'summary', 'description', 'start', 'end', 'extendedProperties']],
    ])
    expect(writeOut(t, look(taken(ops, have)), new Map(), NOW)).toEqual([])
    // Over, it stays as it was, here and there.
    expect(writeOut(plan(), look(have), new Map(), at(1, 17))).toEqual([])
  })

  it('knows its own words again in the HTML that Google makes of them, and leaves a longer text there alone', () => {
    const note = 'Bring the old card.\nAsk: a <b and c> d, 5 < 6 & more'
    const s = plan({ type: 'calendar/event-put', event: { id: 'x', title: '  Dentist  ', start: at(1, 10), end: at(1, 11), note } })
    const [op] = writeOut(s, look(new Map()), new Map(), NOW)
    expect(op).toMatchObject({ body: { description: note } })
    const html = '<p>Bring the <b style="x">old</b> card.<br>Ask: a &lt;b and c&gt; d, 5 &lt; 6 &amp; more</p>'
    const g = outEvent({ ...(op as { body: object }).body, etag: '"1"', description: html })!
    expect(writeOut(s, look(new Map([[g.id, g]])), new Map(), NOW)).toEqual([])
    expect(takeBack(s, look(new Map([[g.id, g]])), NOW).actions).toEqual([])
    const long = outEvent({ id: 'made0there', summary: 'Trip', start: { dateTime: '2026-12-29T10:00:00Z' }, end: { dateTime: '2026-12-29T11:00:00Z' }, description: 'x'.repeat(900) })!
    const t = takeBack(s, look(new Map([[long.id, long]])), NOW).actions.reduce((y, a) => reduce(y, a, ctx()).state, s)
    expect(writeOut(t, look(new Map([[long.id, long]])), new Map(), NOW).filter((o) => o.id === long.id)).toMatchObject([{ do: 'patch', body: { extendedProperties: {} } }])
  })
})

describe('what was changed there', () => {
  const s = plan(DENTIST)
  const have = taken(writeOut(s, look(new Map()), new Map(), NOW))
  const [gid, g] = [...have][0]
  const moved = { ...g, start: at(1, 14), end: at(1, 15), etag: '"m"', updated: NOW + 5 * MIN }

  it('is taken once, and nothing that Mayorly wrote is', () => {
    expect(takeBack(s, look(have, { alive: [gid] }), NOW).actions).toEqual([])
    const there = new Map([[gid, moved]])
    expect(takeBack(s, look(there), NOW)).toMatchObject({ took: [gid], moved: 1, actions: [{ type: 'calendar/event-update', id: 'dentist', patch: { start: at(1, 14), end: at(1, 15) } }] })
    expect(takeBack(s, look(there, { took: new Map([[gid, '"m"']]) }), NOW).actions).toEqual([])
  })

  it('changed on both sides, the later one counts: Google says when, and here it counts from when it was seen', () => {
    const t = reduce(s, { type: 'calendar/event-update', id: 'dentist', patch: { start: at(1, 12), end: at(1, 13), note: 'The new card' } }, ctx()).state
    for (const [seen, wins] of [[NOW + 4 * MIN, 'there'], [NOW + 6 * MIN, 'here']] as const) {
      const noticed: Noticed = new Map()
      notice(planOut(t, NOW), have, noticed, seen)
      // Seen again later, it is no newer for that.
      notice(planOut(t, NOW), have, noticed, seen + 60 * MIN)
      const l = look(new Map([[gid, moved]]), { noticed })
      const back = takeBack(t, l, NOW)
      expect(back.actions).toEqual(wins === 'there' ? [{ type: 'calendar/event-update', id: 'dentist', patch: { start: at(1, 14), end: at(1, 15) } }] : [])
      const u = back.actions.reduce((x, a) => reduce(x, a, ctx()).state, t)
      expect(writeOut(u, l, new Map(), NOW)).toMatchObject([wins === 'there' ? { do: 'patch', body: { description: 'The new card' } } : { do: 'patch', body: { start: { dateTime: '2026-12-29T12:00:00.000Z' }, description: 'The new card' } }])
    }
    // Deleted there before it was changed here: it stays, and is there again.
    const noticed: Noticed = new Map([[gid, { say: '', at: NOW + 6 * MIN }]])
    expect(takeBack(t, look(new Map([[gid, goneEvent(gid, NOW + 5 * MIN)]]), { alive: [gid], noticed }), NOW).actions).toEqual([])
    expect(writeOut(t, look(new Map([[gid, goneEvent(gid, NOW + 5 * MIN)]])), new Map(), NOW)).toMatchObject([{ do: 'patch', body: { status: 'confirmed', summary: 'Dentist' } }])
  })

  it('a session moved whose place in the plan is another by now pins the task all the same, and one that is cleared is let go', () => {
    const p = plan({ type: 'entry/add', id: 'sink', title: 'Fix the sink', ledgerId: 'home', estimateMin: 60 })
    const there = taken(writeOut(p, look(new Map()), new Map(), NOW))
    const [id, b] = [...there][0]
    const m = new Map([[id, { ...b, start: at(1, 14), end: at(1, 15), etag: '"m"' }]])
    expect(takeBack(p, look(m), NOW).actions).toEqual([{ type: 'calendar/pin', blockId: ownOf(id)!.id, start: at(1, 14), end: at(1, 15) }])
    const none = { ...p, calendar: { ...p.calendar, blocks: [] } }
    expect(takeBack(none, look(m), NOW).actions).toEqual([{ type: 'calendar/event-add', title: '', entryId: 'sink', start: at(1, 14), end: at(1, 15) }])
    const cleared = reduce(p, { type: 'entry/complete', id: 'sink' }, ctx()).state
    expect(takeBack(cleared, look(m), NOW).actions).toEqual([])
    // Into the past is nowhere a plan can go.
    expect(takeBack(p, look(new Map([[id, { ...b, start: at(-1, 14), end: at(-1, 15), etag: '"m"' }]])), NOW).actions).toEqual([])
  })

  it('reads how one made there comes back, by the clock of the zone it was made in', () => {
    const made = (rule: string, more: object = {}) => {
      const e = outEvent({ id: 'made0there', summary: 'Bins', start: { dateTime: '2026-12-29T02:00:00Z', timeZone: 'America/Chicago' }, end: { dateTime: '2026-12-29T02:15:00Z' }, recurrence: [rule], ...more })!
      return takeBack(s, look(new Map([[e.id, e]])), NOW).actions.map((a) => (a.type === 'calendar/event-put' ? [a.event.repeat, a.event.until ?? null] : a.type === 'calendar/event-update' ? a.patch : a))
    }
    // Monday evening in Chicago, Tuesday where the moment is written.
    expect(made('RRULE:FREQ=WEEKLY;WKST=SU;UNTIL=20270202T055959Z;BYDAY=MO,TH')).toEqual([[{ every: 'week', n: 1, days: [1, 4] }, '2027-02-01']])
    expect(made('RRULE:FREQ=DAILY;INTERVAL=2;COUNT=5')).toEqual([[{ every: 'day', n: 2 }, null], { times: 5 }])
    expect(made('RRULE:FREQ=MONTHLY')).toEqual([[{ every: 'month', n: 1, day: 28 }, null]])
    expect(made('RRULE:FREQ=MONTHLY;BYDAY=2TU')).toEqual([])
    expect(made('RRULE:FREQ=DAILY', { recurrence: ['RRULE:FREQ=DAILY', 'EXDATE:20270101T020000Z'] })).toEqual([])
  })
})

describe('who writes', () => {
  const by = (id: string, words: MayorlyState['words'] = []) => writerOf({ ...emptyState(), words, desk: { ...emptyState().desk, device: { id, name: id, at: 9 } } })
  it('is the computer with the desk, and the one used last while a phone has it', () => {
    expect([writerOf(emptyState()), by('mac'), by('phone-1', [{ at: 1, by: 'mac' }, { at: 2, by: 'pc' }, { at: 9, by: 'phone-1' }]), by('phone-1')]).toEqual([null, 'mac', 'pc', null])
  })
})

describe('many calls as one', () => {
  it('are parts of one request, and the answers are found by their number in whatever order they come', () => {
    const text = batchOf([{ method: 'PATCH', path: '/calendar/v3/calendars/c/events/a', etag: '"1"', body: { summary: 'Gie\u00dfen' } }, { method: 'DELETE', path: '/calendar/v3/calendars/c/events/b' }], 'x')
    expect(text.split('\r\n')).toEqual([
      '--x', 'Content-Type: application/http', 'Content-ID: <1>', '', 'PATCH /calendar/v3/calendars/c/events/a HTTP/1.1', 'If-Match: "1"', 'Content-Type: application/json; charset=UTF-8', '', '{"summary":"Gie\u00dfen"}',
      '--x', 'Content-Type: application/http', 'Content-ID: <2>', '', 'DELETE /calendar/v3/calendars/c/events/b HTTP/1.1', '', '', '--x--', '',
    ])
    const part = (id: string, status: string, body = '') => `--b_1\r\nContent-Type: application/http\r\nContent-ID: <response-${id}>\r\n\r\nHTTP/1.1 ${status}\r\nETag: "2"\r\n\r\n${body}\r\n`
    const said = `${part('3', '403 Forbidden', '{\r\n "error": {"errors": [{"reason": "rateLimitExceeded"}]}\r\n}')}${part('1', '200 OK', '{"id": "a"}')}${part('2', '204 No Content')}--b_1--`
    expect(answersOf('multipart/mixed; boundary=b_1', said, 4)).toEqual([{ status: 200, body: { id: 'a' } }, { status: 204, body: null }, { status: 403, body: { error: { errors: [{ reason: 'rateLimitExceeded' }] } } }, null])
    expect(answersOf('multipart/mixed; boundary="b_1"', said, 1)).toEqual([{ status: 200, body: { id: 'a' } }])
    expect(answersOf('text/html', said, 2)).toEqual([null, null])
  })
})
