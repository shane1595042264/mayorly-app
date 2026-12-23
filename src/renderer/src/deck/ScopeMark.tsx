import { createContext, useContext, type ReactNode } from 'react'
import { Desktop, Devices, Laptop } from '@phosphor-icons/react'
import { SCOPES, scopeOf, settingOf, type MayorlyState, type ScopedKey } from '@core/index'
import { sameValue } from '@core/same'
import { IS_MAC } from '../lib/keys'
import { dispatch, useAccount } from '../store'

// The word beside a setting (MAYOR-79): Universal, the same on every device, or This device, kept on this computer.
// A click turns it round, for this computer alone. It stands dim while a setting is as it started and lights up once
// somebody turned it. Outside the control's own label, so the Settings search reads that label as it is.

const Here = createContext<MayorlyState | null>(null)

/** Around the settings of one page. Without an account there is one device, and nothing to say. */
export function ScopeMarks({ s, demo, children }: { s: MayorlyState; demo?: boolean; children: ReactNode }) {
  const account = useAccount()
  return <Here.Provider value={demo || account || s.here?.kept.length ? s : null}>{children}</Here.Provider>
}

/** A Mac is most often a laptop; what a Windows PC is, nobody says. */
const Computer = IS_MAC ? Laptop : Desktop

/** What the others have, where a word says it, as the control beside it says it. */
const said = (k: ScopedKey, v: unknown) =>
  typeof v === 'boolean' ? (v ? 'On' : 'Off') : typeof v !== 'number' ? null : k === 'hudScale' || k === 'clerk.minConfidence' ? `${Math.round(v * 100)}%` : String(v)

/** `what`: the setting, as a screen reader says it. */
export function ScopeMark({ k, what }: { k: ScopedKey; what: string }) {
  const s = useContext(Here)
  if (!s) return null
  const own = scopeOf(s, k) === 'device'
  const theirs = own ? (SCOPES[k] === 'universal' ? s.here?.account[k] : s.common?.[k]) : undefined
  const has = said(k, theirs)
  // What it was the last time it was this computer's own: it is that again.
  const had = own ? undefined : s.here?.own[k]
  const again = had === undefined || sameValue(had, settingOf(s.settings, k)) ? '' : `, ${said(k, had) ? `${said(k, had)} again` : 'as it was here'}`
  const does = !own
    ? `The same on all your devices. Click to keep it on this computer only${again}.`
    : theirs === undefined
      ? 'On this computer only. Click, and all your devices take what is set here.'
      : `On this computer only. ${has ? `Your other devices have ${has}; click to join them.` : 'Click to join your other devices.'}`
  return (
    <button
      type="button"
      className={`scope-mark ${(own ? 'device' : 'universal') === SCOPES[k] ? '' : 'is-turned'}`}
      aria-label={`${what}: ${own ? 'this device only' : 'the same on all your devices'}. Change it`}
      title={does}
      onClick={() => dispatch({ type: 'settings/scope', key: k, scope: own ? 'universal' : 'device' })}
    >
      {own ? <Computer size={14} aria-hidden /> : <Devices size={14} aria-hidden />}
      {own ? 'This device' : 'Universal'}
    </button>
  )
}

/** What the two words mean, once, over the settings. */
export function ScopeLegend() {
  if (!useContext(Here)) return null
  return (
    <p className="scope-legend">
      <span><Devices size={14} aria-hidden /> <b>Universal</b> is the same on all your devices.</span>
      <span><Computer size={14} aria-hidden /> <b>This device</b> is kept on this computer.</span>
      <span>Click the one beside a setting to change it.</span>
    </p>
  )
}
