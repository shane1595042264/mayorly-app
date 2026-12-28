import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import { request } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'

// A request this server makes to an address somebody typed (hooks.ts). Whoever may name an address could name one that
// only this server can reach: the database beside it, or the machine it runs on. So it goes to a name on the internet
// over https alone; the name is looked up here, each address it leads to has to be a public one, and the connection is
// made to those very addresses, so that a name cannot lead somewhere else a moment later. It follows no redirect, reads
// nothing of the answer but its number, and gives up after ten seconds.

/** Everything IANA keeps for something other than the internet. */
const NOT_V4: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]
/** Of IPv6 only 2000::/3 is the internet, and of that not these: documentation, and those with an IPv4 address inside. */
const NOT_V6: [string, number][] = [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]
const listOf = (nets: [string, number][], family: 'ipv4' | 'ipv6') => nets.reduce((b, [net, bits]) => (b.addSubnet(net, bits, family), b), new BlockList())
const [not4, internet6, not6] = [listOf(NOT_V4, 'ipv4'), listOf([['2000::', 3]], 'ipv6'), listOf(NOT_V6, 'ipv6')]

export function isPublic(address: string): boolean {
  const kind = isIP(address)
  if (kind === 4) return !not4.check(address, 'ipv4')
  return kind === 6 && !address.includes('%') && internet6.check(address, 'ipv6') && !not6.check(address, 'ipv6')
}

/** Names that are never on the internet, said at once instead of after a try. */
const INSIDE = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|private|home\.arpa|test|example|invalid|onion)$/
const URL_MAX = 500

/** An address as it may be called, or why not. `own`: this server's own host, which would only talk to itself. */
export function mayCall(typed: string, own: string): { url: string } | { why: string } {
  let u: URL
  try {
    u = new URL(typed.trim())
  } catch {
    return { why: 'That is not an address. It begins with https://.' }
  }
  if (u.protocol !== 'https:') return { why: 'It has to begin with https://, so that nobody on the way can read it.' }
  if (u.href.length > URL_MAX) return { why: `That is too long: ${URL_MAX} characters at most.` }
  if (u.username || u.password) return { why: 'Leave the name and the password out of the address.' }
  if (u.port) return { why: 'It has to be on the usual port for https, with no number behind the name.' }
  const host = u.hostname.replace(/\.$/, '').toLowerCase()
  if (isIP(host.replace(/^\[|\]$/g, ''))) return { why: 'Give a name, not a number: https://example.com/hook.' }
  if (!host.includes('.') || INSIDE.test(host)) return { why: 'That is a name inside a network. It has to be one on the internet.' }
  if (host === own.toLowerCase()) return { why: 'That is Mayorly itself.' }
  u.hash = ''
  return { url: u.href }
}

type Resolve = (host: string, options: { all: true }, done: (err: NodeJS.ErrnoException | null, found: LookupAddress[]) => void) => void

/** Looks a name up for a connection, and lets it lead to public addresses alone: one inside among them, and none is taken. */
export const onlyPublic = (resolve: Resolve = dnsLookup): LookupFunction => (host, options, done) =>
  resolve(host, { all: true }, (err, found) => {
    if (err) return done(err, '')
    if (!found.length || !found.every((a) => isPublic(a.address))) return done(Object.assign(new Error('not a public address'), { code: 'NOT_PUBLIC' }), '')
    if (options.all) done(null, found)
    else done(null, found[0].address, found[0].family)
  })

export const ANSWER_MS = 10_000

/** Why nobody was there, in words for whoever typed the address. */
function whyNot(code: string | undefined): string {
  if (code === 'NOT_PUBLIC') return 'Its name leads to an address inside a network, not on the internet.'
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'ENODATA') return 'Nobody knows that name.'
  if (code === 'LATE') return `It did not answer within ${ANSWER_MS / 1000} seconds.`
  if (/CERT|TLS|SSL|VERIFY|SELF_SIGNED/.test(code ?? '')) return 'Its certificate is not one that can be trusted.'
  return 'It could not be reached.'
}

/** Sends it, and says how that went: the number it answered with, or why there was no answer. */
export function send(url: string, headers: Record<string, string>, body: string, { lookup = onlyPublic(), ca, ms = ANSWER_MS }: { lookup?: LookupFunction; /** For the tests, whose server signed itself. */ ca?: string; ms?: number } = {}): Promise<{ status: number } | { why: string }> {
  return new Promise((said) => {
    // A connection of its own each time: one kept open would outlive the look at where the name leads.
    const req = request(url, { method: 'POST', agent: false, lookup, ca, headers: { ...headers, 'Content-Length': String(Buffer.byteLength(body)) } })
    const late = setTimeout(() => req.destroy(Object.assign(new Error('late'), { code: 'LATE' })), ms)
    const over = (x: { status: number } | { why: string }) => {
      clearTimeout(late)
      said(x)
    }
    req.on('response', (res) => {
      over({ status: res.statusCode ?? 0 })
      res.destroy()
    })
    req.on('error', (err: NodeJS.ErrnoException) => over({ why: whyNot(err.code) }))
    req.end(body)
  })
}

/** Whether that was a yes; if not, what to say of it. */
export function refusalOf(x: { status: number } | { why: string }): string | null {
  if ('why' in x) return x.why
  if (x.status >= 200 && x.status < 300) return null
  if (x.status >= 300 && x.status < 400) return `It answered ${x.status}, which sends on to another address. Give that one instead.`
  return `It answered ${x.status}.`
}
