import { android } from '../android'
import { useId, useState, type ReactNode } from 'react'
import { DeviceMobile, Devices } from '@phosphor-icons/react'
import { SCOPES, scopeOf, settingOf, type Scope, type ScopedKey } from '@core/index'
import { sameValue } from '@core/same'
import { useAccount } from '../account'
import { native, onThisDevice, web } from '../platform'
import { act, useMayorly } from '../store'
import { Seg, SettingRow } from './parts'

/** What the other devices have, where a word says it. */
const said = (v: unknown) => (typeof v === 'boolean' ? (v ? 'On' : 'Off') : typeof v === 'number' ? String(v) : null)

/** Whether a setting can be this phone's own: without an account there is one device, and nothing to say. */
export function useScopes(): boolean {
  const s = useMayorly()
  const { account } = useAccount()
  return !!account || (!native && !web) || !!s.here?.kept.length
}

/**
 * A setting that is the same on every device or this phone's own (MAYOR-79; the desktop's deck/ScopeMark.tsx). The
 * word under its name says which, dim while it is as it started; a tap on the words opens the two to choose from,
 * so nothing turns under a finger that only meant to scroll. `also`: what more it is on a computer than its row here
 * says.
 */
export function ScopedRow({ k, title, sub, also, words, children }: { k: ScopedKey; title: string; sub?: string; also?: string; words?: string; children: ReactNode }) {
  const s = useMayorly()
  const [open, setOpen] = useState(false)
  const more = useId()
  if (!useScopes()) return <SettingRow title={title} sub={sub} words={words}>{children}</SettingRow>
  const scope = scopeOf(s, k)
  const own = scope === 'device'
  const account = SCOPES[k] === 'universal' ? s.here?.account[k] : s.common?.[k]
  const theirs = said(own ? account : undefined)
  // What it was the last time it was this phone's own: it is that again if it is turned back.
  const had = own ? undefined : s.here?.own[k]
  const before = had === undefined || sameValue(had, settingOf(s.settings, k)) ? '' : ` ${web ? 'This browser' : android ? 'This phone' : 'This iPhone'} had ${said(had) ?? 'its own'} before, and has it again as This device.`
  return (
    <div className="row scoped-row" data-setting={words && `${title}, ${words}`}>
      <button type="button" className="row-main" aria-expanded={open} aria-describedby={sub ? more : undefined} aria-label={`${title}: ${own ? 'on this device only' : 'the same on all your devices'}. Choose`} onClick={() => setOpen(!open)}>
        <span className="row-title">{title}</span>
        {sub && <span id={more} className="row-sub wrap">{sub}</span>}
        <span className={`scope-word ${scope === SCOPES[k] ? '' : 'is-turned'}`}>
          {own ? <DeviceMobile size={14} aria-hidden /> : <Devices size={14} aria-hidden />}
          {own ? 'This device' : 'Universal'}
        </span>
      </button>
      {children}
      {open && (
        <div className="scope-choice">
          <Seg<Scope> label={`Where ${title} counts`} value={scope} options={[['universal', 'Universal'], ['device', 'This device']]} onChange={(to) => act({ type: 'settings/scope', key: k, scope: to })} />
          <p className="help">
            {own ? `Kept ${onThisDevice} only.${theirs ? ` Your other devices have ${theirs}.` : account === undefined ? ' Universal, all your devices take what is set here.' : ''}` : `The same on all your devices. A change on one is a change on all.${before}`}
            {also && ` ${also}`}
          </p>
        </div>
      )}
    </div>
  )
}
