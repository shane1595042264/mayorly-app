import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'

// The sealing behind /vault/escrow (app.ts), shared with the connector's API key tools
// (connector/keys.ts): the vault's own keys, kept under a key made from the server's secret.

const ESCROW_KEY = hkdfSync('sha256', process.env.ESCROW_SECRET ?? process.env.JWT_SECRET ?? 'dev-secret-change-in-production', 'mayorly', 'vault escrow v1', 32) as ArrayBuffer
export const VAULT_CHECK = 'mayorly key vault v1'
export const b64 = (s: string) => Buffer.from(s, 'base64')

export function sealEscrow(text: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', Buffer.from(ESCROW_KEY), iv)
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return Buffer.concat([iv, body, c.getAuthTag()]).toString('base64url')
}

export function openWith(key: Buffer, blob: string): string | null {
  try {
    const raw = Buffer.from(blob, 'base64url')
    if (raw.length < 28) return null
    const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
    d.setAuthTag(raw.subarray(raw.length - 16))
    return Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

export const openEscrow = (blob: string) => openWith(Buffer.from(ESCROW_KEY), blob)
