import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Book, Broom, CalendarBlank, MagnifyingGlass, Notepad, Plus, Repeat, Scroll, Storefront, type Icon } from '@phosphor-icons/react'
import { balance, dayAt, dueText, findTasks, COUCH_COINS_PER_TOMATO, levelText, pastText, recentTasks, searchAll, type Found, type FoundKind, type FoundTask, type Hit, type MayorlyState } from '@core/index'
import { openFound, openHistory, opens } from '../lib/found'
import { actionFor, keyLabel, keysFor, recordUse } from '../lib/keymap'
import { reveal } from '../lib/listkeys'
import { dispatch } from '../store'
import { isList } from '../../../shared/lines'
import { pasted, type Pasted } from '../../../shared/import'
import { Box } from './Box'
import { ListCard, plan } from './Capture'
import { slashEnter, slashList, slashTo, type Slash } from './slash'
import { SlashLine } from './SlashList'
import { tip } from '../lib/tips'
import { useDraft } from '../lib/useDraft'
import { titleShown } from '../../../shared/links'
import '../styles/find.css'
import '../styles/capture.css'

// Search and capture in one line. Typing narrows the open tasks and the couch list; Enter starts
// the one selected. A line nothing matches is a new task, read the way the capture box reads it.
// Shift+Enter makes the typed line a new task without starting it, whatever is selected.
//
// Under those, in groups, is everything else that has the words (core/search.ts): tasks that have them in their notes,
// what was cleared or thrown away, chores, events, ledgers and the rest. Enter opens one where it lives, and the foot of
// the box says what it will do with the one selected. A new task comes before them all, so a line typed to be made is.
// A line that begins with / is an order for the desk, and lists them all (slash.ts).

type Row = FoundTask | { kind: 'new' } | { kind: 'slash'; o: Slash } | { kind: 'else'; f: Found; group: string } | { kind: 'all'; view: 'cleared' | 'trash'; n: number; group: string }

/** So many of a kind, and so many in all, under what can be started. */
const [EACH, MOST] = [3, 12]
const GROUP: Record<FoundKind, string> = { entry: 'More tasks', couch: 'Off the couch list', cleared: 'Cleared', trash: 'Trash', chore: 'Chores', event: 'Calendar', ledger: 'Ledgers', section: 'Sections', superset: 'Supersets', market: 'Market', recipe: 'Recipes', rule: 'House rules' }
const ICON: Partial<Record<FoundKind, Icon>> = { chore: Broom, event: CalendarBlank, ledger: Book, section: Book, superset: Repeat, market: Storefront, recipe: Notepad, rule: Scroll }
const UNDER: Record<Hit['in'], string> = { notes: 'Notes', checklist: 'Checklist', switch: 'Switch when', about: 'Says' }

/** Everything else a line finds, one kind after the other, the likeliest kind first. */
export function elsewhere(s: MayorlyState, query: string, shown: FoundTask[]): Row[] {
  const { found, total } = searchAll(s, query, { now: Date.now(), each: EACH, limit: MOST, but: new Set(shown.map((f) => (f.kind === 'entry' ? f.entry.id : f.item.id))) })
  const groups = new Map<string, Row[]>()
  for (const f of found) {
    const open = (f.kind === 'entry' || f.kind === 'couch') && !f.off
    const n = total[f.kind] ?? 0
    const group = open ? (f.hit ? 'In notes and checklists' : GROUP.entry) : n > EACH ? `${GROUP[f.kind]}, ${EACH} of ${n.toLocaleString()}` : GROUP[f.kind]
    groups.set(group, [...(groups.get(group) ?? []), { kind: 'else', f, group }])
  }
  for (const [group, rows] of groups) {
    const kind = rows[0].kind === 'else' ? rows[0].f.kind : null
    if ((kind === 'cleared' || kind === 'trash') && total[kind]! > EACH) rows.push({ kind: 'all', view: kind, n: total[kind]!, group })
  }
  return [...groups.values()].flat()
}

