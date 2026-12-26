import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PetSprite, petDrawn } from './PetSprite'

// Which pet drawings exist, for each test: art() answers from this.
const drawn = vi.hoisted(() => ({ ids: new Set<string>() }))
vi.mock('../lib/art', async (load) => {
  const real = await load<typeof import('../lib/art')>()
  return { ...real, art: (id: string) => (id.startsWith('pet.') ? (drawn.ids.has(id) ? `${id}.png` : undefined) : real.art(id as never)) }
})

describe('a drawing of the pet', () => {
  beforeEach(() => {
    drawn.ids = new Set()
  })

  it('is drawn once its file is there', () => {
    expect(petDrawn('run.left')).toBe(false)
    drawn.ids.add('pet.tomato.run.left')
    expect(petDrawn('run.left')).toBe(true)
  })

  it('shows the one frame asked for, whole pixels from the top', () => {
    drawn.ids.add('pet.tomato.look')
    const out = renderToStaticMarkup(createElement(PetSprite, { state: 'look', frame: 3 }))
    expect(out).toContain('background-size:72px 576px')
    expect(out).toContain('background-position:0 -216px')
  })

  it('centres a 24x24 drawing on the 48 px tomato on whole pixels', () => {
    drawn.ids.add('pet.tomato.gaming')
    const out = renderToStaticMarkup(createElement(PetSprite, { state: 'gaming' }))
    expect(out).toContain('width:72px;height:72px')
    expect(out).toContain('left:-12px;top:-12px')
    expect(renderToStaticMarkup(createElement(PetSprite, { state: 'rest' }))).toBe('')
  })

  it('turns the work strip by a timer: a CSS animation would wake the page at every refresh, all day', () => {
    drawn.ids.add('pet.tomato.work')
    const out = renderToStaticMarkup(createElement(PetSprite, { state: 'work' }))
    expect(out).toContain('background-size:72px 144px')
    expect(out).not.toContain('animation:')
  })
})
