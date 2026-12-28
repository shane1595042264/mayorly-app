import { useEffect, useState } from 'react'
import { CaretDown, CaretUp } from '@phosphor-icons/react'
import type { SignedIn as List } from '../../shared/bridge'
import { tap } from '../feel'
import { endSession, readSignedIn, signedInRows, type SignedRow } from '../signedin'
import { useNow } from '../store'
import { useArm } from './parts'

/** Who is signed in to this account, asked for as it is opened, with a way to sign out any one but this phone, whose own is above. */
export function SignedIn() {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<List | null>(null)
  const [error, setError] = useState<string | null>(null)
  const now = useNow(60_000)
  const [asked, setAsked] = useState(0)
  useEffect(() => {
    if (!open) return
    let gone = false
    readSignedIn().then((x) => { if (!gone) { setList(x); setError(null) } }, (e: unknown) => { if (!gone) setError(e instanceof Error ? e.message : String(e)) })
    return () => { gone = true }
  }, [open, asked])
  const end = async (id: string) => {
    try {
      await endSession(id)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return
    }
    setAsked((n) => n + 1)
  }
  const rows = list && signedInRows(list, now)
  return (
    <>
      <button type="button" className="row" data-setting="Who is signed in, devices, sessions, sign out one device, lost phone, connected assistants" aria-expanded={open} onClick={() => { tap(); setOpen(!open) }}>
        <span className="row-main"><span className="row-title">Who is signed in</span><span className="row-sub wrap">Your devices and connected assistants</span></span>
        {open ? <CaretUp size={16} className="row-end" /> : <CaretDown size={16} className="row-end" />}
      </button>
      {open && !rows && !error && <div className="row"><span className="row-sub" role="status">Asking the server</span></div>}
      {open && rows?.map((r) => <OneOf key={r.id} r={r} end={() => end(r.id)} />)}
      {open && rows?.length === 0 && <div className="row"><span className="row-sub wrap">Nobody else yet. A device signed in with an older version shows up within about three weeks.</span></div>}
      {open && error && <div className="row"><span className="row-main error" role="alert" style={{ padding: 0 }}>{error}</span><button type="button" className="btn signed-out" onClick={() => { tap(); setAsked((n) => n + 1) }}>Again</button></div>}
    </>
  )
}

function OneOf({ r, end }: { r: SignedRow; end: () => Promise<void> }) {
  const [armed, yes, disarm] = useArm()
  const [busy, setBusy] = useState(false)
  const out = () => {
    if (!yes()) return
    setBusy(true)
    void end().finally(() => { setBusy(false); disarm() })
  }
  return (
    <div className="row signed-row">
      <span className="row-main"><span className="row-title">{r.name}</span><span className="row-sub wrap">{r.what}</span></span>
      {!r.here && <button type="button" className={`btn signed-out ${armed ? 'danger' : ''}`} data-armed={armed || undefined} disabled={busy} aria-label={armed ? `Tap again to sign out ${r.name}` : `Sign out ${r.name}`} onBlur={disarm} onClick={out}>{busy ? 'Signing out' : armed ? 'Tap again' : 'Sign out'}</button>}
    </div>
  )
}
