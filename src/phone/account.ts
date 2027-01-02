import { android } from './android'
import { appleCredential } from './apple'
import { useSyncExternalStore } from 'react'
import type { Account, SyncStatus } from '../shared/bridge'
import { SyncClient } from '../shared/sync-client'
import type { PhoneEngine } from './engine'
import { googleSignIn } from './google'
import { API_URL, deviceName, hash, platformName, web } from './platform'
import { readSecret, removeSecret, writeSecret } from './shared'

// The phone's account: Google sign-in through iOS's sheet (google.ts), or a one-time code made
// on a computer (Settings, Account, Link a phone); then the same sync loop the desktop runs. The token lives in the
// iPhone's keychain (shared.ts), where Siri's part and the share sheet read it too; in a browser it is a file.

interface Session {
  token: string
  user: Account
}

interface View {
  account: Account | null
  sync: SyncStatus
}

let view: View = { account: null, sync: { phase: 'off', at: null, revision: 0 } }
const subs = new Set<() => void>()
const set = (patch: Partial<View>) => {
  view = { ...view, ...patch }
  subs.forEach((f) => f())
}

let client: SyncClient | null = null
let session: Session | null = null

/** A retry should never post under a different account. */
export const sessionSender = (): string | undefined => session ? hash(session.user.email) : undefined
/** The session's bearer token, for calls outside sync (feedback names the account). */
export const sessionToken = (): string | null => session?.token ?? null

/** Who else needs the session: the key vault rides the same sign-in. renewed: same account, new token. */
type TokenListener = (token: string | null, renewed: boolean) => void
const tokenListeners = new Set<TokenListener>()
export function onSessionToken(fn: TokenListener) {
  tokenListeners.add(fn)
  fn(session?.token ?? null, false)
}
const tellToken = (token: string | null, renewed = false) => tokenListeners.forEach((f) => f(token, renewed))

export const accountsAvailable = !!API_URL

/** Siri's command that was done here though it went to the server too, and the one the account knew of then. */
let siri: { id: string; before: string | undefined } | null = null
/** Every push from now on says so, until the account does (server/src/siri.ts reads it). */
export const signSiri = (id: string): void => { siri = { id, before: running?.state.pushes?.siri } }
let running: PhoneEngine | null = null

/** The account as the server has it by now, waited for this long at most. */
export const freshAccount = async (ms: number): Promise<void> => client?.fresh(ms)

export async function startAccount(engine: PhoneEngine): Promise<void> {
  if (!accountsAvailable || engine.scratch) return
  running = engine
  session = await readSecret<Session>('session')
  client = new SyncClient(engine, API_URL, {
    hash,
    // The save's own, or its copy's (savefile.ts).
    loadMark: () => engine.mark,
    loadSave: () => engine.takeSave(),
    saveMark: (m) => engine.keep(m),
    newDevice: () => `${platformName}-${crypto.randomUUID().slice(0, 8)}`,
    name: deviceName,
    // A page in front of somebody hears of the others at once; an iPhone's connections sleep with it.
    ...(web ? { live: 'page' as const } : {}),
    signs: (): Record<string, string> => (siri && engine.state.pushes?.siri === siri.before ? { siri: siri.id } : {}),
  }, (sync) => set({ sync }))
  // What it knew before this start: that the server ended the session, say.
  set({ sync: client.current() })
  client.onExpired = () => void signOut()
  client.onRefreshed = (token) => {
    if (!session) return
    session = { ...session, token }
    void writeSecret('session', session)
    tellToken(token, true)
  }
  engine.onForeground = (front) => {
    if (front) client?.poke()
    else void client?.flush()
  }
  if (session) {
    set({ account: session.user })
    client.setSession(session.token)
  }
}

/** A sign-in the server accepted: the session is kept and syncing starts. */
async function signInWith(path: string, body: unknown): Promise<void> {
  if (!client) throw new Error('This build has no sync server.')
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as { token?: string; user?: Account; error?: string }
  if (!res.ok || !data.token || !data.user) throw new Error(data.error ?? `The server answered ${res.status}`)
  const next = { token: data.token, user: { email: data.user.email, name: data.user.name, avatarUrl: data.user.avatarUrl } }
  // Android has no file fallback. Keep the previous session until the Keystore accepts this one.
  if (android) await writeSecret('session', next)
  session = next
  if (!android) await writeSecret('session', next)
  set({ account: session.user })
  client.setSession(session.token)
  tellToken(session.token)
}

/** Google, in iOS's sign-in sheet; in a browser, by going there and coming back with a code (claimSignIn). */
export async function signInWithGoogle(): Promise<void> {
  if (web) {
    // Written first: the page is gone in a moment.
    await running?.keep()
    location.assign('./signin')
    return new Promise(() => {})
  }
  const { path, body } = await googleSignIn()
  await signInWith(path, body)
}

/** Apple, in iOS's own sheet. The same account as Google's when Apple shares the same email. */
export async function signInWithApple(): Promise<void> {
  const c = await appleCredential()
  await signInWith('/auth/apple', { identityToken: c.identityToken, nonce: c.nonce, name: c.name || undefined })
}

/** The code a browser comes back from Google with (web.ts). */
export const claimSignIn = (code: string): Promise<void> => signInWith('/app/claim', { code })

/** The code from the computer, as typed: case, spaces and dashes do not matter. */
export async function linkWithCode(code: string): Promise<void> {
  await signInWith('/auth/link/claim', { code })
}

/** The account and its synced document go from the server (Apple 5.1.1(v)); the phone keeps its own copy. */
export async function deleteAccount(): Promise<void> {
  if (!session) return
  const res = await fetch(`${API_URL}/account`, { method: 'DELETE', headers: { authorization: `Bearer ${session.token}` } })
  if (!res.ok && res.status !== 401) throw new Error(`The server answered ${res.status}`)
  await signOut()
}

export async function signOut(): Promise<void> {
  session = null
  await removeSecret('session')
  client?.setSession(null)
  set({ account: null })
  tellToken(null)
}

export function useAccount(): View {
  return useSyncExternalStore((f) => {
    subs.add(f)
    return () => subs.delete(f)
  }, () => view)
}
