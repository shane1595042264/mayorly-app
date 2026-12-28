import { useRef, useState } from 'react'
import { ArrowSquareOut, Flag, Hash, HourglassMedium, MapPin, MoonStars } from '@phosphor-icons/react'
import { foldSearch, LEVELS, levelSaid, placeSaid, placesKnown, sectionOf, sectionsOf, tagsOf, typedPlace, typedTags, typedWait, waitSaid, type Entry, type EntryPatch, type Id, type Level, type MayorlyState } from '@core/index'
import { isEnter } from '../../../shared/ime'
import { linkName, linksIn } from '../../../shared/links'
import { stepIn } from '../lib/a11y'
import { openLink } from '../lib/Linked'
import { useLeave } from '../lib/useLeave'
import { Pop } from './DueBox'

// What stands on a task beside its days: its tags, what it waits for, the place it rings at, and the addresses written on it. Each is a chip on
// the row and a box one types in, in the row's sheet or under the row at a key.

/** The addresses in its notes and checklist; one in the title opens from there. */
const linksOf = (t: Pick<Entry, 'title' | 'notes' | 'subtasks'>) => linksIn(t.notes, ...(t.subtasks ?? []).map((x) => x.text)).filter((x) => !linksIn(t.title).includes(x))

/** How much it matters: one of four, and the arrows go along them, as in any group where one is on. */
export function LevelField({ level, set }: { level: Level | null | undefined; set: (level: Level | null) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const all: (Level | null)[] = [...LEVELS, null]
  const at = all.indexOf(level || null)
  return (
    <div className="seg level-pick" role="radiogroup" aria-label="Priority" ref={box} onKeyDown={(e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const to = stepIn(e.key, at, all.length) ?? stepIn(e.key, at, all.length, 'column')
      if (to === null) return
      // The arrows are this row's while the keys are in it, and not the list's under it.
      e.preventDefault()
      e.stopPropagation()
      set(all[to]);
      (box.current?.children[to] as HTMLElement | undefined)?.focus()
    }}>
      {all.map((x, i) => (
        <button key={x ?? 0} type="button" role="radio" aria-checked={i === at} aria-label={levelSaid(x)} tabIndex={i === at ? 0 : -1} className={i === at ? 'on' : ''} onClick={() => set(x)}>
          {x ? <><Flag size={13} weight={x === 3 ? 'regular' : 'fill'} aria-hidden /> {x}</> : 'None'}
        </button>
      ))}
    </div>
  )
}

/** Which heading of its ledger it stands under. */
export function SectionField({ s, e, set }: { s: MayorlyState; e: Pick<Entry, 'ledgerId' | 'sectionId'>; set: (sectionId: Id | null) => void }) {
  return (
    <select aria-label="Section" value={sectionOf(s, e)?.id ?? ''} onChange={(ev) => set(ev.target.value || null)}>
      <option value="">None</option>
      {sectionsOf(s, e.ledgerId).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </select>
  )
}

/** Its tags, or those that all that is marked have. */
export function TagsField({ s, tags, set, autoFocus = false, done }: { s: MayorlyState; tags: string[]; set: (tags: string[]) => void; autoFocus?: boolean; done?: () => void }) {
  const [text, setText] = useState<string | null>(null)
  const is = tags.map((t) => `#${t}`).join(' ')
  const shown = text ?? is
  const commit = () => {
    if (text !== null && typedTags(text).join() !== tags.join()) set(typedTags(text))
    setText(null)
  }
  useLeave(commit)
  const had = new Set(typedTags(shown))
  const more = tagsOf(s).filter((t) => !had.has(t.tag)).slice(0, 8)
  const put = (tag: string) => { set([...typedTags(shown), tag]); setText(null) }
  return (
    <div className="when-field">
      <input value={shown} autoFocus={autoFocus} placeholder="phone, errand" aria-label="Tags" spellCheck={false} autoComplete="off"
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (isEnter(e)) { e.preventDefault(); commit(); done ? done() : e.currentTarget.blur() }
          if (e.key === 'Escape') { setText(null); if (done) { e.stopPropagation(); done() } }
        }} />
      {(text !== null || autoFocus) && more.length > 0 && (
        <span className="when-quick">
          {more.map((t) => <button key={t.tag} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => put(t.tag)}>#{t.tag}</button>)}
        </span>
      )}
    </div>
  )
}

/** What it waits for, typed as one says it; with it out of the flow. Tasks with those words are offered, to wait until one of them is done. */
export function WaitField({ s, e, set, autoFocus = false, done }: { s: MayorlyState; e: Pick<Entry, 'id' | 'title' | 'wait'>; set: (wait: EntryPatch['wait']) => void; autoFocus?: boolean; done?: () => void }) {
  const [text, setText] = useState<string | null>(null)
  const is = e.wait ? waitSaid(s, e.wait) : ''
  const read = (t: string) => typedWait(s, e.id, t, Date.now())
  const give = (t: string) => { set(read(t)); setText(null); done?.() }
  const commit = () => {
    if (text !== null && text.trim() !== is) set(read(text))
    setText(null)
  }
  useLeave(commit)
  const words = foldSearch((text ?? '').replace(/^(?:waiting\s+)?(?:for|on|after|until)\s+/i, '')).split(/\s+/).filter(Boolean)
  const tasks = words.length ? s.entries.filter((x) => x.doneAt === null && x.id !== e.id && words.every((w) => foldSearch(x.title).includes(w))).slice(0, 4) : []
  return (
    <div className="when-field">
      <input value={text ?? is} autoFocus={autoFocus} placeholder="nothing" aria-label="Waits for" spellCheck={false} autoComplete="off"
        onChange={(ev) => setText(ev.target.value)} onBlur={commit}
        onKeyDown={(ev) => {
          if (isEnter(ev)) { ev.preventDefault(); commit(); done ? done() : ev.currentTarget.blur() }
          if (ev.key === 'Escape') { setText(null); if (done) { ev.stopPropagation(); done() } }
        }} />
      {text !== null && text.trim() !== '' && <span className="when-read" role="status">{((w) => (w ? `Out of the flow, ${waitSaid(s, w)}` : 'In the flow'))(read(text))}</span>}
      {(autoFocus || text !== null) && (
        <span className="when-quick">
          {tasks.map((t) => <button key={t.id} type="button" className="ellipsis" onMouseDown={(ev) => ev.preventDefault()} onClick={() => give(`after ${t.title}`)}>After {t.title}</button>)}
          <button type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => give('for a reply')}>A reply</button>
          <button type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => give('someday')}>Someday</button>
          {e.wait && <button type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => give('')}>Back in the flow</button>}
        </span>
      )}
    </div>
  )
}

