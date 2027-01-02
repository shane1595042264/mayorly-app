import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it, vi } from 'vitest'
import { applySteps, SCHEMA, STEPS } from './schema.js'

// The steps on a real Postgres in this process: from nothing, and from the live database as it was the day they came.

/** What applySteps needs of a connection, on a database of its own. */
async function fresh(sql = '') {
  const db = new PGlite()
  if (sql) await db.exec(sql)
  const query = async (text: string, params?: unknown[]) => (params?.length ? db.query(text, params) : (await db.exec(text)).at(-1) ?? { rows: [] })
  return { db, conn: { query: query as never } }
}
const columns = async (db: PGlite) => (await db.query<{ t: string }>("SELECT table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable AS t FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1")).rows.map((r) => r.t)

describe('the schema, in steps', () => {
  it('has them in order, and the first as it ran on the live database', () => {
    expect(STEPS.map((s) => s.id)).toEqual(STEPS.map((_, i) => i + 1))
    // Whoever has to change this has edited a step that has run: a change goes into a new one at the end.
    expect(createHash('sha256').update(SCHEMA).digest('hex')).toBe('cefb078b3d6b1aa8b3f937d850baa0aa1087e8c89770730d0e97b43893933c57')
    expect(createHash('sha256').update(STEPS[8].sql).digest('hex')).toBe('7981d26015b18dd7f27f503c6176443d99f68be5ecc61f7c80a0c0935b966cb2')
    expect(createHash('sha256').update(STEPS[9].sql).digest('hex')).toBe('fa836615416900f1104b34142348de36ebb2a4465c2a371e0871d977bfa2bc92')
  })

  it('takes a database from before there were steps, with nothing in it changed', async () => {
    const { db, conn } = await fresh(SCHEMA)
    await db.exec(`
      INSERT INTO users (id, google_id, email, token_version) VALUES ('00000000-0000-4000-8000-000000000001', 'g1', 'sam@example.com', 3);
      INSERT INTO states (user_id, revision, state) VALUES ('00000000-0000-4000-8000-000000000001', 7, '{"entries":[{"id":"a","title":"Water the ferns"}]}');
      INSERT INTO feed_tokens (user_id, token) VALUES ('00000000-0000-4000-8000-000000000001', 'the-address-a-calendar-has');
      INSERT INTO oauth_clients (id, name, redirect_uris, auth_method) VALUES ('c1', 'An assistant', '["https://a.example/cb"]', 'none');
      INSERT INTO oauth_grants (user_id, client_id, scope, token_version) VALUES ('00000000-0000-4000-8000-000000000001', 'c1', 'mayorly', 3);`)
    const all = async () => {
      const out: Record<string, unknown> = {}
      for (const t of ['users', 'states', 'oauth_grants']) out[t] = (await db.query(`SELECT * FROM ${t}`)).rows
      return out
    }
    const before = await all()
    expect(await applySteps(conn)).toEqual(STEPS.map((s) => s.id))
    expect(await all()).toEqual(before)
    expect((await db.query('SELECT token, hash FROM feed_tokens')).rows).toEqual([{ token: 'the-address-a-calendar-has', hash: null }])
    // Once each: a second start does nothing, and a new database comes out the same.
    expect(await applySteps(conn)).toEqual([])
    const other = await fresh()
    await applySteps(other.conn)
    expect(await columns(other.db)).toEqual(await columns(db))
  })

  it('leaves nothing of a step that failed, and keeps those before it', async () => {
    const { db, conn } = await fresh()
    const steps = [{ id: 1, what: 'one', sql: 'CREATE TABLE one (a integer)' }, { id: 2, what: 'two', sql: 'CREATE TABLE two (a integer); SELECT * FROM nowhere' }]
    await expect(applySteps(conn, steps)).rejects.toThrow('nowhere')
    expect((await db.query('SELECT id FROM schema_steps')).rows).toEqual([{ id: 1 }])
    expect(await columns(db)).toContain('one.a integer YES')
    expect((await columns(db)).some((c) => c.startsWith('two.'))).toBe(false)
    // Mended, it runs, and the first does not again.
    expect(await applySteps(conn, [steps[0], { ...steps[1], sql: 'CREATE TABLE two (a integer)' }])).toEqual([2])
  })

  it('takes the lock before it looks, so two servers starting at once run each step once', async () => {
    const said: string[] = []
    const query = vi.fn(async (sql: string) => (said.push(sql), { rows: [] }))
    await applySteps({ query: query as never }, [{ id: 1, what: 'one', sql: 'THE STEP' }])
    const at = (part: string) => said.findIndex((x) => x.includes(part))
    expect(said[0]).toBe('BEGIN')
    expect(at('pg_advisory_xact_lock')).toBeGreaterThan(0)
    expect(at('pg_advisory_xact_lock')).toBeLessThan(at('FROM schema_steps'))
    expect(at('FROM schema_steps')).toBeLessThan(at('THE STEP'))
    expect(said.at(-1)).toBe('COMMIT')
  })
})
