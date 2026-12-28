import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { keep, replace } from './whole'

const dir = mkdtempSync(join(tmpdir(), 'whole-'))
afterEach(() => {
  chmodSync(dir, 0o700)
  for (const f of readdirSync(dir)) rmSync(join(dir, f), { recursive: true })
})

it('puts a file in the place of the last one, and leaves nothing beside it', () => {
  const file = join(dir, 'a.bin')
  replace(file, 'one')
  keep(file, Buffer.from('two'))
  expect([readFileSync(file, 'utf8'), readdirSync(dir)]).toEqual(['two', ['a.bin']])
})

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('writes it where it stands when no new one can take its place', () => {
  const file = join(dir, 'a.bin')
  writeFileSync(file, 'one')
  chmodSync(dir, 0o500)
  keep(file, 'two')
  expect(readFileSync(file, 'utf8')).toBe('two')
})
