import { randomBytes } from 'node:crypto'
import { pool } from '../db.js'
import { openEscrow, sealEscrow } from '../escrow.js'
import { detectProvider, keyHint, PROVIDER_LABEL, type AiProvider } from '../../../src/shared/ai/detect'
import { checks, fromBase64, KDF, keyId, live, makeCheck, newSalt, openKey, sealKey, toBase64, type VaultKeys } from '../../../src/shared/ai/vault'
import { ToolError } from './account.js'

// The AI keys through the connector. They are not in the state document: they live in the key
// vault (app.ts, /vault), sealed under the vault's key, which the server holds for the account's
// devices (/vault/escrow). So the connector does here what a device does: it opens the vault with
// that key, seals a new key into it under the same name a device would give it, or marks one
// removed. Each device takes the change at its next key sync and checks a new key itself. A key is
// only ever written: no tool answers with more than its last four characters, and nothing logs one.

const MAX_KEYS = 200

interface ItemRow { id: string; blob: string; added_at: string; deleted_at: string | null }

/** The vault's keys; null when the account has no vault yet. */
async function vaultKeys(userId: string): Promise<VaultKeys | null> {
  const { rows } = await pool.query<{ check_blob: string; blob: string | null }>(
    'SELECT v.check_blob, e.blob FROM key_vaults v LEFT JOIN vault_escrow e ON e.user_id = v.user_id WHERE v.user_id = $1', [userId])
  if (!rows[0]) return null
  const text = rows[0].blob ? openEscrow(rows[0].blob) : null
  const held = text ? (JSON.parse(text) as { enc: string; id: string }) : null
  const keys = held ? { enc: fromBase64(held.enc), id: fromBase64(held.id) } : null
  if (!keys || !(await checks(keys, rows[0].check_blob))) {
    throw new ToolError('The keys of this account are locked with an old sync passphrase. Open Mayorly on a computer that has them, signed in, and try again in a few minutes.')
  }
  return keys
}

/** A new vault with a random key, as the first device makes one; whoever makes it first wins. */
async function makeVault(userId: string): Promise<VaultKeys> {
  const keys: VaultKeys = { enc: new Uint8Array(randomBytes(32)), id: new Uint8Array(randomBytes(32)) }
  const { rows } = await pool.query(
    // One statement: a vault whose key was lost between two would stay locked.
    `WITH v AS (INSERT INTO key_vaults (user_id, salt, kdf, check_blob) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id) DO NOTHING RETURNING user_id)
     INSERT INTO vault_escrow (user_id, blob) SELECT user_id, $5 FROM v RETURNING user_id`,
    [userId, newSalt(), JSON.stringify(KDF), await makeCheck(keys), sealEscrow(JSON.stringify({ enc: toBase64(keys.enc), id: toBase64(keys.id) }))])
  return rows[0] ? keys : (await vaultKeys(userId))!
}

async function liveKeys(userId: string, keys: VaultKeys) {
  const { rows } = await pool.query<ItemRow>('SELECT id, blob, added_at, deleted_at FROM vault_items WHERE user_id = $1', [userId])
  const out: { id: string; provider: string; ends_with: string; added: string }[] = []
  for (const r of rows) {
    if (!live({ addedAt: Number(r.added_at), deletedAt: r.deleted_at === null ? null : Number(r.deleted_at) })) continue
    const k = await openKey(keys, r.blob)
    if (k) out.push({ id: r.id, provider: PROVIDER_LABEL[k.provider], ends_with: keyHint(k.key), added: new Date(Number(r.added_at)).toISOString().slice(0, 10) })
  }
  return out
}

/** The keys themselves, the last added first, for one call to their providers in the person's name (reader.ts). None where the vault cannot be opened here. */
export async function openKeys(userId: string): Promise<{ id: string; provider: AiProvider; key: string }[]> {
  const keys = await vaultKeys(userId).catch((err) => {
    if (err instanceof ToolError) return null
    throw err
  })
  if (!keys) return []
  const { rows } = await pool.query<ItemRow>('SELECT id, blob, added_at, deleted_at FROM vault_items WHERE user_id = $1', [userId])
  const out: { id: string; provider: AiProvider; key: string; at: number }[] = []
  for (const r of rows) {
    if (!live({ addedAt: Number(r.added_at), deletedAt: r.deleted_at === null ? null : Number(r.deleted_at) })) continue
    const k = await openKey(keys, r.blob)
    if (k) out.push({ id: r.id, provider: k.provider, key: k.key, at: Number(r.added_at) })
  }
  return out.sort((a, b) => b.at - a.at).map(({ at: _, ...k }) => k)
}

export async function listKeys(userId: string) {
  const keys = await vaultKeys(userId)
  const list = keys ? await liveKeys(userId, keys) : []
  return { summary: list.length ? `${list.length} API ${list.length === 1 ? 'key' : 'keys'} on this account.` : 'No API key on this account. Free filings are used until one is added.', keys: list }
}

export async function addKey(userId: string, raw: string) {
  const key = raw.trim()
  const found = detectProvider(key)
  if (!found.provider) throw new ToolError(found.reason)
  const keys = (await vaultKeys(userId)) ?? (await makeVault(userId))
  const id = await keyId(keys, found.provider, key)
  const have = await liveKeys(userId, keys)
  const label = PROVIDER_LABEL[found.provider]
  if (have.some((k) => k.id === id)) return { summary: `That ${label} key is already on this account.`, key: have.find((k) => k.id === id) }
  if (have.length >= MAX_KEYS) throw new ToolError('This account holds as many keys as it can. Remove one first.')
  await pool.query(
    `INSERT INTO vault_items (user_id, id, blob, added_at, deleted_at) VALUES ($1, $2, $3, $4, NULL)
     ON CONFLICT (user_id, id) DO UPDATE SET blob = EXCLUDED.blob, added_at = GREATEST(EXCLUDED.added_at, vault_items.added_at + 1, COALESCE(vault_items.deleted_at, 0) + 1)`,
    [userId, id, await sealKey(keys, found.provider, key), Date.now()])
  const added = (await liveKeys(userId, keys)).find((k) => k.id === id)
  return { summary: `Added the ${label} key ending in ${keyHint(key)}. Each computer and phone picks it up within about five minutes and checks that it works; Settings there shows the result.`, key: added }
}

export async function removeKey(userId: string, id: string) {
  const keys = await vaultKeys(userId)
  const hit = keys ? (await liveKeys(userId, keys)).find((k) => k.id === id) : undefined
  if (!hit) throw new ToolError('No API key has that id. mayorly_list_api_keys gives ids.')
  await pool.query('UPDATE vault_items SET deleted_at = GREATEST($3, added_at, COALESCE(deleted_at, 0)) WHERE user_id = $1 AND id = $2', [userId, id, Date.now()])
  return { summary: `Removed the ${hit.provider} key ending in ${hit.ends_with} from this account. Computers and phones drop it within about five minutes. It still works at ${hit.provider} until it is revoked there.`, removed: hit }
}
