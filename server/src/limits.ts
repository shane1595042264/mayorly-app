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

export const addressOf = (c: { req: { header: (n: string) => string | undefined } }) =>
  c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || 'local'
