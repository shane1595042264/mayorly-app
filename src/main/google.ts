import { createHash, randomBytes } from 'node:crypto'
import { loopback } from './loopback'
import { shell } from 'electron'
import { config } from './config'

// Google's OAuth for a desktop app: the system browser does the consent, Google sends the code back to a one-shot loopback
// server here (PKCE), and the code is exchanged for tokens. Signing in to Mayorly (auth.ts) and to a calendar
// (calendar/google.ts) go through it, each asking for its own.

const WAIT_MS = 5 * 60_000
const TOKEN_URL = 'https://oauth2.googleapis.com/token'

export interface Tokens { id_token?: string; access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string }

const b64url = (b: Buffer) => b.toString('base64url')

/** Opens the browser and resolves with what Google gives for the scopes once the person has said yes. */
export async function askGoogle(scope: string, more: Record<string, string>, done: string): Promise<Tokens> {
  if (!config.googleClientId) throw new Error('Sign-in is not configured in this build')
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))
  let redirectUri = ''

  const code = await loopback({
    path: '/callback', state, done, wait: WAIT_MS,
    open(port) {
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
      return shell.openExternal(auth.toString())
    },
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