const rowId = (i: number) => `find-row-${i}`
const titleOf = (f: FoundTask) => (f.kind === 'entry' ? f.entry.title : f.item.title)

export function Find({ s, close }: { s: MayorlyState; close: () => void }) {
  const [text, setText] = useDraft('find', 'find-input')
  const [picked, setPicked] = useState(0)
  const [list, setList] = useState<Pasted | null>(null)
  const query = text.trim()
  // Always a task here: Find starts what it makes, or adds it with Shift+Enter; orders to the clerk go to Capture.
  const create = useMemo(() => plan(text, s, { tasks: true }), [text, s])
  const rows = useMemo<Row[]>(() => {
    if (query.startsWith('/')) return slashList(text).map((o) => ({ kind: 'slash', o }))
    const found = findTasks(s, query)
    const exact = found.some((f) => titleOf(f).toLowerCase() === query.toLowerCase())
    return [...found, ...(query && !exact ? [{ kind: 'new' } as const] : []), ...(query ? elsewhere(s, query, found) : [])]
  }, [s, text, query])
  const at = Math.min(picked, Math.max(0, rows.length - 1))
  // With nothing typed the list starts with what was used last, and says so.
  const recent = query ? 0 : recentTasks(s).length

  // A row the keys come to is brought into view; one the pointer is on is in view.
  const byKey = useRef(false)
  useEffect(() => { if (byKey.current) reveal(document.getElementById(rowId(at))) }, [at])

  const write = (t: string) => {
    setText(t)
    setPicked(0)
    document.getElementById('find-input')?.focus()
  }
  const start = (row: Row | undefined) => {
    if (!row) return
    if (row.kind === 'slash') {
      const does = slashEnter(row.o, text)
      if ('type' in does) return write(does.type)
      const { run } = plan(does.run, s, { tasks: true })
      // It says itself what is wrong with it.
      if (!run) return write(does.run)
      run()
      setText('')
      return close()
    }
    // The deck comes up in this box's place, so nothing closes in between.
    if ((row.kind === 'else' && (row.f.kind !== 'entry' && (row.f.kind !== 'couch' || row.f.off))) || row.kind === 'all') {
      setText('')
      if (row.kind === 'all') openHistory({ view: row.view, query })
      else openFound(row.f)
      return
    }
    if (row.kind === 'else') dispatch(row.f.kind === 'couch' ? { type: 'desk/select', leisureId: row.f.id } : { type: 'desk/select', entryId: row.f.id, ledgerId: row.f.ledgerId })
    else if (row.kind === 'entry') dispatch({ type: 'desk/select', entryId: row.entry.id, ledgerId: row.entry.ledgerId })
    else if (row.kind === 'leisure') dispatch({ type: 'desk/select', leisureId: row.item.id })
    else {
      const go = create.start ?? create.run
      if (!go) return
      go()
    }
    setText('')
    close()
  }

  // Filed as the capture box files it, the desk left alone. An order (/hold) just runs.
  const add = () => {
    if (!query || !create.run) return
    create.run()
    setText('')
    close()
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') return close()
    const lit = rows[at]
    if (e.key === 'Tab' && !e.shiftKey && lit?.kind === 'slash' && slashTo(lit.o, text) !== text) return e.preventDefault(), write(slashTo(lit.o, text))
    const action = actionFor(e.nativeEvent, 'find', s.settings)
    if (!action || ((action === 'find.start' || action === 'find.add') && e.repeat)) return
    e.preventDefault()
    recordUse(action)
    if (action === 'find.start' || (action === 'find.add' && lit?.kind === 'slash')) start(lit)
    else if (action === 'find.add') add()
    else if (rows.length) byKey.current = true, setPicked((at + (action === 'find.down' ? 1 : rows.length - 1)) % rows.length)
  }

  const tz = s.settings.calendar.tz
  const past = (t: number) => pastText(dayAt(t, tz), dayAt(Date.now(), tz)).replace('Today', 'today')
  /** Where one is, and since or from when. */
  const placeOf = (f: Found): string =>
    f.off ? `Taken off ${past(f.at!)}` : f.kind === 'cleared' ? `Cleared ${past(f.at!)}` : f.kind === 'trash' ? `Deleted ${past(f.at!)}`
      : f.kind === 'event' ? `${f.at! > Date.now() ? dueText(f.at!, Date.now(), tz).text : past(f.at!)}${f.place === 'Calendar' ? '' : `, ${f.place}`}` : f.place
  /** What Enter does with the row it is on. */
  const does = (row: Row | undefined): string => (!row || row.kind === 'entry' || row.kind === 'leisure' ? 'Start' : row.kind === 'slash' ? ('type' in slashEnter(row.o, text) ? 'Write it' : 'Run') : row.kind === 'new' ? 'Create and start' : row.kind === 'all' ? 'Open them in the history' : opens(row.f))

  const label = (id: string) => keysFor(id, s.settings).map(keyLabel).join(' / ')
  const coins = balance(s)

  if (list) return <ListCard list={list} close={close} />

  return (
    <Box
      label="Find or start"
      close={close}
      className="capture find"
      initial={{ opacity: 0, y: -18, scale: 0.86, rotate: 2 }}
      animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
      exit={{ opacity: 0, y: -12, scale: 0.96, transition: { duration: 0.15 } }}
      transition={{ type: 'spring', stiffness: 520, damping: 18 }}
    >
      <label className="capture-label caps" htmlFor="find-input">Find or start</label>
      <div className="capture-line">
        <MagnifyingGlass size={18} weight="bold" className="capture-caret" aria-hidden />
        <input
          id="find-input"
          autoFocus
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls="find-list"
          aria-activedescendant={rows.length ? rowId(at) : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setPicked(0)
          }}
          onKeyDown={onKey}
          onPaste={(e) => {
            const words = e.clipboardData.getData('text')
            const found = isList(words) ? pasted(s, words, text, Date.now(), () => crypto.randomUUID()) : null
            if (!found) return
            e.preventDefault()
            setText('')
            setList(found)
          }}
          placeholder="Search everything, or type a new task. / gives orders"
        />
      </div>
      <div className="capture-under">
        {rows.length === 0 ? (
          <p className={`capture-preview ${query ? `tone-${create.tone}` : ''}`}>{query ? create.text : 'Nothing open yet. Type a task to create and start it, or / for orders.'}</p>
        ) : (
          <ul className="find-list is-all" id="find-list" role="listbox" aria-label={query.startsWith('/') ? 'Orders' : query ? 'What was found' : 'Tasks'}>
            {rows.map((row, i) => {
              const key = row.kind === 'entry' ? row.entry.id : row.kind === 'leisure' ? row.item.id : row.kind === 'else' ? `${row.f.kind}:${row.f.id}` : row.kind === 'all' ? `all:${row.view}` : row.kind === 'slash' ? row.o.name : 'new'
              const props = {
                id: rowId(i),
                role: 'option' as const,
                'aria-selected': i === at,
                className: `find-row ${i === at ? 'is-on' : ''}`,
                onPointerMove: () => { byKey.current = false; setPicked(i) },
                style: { '--i': i } as React.CSSProperties,
                onClick: () => start(row),
                ...tip('find.start', 'start the highlighted task; the arrows move it'),
              }
              const before = rows[i - 1]
              const heading = row.kind === 'else' || row.kind === 'all'
                ? (before && 'group' in before && before.group === row.group ? null : row.group)
                : recent === 0 ? null : i === 0 ? 'Recent' : i === recent ? 'Flow' : null
              const titled = (li: React.ReactNode) => (
                <Fragment key={key}>
                  {heading && <li role="presentation" className="find-section caps">{heading}</li>}
                  {li}
                </Fragment>
              )
              if (row.kind === 'slash') return <li key={key} {...props} className={`${props.className} slash-row`} {...tip('find.start', 'give the highlighted order; the arrows move it')}><SlashLine o={row.o} s={s} /></li>
              if (row.kind === 'new') {
                return (
                  <li key={key} {...props}>
                    <Plus size={14} weight="bold" className="find-code" aria-hidden />
                    <span className="find-title">Create and start</span>
                    <span className={`find-meta tone-${create.tone}`}>{create.text}</span>
                  </li>
                )
              }
              if (row.kind === 'leisure') {
                const onCouch = s.desk.block?.leisureId === row.item.id
                return titled(
                  <li {...props}>
                    <span className="find-code">COUCH</span>
                    <span className="find-title">{titleShown(row.item.title)}</span>
                    <span className={`find-meta ${coins < COUCH_COINS_PER_TOMATO ? 'tone-error' : ''}`}>
                      {onCouch ? 'On the desk' : coins < COUCH_COINS_PER_TOMATO ? 'No coin' : `${COUCH_COINS_PER_TOMATO} coin`}
                    </span>
                  </li>,
                )
              }
              if (row.kind === 'all') {
                return titled(
                  <li {...props} {...tip('find.start', 'see all of them; the arrows move the highlight')}>
                    <ArrowRight size={14} weight="bold" className="find-code" aria-hidden />
                    <span className="find-title">All {row.n.toLocaleString()} of them</span>
                    <span className="find-meta">{row.view === 'trash' ? 'Trash' : 'History'}</span>
                  </li>,
                )
              }
              if (row.kind === 'else') {
                const { f } = row
                const Mark = ICON[f.kind]
                return titled(
                  <li {...props} className={`${props.className} ${f.hit ? 'has-hit' : ''}`} {...tip('find.start', 'open the highlighted one; the arrows move it')}>
                    {Mark ? <Mark size={15} className="find-code" aria-hidden /> : <span className="find-code">{f.kind === 'couch' ? 'COUCH' : s.ledgers.find((l) => l.id === f.ledgerId)?.code ?? 'TRAY'}</span>}
                    <span className="find-both">
                      <span className="find-title">{titleShown(f.title)}</span>
                      {f.hit && <span className="find-hit">{UNDER[f.hit.in]}: {f.hit.pieces.map((p, n) => (p.on ? <mark key={n}>{p.text}</mark> : p.text))}</span>}
                    </span>
                    <span className="find-meta">{placeOf(f)}</span>
                  </li>,
                )
              }
              const ledger = s.ledgers.find((l) => l.id === row.entry.ledgerId)
              const onDesk = s.desk.block?.entryId === row.entry.id
              return titled(
                <li {...props}>
                  <span className="find-code">{ledger?.code ?? 'TRAY'}</span>
                  <span className="find-title">{titleShown(row.entry.title)}</span>
                  <span className="find-meta">{onDesk ? 'On the desk' : [levelText(row.entry.level), row.entry.due ? dueText(row.entry.due, Date.now(), s.settings.calendar.tz).text : '', row.entry.estimateMin ? `${row.entry.estimateMin}m` : ''].filter(Boolean).join(', ')}</span>
                </li>,
              )
            })}
          </ul>
        )}
        {rows.length > 0 && query.startsWith('/') && /\s/.test(query) && <p className={`capture-preview tone-${create.tone}`} aria-live="polite">{create.text}</p>}
        <footer className="hint-row">
          <span role="status"><i className="key">{label('find.start')}</i> {does(rows[at])}</span>
          {query && !query.startsWith('/') && create.run && <span><i className="key">{label('find.add')}</i> Add, not start</span>}
          <span><i className="key">{label('find.up')}</i> <i className="key">{label('find.down')}</i> Choose</span>
          {rows[at]?.kind === 'slash' && <span><i className="key">Tab</i> Complete</span>}
          <span><i className="key">Esc</i> Close</span>
        </footer>
      </div>
    </Box>
  )
}
