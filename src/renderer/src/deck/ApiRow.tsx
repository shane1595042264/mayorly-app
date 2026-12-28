import { useEffect, useRef, useState } from 'react'
import { againSays, API_GUIDE, curlFor, HOOK_SAYS, hookSays, NAME_MAX, tokenSays, type ApiAnswer, type ApiAsk, type ApiToken } from '../../../shared/api'
import { isEnter } from '../../../shared/ime'
import { bridge } from '../bridge'
import { say } from '../lib/a11y'
import { openLink } from '../lib/Linked'
import { draftOf, keepDraft, useDraft } from '../lib/useDraft'
import { useAccount, useNow } from '../store'
import { Row, Seg } from './SettingsParts'
import '../styles/api.css'

// The tokens of the API (server/src/api.ts, docs/api.md): made with a name and for reading alone or for changing too,
// shown once, listed with when each was last used, ended; and the address a token may have called as the list changes.

/** Something that is shown once: a token as it is made, or the secret of an address. */
interface Once { what: 'token' | 'secret'; of: string; text: string; answered?: string | null }

export function ApiRow() {
  const account = useAccount()
  const now = useNow(30_000)
  const [has, setHas] = useState<ApiAnswer | null>(null)
  // The deck closes as another app is looked at, which is where a token goes: opened again within the hour, it is still here.
  const slot = `api-once:${account?.email ?? ''}`
  const [once, show] = useState<Once | null>(() => draftOf<Once>(slot))
  const setOnce = (x: Once | null) => { keepDraft(slot, x); show(x) }
  const [name, setName] = useDraft('api-name')
  const [may, setMay] = useState<'read' | 'change'>('change')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The token whose address is open, and the one whose End was pressed once. */
  const [open, setOpen] = useState<string | null>(null)
  const [sure, setSure] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  const wide = useRef<HTMLInputElement>(null)
  useEffect(() => {
    setHas(null)
    show(draftOf<Once>(slot))
    if (!account) return
    let on = true
    void bridge.api({ do: 'list' }).then((x) => on && ('error' in x ? setError(x.error) : setHas(x)))
    return () => void (on = false)
  }, [account, slot])
  // What is there once is there to be copied, so the hands are on it.
  const fresh = useRef(false)
  useEffect(() => { if (once && fresh.current) wide.current?.focus() }, [once])
  if (!account) return null

  const run = async (ask: ApiAsk): Promise<ApiAnswer | null> => {
    setBusy(true)
    const x = await bridge.api(ask)
    setBusy(false)
    setSure(null)
    if ('error' in x) {
      setError(x.error)
      say(x.error)
      return null
    }
    setError(null)
    setHas(x)
    return x
  }
  const make = async () => {
    if (!name.trim() || busy) return
    const x = await run({ do: 'make', name: name.trim(), change: may === 'change' })
    if (!x?.token) return
    fresh.current = true
    setOnce({ what: 'token', of: name.trim(), text: x.token })
    setName('')
  }
  const end = async (t: ApiToken) => {
    if (sure !== t.id) return setSure(t.id)
    if (await run({ do: 'end', id: t.id })) say(`${t.name} is ended`)
  }
  const copy = (what: string, text: string) => void navigator.clipboard.writeText(text).then(() => {
    setCopied(what)
    say('Copied')
    setTimeout(() => setCopied((c) => (c === what ? '' : c)), 1500)
  }, () => setError('It could not be copied. Take it out of the box by hand.'))

  return (
    <Row
      title="API"
      desc="Tokens with which a shortcut, Zapier, a script or a board of yours reads your list and changes it. Each has a name, and ends when you say so."
      setting="api, token, developer, rest, json, script, zapier, n8n, make, shortcuts, webhook, curl, automation, integration, key"
    >
      {has && has.tokens.length > 0 && (
        <ul className="api-list" aria-label="Tokens">
          {has.tokens.map((t) => {
            const hook = t.hook && hookSays(t.hook, now)
            return (
              <li key={t.id}>
                <div className="api-token">
                  <span className="api-name">
                    <b>{t.name}</b>
                    <span className="field-help">{tokenSays(t, now)}</span>
                    {t.hook && hook && open !== t.id && <span className={hook.wrong ? 'field-error' : 'field-help'}>{new URL(t.hook.url).hostname}: {hook.text}</span>}
                  </span>
                  <button type="button" className="btn small ghost" aria-expanded={open === t.id} title="An address of yours that is called when your list changes" onClick={() => setOpen(open === t.id ? null : t.id)}>{t.hook ? 'Address' : 'Call an address'}</button>
                  <button type="button" className={`btn small ${sure === t.id ? 'warn' : 'ghost'}`} disabled={busy} onClick={() => void end(t)} onBlur={() => setSure(null)}>{sure === t.id ? 'Confirm: end it' : 'End'}</button>
                </div>
                {open === t.id && <Hook t={t} now={now} busy={busy} run={run} told={(text, answered) => { fresh.current = true; setOnce({ what: 'secret', of: t.name, text, answered }) }} />}
              </li>
            )
          })}
        </ul>
      )}

      {once && (
        <div className="api-once" role="group" aria-label={once.what === 'token' ? 'The new token' : 'The new secret'}>
          <p><b>{once.what === 'token' ? 'Copy it now.' : 'Its secret.'}</b> {once.what === 'token' ? 'It is shown this once; Mayorly does not keep it.' : 'Each call is signed with it, so that you know it is Mayorly. It is shown this once.'}</p>
          <input ref={wide} className="mono" value={once.text} readOnly aria-label={once.what === 'token' ? `The token ${once.of}` : `The secret of ${once.of}`} onFocus={(e) => e.currentTarget.select()} spellCheck={false} />
          {once.what === 'secret' && <p className={once.answered ? 'field-error' : 'field-help'}>{once.answered ? `The address was called to try it. ${once.answered}` : 'The address was called to try it, and it answered.'}</p>}
          <div className="form-actions">
            <button type="button" className="btn primary" onClick={() => copy('once', once.text)}>{copied === 'once' ? 'Copied' : `Copy the ${once.what}`}</button>
            {once.what === 'token' && has && <button type="button" className="btn ghost" onClick={() => copy('line', curlFor(has.at, once.text))}>{copied === 'line' ? 'Copied' : 'Copy a line for a terminal'}</button>}
            <button type="button" className="btn ghost" onClick={() => setOnce(null)}>I have it</button>
          </div>
        </div>
      )}

      <div className="api-new">
        <label className="field grow">
          <span className="field-label caps">A name for a new one</span>
          <input value={name} maxLength={NAME_MAX} placeholder="Kitchen shortcut" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void make() } }} spellCheck={false} />
        </label>
        <Seg label="It may" value={may} options={[{ id: 'change', label: 'Read and change' }, { id: 'read', label: 'Read only' }]} onChange={setMay} />
      </div>
      <div className="form-actions">
        <button type="button" className="btn" disabled={busy || !name.trim()} onClick={() => void make()}>Make a token</button>
        <button type="button" className="btn ghost" onClick={() => openLink(API_GUIDE)}>How to use it</button>
      </div>
      {error && <span className="field-help field-error" role="alert">{error}</span>}
      <p className="field-help">Whoever has a token can do what it may, so treat it like a password. Sign out everywhere ends all of them.</p>
    </Row>
  )
}

