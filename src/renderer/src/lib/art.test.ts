import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ART, type ArtSpec } from './art'
import { PET_STATES } from '../hud/petMoves'

// mayorly-assets says what every canvas is; ART is the app's own copy of it. Where that repository
// stands beside this one the two are held together (not on CI, which has only this one).
const assets = [process.env.MAYORLY_ASSETS, '../mayorly-assets'].filter((p) => !!p).map((p) => resolve(p!)).find((p) => existsSync(join(p, 'classes.json')))

describe('the art the app knows', () => {
  it('has a canvas for every drawing of the pet, and a time for each frame of a strip', () => {
    for (const s of PET_STATES) {
      const spec: ArtSpec | undefined = (ART as Record<string, ArtSpec>)[`pet.tomato.${s}`]
      expect(spec, s).toBeDefined()
      expect(spec!.ms?.length ?? 1, s).toBe(spec!.frames)
    }
    expect(Object.keys(ART).filter((id) => id.startsWith('pet.')).length).toBe(PET_STATES.length)
  })

  it.skipIf(!assets)('is the art desk\'s, canvas by canvas and time by time', () => {
    const { classes } = JSON.parse(readFileSync(join(assets!, 'classes.json'), 'utf8'))
    for (const f of readdirSync(join(assets!, 'slots'))) {
      const slot = JSON.parse(readFileSync(join(assets!, 'slots', f), 'utf8'))
      const cls = classes[slot.class]
      if (slot.id.startsWith('glyph.') || cls.sheet) continue
      const spec: ArtSpec | undefined = (ART as Record<string, ArtSpec>)[slot.id]
      if (!spec) continue
      expect([spec.w, spec.h, spec.frames], slot.id).toEqual([cls.w, cls.h, cls.frames])
      if (slot.ms) expect(spec.ms, slot.id).toEqual(slot.ms)
    }
  })
})
