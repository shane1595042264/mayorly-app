import { kept } from './addresses.js'
import { pool } from './db.js'
import { escrow } from './escrow.js'
import type { Box } from './secrets.js'

// Once a secret has a new value (secrets.ts), what was sealed under the one before is sealed again under the new one, as
// the server starts and once a day, so that the old one can be taken away. It says how many there were, and how many no
// secret it has opens: those were lost with a secret that is gone.

const SEALED: readonly { what: string; table: string; column: string; id: string; box: Box }[] = [
  { what: 'key vaults', table: 'vault_escrow', column: 'blob', id: 'user_id', box: escrow },
  { what: 'calendar addresses', table: 'feed_tokens', column: 'sealed', id: 'user_id', box: kept },
  { what: 'webhook secrets', table: 'api_tokens', column: 'hook_secret', id: 'id', box: kept },
]

export async function sealAnew(): Promise<void> {
  for (const { what, table, column, id, box } of SEALED) {
    const { rows } = await pool.query<{ id: string; blob: string }>(`SELECT ${id} AS id, ${column} AS blob FROM ${table} WHERE ${column} IS NOT NULL`)
    let [again, lost] = [0, 0]
    for (const r of rows) {
      const blob = box.anew(r.blob)
      if (blob) {
        // Only over what was read: whoever wrote it meanwhile wrote it under today's.
        await pool.query(`UPDATE ${table} SET ${column} = $3 WHERE ${id} = $1 AND ${column} = $2`, [r.id, r.blob, blob])
        again++
      } else if (box.open(r.blob) === null) lost++
    }
    if (again) console.log(`[secrets] ${what} sealed under the new secret: ${again}`)
    if (lost) console.warn(`[secrets] ${what} no secret opens: ${lost}`)
  }
}
