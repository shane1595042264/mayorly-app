import { existsSync, readFileSync } from 'node:fs'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { mountSite } from './site.js'

const root = new URL('../../', import.meta.url)
const app = new Hono()
mountSite(app, 'https://mayorly.test')

describe('/.well-known/security.txt', () => {
  it('says where to write about a hole, by RFC 9116, and is good for less than a year', async () => {
    const res = await app.request('/.well-known/security.txt')
    expect([res.status, res.headers.get('content-type')]).toEqual([200, expect.stringMatching(/^text\/plain; ?charset=utf-8$/i)])
    const fields = new Map((await res.text()).trim().split('\n').map((l) => l.split(/: (.*)/, 2) as [string, string]))
    expect([...fields.keys()]).toEqual(['Contact', 'Expires', 'Policy', 'Preferred-Languages', 'Canonical'])
    expect(fields.get('Canonical')).toBe('https://mayorly.test/.well-known/security.txt')
    const left = Date.parse(fields.get('Expires')!) - Date.now()
    expect(left).toBeGreaterThan(300 * 86_400_000)
    expect(left).toBeLessThan(365 * 86_400_000)
    expect(existsSync(new URL(fields.get('Policy')!.split('/blob/main/')[1], root))).toBe(true)
    // The same way as SECURITY.md has it.
    expect(readFileSync(new URL('SECURITY.md', root), 'utf8')).toContain('Report a vulnerability')
  })
})

it('the privacy policy says what the API keeps and tells', () => {
  const policy = readFileSync(new URL('server/site/privacy.md', root), 'utf8')
  const api = policy.slice(policy.indexOf('## If you make a token for the API'), policy.indexOf('## The AI clerk'))
  for (const x of ['a hash of it and never the token itself', 'when it was last used', 'its id, its title, its ledger and its days, and nothing else', 'Read only', 'Sign out everywhere']) expect(api).toContain(x)
})
