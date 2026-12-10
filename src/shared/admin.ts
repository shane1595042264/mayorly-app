// The admin page's calls to mayorly-api (server/src/admin.ts): everyone split into the members,
// who file without the free limit, and the rest; adding and removing a member by email. The
// session's bearer token rides along and the server checks it is an admin's.

export interface AdminPerson {
  email: string
  name: string | null
  /** Has an account; false for an email added before its owner signed up. */
  signedUp: boolean
  /** Free filings used on Mayorly's key. */
  uses: number
  joinedAt: string | null
  /** Named in the server's ADMIN_EMAILS: always a member, removed only there. */
  admin: boolean
  /** When an admin made this email a member; null for an admin. */
  addedAt: string | null
}

export interface AdminPeople {
  members: AdminPerson[]
  others: AdminPerson[]
  /** The server sent its first 2000 and stopped. */
  truncated: boolean
}

export const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())

async function call<T>(apiUrl: string, token: string | null, path: string, init: RequestInit = {}): Promise<T> {
  if (!apiUrl || !token) throw new Error('Sign in as an admin first')
  const res = await fetch(`${apiUrl}${path}`, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  const body = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new Error(body.error ?? `The server answered ${res.status}`)
  return body
}

export const adminPeople = (apiUrl: string, token: string | null) => call<AdminPeople>(apiUrl, token, '/admin/people')

export async function adminAdd(apiUrl: string, token: string | null, email: string): Promise<void> {
  await call(apiUrl, token, '/admin/members', { method: 'POST', body: JSON.stringify({ email: email.trim() }) })
}

export async function adminRemove(apiUrl: string, token: string | null, email: string): Promise<void> {
  await call(apiUrl, token, `/admin/members/${encodeURIComponent(email.trim().toLowerCase())}`, { method: 'DELETE' })
}
