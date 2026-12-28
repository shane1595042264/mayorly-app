import { agoLabel } from './ago'

// The person's own tokens for the API (server/src/api.ts, docs/api.md), as both Settings screens have them (pure): what is
// asked of the server, what it answers, and how a token and the address it may call are said in a line.

export interface ApiHook {
  url: string
  /** When it last took a message, since when it has not, and what it said then. */
  heard: string | null
  failing: string | null
  error: string | null
  /** Given up: nothing is sent there any more until somebody asks for it again. */
  ended: string | null
}
export interface ApiToken { id: string; name: string; change: boolean; made: string; used: string | null; hook: ApiHook | null }

export type ApiAsk =
  | { do: 'list' }
  | { do: 'make'; name: string; change: boolean }
  | { do: 'end'; id: string }
  | { do: 'hook'; id: string; url: string }
  | { do: 'unhook' | 'again'; id: string }
export interface ApiAnswer {
  /** Where the API is, without an ending slash: https://.../v1. */
  at: string
  tokens: ApiToken[]
  /** One made just now, or the secret of an address set just now: said once and never again. */
  token?: string
  secret?: string
  /** What that address said as it was asked whether it hears: null is a yes. */
  answered?: string | null
}
export type ApiSaid = ApiAnswer | { error: string }

export const NAME_MAX = 40
export const TOKENS_MOST = 20
/** What a token may be used as, for a screen to copy. */
export const curlFor = (at: string, token: string): string => `curl "${at}/tasks" -H "Authorization: Bearer ${token}"`
/** What setting an address comes to, for both screens. */
export const HOOK_SAYS = 'It hears of a task added, cleared, thrown away or given another title, ledger or day: those and nothing else of it. What this token does itself is not told.'
export const API_GUIDE = 'https://github.com/shane1595042264/mayorly-app/blob/main/docs/api.md'

export function apiRequest(ask: ApiAsk): { path: string; method: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: string } {
  if (ask.do === 'list') return { path: '/api/tokens', method: 'GET' }
  if (ask.do === 'make') return { path: '/api/tokens', method: 'POST', body: JSON.stringify({ name: ask.name, change: ask.change }) }
  const path = `/api/tokens/${encodeURIComponent(ask.id)}`
  if (ask.do === 'end') return { path, method: 'DELETE' }
  if (ask.do === 'hook') return { path: `${path}/hook`, method: 'PUT', body: JSON.stringify({ url: ask.url }) }
  return ask.do === 'again' ? { path: `${path}/hook/again`, method: 'POST' } : { path: `${path}/hook`, method: 'DELETE' }
}

/** The server's answer as a screen goes by it, or why not in a sentence. */
export function apiSaid(status: number, raw: unknown): ApiSaid {
  const x = raw as (Partial<ApiAnswer> & { error?: unknown }) | null
  if (status >= 200 && status < 300 && Array.isArray(x?.tokens) && typeof x.at === 'string') return x as ApiAnswer
  return { error: typeof x?.error === 'string' && status >= 400 && status < 500 ? x.error : `The server answered ${status}. Try again in a moment.` }
}

const ago = (at: string, now: number) => agoLabel(Date.parse(at), now)
/** "Read and change, used 3h ago". */
export const tokenSays = (t: ApiToken, now: number): string => `${t.change ? 'Read and change' : 'Read only'}, ${t.used ? `used ${ago(t.used, now)}` : 'not used yet'}`
/** How the address a token calls is doing; `wrong` is what somebody should look at. */
export function hookSays(h: ApiHook, now: number): { text: string; wrong: boolean } {
  if (h.ended) return { text: `Given up ${ago(h.ended, now)}, after a day without a yes. ${h.error ?? ''}`.trim(), wrong: true }
  if (h.failing) return { text: `First refused ${ago(h.failing, now)}, and tried again since. ${h.error ?? ''}`.trim(), wrong: true }
  return { text: h.heard ? `Last took one ${ago(h.heard, now)}` : 'Nothing sent yet', wrong: false }
}

/** What came of trying an address again. */
export const againSays = (answered: string | null | undefined): string => (answered ? `Tried just now. ${answered}` : 'It answered. What changes from now on goes there.')

/** A made-up account's, for a page with no server behind it (?demo). */
export function playedApi(now: () => number = Date.now) {
  const at = 'https://api.mayorly.example/v1'
  const iso = (min: number) => new Date(now() - min * 60_000).toISOString()
  let n = 0
  let tokens: ApiToken[] = [
    { id: 'a', name: 'Kitchen shortcut', change: true, made: iso(50_000), used: iso(12), hook: null },
    { id: 'b', name: 'Status board', change: false, made: iso(9_000), used: iso(3), hook: { url: 'https://board.example.com/mayorly', heard: iso(40), failing: null, error: null, ended: null } },
    { id: 'c', name: 'Old script', change: true, made: iso(90_000), used: iso(20_000), hook: { url: 'https://old.example.com/in', heard: iso(20_000), failing: iso(4_000), error: 'It answered 404.', ended: iso(2_500) } },
  ]
  const hook = (id: string, h: ApiHook | null) => void (tokens = tokens.map((t) => (t.id === id ? { ...t, hook: h } : t)))
  return async (ask: ApiAsk): Promise<ApiSaid> => {
    const extra: Partial<ApiAnswer> = {}
    if (ask.do === 'make') {
      tokens = [{ id: `new${++n}`, name: ask.name, change: ask.change, made: iso(0), used: null, hook: null }, ...tokens]
      extra.token = `may_made-up-token-${n}-that-opens-nothing`
    } else if (ask.do === 'end') tokens = tokens.filter((t) => t.id !== ask.id)
    else if (ask.do === 'unhook') hook(ask.id, null)
    else if (ask.do === 'hook') {
      if (!/^https:\/\/[^/]+\.[^/]+/.test(ask.url)) return { error: 'It has to begin with https://, so that nobody on the way can read it.' }
      hook(ask.id, { url: ask.url, heard: null, failing: null, error: null, ended: null })
      Object.assign(extra, { secret: 'mhs_made-up-secret-that-signs-nothing', answered: null })
    } else if (ask.do === 'again') {
      const h = tokens.find((t) => t.id === ask.id)?.hook
      if (h) hook(ask.id, { ...h, failing: null, error: null, ended: null })
      extra.answered = 'It answered 404.'
    }
    return { at, tokens, ...extra }
  }
}
