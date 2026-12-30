import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ChatCircleDots, Check, Copy, UserPlus, UsersThree, X } from '@phosphor-icons/react'
import { lastSaid, talkOn, type Entry, type Ledger } from '@core/index'
import { bySaid, shareBook, SHARE_SAYS, type ShareAsk, type Shared } from '../../../shared/share'
import { bridge } from '../bridge'
import { say, useDialog } from '../lib/a11y'
import { onShare, requestSettings, takeShare } from '../lib/deckTab'
import { lettered } from '../lib/letters'
import { Talk } from '../lib/Talk'
import { tip } from '../lib/tips'
import { dispatch, useAccount } from '../store'
import { ui9Frame } from './ui9'
import '../styles/share.css'

// A ledger shared with somebody else by a link (docs/sharing.md): the card that makes the link, hands it over and ends
// it, the mark on a ledger that has one, and who added a task that did not come from here.

const book = shareBook((a) => bridge.share(a))

/** The links there are, asked for as something that shows them comes up. */
function useShares(): Shared[] {
  const account = useAccount()
  const all = useSyncExternalStore(book.on, book.all)
  useEffect(() => { account ? book.look(Date.now()) : book.forget() }, [account])
  return account ? all : []
}
const useShared = (ledgerId: string): Shared | undefined => useShares().find((x) => x.ledgerId === ledgerId)

/** On a ledger that others can open, wherever it shows. */
export function SharedMark({ ledgerId, size = 12, words = false }: { ledgerId: string; size?: number; words?: boolean }) {
  const shared = useShared(ledgerId)
  if (!shared) return null
  const title = shared.edit ? 'Shared by a link: others can add and tick off' : 'Shared by a link: others can look'
  return <span className="shared-mark" role="img" aria-label={title} title={title}><UsersThree size={size} weight="fill" aria-hidden />{words && <span aria-hidden>Shared</span>}</span>
}

/** On a task a guest added: by Sam. And where the last word about it is somebody else's, that. */
export function ByChip({ e }: { e: Pick<Entry, 'by' | 'talk'> }) {
  const by = bySaid(e)
  const last = lastSaid(e)
  return (
    <>
      {by && <span className="row-fact is-by" title="Added by somebody you share this ledger with"><UserPlus size={12} aria-hidden /> {by}</span>}
      {last && <span className="row-fact is-by is-talk" title={`${last.by}: ${last.text}`}><ChatCircleDots size={12} weight="fill" aria-hidden /> <span>{last.by}: {last.text}</span></span>}
    </>
  )
}

/** What was said about a task on its shared list, in its sheet. Not there for one nobody else can see. */
export function TalkOf({ e }: { e: Entry }) {
  const shared = useShared(e.ledgerId ?? '')
  if (!shared && !talkOn(e, e.ledgerId).length) return null
  return (
    <div className="sheet-talk">
      <span className="field-label caps">On the shared list</span>
      <Talk e={e} button="btn" onSay={(text) => dispatch({ type: 'entry/say', id: e.id, text })} onUnsay={(x) => dispatch({ type: 'entry/unsay', id: e.id, sayId: x.id })} />
    </div>
  )
}

/** Share, on a ledger's page and in its form. Not there in a build with no server behind it. */
export function ShareButton({ ledger }: { ledger: Ledger }) {
  const [can, setCan] = useState(false)
  const [open, setOpen] = useState(false)
  const shared = useShared(ledger.id)
  useEffect(() => void bridge.accountsAvailable().then(setCan), [])
  // By its key, or out of the list of everything.
  useEffect(() => {
    const look = () => takeShare(ledger.id) && setOpen(true)
    look()
    return onShare(look)
  }, [ledger.id])
  if (!can) return null
  return (
    <>
      <button type="button" className="btn ghost share-btn" aria-haspopup="dialog" title={shared ? `Others can open ${ledger.name} by its link` : `Lets others see ${ledger.name} and help with it, by a link`} onClick={() => setOpen(true)} {...tip('shelf.share', `share ${ledger.name}`)}><UsersThree size={14} weight={shared ? 'fill' : 'regular'} aria-hidden /> {shared ? 'Shared' : 'Share'}</button>
      {open && <ShareCard ledger={ledger} close={() => setOpen(false)} />}
    </>
  )
}

