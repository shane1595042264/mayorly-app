import { useEffect, useState, useSyncExternalStore } from 'react'
import { FILES_MOST, type Action, type FileRef, type MayorlyState } from '@core/index'
import { isPicture, kindOf, KIND_SAID, leftOut, meantAsFiles, nameFor, refused, sizeSaid, type FilesHere, type FileStands } from '../../../shared/files'
import { ready, squareOf } from './picture'

// Putting pictures and files on a task, for the deck and the phone alike: from the clipboard, dropped, or chosen. Whoever
// starts the page says where the bytes go and how a task is changed (filesWith), so this knows of no bridge.

export interface FilesShell {
  here: FilesHere
  act(action: Action): unknown
  state(): MayorlyState | null
  /** What was done last by hand, taken back; where the page has keys for it. */
  undo?(redo: boolean): Promise<unknown>
}

let shell: FilesShell | null = null
export function filesWith(s: FilesShell): void {
  shell ??= s
}
export const filesShell = (): FilesShell => shell ?? (() => { throw new Error('nobody said where files are kept') })()

// ---- what is going on with a task's files, for whoever draws them ----

let version = 0
const subs = new Set<() => void>()
function bump() {
  version++
  subs.forEach((f) => f())
}
let hears = false
function subscribe(f: () => void) {
  // What the shell says of them is asked for with the first strip there is, and then for good.
  if (!hears) { hears = true; filesShell().here.onStands(bump) }
  subs.add(f)
  return () => void subs.delete(f)
}
const news = () => version
export const useFilesNews = () => useSyncExternalStore(subscribe, news, news)

/** So many on their way onto a task, and what was said of the last ones that did not get there. */
const coming = new Map<string, number>()
const saidOf = new Map<string, string>()
export const comingTo = (id: string): number => coming.get(id) ?? 0
export const saidTo = (id: string): string => saidOf.get(id) ?? ''
/** The strips on the page, by their task: what goes wrong is said there, and at the foot of the page where there is none. */
export const strips = new Map<string, number>()

export const plainly = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')

export function tell(id: string, text: string) {
  saidOf.set(id, text)
  bump()
  if (text && !strips.has(id)) foot(text)
}

/** Ready to be named by a task: made smaller where it is a picture, and kept here. Rejects with why not, in words. */
async function kept(f: Given, now: Date): Promise<FileRef> {
  const { here } = filesShell()
  if (!f.bytes || f.size > here.most) throw new Error(refused(f, here.most) ?? `${f.name} could not be read.`)
  const no = refused(f, here.most)
  if (no) throw new Error(no)
  const is = await ready(f.type, f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(await f.bytes()))
  const id = await here.keep(is.bytes)
  return { id, name: nameFor(f.name, is.type, now), type: is.type, size: is.bytes.length, at: now.getTime(), ...(is.w && is.h ? { w: is.w, h: is.h } : {}) }
}

interface Given { name: string; type: string; size: number; bytes: Uint8Array | (() => Promise<ArrayBuffer>) | null }
export const givenOf = (files: Iterable<File>): Given[] => [...files].map((f) => ({ name: f.name, type: f.type, size: f.size, bytes: () => f.arrayBuffer() }))

/** One after the other, since each may be a large photo; what cannot be kept is said and keeps nothing else back. */
async function eachKept(all: Given[], room: number, on: (f: FileRef) => void, passed: () => void): Promise<string[]> {
  const why: string[] = []
  let n = 0
  for (const f of all) {
    if (n >= room) break
    try {
      on(await kept(f, new Date()))
      n++
    } catch (e) {
      why.push(plainly(e))
    } finally {
      passed()
    }
  }
  const left = all.length - n - why.length
  if (left > 0) why.push(leftOut(left, FILES_MOST))
  return why
}

const taskOf = (id: string) => {
  const s = filesShell().state()
  return s?.entries.find((e) => e.id === id) ?? s?.leisure.find((l) => l.id === id)
}

/** Onto a task. Goes on though the page it was asked for on is gone: the task is known by its id. */
export async function addFiles(id: string, all: Given[]): Promise<void> {
  if (!all.length) return
  const count = (by: number) => { coming.set(id, comingTo(id) + by); if (!comingTo(id)) coming.delete(id); bump() }
  saidOf.delete(id)
  count(all.length)
  let passed = 0
  try {
    const why = await eachKept(all, FILES_MOST - (taskOf(id)?.files?.length ?? 0), (file) => filesShell().act({ type: 'task/file-add', id, file }), () => { passed++; count(-1) })
    if (why.length) tell(id, why.join(' '))
  } catch (e) {
    tell(id, plainly(e))
  } finally {
    if (passed < all.length) count(passed - all.length)
  }
}

