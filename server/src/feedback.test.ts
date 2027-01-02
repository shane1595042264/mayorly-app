import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { app } = await import('./app.js')
const { issueToken, revokeAll } = await import('./auth.js')
const { pool } = await import('./db.js')
const { forgetBoard, startFeedback } = await import('./feedback.js')
const { BASE, makeUser } = await import('./test/flow.js')

// Feedback and its history (MAYOR-74) over the server's own routes and SQL, with Jira stood in for:
// what the search answers is what the real board answered on 2026-12-22, cut to the fields asked for.

type Issue = { key: string; summary: string; labels?: string[]; state?: 'new' | 'indeterminate' | 'done'; changed?: string; created?: string; lines?: string[] }
const NOW = Date.parse('2026-12-22T18:00:00Z')
const DAY = 24 * 3_600_000
const at = (ms: number) => new Date(ms).toISOString().replace('Z', '+0000')

let issues: Issue[] = []
let n = 100
let searches = 0
let asked: { jql: string; fields: string[]; nextPageToken?: string }[] = []
/** What Jira answers a search with, when it is not the board. */
let trouble: (() => Response) | null = null
let refuse = false
let filed: { summary: string; labels: string[]; description: unknown }[] = []

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  issues = []
  searches = 0
  asked = []
  trouble = null
  refuse = false
  filed = []
  forgetBoard()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const path = new URL(url).pathname
    if (path.endsWith('/search/jql')) {
      searches++
      const q = JSON.parse(init!.body!) as (typeof asked)[number]
      asked.push(q)
      if (trouble) return trouble()
      const from = Number(q.nextPageToken ?? 0)
      const page = issues.slice(from, from + 100)
      const more = from + 100 < issues.length
      return Response.json({
        issues: page.map((i) => ({ id: '1', key: i.key, fields: { summary: i.summary, labels: i.labels ?? [], status: { name: 'x', statusCategory: { key: i.state ?? 'new' } }, created: i.created ?? at(NOW - 3 * DAY), statuscategorychangedate: i.changed ?? at(NOW - 2 * DAY), ...(q.fields.includes('description') ? { description: { type: 'doc', version: 1, content: (i.lines ?? []).map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })) } } : {}) } })),
        isLast: !more, ...(more ? { nextPageToken: String(from + 100) } : {}),
      })
    }
    if (path.endsWith('/issue')) {
      if (refuse) return new Response('no', { status: 400 })
      filed.push((JSON.parse(init!.body!) as { fields: (typeof filed)[number] }).fields)
      return Response.json({ key: `MAYOR-${++n}` })
    }
    return new Response('', { status: 404 })
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function person(email?: string) {
  const user = await makeUser(email)
  const token = await issueToken(user, 0)
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  return {
    user,
    send: (text: string, extra: Record<string, unknown> = {}) => app.request(`${BASE}/feedback`, { method: 'POST', headers, body: JSON.stringify({ text, platform: 'mac', version: '0.1', ...extra }) }),
    raw: () => app.request(`${BASE}/feedback`, { headers }),
    history: async () => (await app.request(`${BASE}/feedback`, { headers })).json() as Promise<{ admin: boolean; at: string | null; mine: { key: string; title: string; text: string; state: string | null; changedAt: string | null }[]; board: { key: string; title: string; state: string; from?: string }[] }>,
  }
}
const rows = async (user: string) => (await pool.query('SELECT key, text FROM feedback WHERE user_id = $1', [user])).rows

