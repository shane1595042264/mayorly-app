import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowSquareOut, CaretLeft, CaretRight, DownloadSimple, FolderOpen, Trash, X } from '@phosphor-icons/react'
import type { FileRef } from '@core/index'
import { canOpen, isPicture, sizeSaid, standsSaid } from '../../../shared/files'
import { isEnter } from '../../../shared/ime'
import { failedOf, filesShell, plainly } from './addFiles'
import { FileIcon, type FileViewProps } from './Files'
import { useDialog } from './a11y'
import { actionFor, keyLabel, keysFor, recordUse } from './keymap'
import { useLeave } from './useLeave'
import { wholeOf } from './picture'

// One picture or file of a task looked at on its own, over the whole of the window: the picture as large as there is
// room, or what kind of file it is, its name to type in, and what can be done with it. The arrows go along the task's
// files, Esc puts it away. A file is never opened here: by the system's own program, and only what cannot be a program.

export function FileView({ task, files, at, on, look, fixed }: FileViewProps) {
  const box = useRef<HTMLDivElement>(null)
  useDialog(box)
  const i = Math.max(0, files.findIndex((f) => f.id === on.id))
  const step = (by: number) => files.length > 1 && look(files[(i + by + files.length) % files.length])
  // Taken off here: the deck's own line about it is behind this, so it is said here how to have it back.
  const [off, setOff] = useState<FileRef | null>(null)
  const { state, undo } = filesShell()
  const st = undo ? state() : null
  const undoKey = st && keysFor('deck.undo', st.settings)[0] ? keyLabel(keysFor('deck.undo', st.settings)[0]) : ''
  const takeOff = () => {
    setOff(on)
    filesShell().act({ type: 'task/file-remove', id: task.id, fileId: on.id })
  }
  const keys = (e: KeyboardEvent) => {
    // The page behind hears nothing of what is typed in front of it.
    e.stopPropagation()
    if (e.key === 'Escape') return e.preventDefault(), look(null)
    if (e.target instanceof HTMLInputElement) return
    const a = st ? actionFor(e.nativeEvent, 'deck', st.settings) : null
    if (a === 'deck.undo' || a === 'deck.redo') {
      e.preventDefault()
      recordUse(a)
      setOff(null)
      return void undo!(a === 'deck.redo').then(() => { if (off && a === 'deck.undo') look(off) })
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (by) e.preventDefault(), setOff(null), step(by)
  }
  return createPortal(
    <div className="file-view-wrap" data-hit onMouseDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) look(null) }} onKeyDown={keys}>
      <div className="file-view" ref={box} role="dialog" aria-modal="true" aria-label={`${on.name}, on ${task.title}`} data-letters="file" tabIndex={-1}>
        <header className="file-view-head">
          {fixed ? <span className="file-view-name">{on.name}</span> : <Name key={on.id} task={task.id} f={on} />}
          <span className="file-view-facts">{[files.length > 1 && `${i + 1} of ${files.length}`, on.w && on.h && `${on.w} x ${on.h}`, sizeSaid(on.size)].filter(Boolean).join(', ')}</span>
          <button type="button" className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={() => look(null)}><X size={16} aria-hidden /></button>
        </header>
        <div className="file-view-stage">
          <Shown key={on.id} f={on} />
          {files.length > 1 && <button type="button" className="file-view-step is-back" aria-label="The one before" title="Left arrow" onClick={() => step(-1)}><CaretLeft size={22} aria-hidden /></button>}
          {files.length > 1 && <button type="button" className="file-view-step is-on" aria-label="The next one" title="Right arrow" onClick={() => step(1)}><CaretRight size={22} aria-hidden /></button>}
        </div>
        <Acts key={on.id} f={on} takeOff={fixed ? undefined : takeOff} stands={off ? `${off.name} is off the task.${undoKey ? ` ${undoKey} brings it back.` : ''}` : failedOf(on.id) || standsSaid(at?.of[on.id], !!at?.signedIn)} />
      </div>
    </div>,
    document.body,
  )
}

/** Its name, typed in where it stands. */
function Name({ task, f }: { task: string; f: FileRef }) {
  const [value, setValue] = useState(f.name)
  useEffect(() => setValue(f.name), [f.name])
  const keep = () => {
    const name = value.trim()
    if (!name) setValue(f.name)
    else if (name !== f.name) filesShell().act({ type: 'task/file-rename', id: task, fileId: f.id, name })
  }
  useLeave(keep)
  return <input data-field="title" className="file-view-name" value={value} aria-label="Name" maxLength={120} spellCheck={false} onChange={(e) => setValue(e.target.value)} onBlur={keep} onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur() }} />
}

function Shown({ f }: { f: FileRef }) {
  const [url, setUrl] = useState<string | null>(null)
  const [why, setWhy] = useState('')
  useEffect(() => {
    if (!isPicture(f)) return
    let on = true
    void filesShell().here.read(f.id).then((b) => wholeOf(f.type, b)).then((u) => { if (on) setUrl(u) }, (e) => { if (on) setWhy(plainly(e)) })
    return () => { on = false }
  }, [f.id, f.type])
  if (url) return <img className="file-view-picture" src={url} alt={f.name} draggable={false} onError={() => { setUrl(null); setWhy('This picture cannot be shown.') }} />
  return <div className="file-view-plain"><FileIcon f={f} size={64} /><p role="status">{why || (isPicture(f) ? 'Getting it' : f.name)}</p></div>
}

function Acts({ f, stands, takeOff }: { f: FileRef; stands: string; takeOff?: () => void }) {
  const { here } = filesShell()
  const [said, setSaid] = useState('')
  const run = (fn: () => Promise<unknown>, done?: string) => {
    setSaid('')
    void fn().then((r) => { if (done && r !== false) setSaid(done) }, (e) => setSaid(plainly(e)))
  }
  return (
    <footer className="file-view-acts">
      {here.open && canOpen(f) && <button type="button" className="btn small" onClick={() => run(() => here.open!(f))}><ArrowSquareOut size={14} aria-hidden /> Open</button>}
      {here.save && <button type="button" className="btn small" onClick={() => run(() => here.save!(f), 'Saved')}><DownloadSimple size={14} aria-hidden /> Save as</button>}
      {here.show && <button type="button" className="btn small" onClick={() => run(() => here.show!(f))}><FolderOpen size={14} aria-hidden /> Show in the folder</button>}
      <span className="file-view-said" role="status">{said || stands}</span>
      {takeOff && <button type="button" className="btn ghost small" onClick={takeOff}><Trash size={14} aria-hidden /> Take it off</button>}
    </footer>
  )
}
