import { useEffect, useState } from 'react'
import { Check as CheckMark, DesktopTower } from '@phosphor-icons/react'
import { FEEDS_CAP, readersOf, type CalFeed, type MayorlyState } from '@core/index'
import { NO_DATES, type DatesView, type OwnCalView } from '../../../shared/datesread'
import { bridge } from '../bridge'
import { dispatch } from '../store'
import { Check, Row } from './SettingsParts'
import '../styles/owncal.css'

/** The calendars this Mac has itself, as they stand; nothing of it on another system. */
export function useOwnDates(): DatesView {
  const [view, setView] = useState(NO_DATES)
  useEffect(() => {
    let live = true
    void bridge.dates?.get().then((v) => live && setView(v)).catch(() => {})
    const off = bridge.dates?.onView((v) => live && setView(v))
    return () => {
      live = false
      off?.()
    }
  }, [])
  return view
}

/** Which devices read a calendar themselves, for a row of the outside ones: "read on Dana's iPhone". */
export const readOn = (f: CalFeed): string => {
  const from = [...new Set(readersOf(f).map(([, r]) => r.from ?? 'another device'))]
  return from.length ? `read on ${from.join(' and ')}` : ''
}

const many = (n: number) => `${n} ${n === 1 ? 'event' : 'events'}`
/** What stands behind a calendar that is read. */
const says = (c: OwnCalView) => (!c.on ? '' : !c.feedId ? (c.events ? 'no room for it' : 'nothing on it') : `${many(c.events)}${c.twice ? ', shown once with the one above' : c.also.length ? `, ${c.also.join(' and ')} too` : ''}`)

/** Calendars on this Mac (shared/datesread.ts): Allow, then which of them are read. The row is there only where they can be. */
export function OwnCalendars({ s, view, ago }: { s: MayorlyState; view: DatesView; ago: (at: number) => string }) {
  const link = bridge.dates
  if (!view.reads || !link) return null
  const accounts = [...new Set(view.cals.map((c) => c.account))]
  const off = view.access === 'denied' || view.access === 'writeOnly'
  return (
    <Row
      title="Calendars on this Mac"
      desc="iCloud, Google, Exchange and whatever else is in this Mac's Calendar app, read as busy time. Titles and times only: no notes, places or guests. Nothing on them is changed."
      setting="calendars on this mac, apple calendar, icloud, exchange, office 365, outlook, local calendar, calendar app, eventkit, busy, allow calendars"
    >
      <Check label="Read this Mac's calendars" value={view.on} onChange={(on) => void link.turn(on)} />
      {view.on && (
        <div className="switch-rule-link" role="status">
          {view.error ? (
            <span>The calendars could not be read: {view.error}</span>
          ) : view.access === 'authorized' ? (
            <><CheckMark size={14} weight="bold" aria-hidden /> {view.readAt === null ? 'Allowed. Reading them now' : `Read ${ago(view.readAt)}, and again every fifteen minutes`}</>
          ) : off ? (
            <>
              <span>{view.access === 'denied' ? 'Calendars are off for Mayorly. Turn Mayorly on' : 'Mayorly may add to your calendars and not see them. Give it full access'} in System Settings, Privacy & Security, Calendars.</span>
              <button type="button" className="btn" onClick={() => void link.openSettings('calendars')}>Open Calendars settings</button>
            </>
          ) : view.access === 'restricted' ? (
            <span>Calendars are restricted on this Mac.</span>
          ) : (
            <>
              <span>{view.asked ? 'macOS has not been answered yet.' : 'Mayorly asks for them the first time the calendar opens.'}</span>
              <button type="button" className="btn" disabled={view.asking} onClick={() => void link.ask()}>{view.asking ? 'Asking' : 'Allow Calendars'}</button>
            </>
          )}
        </div>
      )}
      {view.on && accounts.map((account) => (
        <div key={account} className="gcal" role="group" aria-label={account || 'Calendars'}>
          <div className="gcal-head"><DesktopTower size={16} aria-hidden /><span className="source-label">{account || 'On this Mac'}</span></div>
          {view.cals.filter((c) => c.account === account).map((c) => {
            const f = c.on ? s.calendar.feeds.find((x) => x.id === c.feedId) : undefined
            return (
              <div key={c.key} className="gcal-cal owncal-cal">
                <label className="check grow">
                  <input type="checkbox" checked={c.on} onChange={(e) => void link.tick(c.key, e.target.checked)} />
                  <span className="check-box" aria-hidden />
                  <span className="owncal-dot" style={{ background: c.color ?? 'transparent' }} aria-hidden />
                  <span className="owncal-name">{c.name}</span>
                </label>
                {c.on && <span className="field-help owncal-says">{says(c)}</span>}
                {f && !c.twice && (
                  <label className="check" title="Keep the event titles in your account, or only Busy">
                    <input type="checkbox" checked={f.titles} onChange={(e) => dispatch({ type: 'calendar/feed-update', id: f.id, patch: { titles: e.target.checked } })} />
                    <span className="check-box" aria-hidden />
                    <span>Titles</span>
                  </label>
                )}
              </div>
            )
          })}
        </div>
      ))}
      {view.full && <p className="field-help">There is no room for all of them: an account holds {FEEDS_CAP} outside calendars.</p>}
      {view.on && view.cals.some((c) => !c.first) && <p className="field-help">Birthdays, holidays and calendars others share with you wait for a tick.</p>}
    </Row>
  )
}
