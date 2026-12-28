import { box, openWith } from './secrets.js'

// The sealing behind /vault/escrow (app.ts), shared with the connector's API key tools
// (connector/keys.ts): the vault's own keys, kept under a key made from the server's secret.

export const escrow = box('ESCROW_SECRET', 'vault escrow v1')
export const VAULT_CHECK = 'mayorly key vault v1'
export const b64 = (s: string) => Buffer.from(s, 'base64')

export { openWith }
export const sealEscrow = escrow.seal
export const openEscrow = escrow.open
