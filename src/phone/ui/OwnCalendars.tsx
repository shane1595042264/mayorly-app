import { useEffect, type ReactNode } from 'react'
import { FEEDS_CAP } from '@core/index'
import type { OwnCalView } from '../../shared/datesread'
import { allowCalendars, lookAtCalendars, openDatesSettings, readCalendars, tickCalendar, useDates } from '../dates'
import { act, useMayorly } from '../store'
import { SettingRow, Toggle } from './parts'

/** What stands under a calendar's name. */
function under(c: OwnCalView): string {
  const how = !c.on ? '' : !c.feedId ? (c.events ? 'no room for it' : 'nothing on it') : c.twice ? 'shown once with the one read by a computer' : `${c.events} ${c.events === 1 ? 'event' : 'events'}${c.also.length ? `, ${c.also.join(' and ')} too` : ''}`
  return [c.account, how].filter(Boolean).join(', ')
}

/** The calendars this iPhone has itself, read as outside calendars (../dates.ts): in Settings, before Birthdays. Not in a browser. */
export function OwnCalendars() {
  const s = useMayorly()
  const d = useDates()
  useEffect(lookAtCalendars, [])
  if (!d.reads) return null
  const mine = s.calendar.feeds.filter((f) => f.own && d.cals.some((c) => c.feedId === f.id))
  let line = ''
  let danger = false
  let action: ReactNode = null
  if (d.error) {
    line = `The calendars could not be read: ${d.error}`
    danger = true
  } else if (d.access === 'authorized') line = d.readAt === null ? "Reading this iPhone's calendars" : ''
  else if (d.access === 'denied' || d.access === 'writeOnly') {
    line = d.access === 'denied' ? "Calendars are off for Mayorly in the iPhone's Settings" : "Mayorly may add to your calendars and not see them. Give it full access in the iPhone's Settings"
    action = <button type="button" className="btn" style={{ height: 36 }} onClick={openDatesSettings}>Open Settings</button>
  } else if (d.access === 'restricted') line = 'Calendars are restricted on this iPhone'
  else if (d.access === 'notDetermined') {
    line = 'Not allowed yet'
    action = <button type="button" className="btn white" style={{ height: 36 }} disabled={d.asking} onClick={allowCalendars}>{d.asking ? 'Asking' : 'Allow'}</button>
  } else line = d.access === null ? 'Checking the calendars' : 'The calendars are not available on this iPhone'
  return (
    <section>
      <h2 className="section-title" data-setting="Calendars on this iPhone, apple calendar, icloud, google calendar, exchange, outlook, outside calendars, busy, event titles">Calendars on this iPhone</h2>
      <div className="list">
        <SettingRow title="Read this iPhone's calendars" sub="Titles and times only, as busy time. Nothing on them is changed."><Toggle label="Read this iPhone's calendars" on={d.on} onChange={readCalendars} /></SettingRow>
        {d.on && line && (
          <div className="row">
            <span className="row-main"><span className="row-title" style={{ whiteSpace: 'normal', ...(danger ? { color: 'var(--danger)' } : {}) }}>{line}</span></span>
            {action}
          </div>
        )}
        {d.on && d.cals.map((c) => (
          <div key={c.key} className="row">
            <i style={{ flex: 'none', width: 10, height: 10, borderRadius: '50%', background: c.color ?? 'var(--meta)' }} aria-hidden />
            <span className="row-main"><span className="row-title">{c.name}</span><span className="row-sub wrap">{under(c)}</span></span>
            <Toggle label={`Read ${c.name}`} on={c.on} onChange={(on) => tickCalendar(c.key, on)} />
          </div>
        ))}
        {d.on && mine.length > 0 && (
          <SettingRow title="Keep event titles" sub="In your account. Off, each one says Busy.">
            <Toggle label="Keep event titles" on={mine.some((f) => f.titles)} onChange={(titles) => mine.forEach((f) => f.titles !== titles && act({ type: 'calendar/feed-update', id: f.id, patch: { titles } }))} />
          </SettingRow>
        )}
      </div>
      <p className="help">
        {d.full ? `There is no room for all of them: an account holds ${FEEDS_CAP} outside calendars. ` : ''}
        {d.on && d.cals.some((c) => !c.first) ? 'Birthdays, holidays and calendars others share with you wait for you to turn them on. ' : ''}
        No notes, places or guests are read.
      </p>
    </section>
  )
}
