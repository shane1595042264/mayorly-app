import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { shaOf, TaskFiles } from './files'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mayorly-files-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const bytes = (text: string) => new Uint8Array(Buffer.from(text))
const mode = (path: string) => (statSync(path).mode & 0o777).toString(8)

describe('the files folder beside the save', () => {
  it('is not there until there is something in it, and is nobody else\'s', async () => {
    const files = new TaskFiles(dir)
    expect([await files.list(), await files.loadSince(), readdirSync(dir)]).toEqual([[], {}, []])
    await files.saveSince({})
    expect(readdirSync(dir)).toEqual([])
    const id = await shaOf(bytes('a fern'))
    await files.write(id, bytes('a fern'))
    expect(Buffer.from((await files.read(id))!).toString()).toBe('a fern')
    expect(await files.list()).toEqual([id])
    if (process.platform !== 'win32') expect([mode(files.dir), mode(join(files.dir, id))]).toEqual(['700', '600'])
    await files.remove(id)
    expect([await files.read(id), await files.list()]).toEqual([null, []])
  })

  it('takes nothing for a file but an id, and clears away what never came to its end', async () => {
    const files = new TaskFiles(dir)
    writeFileSync(join(dir, 'mayorly.json'), 'the save')
    await expect(files.write('../mayorly.json', bytes('x'))).rejects.toThrow('sha256')
    await files.remove('../mayorly.json')
    expect([await files.read('../mayorly.json'), readFileSync(join(dir, 'mayorly.json'), 'utf8')]).toEqual([null, 'the save'])
    mkdirSync(files.dir, { recursive: true })
    writeFileSync(join(files.dir, `${'a'.repeat(64)}.12-1.tmp`), 'half')
    writeFileSync(join(files.dir, '.DS_Store'), '')
    expect(await files.list()).toEqual([])
    expect(readdirSync(files.dir)).toEqual(['.DS_Store'])
  })

  it('knows from one start to the next since when one has been without a task', async () => {
    await new TaskFiles(dir).saveSince({ ['a'.repeat(64)]: 5, nonsense: 6 })
    expect(await new TaskFiles(dir).loadSince()).toEqual({ ['a'.repeat(64)]: 5 })
    writeFileSync(join(dir, 'files', 'unnamed.json'), '{ half')
    expect(await new TaskFiles(dir).loadSince()).toEqual({})
  })
})

describe('a copy with a name', () => {
  const id = 'b'.repeat(64)
  it('has the name a system can keep, and is only to be read', async () => {
    const files = new TaskFiles(dir)
    const at = (await files.copy({ id, name: '../../the: plan.zip' }, bytes('PK'), false))!
    expect([basename(at), at.startsWith(join(dir, 'opened')), readFileSync(at, 'utf8')]).toEqual(['the plan.zip', true, 'PK'])
    if (process.platform !== 'win32') expect(mode(at)).toBe('400')
    expect(await files.copy({ id, name: '../../the: plan.zip' }, bytes('PK'), false)).toBe(at)
    // Gone with the next start.
    new TaskFiles(dir)
    expect(readdirSync(dir)).toEqual([])
  })
  it('is opened as what it is, and a program not at all', async () => {
    const files = new TaskFiles(dir)
    expect(basename((await files.copy({ id, name: 'invoice.pdf.command' }, bytes('#!/bin/sh\necho hi'), true))!)).toBe('invoice.pdf.txt')
    expect(basename((await files.copy({ id, name: 'plan' }, bytes('%PDF-1.7 ...'), true))!)).toBe('plan.pdf')
    expect(await files.copy({ id, name: 'photo.jpg' }, new Uint8Array([0x4d, 0x5a, 0, 1]), true)).toBeNull()
  })
})