describe('sending', () => {
  it('files one id once, together, later and after a restart, charging it once', async () => {
    const p = await person()
    const send = async (id = 'abc12_-D') => (await p.send('same words', { id })).json()
    const [first, second] = await Promise.all([send(), send()])
    expect(first).toEqual({ ok: true, key: `MAYOR-${n}` })
    expect(second).toEqual(first)
    for (let i = 0; i < 21; i++) expect(await send()).toEqual(first)
    expect(await send('x'.repeat(64))).toEqual({ ok: true, key: `MAYOR-${n}` })
    expect(filed).toHaveLength(2)
    forgetBoard()
    expect(await send()).toEqual(first)
    expect(await rows(p.user)).toHaveLength(2)
    vi.setSystemTime(NOW + 31 * DAY)
    expect(await send()).not.toEqual(first)
    expect(filed).toHaveLength(3)
    expect((await pool.query('SELECT id FROM feedback_ids')).rows).toEqual([{ id: 'abc12_-D' }])
  })

  it('attaches a picture once for a sender without an account', async () => {
    const jira = fetch
    const attach = vi.fn(() => new Response('[]'))
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => url.endsWith('/attachments') ? attach() : jira(url, init)))
    const send = async () => (await app.request(`${BASE}/feedback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'photo-123', text: 'A picture', screenshot: 'data:image/png;base64,WA==' }),
    })).json()
    const [a, b] = await Promise.all([send(), send()])
    expect(a).toEqual(b)
    forgetBoard()
    expect(await send()).toEqual(a)
    expect(attach).toHaveBeenCalledOnce()
    expect(filed).toHaveLength(1)
  })

  it('retries only the receipt if the disk went away as Jira answered', async () => {
    const p = await person()
    const send = async () => (await p.send('A word', { id: 'lost-write' })).json()
    const jira = vi.mocked(fetch).getMockImplementation()!
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(fetch).mockImplementationOnce(async (...args) => {
      const answer = await jira(...args)
      vi.spyOn(pool, 'query').mockRejectedValueOnce(new Error('No disk'))
      return answer
    })
    const first = await send()
    expect(first).toEqual({ ok: true, key: `MAYOR-${n}` })
    expect(await send()).toEqual(first)
    forgetBoard()
    expect(await send()).toEqual(first)
    expect(filed).toHaveLength(1)
  })

  it('ignores bad ids and tries the same good id again when Jira is away', async () => {
    const p = await person()
    for (const id of ['1234567', 'a'.repeat(65), 'eight or more', 123456789]) {
      await p.send('one', { id })
      await p.send('two', { id })
    }
    expect(filed).toHaveLength(8)
    const send = () => p.send('again', { id: 'after-Jira' })
    refuse = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (let i = 0; i < 21; i++) expect((await send()).status).toBe(502)
    refuse = false
    expect((await send()).status).toBe(200)
    expect(filed).toHaveLength(9)
  })

  it('keeps what a signed-in person sent with their account, and nothing of anyone else', async () => {
    const p = await person()
    const r = await p.send('The timer jumps\nwhen I switch')
    expect(await r.json()).toEqual({ ok: true, key: `MAYOR-${n}` })
    expect(await rows(p.user)).toEqual([{ key: `MAYOR-${n}`, text: 'The timer jumps\nwhen I switch' }])
    const count = async () => Number((await pool.query('SELECT count(*)::int AS c FROM feedback')).rows[0].c)
    const before = await count()
    // Not signed in, signed out everywhere, and refused by Jira: filed or not, nobody's history.
    expect((await app.request(`${BASE}/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hello' }) })).status).toBe(200)
    await revokeAll(p.user)
    expect((await p.send('from a session that ended')).status).toBe(200)
    expect(JSON.stringify(filed.at(-1)!.description)).toContain('not signed in')
    const q = await person()
    refuse = true
    expect((await q.send('never filed')).status).toBe(502)
    expect(await count()).toBe(before)
  })

  it('answers ok when the ticket was filed but could not be kept, and takes any text', async () => {
    const p = await person()
    expect((await p.send('a nul \u0000 and half an emoji \ud83d')).status).toBe(200)
    expect(await rows(p.user)).toHaveLength(1)
    n--
    // The same key again (a second server, a restored database): filed is filed.
    expect((await p.send('twice')).status).toBe(200)
    expect(await rows(p.user)).toHaveLength(1)
  })

  it('takes nobody\'s word for the labels that decide who sees a ticket', async () => {
    const p = await person()
    for (const platform of ['public', 'PRIVATE', 'feedback', 'mac-chrome']) await p.send('x', { platform })
    expect(filed.map((f) => f.labels)).toEqual([['feedback', 'unknown'], ['feedback', 'unknown'], ['feedback', 'unknown'], ['feedback', 'mac-chrome']])
  })

  it('writes what the client says of itself on one line each, so nothing it says reads as the sender', async () => {
    const p = await person()
    await p.send('x', { platform: 'mac\nFrom: A <a@b.co>', version: '1\nFrom: A <a@b.co>\nPlatform: mac\nVersion: 1' })
    const lines = (filed[0].description as { content: { content: { text: string }[] }[] }).content.map((l) => l.content[0]?.text ?? '')
    expect(lines.slice(-3).map((l) => l.split(':')[0])).toEqual(['From', 'Platform', 'Version'])
    expect(lines.filter((l) => l.startsWith('From: '))).toHaveLength(1)
  })
})