/** Chosen in the system's own window, by way of the shell on a computer and of the page elsewhere. */
export async function chooseFiles(): Promise<Given[]> {
  const { here } = filesShell()
  if (here.pick) return ((await here.pick()) ?? []).map((f) => ({ ...f, type: '' }))
  return new Promise((done) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true })
    input.onchange = () => done(givenOf(input.files ?? []))
    input.oncancel = () => done([])
    input.click()
  })
}

// ---- from the clipboard, and dropped ----

/** While Capture is open all of it is for the line that is being written. */
let holder: ((all: Given[]) => void) | null = null

const isBox = (el: Element | null) => !!el?.closest('input, textarea, [contenteditable="true"]')
/** The task a place on the page is about, and what to put a ring round: a sheet or drawer of its own, else its row. On the phone's sheet all of it is the task's. */
function placeOf(el: Element | null): { id: string; box: Element } | null {
  const box = el?.closest('[data-files-of], [data-row]') ?? el?.closest('.sheet')?.querySelector('[data-files-of]')
  const id = box?.getAttribute('data-files-of') ?? box?.getAttribute('data-row') ?? ''
  return box && taskOf(id) ? { id, box } : null
}

function onPaste(e: ClipboardEvent) {
  const files = [...(e.clipboardData?.files ?? [])]
  const at = e.target instanceof Element ? e.target : null
  if (e.defaultPrevented || !meantAsFiles(files.map((f) => f.name), e.clipboardData?.getData('text/plain') ?? '', isBox(at))) return
  // With the cursor nowhere it is for the row the keys are on.
  const place = holder ? null : placeOf(at) ?? (isBox(at) ? null : placeOf(document.querySelector('[data-row].is-selected, [data-row][aria-current="true"]')))
  if (!holder && !place) return
  e.preventDefault()
  if (holder) holder(givenOf(files))
  else void addFiles(place!.id, givenOf(files))
}

