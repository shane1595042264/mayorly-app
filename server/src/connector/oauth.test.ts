import { describe, expect, it, vi } from 'vitest'

vi.mock('../db.js', () => import('../test/db.js'))

const { pool } = await import('../db.js')
const { BASE, REDIRECT, authorize, codeFor, googleSignsIn, makeUser, pkce, register, req, signedIn, token } = await import('../test/flow.js')
const { dropUnusedClients, redirectAllowed, redirectMatches, verifyAccessToken } = await import('./oauth.js')
const { signedIn: listSignedIn } = await import('../sessions.js')

/** The MCP endpoint's answer to a token: 200 for a good one, 401 with a challenge otherwise. */
async function mcpWith(access: string) {
  return req('/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }),
  })
}

describe('discovery', () => {
  it('serves both metadata documents, naming each other', async () => {
    const pr = await (await req('/.well-known/oauth-protected-resource/mcp')).json()
    expect(pr).toMatchObject({ resource: `${BASE}/mcp`, authorization_servers: [BASE], scopes_supported: ['mayorly'] })
    const as = (await (await req('/.well-known/oauth-authorization-server')).json()) as Record<string, string[]>
    expect(as).toMatchObject({ issuer: BASE, registration_endpoint: `${BASE}/oauth/register`, code_challenge_methods_supported: ['S256'], authorization_response_iss_parameter_supported: true })
    expect(as.token_endpoint_auth_methods_supported).toContain('none')
  })

  it('answers /mcp without a token with 401 and where to sign in', async () => {
    const res = await req('/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain(`resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"`)
  })

  it('still answers 401 through the real node server, which swaps the global Response', async () => {
    const { serve } = await import('@hono/node-server')
    const { app } = await import('../app.js')
    const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' })
    await new Promise((ok) => server.once('listening', ok))
    const { port } = server.address() as { port: number }
    try {
      for (const authorization of [undefined, 'Bearer mya_junk']) {
        const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(authorization ? { authorization } : {}) },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }),
        })
        expect(res.status).toBe(401)
        expect(res.headers.get('www-authenticate')).toContain('resource_metadata=')
      }
    } finally {
      await new Promise((ok) => server.close(ok))
    }
  })
})

describe('registration', () => {
  it('takes https and loopback redirects, and refuses anything else', async () => {
    expect(redirectAllowed('https://chatgpt.com/connector_platform_oauth_redirect')).toBe(true)
    expect(redirectAllowed('http://localhost:3118/callback')).toBe(true)
    expect(redirectAllowed('http://evil.example/cb')).toBe(false)
    expect(redirectAllowed('https://a.example/cb#frag')).toBe(false)
    expect(redirectMatches(['http://127.0.0.1:3118/callback'], 'http://127.0.0.1:50123/callback')).toBe(true)
    expect(redirectMatches(['https://claude.ai/api/mcp/auth_callback'], 'https://claude.ai/api/mcp/auth_callback/x')).toBe(false)
    const bad = await register({ redirect_uris: ['http://evil.example/cb'] })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toBe('invalid_redirect_uri')
  })

  it('gives a public client no secret and a confidential one a secret', async () => {
    const pub = await register()
    expect(pub.status).toBe(201)
    expect(pub.body.client_id).toMatch(/^myclient_/)
    expect(pub.body.client_secret).toBeUndefined()
    const conf = await register({ token_endpoint_auth_method: 'client_secret_post' })
    expect(conf.body.client_secret).toMatch(/^mys_/)
    const { rows } = await pool.query<{ secret_hash: string }>('SELECT secret_hash FROM oauth_clients WHERE id = $1', [conf.body.client_id])
    expect(rows[0].secret_hash).not.toContain(conf.body.client_secret)
  })
})

