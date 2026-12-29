import { useEffect, useRef, useState } from 'react'
import { APPS, together, type Online, type Platform, type Source } from '../../../shared/import/apps'
import { ticket, type Connection } from '../../../shared/import/claim'
import type { ImportFile } from '../../../shared/import'
import '../styles/sources.css'

interface Props {
  phone?: boolean
  initial?: Source
  device: { platform: string; ids: string[] }
  connection: Connection
  local: (apps: Source[]) => void
  files: (picked: ImportFile[]) => void
  choose: () => void
  fresh?: () => void
  open: (url: string) => void
}
const nameOf = (a: Source) => a.id === 'reminders' ? 'Reminders' : a.name

export function ImportSources({ device, phone, initial, connection, local, files, choose, fresh, open }: Props) {
  const [selected, select] = useState<Source | undefined>(initial)
  const [skip, setSkip] = useState<string[]>([])
  const [query, search] = useState('')
  const [text, setText] = useState('')
  const [enabled, setEnabled] = useState<Online[]>([])
  const [pass, setPass] = useState<Awaited<ReturnType<typeof ticket>>>()
  const [waiting, setWaiting] = useState(false)
  const [error, say] = useState('')
  const run = useRef(0)
  const found = APPS.filter((a) => device.ids.includes(a.id))
  const readable = (a: Source) => found.includes(a) && (a.here.includes(device.platform as Platform) || (device.platform === 'ios' && a.id === 'reminders'))
  const here = found.filter(readable)
  const checked = here.filter((a) => !skip.includes(a.id))
  const installed = found.filter((a) => !readable(a))
  const others = APPS.filter((a) => !found.includes(a) || !!query)
    .filter((a) => a.name.toLowerCase().includes(query.trim().toLowerCase()))
  const where = device.platform === 'darwin' ? 'Mac' : device.platform === 'ios' ? 'iPhone' : 'computer'
  const primary = phone ? 'btn white' : 'btn primary'
  const cancel = () => {
    run.current++
    setWaiting(false)
    say('')
    if (waiting) {
      setPass(undefined)
      void ticket().then(setPass).catch(() => {})
    }
  }
  useEffect(() => {
    void connection.enabled().then(setEnabled).catch(() => {})
    void ticket().then(setPass).catch(() => {})
    return () => { run.current++ }
  }, [connection])
  const sign = async (app: Source) => {
    if (!pass || !app.signIn) return
    const n = ++run.current
    setWaiting(true)
    say('')
    try {
      connection.start(app.signIn, pass.challenge)
      const end = Date.now() + 600000
      while (Date.now() < end) {
        await new Promise((done) => setTimeout(done, 1400))
        if (run.current !== n) return
        const text = await connection.claim(pass.verifier)
        if (run.current !== n) return
        if (text === null) continue
        const result = JSON.parse(text)
        if (result.error) say(result.error)
        else files([{ name: app.name, text }])
        return
      }
      say('That sign-in expired. Try again.')
    } catch {
      if (run.current === n) say('Mayorly could not finish signing in. Try again or choose a file.')
    } finally {
      if (run.current === n) {
        setWaiting(false)
        setPass(undefined)
        void ticket().then(setPass).catch(() => {})
      }
    }
  }
  const pick = (a: Source | undefined) => { cancel(); select(a) }
  const page = selected?.file
  return (
    <div className="move-sources" onPaste={(e) => {
      const list = e.clipboardData.getData('text/plain')
      if (list && !(e.target instanceof HTMLTextAreaElement) && (list.includes('\n') || !(e.target instanceof HTMLInputElement))) {
        e.preventDefault()
        files([{ name: '', text: list }])
      }
    }}>
      {selected ? <>
        <div className="move-line">
          <button autoFocus={!readable(selected) && !(selected.signIn && enabled.includes(selected.signIn) && pass)} className="btn ghost" onClick={() => pick(undefined)}>All apps</button>
          <strong>{selected.name}</strong>
        </div>
        {selected.note && <p>{selected.note}</p>}
        {readable(selected) && <button autoFocus className={primary} onClick={() => local([selected])}>Import from {nameOf(selected)}</button>}
        {waiting ? <div className="move-line">
          <span role="status">Waiting for sign-in in your browser.</span>
          <button autoFocus className="btn" onClick={cancel}>Cancel</button>
        </div> : selected.signIn && enabled.includes(selected.signIn) && pass && <>
          <button autoFocus={!readable(selected)} className={readable(selected) ? 'btn' : primary} onClick={() => void sign(selected)}>Sign in to {selected.name}</button>
          <p>Mayorly reads your tasks through its server once. It forgets the sign-in.</p>
        </>}
        {error && <p role="alert">{error}</p>}
        {page && <>
          <ol>{page.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <button className="btn" onClick={() => open(page.page)}>Open {selected.name}</button>
        </>}
      </> : <>
        {fresh && !!here.length && <strong>You have {together(here.map(nameOf))} on this {where}. Bring your tasks along?</strong>}
        {here.map((a) => <div className="move-line" key={a.id}>
          <label><input type="checkbox" checked={checked.includes(a)} onChange={(e) => setSkip(e.target.checked ? skip.filter((id) => id !== a.id) : [...skip, a.id])} /> {a.name}</label>
          <span>On this {where}</span>
          <button className="btn ghost" aria-label={`Other ways to import from ${a.name}`} onClick={() => pick(a)}>Other ways</button>
        </div>)}
        {here.map((a) => a.note && <p key={a.id}>{a.note}</p>)}
        <div className="move-line">
          {!!here.length && <button className={primary} disabled={!checked.length} onClick={() => local(checked)}>
            {checked.length ? 'Import from ' + together(checked.map(nameOf)) : 'Select an app'}
          </button>}
          {fresh && <button className="btn ghost" onClick={fresh}>Start fresh</button>}
        </div>
        {!query && installed.map((a, i) => <div className="move-line" key={a.id}>
          <strong>{a.name} · On this {where}</strong>
          <button className={!here.length && !i ? primary : 'btn'} onClick={() => pick(a)}>Import from {a.name}</button>
        </div>)}
        <input type="search" className="field" autoFocus={!phone} aria-label="Find an app" placeholder="Find an app" value={query} onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.repeat) return
            e.preventDefault()
            if (!query && checked.length) local(checked)
            else if (!query && installed[0]) pick(installed[0])
            else if (others[0]) pick(others[0])
          }} />
        <div className="move-apps">
          {others.map((a) => <button key={a.id} className="btn" onClick={() => pick(a)}>
            {a.name}{found.includes(a) && !readable(a) && ` · On this ${where}`}
          </button>)}
          {!others.length && <span>Try a file or paste your list.</span>}
        </div>
      </>}
      <div className="move-line">
        <button className="btn" onClick={choose}>Choose files</button>
        {!phone && <span>Or drop files here</span>}
      </div>
      <textarea className="field" aria-label="Paste a list" placeholder="Paste a list, one task per line" rows={2} value={text} onChange={(e) => setText(e.target.value)} />
      {text.trim() && <button className={primary} onClick={() => files([{ name: '', text }])}>Preview list</button>}
    </div>
  )
}
