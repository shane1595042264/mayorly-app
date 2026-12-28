import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error a script, not typed
import { backup, connection, hushed, inRepository } from '../scripts/backup.mjs'

// The copy the owner makes (scripts/backup.mjs), with a pg_dump and a pg_restore of the test's own: what they are told, and
// what becomes of what they say. The real ones are run by hand (docs/operations.md).

const here = mkdtempSync(join(fileURLToPath(new URL('..', import.meta.url)), '.backup-test-'))
const [bin, out] = [join(here, 'bin'), join(here, 'out')]
afterAll(() => rmSync(here, { recursive: true, force: true }))

const URL_ = 'postgresql://keeper:p%40ss-word-9@db.proxy.example.net:41234/mayorlydb'
const LIST = ['users', 'states', 'vault_escrow', 'files'].map((t, i) => `${4000 + i}; 0 1638${i} TABLE DATA public ${t} owner`).join('\n')
const tool = (name: string, body: string) => { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755) }
let lines: string[] = []
const run = (args: string[], env: Record<string, string> = {}, more = {}) => {
  lines = []
  const mask = process.umask()
  const code = backup(args, { PG_BIN: bin, PATH: '/usr/bin:/bin', HOME: here, DATABASE_PUBLIC_URL: URL_, ...env }, (l: string) => lines.push(l), { inRepo: () => false, now: new Date('2026-12-28T14:30:00Z'), ...more }) as number
  process.umask(mask)
  return code
}
const said = () => lines.join('\n')

beforeEach(() => {
  rmSync(bin, { recursive: true, force: true })
  rmSync(out, { recursive: true, force: true })
  mkdirSync(bin, { recursive: true })
  tool('pg_dump', `echo "$@" > "${here}/args"; env > "${here}/env"\nfor a in "$@"; do case "$a" in --file=*) printf 'PGDMP and the rest' > "\${a#--file=}";; esac; done`)
  tool('pg_restore', `cat <<'END'\n;\n; Archive created\n${LIST}\nEND`)
})