describe('authorize', () => {
  it('refuses an unknown client and a redirect the client did not register, without redirecting', async () => {
    const { challenge } = pkce()
    expect((await authorize('myclient_nobody', challenge)).res.status).toBe(400)
    const c = (await register()).body
    const r = await authorize(c.client_id, challenge, { redirect_uri: 'https://evil.example/cb' })
    expect(r.res.status).toBe(400)
    expect(r.res.headers.get('location')).toBeNull()
  })

  it('sends an agent without PKCE back with an error', async () => {
    const c = (await register()).body
    const r = await authorize(c.client_id, 'short', { code_challenge_method: 'plain' })
    expect(r.res.status).toBe(302)
    const to = new URL(r.res.headers.get('location')!)
    expect(to.searchParams.get('error')).toBe('invalid_request')
    expect(to.searchParams.get('state')).toBe('st-1')
  })

  it('shows who asks and where it answers, and binds the sign-in to this browser', async () => {
    const c = (await register()).body
    const r = await authorize(c.client_id, pkce().challenge)
    expect(r.res.status).toBe(200)
    expect(r.html).toContain('Connect Claude to Mayorly')
    expect(r.html).toContain('claude.ai')
    expect(r.html).toContain('accounts.google.com')
    expect(r.html).not.toContain('—')
    expect(r.cookie).toMatch(/^mayorly_oauth=/)
    expect(r.res.headers.get('x-frame-options')).toBe('DENY')
    // The callback from another browser (no cookie) is refused.
    const res = await req(`/oauth/google/callback?code=x&state=${encodeURIComponent(r.flow)}`)
    expect(res.status).toBe(400)
  })
})

describe('what an agent may do', () => {
  const chosen = (html: string) => /aria-current="true">([^<]+)</.exec(html)?.[1]
  const other = (html: string) => (/<nav class="choice".*?href="([^"]+)"/s.exec(html)?.[1] ?? '').replaceAll('&amp;', '&')

  it('is chosen on the page: Read and change to begin with, and Read only one press away', async () => {
    const c = (await register()).body
    const { challenge } = pkce()
    const first = await authorize(c.client_id, challenge)
    expect(chosen(first.html)).toBe('Read and change')
    expect(first.html).toContain('add, change and delete entries')
    const res = await req(other(first.html))
    const html = await res.text()
    expect([res.status, chosen(html)]).toEqual([200, 'Read only'])
    expect(html).toContain('see everything in your Mayorly')
    expect(html).not.toContain('add, change and delete entries')
    expect(html).not.toContain('\u2014')
    // And back, with the agent's own request as it was.
    const back = new URL(other(html), BASE)
    expect(back.searchParams.get('code_challenge')).toBe(challenge)
    expect(chosen(await (await req(`${back.pathname}${back.search}`)).text())).toBe('Read and change')
  })

  it('is what its tokens say, renewed ones too, and what the list of assistants says', async () => {
    const user = await makeUser()
    const read = await signedIn(user, { access: 'read' })
    const all = await signedIn(user)
    const scopes = async (access: string) => (await verifyAccessToken(access)).scopes
    expect([await scopes(read.access), await scopes(all.access)]).toEqual([['mayorly.read'], ['mayorly']])
    const again = await token({ grant_type: 'refresh_token', refresh_token: read.refresh, client_id: read.clientId })
    expect(again.body.scope).toBe('mayorly.read')
    expect((await listSignedIn(user, null)).assistants.map((a) => a.readOnly).sort()).toEqual([false, true])
  })

  it('is never more than the agent asked for', async () => {
    const c = (await register()).body
    for (const access of ['change', 'read']) {
      const r = await authorize(c.client_id, pkce().challenge, { scope: 'mayorly.read offline_access', access })
      expect(other(r.html)).toBe('')
      expect(r.html).not.toContain('add, change and delete entries')
    }
    // One that asks for all there is means the usual.
    expect(chosen((await authorize(c.client_id, pkce().challenge, { scope: 'mayorly mayorly.read' })).html)).toBe('Read and change')
    expect(chosen((await authorize(c.client_id, pkce().challenge, { scope: '' })).html)).toBe('Read and change')
  })
})

