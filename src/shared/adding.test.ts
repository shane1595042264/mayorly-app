import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addAddress, addRequest, curlLine, gmailScript, WAYS } from './adding'

const AT = 'https://api.example/add/abc'

describe('the address that adds a task, as it is used', () => {
  it('is the server with its own token, or none', () => {
    expect([addAddress('https://api.example/', 'abc'), addAddress('https://api.example', null)]).toEqual([AT, null])
    expect([addRequest('get'), addRequest('create'), addRequest('rotate'), addRequest('drop')].map((r) => `${r.method} ${r.path}`)).toEqual(['GET /add/address', 'POST /add/address', 'POST /add/address/rotate', 'DELETE /add/address'])
  })

  it('has a script for Gmail that sends each mail once, by its id, and takes the label off only once it is in', () => {
    const sent: { url: string; body: Record<string, string> }[] = []
    let labels = 1
    let answers = 500
    const thread = { getMessages: () => [{ getId: () => 'first', getFrom: () => 'x' }, { getId: () => 'm1', getFrom: () => 'Dana <dana@example.com>' }], getFirstMessageSubject: () => 'The "gate" is broken', getPermalink: () => 'https://mail.example/m1', removeLabel: () => void labels-- }
    const timers: string[] = []
    const google = {
      GmailApp: { getUserLabelByName: () => ({ getThreads: () => (labels ? [thread] : []) }) },
      ScriptApp: { getProjectTriggers: () => [], newTrigger: (fn: string) => ({ timeBased: () => ({ everyMinutes: (n: number) => ({ create: () => void timers.push(`${fn} ${n}`) }) }) }) },
      UrlFetchApp: { fetch: (url: string, o: { payload: string }) => (sent.push({ url, body: JSON.parse(o.payload) }), { getResponseCode: () => answers }) },
    }
    const run = new Function(...Object.keys(google), `${gmailScript(AT)}\nreturn { start, add }`)(...Object.values(google)) as { start: () => void; add: () => void }
    run.start()
    expect([labels, timers]).toEqual([1, ['add 5']])
    answers = 200
    run.add()
    run.add()
    expect(labels).toBe(0)
    expect(sent).toHaveLength(2)
    expect(sent[1]).toEqual({ url: AT, body: { id: 'm1', text: 'The "gate" is broken', notes: 'From Dana <dana@example.com>', url: 'https://mail.example/m1', from: 'Gmail' } })
  })

  it('is told the same way in the guide', () => {
    const guide = readFileSync(new URL('../../docs/adding.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    for (const w of WAYS) for (const t of [w.title, ...w.steps, ...(w.copy ? [w.copy.text('YOUR ADDRESS').trim()] : [])]) expect(guide).toContain(t)
    expect(curlLine(AT)).toContain(AT)
  })
})
