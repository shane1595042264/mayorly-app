// A copy of the whole database in one file on this computer, and the proof that it can be read back
// (docs/operations.md, Backups, has every step, and how one is brought back).
//
//   railway run --service Postgres npm run backup                   into ~/mayorly-backups
//   railway run --service Postgres npm run backup -- <folder>       into that folder
//   npm run backup -- --check <file>                                only looks at one made before
//   railway run --service <another one> npm run backup -- --put-back <file>   into a database that is empty
//
// It runs pg_dump and pg_restore, which have to be there (brew install libpq), and are looked for on the PATH, where
// Homebrew puts them, and in PG_BIN. The database's address comes from DATABASE_PUBLIC_URL and nowhere else. It is never
// printed: the two hear of it through their environment, where a list of what runs does not show it, and what they say
// goes wrong is said without it.
//
// Putting one back overwrites nothing: it goes into a database with no tables, all of it or none, and one that has any
// refuses it.
//
// The file has everybody's tasks in it, so only this user can read it, it never goes into a repository, and it is to be
// thrown away in time: the privacy policy says that what somebody deleted is out of every backup after 89 days.
import { spawnSync } from 'node:child_process'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const KEEP_DAYS = 89
/** Without these it is no copy of Mayorly's database, whatever else pg_restore finds in it. */
const TABLES = ['users', 'states', 'vault_escrow']
const PLACES = ['/opt/homebrew/opt/libpq/bin', '/usr/local/opt/libpq/bin', '/usr/lib/postgresql/18/bin', '/usr/lib/postgresql/17/bin']
const USAGE = 'Usage: npm run backup [-- <folder> | -- --check <file> | -- --put-back <file>]'

/** The address as the variables pg_dump takes it in, or null when it is none. */
export function connection(url) {
  let u
  try {
    u = new URL(url ?? '')
  } catch {
    return null
  }
  if (!/^postgres(ql)?:$/.test(u.protocol) || !u.hostname || u.pathname.length < 2) return null
  const here = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  return {
    PGHOST: u.hostname.replace(/^\[|\]$/g, ''), PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
    // Over the internet never in the clear. Railway's certificate is its own, so it cannot be asked for more than that.
    PGSSLMODE: u.searchParams.get('sslmode') ?? (here ? 'prefer' : 'require'), PGCONNECT_TIMEOUT: '20',
  }
}

/** What a program said, without where the database is and who gets in. */
export function hushed(text, at) {
  let out = text
  for (const part of [at?.PGPASSWORD, at?.PGHOST, at?.PGUSER, at?.PGDATABASE].filter((x) => x && x.length > 2).sort((a, b) => b.length - a.length)) out = out.replaceAll(part, '***')
  return out.replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '***').replace(/\bport \d+/g, 'port ***').replace(/postgres(ql)?:\/\/\S+/g, '***').trim()
}

function tool(name, env) {
  const places = [env.PG_BIN, ...(env.PATH ?? '').split(delimiter), ...PLACES].filter(Boolean)
  return places.map((p) => join(p, name)).find((p) => existsSync(p)) ?? null
}

/** Whether a folder is part of a repository, where a file is one `git add` away from everybody. */
export function inRepository(folder) {
  for (let at = resolve(folder); ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return true
    if (dirname(at) === at) return false
  }
}

