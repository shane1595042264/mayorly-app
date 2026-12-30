import { android } from '../android'
import { useEffect, useRef, useState } from 'react'
import { ArrowsClockwise, MagnifyingGlass, MapPin, NavigationArrow, X } from '@phosphor-icons/react'
import { cleanPlace, PLACE_STEPS, placesKnown, stepOfPlace, type Entry, type MayorlyState, type TaskPlace } from '@core/index'
import { useAllowed } from '../allowed'
import { openContactsSettings } from '../birthdays'
import { refuse, tap } from '../feel'
import { isEnter } from '../../shared/ime'
import { askPlace, placesHere, placeTitle, placeWords, searchPlaces, usePlaceLeave, whereNow, type FoundPlace } from '../places'
import { Kept, Sheet, useOpen } from './parts'
import { Over } from './SetupParts'
import '../place.css'

// Where a task rings, on its sheet (places.ts): the places used before with one tap, a new one looked up as in Maps or taken
// from where the phone is, and once there is one, whether on the way in or out and how far round it. A browser shows what
// there is and puts a place known already on a task; a new one is picked on the iPhone.

/** It stops typing for so long before Apple is asked. */
const REST_MS = 350

export function AtPlace({ s, e, set }: { s: MayorlyState; e: Entry; set: (place: TaskPlace | null) => void }) {
  const [open, show, close] = useOpen<true>()
  const leave = usePlaceLeave()
  const allowed = useAllowed()
  const here = placesHere()
  const p = e.place
  const known = placesKnown(s, 5)
  if (!p && !here && !known.length) return null
  // iOS is asked as a place is put on a task, and at no other time.
  const give = (next: TaskPlace | null) => {
    set(next)
    if (next) void askPlace()
  }
  const chip = (label: string, on: boolean, act: () => void) => <button key={label} type="button" className="cal-chip pick" aria-pressed={on} onClick={() => { tap(); act() }}>{label}</button>
  const no = !p || !here ? null : !s.settings.reminders.on ? 'Reminders are off in Settings, so nothing rings.' : allowed === 'no' ? 'Notifications are off for Mayorly, so nothing rings.' : placeWords(leave)
  return (
    <>
      <h3 className="section-title" id="task-at">At a place{p && <span>{placeTitle(p)}</span>}</h3>
      {p ? (
        <>
          <Kept className="field is-line" label="What the place is called" data-field="place" value={p.name} max={80} onKeep={(name) => { if (!name.trim()) return false; set({ ...p, name }) }} />
          <div className="cal-chips place-chips" role="group" aria-label="When it rings">
            {chip('As I arrive', p.on === 'arrive', () => set({ ...p, on: 'arrive' }))}
            {chip('As I leave', p.on === 'leave', () => set({ ...p, on: 'leave' }))}
          </div>
          <div className="cal-chips" role="group" aria-label="How far round it">
            {PLACE_STEPS.map((x) => chip(x.label, stepOfPlace(p.radius).id === x.id, () => set({ ...p, radius: x.m })))}
          </div>
          {no && <div className="place-no"><p role="status">{no}</p>{s.settings.reminders.on && <button type="button" className="btn" onClick={() => { tap(); openContactsSettings() }}>Open Settings</button>}</div>}
          {!here && <p className="help">{android ? 'Place reminders ring only on iPhone.' : 'It rings on your iPhone.'}</p>}
          <div className="place-acts">
            {here && <button type="button" className="btn" onClick={() => { tap(); show(true) }}><ArrowsClockwise size={18} />Another place</button>}
            <button type="button" className="btn" onClick={() => { tap(); give(null) }}><X size={18} />Take it off</button>
          </div>
        </>
      ) : (
        <div className="cal-chips" role="group" aria-labelledby="task-at" data-field="place">
          {known.slice(0, 4).map((k) => <button key={k.name} type="button" className="cal-chip pick place-chip" aria-label={`Ring ${placeTitle({ ...k, on: 'arrive' }).toLowerCase()}`} onClick={() => { tap(); give({ ...k, on: 'arrive' }) }}><MapPin size={14} />{k.name}</button>)}
          {here && <button type="button" className="cal-chip pick" onClick={() => { tap(); show(true) }}>{known.length ? 'Another' : 'Pick a place'}</button>}
        </div>
      )}
      <Over>{open && <PlaceSheet key={`place-${open.n}`} known={known} onClose={close} onPick={(next) => { give({ ...next, on: p?.on ?? 'arrive' }); close() }} />}</Over>
    </>
  )
}

