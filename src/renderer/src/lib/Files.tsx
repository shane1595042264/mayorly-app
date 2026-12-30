import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowClockwise, File, FileAudio, FilePdf, FileText, FileVideo, FileZip, ImageSquare, Paperclip, X } from '@phosphor-icons/react'
import { FILES_MOST, type FileRef } from '@core/index'
import { isPicture, kindOf, sizeSaid, standsSaid, type FileKind } from '../../../shared/files'
import { addFiles, chooseFiles, comingTo, failedOf, fileSaid, plainly, saidTo, strips, tell, tryAgain, useFetched, useFilesCaught, useFilesNews, useSquare, useStands, type HeldFiles, type Standing } from './addFiles'
import '../styles/files.css'

// The pictures and files of a task, under its notes: a square for a picture, a name for anything else, each to press.
// The desktop's sheet and drawer and the phone's sheet have the same strip; what one looks like large is each one's own.

const ICONS: Record<FileKind, typeof File> = { picture: ImageSquare, pdf: FilePdf, text: FileText, sound: FileAudio, film: FileVideo, archive: FileZip, file: File }
export function FileIcon({ f, size }: { f: FileRef; size: number }) {
  const Icon = ICONS[kindOf(f)]
  return <Icon size={size} aria-hidden />
}

function One({ f, at, onLook }: { f: FileRef; at: Standing | null; onLook: () => void }) {
  const here = !!at?.of[f.id]?.here
  const square = useSquare(f, here)
  const away = !!at && !here
  const label = `${fileSaid(f)}${away ? ', not on this device yet' : ''}`
  return isPicture(f) ? (
    <button type="button" className={`file-square${away ? ' is-away' : ''}`} aria-label={label} title={f.name} onClick={onLook}>
      {square ? <img src={square} alt="" draggable={false} /> : <FileIcon f={f} size={22} />}
    </button>
  ) : (
    <button type="button" className={`file-named${away ? ' is-away' : ''}`} aria-label={label} title={f.name} onClick={onLook}>
      <FileIcon f={f} size={20} />
      <span className="file-name">{f.name}</span>
      <span className="file-size">{sizeSaid(f.size)}</span>
    </button>
  )
}

/** What is not as it should be, each thing said once with how many it is so of: nothing at all where all is well. */
function Standings({ files, at }: { files: readonly FileRef[]; at: Standing | null }) {
  if (!at) return null
  const lines = new Map<string, FileRef[]>()
  for (const f of files) {
    const why = failedOf(f.id) || standsSaid(at.of[f.id], at.signedIn)
    if (why) lines.set(why, [...(lines.get(why) ?? []), f])
  }
  return (
    <>
      {[...lines].map(([why, of]) => {
        const st = at.of[of[0].id]
        const again = at.signedIn && !st?.stays && !st?.moving && (!!failedOf(of[0].id) || !!st?.here)
        return (
          <p key={why} className="files-stand">
            <span>{of.length < files.length ? `${of.length === 1 ? of[0].name : `${of.length} of them`}: ${why.charAt(0).toLowerCase()}${why.slice(1)}` : why}</span>
            {again && <button type="button" className="files-again" onClick={() => of.forEach((f) => tryAgain(f, !!st?.here))}><ArrowClockwise size={13} aria-hidden /> Try again</button>}
          </p>
        )
      })}
    </>
  )
}

export interface FileViewProps {
  task: { id: string; title: string }
  files: readonly FileRef[]
  at: Standing | null
  /** Which of them is looked at, and how to look at another. */
  on: FileRef
  look: (f: FileRef | null) => void
  /** Only to be looked at: of a task that is over. */
  fixed?: boolean
}

/** Which one is looked at. One that is taken off meanwhile gives way to the one that stood after it. */
export function useLooked(files: readonly FileRef[], id: string | null): FileRef | null {
  const place = useRef(0)
  const i = files.findIndex((f) => f.id === id)
  if (i >= 0) place.current = i
  return id === null ? null : files[i] ?? files[Math.min(place.current, files.length - 1)] ?? null
}

/** `View` is what a press opens on the deck (FileView.tsx); the phone, whose sheets stand on their own, is told instead (`onLook`). */
export function Files({ task, View, onLook, fixed = false }: { task: { id: string; title: string; files?: FileRef[] }; View?: (p: FileViewProps) => ReactNode; onLook?: (f: FileRef) => void; fixed?: boolean }) {
  useFilesCaught()
  useFilesNews()
  const files = task.files ?? []
  const at = useStands(files)
  useFetched(files, at)
  const [on, setOn] = useState<string | null>(null)
  const shown = useLooked(files, on)
  // With the last one off there is nothing to look at, and the next one put on does not open by itself.
  useEffect(() => { if (!files.length) setOn(null) }, [files.length])
  const look = (f: FileRef) => (onLook ? onLook(f) : setOn(f.id))
  useEffect(() => {
    strips.set(task.id, (strips.get(task.id) ?? 0) + 1)
    return () => {
      const n = (strips.get(task.id) ?? 1) - 1
      if (n) strips.set(task.id, n)
      else strips.delete(task.id)
    }
  }, [task.id])
  const coming = comingTo(task.id)
  const said = saidTo(task.id)
  const pictures = files.filter(isPicture)
  const named = files.filter((f) => !isPicture(f))
  if (fixed && !files.length) return null
  const add = () => void chooseFiles().then((all) => addFiles(task.id, all)).catch((e) => tell(task.id, plainly(e)))
  return (
    <div className="files" role="group" aria-label="Pictures and files" data-files-of={fixed ? undefined : task.id}>
      {pictures.length > 0 && <div className="files-squares">{pictures.map((f) => <One key={f.id} f={f} at={at} onLook={() => look(f)} />)}</div>}
      {named.length > 0 && <div className="files-named">{named.map((f) => <One key={f.id} f={f} at={at} onLook={() => look(f)} />)}</div>}
      <Standings files={files} at={at} />
      <p className="files-said" role="status">{coming ? (coming === 1 ? 'Adding one' : `Adding ${coming}`) : said}</p>
      {!fixed && files.length < FILES_MOST && <button type="button" className="files-add" data-field="file" onClick={add}><Paperclip size={15} aria-hidden /> Add a picture or file</button>}
      {shown && View && <View task={task} files={files} at={at} on={shown} look={(f) => setOn(f?.id ?? null)} fixed={fixed} />}
    </div>
  )
}

/** What a line in Capture will have, under it: small, each with a way to leave it out. */
export function FilesHeld({ held }: { held: HeldFiles }) {
  const at = useStands(held.files)
  if (!held.files.length && !held.coming && !held.why) return null
  return (
    <div className="files-held" role="group" aria-label="Goes onto the task">
      {held.files.map((f) => <Held key={f.id} f={f} here={!!at?.of[f.id]?.here} drop={() => held.drop(f.id)} />)}
      <span className="files-said" role="status">{held.coming ? (held.coming === 1 ? 'Adding one' : `Adding ${held.coming}`) : held.why}</span>
    </div>
  )
}
function Held({ f, here, drop }: { f: FileRef; here: boolean; drop: () => void }) {
  const square = useSquare(f, here)
  return (
    <span className="file-held" title={f.name}>
      {square ? <img src={square} alt="" draggable={false} /> : <FileIcon f={f} size={18} />}
      {!isPicture(f) && <span className="file-name">{f.name}</span>}
      <button type="button" className="file-drop" aria-label={`Leave out ${f.name}`} title="Leave it out" onClick={drop}><X size={12} aria-hidden /></button>
    </span>
  )
}
