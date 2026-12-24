import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { PixelZoom } from '../lib/Pixel'
import { EyeMeter } from './EyeMeter'

const drawn = vi.hoisted(() => ({ ids: [] as string[] }))
vi.mock('../lib/art', async (real) => {
  const mod = await real<typeof import('../lib/art')>()
  return { ...mod, art: (id: string) => (drawn.ids.includes(id) ? `/art/${id}.png` : undefined) }
})

const RING = { open: { full: 0.8, rate: 0 }, low: { full: 0.05, rate: 0 }, due: { full: 0, rate: 0 }, rest: { full: 0.4, rate: 0.00001 } }
/** What stands in the middle of the disc: a drawing by its id and size, or our own cut-out. */
const core = (look: keyof typeof RING, ids: string[], o: { zoom?: number; size?: number } = {}) => {
  drawn.ids = ids
  const html = renderToStaticMarkup(createElement(PixelZoom.Provider, { value: o.zoom ?? 1 }, createElement(EyeMeter, { ring: { at: Date.now(), ...RING[look] }, size: o.size })))
  const img = /<img[^>]*src="\/art\/([\w.]+)\.png" width="(\d+)"/.exec(html)
  return img ? `${img[1]} ${img[2]}` : /hud-stat-core[^>]*><svg/.test(html) ? 'ours' : html
}

describe('the eye over the tomato', () => {
  it('is our own cut-out until the founder has drawn one', () => {
    for (const look of ['open', 'low', 'due', 'rest'] as const) expect(core(look, []), look).toBe('ours')
    // A look without the eye it belongs to would be of two hands.
    expect(core('due', ['icon.eye.due'])).toBe('ours')
  })

  it('is the drawing in every look once there is one, and the look\'s own where that is drawn too', () => {
    for (const look of ['open', 'low', 'due', 'rest'] as const) expect(core(look, ['icon.eye']), look).toBe('icon.eye 16')
    const all = ['icon.eye', 'icon.eye.low', 'icon.eye.due', 'icon.eye.rest']
    expect([core('open', all), core('low', all), core('due', all), core('rest', all)]).toEqual(['icon.eye 16', 'icon.eye.low 16', 'icon.eye.due 16', 'icon.eye.rest 16'])
  })

  it('stays the drawing at any size of the pet, and is twice as big on the black screen', () => {
    for (const zoom of [0.7, 0.9, 1.1, 1.6]) expect(core('open', ['icon.eye'], { zoom }), `${zoom}`).toBe('icon.eye 16')
    expect(core('rest', ['icon.eye'], { size: 72 })).toBe('icon.eye 32')
  })
})
