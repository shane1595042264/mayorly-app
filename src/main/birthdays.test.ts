import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { birthdayReader, contactsBin, contactsLine, runContacts, SHOWN_FRESH_MS, type Birthdays, type ContactsMode, type ContactsReading } from './birthdays'
import type { BirthdayAccess } from '../shared/bridge'

const ann = { name: 'Ann Lee', month: 3, day: 14 }

/** A Mac whose Contacts answer as told, and what the reader did with them. */
function mac(opts: { access?: BirthdayAccess; people?: unknown[]; on?: boolean; listed?: boolean; error?: string; answer?: BirthdayAccess } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'mayorly-birthdays-'))
  let access: BirthdayAccess = opts.access ?? 'authorized'
  const runs: ContactsMode[] = []
  const kept: unknown[][] = []
  let asking = 0
  let t = 1_000_000
  const m = {
    dataDir,
    runs,
    kept,
    get asking() { return asking },
    on: opts.on ?? true,
    listed: opts.listed ?? false,
    set access(a: BirthdayAccess) { access = a },
    wait(ms: number) { t += ms },
    reader: null as unknown as Birthdays,
  }
  m.reader = birthdayReader({
    bin: '/nonexistent',
    dataDir,
    on: () => m.on,
    listed: () => m.listed,
    keep: (people) => {
      kept.push(people)
      m.listed = people.length > 0
    },
    asking: async (fn) => {
      asking++
      return fn()
    },
    log: () => {},
    now: () => t,
    run: async (mode): Promise<ContactsReading | null> => {
      runs.push(mode)
      if (mode === 'ask' && access === 'notDetermined') access = opts.answer ?? 'authorized'
      if (mode === 'status') return { access }
      if (opts.error && (access === 'authorized' || access === 'limited')) return { access, error: opts.error }
      return access === 'authorized' || access === 'limited' ? { access, people: opts.people ?? [ann] } : { access }
    },
  })
  return m
}

const made: Birthdays[] = []
afterEach(() => {
  for (const r of made.splice(0)) r.stop()
})
const track = <T extends { reader: Birthdays }>(m: T) => (made.push(m.reader), m)

describe("the reader's line", () => {
  it('reads what the reader says and nothing else', () => {
    expect(contactsLine('{"status":"authorized","people":[{"name":"Ann"}]}')).toEqual({ access: 'authorized', people: [{ name: 'Ann' }] })
    expect(contactsLine('{"status":"denied"}')).toEqual({ access: 'denied' })
    expect(contactsLine('{"status":"authorized","error":"x"}')).toEqual({ access: 'authorized', error: 'x' })
    expect(contactsLine('{"status":"maybe"}')).toBeNull()
    expect(contactsLine('not json')).toBeNull()
    expect(contactsLine('[1]')).toBeNull()
  })
  it('finds the reader inside the app, or in the checkout', () => {
    expect(contactsBin(true, '/A.app/Contents/Resources', '/x')).toBe(join('/A.app/Contents/Resources', 'contacts'))
    expect(contactsBin(false, '/r', '/repo')).toBe(join('/repo', 'build', 'mac', 'contacts'))
  })
  // A shell script stands in for the reader, which Windows cannot run.
  it.skipIf(process.platform === 'win32')('runs the reader and takes its last line; asking names Mayorly as its parent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-contacts-bin-'))
    const bin = join(dir, 'contacts')
    writeFileSync(bin, '#!/bin/sh\necho "starting"\necho "{\\"status\\":\\"authorized\\",\\"people\\":[{\\"name\\":\\"$1 $2\\"}]}"\n')
    chmodSync(bin, 0o755)
    expect(await runContacts(bin, 'read', 5000)).toEqual({ access: 'authorized', people: [{ name: 'read ' }] })
    expect(await runContacts(bin, 'ask', 5000, 4242)).toEqual({ access: 'authorized', people: [{ name: 'ask 4242' }] })
    expect(await runContacts(join(dir, 'missing'), 'read', 5000)).toBeNull()
  })
})

