import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The picture of the screen that may go along with a question to an AI (shot.swift), for real: only on CI's Mac runner
// (ci.yml, job `shot`), whose screen shows nobody's. Never on anybody's own computer.

interface Told { ok: boolean; why?: string; data?: string; width?: number; height?: number }
const shot = (...args: string[]) => JSON.parse(execFileSync(join('build', 'mac', 'shot'), args, { maxBuffer: 32 << 20, timeout: 20_000 }).toString()) as Told

describe.skipIf(process.platform !== 'darwin' || !process.env.E2E_SHOT)('a picture of the screen', () => {
  it('is a small JPEG of the screen in use, or of the main one', () => {
    const allowed = shot('status').ok
    for (const which of ['active', 'main']) {
      const r = shot('take', which, '1280', 'app.mayorly')
      // Without leave it takes none, and has macOS ask nobody.
      if (!allowed) {
        expect(r).toEqual({ ok: false, why: 'permission' })
        continue
      }
      expect(r).toMatchObject({ ok: true })
      const jpeg = Buffer.from(r.data!, 'base64')
      if (process.env.E2E_SHOT_OUT) writeFileSync(join(process.env.E2E_SHOT_OUT, `${which}.jpg`), jpeg)
      expect([jpeg[0], jpeg[1], Math.max(r.width!, r.height!) <= 1280, r.width! > 300, jpeg.length > 5_000]).toEqual([0xff, 0xd8, true, true, true])
    }
    console.log(allowed ? 'the screen was taken' : 'this runner allows no picture')
  })
})