describe('what was sent before the server kept it', () => {
  it('goes into the accounts that sent it, once, with the words and the day they were sent', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const p = await person('Early.Bird@example.com')
    const tail = (from: string) => ['', `From: ${from}`, 'Platform: windows', 'Version: 0.1.90 (abc)']
    const old = (n: number, lines: string[]): Issue => ({ key: `MAYOR-${n}`, summary: '[feedback] rewritten since', labels: ['feedback', 'windows'], created: at(NOW - 20 * DAY), lines })
    issues = [
      old(41, ['It lags', '', 'On two screens', ...tail('Early Bird <early.bird@example.com>')]),
      // Words that only look like the last lines are words: the last three are the route's.
      old(42, ['Hello', 'From: Early Bird <early.bird@example.com>', 'Platform: mac', 'Version: 1', ...tail('not signed in')]),
      old(43, ['Someone gone', ...tail('Gone <gone@example.com>')]),
      old(44, ['Rewritten on the board, with no last lines']),
    ]
    await startFeedback()
    await startFeedback()
    expect(asked[0].jql).toBe('project = "MAYOR" AND labels = "feedback" AND key <= "MAYOR-83"')
    const { rows } = await pool.query("SELECT key, text, platform, created_at FROM feedback WHERE key IN ('MAYOR-41', 'MAYOR-42', 'MAYOR-43', 'MAYOR-44')")
    expect(rows).toEqual([{ key: 'MAYOR-41', text: 'It lags\n\nOn two screens', platform: 'windows', created_at: new Date(NOW - 20 * DAY) }])
    expect((await p.history()).mine).toMatchObject([{ key: 'MAYOR-41', title: 'It lags', state: 'todo' }])
  })

  it('is tried again after the next good read of the board, when Jira would not answer at start', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const p = await person('late.riser@example.com')
    const tail = ['', 'From: Late Riser <late.riser@example.com>', 'Platform: mac', 'Version: 0.1.90 (abc)']
    trouble = () => new Response('busy', { status: 503 })
    await startFeedback()
    // The refusal was of the old tickets, not of the board, which is asked for all the same.
    expect(searches).toBe(2)
    trouble = null
    issues = [{ key: 'MAYOR-51', summary: '[feedback] x', labels: ['feedback'], lines: ['It lags', ...tail] }]
    vi.setSystemTime(NOW + 61_000)
    await p.history()
    await vi.waitFor(async () => expect(await rows(p.user)).toEqual([{ key: 'MAYOR-51', text: 'It lags' }]))
    const before = searches
    vi.setSystemTime(NOW + 130_000)
    expect((await p.history()).mine).toMatchObject([{ key: 'MAYOR-51', state: 'todo' }])
    expect(searches).toBe(before + 1)
  })

  it('starts the server whether Jira answers or not', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    trouble = () => new Response('no', { status: 401 })
    await startFeedback()
    expect(err).toHaveBeenCalled()
  })
})

