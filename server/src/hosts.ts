import type { Context } from 'hono'
import { PUBLIC_URL } from './connector/oauth.js'

// Mayorly answers at two addresses: the server's own (PUBLIC_URL), which the apps, the connector, Google and Stripe know and
// which stays, and the one people type and share, WEB_URL, once there is one (https://mayorly.app; docs/platforms.md).
// It is one server with the same pages at both.
//
// A browser keeps its cookies and its save by address, and Google sends whoever signs in back to the one it knows. So a
// sign-in remembers which address it began at (in what the server signed or keeps, never in what a browser may write), and
// is handed on to that one as it comes back: `homeward`.

export const webUrl = (): string => (process.env.WEB_URL || PUBLIC_URL).replace(/\/+$/, '')

const hostOf = (url: string) => new URL(url).host

/** Whether a page of ours is at this origin. */
export const ourOrigin = (origin: string | undefined): boolean => [PUBLIC_URL, webUrl()].some((u) => new URL(u).origin === origin)

/** The address this request came to, of the two there are. */
export const atOf = (c: Context): string => (hostOf(c.req.url) === hostOf(webUrl()) ? webUrl() : PUBLIC_URL)

/** Where a request that belongs to the other address goes on to, as it is; null where it is right already. */
export function homeward(c: Context, at: string): string | null {
  if (webUrl() === PUBLIC_URL || at !== webUrl() || hostOf(c.req.url) === hostOf(at)) return null
  const u = new URL(c.req.url)
  return `${at}${u.pathname}${u.search}`
}

/**
 * People type www in front of the address as often as not. It goes on to the plain one, whole: a browser keeps its save by
 * address, so under www there would be a second, empty Mayorly. Null for a request that is where it belongs.
 */
export function withoutWww(c: Context): string | null {
  const u = new URL(c.req.url), to = new URL(webUrl())
  return u.host === `www.${to.host}` ? `${to.origin}${u.pathname}${u.search}` : null
}
