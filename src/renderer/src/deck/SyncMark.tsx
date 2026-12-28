import { useEffect, useRef, useState } from 'react'
import { CloudCheck, CloudWarning } from '@phosphor-icons/react'
import { momentSaid, syncTrouble } from '../../../shared/synctrouble'
import { bridge } from '../bridge'
import { useSyncStatus } from '../store'
import { Pop } from './DueBox'

/**
 * The account's mark in the deck's head: there only while something stands between this computer and the account for long
 * enough to matter (shared/synctrouble.ts), and until the box it opens is closed, so that a try that worked says so.
 */
export function SyncMark() {
  const sync = useSyncStatus()
  const [open, setOpen] = useState(false)
  /** It was up as the press began: the press itself has closed it by the time the click comes. */
  const was = useRef(false)
  /** Asked for by hand, until something came of it. */
  const [trying, setTrying] = useState(false)
  useEffect(() => {
    if (!trying) return
    const over = setTimeout(() => setTrying(false), 8_000)
    return () => clearTimeout(over)
  }, [trying])
  const wrong = syncTrouble(sync, (at) => momentSaid(at, Date.now()))
  useEffect(() => { if (!wrong) setTrying(false) }, [wrong])
  if (!wrong && !open) return null
  const go = (id: string) => {
    setOpen(false)
    bridge.run(id)
  }
  return (
    <span className="sync-mark">
      <button
        type="button"
        className={`deck-feedback ${wrong ? 'is-wrong' : ''}`}
        aria-label={wrong ? `Your account: ${wrong.title}` : 'Your account'}
        aria-expanded={open}
        title={wrong?.title}
        onPointerDown={() => (was.current = open)}
        onClick={(e) => setOpen(e.detail === 0 ? !open : !was.current)}
      >
        {wrong ? <CloudWarning size={18} aria-hidden /> : <CloudCheck size={18} aria-hidden />}
      </button>
      {open && (
        <Pop says={wrong?.title ?? 'Your account'} close={() => setOpen(false)}>
          <div className="sync-says">
            <h3>{wrong?.title ?? 'It gets through again'}</h3>
            <p role="status">{wrong ? (trying ? 'Trying now.' : wrong.text) : 'Your account has what is here.'}</p>
            <div className="form-actions">
              {wrong?.again && <button type="button" className="btn primary" disabled={trying} onClick={() => { setTrying(true); bridge.run('do:sync') }}>Try now</button>}
              {wrong?.kind === 'newer' && <button type="button" className="btn primary" onClick={() => go('spot:about')}>See the version</button>}
              <button type="button" className="btn ghost" onClick={() => go('spot:account')}>{wrong?.kind === 'ended' ? 'Sign in' : 'Account'}</button>
            </div>
          </div>
        </Pop>
      )}
    </span>
  )
}