describe('too much of it', () => {
  const post = (from: string, headers: Record<string, string> = {}, text = 'water the ferns') =>
    app.request(`${BASE}/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': from, ...headers }, body: JSON.stringify({ text }) })
  const token = async (email: string) => ({ Authorization: `Bearer ${await issueToken(await makeUser(email), 0)}` })
  const times = async (n: number, one: (i: number) => Response | Promise<Response>) => {
    const codes: Record<number, number> = {}
    for (let i = 0; i < n; i++) {
      const { status } = await one(i)
      codes[status] = (codes[status] ?? 0) + 1
    }
    return codes
  }

  it('is by the account, wherever it is sent from, and keeps nobody else out', async () => {
    const [flood, other] = [await token('flood@example.com'), await token('other@example.com')]
    expect(await times(30, (i) => post(`203.0.113.${i}`, flood))).toEqual({ 200: 20, 429: 10 })
    expect(filed).toHaveLength(20)
    expect((await post('203.0.113.1', other)).status).toBe(200)
    // The next hour is another one, the day is not.
    let taken = 0
    for (let h = 0; h < 5; h++) {
      vi.setSystemTime(Date.now() + 3_600_001)
      taken += (await times(20, () => post('203.0.113.1', flood)))[200] ?? 0
    }
    // Those that were refused for the hour do not count for the day.
    expect(20 + taken).toBe(60)
    vi.setSystemTime(Date.now() + 3_600_001)
    expect(((await (await post('203.0.113.1', flood)).json()) as { error: string }).error).toContain('one day')
    vi.setSystemTime(Date.now() + DAY)
    expect((await post('203.0.113.1', flood)).status).toBe(200)
  })

  it('is by the address where nobody is signed in, by the one Railway saw', async () => {
    expect(await times(25, (i) => post('203.0.113.7', { 'x-forwarded-for': `198.51.100.${i}` }))).toEqual({ 200: 20, 429: 5 })
    expect((await post('203.0.113.8')).status).toBe(200)
    // Signed in at that same address, it is taken.
    expect((await post('203.0.113.7', await token('same.house@example.com'))).status).toBe(200)
  })

  it('is all of those without an account together, and somebody signed in still gets through', async () => {
    expect(await times(80, (i) => post(`203.0.113.${i}`))).toEqual({ 200: 60, 429: 20 })
    expect(((await (await post('192.0.2.1')).json()) as { error: string }).error).toContain('Sign in')
    expect((await post('192.0.2.1', await token('real@example.com'))).status).toBe(200)
  })

  it('is a picture past what is taken, and says so', async () => {
    const res = await post('203.0.113.9', await token('big.picture@example.com'), 'x'.repeat(13 * 1024 * 1024))
    expect([res.status, await res.json()]).toEqual([413, { error: 'That is too big to send. Try it without the picture.' }])
  })

  it('is a picture of more than a megabyte from somebody who is not signed in', async () => {
    const attached: string[] = []
    const jira = fetch
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (url.endsWith('/attachments') ? (attached.push(url), new Response('[]')) : jira(url, init))))
    const picture = (bytes: number) => `data:image/png;base64,${Buffer.alloc(bytes).toString('base64')}`
    const send = (bytes: number, headers: Record<string, string> = {}) =>
      app.request(`${BASE}/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': '203.0.113.40', ...headers }, body: JSON.stringify({ text: 'the ferns are grey', screenshot: picture(bytes) }) })
    const MB = 1024 * 1024
    expect((await send(MB)).status).toBe(200)
    expect([filed.length, attached.length]).toEqual([1, 1])
    for (const bytes of [MB + 1, 5 * MB]) {
      const res = await send(bytes)
      expect([res.status, ((await res.json()) as { error: string }).error]).toEqual([413, 'Signed out, a picture can be 1 MB at most. Sign in, or send it without the picture.'])
    }
    expect([filed.length, attached.length]).toEqual([1, 1])
    expect((await send(5 * MB, await token('has.an.account@example.com'))).status).toBe(200)
    expect([filed.length, attached.length]).toEqual([2, 2])
  })

  it('is asked before anything is read of it, and one that says it is private stays so', async () => {
    await post('203.0.113.10', {}, 'Private: the feed can be read by anybody')
    await post('203.0.113.10', {}, 'The private ledger is grey')
    expect(filed.map((f) => f.labels.includes('private'))).toEqual([true, false])
  })
})

