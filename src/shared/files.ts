import type { FileRef } from '../core/index'

// Pictures and files on a task, as every platform has them: what fits, what kind one is, what it may be called on a disk,
// what is taken out of a picture before it is kept, and which are still to go up. Pure; the bytes are in filesync.ts.

export const MB = 1024 * 1024
/** What the server takes: one file, and all of an account's (server/src/files.ts). */
export const FILE_MAX = 10 * MB
export const ACCOUNT_MAX = 100 * MB
/** What can be kept at all, here alone where it is more than the server takes. An iPhone hands a file over in one piece of text. */
export const KEEP_MAX = { computer: 100 * MB, phone: 25 * MB }
/** The longest side of a picture as it is kept. */
export const PICTURE_SIDE = 2000
/** So long after the last task that named it is gone, a file goes too, here and on the server: the trash keeps a task as long. */
export const FILE_KEEP_MS = 30 * 86_400_000

/** What somebody reads of a size: "820 KB", "1.4 MB". */
export const sizeSaid = (bytes: number): string =>
  bytes < 1024 ? `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}` : bytes < MB ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0).replace(/\.0$/, '')} MB`

// ---------------------------------------------------------------- kinds

/** What is shown as a picture. Everything else is a file: an SVG or a page of HTML is a program as much as a drawing. */
const PICTURES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
export const isPicture = (f: Pick<FileRef, 'type'>): boolean => PICTURES.has(f.type)
export type FileKind = 'picture' | 'pdf' | 'text' | 'sound' | 'film' | 'archive' | 'file'
export function kindOf({ type }: Pick<FileRef, 'type'>): FileKind {
  if (PICTURES.has(type)) return 'picture'
  if (type === 'application/pdf') return 'pdf'
  if (type === 'text/plain' || type === 'text/csv' || type === 'text/markdown') return 'text'
  if (type.startsWith('audio/')) return 'sound'
  if (type.startsWith('video/')) return 'film'
  return /zip|compressed|x-tar|gzip/.test(type) ? 'archive' : 'file'
}
/** What a screen reader calls it. */
export const KIND_SAID: Record<FileKind, string> = { picture: 'picture', pdf: 'PDF', text: 'text', sound: 'sound', film: 'film', archive: 'archive', file: 'file' }
/** Opened in another program from here: only what is no program itself, and only by what its bytes are (`openAs`). */
export const canOpen = (f: Pick<FileRef, 'type'>): boolean => ['picture', 'pdf', 'text'].includes(kindOf(f))

const ascii = (b: Uint8Array, at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n))
/** What the first bytes say it is, whatever it is called; null for what cannot be told by them. */
export function sniffed(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return 'image/png'
  if (ascii(b, 0, 4) === 'GIF8') return 'image/gif'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp'
  if (ascii(b, 0, 5) === '%PDF-') return 'application/pdf'
  return null
}
/** Text through and through: no zero bytes, and good UTF-8. */
export function isText(b: Uint8Array): boolean {
  const some = b.subarray(0, 64 * 1024)
  if (!b.length || some.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(some, { stream: true })
    return true
  } catch {
    return false
  }
}
/** The kind it is kept as: by its bytes, else as whoever gave it said. One that says it is a picture and has the bytes of none is only a file. */
export function typeOf(said: string, b: Uint8Array): string {
  const is = sniffed(b)
  if (is) return is
  const type = said.toLowerCase().split(';')[0].trim()
  return !type || PICTURES.has(type) || type === 'application/pdf' ? 'application/octet-stream' : type
}

const ENDING: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf', 'text/plain': 'txt' }
/** How another program is to be told to open it: by an ending of what its bytes are, so a program that came by the name of a picture is opened as a picture. Null for what is not opened from here. */
export const openAs = (b: Uint8Array): string | null => ENDING[sniffed(b) ?? (isText(b) ? 'text/plain' : '')] ?? null

// ---------------------------------------------------------------- names

/** A name every system can keep a file under: nothing they take for a path, no dot in front, none of Windows' own words. */
export function safeName(name: string): string {
  const flat = name.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '').replace(/[. ]+$/, '')
  const ok = flat || 'File'
  return /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(ok) ? `_${ok}` : ok
}
/** With this ending, in the place of the one it has. */
export const endedAs = (name: string, ending: string): string => `${safeName(name).replace(/\.[^. ]{1,8}$/, '') || 'File'}.${ending}`

/** What a browser calls a picture that was pasted, which has no name of its own. */
const NAMELESS = /^(?:image|blob|unknown|clipboard|file)?(?:\.\w{1,5})?$/i
/** What it is called as it is kept: its own name with the ending its bytes have by now, or when it was pasted. */
export function nameFor(name: string, type: string, at: Date): string {
  const ending = ENDING[type]
  if (!NAMELESS.test(name.trim())) return ending && PICTURES.has(type) && !new RegExp(`\\.(?:${ending}${ending === 'jpg' ? '|jpeg' : ''})$`, 'i').test(name) ? `${name.replace(/\.(?:png|jpe?g|heic|heif|webp|gif|bmp|tiff?|avif)$/i, '')}.${ending}` : name
  const two = (n: number) => String(n).padStart(2, '0')
  return `${PICTURES.has(type) ? 'Picture' : 'File'} ${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}.${two(at.getMinutes())}${ending ? `.${ending}` : ''}`
}

// ---------------------------------------------------------------- what is in a picture beside the picture

const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0
const joined = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** A JPEG's parts: each marker with where it begins and ends. The picture data of a scan belongs to its marker. Null for one that is broken. */
function segments(b: Uint8Array): { marker: number; from: number; to: number }[] | null {
  const out: { marker: number; from: number; to: number }[] = []
  let at = 2
  while (at + 1 < b.length) {
    if (b[at] !== 0xff) return null
    const marker = b[at + 1]
    if (marker === 0xff) { at++; continue }
    if (marker === 0xd9) return [...out, { marker, from: at, to: at + 2 }]
    if (at + 3 >= b.length) return null
    let to = at + 2 + ((b[at + 2] << 8) | b[at + 3])
    if (marker === 0xda) while (to + 1 < b.length && !(b[to] === 0xff && b[to + 1] !== 0 && b[to + 1] !== 0xff && !(b[to + 1] >= 0xd0 && b[to + 1] <= 0xd7))) to++
    if (to > b.length) return null
    out.push({ marker, from: at, to })
    at = to
  }
  return null
}

/** How a camera held it: a JPEG that has to be turned to be seen as it was taken says 2 to 8, one that does not 1. */
export function turnOf(b: Uint8Array): number {
  for (const s of segments(b) ?? []) {
    if (s.marker !== 0xe1 || ascii(b, s.from + 4, 4) !== 'Exif') continue
    const t = s.from + 10
    const little = ascii(b, t, 2) === 'II'
    const u16 = (at: number) => (little ? b[at] | (b[at + 1] << 8) : (b[at] << 8) | b[at + 1])
    const first = t + (little ? u16(t + 4) | (u16(t + 6) << 16) : (u16(t + 4) << 16) | u16(t + 6))
    for (let i = 0, n = Math.min(u16(first), 200); i < n; i++) if (u16(first + 2 + i * 12) === 0x0112) return u16(first + 2 + i * 12 + 8) || 1
  }
  return 1
}

/** Of a PNG only what draws it: not where it was taken, with what or by whom. */
const PNG_KEPT = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'sBIT', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT'])

/**
 * The same picture without what is written beside it: the place, the day, the camera, words, a small copy of it, and
 * whatever was put behind its end. Not a point of the picture itself changes. One whose parts cannot be read comes back null.
 */
export function bare(b: Uint8Array, type: string): Uint8Array | null {
  if (type === 'image/jpeg') {
    // Kept: JFIF, the colours (ICC), Adobe's word on how they are mixed. A second picture that is told of (MPF) went with the end.
    const kept = segments(b)?.filter((s) => !(s.marker === 0xfe || (s.marker >= 0xe0 && s.marker <= 0xef && s.marker !== 0xe0 && s.marker !== 0xee && !(s.marker === 0xe2 && ascii(b, s.from + 4, 11) === 'ICC_PROFILE'))))
    return kept ? joined([b.subarray(0, 2), ...kept.map((s) => b.subarray(s.from, s.to))]) : null
  }
  if (type === 'image/png') {
    const parts = [b.subarray(0, 8)]
    for (let at = 8; at + 12 <= b.length;) {
      const [long, name] = [u32(b, at), ascii(b, at + 4, 4)]
      const to = at + 12 + long
      if (to > b.length) return null
      if (PNG_KEPT.has(name)) parts.push(b.subarray(at, to))
      if (name === 'IEND') return joined(parts)
      at = to
    }
    return null
  }
  if (type === 'image/webp') {
    const parts: Uint8Array[] = []
    for (let at = 12; at + 8 <= b.length;) {
      const name = ascii(b, at, 4)
      const long = (b[at + 4] | (b[at + 5] << 8) | (b[at + 6] << 16) | (b[at + 7] << 24)) >>> 0
      const to = at + 8 + long + (long % 2)
      if (at + 8 + long > b.length) return null
      if (name !== 'EXIF' && name !== 'XMP ') {
        const part = b.slice(at, Math.min(to, b.length))
        // It says in front what is in there.
        if (name === 'VP8X') part[8] &= ~0x0c
        parts.push(part)
      }
      at = to
    }
    const body = joined(parts)
    const head = b.slice(0, 12)
    new DataView(head.buffer).setUint32(4, body.length + 4, true)
    return joined([head, body])
  }
  return type === 'image/gif' ? b : null
}

/** What a picture of this size becomes: no side past `PICTURE_SIDE`, and never bigger than it is. */
export function fitted(w: number, h: number, most = PICTURE_SIDE): { w: number; h: number } {
  const by = Math.min(1, most / Math.max(w, h, 1))
  return { w: Math.max(1, Math.round(w * by)), h: Math.max(1, Math.round(h * by)) }
}

// ---------------------------------------------------------------- where one is

/** Where a file is, seen from this device. */
export interface FileStands {
  here: boolean
  /** In the account; null while that is not known. */
  there: boolean | null
  /** Why it is not going there: bigger than the server takes, or the account's room is used up. */
  stays?: 'big' | 'full'
  /** Coming down, or going up, now. */
  moving?: boolean
}

/** What there is to say of it, in a line under its name; nothing where all is well. */
export function standsSaid(at: FileStands | undefined, signedIn: boolean): string {
  if (!at) return ''
  if (!at.here) {
    if (at.moving) return 'On its way'
    return signedIn ? (at.there === false ? 'Not here yet: it comes once the device it was added on has sent it' : 'Not on this device yet') : 'On another device. Sign in to have it here'
  }
  if (!signedIn || at.there) return ''
  if (at.stays === 'big') return `Only on this device: the account takes files up to ${sizeSaid(FILE_MAX)}`
  if (at.stays === 'full') return `Only on this device: the ${sizeSaid(ACCOUNT_MAX)} of the account are used up`
  return at.moving ? 'Going to your account' : at.there === null ? '' : 'Waits to go to your account'
}

/**
 * Whether what was pasted is files and not words. A program that copies words often puts a picture of them beside, and a
 * box one types in is after the words; a file copied in its folder comes with its name as words, and is meant as a file.
 */
export function meantAsFiles(names: string[], text: string, inBox: boolean): boolean {
  if (!names.length) return false
  if (!inBox || !text.trim()) return true
  const lines = text.split(/[\r\n]+/).map((x) => x.trim()).filter(Boolean)
  return lines.every((x) => names.some((n) => n && (x === n || x.endsWith(`/${n}`) || x.endsWith(`\\${n}`))))
}

/** Why one is not taken, in words; null for one that is. `most`: what this device keeps. */
export function refused(f: { name: string; size: number }, most: number): string | null {
  const name = f.name.length > 40 ? `${f.name.slice(0, 39)}…` : f.name
  if (!f.size) return `There is nothing in ${name}. A folder has to be a zip first.`
  return f.size > most ? `${name} is ${sizeSaid(f.size)}. Up to ${sizeSaid(most)} can be kept on a task.` : null
}
/** What the server says of a file the account has no room for. */
export const leftOverSaid = (taken: number): string => `The files of an account may come to ${sizeSaid(ACCOUNT_MAX)}, and yours are ${sizeSaid(taken)}.`
/** Said in an export of everything, which names the files and does not hold them. */
export const FILES_ELSEWHERE = 'The pictures and files on tasks are only named in here. Each lies in the folder files beside the save, under its id.'
/** Of so many the task had room for these alone. */
export const leftOut = (n: number, most: number): string => `A task holds ${most} files, so ${n === 1 ? 'one was' : `${n} were`} left out.`

/** What has to go up yet, the small ones first: named by a task, here, not there, and not more than the server takes. */
export function toSend(named: ReadonlyMap<string, FileRef>, here: ReadonlySet<string>, there: ReadonlySet<string>): FileRef[] {
  return [...named.values()].filter((f) => here.has(f.id) && !there.has(f.id) && f.size <= FILE_MAX).sort((a, b) => a.size - b.size)
}

/**
 * What to delete here: files no task has named for as long as the trash keeps one. `since` says from when each has been
 * without a task, as it was last written down; one that is named again is out of it.
 */
export function tidied(here: Iterable<string>, named: ReadonlyMap<string, unknown>, since: Record<string, number>, now: number): { drop: string[]; since: Record<string, number> } {
  const drop: string[] = []
  const next: Record<string, number> = {}
  for (const id of here) {
    if (named.has(id)) continue
    // A clock that went back is no reason to keep one for years.
    const from = Math.min(typeof since[id] === 'number' ? since[id] : now, now)
    if (now - from >= FILE_KEEP_MS) drop.push(id)
    else next[id] = from
  }
  return { drop, since: next }
}

// ---------------------------------------------------------------- what a page has of it

/** The files of this device, for the strip under a task (lib/Files.tsx): from the shell on a computer, from the app's own folder on the iPhone, in the browser's store elsewhere. */
export interface FilesHere {
  /** The most this device keeps of one, in bytes. */
  most: number
  /** Keeps the bytes and sends them to the account by and by; the id they go by. */
  keep(bytes: Uint8Array): Promise<string>
  /** The bytes, from the account where they are not here. Rejects with why there are none, in words. */
  read(id: string): Promise<Uint8Array>
  stands(ids: string[]): Promise<{ signedIn: boolean; of: Record<string, FileStands> }>
  /** One of them went somewhere. */
  onStands(fn: () => void): () => void
  /** The system's own window to choose some, where the page cannot open one itself; null when nothing was chosen. One that is bigger than `most` comes without its bytes. */
  pick?(): Promise<{ name: string; size: number; bytes: Uint8Array | null }[] | null>
  /** What waits to go up goes now, whatever it waited for. */
  retry(): void
  /** A copy where the person says; false when they changed their mind. */
  save?(f: FileRef): Promise<boolean>
  /** Shown in its folder. */
  show?(f: FileRef): Promise<void>
  /** Opened in the program the system has for it; only what `canOpen` says. */
  open?(f: FileRef): Promise<void>
  /** Where all of them lie, for whoever exports the rest; null where there are none, or no folder. */
  folder?(): Promise<string | null>
  /** The system's share sheet, on a phone. */
  share?(f: FileRef): Promise<void>
}
