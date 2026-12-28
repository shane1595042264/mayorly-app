import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react'
import { CaretLeft, CaretRight, DownloadSimple, Export, Trash } from '@phosphor-icons/react'
import type { FileRef } from '@core/index'
import { isPicture, sizeSaid, standsSaid } from '../../shared/files'
import { failedOf, filesShell, plainly, useStands } from '../../renderer/src/lib/addFiles'
import { FileIcon, useLooked } from '../../renderer/src/lib/Files'
import { wholeOf } from '../../renderer/src/lib/picture'
import { asShared, canShare, share } from '../files'
import { act, useMayorly } from '../store'
import { taskById } from '../tasks'
import { flicked, pinched, rested, tapped, WHOLE, type Point } from '../zoom'
import { Kept, Sheet, useArm, useWhileUp } from './parts'

// One picture or file of a task on a sheet of its own, over the task's: the picture under two fingers, its name, and
// iOS's own sheet to hand it on. Another of the same task by a swipe, or by the arrows.

let open: { task: string; id: string; n: number } | null = null
let count = 0
const subs = new Set<() => void>()
const set = (to: typeof open) => { open = to; subs.forEach((f) => f()) }
export const lookAt = (task: string, f: FileRef) => set({ task, id: f.id, n: ++count })
export const lookAway = () => set(null)
export const useLook = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => open)

const NONE: FileRef[] = []

export function FileLook({ task }: { task: string }) {
  const s = useWhileUp(useMayorly())
  const now = useWhileUp(useLook())
  const t = taskById(s, task)?.it
  const files = t?.files ?? NONE
  // Of a task that is over nothing is changed any more.
  const over = !!t && (!!t.doneAt || 'deletedAt' in t)
  const f = useWhileUp(useLooked(files, now?.id ?? null))
  const at = useStands(files)
  // The last one was taken off, here or elsewhere.
  useEffect(() => { if (!f) lookAway() }, [f])
  if (!f) return null
  const i = files.findIndex((x) => x.id === f.id)
  const step = (by: number) => { if (files.length > 1) lookAt2(task, files[(i + by + files.length) % files.length]) }
  const stands = failedOf(f.id) || standsSaid(at?.of[f.id], !!at?.signedIn)
  return (
    <Sheet title={isPicture(f) ? 'Picture' : 'File'} short className="file-look" onClose={lookAway}>
      <Body key={f.id} f={f} step={step} many={files.length > 1} />
      <div className="file-look-line">
        {files.length > 1 && <button type="button" className="btn icon" aria-label="The one before" onClick={() => step(-1)}><CaretLeft size={20} /></button>}
        <span className="num">{[files.length > 1 && `${i + 1} of ${files.length}`, sizeSaid(f.size)].filter(Boolean).join(', ')}</span>
        {files.length > 1 && <button type="button" className="btn icon" aria-label="The next one" onClick={() => step(1)}><CaretRight size={20} /></button>}
      </div>
      {over ? <p className="file-look-name">{f.name}</p> : <Kept key={`name:${f.id}`} className="field is-line" label="Name" value={f.name} max={120} onKeep={(name) => { if (!name.trim()) return false; act({ type: 'task/file-rename', id: task, fileId: f.id, name }) }} />}
      {stands && <p className="files-stand">{stands}</p>}
      {!over && <TakeOff key={`off:${f.id}`} task={task} f={f} />}
    </Sheet>
  )
}
/** The same sheet, another file on it. */
const lookAt2 = (task: string, f: FileRef) => { if (open) set({ ...open, task, id: f.id }) }

function TakeOff({ task, f }: { task: string; f: FileRef }) {
  const [armed, yes] = useArm()
  return (
    <div className="menu task-end">
      <button type="button" className="danger" data-armed={armed || undefined} onClick={() => { if (yes()) act({ type: 'task/file-remove', id: task, fileId: f.id }) }}>
        <Trash size={20} />{armed ? 'Tap again to take it off' : 'Take it off the task'}
      </button>
    </div>
  )
}