function ShareCard({ ledger, close }: { ledger: Ledger; close: () => void }) {
  const account = useAccount()
  const shared = useShared(ledger.id)
  const [edit, setEdit] = useState(true)
  const [notes, setNotes] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [told, setTold] = useState('')
  const [copied, setCopied] = useState(false)
  /** The one of the two that end a link which was pressed once. */
  const [sure, setSure] = useState<'renew' | 'stop' | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const first = useRef<HTMLButtonElement>(null)
  useDialog(card)
  // Its keys are its own while it is up: the shelf and the list behind it hear none of them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation()
      if (e.key !== 'Escape') return
      e.preventDefault()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [close])
  // On what is most likely next: making the link, then copying it.
  const has = !!shared
  useEffect(() => first.current?.focus(), [has])

  const run = async (a: ShareAsk, done = '') => {
    setBusy(true)
    const why = await book.run(a)
    setBusy(false)
    setError(why)
    setSure(null)
    setTold(why ? '' : done)
    if (why || done) say(why ?? done)
  }
  /** A choice: at once where there is a link, else for the one to be made. */
  const choose = (to: { edit?: boolean; notes?: boolean }) => {
    if (shared) return void run({ do: 'set', ledgerId: ledger.id, edit: to.edit ?? shared.edit, notes: to.notes ?? shared.notes })
    if (to.edit !== undefined) setEdit(to.edit)
    if (to.notes !== undefined) setNotes(to.notes)
  }
  const copy = () => {
    if (!shared) return
    void navigator.clipboard.writeText(shared.url).then(() => {
      setCopied(true)
      say('Copied')
      setTimeout(() => setCopied(false), 1500)
    }, () => setError('It could not be copied. Take it out of the box by hand.'))
  }
  const end = (what: 'renew' | 'stop') => (sure === what ? void run({ do: what, ledgerId: ledger.id }, what === 'renew' ? SHARE_SAYS.renewed : SHARE_SAYS.stopped) : setSure(what))
  const now = shared ?? { edit, notes }
  const frame = ui9Frame('ui9.panel.wood', 2)

  return createPortal(
    <div ref={card} className="keymap-wrap" role="dialog" aria-modal="true" aria-label={`Share ${ledger.name}`} {...lettered(true)} tabIndex={-1} onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className={`whatsnew share ${frame ? 'is-framed' : ''}`} style={frame}>
        <header className="whatsnew-head">
          <UsersThree size={20} weight="fill" aria-hidden />
          <h2 className="keymap-title">Share {ledger.name}</h2>
          <button type="button" className="deck-close share-x" onClick={close} aria-label="Close"><X size={16} /></button>
        </header>
        {!account ? (
          <>
            <p className="share-says">{SHARE_SAYS.signIn}</p>
            <footer className="share-foot"><button ref={first} type="button" className="btn primary" onClick={() => { close(); requestSettings('account') }}>Open Settings</button></footer>
          </>
        ) : (
          <>
            <p className="share-says">{shared ? SHARE_SAYS.after(ledger.name) : SHARE_SAYS.before(ledger.name)}</p>
            {shared && (
              <div className="share-link">
                <input className="mono" value={shared.url} readOnly aria-label="The link" onFocus={(e) => e.currentTarget.select()} spellCheck={false} />
                <button ref={first} type="button" className="btn primary" onClick={copy}>{copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? 'Copied' : 'Copy'}</button>
              </div>
            )}
            <div className="share-choice">
              <div className="seg" role="radiogroup" aria-label="What others may do">
                {([[true, 'Can add and tick off'], [false, 'Can look']] as const).map(([v, says]) => (
                  <button key={says} type="button" role="radio" aria-checked={now.edit === v} className={now.edit === v ? 'on' : ''} disabled={busy} onClick={() => choose({ edit: v })}>{says}</button>
                ))}
              </div>
              <label className="check"><input type="checkbox" checked={now.notes} disabled={busy} onChange={(e) => choose({ notes: e.target.checked })} /><span className="check-box" aria-hidden /><span>{SHARE_SAYS.notes}</span></label>
            </div>
            {now.edit && <p className="field-help">{SHARE_SAYS.together}</p>}
            {error && <p className="field-help field-error">{error}</p>}
            {!error && told && <p className="field-help">{told}</p>}
            <footer className="share-foot">
              {shared ? (
                <>
                  <button type="button" className={`btn ${sure === 'renew' ? 'warn' : ''}`} disabled={busy} title={SHARE_SAYS.renew} onClick={() => end('renew')}>{sure === 'renew' ? 'Sure? The old one ends' : 'New link'}</button>
                  <button type="button" className={`btn ${sure === 'stop' ? 'warn' : ''}`} disabled={busy} title="The link ends at once" onClick={() => end('stop')}>{sure === 'stop' ? 'Sure? The link ends' : 'Stop sharing'}</button>
                </>
              ) : (
                <button ref={first} type="button" className="btn primary" disabled={busy} onClick={() => void run({ do: 'set', ledgerId: ledger.id, edit, notes })}>{busy ? 'Making it' : 'Make a link'}</button>
              )}
            </footer>
          </>
        )}
      </section>
    </div>,
    document.body,
  )
}
