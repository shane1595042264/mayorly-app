// An account's last days on the server, and one of them put back (src/history.ts, docs/operations.md).
//
//   npm run history -- <account id or email>                          the copies there are
//   npm run history -- <account id or email> --put-back <revision>    that one as the account's next revision
//
// It reads the database's address from DATABASE_PUBLIC_URL, else DATABASE_URL, and never prints it, nor anything of
// what is in an account: days, revisions and sizes. Putting one back overwrites nothing: what the account was until
// then is kept as a copy too, and can be put back in turn.
import { fileURLToPath } from 'node:url'
import type { Db } from '../src/document.js'

const USAGE = 'Usage: npm run history -- <account id or email> [--put-back <revision>]'
const kb = (bytes: number | null) => (bytes === null ? 'size unknown' : `${Math.max(1, Math.round(bytes / 1024))} kB`)
const minute = (at: Date) => `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`

/** The whole of it but for the connection; 0 when it did what was asked. */
export async function history(args: string[], pool: Db & { connect(): Promise<Db & { release(): void }> }, say: (line: string) => void): Promise<number> {
  const { accountsOf, copiesOf, putBack } = await import('../src/history.js')
  const [who, flag, asked, ...more] = args
  const revision = Number(asked)
  if (!who || who.startsWith('-') || more.length > 0 || (flag !== undefined && (flag !== '--put-back' || !/^\d+$/.test(asked ?? '')))) {
    say(USAGE)
    return 2
  }
  const accounts = await accountsOf(pool, who)
  if (accounts.length !== 1) {
    say(accounts.length ? `${accounts.length} accounts have that address. Say which by its id:` : 'There is no such account.')
    for (const a of accounts) say(`  ${a.id}, revision ${a.revision ?? 0}`)
    return 1
  }
  const [account] = accounts
  if (flag) {
    const done = await putBack(pool, account.id, revision)
    say(done ? `Revision ${revision} is the account's document again, as revision ${done.revision}. Its devices take it within a minute of being open.` : `There is no copy of revision ${revision}.`)
    return done ? 0 : 1
  }
  say(`Account ${account.id}`)
  say(account.written_at ? `Now: revision ${account.revision}, ${kb(account.bytes)}, written ${minute(account.written_at)}` : 'Now: nothing has synced yet')
  const copies = await copiesOf(pool, account.id)
  if (!copies.length) say('No copies yet: the first is made when it is written to on another day.')
  for (const c of copies) say(`  ${c.day}  revision ${c.revision}, ${kb(c.bytes)} (${kb(c.packed)} packed), written ${minute(c.writtenAt)}${c.why === 'before-restore' ? ', kept before another was put back' : ''}`)
  return 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_PUBLIC_URL || process.env.DATABASE_URL
  if (!url) {
    console.error('DATABASE_PUBLIC_URL or DATABASE_URL is needed. docs/operations.md says how to run this against Railway.')
    process.exit(2)
  }
  process.env.DATABASE_URL = url
  // Read only now: the pool takes its address as it is made.
  const { pool } = await import('../src/db.js')
  try {
    process.exitCode = await history(process.argv.slice(2), pool, console.log)
  } catch (err) {
    console.error('It did not work, and nothing was changed:', err instanceof Error ? err.message : err)
    process.exitCode = 1
  } finally {
    await pool.end()
  }
}
