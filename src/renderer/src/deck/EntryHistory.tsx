import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowCounterClockwise, ArrowLeft, Check, Trash } from '@phosphor-icons/react'
import { entryActivity, entrySpentMs, entryTomatoes, hitOf, hourCycle, searchEntries, span, TRASH_KEEP_MS, type Entry, type MayorlyState, type Subtask, type TrashedEntry } from '@core/index'
import { actionFor, keymapOpen, recordUse } from '../lib/keymap'
import { lettered } from '../lib/letters'
import { Linked } from '../lib/Linked'
import { Files } from '../lib/Files'
import { FileView } from '../lib/FileView'
import { useListKeys } from '../lib/listkeys'
import { tip } from '../lib/tips'
import { current, dispatch, useNow } from '../store'
import { Tomatoes } from './Tomatoes'
import '../styles/find.css'

// The history: everything ever cleared, with its time, its tomatoes and what it said when it
// was cleared; and the trash, where a deleted entry waits thirty days with all of that. Nothing
// is lost by looking. j and k walk the rows, Enter opens one, u restores (a cleared entry back
// into the flow, a deleted one out of the trash), x deletes, t turns to the trash and back,
// / searches, by the rules of the one search over everything (core/search.ts), Backspace goes back, like from inside a
// ledger.

type View = 'cleared' | 'trash'
const DAY = 86_400_000
const HISTORY_KEYS = ['list.top', 'list.bottom', 'list.trash', 'list.search', 'list.restore', 'list.delete'] as const

/** A few years of it are thousands of rows: a hundred are drawn, and more as you get near the last of them. */
const PAGE = 100
const NEAR = 20

/** How many rows are drawn once the one at `picked` is: never fewer than there were, and never one short of where the keys go next. */
export const drawnFor = (had: number, picked: number): number => (picked + NEAR < had ? had : (Math.floor((picked + NEAR) / PAGE) + 1) * PAGE)

// One a page and not one a row: a formatter costs more than all the rest of the row.
const useFormat = (year = false) => useMemo(() => {
  const f = new Intl.DateTimeFormat(undefined, { ...(year ? { year: 'numeric' } : {}), month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: hourCycle() })
  return (at: number) => f.format(at)
}, [year])

