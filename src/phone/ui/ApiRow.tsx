import { useEffect, useRef, useState } from 'react'
import { ArrowSquareOut, CaretDown, Check, Copy } from '@phosphor-icons/react'
import { openLink } from '../../renderer/src/lib/Linked'
import { useNow } from '../store'
import { againSays, API_GUIDE, apiRequest, apiSaid, curlFor, HOOK_SAYS, hookSays, NAME_MAX, playedApi, tokenSays, type ApiAnswer, type ApiAsk, type ApiSaid, type ApiToken } from '../../shared/api'
import { isEnter } from '../../shared/ime'
import { sessionToken, useAccount } from '../account'
import { refuse, tap } from '../feel'
import { API_URL, thisDevice, web } from '../platform'
import { signedInDemo } from '../signedin'
import { Seg, Sheet, useArm } from './parts'
import '../setup.css'
import '../api.css'

// The tokens of the API (server/src/api.ts, docs/api.md) on the phone and in a browser: made, shown once, ended, and the
// address one of them has called as the list changes. The words are src/shared/api.ts's, as on a computer.

const played = playedApi()
/** Asks the server as whoever is signed in here. */
async function ask(a: ApiAsk): Promise<ApiSaid> {
  if (signedInDemo) return played(a)
  const token = sessionToken()
  if (!token) return { error: `${web ? 'This browser' : 'This phone'} is signed out.` }
  const { path, ...how } = apiRequest(a)
  try {
    const res = await fetch(`${API_URL}${path}`, { ...how, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000) })
    if (res.status === 401) return { error: `The sign-in on ${thisDevice} has ended. Sign in again, under Account.` }
    return apiSaid(res.status, await res.json().catch(() => null))
  } catch {
    return { error: 'Mayorly could not be reached. Try again with a connection.' }
  }
}

/** What is shown once: a token as it is made, or the secret of an address. */
interface Once { what: 'token' | 'secret'; of: string; text: string; answered?: string | null }
/** It outlives the sheet, which one pull closes: until it was taken, for ten minutes at most, and in memory alone. */
let kept: { once: Once; whose: string; at: number } | null = null
const KEEP_MS = 10 * 60_000

export function ApiSheet({ onClose }: { onClose: () => void }) {
  const { account } = useAccount()
  const signed = !!account || signedInDemo
  const whose = account?.email ?? ''
  const now = useNow(30_000)
  const [has, setHas] = useState<ApiAnswer | null>(null)
  const [once, show] = useState<Once | null>(() => (kept && kept.whose === whose && Date.now() - kept.at < KEEP_MS ? kept.once : null))
  const [name, setName] = useState('')
  const [may, setMay] = useState<'read' | 'change'>('change')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const top = useRef<HTMLDivElement>(null)
  const here = useRef(true)
  const setOnce = (x: Once | null) => {
    kept = x && { once: x, whose, at: Date.now() }
    show(x)
  }
  const run = async (a: ApiAsk): Promise<ApiAnswer | null> => {
    setBusy(true)
    const x = await ask(a)
    if (!here.current) return 'error' in x ? null : x
    setBusy(false)
    if ('error' in x) {
      if (a.do !== 'list') refuse()
      setError(x.error)
      return null
    }
    setError(null)
    setHas(x)
    return x
  }
  useEffect(() => {
    here.current = true
    if (signed) void run({ do: 'list' })
    return () => { here.current = false }
  }, [signed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (once) top.current?.scrollIntoView({ block: 'nearest' }) }, [once])
  const make = async () => {
    if (!name.trim() || busy) return refuse()
    tap()
    const x = await run({ do: 'make', name: name.trim(), change: may === 'change' })
    if (!x?.token) return
    setOnce({ what: 'token', of: name.trim(), text: x.token })
    setName('')
  }
  return (
    <Sheet title="API" onClose={onClose}>
      <p className="help setup-lead">Tokens with which a shortcut, Zapier, a script or a board of yours reads your list and changes it. Each has a name, and ends when you say so.</p>
      {!signed ? <p className="empty">They are your account's. Sign in first, under Account in Settings.</p> : (
        <>
          <div ref={top}>{once && <ShownOnce once={once} at={has?.at} done={() => setOnce(null)} />}</div>
          {!has && !error && <p className="help" role="status">Asking the server</p>}
          {!!has?.tokens.length && (
            <div className="list">
              {has.tokens.map((t) => (
                <Token key={t.id} t={t} now={now} busy={busy} open={open === t.id} turn={() => { tap(); setOpen(open === t.id ? null : t.id) }} run={run} told={(text, answered) => setOnce({ what: 'secret', of: t.name, text, answered })} />
              ))}
            </div>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          {error && !has && <button type="button" className="btn setup-new" disabled={busy} onClick={() => { tap(); void run({ do: 'list' }) }}>Ask again</button>}
          {has && (
            <>
              <h3 className="section-title">A new one</h3>
              <label className="label" htmlFor="api-name" style={{ paddingTop: 0 }}>Its name</label>
              <input id="api-name" className="field" value={name} maxLength={NAME_MAX} placeholder="Kitchen shortcut" enterKeyHint="done" autoComplete="off" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void make() } }} />
              <span className="label">It may</span>
              <Seg label="What it may" options={[['change', 'Read and change'], ['read', 'Read only']]} value={may} onChange={(v) => { tap(); setMay(v) }} />
              <button type="button" className="btn white setup-new" disabled={busy || !name.trim()} onClick={() => void make()}>Make a token</button>
              <p className="help api-foot">Whoever has a token can do what it may, so treat it like a password. Sign out everywhere ends all of them.</p>
              <button type="button" className="btn setup-new" onClick={() => { tap(); openLink(API_GUIDE) }}><ArrowSquareOut size={18} />How to use it</button>
            </>
          )}
        </>
      )}
    </Sheet>
  )
}

