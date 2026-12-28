// How often one address may knock at a door that asks for no session. In this process's memory: the API runs as one
// instance, and a restart that forgets the counts lets nobody in who was not let in before.

/** What each address has asked for, and since when. One table a door. */
export type Counts = Map<string, { n: number; at: number }>

const WINDOW_MS = 10 * 60_000

/** Counts one more, and whether that is past `max` for these ten minutes. */
export function limited(address: string, table: Counts, max: number, windowMs = WINDOW_MS): boolean {
  const now = Date.now()
  if (table.size > 10_000) for (const [k, v] of table) if (now - v.at > windowMs) table.delete(k)
  const a = table.get(address)
  if (!a || now - a.at > windowMs) {
    table.set(address, { n: 1, at: now })
    return false
  }
  a.n++
  return a.n > max
}

/** In how many seconds these ten minutes, or whatever the window is, are over for an address: what Retry-After says. */
export function secondsLeft(address: string, table: Counts, windowMs = WINDOW_MS): number {
  const a = table.get(address)
  return a ? Math.max(1, Math.ceil((a.at + windowMs - Date.now()) / 1000)) : 1
}

/** The hops inside Railway and other addresses no request from outside is from (100.64.0.0/10 and the private ones). */
const INSIDE = /^(?:10\.|127\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe80:)/i

/**
 * Where a request is from, as far as it can be told. Railway's edge writes x-real-ip itself, over whatever was there;
 * the first of x-forwarded-for may be what the client wrote, so it counts only where the other says nothing. One home
 * has a whole block of IPv6 addresses to choose from, so of those the block counts.
 */
export function addressOf(c: { req: { header: (n: string) => string | undefined } }): string {
  const real = c.req.header('x-real-ip')?.trim() ?? ''
  const from = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? ''
  const address = (real && !INSIDE.test(real) ? real : from || real) || 'local'
  if (!address.includes(':') || address.includes('.')) return address.slice(0, 60)
  const [head, tail] = address.toLowerCase().split('::')
  const groups = head ? head.split(':') : []
  if (tail !== undefined) while (groups.length < 8 - (tail ? tail.split(':').length : 0)) groups.push('0')
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::`.slice(0, 60)
}