/** `initialOpen`, `initialView` and `initialQuery`: what somebody came for, one of them opened, or what they had searched for. */
export function EntryHistory({ s, ledgerId, initialOpen, initialView = 'cleared', initialQuery = '', back }: { s: MayorlyState; ledgerId?: string; initialOpen?: string; initialView?: View; initialQuery?: string; back: () => void }) {
  // Only the trash has a clock, which counts days. What was cleared stands as it is in this state.
  const now = useNow(60_000)
  const asOf = useMemo(() => Date.now(), [s])
  const when = useFormat()
  const [view, setView] = useState<View>(initialView)
  const [query, setQuery] = useState(initialQuery)
  const [open, setOpen] = useState<string | null>(initialOpen || null)
  const search = useRef<HTMLInputElement>(null)

  const inLedger = (e: Entry) => !ledgerId || e.ledgerId === ledgerId
  const cleared = useMemo(() => s.entries.filter((e) => e.doneAt !== null && inLedger(e)).sort((a, b) => b.doneAt! - a.doneAt!), [s.entries, ledgerId])
  const trash = useMemo(() => s.trash.filter(inLedger).sort((a, b) => b.deletedAt - a.deletedAt), [s.trash, ledgerId])
  const needle = query.trim()
  // The search goes through all of it, drawn or not, and through the other side too, whose number says whether to look there.
  const inCleared = useMemo(() => searchEntries(cleared, needle, s.ledgers), [cleared, needle, s.ledgers])
  const inTrash = useMemo(() => searchEntries(trash, needle, s.ledgers), [trash, needle, s.ledgers])
  const shown: Entry[] = view === 'cleared' ? inCleared : inTrash
  const ids = useMemo(() => shown.map((e) => e.id), [shown])
  const ledger = ledgerId ? s.ledgers.find((l) => l.id === ledgerId) : null

  const restore = useCallback((e: Entry) => dispatch(view === 'trash' ? { type: 'entry/restore', id: e.id } : { type: 'entry/reopen', id: e.id }), [view])
  const remove = useCallback((e: Entry) => dispatch(view === 'trash' ? { type: 'trash/drop', id: e.id } : { type: 'entry/delete', id: e.id }), [view])
  const show = (v: View) => {
    setView(v)
    setOpen(null)
  }

  const { sel, setSel } = useListKeys(ids, ({ action, id }) => {
    const e = id ? shown.find((x) => x.id === id) : undefined
    if (action === 'list.trash') {
      show(view === 'trash' ? 'cleared' : 'trash')
      return true
    }
    if (action === 'list.search') {
      search.current?.focus()
      return true
    }
    if (!e) return false
    if (action === 'list.go') setOpen((o) => (o === e.id ? null : e.id))
    else if (action === 'list.restore') restore(e)
    else if (action === 'list.delete') remove(e)
    else return false
    return true
  })
  useEffect(() => {
    if (initialOpen) setSel(initialOpen)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const pick = useCallback((id: string) => {
    setSel(id)
    setOpen((o) => (o === id ? null : id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Another list starts at its top again; the row the keys are on is drawn in the same go, so it can be scrolled to.
  const list = `${view} ${needle}`
  const [drawn, setDrawn] = useState({ list, n: PAGE })
  const n = drawnFor(drawn.list === list ? drawn.n : PAGE, sel ? ids.indexOf(sel) : -1)
  if (drawn.list !== list || drawn.n !== n) setDrawn({ list, n })
  // And as the end of what is drawn comes near on screen.
  const end = useRef<HTMLLIElement>(null)
  const more = shown.length > n
  useEffect(() => {
    const el = end.current
    const root = el?.closest('.deck-body')
    if (!el || !root) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setDrawn({ list, n: n + PAGE }) }, { root, rootMargin: '0px 0px 800px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [list, n, more])

  // Backspace goes back, as from inside a ledger; not while typing in the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keymapOpen() || e.altKey || e.ctrlKey || e.metaKey) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return
      const st = current()
      const a = st ? actionFor(e, 'shelf', st.settings) : null
      if (a !== 'shelf.back') return
      e.preventDefault()
      recordUse(a)
      back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [back])

  return (
    <section className="history" aria-label="History" {...lettered(true, 'history', HISTORY_KEYS)}>
      <header className="history-head">
        <button type="button" className="btn ghost" onClick={back} {...tip('shelf.back', 'go back')}><ArrowLeft size={14} /> Back</button>
        <h3 className="side-title caps">{ledger ? `${ledger.name}, history` : 'History'}</h3>
        <div className="seg" role="radiogroup" aria-label="Cleared or the trash">
          <button type="button" role="radio" aria-checked={view === 'cleared'} className={view === 'cleared' ? 'on' : ''} onClick={() => show('cleared')} {...(view === 'cleared' ? { 'data-no-letters': '' } : tip('list.trash', 'turn to the cleared'))}>Cleared <span className="mono num dim">{inCleared.length}</span></button>
          <button type="button" role="radio" aria-checked={view === 'trash'} className={view === 'trash' ? 'on' : ''} onClick={() => show('trash')} {...(view === 'trash' ? { 'data-no-letters': '' } : tip('list.trash', 'turn to the trash'))}>Trash <span className="mono num dim">{inTrash.length}</span></button>
        </div>
        <input
          ref={search}
          type="search"
          className="history-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search titles, notes, checklists"
          aria-label="Search the history"
          spellCheck={false}
          {...tip('list.search', 'search the history')}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || e.key === 'Enter') {
              e.currentTarget.blur()
              e.stopPropagation()
            }
          }}
        />
      </header>
      <p className="field-help">
        {view === 'trash'
          ? 'A deleted entry waits here thirty days with its time and its tomatoes, then goes for good. u restores it, x deletes it for good, which Undo can still take back.'
          : 'Everything cleared, with its time, its tomatoes and what it said when it was cleared. u reopens an entry into the flow, x moves it to the trash.'}
        {` j and k walk the rows, Enter opens one, t turns to the ${view === 'trash' ? 'cleared' : 'trash'}, / searches, Backspace goes back.`}
      </p>
      {shown.length === 0 && <p className="dim small">{needle ? (view === 'cleared' && inTrash.length ? 'Nothing cleared matches. There is something in the trash.' : 'Nothing matches.') : view === 'trash' ? 'The trash is empty.' : 'Nothing cleared yet.'}</p>}
      <ol className="flow-list history-list">
        {shown.slice(0, n).map((e) => {
          const t = view === 'trash' ? (e as TrashedEntry) : null
          return (
            <Row
              key={e.id}
              s={s}
              e={e}
              now={asOf}
              left={t ? Math.max(0, Math.ceil((t.deletedAt + TRASH_KEEP_MS - now) / DAY)) : null}
              when={when}
              needle={needle}
              selected={sel === e.id}
              isOpen={open === e.id}
              pick={pick}
              restore={restore}
              remove={remove}
            />
          )
        })}
        {more && <li ref={end} className="dim small" aria-hidden="true">{(shown.length - n).toLocaleString()} more</li>}
      </ol>
    </section>
  )
}

/** One entry. `left`: the days it has in the trash, or null for one that was cleared. Drawn again only as something in it changes. */
const Row = memo(function Row({ s, e, now, left, when, needle, selected, isOpen, pick, restore, remove }: {
  s: MayorlyState
  e: Entry
  now: number
  left: number | null
  when: (at: number) => string
  /** What is searched for: found in its notes, its checklist or its rules, that is shown under the title. */
  needle: string
  selected: boolean
  isOpen: boolean
  pick: (id: string) => void
  restore: (e: Entry) => void
  remove: (e: Entry) => void
}) {
  const t = left !== null
  const code = s.ledgers.find((l) => l.id === e.ledgerId)?.code ?? 'TRY'
  const hit = needle && !isOpen ? hitOf(e, needle, s.ledgers) : null
  return (
    <li className={`row done history-row ${selected ? 'is-selected' : ''} ${isOpen ? 'is-open' : ''}`} data-row={e.id} aria-current={selected ? 'true' : undefined} onClick={() => pick(e.id)}>
      <span className="mono dim row-n">{code}</span>
      <span className="row-title"><Linked text={e.title} /></span>
      <span className="history-when mono num dim">{t ? `deleted ${when((e as TrashedEntry).deletedAt)}, ${left} ${left === 1 ? 'day' : 'days'} left` : `cleared ${when(e.doneAt!)}`}</span>
      <span className="row-time mono num">
        <Tomatoes n={entryTomatoes(s, e.id, now)} showZero />
        {span(entrySpentMs(s, e.id, now))}
      </span>
      <span className="row-actions">
        <button type="button" className="icon-btn" aria-label={t ? `Restore ${e.title}` : `Reopen ${e.title}`} title={t ? 'Restore (u)' : 'Reopen into the flow (u)'} onClick={(ev) => { ev.stopPropagation(); restore(e) }}>
          <ArrowCounterClockwise size={14} />
        </button>
        <button type="button" className="icon-btn" aria-label={t ? `Delete ${e.title} for good` : `Delete ${e.title}`} title={t ? 'Delete for good (x)' : 'To the trash (x)'} onClick={(ev) => { ev.stopPropagation(); remove(e) }}>
          <Trash size={14} />
        </button>
      </span>
      {hit && <span className="history-hit">{hit.pieces.map((p, i) => (p.on ? <mark key={i}>{p.text}</mark> : p.text))}</span>}
      {isOpen && <Detail s={s} e={e} now={now} />}
    </li>
  )
})

/** What the entry says and what the desk recorded on it, oldest at the bottom. */
function Detail({ s, e, now }: { s: MayorlyState; e: Entry; now: number }) {
  const activity = entryActivity(s, e)
  const whenFull = useFormat(true)
  return (
    <div className="history-detail" onClick={(ev) => ev.stopPropagation()}>
      <div>
        <h4 className="field-label caps">Notes</h4>
        <p className="history-notes">{e.notes?.trim() ? <Linked text={e.notes} /> : 'None.'}</p>
        {!!e.files?.length && <h4 className="field-label caps">Pictures and files</h4>}
        <Files task={e} View={FileView} fixed />
        <h4 className="field-label caps">Checklist</h4>
        <Checklist subtasks={e.subtasks} />
      </div>
      <div>
        <h4 className="field-label caps">Record</h4>
        <ol className="history-activity">
          {activity.map((a) => {
            const then = a.kind === 'cleared' && a.snapshot && ((a.snapshot.notes ?? '') !== (e.notes ?? '') || JSON.stringify(a.snapshot.subtasks ?? []) !== JSON.stringify(e.subtasks ?? [])) ? a.snapshot : null
            return (
              <li key={a.id}>
                <span className="mono num dim">{whenFull(a.at)}</span>
                <span>
                  {a.kind === 'focus' ? `Desk, ${span(Math.max(0, (a.segment.end ?? now) - a.at))}` : a.kind === 'created' ? 'Captured' : a.kind === 'cleared' ? 'Cleared' : 'Reopened'}
                  {then && (
                    <span className="history-then">
                      <span className="dim">As it was then: </span>
                      {then.notes?.trim() ? <span className="history-notes"><Linked text={then.notes} /></span> : <span className="dim">no notes</span>}
                      <Checklist subtasks={then.subtasks} />
                    </span>
                  )}
                </span>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}

function Checklist({ subtasks }: { subtasks?: Subtask[] }) {
  if (!subtasks?.length) return <p className="dim small">None.</p>
  return (
    <ul className="history-checklist">
      {subtasks.map((t) => (
        <li key={t.id} className={t.done ? 'done' : ''}>
          <span className="history-tick" aria-label={t.done ? 'Done' : 'Open'}>{t.done ? <Check size={12} /> : null}</span>
          <span><Linked text={t.text} /></span>
        </li>
      ))}
    </ul>
  )
}
