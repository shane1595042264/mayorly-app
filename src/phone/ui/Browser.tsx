import { lazy, Suspense, useSyncExternalStore } from 'react'
import { DownloadSimple } from '@phosphor-icons/react'
import { accountsAvailable, useAccount } from '../account'
import { useGetApp } from '../getapp'
import { tap } from '../feel'
import { web } from '../platform'
import { currentEngine } from '../store'
import { saveCopy, setRinging, useRinging } from '../web'
import { keyboard, onKeys } from '../webkeys'
import { Toggle } from './parts'

const KeySettings = web ? lazy(() => import('./KeySettings')) : null

/** Mayorly in a browser: whether it may ring there, keeping it at hand, and that a list nobody signed in for is in this browser alone. */
export function ThisBrowser() {
  const r = useRinging()
  const { account } = useAccount()
  const { choice } = useGetApp()
  const hasKeys = useSyncExternalStore(onKeys, keyboard)
  if (!web) return null
  const says =
    r.can === 'home' ? 'Add Mayorly to your Home Screen first: Share, Add to Home Screen' :
    r.can === 'no' ? 'This browser shows no notifications' :
    r.allowed === 'denied' ? "Turned down in this browser. Allow it at the page's address, under its icon" :
    !r.on ? 'The end of a block, and your reminders' :
    r.closed ? 'Also with Mayorly closed' :
    account ? 'While Mayorly is open here' : 'While Mayorly is open here. Signed in, also with it closed'
  return (
    <section>
      <h2 className="section-title" data-setting="This browser, notifications, push, alerts, ring, web, install, home screen, dock, app, keys, shortcuts, keyboard, offline, no network, save, backup, copy, download, mac, windows, linux, desktop">This browser</h2>
      <div className="list">
        <div className="row">
          <span className="row-main"><span className="row-title">Ring here</span><span className="row-sub wrap">{says}</span></span>
          <Toggle label="Ring here" on={r.on} disabled={r.busy || r.can !== 'yes' || r.allowed === 'denied'} onChange={(on) => void setRinging(on)} />
        </div>
        {choice && (
          <div className="row" data-setting="download, desktop, mac, windows, linux, app">
            <span className="row-main">
              <span className="row-title">Mayorly for {choice.name}</span>
              <span className="row-sub"><a className="getapp-custom" href="/?about#downloads">Custom download</a></span>
            </span>
            <a className="btn getapp-dl" style={{ height: 36 }} href={`/download/${choice.file}`}>Download</a>
          </div>
        )}
        {!account && (
          <div className="row">
            <span className="row-main">
              <span className="row-title" style={{ whiteSpace: 'normal' }}>Your list is in this browser alone</span>
              <span className="row-sub wrap">{accountsAvailable ? 'Clearing its data clears your list. Sign in and it is on all your devices.' : 'Clearing its data clears your list.'}</span>
            </span>
            <button type="button" className="btn" style={{ height: 36 }} aria-label="Save a copy as a file" onClick={() => { tap(); saveCopy(currentEngine()) }}><DownloadSimple size={16} />Copy</button>
          </div>
        )}
        {hasKeys && KeySettings && <Suspense fallback={null}><KeySettings /></Suspense>}
      </div>
      <p className="help">Install it from the browser's menu and it opens in a window of its own. It opens with no network too, and catches up once there is one.</p>
    </section>
  )
}
