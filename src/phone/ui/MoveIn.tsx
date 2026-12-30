import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { CaretDown, CaretRight, ClockCounterClockwise, FileCsv, FileMd, FileText } from '@phosphor-icons/react'
import { counted, doneWords, joined, planOf, read, remindersWord, takenBack, whatItWas, type Choice, type Choices, type Field, type GroupPlan, type ImportFile, type Plan } from '../../shared/import'
import { dayKey } from '../../shared/windows'
import { appleReminders, hasReminders, openDatesSettings } from '../dates'
import { captured, refuse, tap } from '../feel'
import { ACCEPT, fileOf, filesOf, HANDED, handOver, ownIn, toOf, waysFor, wordOf, type OutKind } from '../movein'
import { platformName, web } from '../platform'
import { ImportSession } from '../../renderer/src/lib/importSession'
import { ImportSources, Waiting } from '../../renderer/src/lib/ImportSources'
import { openLink } from '../../renderer/src/lib/Linked'
import { phoneImports } from '../google'
import { actAll, current, currentEngine, useMayorly } from '../store'
import { Sheet, Toggle, useOpen } from './parts'
import { Over, Pick, useSaid } from './SetupParts'

// Moving in and out on the iPhone. What comes from another app is seen before any of it is made, as in the deck's card
// (deck/ImportCard.tsx): what the file was, where each of its projects goes, what is here already, and what could not be read.

const plain = (err: unknown) => (err instanceof Error ? err.message : String(err))

// ------------------------------------------------------------------ out

const OUT: { kind: OutKind; title: string; sub: string; icon: typeof FileCsv }[] = [
  { kind: 'all', title: 'Everything', sub: 'One file, JSON, that Mayorly takes back in', icon: FileText },
  { kind: 'tasks', title: 'Tasks, for a spreadsheet', sub: 'CSV: each task, its ledger, days, notes and time', icon: FileCsv },
  { kind: 'markdown', title: 'Tasks, as text', sub: 'Markdown: a list for each ledger, with boxes', icon: FileMd },
  { kind: 'time', title: 'Time log', sub: 'CSV: a line for each run of the timer', icon: ClockCounterClockwise },
]

export function MoveOut({ onClose }: { onClose: () => void }) {
  const [note, say] = useSaid()
  // Built and handed over within the tap: iOS opens its sheet for nothing that comes later.
  const out = (kind: OutKind) => {
    tap()
    handOver(fileOf(current(), kind, Date.now())).then((how) => HANDED[how] && say(HANDED[how]), (err) => { refuse(); say(`That did not work: ${plain(err)}`) })
  }
  return (
    <Sheet title="Take your data out" onClose={onClose}>
      <p className="help setup-lead">A file of your own, {web ? 'saved in your downloads' : 'to save in Files or send to another app'}. Nothing here changes.</p>
      {note}
      <div className="list">
        {OUT.map(({ kind, title, sub, icon: Icon }) => (
          <div key={kind} className="row setup-line">
            <button type="button" className="setup-open" onClick={() => out(kind)}>
              <span className="setup-mark" aria-hidden><Icon size={20} /></span>
              <span className="row-main"><span className="row-title">{title}</span><span className="row-sub">{sub}</span></span>
            </button>
          </div>
        ))}
      </div>
      <p className="help">Not in it: AI keys, sign-ins, and sounds you uploaded on a computer.</p>
    </Sheet>
  )
}

// ------------------------------------------------------------------ in

const online = phoneImports()

export function MoveIn({ onClose }: { onClose: () => void }) {
  return <Sheet title="Bring your tasks with you" onClose={onClose}><Sources /></Sheet>
}

