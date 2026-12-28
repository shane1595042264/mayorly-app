import { useEffect, useRef, useState } from 'react'
import { ArrowSquareOut, Check, Copy } from '@phosphor-icons/react'
import { openLink } from '../../renderer/src/lib/Linked'
import { aboutConnector, ASK_THEM, ASSISTANTS, connectorAt } from '../../shared/connector'
import { useAccount } from '../account'
import { refuse, tap } from '../feel'
import { feed, TAKES_IT, type FeedOp } from '../outside'
import { API_URL } from '../platform'
import { signedInDemo } from '../signedin'
import { Sheet, useArm } from './parts'
import '../setup.css'

// What reads and works Mayorly from outside it: the plan as an address any calendar takes, and the address with which
// Claude or ChatGPT gets in. Both are the account's, so there has to be one.

/** An address to take along: too long to read or type, so it is there to be copied, and to be seen whole. */
function Address({ label, url }: { label: string; url: string }) {
  const [said, setSaid] = useState<'copied' | 'no' | null>(null)
  const box = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (said !== 'copied') return
    const t = setTimeout(() => setSaid(null), 2000)
    return () => clearTimeout(t)
  }, [said])
  const copy = () => {
    tap()
    navigator.clipboard.writeText(url).then(() => setSaid('copied'), () => {
      // Then it is marked, for a hand to copy.
      refuse()
      setSaid('no')
      if (box.current) getSelection()?.selectAllChildren(box.current)
    })
  }
  return (
    <div className="setup-address">
      <span className="label">{label}</span>
      <p ref={box} className="setup-url">{url}</p>
      <button type="button" className="btn white" onClick={copy}>{said === 'copied' ? <Check size={18} /> : <Copy size={18} />}{said === 'copied' ? 'Copied' : 'Copy the address'}</button>
      <span className="sr-only" role="status">{said === 'copied' ? 'Copied' : ''}</span>
      {said === 'no' && <p className="help">It could not be copied by itself. It is marked: hold it and pick Copy.</p>}
    </div>
  )
}

const NoAccount = ({ what }: { what: string }) => <p className="empty">{what} Sign in first, under Account in Settings.</p>

export function OtherCalendar({ onClose }: { onClose: () => void }) {
  const { account } = useAccount()
  const signed = !!account || signedInDemo
  /** Undefined until the server has said whether there is one. */
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState<FeedOp | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [renew, sureRenew, notRenew] = useArm()
  const [stop, sureStop, notStop] = useArm()
  const here = useRef(true)
  useEffect(() => () => { here.current = false }, [])
  const run = async (op: FeedOp) => {
    setBusy(op)
    setError(null)
    try {
      const at = await feed(op)
      if (here.current) setUrl(at)
    } catch (err) {
      if (op !== 'get') refuse()
      if (here.current) setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (here.current) setBusy(null)
      notRenew()
      notStop()
    }
  }
  useEffect(() => { if (signed) void run('get') }, [signed]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet title="Your plan in another calendar" label="Your plan elsewhere" onClose={onClose}>
      <p className="help setup-lead">An address any calendar can subscribe to: what is planned, the events made here, and each task at the moment it is due.</p>
      {!signed ? <NoAccount what="The address is your account's." /> : (
        <>
          {url && <Address label="Its address" url={url} />}
          {url === undefined && !error && <p className="help" role="status">Asking the server</p>}
          {url === null && <button type="button" className="btn white setup-new" style={{ marginTop: 0 }} disabled={!!busy} onClick={() => { tap(); void run('create') }}>{busy === 'create' ? 'Making it' : 'Make an address'}</button>}
          {error && <p className="error" role="alert">{error}</p>}
          {error && url === undefined && <button type="button" className="btn setup-new" disabled={!!busy} onClick={() => { tap(); void run('get') }}>Ask again</button>}
          {url && (
            <>
              <h3 className="section-title">Where it goes</h3>
              <dl className="setup-how">{TAKES_IT.map((x) => <div key={x.name}><dt>{x.name}</dt><dd>{x.how}</dd></div>)}</dl>
              <p className="help">Each calendar reads it on its own clock, Google's often hours apart. The plan here is always the newest.</p>
              <h3 className="section-title">Who has it</h3>
              <p className="help setup-lead">Anyone with the address can read your plan. If it got to somebody it should not, make a new one: the old one stops working at once.</p>
              <div className="setup-acts">
                <button type="button" className="btn" disabled={!!busy} data-armed={renew || undefined} onBlur={notRenew} onClick={() => { if (sureRenew()) void run('rotate') }}>{busy === 'rotate' ? 'Making it' : renew ? 'Tap again: the old one ends' : 'New address'}</button>
                <button type="button" className="btn danger" disabled={!!busy} data-armed={stop || undefined} onBlur={notStop} onClick={() => { if (sureStop()) void run('drop') }}>{busy === 'drop' ? 'Stopping' : stop ? 'Tap again to stop' : 'Stop sharing'}</button>
              </div>
            </>
          )}
        </>
      )}
    </Sheet>
  )
}

export function Assistants({ onClose }: { onClose: () => void }) {
  const { account } = useAccount()
  return (
    <Sheet title="Claude and ChatGPT" onClose={onClose}>
      <p className="help setup-lead">Connected once, an assistant sees your list and changes it when you ask: tasks, the timer, the calendar, chores, settings. What it did shows here within a moment.</p>
      <Address label="The address they ask for" url={connectorAt(API_URL)} />
      {ASSISTANTS.map((a) => (
        <section key={a.name}>
          <h3 className="section-title">In {a.name}</h3>
          <ol className="setup-steps">{a.steps.map((x) => <li key={x}>{x}</li>)}</ol>
          <p className="help">{a.note}</p>
        </section>
      ))}
      <h3 className="section-title">Then say, for example</h3>
      <ul className="setup-says">{ASK_THEM.map((x) => <li key={x}>{x}</li>)}</ul>
      <p className="help">{account || signedInDemo ? 'Who is connected is under Account, Who is signed in, where you can end it.' : 'It works on the account you sign in with, so sign in here first, under Account in Settings.'}</p>
      <button type="button" className="btn setup-new" onClick={() => { tap(); openLink(aboutConnector(API_URL)) }}><ArrowSquareOut size={18} />All it can do</button>
    </Sheet>
  )
}
