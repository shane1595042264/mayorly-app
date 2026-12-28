import { describe, expect, it } from 'vitest'
import type { FileRef } from '../core/index'
import { bare, canOpen, endedAs, FILE_KEEP_MS, FILE_MAX, fitted, isText, kindOf, leftOut, MB, meantAsFiles, nameFor, openAs, refused, safeName, sizeSaid, sniffed, standsSaid, tidied, toSend, turnOf, typeOf } from './files'

const bytes = (...parts: (number[] | string | Uint8Array)[]) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : [...p])))
const text = (b: Uint8Array | null) => String.fromCharCode(...(b ?? []))
const id = (n: number) => n.toString(16).padStart(64, '0')
const ref = (n: number, size = 1000): FileRef => ({ id: id(n), name: `${n}.jpg`, type: 'image/jpeg', size, at: 0 })

// ---- pictures made by hand ----
const seg = (marker: number, body: Uint8Array) => bytes([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255], body)
/** An Exif block with one entry: which way it is up. */
const exif = (turn: number) => bytes('Exif', [0, 0], 'II', [42, 0, 8, 0, 0, 0], [1, 0], [0x12, 0x01, 3, 0, 1, 0, 0, 0, turn, 0, 0, 0], [0, 0, 0, 0], 'GPS 40.7 N')
const scan = bytes([0xff, 0xda, 0, 4, 1, 2], [9, 0xff, 0, 8, 0xff, 0xd3, 7])
const jpeg = (turn = 1) => bytes([0xff, 0xd8], seg(0xe0, bytes('JFIF')), seg(0xe1, exif(turn)), seg(0xe2, bytes('ICC_PROFILE', [0], 'colours')), seg(0xe2, bytes('MPF', [0], 'second')), seg(0xed, bytes('Photoshop by Pat')), seg(0xfe, bytes('a comment')), seg(0xdb, bytes('tables')), scan, seg(0xc4, bytes('more')), scan, [0xff, 0xd9], 'a second picture, with its GPS')
const chunk = (name: string, body: string) => bytes([0, 0, 0, body.length], name, body, 'crc!')
const png = bytes([0x89], 'PNG\r\n', [0x1a, 0x0a], chunk('IHDR', 'size'), chunk('eXIf', 'GPS'), chunk('tEXt', 'Author Pat'), chunk('iCCP', 'colours'), chunk('IDAT', 'picture'), chunk('iTXt', 'xmp'), chunk('IEND', ''), 'behind it')
const riff = (name: string, body: Uint8Array) => bytes(name, [body.length, 0, 0, 0], body, body.length % 2 ? [0] : [])
const webp = bytes('RIFF', [0, 0, 0, 0], 'WEBP', riff('VP8X', bytes([0x1c, 0, 0, 0, 1, 0, 0, 1, 0, 0])), riff('VP8 ', bytes('odd')), riff('EXIF', bytes('GPS!')), riff('XMP ', bytes('words')))

