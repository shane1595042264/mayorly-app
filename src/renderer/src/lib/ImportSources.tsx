import { useEffect, useState } from 'react'
import { APPS, suggestions, together, type Online, type Platform, type Source } from '../../../shared/import/apps'
import { ticket, type Connection } from '../../../shared/import/claim'
import type { ImportFile } from '../../../shared/import'
import '../styles/sources.css'

interface Props {
  phone?: boolean
  /** Where to offer another way in after an unsuccessful read. */
  initial?: Source
  device: { platform: string; ids: string[] }
  connection: Connection
  /** The deck can disappear while the browser is open, so the caller owns the sign-in. */
  sign: (app: Source, pass: Awaited<ReturnType<typeof ticket>>) => void
  local: (apps: Source[]) => void
  files: (picked: ImportFile[]) => void
  choose: () => void
  /** Present in the welcome, which can also go straight to choosing ledgers. */
  fresh?: () => void
  open: (url: string) => void
}
const nameOf = (a: Source) => a.id === 'reminders' ? 'Reminders' : a.name

export function Waiting({ cancel }: { cancel: () => void }) {
  return <div className="move-line">
    <span role="status">Waiting for sign-in in your browser</span>
    <button autoFocus className="btn" onClick={cancel}>Cancel</button>
  </div>
}

/** Every route leads to the same preview before anything is made. */
export function ImportSources({ device, phone, initial, connection, sign, local, files, choose, fresh, open }: Props) {
  const [selected, pick] = useState<Source | undefined>(initial)
  const [skip, setSkip] = useState<string[]>([])
  const [query, search] = useState('')
  const [text, setText] = useState('')
  const [enabled, setEnabled] = useState<Online[]>([])
  const [pass, setPass] = useState<Awaited<ReturnType<typeof ticket>>>()
  const [all, expand] = useState(false)
  const found = APPS.filter((a) => device.ids.includes(a.id))
  const readable = (a: Source) => found.includes(a) && (a.here.includes(device.platform as Platform) || (device.platform === 'ios' && a.id === 'reminders'))
  const here = found.filter(readable)
  const checked = here.filter((a) => !skip.includes(a.id))
  const installed = found.filter((a) => !readable(a))
  const others = suggestions(device, query, all)
  const where = device.platform === 'darwin' ? 'Mac' : device.platform === 'ios' ? 'iPhone' : 'computer'
  const primary = phone ? 'btn white' : 'btn primary'
  useEffect(() => {
    void connection.enabled().then(setEnabled).catch(() => {})
    void ticket().then(setPass).catch(() => {})
  }, [connection])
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
          <button autoFocus={!readable(selected) && !(selected.signIn && enabled.includes(selected.signIn) && pass)} className="btn ghost" onClick={() => pick(undefined)}>Back</button>
          <strong>{selected.name}</strong>
        </div>
        {selected.note && <p>{selected.note}</p>}
        {readable(selected) && <button autoFocus className={primary} onClick={() => local([selected])}>Import from {nameOf(selected)}</button>}
        {selected.signIn && enabled.includes(selected.signIn) && pass && <>
          <button autoFocus={!readable(selected)} className={readable(selected) ? 'btn' : primary} onClick={() => sign(selected, pass)}>Sign in to {selected.name}</button>
          <p>Mayorly reads your tasks through its server once. It forgets the sign-in.</p>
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
          {fresh && !phone && <button className="btn ghost" onClick={fresh}>Start fresh</button>}
        </div>
        {!query.trim() && installed.map((a, i) => <div className="move-line" key={a.id}>
          <strong>{a.name} · On this {where}</strong>
          <button className={!here.length && !i ? primary : 'btn'} onClick={() => pick(a)}>Import from {a.name}</button>
        </div>)}
        <input type="search" className="field" autoFocus={!phone} aria-label="Find an app" placeholder="Find an app" value={query} onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.repeat) return
            e.preventDefault()
            if (!query.trim() && checked.length) local(checked)
            else if (!query.trim() && installed[0]) pick(installed[0])
            else if (others[0]) pick(others[0])
          }} />
        <div className="move-apps">
          {others.map((a) => <button key={a.id} className="btn" onClick={() => pick(a)}>
            {a.name}{found.includes(a) && !readable(a) && ` · On this ${where}`}
          </button>)}
          {!others.length && <span>Try a file or paste your list.</span>}
        </div>
        {!query.trim() && !all && others.length < APPS.length - found.length &&
          <button className="btn ghost move-all" onClick={() => expand(true)}>All apps</button>}
      </>}
      <div className="move-or">Or bring a file or a list</div>
      {selected && page && <>
        <ol>{page.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <button className="btn" onClick={() => open(page.page)}>Open {selected.name}</button>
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
