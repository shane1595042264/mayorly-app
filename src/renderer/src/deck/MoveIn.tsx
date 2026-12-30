import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { MayorlyState } from '@core/index'
import { doneWords, joined, read, remindersWord, takenBack, type ImportFile, type Plan, type Read } from '../../../shared/import'
import { openFiles } from '../../../shared/import/archive'
import { together, type Source } from '../../../shared/import/apps'
import { dayKey } from '../../../shared/windows'
import { bridge } from '../bridge'
import { useDialog } from '../lib/a11y'
import { deckImport } from '../lib/importSession'
import { ImportSources, Waiting } from '../lib/ImportSources'
import { setKeymapOpen } from '../lib/keymap'
import { lettered } from '../lib/letters'
import { putAside, toStep } from '../lib/welcome'
import { ImportCard, ImportFiles } from './ImportCard'
import { ui9Frame } from './ui9'

const move = bridge.moveIn
const plain = (e: unknown) => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : 'Try another way.'

function Box({ children, close, drop }: { children: ReactNode; close: () => void; drop: (files: File[]) => void }) {
  const card = useRef<HTMLElement>(null)
  useDialog(card)
  const frame = ui9Frame('ui9.panel.wood', 2)
  return createPortal(
    <div className="keymap-wrap move-wrap" role="dialog" aria-modal="true" aria-label="Bring your tasks with you"
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); drop([...e.dataTransfer.files]) }}>
      <section ref={card} {...lettered(true, 'move')} tabIndex={-1} className={`whatsnew import-card move-card ${frame ? 'is-framed' : ''}`} style={frame}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') { e.preventDefault(); close() }
        }}>
        <header className="whatsnew-head">
          <h2 className="keymap-title">Bring your tasks with you</h2>
          <button className="btn ghost" onClick={close}>Close</button>
        </header>
        {children}
      </section>
    </div>, document.body)
}

/** The same card can stand alone or lead on to choosing ledgers in the welcome. */
export function MoveIn({ s, welcome }: { s: MayorlyState; welcome: boolean }) {
  const [device, setDevice] = useState({ platform: '', ids: [] as string[] })
  const session = useSyncExternalStore(deckImport.subscribe, deckImport.snapshot)
  const waiting = !!session?.waiting
  const [picked, setFiles] = useState<ImportFile[]>()
  const files = picked ?? session?.files
  const [local, setLocal] = useState<{ got: Read; from: string }>()
  const [note, say] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<Plan>()
  const [retry, setRetry] = useState<Source>()
  const next = () => {
    deckImport.clear()
    if (welcome) toStep('ledgers')
    else putAside()
  }
  const close = () => {
    if (welcome && !done) { deckImport.clear(); toStep('hello') }
    else next()
  }
  useEffect(() => {
    move.hold(!waiting)
    return () => move.hold(false)
  }, [waiting])
  useEffect(() => {
    setKeymapOpen(true)
    void move.found().then(setDevice).catch(() => {})
    return () => setKeymapOpen(false)
  }, [])

  const start = async (work: () => Promise<void>) => {
    deckImport.clear()
    setBusy(true)
    say('')
    try { await work() } catch (e) { say(plain(e)) } finally { setBusy(false) }
  }
  const here = async (apps: Source[]) => {
    const tz = s.settings.calendar.tz
    const place = { tz, today: dayKey(Date.now(), tz) }
    setRetry(undefined)
    const reads: Read[] = []
    const issues: string[] = []
    for (const a of apps) {
      let got: Read
      if (a.id === 'reminders' && bridge.dates) {
        const r = await bridge.dates.reminders()
        if (!r.file) { issues.push(remindersWord(r, 'Mac') ?? 'No reminders found.'); continue }
        got = read(r.file.text, r.file.name, place)
      } else got = await move.local(a.id, place)
      if (got.problem) {
        issues.push(a.name + '. ' + got.problem)
        if (apps.length === 1) setRetry(a)
      }
      if (got.rows.length || got.unread.length) reads.push(got)
    }
    say(issues.join(' '))
    if (reads.length) {
      const got = joined(reads)
      got.unread.push(...issues.map((why) => ({ text: 'Left out', line: 0, why })))
      setLocal({ got, from: [together(apps.map((a) => a.name)), ...issues].join('. ') })
    }
  }
  const reset = () => { deckImport.clear(); setFiles(undefined); setLocal(undefined) }
  const bring = (plan: Plan) => void start(async () => {
    reset()
    await bridge.runImport(plan.actions)
    setDone(plan)
    say(doneWords(plan))
  })
  if (waiting) return <Box close={close} drop={() => {}}>
    <strong>{session?.app.name}</strong>
    <Waiting cancel={() => { setRetry(session?.app); deckImport.clear() }} />
  </Box>
  if (local) return <ImportCard s={s} read={local.got} from={local.from} onImport={bring} onCancel={reset} />
  if (files) return <ImportFiles s={s} files={files} onCancel={reset} onImport={bring} onMayorly={(state, how) => void start(async () => {
    reset()
    say((await bridge.importOwn(state, how)).message)
  })} />
  return <Box close={close} drop={(list) => {
    if (list.length && !busy) void start(async () => { setDone(undefined); setFiles(await openFiles(list)) })
  }}>
    {session?.note && <p role="alert">{session.note}</p>}
    {note && <p role="status">{note}</p>}
    {note.includes('Reminders') && bridge.dates && <button className="btn" onClick={() => void bridge.dates?.openSettings('reminders')}>Open Reminders settings</button>}
    {busy ? <p role="status">Reading tasks</p> : done ? <>
      <p>Look in the tray and your ledgers, or bring in another list.</p>
      <div className="move-line">
        <button className="btn primary" autoFocus onClick={next}>{welcome ? 'Choose ledgers' : 'Done'}</button>
        <button className="btn" onClick={() => { say(''); setDone(undefined) }}>Import more</button>
        <button className="btn ghost" onClick={() => void start(async () => {
          await bridge.runImport(takenBack(done, s))
          setDone(undefined)
          say('Taken back. The tasks are in the trash.')
        })}>Undo</button>
      </div>
    </> : <ImportSources initial={session?.app ?? retry}
      sign={(app, pass) => { say(''); move.hold(false); deckImport.start(move, app, pass, welcome) }} device={device} connection={move} open={bridge.openLink} fresh={welcome ? next : undefined}
      local={(apps) => void start(() => here(apps))} files={setFiles}
      choose={() => void start(async () => { const list = await bridge.pickImport(); if (list?.length) setFiles(list) })} />}
  </Box>
}
