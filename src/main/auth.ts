import type { Account } from '../shared/bridge'
import { config } from './config'
import { askGoogle } from './google'

// Google sign-in for a desktop app: Google's ID token, which mayorly-api turns into its own session token.
// The same contract as shanejli.com, with the browser swapped for the loopback (google.ts).

export interface Session {
  token: string
  user: Account
}

/** Opens the browser and resolves with the account once Google and the server agree. */
export async function signInWithGoogle(): Promise<Session> {
  if (!config.apiUrl) throw new Error('Sign-in is not configured in this build')
  const tokens = await askGoogle('openid email profile', { prompt: 'select_account' }, 'Signed in to Mayorly')
  if (!tokens.id_token) throw new Error('Google refused the sign-in')

  const res = await fetch(`${config.apiUrl}/auth/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: tokens.id_token }),
  })
  const data = (await res.json().catch(() => ({}))) as { token?: string; user?: Account & { id: string }; error?: string }
  if (!res.ok || !data.token || !data.user) throw new Error(data.error ?? `The sync server refused the sign-in (${res.status})`)
  return { token: data.token, user: { email: data.user.email, name: data.user.name, avatarUrl: data.user.avatarUrl } }
}
