import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CaretDown, CaretRight, DownloadSimple } from '@phosphor-icons/react'
import type { MayorlyState } from '@core/index'
import { counted, joined, planOf, read, whatItWas, type Choice, type Choices, type Field, type GroupPlan, type ImportFile, type Plan, type Read, type To } from '../../../shared/import'
import { dayKey } from '../../../shared/windows'
import '../styles/import.css'
import { Check } from './SettingsParts'
import { ui9Frame } from './ui9'

// Moving in: what a file or a pasted list from another app comes to, seen before any of it is made. What the file was, each
// of its projects beside the ledger it goes to, what is here already or done, and what could not be read. It is given all it
// shows and makes nothing itself: `onImport` hands on the plan (shared/import/plan.ts).

/** The columns worth choosing by hand, as they are called here. */
const COLUMNS: [Field, string][] = [['title', 'Title'], ['notes', 'Notes'], ['group', 'Project'], ['due', 'Due'], ['notBefore', 'Not before'], ['estimate', 'Estimate'], ['priority', 'Priority'], ['tags', 'Tags'], ['status', 'Done'], ['checklist', 'Checklist']]
/** The most lines of what could not be read that are shown. */
const MOST = 100

const wordOf = (to: To) => (to.kind === 'ledger' ? `ledger:${to.id}` : to.kind)
const toOf = (word: string): To => (word.startsWith('ledger:') ? { kind: 'ledger', id: word.slice(7) } : { kind: word as 'new' })

export interface ImportCardProps {
  s: MayorlyState
  /** What `read` made of it. */
  read: Read
  /** The file's name, or how it came: "Pasted". */
  from: string
  onImport: (plan: Plan) => void
  onCancel: () => void
  /** A table read again, with the columns the person says. Without it they cannot be changed. */
  onChoice?: (choice: Choice) => void
  /** Mayorly's own data: put together with what is here, or in the place of it. Without it such a file is only named. */
  onMayorly?: (state: unknown, how: 'merge' | 'replace') => void
}