/** Whether pg_restore can read a file, and what is in it; `why` when it is no whole copy. */
function look(file, pgRestore, env) {
  const head = Buffer.alloc(5)
  const f = openSync(file, 'r')
  readSync(f, head, 0, 5, 0)
  closeSync(f)
  if (head.toString('latin1') !== 'PGDMP') return { why: 'it does not begin as a copy made by pg_dump does' }
  const r = spawnSync(pgRestore, ['--list', file], { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) return { why: `pg_restore cannot read it: ${(r.stderr || r.error?.message || '').trim()}` }
  const tables = [...r.stdout.matchAll(/ TABLE DATA \S+ (\S+)/g)].map((m) => m[1])
  const missing = TABLES.filter((t) => !tables.includes(t))
  return missing.length ? { why: `the table ${missing.join(', ')} is not in it` } : { tables }
}

const size = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

/** All of it; what the process ends with. `inRepo` is asked of the folder, for a test to have one of its own. */
export function backup(args, env, say, { inRepo = inRepository, now = new Date() } = {}) {
  const flag = args[0]?.startsWith('-') ? args[0] : null
  if (args.length > (flag ? 2 : 1) || (flag && (!['--check', '--put-back'].includes(flag) || !args[1]))) { say(USAGE); return 2 }
  const pgRestore = tool('pg_restore', env)
  const pgDump = flag ? null : tool('pg_dump', env)
  if (!pgRestore || (!flag && !pgDump)) {
    say('pg_dump and pg_restore are not on this computer. On a Mac: brew install libpq. They have to be at least as new as the database.')
    return 1
  }
  // They need nothing else of what is in this one's environment, which has the database's password under more names.
  const bare = { PATH: env.PATH ?? '', HOME: env.HOME ?? '', LC_ALL: 'C' }
  const at = connection(env.DATABASE_PUBLIC_URL)
  if (flag !== '--check' && !at) { say('DATABASE_PUBLIC_URL is not there or is no address of a database. Run it with: railway run --service Postgres npm run backup'); return 1 }
  if (flag) {
    const file = resolve(args[1])
    if (!existsSync(file)) { say('There is no such file.'); return 1 }
    const seen = look(file, pgRestore, bare)
    say(seen.why ? `Not a copy that can be brought back: ${seen.why}.` : `It can be read: ${seen.tables.length} tables, ${size(statSync(file).size)}.`)
    if (seen.why || flag === '--check') return seen.why ? 1 : 0
    say('Putting it into the database this was started for.')
    // Without --clean, the first table that is there already stops it, and one transaction takes the rest back.
    const r = spawnSync(pgRestore, ['--no-owner', '--no-privileges', '--no-password', '--single-transaction', `--dbname=${at.PGDATABASE}`, file], { env: { ...bare, ...at }, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    if (r.status === 0) { say('All of it is there. Look at it before the server goes by it (docs/operations.md).'); return 0 }
    say(/already exists/.test(r.stderr ?? '') ? 'That database has tables already, so nothing was put into it. It has to be an empty one.' : `Nothing was put into it: ${hushed(r.stderr || r.error?.message || 'pg_restore said nothing', at)}`)
    return 1
  }
  const folder = resolve(args[0] ?? join(env.HOME || homedir(), 'mayorly-backups'))
  if (inRepo(folder)) { say('That folder is part of a repository, and the file has everybody\'s tasks in it. Name another one.'); return 1 }
  // Whatever is made from here on is this user's alone, by pg_dump as well.
  process.umask(0o077)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const file = join(folder, `mayorly-${now.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}.dump`)
  if (existsSync(file)) { say(`${file} is there already. Wait a minute, or take it away.`); return 1 }
  const part = `${file}.part`
  rmSync(part, { force: true })
  say('Copying the database. That takes a minute or so; the server goes on meanwhile.')
  const r = spawnSync(pgDump, ['--format=custom', '--no-owner', '--no-privileges', '--no-password', `--file=${part}`], { env: { ...bare, ...at }, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (r.status !== 0 || !existsSync(part)) {
    rmSync(part, { force: true })
    say(`pg_dump did not get through: ${hushed(r.stderr || r.error?.message || 'it said nothing', at)}`)
    if (/version mismatch/.test(r.stderr ?? '')) say('It is older than the database. On a Mac: brew upgrade libpq.')
    return 1
  }
  chmodSync(part, 0o600)
  const seen = look(part, pgRestore, bare)
  if (seen.why) {
    rmSync(part, { force: true })
    say(`The copy is not whole, so it was thrown away: ${hushed(seen.why, at)}.`)
    return 1
  }
  renameSync(part, file)
  const until = new Date(now.getTime() + KEEP_DAYS * 86_400_000).toISOString().slice(0, 10)
  say(`${file}\n${size(statSync(file).size)}, ${seen.tables.length} tables, read back and found whole. Only you can open it.\nIt has everybody's tasks in it: keep it on an encrypted disk and throw it away by ${until}.`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(backup(process.argv.slice(2), process.env, (line) => console.log(line)))