/** The welcome owns its footer and goes on to ledgers after import or Start fresh. */
export function Sources({ next, onFinished }: { next?: () => void; onFinished?: (done: boolean) => void }) {
  const [open, show, close] = useOpen<ImportFile[]>()
  const [note, say, clear] = useSaid()
  const [finished, setFinished] = useState(false)
  const finish = (value: boolean) => { setFinished(value); onFinished?.(value) }
  const [session] = useState(() => new ImportSession())
  const transfer = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot)
  useEffect(() => session.clear, [session])
  useEffect(() => {
    if (!transfer || transfer.waiting) return
    if (transfer.files) show(transfer.files)
    if (transfer.note) say(transfer.note)
    session.clear()
  }, [transfer, session, show, say])
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const pick = async (picked: File[]) => {
    // The same file picked again is news too.
    if (file.current) file.current.value = ''
    if (!picked.length) return
    setBusy(true)
    try {
      show(await filesOf(picked))
    } catch (err) {
      refuse()
      say(plain(err))
    } finally {
      setBusy(false)
    }
  }
  /** The open ones of Apple's Reminders, seen like any file. iOS asks first, where it never was. */
  const reminders = async () => {
    setBusy(true)
    try {
      const r = await appleReminders()
      if (r.file) return show([r.file])
      if (r.access !== 'authorized' || r.error) refuse()
      say(remindersWord(r, 'iPhone') ?? '', r.access === 'denied' || r.access === 'writeOnly' ? openDatesSettings : undefined, 'Open Settings')
    } finally {
      setBusy(false)
    }
  }
  const bring = (plan: Plan) => {
    currentEngine().snapshot('before-import')
    actAll(plan.actions)
    captured()
    finish(true)
    say(doneWords(plan), () => {
      finish(false)
      const back = takenBack(plan, current())
      actAll(back)
      say(back.length ? 'Taken back. The tasks are in the trash.' : 'There was nothing left to take back.')
    })
    close()
  }
  const own = (state: unknown, how: 'merge' | 'replace') => {
    const { message, back } = ownIn(currentEngine(), state, how)
    if (back) captured()
    else refuse()
    say(message, back && (() => { back(); say('Everything is as it was before.') }))
    close()
  }
  return (
    <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void pick([...e.dataTransfer.files]) }}>
      {note}
      {finished && <p className="help">Look in the tray and your ledgers, or bring in another list.</p>}
      {transfer?.waiting ? <Waiting cancel={session.clear} /> : busy ? <p role="status">Reading tasks</p> : <ImportSources phone connection={online}
        sign={(app, pass) => { clear(); session.start(online, app, pass, !!next) }} open={openLink}
        device={hasReminders() ? { platform: 'ios', ids: ['reminders'] } : { platform: platformName, ids: [] }}
        local={() => { tap(); clear(); void reminders() }} files={show} fresh={!finished ? next : undefined}
        choose={() => { tap(); clear(); file.current?.click() }} />}
      <input ref={file} type="file" multiple accept={ACCEPT} hidden aria-hidden tabIndex={-1} onChange={(e) => void pick([...(e.target.files ?? [])])} />
      {!web && <p className="help">Mayorly can also find Things on a Mac, Microsoft To Do on Windows and Obsidian on a computer.</p>}
      {!next && <p className="help">A file Mayorly wrote itself comes back whole. Choose Everything in Take your data out.</p>}
      <Over>{open && <Preview key={`import-${open.n}`} files={open.it} onImport={bring} onOwn={own} onClose={close} />}</Over>
    </div>
  )
}

/** The columns worth choosing by hand, as they are called here. */
const COLUMNS: [Field, string][] = [['title', 'Title'], ['notes', 'Notes'], ['group', 'Project'], ['section', 'Section'], ['due', 'Due'], ['notBefore', 'Not before'], ['estimate', 'Estimate'], ['priority', 'Priority'], ['tags', 'Tags'], ['status', 'Done'], ['checklist', 'Checklist']]
/** The most lines of what could not be read that are shown. */
const MOST = 100
const many = (n: number) => n.toLocaleString('en-US')