describe("a Mac's birthdays", () => {
  it('keeps what an allowed reading finds', async () => {
    const m = track(mac())
    await m.reader.refresh('a test')
    expect(m.kept).toEqual([[ann]])
    expect(await m.reader.status()).toMatchObject({ reads: true, access: 'authorized', found: 1, error: null })
  })
  it('never asks macOS when only reading, and keeps nothing before it was answered', async () => {
    const m = track(mac({ access: 'notDetermined' }))
    await m.reader.refresh('a test')
    expect(m.runs).toEqual(['read'])
    expect(m.kept).toEqual([])
    expect(m.asking).toBe(0)
  })
  it('sends an empty reading when Contacts are refused or the setting is off, which takes the list out', async () => {
    const logs: string[] = []
    const refused = track(mac({ access: 'denied', listed: true }))
    await refused.reader.refresh('a test')
    expect(refused.kept).toEqual([[]])
    const off = track(mac({ on: false, listed: true }))
    await off.reader.refresh('a test')
    expect(off.kept).toEqual([[]])
    expect(off.runs).toEqual([])
    // With no list of its own it still sends one (it lets other devices' old lists go, or writes nothing), and says nothing.
    const never = birthdayReader({
      bin: '/nonexistent', dataDir: refused.dataDir, on: () => true, listed: () => false, keep: (p) => never_kept.push(p), log: (...a) => logs.push(a.join(' ')), asking: (fn) => fn(),
      run: async () => ({ access: 'denied' }),
    })
    const never_kept: unknown[][] = []
    made.push(never)
    await never.refresh('a test')
    expect(never_kept).toEqual([[]])
    expect(logs.filter((l) => l.includes('taken out'))).toEqual([])
  })
  it('keeps the list it has when a reading fails', async () => {
    const m = track(mac({ listed: true, error: 'The operation could not be completed' }))
    await m.reader.refresh('a test')
    expect(m.kept).toEqual([])
    expect((await m.reader.status()).error).toBe('The operation could not be completed')
  })
  it('asks macOS once, the first time the calendar shows, then only reads', async () => {
    const m = track(mac({ access: 'notDetermined' }))
    const st = await m.reader.ask('the Calendar tab opened')
    expect(m.asking).toBe(1)
    expect(m.kept).toEqual([[ann]])
    expect(st).toMatchObject({ asked: true, access: 'authorized', found: 1 })
    expect(JSON.parse(readFileSync(join(m.dataDir, 'birthdays.json'), 'utf8')).askedAt).toBeTypeOf('number')
    await m.reader.ask('again')
    expect(m.asking).toBe(1)
  })
  it('remembers across launches that it asked', async () => {
    const first = track(mac({ access: 'notDetermined', answer: 'notDetermined' }))
    await first.reader.ask('the Calendar tab opened')
    expect(first.asking).toBe(1)
    expect(existsSync(join(first.dataDir, 'birthdays.json'))).toBe(true)
    const later = birthdayReader({
      bin: '/nonexistent', dataDir: first.dataDir, on: () => true, listed: () => false, keep: () => {}, log: () => {},
      asking: async (fn) => { throw new Error(`asked again ${String(fn)}`) },
      run: async (mode) => (mode === 'status' || mode === 'read' ? { access: 'notDetermined' } : null),
    })
    made.push(later)
    await expect(later.ask('the Calendar tab opened')).resolves.toMatchObject({ asked: true })
  })
  it('asks again when the person asks (Allow, the setting turned back on) and macOS never answered', async () => {
    const m = track(mac({ access: 'notDetermined', answer: 'notDetermined' }))
    await m.reader.ask('the Calendar tab opened')
    await m.reader.ask('Allow in Settings', true)
    expect(m.asking).toBe(2)
    // Refused: macOS would not show its question again, so nothing is asked.
    m.access = 'denied'
    await m.reader.ask('Allow in Settings', true)
    expect(m.asking).toBe(2)
  })
  it('reads again when the calendar shows only if the last reading is old', async () => {
    const m = track(mac())
    await m.reader.ask('the Calendar tab opened')
    const runs = m.runs.length
    const settle = () => new Promise((r) => setTimeout(r, 0))
    m.reader.shown()
    await settle()
    expect(m.runs.length).toBe(runs)
    m.wait(SHOWN_FRESH_MS + 1)
    m.reader.shown()
    await settle()
    expect(m.runs.slice(runs)).toEqual(['read'])
    // Never answered: macOS is asked once, and each open after that only reads, which never asks.
    const waiting = track(mac({ access: 'notDetermined', answer: 'notDetermined' }))
    waiting.reader.shown()
    await settle()
    expect(waiting.asking).toBe(1)
    const tried = waiting.runs.length
    waiting.reader.shown()
    await settle()
    expect(waiting.runs.slice(tried)).toEqual(['read'])
    expect(waiting.asking).toBe(1)
  })
  it('leaves an unanswered question as no answer: no error, and Allow asks again', async () => {
    const m = track(mac({ access: 'notDetermined', answer: 'notDetermined' }))
    // The reader is put away after ten minutes with macOS's question still up: it says nothing.
    const reader = birthdayReader({
      bin: '/nonexistent', dataDir: m.dataDir, on: () => true, listed: () => false, keep: () => {}, log: () => {}, asking: (fn) => fn(),
      run: async (mode) => (mode === 'ask' ? null : { access: 'notDetermined' }),
    })
    made.push(reader)
    const st = await reader.ask('the Calendar tab opened')
    expect(st).toMatchObject({ access: 'notDetermined', asked: true, error: null })
  })
  it('reads at once when Contacts were allowed in System Settings after a no', async () => {
    const m = track(mac({ access: 'denied' }))
    await m.reader.ask('the Calendar tab opened')
    expect(m.kept).toEqual([[]])
    expect(m.asking).toBe(0)
    // Turned on in System Settings: Settings' next look reads them, without waiting six hours.
    m.access = 'authorized'
    await m.reader.status()
    await new Promise((r) => setTimeout(r, 0))
    expect(m.kept).toEqual([[], [ann]])
  })
  it('reads each time the calendar shows while Contacts are not allowed, since a reading never asks', async () => {
    const m = track(mac({ access: 'denied' }))
    await m.reader.ask('the Calendar tab opened')
    const reads = () => m.runs.filter((r) => r === 'read').length
    const before = reads()
    m.access = 'authorized'
    m.reader.shown()
    await new Promise((r) => setTimeout(r, 0))
    expect(reads()).toBe(before + 1)
    expect(m.kept.at(-1)).toEqual([ann])
  })
  it('clears an earlier error once there is nothing to read, so Settings offers Allow', async () => {
    const m = track(mac({ error: 'The operation could not be completed' }))
    await m.reader.refresh('a test')
    expect((await m.reader.status()).error).toBe('The operation could not be completed')
    m.access = 'notDetermined'
    expect((await m.reader.status()).error).toBeNull()
  })
  it('does nothing in a build with no reader (Windows, the App Store build)', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'mayorly-birthdays-'))
    const kept: unknown[][] = []
    const r = birthdayReader({ bin: join(dataDir, 'none'), dataDir, on: () => true, listed: () => true, keep: (p) => kept.push(p), asking: (fn) => fn(), log: () => {} })
    made.push(r)
    await r.refresh('a test')
    await r.ask('a test')
    r.shown()
    expect(kept).toEqual([])
    expect(await r.status()).toEqual({ reads: false, access: null, asked: false, readAt: null, found: null, error: null })
  })
})