describe('what a file is', () => {
  it('goes by its bytes, whatever it says', () => {
    expect([jpeg(), png, webp, bytes('GIF89a'), bytes('%PDF-1.7'), bytes('MZ')].map(sniffed)).toEqual(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', null])
    expect(typeOf('image/png', jpeg())).toBe('image/jpeg')
    expect(typeOf('image/png', bytes('MZ a program'))).toBe('application/octet-stream')
    expect(typeOf('Text/Plain; charset=utf-8', bytes('hello'))).toBe('text/plain')
    expect(typeOf('', bytes('hello'))).toBe('application/octet-stream')
  })
  it('draws no SVG and no page as a picture, and opens only what is no program', () => {
    expect(['image/svg+xml', 'text/html', 'image/heic', 'image/png', 'application/pdf', 'video/mp4', 'application/zip'].map((type) => kindOf({ type }))).toEqual(['file', 'file', 'file', 'picture', 'pdf', 'film', 'archive'])
    expect(['image/svg+xml', 'text/html', 'application/x-msdownload', 'application/pdf', 'text/plain'].map((type) => canOpen({ type }))).toEqual([false, false, false, true, true])
    expect(openAs(bytes('#!/bin/sh\nrm things'))).toBe('txt')
    expect(openAs(bytes('MZ', [0, 1]))).toBeNull()
    expect(openAs(png)).toBe('png')
    expect([isText(bytes([0xff, 0xfe, 65])), isText(new TextEncoder().encode('Käse 花')), isText(new Uint8Array())]).toEqual([false, true, false])
  })
  it('says how big it is', () => {
    expect([1, 900, 2048, 850_000, 1.4 * MB, 10 * MB, 99.6 * MB].map(sizeSaid)).toEqual(['1 byte', '900 bytes', '2 KB', '830 KB', '1.4 MB', '10 MB', '100 MB'])
  })
})

describe('what a file is called', () => {
  it('on a disk has nothing in it that a system takes for something else', () => {
    expect(['../a/b.pdf', 'what? "now".txt', '.hidden', 'nul.txt', 'CON', 'end. ', '???'].map(safeName)).toEqual(['a b.pdf', 'what now .txt', 'hidden', '_nul.txt', '_CON', 'end', 'File'])
    expect(endedAs('invoice.pdf.exe', 'txt')).toBe('invoice.pdf.txt')
    expect(endedAs('.exe', 'png')).toBe('exe.png')
  })
  it('follows what it became, and a pasted one is called by when', () => {
    const at = new Date(2026, 11, 28, 9, 5)
    expect(nameFor('sink.HEIC', 'image/jpeg', at)).toBe('sink.jpg')
    expect(nameFor('sink.jpeg', 'image/jpeg', at)).toBe('sink.jpeg')
    expect(nameFor('v1.2 plan', 'image/png', at)).toBe('v1.2 plan.png')
    expect(nameFor('plan.pdf', 'application/pdf', at)).toBe('plan.pdf')
    expect(nameFor('image.png', 'image/jpeg', at)).toBe('Picture 2026-12-28 09.05.jpg')
    expect(nameFor('', 'application/octet-stream', at)).toBe('File 2026-12-28 09.05')
  })
})

describe('a picture without what is written beside it', () => {
  it('keeps a JPEG to the letter but for the place, the words and what stands behind its end', () => {
    const b = text(bare(jpeg(), 'image/jpeg'))
    for (const gone of ['GPS', 'Exif', 'Pat', 'a comment', 'MPF', 'second']) expect(b).not.toContain(gone)
    for (const kept of ['JFIF', 'ICC_PROFILE', 'colours', 'tables', 'more', text(scan)]) expect(b).toContain(kept)
    expect(b.endsWith('\u00ff\u00d9')).toBe(true)
    // Done twice it is the same, so the same picture has one id.
    expect(text(bare(bare(jpeg(), 'image/jpeg')!, 'image/jpeg'))).toBe(b)
  })
  it('knows which way a photo is up', () => {
    expect([turnOf(jpeg()), turnOf(jpeg(6)), turnOf(bare(jpeg(6), 'image/jpeg')!), turnOf(png)]).toEqual([1, 6, 1, 1])
  })
  it('does so with a PNG and a WebP, and leaves a broken one to be drawn anew', () => {
    const p = text(bare(png, 'image/png'))
    for (const gone of ['GPS', 'Pat', 'xmp', 'behind']) expect(p).not.toContain(gone)
    expect([p.includes('colours'), p.includes('picture'), p.endsWith('IENDcrc!')]).toEqual([true, true, true])
    const w = bare(webp, 'image/webp')!
    expect([text(w).includes('GPS'), text(w).includes('words'), w[20]]).toEqual([false, false, 0x10])
    expect(new DataView(w.buffer).getUint32(4, true)).toBe(w.length - 8)
    expect([bare(png.subarray(0, 40), 'image/png'), bare(jpeg().subarray(0, 60), 'image/jpeg'), bare(bytes('MZ'), 'application/zip')]).toEqual([null, null, null])
  })
  it('is no longer than two thousand on its longest side, and never made bigger', () => {
    expect([fitted(4000, 3000), fitted(800, 600), fitted(10_000, 3)]).toEqual([{ w: 2000, h: 1500 }, { w: 800, h: 600 }, { w: 2000, h: 1 }])
  })
})

describe('where a file is', () => {
  it('is said only where there is something to say', () => {
    expect(standsSaid({ here: true, there: true }, true)).toBe('')
    expect(standsSaid({ here: true, there: false }, false)).toBe('')
    expect(standsSaid({ here: true, there: null }, true)).toBe('')
    expect(standsSaid({ here: true, there: false }, true)).toBe('Waits to go to your account')
    expect(standsSaid({ here: true, there: false, stays: 'big' }, true)).toBe('Only on this device: the account takes files up to 10 MB')
    expect(standsSaid({ here: true, there: false, stays: 'full' }, true)).toBe('Only on this device: the 100 MB of the account are used up')
    expect(standsSaid({ here: false, there: false }, true)).toContain('once the device it was added on has sent it')
    expect(standsSaid({ here: false, there: null }, false)).toContain('Sign in')
  })
  it('goes up when a task names it, the small ones first, and stays when it is too big', () => {
    const named = new Map([ref(1, 5000), ref(2, 20), ref(3), ref(4, FILE_MAX + 1), ref(5)].map((f) => [f.id, f]))
    expect(toSend(named, new Set([id(1), id(2), id(4), id(5), id(9)]), new Set([id(5)])).map((f) => f.name)).toEqual(['2.jpg', '1.jpg'])
  })
  it('goes for good thirty days after the last task that named it, and not when one names it again', () => {
    const day = 86_400_000
    const a = tidied([id(1), id(2)], new Map([[id(2), 1]]), {}, 100 * day)
    expect(a).toEqual({ drop: [], since: { [id(1)]: 100 * day } })
    expect(tidied([id(1)], new Map(), a.since, 100 * day + FILE_KEEP_MS - 1).drop).toEqual([])
    expect(tidied([id(1)], new Map(), a.since, 100 * day + FILE_KEEP_MS)).toEqual({ drop: [id(1)], since: {} })
    expect(tidied([id(1)], new Map([[id(1), 1]]), a.since, 200 * day)).toEqual({ drop: [], since: {} })
    // The clock was far ahead when it was written down.
    expect(tidied([id(1)], new Map(), { [id(1)]: 900 * day }, 100 * day).since).toEqual({ [id(1)]: 100 * day })
  })
  it('is told from words that were pasted', () => {
    expect(meantAsFiles([], 'hello', false)).toBe(false)
    expect(meantAsFiles(['image.png'], '', true)).toBe(true)
    // Cells of a sheet, with a picture of them; a file out of its folder, with its name.
    expect(meantAsFiles(['image.png'], 'ferns\t3', true)).toBe(false)
    expect(meantAsFiles(['image.png'], 'ferns\t3', false)).toBe(true)
    expect(meantAsFiles(['a.pdf', 'b.pdf'], 'a.pdf\r\n/tmp/b.pdf', true)).toBe(true)
  })
  it('says why one is not taken', () => {
    expect(refused({ name: 'film.mov', size: 240 * MB }, 100 * MB)).toBe('film.mov is 240 MB. Up to 100 MB can be kept on a task.')
    expect(refused({ name: 'folder', size: 0 }, 100 * MB)).toContain('nothing in folder')
    expect(refused({ name: 'a.txt', size: 5 }, 100 * MB)).toBeNull()
    expect(leftOut(3, 20)).toBe('A task holds 20 files, so 3 were left out.')
  })
})