describe('a copy of the database', () => {
  it('is one file only this user can open, looked at before it counts', () => {
    expect(run([out])).toBe(0)
    expect(readdirSync(out)).toEqual(['mayorly-20261228-1430.dump'])
    expect((statSync(join(out, 'mayorly-20261228-1430.dump')).mode & 0o777).toString(8)).toBe('600')
    expect((statSync(out).mode & 0o777).toString(8)).toBe('700')
    expect(said()).toContain('4 tables')
    // 89 days on, as the privacy policy has it.
    expect(said()).toContain('2027-03-27')
    expect(readFileSync(new URL('../site/privacy.md', import.meta.url), 'utf8')).toContain('89 days later at most')
  })

  it('hands the address over where nobody sees it, and says it nowhere', () => {
    run([out])
    const args = readFileSync(join(here, 'args'), 'utf8')
    for (const secret of ['p@ss-word-9', 'p%40ss', 'db.proxy.example.net', 'keeper', 'mayorlydb']) {
      expect(args).not.toContain(secret)
      expect(said()).not.toContain(secret)
    }
    const env = readFileSync(join(here, 'env'), 'utf8')
    for (const x of ['PGHOST=db.proxy.example.net', 'PGPORT=41234', 'PGPASSWORD=p@ss-word-9', 'PGSSLMODE=require', 'PGDATABASE=mayorlydb']) expect(env).toContain(x)
    expect(env).not.toContain('DATABASE_PUBLIC_URL')
  })

  it('that did not get through leaves nothing behind, and what went wrong is said without the address', () => {
    tool('pg_dump', `echo 'pg_dump: error: connection to server at "db.proxy.example.net" (203.0.113.9), port 41234 failed: FATAL: password authentication failed for user "keeper"' >&2; exit 1`)
    expect(run([out])).toBe(1)
    expect(said()).toContain('password authentication failed')
    for (const secret of ['db.proxy', '203.0.113.9', '41234', 'keeper']) expect(said()).not.toContain(secret)
    expect(readdirSync(out)).toEqual([])
  })

  it('that is not whole is none', () => {
    tool('pg_restore', 'echo "1; 0 1 TABLE DATA public users owner"')
    expect(run([out])).toBe(1)
    expect(said()).toContain('states, vault_escrow is not in it')
    tool('pg_restore', 'echo "pg_restore: error: could not read from input file: end of file" >&2; exit 1')
    expect(run([out])).toBe(1)
    expect(said()).toContain('end of file')
    expect(readdirSync(out)).toEqual([])
  })

  it('is not made into a repository, over another, or with no address and no tools', () => {
    expect(inRepository(here)).toBe(true)
    expect(run([out], {}, { inRepo: inRepository })).toBe(1)
    expect(said()).toContain('repository')
    expect(existsSync(out)).toBe(false)
    expect(run([out], { DATABASE_PUBLIC_URL: '' })).toBe(1)
    expect(run([out], { DATABASE_PUBLIC_URL: 'https://example.com/x' })).toBe(1)
    expect(run([out])).toBe(0)
    expect(run([out])).toBe(1)
    expect(said()).toContain('there already')
    for (const bad of [['--what'], [out, out], ['--check'], ['--put-back']]) expect(run(bad)).toBe(2)
  })

  it('goes back into an empty database, all of it or none, and never over one that has anything', () => {
    run([out])
    const file = join(out, 'mayorly-20261228-1430.dump')
    const list = `case "$1" in --list) cat <<'END'\n${LIST}\nEND\nexit 0;; esac`
    tool('pg_restore', `${list}\necho "$@" > "${here}/back"; env > "${here}/env"`)
    expect(run(['--put-back', file])).toBe(0)
    expect(readFileSync(join(here, 'back'), 'utf8')).toBe(`--no-owner --no-privileges --no-password --single-transaction --dbname=mayorlydb ${file}\n`)
    expect(readFileSync(join(here, 'env'), 'utf8')).toContain('PGPASSWORD=p@ss-word-9')
    tool('pg_restore', `${list}\necho 'pg_restore: error: could not execute query: ERROR:  relation "users" already exists' >&2; exit 1`)
    expect(run(['--put-back', file])).toBe(1)
    expect(said()).toContain('has tables already, so nothing was put into it')
    tool('pg_restore', `${list}\necho 'pg_restore: error: connection to server at "db.proxy.example.net" failed' >&2; exit 1`)
    expect(run(['--put-back', file])).toBe(1)
    expect(said()).toContain('Nothing was put into it')
    expect(said()).not.toContain('db.proxy')
    // With no address it is asked for before anything else.
    expect(run(['--put-back', file], { DATABASE_PUBLIC_URL: '' })).toBe(1)
  })

  it('can be looked at again later, with no address at all', () => {
    run([out])
    const file = join(out, 'mayorly-20261228-1430.dump')
    expect(run(['--check', file], { DATABASE_PUBLIC_URL: '' })).toBe(0)
    expect(said()).toContain('It can be read: 4 tables')
    writeFileSync(file, 'half a page of nothing')
    expect(run(['--check', file])).toBe(1)
    expect(run(['--check', join(out, 'nothing.dump')])).toBe(1)
  })
})

it('an address of a database is one, and only one on this computer goes without a lock', () => {
  expect(connection('postgres://a:b@localhost/x')).toMatchObject({ PGHOST: 'localhost', PGPORT: '5432', PGSSLMODE: 'prefer' })
  expect(connection('postgres://a:b@db.example.net/x?sslmode=verify-full')).toMatchObject({ PGSSLMODE: 'verify-full' })
  for (const no of [undefined, '', 'nothing', 'https://a/b', 'postgres://a:b@c']) expect(connection(no), String(no)).toBeNull()
  expect(hushed('at postgresql://a:b@c/d, port 99', null)).toBe('at *** port ***')
})
