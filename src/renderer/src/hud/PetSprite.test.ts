import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PetSprite, drawnPet, petStates } from './PetSprite'

// Which pet drawings exist, for each test: art() answers from this.
const drawn = vi.hoisted(() => ({ ids: new Set<string>() }))
vi.mock('../lib/art', async (load) => {
  const real = await load<typeof import('../lib/art')>()
  return { ...real, art: (id: string) => (id.startsWith('pet.') ? (drawn.ids.has(id) ? `${id}.png` : undefined) : real.art(id as never)) }
})

describe('the pet state', () => {
  beforeEach(() => {
    drawn.ids = new Set()
  })

  it('reads gaming first, then carried, then the desk', () => {
    expect(petStates({ gaming: true, held: true, tone: 'live' })).toEqual(['gaming', 'held', 'work'])
    expect(petStates({ gaming: false, held: false, tone: 'ready' })).toEqual(['hold'])
    expect(petStates({ gaming: false, held: false, tone: 'couch' })).toEqual(['couch'])
    expect(petStates({ gaming: false, held: false, tone: 'idle' })).toEqual(['idle'])
  })

  it('is the plain tomato with nothing drawn, and a moment not drawn gives way to the desk', () => {
    expect(drawnPet(petStates({ gaming: false, held: true, tone: 'live' }))).toBeNull()
    drawn.ids.add('pet.tomato.work')
    expect(drawnPet(petStates({ gaming: false, held: true, tone: 'live' }))).toBe('work')
    drawn.ids.add('pet.tomato.held')
    expect(drawnPet(petStates({ gaming: false, held: true, tone: 'live' }))).toBe('held')
    drawn.ids.add('pet.tomato.gaming')
    expect(drawnPet(petStates({ gaming: true, held: true, tone: 'live' }))).toBe('gaming')
  })

  it('centres a 24x24 drawing on the 48 px tomato on whole pixels', () => {
    drawn.ids.add('pet.tomato.gaming')
    const out = renderToStaticMarkup(createElement(PetSprite, { state: 'gaming' }))
    expect(out).toContain('width="72"')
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
