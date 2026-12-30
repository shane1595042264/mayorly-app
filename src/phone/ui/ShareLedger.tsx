import { useEffect, useState, useSyncExternalStore } from 'react'
import { ArrowsClockwise, Check, Copy, Export, LinkBreak, LinkSimple, UserPlus, UsersThree } from '@phosphor-icons/react'
import { talkOn, type Entry, type Ledger } from '@core/index'
import { bySaid, SHARE_SAYS, type ShareAsk, type Shared } from '../../shared/share'
import { accountsAvailable, useAccount } from '../account'
import { refuse, tap } from '../feel'
import { Talk } from '../../renderer/src/lib/Talk'
import { canSend, send, shareDemo, shares } from '../share'
import { act } from '../store'
import { Seg, SettingRow, Sheet, Toggle, useArm } from './parts'
import '../share.css'

// Sharing a ledger from the phone or a browser: the sheet that makes the link, hands it on and ends it, the mark on a
// ledger that has one, and who added a task that did not come from here.

/** Whether there is a server to share by at all. */
export const canShare = accountsAvailable || shareDemo

function useShares(): Shared[] {
  const signedIn = !!useAccount().account || shareDemo
  const all = useSyncExternalStore(shares.on, shares.all)
  useEffect(() => { signedIn ? shares.look(Date.now()) : shares.forget() }, [signedIn])
  return signedIn ? all : []
}

/** On a ledger that others can open. */
export function SharedMark({ ledgerId, size = 15 }: { ledgerId: string; size?: number }) {
  const shared = useShares().some((x) => x.ledgerId === ledgerId)
  return shared ? <span className="shared-mark"><UsersThree size={size} weight="fill" aria-hidden /><span className="sr-only">, shared by a link</span></span> : null
}

/** On a task a guest added: by Sam. */
export function ByGuest({ e }: { e: Pick<Entry, 'by'> }) {
  const by = bySaid(e)
  return by ? <span className="by-guest"><UserPlus size={13} aria-hidden />{by}</span> : null
}

/** What was said about a task on its shared list, in its sheet. Not there for one nobody else can see. */
export function TalkOf({ e }: { e: Entry }) {
  const shared = useShares().some((x) => x.ledgerId === e.ledgerId)
  if (!shared && !talkOn(e, e.ledgerId).length) return null
  return (
    <>
      <h3 className="section-title">On the shared list</h3>
      <Talk e={e} button="btn" box="field" onSay={(text) => { tap(); act({ type: 'entry/say', id: e.id, text }) }} onUnsay={(x) => { tap(); act({ type: 'entry/unsay', id: e.id, sayId: x.id }) }} />
    </>
  )
}

export function ShareSheet({ ledger, onClose }: { ledger: Ledger; onClose: () => void }) {
  const signedIn = !!useAccount().account || shareDemo
  const shared = useShares().find((x) => x.ledgerId === ledger.id)
  const [edit, setEdit] = useState(true)
  const [notes, setNotes] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [told, setTold] = useState('')
  const [copied, setCopied] = useState(false)
  const [renewing, renew, notRenew] = useArm()
  const [stopping, stop, notStop] = useArm()

  const run = async (a: ShareAsk, done = '') => {
    setBusy(true)
    const why = await shares.run(a)
    setBusy(false)
    setError(why)
    setTold(why ? '' : done)
    notRenew()
    notStop()
    if (why) refuse()
  }
  /** A choice: at once where there is a link, else for the one to be made. */
  const choose = (to: { edit?: boolean; notes?: boolean }) => {
    if (shared) return void run({ do: 'set', ledgerId: ledger.id, edit: to.edit ?? shared.edit, notes: to.notes ?? shared.notes })
    if (to.edit !== undefined) setEdit(to.edit)
    if (to.notes !== undefined) setNotes(to.notes)
  }
  const copy = (url: string) => {
    tap()
    void navigator.clipboard.writeText(url).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    }, () => { refuse(); setError('It could not be copied. Hold the link above to take it.') })
  }
  const now = shared ?? { edit, notes }
  return (
    <Sheet title={`Share ${ledger.name}`} label="Share" onClose={onClose}>
      <p className="help share-says">{!signedIn ? SHARE_SAYS.signIn : shared ? SHARE_SAYS.after(ledger.name) : SHARE_SAYS.before(ledger.name)}</p>
      {signedIn && (
        <>
          {shared && <p className="share-url">{shared.url}</p>}
          {shared && (
            <div className="share-acts">
              {canSend() && <button type="button" className="btn white" onClick={() => { tap(); void send(ledger.name, shared.url).then((ok) => { if (!ok) copy(shared.url) }) }}><Export size={18} />Send the link</button>}
              <button type="button" className={`btn ${canSend() ? '' : 'white'}`} onClick={() => copy(shared.url)}>{copied ? <Check size={18} /> : <Copy size={18} />}{copied ? 'Copied' : 'Copy'}</button>
            </div>
          )}
          <span className="label">Others</span>
          <div className="share-seg"><Seg label="What others may do" options={[['edit', 'Can add and tick off'], ['look', 'Can look']]} value={now.edit ? 'edit' : 'look'} onChange={(v) => { if (!busy) { tap(); choose({ edit: v === 'edit' }) } }} /></div>
          <div className="list" style={{ marginTop: 12 }}>
            <SettingRow title="With notes" sub={SHARE_SAYS.notes}><Toggle on={now.notes} disabled={busy} onChange={(on) => choose({ notes: on })} label={SHARE_SAYS.notes} /></SettingRow>
          </div>
          {now.edit && <p className="help">{SHARE_SAYS.together}</p>}
          <p className={error ? 'error' : 'help'} role="status" style={{ margin: '12px 0' }}>{error ?? (copied ? 'Copied' : told)}</p>
          {shared ? (
            <div className="menu">
              <button type="button" disabled={busy} data-armed={renewing || undefined} onBlur={notRenew} onClick={() => { if (renew()) void run({ do: 'renew', ledgerId: ledger.id }, SHARE_SAYS.renewed) }}><ArrowsClockwise size={20} />{renewing ? 'Tap again: the old link ends' : 'New link'}</button>
              <button type="button" className="danger" disabled={busy} data-armed={stopping || undefined} onBlur={notStop} onClick={() => { if (stop()) void run({ do: 'stop', ledgerId: ledger.id }, SHARE_SAYS.stopped) }}><LinkBreak size={20} />{stopping ? 'Tap again: the link ends' : 'Stop sharing'}</button>
            </div>
          ) : (
            <button type="button" data-field="go" className="primary" disabled={busy} onClick={() => { tap(); void run({ do: 'set', ledgerId: ledger.id, edit, notes }) }}><LinkSimple size={20} />{busy ? 'Making it' : 'Make a link'}</button>
          )}
        </>
      )}
    </Sheet>
  )
}