function Body({ f, step, many }: { f: FileRef; step: (by: number) => void; many: boolean }) {
  const [url, setUrl] = useState<string | null>(null)
  const [given, setGiven] = useState<File | null>(null)
  const [why, setWhy] = useState('')
  useEffect(() => {
    let on = true
    // Read before anybody asks to share it: iOS lets a page open its sheet only in the tap itself.
    void filesShell().here.read(f.id).then(async (bytes) => {
      if (!on) return
      setGiven(asShared(f.name, f.type, bytes))
      if (isPicture(f)) await wholeOf(f.type, bytes).then((u) => { if (on) setUrl(u) })
    }).catch((e) => { if (on) setWhy(plainly(e)) })
    return () => { on = false }
  }, [f.id, f.type, f.name])
  const { here } = filesShell()
  return (
    <>
      {url
        ? <Zoomed src={url} name={f.name} step={many ? step : null} />
        : <div className="file-look-plain"><FileIcon f={f} size={56} /><p role="status">{why || (isPicture(f) ? 'Getting it' : given ? f.name : 'Getting it')}</p></div>}
      <div className="btn-row">
        {given && canShare(given) && <button type="button" className="btn white" onClick={() => void share(given).catch((e) => setWhy(plainly(e)))}><Export size={18} />Share</button>}
        {given && here.save && <button type="button" className="btn" onClick={() => void here.save!(f).catch((e) => setWhy(plainly(e)))}><DownloadSimple size={18} />Save</button>}
        {url && why && <p className="files-stand" role="status">{why}</p>}
      </div>
    </>
  )
}

function Zoomed({ src, name, step }: { src: string; name: string; step: ((by: number) => void) | null }) {
  const box = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const at = useRef(WHOLE)
  const down = useRef(new Map<number, Point>())
  /** How it all stood as the last finger came or went. */
  const from = useRef({ z: WHOLE, m: { x: 0, y: 0 }, d: 1, moved: false })
  const tap = useRef({ t: 0, x: 0, y: 0 })

  const draw = (soft = false) => {
    const { k, x, y } = at.current
    if (!img.current) return
    img.current.style.transition = soft ? 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)' : 'none'
    img.current.style.transform = `translate(${x}px, ${y}px) scale(${k})`
  }
  /** Where a finger is, from the middle of the frame. */
  const point = (e: PointerEvent): Point => {
    const r = box.current!.getBoundingClientRect()
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }
  }
  const middle = (): { m: Point; d: number } => {
    const [a, b] = [...down.current.values()]
    return b ? { m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d: Math.hypot(a.x - b.x, a.y - b.y) } : { m: a ?? { x: 0, y: 0 }, d: 1 }
  }
  const mark = (moved: boolean) => { from.current = { z: at.current, ...middle(), moved } }

  const press = (e: PointerEvent) => {
    // The sheet is pulled by its head; what a finger does here is the picture's.
    e.stopPropagation()
    if (down.current.size >= 2) return
    e.currentTarget.setPointerCapture(e.pointerId)
    down.current.set(e.pointerId, point(e))
    mark(down.current.size > 1)
  }
  const move = (e: PointerEvent) => {
    if (!down.current.has(e.pointerId)) return
    down.current.set(e.pointerId, point(e))
    const { m, d } = middle()
    const f = from.current
    if (Math.hypot(m.x - f.m.x, m.y - f.m.y) > 8) f.moved = true
    const to = pinched(f.z, f.m, f.d, m, d)
    // One finger on a whole picture moves nothing: it is on its way to the next one.
    if (down.current.size > 1 || f.z.k > 1) { at.current = to; draw() }
  }
  const lift = (e: PointerEvent) => {
    if (!down.current.has(e.pointerId)) return
    const last = middle().m
    down.current.delete(e.pointerId)
    const f = from.current
    if (down.current.size) return mark(true)
    if (f.z.k === 1 && at.current.k === 1 && e.type === 'pointerup') {
      const way = flicked(last.x - f.m.x, last.y - f.m.y)
      if (way === 'away') return lookAway()
      if (way && step) return step(way)
    }
    if (!f.moved && e.type === 'pointerup') {
      const twice = e.timeStamp - tap.current.t < 320 && Math.hypot(last.x - tap.current.x, last.y - tap.current.y) < 30
      tap.current = twice ? { t: 0, x: 0, y: 0 } : { t: e.timeStamp, ...last }
      if (twice) at.current = tapped(at.current, last)
    }
    const [i, b] = [img.current!, box.current!]
    at.current = rested(at.current, { w: i.offsetWidth, h: i.offsetHeight }, { w: b.clientWidth, h: b.clientHeight })
    draw(true)
  }
  return (
    <div ref={box} className="file-look-frame" onPointerDown={press} onPointerMove={move} onPointerUp={lift} onPointerCancel={lift}>
      <img ref={img} src={src} alt={name} draggable={false} />
    </div>
  )
}
