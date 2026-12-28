import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { sectionOf, type Id, type MayorlyState } from '@core/index'
import { Pop } from '../deck/DueBox'
import { say } from './a11y'
import { fileTo, placesOf, type Place, type Where } from './filing'
import { actionFor, keysFor, keyLabel } from './keymap'
import { reveal } from './listkeys'
import { ledgerVars } from './themes'

/** The list a row, or all that is marked, is filed from: its number or its letter picks at once, and j, k and Enter work as in any list. */
export function FilePop({ s, ids, close, what }: { s: MayorlyState; ids: Id[]; close: () => void; what: string }) {
  const tasks = s.entries.filter((e) => ids.includes(e.id))
  // The keys that go up and down in it are no ledger's.
  const places = useMemo(() => placesOf(s, tasks, ['list.down', 'list.up'].flatMap((id) => keysFor(id, s.settings))), [s, ids.join()])
  const from: Where | undefined = tasks.every((e) => e.ledgerId === tasks[0]?.ledgerId) ? tasks[0]?.ledgerId : undefined
  // Under which heading they all stand: null for none, undefined where some do and some do not.
  const under = tasks.every((e) => sectionOf(s, e)?.id === (tasks[0] && sectionOf(s, tasks[0])?.id)) ? (tasks[0] && sectionOf(s, tasks[0])?.id) ?? null : undefined
  const isHere = (p: Place) => from !== undefined && p.to === from && (p.section?.id ?? null) === under
  const [at, setAt] = useState(() => Math.max(0, places.findIndex(isHere)))
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus({ preventScroll: true }), [])
  // With the sections of several ledgers in it the list is longer than its box.
  useEffect(() => reveal(box.current?.children[at] ?? null), [at])
  const pick = (p: Place | undefined) => {
    if (!p) return
    const into = p.section ? `${s.ledgers.find((l) => l.id === p.to)?.name}, ${p.name}` : p.name
    // On its own ledger's line one that stands under a heading comes out from under it.
    if (!isHere(p)) fileTo(s, ids, p.to, p.section?.id ?? (p.to === from && p.to !== null ? null : undefined))
    say(isHere(p) ? `Already in ${into}` : `${what} to ${into}`)
    close()
  }
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.key === 'Tab' || e.key === 'Escape') return
    const key = e.key.toLowerCase()
    // The key that opened this may still be held down.
    const hit = e.repeat ? undefined : places.find((p) => p.digit === key || p.letter === key)
    const a = hit ? null : actionFor(e.nativeEvent, 'list', s.settings)
    if (hit) pick(hit)
    else if (a === 'list.down' || a === 'list.up') setAt((i) => Math.min(places.length - 1, Math.max(0, i + (a === 'list.down' ? 1 : -1))))
    else if (a === 'list.top' || a === 'list.bottom') setAt(a === 'list.top' ? 0 : places.length - 1)
    else if (a === 'list.go' || e.key === ' ') pick(places[at])
    // Nothing typed here is meant for the list under it.
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <Pop says={`Where to file ${what}`} close={close}>
      <div className="file-pop" ref={box} role="listbox" tabIndex={0} aria-label="Ledgers" aria-activedescendant={`file-${at}`} onKeyDown={onKey}>
        {places.map((p, i) => {
          const mark = p.letter ? p.code.toLowerCase().indexOf(p.letter) : -1
          return (
            <div key={p.section?.id ?? p.to ?? 'tray'} id={`file-${i}`} role="option" aria-selected={i === at} aria-label={p.section ? `${s.ledgers.find((l) => l.id === p.to)?.name}, ${p.name}` : undefined} aria-keyshortcuts={[p.digit, p.letter].filter(Boolean).join(' ') || undefined} className={`file-to${p.section ? ' is-section' : ''}${i === at ? ' is-on' : ''}`} style={ledgerVars(s.ledgers.find((l) => l.id === p.to))} onPointerEnter={() => setAt(i)} onClick={() => pick(p)}>
              <i className="file-n mono" aria-hidden>{p.digit ?? ''}</i>
              <span className="file-code mono">{mark < 0 ? p.code : <>{p.code.slice(0, mark)}<b>{p.code[mark]}</b>{p.code.slice(mark + 1)}</>}</span>
              <span className="file-name ellipsis">{p.name}</span>
              {isHere(p) && <span className="file-here">here</span>}
            </div>
          )
        })}
      </div>
      <p className="field-help file-how">A number or the marked letter files it. {keyLabel(keysFor('list.down', s.settings)[0] ?? '')}, {keyLabel(keysFor('list.up', s.settings)[0] ?? '')} and Enter work too.</p>
    </Pop>
  )
}