function ShownOnce({ once, at, done }: { once: Once; at?: string; done: () => void }) {
  const [copied, setCopied] = useState<'it' | 'line' | null>(null)
  const [no, setNo] = useState(false)
  const box = useRef<HTMLParagraphElement>(null)
  const copy = (what: 'it' | 'line', text: string) => {
    tap()
    navigator.clipboard.writeText(text).then(() => { setCopied(what); setNo(false) }, () => {
      // Then it is marked, for a hand to copy.
      refuse()
      setNo(true)
      if (box.current) getSelection()?.selectAllChildren(box.current)
    })
  }
  return (
    <section className="api-once" aria-label={once.what === 'token' ? `The token ${once.of}` : `The secret of ${once.of}`}>
      <p className="help">{once.what === 'token' ? 'Copy it now. It is shown this once; Mayorly does not keep it.' : 'Each call to your address is signed with this, so that you know it is Mayorly. It is shown this once.'}</p>
      <p ref={box} className="setup-url api-url">{once.text}</p>
      {no && <p className="help">It could not be copied by itself. It is marked: hold it and pick Copy.</p>}
      {once.what === 'secret' && <p className={once.answered ? 'error' : 'help'}>{once.answered ? `The address was called to try it. ${once.answered}` : 'The address was called to try it, and it answered.'}</p>}
      <div className="setup-acts">
        <button type="button" className="btn white" onClick={() => copy('it', once.text)}>{copied === 'it' ? <Check size={18} /> : <Copy size={18} />}{copied === 'it' ? 'Copied' : 'Copy it'}</button>
        {once.what === 'token' && at && <button type="button" className="btn" onClick={() => copy('line', curlFor(at, once.text))}>{copied === 'line' ? 'Copied' : 'Copy a line to try'}</button>}
        <button type="button" className="btn" onClick={() => { tap(); done() }}>I have it</button>
      </div>
      <span className="sr-only" role="status">{copied ? 'Copied' : ''}</span>
    </section>
  )
}

/** One token: how it stands, and opened, the address it has called and its end. */
function Token({ t, now, busy, open, turn, run, told }: { t: ApiToken; now: number; busy: boolean; open: boolean; turn: () => void; run: (a: ApiAsk) => Promise<ApiAnswer | null>; told: (secret: string, answered: string | null) => void }) {
  const [url, setUrl] = useState(t.hook?.url ?? '')
  const [heard, setHeard] = useState<string | null>(null)
  const [ending, end, notEnd] = useArm()
  const said = t.hook && hookSays(t.hook, now)
  const set = async () => {
    if (!url.trim() || busy) return refuse()
    tap()
    const x = await run({ do: 'hook', id: t.id, url: url.trim() })
    if (x?.secret) told(x.secret, x.answered ?? null)
  }
  const again = async () => {
    tap()
    const x = await run({ do: 'again', id: t.id })
    if (x) setHeard(againSays(x.answered))
  }
  return (
    <div className="api-token">
      <button type="button" className="setup-open" aria-expanded={open} onClick={turn}>
        <span className="row-main">
          <span className="row-title">{t.name}</span>
          <span className="row-sub">{tokenSays(t, now)}</span>
          {said && !open && <span className={`row-sub ${said.wrong ? 'is-wrong' : ''}`}>{new URL(t.hook!.url).hostname}: {said.text}</span>}
        </span>
        <CaretDown className="api-caret" size={16} aria-hidden />
      </button>
      {open && (
        <div className="api-more">
          <label className="label" htmlFor={`api-${t.id}`}>An address of yours that is called when your list changes</label>
          <input id={`api-${t.id}`} className="field" type="url" inputMode="url" value={url} placeholder="https://" enterKeyHint="done" autoComplete="off" autoCapitalize="none" autoCorrect="off" onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void set() } }} />
          <p className="help">{HOOK_SAYS}</p>
          {said && <p className={said.wrong ? 'error' : 'help'}>{said.text}</p>}
          {heard && <p className="help" role="status">{heard}</p>}
          <div className="setup-acts">
            <button type="button" className="btn" disabled={busy || !url.trim()} onClick={() => void set()}>{busy ? 'Calling it' : url.trim() === t.hook?.url ? 'New secret' : 'Set the address'}</button>
            {said?.wrong && <button type="button" className="btn" disabled={busy} onClick={() => void again()}>Try again</button>}
            {t.hook && <button type="button" className="btn" disabled={busy} onClick={() => { tap(); setUrl(''); void run({ do: 'unhook', id: t.id }) }}>Take it off</button>}
            <button type="button" className="btn danger" disabled={busy} data-armed={ending || undefined} onBlur={notEnd} onClick={() => { if (end()) void run({ do: 'end', id: t.id }) }}>{ending ? 'Tap again: it ends' : 'End this token'}</button>
          </div>
        </div>
      )}
    </div>
  )
}
