import { createPrivateKey, sign, type KeyObject } from 'node:crypto'
import { connect, type ClientHttp2Session } from 'node:http2'

// A word to an iPhone whose Mayorly is closed, through Apple's push service (APNs): that there is something new, never
// what (pocket.ts), or what its lock screen shows now. Apple speaks HTTP/2 alone and wants one connection kept, and
// knows this server by a token signed with a key the maker made on Apple's site (docs/phone.md, Push). Without that key
// there is none of this: `apnsOf` is null, nothing is sent, and iOS asks for itself now and then (Refresh.swift).
//
// No token of a phone's is ever in a log, nor what was sent.

/** Apple's two: one for what the App Store and TestFlight installed, one for what Xcode did. A token is good at one of them. */
const APPLE = { store: 'https://api.push.apple.com', built: 'https://api.sandbox.push.apple.com' }
/** The token this server is known by is good for an hour, and Apple refuses a new one within twenty minutes. */
const FRESH_MS = 45 * 60_000
const WAIT_MS = 10_000
/** Apple closes a connection nobody uses; ours goes before that. */
const IDLE_MS = 20 * 60_000

export interface Push {
  token: string
  /** Installed by Xcode (ship:ios), and not by the App Store or TestFlight. */
  built: boolean
  /** Wakes the app to ask for what is new; or changes what the lock screen shows. */
  kind: 'background' | 'liveactivity'
  body: unknown
  /** Not delivered by then, in ms, it is of no use any more. */
  until: number
  /** One not yet delivered gives way to the next with the same name. */
  topic?: string
}

/**
 * What became of it. `gone`: the phone has no such token any more. `other`: it was good at Apple's other server alone, and
 * was sent from there.
 */
export type Sent = 'sent' | 'gone' | 'other'

export interface Apns {
  /** Throws when Apple could not be reached, was busy, or refused this server. */
  send(p: Push): Promise<Sent>
  close(): void
}

/** The key as it was downloaded, or with its line ends written out, as some boxes for variables have them. */
function keyOf(text: string): KeyObject | null {
  try {
    const key = createPrivateKey(text.replaceAll('\\n', '\n').trim())
    return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? key : null
  } catch {
    return null
  }
}

const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url')
/** Who this server is to Apple: a JWT signed with ES256, whose signature is the two numbers alone. */
export function tokenOf(key: KeyObject, keyId: string, team: string, now: number): string {
  const text = `${b64({ alg: 'ES256', kid: keyId })}.${b64({ iss: team, iat: Math.floor(now / 1000) })}`
  return `${text}.${sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
}

type Env = Partial<Record<'APNS_KEY' | 'APNS_KEY_ID' | 'APNS_TEAM_ID' | 'APNS_TOPIC' | 'APNS_HOST', string>>

/** Null without the three that say who sends, or with a key that is none; the log says so then. */
export function apnsOf(env: Env = process.env, apple = APPLE): Apns | null {
  const { APNS_KEY, APNS_KEY_ID: keyId, APNS_TEAM_ID: team, APNS_TOPIC: app = 'app.mayorly', APNS_HOST: host } = env
  if (!APNS_KEY && !keyId && !team) return null
  const key = APNS_KEY ? keyOf(APNS_KEY) : null
  if (!key || !keyId || !team) {
    console.error(`[apns] nothing is sent to iPhones: ${!APNS_KEY ? 'APNS_KEY is missing' : !key ? 'APNS_KEY is not the .p8 file Apple gave' : !keyId ? 'APNS_KEY_ID is missing' : 'APNS_TEAM_ID is missing'}`)
    return null
  }
  /** One server for every phone, where that is said. */
  const only = host && (/^https?:\/\//.test(host) ? host : `https://${host}`)
  const lines = new Map<string, ClientHttp2Session>()
  let mine = { text: '', at: 0 }

  const line = (to: string): ClientHttp2Session => {
    const there = lines.get(to)
    if (there && !there.closed && !there.destroyed) return there
    const s = connect(to)
    const over = () => {
      if (lines.get(to) === s) lines.delete(to)
      if (!s.destroyed) s.close()
    }
    // Every request on it hears of the error as well; without this one it would end the server.
    s.on('error', over).on('goaway', over).on('close', over)
    s.setTimeout(IDLE_MS, over)
    s.unref()
    lines.set(to, s)
    return s
  }

  const ask = (to: string, p: Push) => new Promise<{ status: number; reason: string }>((done, fail) => {
    if (Date.now() - mine.at > FRESH_MS) mine = { text: tokenOf(key, keyId, team, Date.now()), at: Date.now() }
    const live = p.kind === 'liveactivity'
    const req = line(to).request({
      ':method': 'POST', ':path': `/3/device/${p.token}`, authorization: `bearer ${mine.text}`,
      'apns-topic': live ? `${app}.push-type.liveactivity` : app, 'apns-push-type': p.kind,
      // A silent one may only be sent so; what is on the lock screen is looked at.
      'apns-priority': live ? '10' : '5', 'apns-expiration': String(Math.floor(p.until / 1000)), ...(p.topic ? { 'apns-collapse-id': p.topic } : {}),
    })
    let status = 0
    let text = ''
    req.setEncoding('utf8')
    req.on('response', (h) => { status = Number(h[':status']) || 0 })
    req.on('data', (d: string) => { text += d.slice(0, 1000) })
    req.on('error', fail)
    req.on('close', () => {
      if (!status) return fail(new Error('Apple hung up'))
      let reason = ''
      try {
        reason = String((JSON.parse(text || '{}') as { reason?: unknown }).reason ?? '')
      } catch { /* No reason given. */ }
      done({ status, reason })
    })
    req.setTimeout(WAIT_MS, () => req.destroy(new Error('Apple did not answer')))
    req.end(JSON.stringify(p.body))
  })

  /** Once more on a new connection, where the one kept had died, and once with a new token, where the clock says ours is old. */
  const once = async (to: string, p: Push) => {
    const r = await ask(to, p).catch(() => ask(to, p))
    if (r.status !== 403 || r.reason !== 'ExpiredProviderToken') return r
    mine = { text: '', at: 0 }
    return ask(to, p)
  }

  return {
    async send(p) {
      const to = only || (p.built ? apple.built : apple.store)
      let r = await once(to, p)
      let sent: Sent = 'sent'
      // The phone may have been wrong about who installed it.
      if (r.status === 400 && r.reason === 'BadDeviceToken' && !only) {
        r = await once(p.built ? apple.store : apple.built, p)
        sent = 'other'
        // A key may be good for one of the two alone (Apple's own advice): then nobody can say more of this token.
        if (r.status === 403 && r.reason === 'BadEnvironmentKeyIdInToken') return 'gone'
      }
      if (r.status === 200) return sent
      if (r.status === 410 || (r.status === 400 && r.reason === 'BadDeviceToken')) return 'gone'
      throw new Error(`Apple answered ${r.status}${/^\w{1,40}$/.test(r.reason) ? ` ${r.reason}` : ''}`)
    },
    close() {
      for (const s of lines.values()) s.destroy()
      lines.clear()
    },
  }
}