let ring: HTMLElement | null = null
let gone: ReturnType<typeof setTimeout> | undefined
function unring() {
  clearTimeout(gone)
  ring?.remove()
  ring = null
}
/** Round where it would land. A piece of its own on the page: a class on a row is gone as the row is drawn again. */
function ringRound(box: Element, words: string) {
  if (!ring) {
    ring = document.createElement('div')
    ring.className = 'files-over'
    ring.append(document.createElement('span'))
    document.body.append(ring)
  }
  const r = box.getBoundingClientRect()
  Object.assign(ring.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
  if (ring.firstElementChild!.textContent !== words) ring.firstElementChild!.textContent = words
  // The page is told of no end when the drag goes out of the window.
  clearTimeout(gone)
  gone = setTimeout(unring, 400)
}

function onDrag(e: DragEvent) {
  if (!e.dataTransfer?.types.includes('Files')) return
  const at = e.target instanceof Element ? e.target : null
  const place = holder ? null : placeOf(at)
  const box = holder ? document.querySelector('[data-files-held]') : place?.box
  // Anywhere else the page would go to the file and be gone.
  e.preventDefault()
  e.dataTransfer.dropEffect = box ? 'copy' : 'none'
  if (e.type === 'dragover') return box ? ringRound(box, place ? `Add to ${taskOf(place.id)!.title}` : 'Add to this line') : unring()
  unring()
  const all = givenOf(e.dataTransfer.files)
  if (holder && box) holder(all)
  else if (place) void addFiles(place.id, all)
}

let catching = 0
/** Pictures and files pasted or dropped on this page go to the task they fall on, for as long as anybody asks for it. */
export function useFilesCaught(): void {
  useEffect(() => {
    if (++catching === 1) {
      document.addEventListener('paste', onPaste)
      document.addEventListener('dragover', onDrag)
      document.addEventListener('drop', onDrag)
    }
    return () => {
      if (--catching) return
      unring()
      document.removeEventListener('paste', onPaste)
      document.removeEventListener('dragover', onDrag)
      document.removeEventListener('drop', onDrag)
    }
  }, [])
}

/** What did not work, at the foot of the page, where nothing of that task is open to say it in. */
let line: HTMLElement | null = null
let lineGone: ReturnType<typeof setTimeout> | undefined
function foot(text: string) {
  clearTimeout(lineGone)
  if (!line?.isConnected) {
    line = document.createElement('p')
    line.className = 'files-foot'
    line.setAttribute('role', 'status')
    document.body.append(line)
  }
  line.textContent = text
  lineGone = setTimeout(() => { line?.remove(); line = null }, 8_000)
}

/** For a line that is no task yet (Capture): what it will have, kept here already and named by nothing. Like what was typed it is still there an hour later, though the box was closed meanwhile. */
export interface HeldFiles { files: FileRef[]; coming: number; why: string; add(): void; drop(id: string): void; clear(): void }
const HELD_MS = 60 * 60_000
const LINE = 'line'
let held: { files: FileRef[]; at: number } = { files: [], at: 0 }
const hold = (files: FileRef[]) => {
  held = { files: files.slice(0, FILES_MOST), at: Date.now() }
  bump()
}
async function holdMore(all: Given[]) {
  if (!all.length) return
  saidOf.delete(LINE)
  coming.set(LINE, comingTo(LINE) + all.length)
  bump()
  let left = all.length
  const passed = (n = 1) => { left -= n; coming.set(LINE, comingTo(LINE) - n); bump() }
  const why = await eachKept(all, FILES_MOST - held.files.length, (f) => hold(held.files.some((x) => x.id === f.id) ? held.files : [...held.files, f]), () => passed())
  // Those there was no room for were never begun.
  if (left > 0) passed(left)
  saidOf.set(LINE, why.join(' '))
  bump()
}
export function useHeldFiles(): HeldFiles {
  useFilesCaught()
  useFilesNews()
  useEffect(() => {
    const mine = (all: Given[]) => void holdMore(all)
    holder = mine
    return () => { if (holder === mine) holder = null }
  }, [])
  // Too long ago to be about what is written now.
  if (held.files.length && Date.now() - held.at > HELD_MS) held = { files: [], at: 0 }
  return {
    files: held.files, coming: comingTo(LINE), why: saidTo(LINE),
    add: () => void chooseFiles().then(holdMore).catch((e) => { saidOf.set(LINE, plainly(e)); bump() }),
    drop: (id) => hold(held.files.filter((f) => f.id !== id)),
    clear: () => { saidOf.delete(LINE); hold([]) },
  }
}

// ---- what is known of them ----

export interface Standing { signedIn: boolean; of: Record<string, FileStands> }
/** Where each is, asked again as one goes somewhere. */
export function useStands(files: readonly FileRef[]): Standing | null {
  const news = useFilesNews()
  const [at, setAt] = useState<Standing | null>(null)
  const key = files.map((f) => f.id).join()
  useEffect(() => {
    let on = true
    if (key) void filesShell().here.stands(key.split(',')).then((x) => { if (on) setAt(x) }, () => {})
    return () => { on = false }
  }, [key, news])
  return at
}

const failed = new Map<string, string>()
export const failedOf = (id: string): string => failed.get(id) ?? ''
/** Asked for again, one that did not come or did not go. */
export function tryAgain(f: FileRef, here: boolean) {
  failed.delete(f.id)
  bump()
  if (here) filesShell().here.retry()
}
/** Those that are in the account and not here come down as their task is looked at, one after the other. */
export function useFetched(files: readonly FileRef[], at: Standing | null): void {
  const next = at?.signedIn ? files.find((f) => at.of[f.id] && !at.of[f.id].here && !failed.has(f.id)) : undefined
  useEffect(() => {
    if (!next) return
    void filesShell().here.read(next.id).catch((e) => {
      failed.set(next.id, plainly(e))
      bump()
    })
  }, [next?.id])
}

/** A picture's square; null until there is one, and for what is no picture. */
export function useSquare(f: FileRef, here: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let on = true
    if (here && isPicture(f)) squareOf(f.id, f.type, () => filesShell().here.read(f.id)).then((u) => { if (on) setUrl(u) }, () => {})
    return () => { on = false }
  }, [f.id, f.type, here])
  return url
}

/** "fern.jpg, picture, 1.4 MB", as a screen reader says it. */
export const fileSaid = (f: FileRef): string => `${f.name}, ${KIND_SAID[kindOf(f)]}, ${sizeSaid(f.size)}`