/** The address one token calls: set, changed, tried again once it was given up, and taken off. */
function Hook({ t, now, busy, run, told }: { t: ApiToken; now: number; busy: boolean; run: (a: ApiAsk) => Promise<ApiAnswer | null>; told: (secret: string, answered: string | null) => void }) {
  const [url, setUrl] = useState(t.hook?.url ?? '')
  const [heard, setHeard] = useState<string | null>(null)
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => box.current?.focus(), [])
  const said = t.hook && hookSays(t.hook, now)
  const set = async () => {
    if (!url.trim() || busy) return
    setHeard(null)
    const x = await run({ do: 'hook', id: t.id, url: url.trim() })
    if (x?.secret) told(x.secret, x.answered ?? null)
  }
  const again = async () => {
    const x = await run({ do: 'again', id: t.id })
    if (x) setHeard(againSays(x.answered))
  }
  const same = url.trim() === t.hook?.url
  return (
    <div className="api-hook">
      <label className="field grow">
        <span className="field-label caps">The address that is called</span>
        <input ref={box} value={url} placeholder="https://" onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void set() } }} spellCheck={false} />
      </label>
      <p className="field-help">{HOOK_SAYS}</p>
      {said && <p className={said.wrong ? 'field-error' : 'field-help'}>{said.text}</p>}
      {heard && <p className="field-help" role="status">{heard}</p>}
      <div className="form-actions">
        <button type="button" className="btn small" disabled={busy || !url.trim()} onClick={() => void set()}>{busy ? 'Calling it' : same ? 'New secret' : 'Set'}</button>
        {said?.wrong && <button type="button" className="btn small ghost" disabled={busy} onClick={() => void again()}>Try again</button>}
        {t.hook && <button type="button" className="btn small ghost" disabled={busy} onClick={() => { setUrl(''); void run({ do: 'unhook', id: t.id }) }}>Take it off</button>}
      </div>
    </div>
  )
}
