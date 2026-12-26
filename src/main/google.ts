import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { shell } from 'electron'
import { config } from './config'

// Google's OAuth for a desktop app: the system browser does the consent, Google sends the code back to a one-shot loopback
// server here (PKCE), and the code is exchanged for tokens. Signing in to Mayorly (auth.ts) and to a calendar
// (calendar/google.ts) go through it, each asking for its own.

const WAIT_MS = 5 * 60_000
const TOKEN_URL = 'https://oauth2.googleapis.com/token'

export interface Tokens { id_token?: string; access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string }

const b64url = (b: Buffer) => b.toString('base64url')

function page(title: string, body: string) {
  return `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#0b0d0e;color:#edf0f1;font:16px/1.4 system-ui"><div style="text-align:center"><h1 style="font-weight:600;font-size:20px;margin:0 0 8px">${title}</h1><p style="color:#9aa0a3;margin:0">${body}</p></div>`
}

/** Opens the browser and resolves with what Google gives for the scopes once the person has said yes. */
export async function askGoogle(scope: string, more: Record<string, string>, done: string): Promise<Tokens> {
  if (!config.googleClientId) throw new Error('Sign-in is not configured in this build')
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))
  let redirectUri = ''

  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/callback') {
        res.writeHead(404).end()
        return
      }
      const err = url.searchParams.get('error')
      const got = url.searchParams.get('code')
      if (err || !got || url.searchParams.get('state') !== state) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }).end(page('Sign-in did not complete', 'You can close this tab and try again from Mayorly.'))
        finish(new Error(err === 'access_denied' ? 'Sign-in was cancelled' : 'Sign-in did not complete'))
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page(done, 'You can close this tab.'))
      finish(null, got)
    })
    const timer = setTimeout(() => finish(new Error('Sign-in timed out')), WAIT_MS)
    const finish = (e: Error | null, value?: string) => {
      clearTimeout(timer)
      server.close()
      if (e) reject(e)
      else resolve(value as string)
    }
    server.on('error', (e) => finish(e))
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      redirectUri = `http://127.0.0.1:${port}/callback`
      const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth')
      auth.search = new URLSearchParams({
        client_id: config.googleClientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
        ...more,
      }).toString()
      void shell.openExternal(auth.toString())
    })
  })

  const { res, tokens } = await token({ code, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier })
  if (!res.ok) throw new Error(`Google refused the sign-in (${tokens.error ?? res.status})`)
  return tokens
}

/** Google's token door, for a code or for a refresh token. */
export async function token(form: Record<string, string>): Promise<{ res: Response; tokens: Tokens }> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.googleClientId, client_secret: config.googleClientSecret, ...form }),
    signal: AbortSignal.timeout(20_000),
  })
  return { res, tokens: (await res.json().catch(() => ({}))) as Tokens }
}