/** Pick one: what was used before, what Apple finds, or right here, which has to be given a name. */
function PlaceSheet({ known, onClose, onPick }: { known: TaskPlace[]; onClose: () => void; onPick: (p: TaskPlace) => void }) {
  const [typed, setTyped] = useState('')
  const [found, setFound] = useState<{ text: string; all: FoundPlace[]; no?: true } | null>(null)
  const [here, setHere] = useState<{ lat: number; lng: number } | 'looking' | 'no' | null>(null)
  const [name, setName] = useState('')
  const leave = usePlaceLeave()
  const text = typed.trim()
  const turn = useRef(0)
  useEffect(() => {
    const mine = ++turn.current
    if (text.length < 2) return setFound(null)
    const t = setTimeout(() => {
      searchPlaces(text, known[0]).then((all) => ({ text, all }), () => ({ text, all: [], no: true as const })).then((r) => { if (mine === turn.current) setFound(r) })
    }, REST_MS)
    return () => clearTimeout(t)
    // What was used before only says where to look first.
  }, [text])
  const pick = (p: { name: string; lat: number; lng: number; radius?: number }) => {
    const place = cleanPlace({ on: 'arrive', ...p })
    if (!place) return refuse()
    tap()
    onPick(place)
  }
  const look = () => {
    tap()
    setHere('looking')
    whereNow().catch(() => null).then((at) => setHere(at ?? 'no'))
  }
  const like = known.filter((k) => !text || k.name.toLowerCase().includes(text.toLowerCase()))
  const at = here && typeof here === 'object' ? here : null
  return (
    <Sheet title="At a place" className="place-sheet" onClose={onClose}>
      <label className="search-field">
        <MagnifyingGlass size={20} className="search-icon" aria-hidden />
        <input type="search" value={typed} onChange={(ev) => setTyped(ev.target.value)} placeholder="A shop, an address" aria-label="Look a place up" enterKeyHint="search" autoComplete="off" data-esc-clears="" data-pull=""
          onKeyDown={(ev) => { if (ev.key === 'Escape' && typed) { ev.preventDefault(); setTyped('') } }} />
        {typed && <button type="button" className="search-clear" aria-label="Clear the search" onClick={() => setTyped('')}><X size={14} weight="bold" /></button>}
      </label>
      {like.length > 0 && (
        <>
          <h3 className="section-title">Used before</h3>
          <div className="list">{like.map((k) => <PlaceRow key={k.name} name={k.name} sub={stepOfPlace(k.radius).label} onPick={() => pick(k)} />)}</div>
        </>
      )}
      {found && found.text === text && (
        <>
          <h3 className="section-title">From Apple Maps</h3>
          {found.all.length > 0
            ? <div className="list">{found.all.map((f, i) => <PlaceRow key={`${i}-${f.name}`} name={f.name} sub={f.address} onPick={() => pick(f)} />)}</div>
            : <p className="empty" role="status">{found.no ? 'Apple did not answer. Try again in a moment.' : 'Nothing there by that name. Add the town.'}</p>}
        </>
      )}
      {!text && (at ? (
        <>
          <h3 className="section-title" id="place-here">Where I am now</h3>
          <input className="field" autoFocus value={name} maxLength={80} placeholder="Home, the office" aria-label="What this place is called" enterKeyHint="done" autoComplete="off" data-pull=""
            onChange={(ev) => setName(ev.target.value)} onKeyDown={(ev) => { if (isEnter(ev) && name.trim()) { ev.preventDefault(); pick({ name, ...at }) } }} />
          <button type="button" data-field="go" className="btn white place-keep" disabled={!name.trim()} onClick={() => pick({ name, ...at })}><MapPin size={18} />Use this place</button>
        </>
      ) : (
        <>
          <h3 className="section-title">Or</h3>
          <div className="menu"><button type="button" disabled={here === 'looking'} onClick={look}><NavigationArrow size={20} />{here === 'looking' ? 'Looking' : 'Where I am now'}</button></div>
          {here === 'no' && <p className="error" role="status">{placeWords(leave) ? 'Location is off for Mayorly in Settings.' : 'The iPhone does not know where it is just now.'}</p>}
          <p className="help">Your iPhone watches for the place by itself. Mayorly is not told where you are, but for one look as you press this.</p>
        </>
      ))}
    </Sheet>
  )
}

const PlaceRow = ({ name, sub, onPick }: { name: string; sub: string; onPick: () => void }) => (
  <button type="button" className="row" onClick={onPick}>
    <MapPin size={20} />
    <span className="row-main"><span className="row-title">{name}</span>{sub && <span className="row-sub wrap">{sub}</span>}</span>
  </button>
)
