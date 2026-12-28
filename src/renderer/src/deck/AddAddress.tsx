import { useEffect, useState } from 'react'
import { WAYS, type AddOp } from '../../../shared/adding'
import { bridge } from '../bridge'
import { useAccount } from '../store'
import { Row } from './SettingsParts'

// The account's own address that adds a task (server/src/door.ts): made, copied, made anew and stopped, with what to
// paste where for whatever is to call it (shared/adding.ts).

export function AddAddress() {
  const account = useAccount()
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  useEffect(() => {
    setUrl(null)
    if (!account) return
    let on = true
    void bridge.addAddress('get').then((u) => on && setUrl(u)).catch(() => {})
    return () => void (on = false)
  }, [account])
  if (!account) return null
  const run = async (op: AddOp) => {
    setBusy(true)
    setError(null)
    try {
      setUrl(await bridge.addAddress(op))
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error(?: invoking remote method '[^']*')?: (?:Error: )?/, '') : String(e))
    } finally {
      setBusy(false)
    }
  }
  const copy = (what: string, text: string) => void navigator.clipboard.writeText(text).then(() => {
    setCopied(what)
    setTimeout(() => setCopied((c) => (c === what ? '' : c)), 1500)
  })
  return (
    <Row
      title="Add from anywhere"
      desc="A web address of your own that adds a task, for a shortcut, a mail label, a form or a script. It can add and nothing else."
      setting="add from anywhere, email to task, mail, gmail, api, webhook, zapier, ifttt, shortcuts, form, script, curl, integration, automation, address"
    >
      {url ? (
        <>
          <div className="form-row">
            <label className="field grow"><span className="field-label caps">Address</span><input value={url} readOnly onFocus={(e) => e.currentTarget.select()} spellCheck={false} /></label>
          </div>
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => copy('address', url)}>{copied === 'address' ? 'Copied' : 'Copy address'}</button>
            <button type="button" className="btn ghost" disabled={busy} title="The old address stops working at once" onClick={() => void run('rotate')}>New address</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void run('drop')}>Stop it</button>
          </div>
          {WAYS.map((w) => (
            <details className="add-way" key={w.id}>
              <summary>{w.title}</summary>
              <ol>{w.steps.map((t) => <li key={t}>{t}</li>)}</ol>
              {w.copy && <button type="button" className="btn ghost" onClick={() => copy(w.id, w.copy!.text(url))}>{copied === w.id ? 'Copied' : w.copy.label}</button>}
            </details>
          ))}
          <p className="field-help">Whoever has the address can add to your list, so keep it to yourself. New address ends the old one at once, and so does Sign out everywhere.</p>
        </>
      ) : (
        <div className="form-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => void run('create')}>{busy ? 'Making' : 'Make an address'}</button>
        </div>
      )}
      {error && <span className="field-help field-error" role="alert">{error}</span>}
    </Row>
  )
}
