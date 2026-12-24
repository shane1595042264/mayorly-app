import { describe, expect, it } from 'vitest'
import { reduce, sampleState } from '../core/index'
import { COUCH_COLOR } from './pulse'
import { hear, VOICE_START, WINDOW_MS, type Choice, type VoiceReply } from './voice'
import { aloudOf, boardOf, showing, titlesAloud } from './voiceboard'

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
      // Out loud, one after another, and a number is the word for it.
      expect(which.aloud).toEqual(['Which one?', `One, ${entry.title}.`, "Two, Baldur's Gate 3."])
      expect(showing({ kind: 'confirm', says: 'Clear Report? Say yes or no.' }, s, T0, small)!.board).toMatchObject({ kind: 'confirm', until: T0 + WINDOW_MS })
    }
  })

  it('is a yes or no for one that may not be it', () => {
    const r = showing({ kind: 'choose', options: [{ id: entry.id, title: '1:1 with Mike', where: 'LEG' }], says: 'Did you mean 1:1 with Mike?' }, s, T0, false)!
    expect(r.board).toMatchObject({ kind: 'confirm', says: 'Did you mean 1:1 with Mike?', options: [], until: T0 + WINDOW_MS })
    expect(r.aloud).toEqual(['Did you mean one on one with Mike?'])
  })

  it('is beside the pet for what was done, which hits the screen by itself', () => {
    expect(showing(act, s, T0, false)).toEqual({ board: null, caption: 'Paused', aloud: ['Paused'] })
    // Where a plain switch landed only the state after can say.
    expect(showing({ ...act, says: null } as VoiceReply, s, T0, false)).toEqual({ board: null, caption: null, aloud: [] })
  })

  it('is a line in the middle for words alone, up for longer the longer it is, and beside the pet in a game', () => {
    const say = (says: string, small = false) => showing({ kind: 'say', says }, s, T0, small)!
    expect(say('Report, 12 minutes').board).toMatchObject({ kind: 'line', says: 'Report, 12 minutes', options: [] })
    expect(say('x'.repeat(80)).board!.ms).toBeGreaterThan(say('x'.repeat(20)).board!.ms)
    expect(say('x'.repeat(20)).board!.until).toBe(T0 + say('x'.repeat(20)).board!.ms)
    expect(say('Report, 12 minutes', true)).toEqual({ board: null, caption: 'Report, 12 minutes', aloud: ['Report, 12 minutes'] })
    expect(showing({ kind: 'capture', line: 'milk', says: 'Added: milk' }, s, T0, false)!.board).toMatchObject({ kind: 'line', says: 'Added: milk' })
  })

  it('of a longer request is a line in the middle, since nothing else shows what it changed, but beside the pet with a question up or in a game', () => {
    const wide: VoiceReply = { ...act, says: 'Dentist: Fri, 3 PM to 4 PM', wide: true } as VoiceReply
    expect(showing(wide, s, T0, false)).toMatchObject({ board: { kind: 'line', says: 'Dentist: Fri, 3 PM to 4 PM' }, caption: null, aloud: ['Dentist: Fri, 3 PM to 4 PM'] })
    // All of what changed is on the screen, a line each; out loud the first of many.
    const many = showing({ ...wide, says: 'One. Two. Three. And 2 more', each: ['One', 'Two', 'Three', 'Four', 'Five'] } as VoiceReply, s, T0, false)
    expect(many).toMatchObject({ board: { kind: 'line', says: 'One\nTwo\nThree\nFour\nFive' }, aloud: ['One. Two. Three. And 2 more'] })
    for (const r of [showing(wide, s, T0, true), showing({ ...wide, keeps: true } as VoiceReply, s, T0, false)]) expect(r).toMatchObject({ board: null, caption: 'Dentist: Fri, 3 PM to 4 PM' })
  })

  it('of a longer request that leaves something open is its question, for as long as one needs to think', () => {
    for (const small of [false, true]) {
      const r = showing({ kind: 'asks', says: 'What time on Friday?', ms: 15_000 }, s, T0, small)!
      expect(r).toMatchObject({ board: { kind: 'ask', says: 'What time on Friday?', until: T0 + 15_000, ms: 15_000 }, caption: null, aloud: ['What time on Friday?'] })
    }
    expect(showing({ kind: 'asks', says: 'Pause the timer?', ms: 15_000 }, s, T0, false)!.aloud).toEqual(['Tell me: Pause the timer?'])
  })

  it('has what was done above its question, which is an answer and no part of it', () => {
    const r = showing({ kind: 'asks', says: 'What time on Friday?', shown: 'Report: due tomorrow', ms: 15_000 }, s, T0, false)!
    expect(r).toMatchObject({ board: { kind: 'ask', says: 'Report: due tomorrow\nWhat time on Friday?' }, before: 'Report: due tomorrow', aloud: ['What time on Friday?'] })
    // All of it, though out loud there are only the first of many.
    const many = showing({ kind: 'asks', says: 'What time on Friday?', shown: 'One. Two. And 2 more', each: ['One', 'Two', 'Three', 'Four'], ms: 15_000 }, s, T0, false)!
    expect(many).toMatchObject({ board: { says: 'One\nTwo\nThree\nFour\nWhat time on Friday?' }, before: 'One. Two. And 2 more' })
  })

  it('is beside the pet, with whatever is on the screen left there, for what came of something said before', () => {
    for (const r of [{ kind: 'say', says: 'You have 3 coins.', keeps: true }, { kind: 'capture', line: 'buy milk', says: 'Added: buy milk', keeps: true }] as VoiceReply[]) expect(showing(r, s, T0, false)).toMatchObject({ board: null, caption: (r as { says: string }).says })
  })

  it('reads all of a message back before it goes to anybody, and gives a long question its time', () => {
    const says = 'Send this to Mayorly\'s makers: "The eye is lovely, but it is much too small on my second screen, and I cannot find where to make it bigger."?'
    const r = showing({ kind: 'confirm', says, ms: 12_000 }, s, T0, false)!
    expect(r.board).toMatchObject({ kind: 'confirm', says, ms: 12_000, until: T0 + 12_000 })
    expect(r.aloud).toEqual(["Send this to Mayorly's makers: The eye is lovely, but it is much too small on my second screen, and I cannot find where to make it bigger."])
  })

  it('is nothing for being told to be quiet', () => {
    expect(showing({ kind: 'hush' }, s, T0, false)).toBeNull()
  })

  it('keeps the time it is given', () => {
    expect(boardOf(s, T0, 'line', 'Looking for the gate game', [], 12_000)).toMatchObject({ until: T0 + 12_000, ms: 12_000 })
  })
})