export function ImportCard({ s, read: got, from, onImport, onCancel, onChoice, onMayorly }: ImportCardProps) {
  const [now] = useState(() => Date.now())
  const [choices, setChoices] = useState<Choices>({})
  const [open, setOpen] = useState<'unread' | 'columns' | null>(null)
  const [sel, setSel] = useState(0)
  const [sent, setSent] = useState(false)
  const card = useRef<HTMLElement>(null)
  const plan = useMemo(() => planOf(s, got, choices, now), [s, got, choices, now])
  const groups = plan.groups
  const at = Math.min(sel, groups.length - 1)
  const coming = plan.tasks + plan.chores + plan.recipes
  const already = plan.groups.reduce((n, g) => n + g.here, 0)
  const done = plan.groups.reduce((n, g) => n + g.done, 0)
  const repeating = got.rows.some((r) => r.repeat?.as && !r.done)

  const change = (more: Partial<Choices>) => setChoices((c) => ({ ...c, ...more }))
  const send = (g: GroupPlan, to: To) => change({ to: { ...choices.to, [g.key]: to } })
  const ways = (g: GroupPlan): To[] => [...s.ledgers.map((l): To => ({ kind: 'ledger', id: l.id })), ...(g.name !== null && (plan.room > 0 || g.to.kind === 'new') ? [{ kind: 'new' } as To] : []), { kind: 'tray' }, { kind: 'skip' }]
  const turn = (g: GroupPlan, by: 1 | -1) => {
    const all = ways(g)
    const i = all.findIndex((x) => wordOf(x) === wordOf(g.to))
    send(g, all[(i + by + all.length) % all.length])
  }
  const go = () => {
    if (!coming || sent) return
    setSent(true)
    onImport(plan)
  }

  useEffect(() => card.current?.focus(), [])
  useEffect(() => {
    card.current?.querySelectorAll('.import-group')[at]?.scrollIntoView({ block: 'nearest' })
  }, [at])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Nothing of it is for the deck underneath.
      e.stopPropagation()
      const on = document.activeElement as HTMLElement | null
      if (e.key === 'Escape') {
        e.preventDefault()
        // A list that has the cursor gives it back first.
        if (on instanceof HTMLSelectElement) card.current?.focus()
        else onCancel()
        return
      }
      if (e.key === 'Tab') {
        const all = [...(card.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select, input') ?? [])]
        const i = on ? all.indexOf(on) : -1
        const next = e.shiftKey ? (i <= 0 ? all.length - 1 : -1) : i === all.length - 1 ? 0 : -1
        // Round the card, never out of it and into the deck.
        if (next >= 0) {
          e.preventDefault()
          all[next]?.focus()
        }
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) {
        if (e.key === 'Enter' && !e.altKey) {
          e.preventDefault()
          go()
        }
        return
      }
      // A list or a button reached with Tab has its own keys.
      if (on && on !== card.current && card.current?.contains(on)) return
      const step = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[e.key]
      const way = ({ ArrowRight: 1, l: 1, ArrowLeft: -1, h: -1 } as const)[e.key as 'l']
      if (e.key === 'Enter') go()
      else if (step && groups.length) setSel(Math.max(0, Math.min(groups.length - 1, at + step)))
      else if (way && groups[at]) turn(groups[at], way)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const own = got.state !== undefined
  const table = onChoice ? got.table : undefined
  const frame = ui9Frame('ui9.panel.wood', 2)
  const left = plan.out.done + plan.out.here + plan.out.before + plan.out.twice + plan.out.skip

  return createPortal(
    <div className="keymap-wrap" role="dialog" aria-modal="true" aria-label="Import">
      <section ref={card} tabIndex={-1} className={`whatsnew import-card ${frame ? 'is-framed' : ''}`} style={frame}>
        <header className="whatsnew-head">
          <DownloadSimple size={20} weight="fill" />
          <h2 className="keymap-title">Import</h2>
        </header>
        <p className="import-what">{own ? 'Mayorly, its own data' : got.rows.length ? whatItWas(got) : got.problem ?? 'No tasks were found.'}</p>
        <p className="field-help import-from">
          {from}
          {!own && got.rows.length > 0 && `: ${coming === got.rows.length ? 'all to bring in' : `${coming.toLocaleString('en-US')} to bring in, ${left.toLocaleString('en-US')} left out`}.`}
        </p>

        {own ? (
          <p className="field-help import-own">Merge keeps what is here and adds what the file has. Replace puts the file in the place of what is here. A copy of what is here goes to backups first.</p>
        ) : (
          <>
            {groups.length > 0 && (
              <ul className="import-groups" aria-label="Where each project goes">
                {groups.map((g, i) => (
                  <li key={g.key} className={`import-group ${i === at ? 'is-selected' : ''} ${g.to.kind === 'skip' || !g.coming ? 'is-out' : ''}`} onPointerDown={() => setSel(i)}>
                    <span className="import-name">{g.name ?? 'In no project'}</span>
                    <span className="import-count mono num">{g.coming.toLocaleString('en-US')}</span>
                    <select
                      className="import-to"
                      aria-label={`${g.name ?? 'In no project'}: where its tasks go`}
                      value={wordOf(g.to)}
                      onFocus={() => setSel(i)}
                      onChange={(e) => send(g, toOf(e.target.value))}
                    >
                      {ways(g).map((w) => (
                        <option key={wordOf(w)} value={wordOf(w)}>{w.kind === 'ledger' ? s.ledgers.find((l) => l.id === w.id)?.name : w.kind === 'new' ? 'A new ledger' : w.kind === 'tray' ? 'The tray' : 'Leave them out'}</option>
                      ))}
                    </select>
                    <span className="import-first">{g.first.join(', ') || (g.to.kind === 'skip' ? 'Left out' : 'Nothing new in it')}</span>
                  </li>
                ))}
              </ul>
            )}
            {plan.room === 0 && groups.some((g) => g.name !== null && g.to.kind === 'tray') && <p className="field-help">The shelf is full. What goes to the tray keeps its project's name in front, and one ledger can take several projects.</p>}

            {(done > 0 || already > 0 || repeating) && (
              <div className="import-ticks">
                {already > 0 && <Check label={`Also ${already === 1 ? 'the one' : `the ${already.toLocaleString('en-US')}`} you have already`} value={choices.again === true} onChange={(again) => change({ again })} />}
                {done > 0 && <Check label={`Also ${done === 1 ? 'the one that is' : `the ${done.toLocaleString('en-US')} that are`} done`} value={choices.done === true} onChange={(v) => change({ done: v })} />}
                {repeating && (
                  <label className="import-repeats"><span>What repeats</span>
                    <select value={choices.repeats ?? 'task'} onChange={(e) => change({ repeats: e.target.value as 'task' | 'back' | 'once' })}>
                      <option value="task">comes back as a task</option>
                      <option value="back">is a chore, or a recipe for work</option>
                      <option value="once">is a task to do once</option>
                    </select>
                  </label>
                )}
              </div>
            )}

            {table && (
              <div className="import-more">
                <button type="button" className="btn ghost small" aria-expanded={open === 'columns' || !got.rows.length} onClick={() => setOpen(open === 'columns' ? null : 'columns')}>
                  {open === 'columns' || !got.rows.length ? <CaretDown size={12} /> : <CaretRight size={12} />} Columns
                </button>
                {(open === 'columns' || !got.rows.length) && (
                  <div className="import-columns">
                    {COLUMNS.map(([field, label]) => (
                      <label key={field} className="field">
                        <span className="field-label caps">{label}</span>
                        <select
                          value={table.columns[field] ?? ''}
                          onChange={(e) => {
                            const { [field]: _, ...rest } = table.columns
                            onChoice!({ columns: e.target.value === '' ? rest : { ...rest, [field]: Number(e.target.value) }, dayFirst: table.dayFirst ?? undefined })
                          }}
                        >
                          <option value="">None</option>
                          {table.header.map((h, i) => <option key={i} value={i}>{`${h}${table.sample[0]?.[i] ? `: ${table.sample[0][i].slice(0, 40)}` : ''}`}</option>)}
                        </select>
                      </label>
                    ))}
                    {table.dayFirst !== null && <Check label="Dates have the day before the month" value={table.dayFirst} onChange={(dayFirst) => onChoice!({ columns: table.columns, dayFirst })} />}
                  </div>
                )}
              </div>
            )}

            {got.unread.length > 0 && (
              <div className="import-more">
                <button type="button" className="btn ghost small" aria-expanded={open === 'unread'} onClick={() => setOpen(open === 'unread' ? null : 'unread')}>
                  {open === 'unread' ? <CaretDown size={12} /> : <CaretRight size={12} />} {counted(got.unread.length, 'thing')} that could not be read
                </button>
                {open === 'unread' && (
                  <ul className="import-unread">
                    {got.unread.slice(0, MOST).map((u, i) => (
                      <li key={i}>
                        <span className="mono num">{u.line || ''}</span>
                        <span>{u.text}<em>{u.why}</em></span>
                      </li>
                    ))}
                    {got.unread.length > MOST && <li><span /><span>{`${(got.unread.length - MOST).toLocaleString('en-US')} more`}</span></li>}
                  </ul>
                )}
              </div>
            )}
            {(got.left.length > 0 || plan.short.length > 0) && <p className="field-help">{[...plan.short, ...(got.left.length ? [`Not brought along: ${got.left.join(', ').toLowerCase()}.`] : [])].join(' ')}</p>}
          </>
        )}

        <footer className="whatsnew-foot">
          <span className="field-help">{groups.length > 1 && !own ? 'Up and down pick a project, left and right where it goes' : ''}</span>
          <span className="import-acts">
            <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
            {own ? onMayorly && (
              <>
                <button type="button" className="btn" disabled={sent} onClick={() => (setSent(true), onMayorly(got.state, 'replace'))}>Replace</button>
                <button type="button" className="btn primary" disabled={sent} onClick={() => (setSent(true), onMayorly(got.state, 'merge'))}>Merge</button>
              </>
            ) : <button type="button" className="btn primary" disabled={!coming || sent} onClick={go}>{sent ? 'Importing' : coming ? `Import ${coming.toLocaleString('en-US')}` : 'Import'}</button>}
          </span>
        </footer>
      </section>
    </div>,
    document.body,
  )
}

/** The card over files that were picked or dropped: they are read here, together, and one table again when its columns are changed. */
export function ImportFiles({ s, files, ...rest }: { files: ImportFile[] } & Pick<ImportCardProps, 's' | 'onImport' | 'onCancel' | 'onMayorly'>) {
  const [choice, setChoice] = useState<Choice>({})
  const tz = s.settings.calendar.tz
  const [now] = useState(() => Date.now())
  const got = useMemo(() => joined(files.map((f) => read(f.text, f.name, { today: dayKey(now, tz), tz }, files.length === 1 ? choice : {}))), [files, choice, now, tz])
  const from = files.length === 1 ? files[0].name || 'Pasted' : `${files.length} files`
  return <ImportCard s={s} read={got} from={from} onChoice={files.length === 1 ? setChoice : undefined} {...rest} />
}