/**
 * Where it rings on the iPhone. A computer knows no place by itself: one is picked on the phone once, and from then on its
 * name is enough here.
 */
export function PlaceField({ s, e, set }: { s: MayorlyState; e: Pick<Entry, 'place'>; set: (place: EntryPatch['place']) => void }) {
  const [text, setText] = useState<string | null>(null)
  const is = e.place ? placeSaid(e.place) : ''
  const read = (t: string) => typedPlace(s, t)
  const give = (p: EntryPatch['place']) => { set(p); setText(null) }
  const commit = () => {
    const p = text === null || text.trim() === is ? undefined : read(text)
    if (p !== undefined) set(p)
    setText(null)
  }
  useLeave(commit)
  const q = foldSearch((text ?? '').replace(/^(?:arriving at|leaving) /i, ''))
  const known = placesKnown(s).filter((p) => text === null || text === is || foldSearch(p.name).includes(q)).slice(0, 4)
  const to = text === null ? undefined : read(text)
  if (!e.place && !placesKnown(s, 1).length) return <span className="field-help">Pick one on your iPhone, on the task there. It is known here by its name from then on.</span>
  return (
    <div className="when-field">
      <input value={text ?? is} placeholder="nowhere" aria-label="At a place" spellCheck={false} autoComplete="off"
        onChange={(ev) => setText(ev.target.value)} onFocus={() => setText((t) => t ?? is)} onBlur={commit}
        onKeyDown={(ev) => {
          if (isEnter(ev)) { ev.preventDefault(); commit(); ev.currentTarget.blur() }
          if (ev.key === 'Escape') setText(null)
        }} />
      {text !== null && text.trim() !== is && <span className={`when-read ${to === undefined ? 'is-no' : ''}`} role="status">{to === undefined ? 'No place of that name yet. New ones are picked on the iPhone.' : to === null ? 'Rings at no place' : `Rings on the iPhone, ${placeSaid(to)}`}</span>}
      {text !== null && (
        <span className="when-quick">
          {known.map((p) => <button key={p.name} type="button" className="ellipsis" onMouseDown={(ev) => ev.preventDefault()} onClick={() => give({ ...p, on: 'arrive' })}>{placeSaid({ ...p, on: 'arrive' })}</button>)}
          {e.place && <button type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => give({ ...e.place!, on: e.place!.on === 'arrive' ? 'leave' : 'arrive' })}>{e.place.on === 'arrive' ? 'As I leave' : 'As I arrive'}</button>}
          {e.place && <button type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => give(null)}>Take it off</button>}
        </span>
      )}
    </div>
  )
}

export function TagsPop({ s, tags, set, close, what }: { s: MayorlyState; tags: string[]; set: (tags: string[]) => void; close: () => void; what: string }) {
  return <Pop says={`The tags of ${what}`} close={close}><TagsField s={s} tags={tags} set={set} autoFocus done={close} /></Pop>
}
export function WaitPop({ s, e, set, close, what }: { s: MayorlyState; e: Pick<Entry, 'id' | 'title' | 'wait'>; set: (wait: EntryPatch['wait']) => void; close: () => void; what: string }) {
  return <Pop says={`What ${what} waits for`} close={close}><WaitField s={s} e={e} set={set} autoFocus done={close} /></Pop>
}

/** On the row: what it waits for, where it rings, its tags, and its first address, which opens. */
export function FactChips({ s, e, wait, tag }: { s: MayorlyState; e: Entry; wait: () => void; tag?: (tag: string) => void }) {
  const links = linksOf(e)
  return (
    <>
      {e.wait && (
        <button type="button" className="row-fact is-often is-wait" onClick={wait} aria-label={`${e.title}: ${waitSaid(s, e.wait)}. Change what it waits for`}>
          {e.wait.kind === 'someday' ? <MoonStars size={12} aria-hidden /> : <HourglassMedium size={12} aria-hidden />} {waitSaid(s, e.wait)}
        </button>
      )}
      {e.place && <span className="row-fact" title="It rings there, on the iPhone"><MapPin size={12} weight="fill" aria-hidden /> {placeSaid(e.place)}</span>}
      {(e.tags ?? []).map((t) => (
        <button key={t} type="button" className="row-fact is-often is-tag" onClick={() => tag?.(t)} disabled={!tag} title={tag ? `Show only #${t}` : undefined}><Hash size={11} aria-hidden />{t}</button>
      ))}
      {links.length > 0 && (
        <button type="button" className="row-fact is-often is-link" onClick={() => openLink(links[0])} title={links[0]} aria-label={`Open ${linkName(links[0])}`}>
          <ArrowSquareOut size={12} aria-hidden /> {linkName(links[0], 40)}{links.length > 1 ? ` +${links.length - 1}` : ''}
        </button>
      )}
    </>
  )
}
