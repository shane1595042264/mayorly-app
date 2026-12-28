import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { API_GUIDE, apiRequest, apiSaid, curlFor, hookSays, playedApi, tokenSays, type ApiAnswer, type ApiHook, type ApiToken } from './api'

const NOW = Date.UTC(2026, 11, 14, 15)
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString()
const token = (x: Partial<ApiToken> = {}): ApiToken => ({ id: 'a', name: 'Kitchen shortcut', change: true, made: ago(9000), used: null, hook: null, ...x })
const hook = (x: Partial<ApiHook> = {}): ApiHook => ({ url: 'https://hooks.example.com/in', heard: null, failing: null, error: null, ended: null, ...x })

describe('the API\'s tokens, in Settings', () => {
  it('asks for each thing at its own address, and puts no name or address into one', () => {
    expect(apiRequest({ do: 'list' })).toEqual({ path: '/api/tokens', method: 'GET' })
    expect(apiRequest({ do: 'make', name: 'Board', change: false })).toEqual({ path: '/api/tokens', method: 'POST', body: '{"name":"Board","change":false}' })
    expect(apiRequest({ do: 'end', id: 'a/b' })).toEqual({ path: '/api/tokens/a%2Fb', method: 'DELETE' })
    expect(apiRequest({ do: 'hook', id: 'a', url: 'https://hooks.example.com/in?key=1' })).toEqual({ path: '/api/tokens/a/hook', method: 'PUT', body: '{"url":"https://hooks.example.com/in?key=1"}' })
    expect(apiRequest({ do: 'unhook', id: 'a' })).toEqual({ path: '/api/tokens/a/hook', method: 'DELETE' })
    expect(apiRequest({ do: 'again', id: 'a' })).toEqual({ path: '/api/tokens/a/hook/again', method: 'POST' })
  })

  it('takes an answer only for what it is', () => {
    const good = { at: 'https://api.example.com/v1', tokens: [token()] }
    expect(apiSaid(200, good)).toBe(good)
    expect(apiSaid(400, { error: 'Give it a name.' })).toEqual({ error: 'Give it a name.' })
    for (const [status, body] of [[404, null], [502, { error: 'Bad gateway' }], [200, '<html>'], [200, {}]] as const) expect(apiSaid(status, body), String(status)).toEqual({ error: `The server answered ${status}. Try again in a moment.` })
  })

  it('says how a token and its address stand', () => {
    expect(tokenSays(token(), NOW)).toBe('Read and change, not used yet')
    expect(tokenSays(token({ change: false, used: ago(130) }), NOW)).toBe('Read only, used 2 h ago')
    expect(hookSays(hook(), NOW)).toEqual({ text: 'Nothing sent yet', wrong: false })
    expect(hookSays(hook({ heard: ago(3) }), NOW)).toEqual({ text: 'Last took one 3 min ago', wrong: false })
    expect(hookSays(hook({ heard: ago(3000), failing: ago(90), error: 'It answered 500.' }), NOW)).toEqual({ text: 'First refused 1 h ago, and tried again since. It answered 500.', wrong: true })
    expect(hookSays(hook({ failing: ago(3000), error: 'It answered 404.', ended: ago(1500) }), NOW)).toEqual({ text: 'Given up yesterday, after a day without a yes. It answered 404.', wrong: true })
  })

  it('hands over a line for a terminal, and a guide that is there', () => {
    expect(curlFor('https://api.example.com/v1', 'may_x')).toBe('curl "https://api.example.com/v1/tasks" -H "Authorization: Bearer may_x"')
    expect(existsSync(new URL(`../../${API_GUIDE.split('/main/')[1]}`, import.meta.url))).toBe(true)
  })

  it('is played on a page with no server behind it', async () => {
    const ask = playedApi(() => NOW)
    const made = (await ask({ do: 'make', name: 'Board', change: false })) as ApiAnswer
    expect(made.tokens[0]).toMatchObject({ name: 'Board', change: false, used: null })
    expect(made.token).toContain('may_')
    const id = made.tokens[0].id
    expect(await ask({ do: 'hook', id, url: 'hooks.example.com' })).toHaveProperty('error')
    expect(await ask({ do: 'hook', id, url: 'https://hooks.example.com/in' })).toMatchObject({ answered: null, secret: expect.stringContaining('mhs_') })
    expect(((await ask({ do: 'end', id })) as ApiAnswer).tokens.map((t) => t.id)).not.toContain(id)
    expect(await ask({ do: 'list' })).not.toHaveProperty('token')
  })
})