describe('out loud', () => {
  it('a title is cut short where it may be, and never two to the same words', () => {
    expect(titlesAloud(['Call Dana about the lease on the second flat in Queens', 'Write'])).toEqual(['Call Dana about the lease', 'Write'])
    expect(titlesAloud(['Review the plan for the new flat, kitchen first', 'Review the plan for the new flat, bathroom first'])).toEqual(['Review the plan for the new flat, kitchen', 'Review the plan for the new flat, bathroom'])
    // The same title twice stays the same, however much of it is said.
    expect(titlesAloud(['Call the bank', 'Call the bank'])).toEqual(['Call the bank', 'Call the bank'])
  })

  it('links, pictures and other scripts are left out, and a title of nothing else is only its number', () => {
    expect(aloudOf('Read https://example.com/a?b=1 tonight')).toBe('Read tonight')
    expect(aloudOf('Dinner \u{1F35D} with Zoë')).toBe('Dinner with Zoë')
    expect(aloudOf('看书')).toBe('')
    // The breath behind closing marks stays.
    expect(aloudOf('Report: noted "Ask Sam first", due Friday; the sink: "today".')).toBe('Report: noted Ask Sam first, due Friday, the sink: today.')
    expect(aloudOf('Report: noted "Ask Sam for the sheet…", due Friday')).toBe('Report: noted Ask Sam for the sheet, due Friday')
    const r = showing({ kind: 'choose', options: [{ id: entry.id, title: '看书', where: 'LEG' }, { id: item.id, title: 'IEM 12/8', where: 'Couch' }] as Choice[], says: 'Which one?' }, s, T0, false)!
    expect(r.aloud).toEqual(['Which one?', 'One.', 'Two, IEM twelve eight.'])
    expect(r.board!.options[0].title).toBe('看书')
  })

  it('no question is a command to another computer that hears it', () => {
    const lines = ['Pause?', 'Start the clock?', 'Skip the rest?', 'Take a rest?', 'End the session?', 'Stop listening?', 'Undo that?', `Switch to ${entry.title}?`, 'Switch back?', 'Add buy eggs?', `Clear ${entry.title}?`, `Did you mean ${entry.title}?`, 'Not on your list. Start “Wash the car”?', 'Ask nothing out loud any more?', 'Ask things out loud again?', 'Which one?']
    const said = lines.map((says) => showing({ kind: 'confirm', says }, s, T0, false)!.aloud[0])
    expect(said[0]).toBe('Did you mean, pause?')
    for (const x of said) expect(hear({ ...VOICE_START, last: { at: T0, undo: [{ type: 'desk/pause' }], says: 'Paused' } }, x, s, T0, { askBeforeClear: false }).reply, x).toEqual({ kind: 'none' })
  })

  it('of a question only a word of ours is written small, never a title or a day', () => {
    const ask = (says: string) => showing({ kind: 'confirm', says }, s, T0, false)!.aloud[0]
    for (const x of ['Delete Fix the sink', 'Put Lunch on the calendar, Fri, 12 PM to 1 PM', 'Empty the trash for good, with 1 task in it', 'Turn voice off, which only Settings turns on again', 'Move the ledger Garden into Legal for good']) expect(ask(`${x}?`)).toBe(`Did you mean, ${x[0].toLowerCase()}${x.slice(1)}?`)
    for (const x of ['Mon to Fri, 9 AM to 5 PM', 'Fix the sink: due Fri', 'Focus: 45 min', 'Report: 2 h', 'Doctor: tomorrow, 3 PM to 4 PM']) expect(ask(`${x}?`)).toBe(`Did you mean, ${x}?`)
  })

  it('numbers stay as they are written, since a voice knows a unit, a time and a price only behind digits', () => {
    for (const x of ['Report, 18 min left', 'Today: 1 h 22 min of focus', '1.5 mile walk', 'Dentist 9:05', 'Chapter 2.1', 'Plan 2026 taxes', "Baldur's Gate 3", 'Pay €20 to Ana', 'Pay £20 to Ana', 'Pay $4.50 back', 'Dr. Lee 3pm', 'IV drip', 'vi config', 'Q4 OKRs']) expect(aloudOf(x)).toBe(x)
  })

  it('what a voice would read as something else is said as people say it', () => {
    for (const [as, said] of [['IEM 12/8', 'IEM twelve eight'], ['1:1 with Dana', 'one on one with Dana'], ['GTA VI stream', 'GTA 6 stream'], ['Hades II.', 'Hades 2.'], ['C# project', 'C sharp project'], ['Email dana@example.com', 'Email dana at example.com'], ['24/7 gym, 9/10', 'twenty four seven gym, nine ten']]) expect(aloudOf(as)).toBe(said)
  })

  it('links, also without their http, and paths are left out', () => {
    for (const [as, said] of [['www.example.com signup', 'signup'], ['example.com/login fix', 'fix'], ['~/.zshrc cleanup', 'cleanup'], ['Fix ./run.sh today', 'Fix today'], ['Milk and/or eggs', 'Milk and/or eggs'], ['Renew example.com', 'Renew example.com']]) expect(aloudOf(as)).toBe(said)
  })

  it('choices that sound the same are told apart by where they live, else by their numbers alone', () => {
    const aloud = (...all: [string, string][]) => showing({ kind: 'choose', options: all.map(([title, where], i) => ({ id: `x${i}`, title, where })), says: 'Which one?' }, s, T0, false)!.aloud.slice(1)
    expect(aloud(['Laundry', 'Tray'], ['Laundry', 'Couch'], ['Dishes', 'Tray'])).toEqual(['One, Laundry, Tray.', 'Two, Laundry, Couch.', 'Three, Dishes.'])
    expect(aloud(['Gym \u{1F3CB}', 'Home'], ['Gym \u{1F9D8}', 'Home'])).toEqual(['One.', 'Two.'])
    expect(aloud(['C project', 'Work'], ['C# project', 'Work'])).toEqual(['One, C project.', 'Two, C sharp project.'])
    expect(aloud(['GTA VI', 'Couch'], ['GTA 6', 'Tray'])).toEqual(['One, GTA 6, Couch.', 'Two, GTA 6, Tray.'])
    expect(aloud(['Pay €20 to Ana', 'Home'], ['Pay £20 to Ana', 'Home'])).toEqual(['One, Pay €20 to Ana.', 'Two, Pay £20 to Ana.'])
  })

  it('a question names what it is about, as short, and says something where that cannot be said', () => {
    const ask = (says: string) => showing({ kind: 'confirm', says }, s, T0, false)!.aloud
    expect(ask('Clear Call Dana about the lease on the second flat?')).toEqual(['Did you mean, clear Call Dana about the lease on the second flat?'])
    // Whether the day and the time were heard is what one says yes to.
    expect(ask('Add Buy milk and eggs on the way home from the gym tomorrow at 5?')).toEqual(['Did you mean, add Buy milk and eggs on the way home from the gym tomorrow at 5?'])
    expect(ask(`Add ${'so much to do '.repeat(9)}?`)[0].split(' ').length).toBeLessThan(29)
    expect(ask('Clear 看书?')).toEqual(['Did you mean, clear that one?'])
    expect(ask('Not on your list. Start “Wash the car”?')).toEqual(['Not on your list. Start Wash the car?'])
    expect(ask('Ask nothing out loud any more?')).toEqual(['Ask nothing out loud any more?'])
  })
})