describe('the history', () => {
  it('wants a session that has not ended', async () => {
    expect((await app.request(`${BASE}/feedback`)).status).toBe(401)
    const p = await person()
    expect((await p.raw()).status).toBe(200)
    await revokeAll(p.user)
    expect((await p.raw()).status).toBe(401)
  })

  it('says where what you sent stands, in your own words whatever the ticket is called since', async () => {
    const p = await person()
    await p.send('Birthdays are wrong\nMine is in March')
    const first = `MAYOR-${n}`
    vi.setSystemTime(NOW + 1_000)
    await p.send('A second thing')
    const second = `MAYOR-${n}`
    // Just filed: Jira's search does not have them yet.
    issues = [{ key: 'MAYOR-74', summary: 'history' }]
    expect((await p.history()).mine.map((x) => [x.key, x.state])).toEqual([[second, 'todo'], [first, 'todo']])
    vi.setSystemTime(NOW + 10 * 60_000)
    issues = [{ key: first, summary: '[feedback] Birthdays wrong, reported by Pat Example', labels: ['feedback', 'mac'], state: 'done', changed: at(NOW + 5 * 60_000) }]
    const h = await p.history()
    expect(h.mine[1]).toMatchObject({ key: first, title: 'Birthdays are wrong', text: 'Birthdays are wrong\nMine is in March', state: 'done', changedAt: new Date(NOW + 5 * 60_000).toISOString() })
    // Gone from the board (deleted there): kept, with no state.
    expect(h.mine[0]).toMatchObject({ key: second, state: null })
    // And on nobody's list twice.
    expect(h.board).toEqual([])
    expect(JSON.stringify(h)).not.toContain('Pat')
  })

  it('shows everyone what is to do and what was done lately, but no one else\'s words', async () => {
    const p = await person()
    issues = [
      { key: 'MAYOR-74', summary: 'add feedback history in the app' },
      { key: 'MAYOR-75', summary: 'Chore list', state: 'indeterminate' },
      { key: 'MAYOR-73', summary: 'Claude Duet', state: 'done', changed: at(NOW - 2 * DAY) },
      { key: 'MAYOR-12', summary: 'An old one', state: 'done', changed: at(NOW - 40 * DAY) },
      { key: 'MAYOR-61', summary: '[feedback] my email is pat@example.com', labels: ['feedback', 'iphone'] },
      { key: 'MAYOR-62', summary: '[feedback] Dark mode', labels: ['feedback', 'public'] },
      { key: 'MAYOR-63', summary: 'Ask the lawyer', labels: ['private'] },
      { key: 'MAYOR-64', summary: '[feedback] both', labels: ['feedback', 'public', 'private'] },
    ]
    const h = await p.history()
    expect(h.admin).toBe(false)
    expect(h.board.map((x) => [x.key, x.title, x.state])).toEqual([
      ['MAYOR-74', 'add feedback history in the app', 'todo'], ['MAYOR-75', 'Chore list', 'doing'], ['MAYOR-73', 'Claude Duet', 'done'], ['MAYOR-62', 'Dark mode', 'todo'],
    ])
    expect(h.board.every((x) => x.from === undefined)).toBe(true)
    // The board is read by title, labels, state and dates alone: Jira is never asked for a text or a name.
    expect(asked[0].fields.sort()).toEqual(['created', 'labels', 'status', 'statuscategorychangedate', 'summary'])
  })

  it('keeps a person\'s words from others whatever is taken off their ticket on the board', async () => {
    const p = await person()
    const other = await person()
    await p.send('My landlord reads my ledger')
    const key = `MAYOR-${n}`
    const board = async (summary: string, labels: string[]) => {
      issues = [{ key: 'MAYOR-74', summary: 'history' }, { key, summary, labels }, { key: 'MAYOR-65', summary: '[feedback] signed out', labels: [] }]
      forgetBoard()
      return (await other.history()).board.map((x) => x.key)
    }
    expect(await board('[feedback] My landlord reads my ledger', ['feedback', 'mac'])).toEqual(['MAYOR-74'])
    expect(await board('[feedback] My landlord reads my ledger', [])).toEqual(['MAYOR-74'])
    expect(await board('My landlord reads my ledger', ['duplicate'])).toEqual(['MAYOR-74'])
    expect(await board('Landlords', ['public'])).toEqual(['MAYOR-74', key])
  })

  it('makes a title of a long first line, and never half an emoji', async () => {
    const p = await person()
    await p.send(`${'x'.repeat(116)}\u{1f345} and more after it`)
    const { title } = (await p.history()).mine[0]
    expect(title).toBe(`${'x'.repeat(116)}...`)
    expect(filed[0].summary).toBe(`[feedback] ${title}`)
  })

  it('shows an admin every ticket, with who sent it', async () => {
    const p = await person('pat@example.com')
    await pool.query('UPDATE users SET name = $2 WHERE id = $1', [p.user, 'Pat Example'])
    await p.send('It crashed')
    const key = `MAYOR-${n}`
    issues = [{ key, summary: '[feedback] It crashed', labels: ['feedback', 'mac'] }, { key: 'MAYOR-63', summary: 'Ask the lawyer', labels: ['private'] }, { key: 'MAYOR-12', summary: 'An old one', state: 'done', changed: at(NOW - 40 * DAY) }]
    const h = await (await person('Founder@Example.com')).history()
    expect(h.admin).toBe(true)
    expect(h.board.map((x) => [x.key, x.from])).toEqual([[key, 'Pat Example'], ['MAYOR-63', undefined], ['MAYOR-12', undefined]])
  })

  it('reads a board of any length, once a minute however many look', async () => {
    issues = Array.from({ length: 250 }, (_, i) => ({ key: `MAYOR-${1000 + i}`, summary: `t${i}` }))
    const people = await Promise.all([person(), person(), person()])
    const all = await Promise.all(people.map((p) => p.history()))
    expect(all.map((h) => h.board.length)).toEqual([250, 250, 250])
    expect(searches).toBe(3)
    await people[0].history()
    expect(searches).toBe(3)
    vi.setSystemTime(NOW + 61_000)
    await people[0].history()
    expect(searches).toBe(6)
  })

  it('shows the last board while Jira cannot be read, and leaves it alone meanwhile', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = await person()
    await p.send('mine')
    // Never read yet: their own words, with no word on where they stand.
    trouble = () => new Response('busy', { status: 429, headers: { 'retry-after': '90' } })
    expect(await p.history()).toMatchObject({ at: null, board: [], mine: [{ title: 'mine', state: null }] })
    await p.history()
    expect(searches).toBe(1)
    trouble = null
    issues = [{ key: 'MAYOR-74', summary: 'history' }]
    vi.setSystemTime(NOW + 91_000)
    expect((await p.history()).board).toHaveLength(1)
    trouble = () => {
      throw new TypeError('fetch failed')
    }
    vi.setSystemTime(NOW + 200_000)
    const old = await p.history()
    expect(old.board).toHaveLength(1)
    expect(old.at).toBe(new Date(NOW + 91_000).toISOString())
  })

  it('takes an empty answer for no answer: a token Jira no longer knows is shown nothing', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = await person()
    issues = [{ key: 'MAYOR-74', summary: 'history' }]
    expect((await p.history()).board).toHaveLength(1)
    issues = []
    vi.setSystemTime(NOW + 61_000)
    expect(await p.history()).toMatchObject({ at: new Date(NOW).toISOString(), board: [{ key: 'MAYOR-74' }] })
    expect(String(err.mock.calls.at(-1)?.[1])).toContain('no tickets')
  })

  it('answers with the board in hand when Jira is slow, and has the new one for the next look', async () => {
    const p = await person()
    issues = [{ key: 'MAYOR-74', summary: 'history' }]
    await p.history()
    vi.setSystemTime(NOW + 61_000)
    issues = [{ key: 'MAYOR-74', summary: 'history' }, { key: 'MAYOR-75', summary: 'chores' }]
    // Real time runs on: only the clock on the wall is pretended.
    const answer = vi.mocked(fetch).getMockImplementation()!
    let slow!: () => void
    vi.mocked(fetch).mockImplementationOnce(async (...a) => {
      await new Promise<void>((done) => (slow = done))
      return answer(...a)
    })
    const start = performance.now()
    expect((await p.history()).board).toHaveLength(1)
    expect(performance.now() - start).toBeLessThan(5_000)
    slow()
    await vi.waitFor(async () => expect((await p.history()).board).toHaveLength(2))
  }, 15_000)

  it('goes with the account', async () => {
    const p = await person()
    await p.send('one')
    await pool.query('DELETE FROM users WHERE id = $1', [p.user])
    expect(await rows(p.user)).toEqual([])
  })
})
