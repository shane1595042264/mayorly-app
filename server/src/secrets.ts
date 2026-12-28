import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { jwtVerify, type JWTPayload, type JWTVerifyOptions } from 'jose'

// The secrets the server is given, each by its own name in the environment, and what is made of them. All but the first
// may be left out, and then JWT_SECRET is theirs as well, which is how it was before they had names.
//
//   JWT_SECRET     signs the sessions of the apps
//   ESCROW_SECRET  seals the key of each account's key vault
//   SEAL_SECRET    seals what a person is shown again and the server signs with: calendar addresses, webhook secrets
//   FLOW_SECRET    signs a sign-in in progress, fifteen minutes long
//   PUSH_SECRET    what the key pair for browsers' notifications is made of
//
// To change one, the new value goes under its name and the one before under the same name with _OLD behind it: from then
// on all that is written is under the new one, and what is under the old one is still read. The old one can go once
// nothing is under it any more; when that is, and what to do when one was seen by somebody, is in docs/operations.md.

export type SecretName = 'JWT_SECRET' | 'ESCROW_SECRET' | 'SEAL_SECRET' | 'FLOW_SECRET' | 'PUSH_SECRET'
type Env = Record<string, string | undefined>

const DEV = 'dev-secret-change-in-production'
const NAMES: readonly SecretName[] = ['JWT_SECRET', 'ESCROW_SECRET', 'SEAL_SECRET', 'FLOW_SECRET', 'PUSH_SECRET']

/**
 * What a name stands for: the one to write with first, then any other that may still be read. One that had no value of
 * its own until now was JWT_SECRET, so that is among them, and giving it one loses nothing.
 */
export function secretsOf(name: SecretName, env: Env = process.env): [string, ...string[]] {
  const jwt = env.JWT_SECRET || DEV
  const own = name === 'JWT_SECRET' ? jwt : env[name] || jwt
  const others = name === 'JWT_SECRET' ? [env.JWT_SECRET_OLD] : [env[`${name}_OLD`], jwt, env.JWT_SECRET_OLD]
  return [own, ...new Set(others.filter((x): x is string => !!x && x !== own))]
}

/** In production the first has to be there and long enough to be one, or the server does not start. Of another that is short it says so. */
export function checkSecrets(env: Env = process.env): void {
  if (env.NODE_ENV !== 'production') return
  if ((env.JWT_SECRET ?? '').length < 32) throw new Error('JWT_SECRET of at least 32 characters is required in production')
  for (const name of NAMES) if (env[name] && env[name].length < 32) console.warn(`[secrets] ${name} is shorter than 32 characters: give it a longer one (docs/operations.md)`)
}

/** The keys made of a secret for one use (`info`), the one to write with first. */
export const keysFor = (name: SecretName, info: string, env: Env = process.env): [Buffer, ...Buffer[]] =>
  secretsOf(name, env).map((s) => Buffer.from(hkdfSync('sha256', s, 'mayorly', info, 32))) as [Buffer, ...Buffer[]]

export function sealWith(key: Buffer, text: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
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

export interface Box {
  seal(text: string): string
  /** Null when no key there is opens it. */
  open(blob: string): string | null
  /** The same under today's key; null when it is under it already, or nothing opens it. */
  anew(blob: string): string | null
}

/** What seals for one use: written under the first key, read under any. */
export function box(name: SecretName, info: string, env: Env = process.env): Box {
  const [now, ...old] = keysFor(name, info, env)
  const open = (keys: Buffer[], blob: string) => {
    for (const key of keys) {
      const text = openWith(key, blob)
      if (text !== null) return text
    }
    return null
  }
  return {
    seal: (text) => sealWith(now, text),
    open: (blob) => open([now, ...old], blob),
    anew: (blob) => {
      const text = openWith(now, blob) === null ? open(old, blob) : null
      return text === null ? null : sealWith(now, text)
    },
  }
}

/** A signed token's words, by whichever of these keys signed it. Throws as jose does when none did, or it has run out. */
export async function readSigned(token: string, keys: readonly Uint8Array[], options: JWTVerifyOptions): Promise<JWTPayload> {
  for (const [i, key] of keys.entries()) {
    try {
      return (await jwtVerify(token, key, { ...options, algorithms: ['HS256'] })).payload
    } catch (err) {
      if (i === keys.length - 1 || (err as { code?: string }).code !== 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED') throw err
    }
  }
  throw new Error('no key')
}
