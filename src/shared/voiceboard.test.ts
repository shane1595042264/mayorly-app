import { describe, expect, it } from 'vitest'
import { reduce, sampleState } from '../core/index'
import { COUCH_COLOR } from './pulse'
import { WINDOW_MS, type Choice, type VoiceReply } from './voice'
import { boardOf, showing } from './voiceboard'

const T0 = Date.parse('2026-12-23T15:00:00Z')
let n = 0
const ctx = { now: T0, newId: () => `s${++n}`, random: () => 0.5, device: 'mac' }
const s = [{ type: 'entry/capture' as const, text: 'legal: Report' }, { type: 'leisure/add' as const, title: "Baldur's Gate 3" }].reduce((x, a) => reduce(x, a, ctx).state, sampleState(T0, ctx.newId))
const [entry, item] = [s.entries[0], s.leisure[0]]
const options = [{ id: entry.id, title: entry.title, where: 'LEG' }, { id: item.id, title: "Baldur's Gate 3", where: 'Couch' }] as Choice[]
const act: VoiceReply = { kind: 'act', actions: [], says: 'Paused', why: { cause: 'voice', via: 'Voice', detail: 'Said "pause"' } }

describe('what an answer to something said shows', () => {
  it('is nothing for what was no command, or is still with the clerk', () => {
    expect([showing({ kind: 'none' }, s, T0, false), showing({ kind: 'clerk', words: 'the gate game', options }, s, T0, false)]).toEqual([null, null])
  })

  it('is big for choices and a question, whatever is on the screen, for as long as there is time to answer', () => {
    for (const small of [false, true]) {
      const which = showing({ kind: 'choose', options, says: 'Which one?' }, s, T0, small)!
      expect(which.caption).toBeNull()
      expect(which.board).toMatchObject({ kind: 'choose', says: 'Which one?', until: T0 + WINDOW_MS, ms: WINDOW_MS })
      expect(which.board!.options.map((o) => [o.title, o.where])).toEqual([[entry.title, 'LEG'], ["Baldur's Gate 3", 'Couch']])
      expect(which.board!.options[1].color).toBe(COUCH_COLOR)
      expect(which.board!.options[0].color).not.toBe(COUCH_COLOR)
      // Out loud, a number is the word for it.
      expect(which.aloud).toBe(`Which one? 1, ${entry.title}. 2, Baldur's Gate three.`)
      expect(showing({ kind: 'confirm', says: 'Clear Report? Say yes or no.' }, s, T0, small)!.board).toMatchObject({ kind: 'confirm', until: T0 + WINDOW_MS })
    }
  })

  it('is a yes or no for one that may not be it', () => {
    const r = showing({ kind: 'choose', options: [{ id: entry.id, title: '1:1 with Mike', where: 'LEG' }], says: 'Did you mean 1:1 with Mike?' }, s, T0, false)!
    expect(r.board).toMatchObject({ kind: 'confirm', says: 'Did you mean 1:1 with Mike?', options: [], until: T0 + WINDOW_MS })
    expect(r.aloud).toBe('Did you mean one on one with Mike?')
  })

  it('is beside the pet for what was done, which hits the screen by itself', () => {
    expect(showing(act, s, T0, false)).toEqual({ board: null, caption: 'Paused', aloud: 'Paused' })
    // Where a plain switch landed only the state after can say.
    expect(showing({ ...act, says: null } as VoiceReply, s, T0, false)).toEqual({ board: null, caption: null, aloud: '' })
  })

  it('is a line in the middle for words alone, up for longer the longer it is, and beside the pet in a game', () => {
    const say = (says: string, small = false) => showing({ kind: 'say', says }, s, T0, small)!
    expect(say('Report, 12 minutes').board).toMatchObject({ kind: 'line', says: 'Report, 12 minutes', options: [] })
    expect(say('x'.repeat(80)).board!.ms).toBeGreaterThan(say('x'.repeat(20)).board!.ms)
    expect(say('x'.repeat(20)).board!.until).toBe(T0 + say('x'.repeat(20)).board!.ms)
    expect(say('Report, 12 minutes', true)).toEqual({ board: null, caption: 'Report, 12 minutes', aloud: 'Report, 12 minutes' })
    expect(showing({ kind: 'capture', line: 'milk', says: 'Added: milk' }, s, T0, false)!.board).toMatchObject({ kind: 'line', says: 'Added: milk' })
  })

  it('keeps the time it is given', () => {
    expect(boardOf(s, T0, 'line', 'Looking for the gate game', [], 12_000)).toMatchObject({ until: T0 + 12_000, ms: 12_000 })
  })
})
