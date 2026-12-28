import { createCipheriv, createECDH, createHmac, hkdfSync, randomBytes } from 'node:crypto'
import { importJWK, SignJWT } from 'jose'
import { JWT_SECRET } from './auth.js'
import { PUBLIC_URL } from './connector/oauth.js'

// A word to a browser that has no page of Mayorly's open: Web Push (RFC 8030), its content sealed for that browser
// alone (RFC 8291, aes128gcm), so the maker of the browser, whose service carries it, sees that there is one and how
// long it is, never what it says. The server says who it is with a key of its own (VAPID, RFC 8292).

const b64 = (b: Buffer) => b.toString('base64url')
const un64 = (s: string) => Buffer.from(s, 'base64url')

/**
 * The key pair the server signs with, made of its secret: nothing to set up, to keep or to lose. With another secret it
 * is another pair, and a browser that subscribed under the one before subscribes again as Mayorly is next opened there.
 */
const pair = (() => {
  const ecdh = createECDH('prime256v1')
  // One in 2^32 of all numbers is none of the curve's: then the next.
  for (let i = 0; ; i++) {
    try {
      ecdh.setPrivateKey(Buffer.from(hkdfSync('sha256', JWT_SECRET, 'mayorly', `web push key v1 ${i}`, 32)))
      return ecdh
    } catch {
      if (i > 20) throw new Error('no key for Web Push')
    }
  }
})()
/** What a browser is given as it subscribes. */
export const PUSH_KEY = b64(pair.getPublicKey())

const signer = (() => {
  const pub = pair.getPublicKey()
  return importJWK({ kty: 'EC', crv: 'P-256', d: b64(Buffer.concat([Buffer.alloc(32), pair.getPrivateKey()]).subarray(-32)), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33, 65)) }, 'ES256')
})()

/** Where a browser's own service takes pushes. A subscription names an address this server then calls, so it is one of these or none. */
const SERVICES = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', '.push.apple.com', '.notify.windows.com', '.push.services.mozilla.com']
export function isService(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1500) return false
  try {
    const u = new URL(endpoint)
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && SERVICES.some((s) => (s.startsWith('.') ? u.hostname.endsWith(s) : u.hostname === s))
  } catch {
    return false
  }
}

const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, length: number) => {
  const prk = createHmac('sha256', salt).update(ikm).digest()
  return createHmac('sha256', prk).update(info).update(Buffer.from([1])).digest().subarray(0, length)
}

export interface Keys { p256dh: string; auth: string }
export const areKeys = (k: unknown): k is Keys => {
  const { p256dh, auth } = (k ?? {}) as Partial<Keys>
  return typeof p256dh === 'string' && typeof auth === 'string' && un64(p256dh).length === 65 && un64(p256dh)[0] === 4 && un64(auth).length === 16
}

/** What is said, sealed for the browser these keys are of. `fixed`: the salt and the key of one push, which are made anew for each. */
export function seal(text: string, keys: Keys, fixed?: { salt: Buffer; key: Buffer }): Buffer {
  const mine = createECDH('prime256v1')
  if (fixed) mine.setPrivateKey(fixed.key)
  else mine.generateKeys()
  const salt = fixed?.salt ?? randomBytes(16)
  const theirs = un64(keys.p256dh)
  const ikm = hkdf(un64(keys.auth), mine.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine.getPublicKey()]), 32)
  const cipher = createCipheriv('aes-128-gcm', hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12))
  // One record, the last: 2 ends it.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])
  const size = Buffer.alloc(4)
  size.writeUInt32BE(4096)
  return Buffer.concat([salt, size, Buffer.from([65]), mine.getPublicKey(), body])
}

export interface Subscription { endpoint: string; keys: Keys }

/** Sends it. False when that browser is no longer subscribed, so it is to be forgotten. Throws when the service could not be reached or was busy. */
export async function send(to: Subscription, text: string, { ttl, topic }: { ttl: number; topic?: string }): Promise<boolean> {
  const token = await new SignJWT({}).setProtectedHeader({ alg: 'ES256', typ: 'JWT' }).setAudience(new URL(to.endpoint).origin).setSubject(PUBLIC_URL).setExpirationTime('12h').sign(await signer)
  const res = await fetch(to.endpoint, {
    method: 'POST',
    headers: { TTL: String(ttl), Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${token}, k=${PUSH_KEY}`, ...(topic ? { Topic: topic } : {}) },
    body: new Uint8Array(seal(text, to.keys)),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  })
  // Gone, or subscribed under a key this server no longer has.
  if ([400, 401, 403, 404, 410].includes(res.status)) return false
  if (!res.ok) throw new Error(`the push service answered ${res.status}`)
  return true
}