describe('agents nobody uses', () => {
  it('are taken away after ninety days, unless somebody let them in or was asked about them since', async () => {
    const make = async () => (await register()).body.client_id as string
    const [never, asked, letIn, fresh] = [await make(), await make(), (await signedIn(await makeUser())).clientId, await make()]
    await pool.query(`UPDATE oauth_clients SET created_at = now() - interval '91 days', seen_at = NULL WHERE id = ANY($1)`, [[never, asked, letIn]])
    await authorize(asked, pkce().challenge)
    // Disconnected since: it was let in once, and may come back.
    await pool.query('UPDATE oauth_grants SET revoked_at = now() WHERE client_id = $1', [letIn])
    await dropUnusedClients()
    const { rows } = await pool.query<{ id: string }>('SELECT id FROM oauth_clients WHERE id = ANY($1)', [[never, asked, letIn, fresh]])
    expect(rows.map((r) => r.id).sort()).toEqual([asked, letIn, fresh].sort())
  })
})

describe('code and tokens', () => {
  it('signs in with Google, hands back a code with state and iss, and trades it once with PKCE', async () => {
    const user = await makeUser()
    const c = (await register()).body
    const { verifier, challenge } = pkce()
    const { res, to, code } = await codeFor(user, c.client_id, challenge)
    expect(res.status).toBe(302)
    expect(`${to.origin}${to.pathname}`).toBe(REDIRECT)
    expect(to.searchParams.get('state')).toBe('st-1')
    expect(to.searchParams.get('iss')).toBe(BASE)

    const wrong = await token({ grant_type: 'authorization_code', code, code_verifier: pkce().verifier, client_id: c.client_id })
    expect(wrong.body.error).toBe('invalid_grant')
    const ok = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: c.client_id, redirect_uri: REDIRECT, resource: `${BASE}/mcp` })
    expect(ok.status).toBe(200)
    expect(ok.body).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'mayorly' })
    expect((await mcpWith(ok.body.access_token)).status).toBe(200)

    // Only hashes are kept.
    const { rows } = await pool.query<{ hash: string }>('SELECT hash FROM oauth_tokens')
    expect(rows.some((r) => r.hash === ok.body.access_token)).toBe(false)

    // A code spent twice: refused, and what it bought stops working.
    const again = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: c.client_id })
    expect(again.body.error).toBe('invalid_grant')
    expect((await mcpWith(ok.body.access_token)).status).toBe(401)
  })

  it('refuses a token for another resource', async () => {
    const user = await makeUser()
    const c = (await register()).body
    const { verifier, challenge } = pkce()
    const { code } = await codeFor(user, c.client_id, challenge)
    const t = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: c.client_id, resource: 'https://other.example/mcp' })
    expect(t.body.error).toBe('invalid_target')
  })

  it('makes a confidential client prove its secret, by post or by basic', async () => {
    const user = await makeUser()
    const c = (await register({ token_endpoint_auth_method: 'client_secret_basic' })).body
    const { verifier, challenge } = pkce()
    const { code } = await codeFor(user, c.client_id, challenge)
    const noSecret = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: c.client_id })
    expect(noSecret.status).toBe(401)
    expect(noSecret.body.error).toBe('invalid_client')
    const basic = `Basic ${Buffer.from(`${c.client_id}:${c.client_secret}`).toString('base64')}`
    const ok = await token({ grant_type: 'authorization_code', code, code_verifier: verifier }, { authorization: basic })
    expect(ok.status).toBe(200)
  })

  it('refreshes with a new pair each time, and a stolen old refresh token ends the grant', async () => {
    const user = await makeUser()
    const s = await signedIn(user)
    const r1 = await token({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId })
    expect(r1.status).toBe(200)
    expect(r1.body.refresh_token).not.toBe(s.refresh)
    expect((await mcpWith(r1.body.access_token)).status).toBe(200)

    // The old one again, at once: a retry, refused but harmless.
    const retry = await token({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId })
    expect(retry.body.error).toBe('invalid_grant')
    expect((await mcpWith(r1.body.access_token)).status).toBe(200)

    // The old one again much later: someone else has a copy, so the whole grant ends.
    await pool.query(`UPDATE oauth_tokens SET used_at = now() - interval '10 minutes' WHERE used_at IS NOT NULL`)
    const theft = await token({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId })
    expect(theft.body.error).toBe('invalid_grant')
    expect((await mcpWith(r1.body.access_token)).status).toBe(401)
    expect((await token({ grant_type: 'refresh_token', refresh_token: r1.body.refresh_token, client_id: s.clientId })).body.error).toBe('invalid_grant')
  })

  it('refuses another client the refresh token', async () => {
    const user = await makeUser()
    const s = await signedIn(user)
    const other = (await register()).body
    expect((await token({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: other.client_id })).body.error).toBe('invalid_grant')
  })

  it('revokes: the token and its grant stop working', async () => {
    const user = await makeUser()
    const s = await signedIn(user)
    const res = await req('/oauth/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: s.refresh, client_id: s.clientId }).toString() })
    expect(res.status).toBe(200)
    expect((await mcpWith(s.access)).status).toBe(401)
    expect((await token({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId })).body.error).toBe('invalid_grant')
    // Unknown tokens answer the same.
    const again = await req('/oauth/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: 'mya_nothing', client_id: s.clientId }).toString() })
    expect(again.status).toBe(200)
  })

  it('ends with the account: a deleted account answers 401 and refreshes nothing', async () => {
    const user = await makeUser()
    const s = await signedIn(user)
    await pool.query('DELETE FROM users WHERE id = $1', [user])
    expect((await mcpWith(s.access)).status).toBe(401)
    expect((await token({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId })).body.error).toBe('invalid_grant')
  })

  it('ends with Sign out everywhere', async () => {
    const user = await makeUser()
    const s = await signedIn(user)
    await pool.query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [user])
    expect((await mcpWith(s.access)).status).toBe(401)
    expect((await token({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId })).body.error).toBe('invalid_grant')
  })

  it('signs in with a link code from a signed-in app', async () => {
    const user = await makeUser()
    const app = (await req('/auth/link', { method: 'POST', headers: { authorization: `Bearer ${await sessionToken(user)}` } }))
    const { code: linkCode } = (await app.json()) as { code: string }
    const c = (await register()).body
    const { verifier, challenge } = pkce()
    const a = await authorize(c.client_id, challenge)
    const res = await req('/oauth/link', { method: 'POST', headers: { cookie: a.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ flow: a.flow, code: linkCode.toLowerCase() }).toString() })
    expect(res.status).toBe(303)
    const code = new URL(res.headers.get('location')!).searchParams.get('code')!
    const t = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: c.client_id })
    expect(t.status).toBe(200)
    // The link code is spent.
    const twice = await req('/oauth/link', { method: 'POST', headers: { cookie: a.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ flow: a.flow, code: linkCode }).toString() })
    expect(twice.status).toBe(400)
  })

  it('sends a cancelled Google sign-in back to the agent as access_denied', async () => {
    googleSignsIn(await makeUser())
    const c = (await register()).body
    const a = await authorize(c.client_id, pkce().challenge)
    const res = await req(`/oauth/google/callback?error=access_denied&state=${encodeURIComponent(a.flow)}`, { headers: { cookie: a.cookie } })
    expect(new URL(res.headers.get('location')!).searchParams.get('error')).toBe('access_denied')
  })
})

async function sessionToken(userId: string) {
  const { issueToken } = await import('../auth.js')
  return issueToken(userId, 0)
}