/** What it comes to, and nothing made of it yet. A swipe down is Cancel. */
function Preview({ files, onImport, onOwn, onClose }: { files: ImportFile[]; onImport: (plan: Plan) => void; onOwn: (state: unknown, how: 'merge' | 'replace') => void; onClose: () => void }) {
  const s = useMayorly()
  const [now] = useState(() => Date.now())
  const [choice, setChoice] = useState<Choice>({})
  const [choices, setChoices] = useState<Choices>({})
  const [open, setOpen] = useState<'unread' | 'columns' | null>(null)
  const sent = useRef(false)
  const tz = s.settings.calendar.tz
  const got = useMemo(() => joined(files.map((f) => read(f.text, f.name, { today: dayKey(now, tz), tz }, files.length === 1 ? choice : {}))), [files, choice, now, tz])
  const live = useMemo(() => planOf(s, got, choices, now), [s, got, choices, now])
  // As it was while it could still be changed: once it is in, all of it is here already.
  const last = useRef(live)
  if (!sent.current) last.current = live
  const plan = last.current
  const { groups } = plan
  const own = got.state !== undefined
  const coming = plan.tasks + plan.chores + plan.recipes
  const already = groups.reduce((n, g) => n + g.here, 0)
  const done = groups.reduce((n, g) => n + g.done, 0)
  const repeating = got.rows.some((r) => r.repeat?.as && !r.done)
  const change = (more: Partial<Choices>) => { tap(); setChoices((c) => ({ ...c, ...more })) }
  const table = files.length === 1 ? got.table : undefined
  const once = (go: () => void) => { if (!sent.current) { sent.current = true; go() } }
  const from = files.length > 1 ? `${files.length} files` : files[0].name || 'Pasted'

  const more = (what: 'unread' | 'columns', label: string, shown = open === what) => (
    <button type="button" className="setup-more" aria-expanded={shown} onClick={() => { tap(); setOpen(open === what ? null : what) }}>{shown ? <CaretDown size={14} /> : <CaretRight size={14} />}{label}</button>
  )
  return (
    <Sheet title="Import" className="move-preview" onClose={onClose} done="Cancel">
      <p className="setup-what">{own ? 'Mayorly, its own data' : got.rows.length ? whatItWas(got) : got.problem ?? 'No tasks were found.'}</p>
      <p className="help setup-lead">{from}{!own && got.rows.length > 0 && `: ${coming === got.rows.length ? 'all to bring in' : `${many(coming)} to bring in, ${many(plan.out.done + plan.out.here + plan.out.before + plan.out.twice + plan.out.skip)} left out`}`}{plan.sections > 0 && `, under ${counted(plan.sections, 'new section')}`}.</p>

      {own ? (
        <>
          <p className="help setup-lead">Merge keeps what is here and adds what the file has. Replace puts the file in the place of what is here, on all your devices.</p>
          <div className="setup-acts">
            <button type="button" className="btn white" onClick={() => once(() => onOwn(got.state, 'merge'))}>Merge</button>
            <button type="button" className="btn" onClick={() => once(() => onOwn(got.state, 'replace'))}>Replace</button>
          </div>
        </>
      ) : (
        <>
          {groups.length > 0 && (
            <div className="list" role="list" aria-label="Where each project goes">
              {groups.map((g) => <Group key={g.key} g={g} plan={plan} onTo={(word) => change({ to: { ...choices.to, [g.key]: toOf(word) } })} />)}
            </div>
          )}
          {plan.room === 0 && groups.some((g) => g.name !== null && g.to.kind === 'tray') && <p className="help">The shelf is full. What goes to the tray keeps its project's name in front, and one ledger can take several projects.</p>}

          {(already > 0 || done > 0 || repeating) && (
            <div className="list" style={{ marginTop: 14 }}>
              {already > 0 && <div className="row"><span className="row-main"><span className="row-title">Also {already === 1 ? 'the one' : `the ${many(already)}`} you have already</span></span><Toggle label="Also what you have already" on={choices.again === true} onChange={(again) => change({ again })} /></div>}
              {done > 0 && <div className="row"><span className="row-main"><span className="row-title">Also {done === 1 ? 'the one that is' : `the ${many(done)} that are`} done</span></span><Toggle label="Also what is done" on={choices.done === true} onChange={(v) => change({ done: v })} /></div>}
              {repeating && (
                <label className="setup-group"><span className="row-title">What repeats</span>
                  <Pick value={choices.repeats ?? 'task'} onChange={(e) => change({ repeats: e.target.value as 'task' | 'back' | 'once' })}>
                    <option value="task">comes back as a task</option>
                    <option value="back">is a chore, or a recipe for work</option>
                    <option value="once">is a task to do once</option>
                  </Pick>
                </label>
              )}
            </div>
          )}

          {table && (
            <>
              {more('columns', 'Columns', open === 'columns' || !got.rows.length)}
              {(open === 'columns' || !got.rows.length) && (
                <div className="setup-columns">
                  {COLUMNS.map(([field, label]) => (
                    <label key={field}><span className="label">{label}</span>
                      <Pick
                        value={table.columns[field] ?? ''}
                        onChange={(e) => {
                          const { [field]: _, ...rest } = table.columns
                          setChoice({ columns: e.target.value === '' ? rest : { ...rest, [field]: Number(e.target.value) }, dayFirst: table.dayFirst ?? undefined })
                        }}
                      >
                        <option value="">None</option>
                        {table.header.map((h, i) => <option key={i} value={i}>{`${h}${table.sample[0]?.[i] ? `: ${table.sample[0][i].slice(0, 40)}` : ''}`}</option>)}
                      </Pick>
                    </label>
                  ))}
                  {table.dayFirst !== null && <div className="list"><div className="row"><span className="row-main"><span className="row-title">Dates have the day before the month</span></span><Toggle label="Dates have the day before the month" on={table.dayFirst} onChange={(dayFirst) => setChoice({ columns: table.columns, dayFirst })} /></div></div>}
                </div>
              )}
            </>
          )}

          {got.unread.length > 0 && (
            <>
              {more('unread', `${counted(got.unread.length, 'thing')} that could not be read`)}
              {open === 'unread' && (
                <ul className="setup-unread">
                  {got.unread.slice(0, MOST).map((u, i) => <li key={i}>{u.line ? <span className="num">Line {u.line}. </span> : null}{u.text}<em>{u.why}</em></li>)}
                  {got.unread.length > MOST && <li>{many(got.unread.length - MOST)} more</li>}
                </ul>
              )}
            </>
          )}
          {(got.left.length > 0 || plan.short.length > 0) && <p className="help">{[...plan.short, ...(got.left.length ? [`Not brought along: ${got.left.join(', ').toLowerCase()}.`] : [])].join(' ')}</p>}
          <button type="button" data-field="go" className="btn white setup-save" disabled={!coming} onClick={() => once(() => onImport(live))}>{coming ? `Import ${many(coming)}` : 'Nothing to import'}</button>
        </>
      )}
    </Sheet>
  )
}

function Group({ g, plan, onTo }: { g: GroupPlan; plan: Plan; onTo: (word: string) => void }) {
  const s = useMayorly()
  const name = g.name ?? 'In no project'
  return (
    <div role="listitem" className={`setup-group ${g.to.kind === 'skip' || !g.coming ? 'is-out' : ''}`}>
      <span className="setup-group-name"><span className="row-title">{name}</span><span className="num">{many(g.coming)}</span></span>
      <span className="row-sub">{g.first.join(', ') || (g.to.kind === 'skip' ? 'Left out' : 'Nothing new in it')}</span>
      <Pick aria-label={`${name}: where its tasks go`} value={wordOf(g.to)} onChange={(e) => onTo(e.target.value)}>
        {waysFor(s, plan, g).map((w) => <option key={w.word} value={w.word}>{w.label}</option>)}
      </Pick>
    </div>
  )
}
