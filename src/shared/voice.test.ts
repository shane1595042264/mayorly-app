import { describe, expect, it, vi } from 'vitest'
import { reduce, sampleState, type Action, type MayorlyState } from '../core/index'
import { digitsOf, hear, makeVoice, picked, tidy, VOICE_START, WINDOW_MS, type VoiceOptions, type VoiceReply, type VoiceState } from './voice'

const T0 = Date.UTC(2026, 11, 21, 15, 0)
const EAGER: VoiceOptions = { askBeforeClear: false }

/** Legal's lease on the desk and running, the dishes in the tray, two Baldur's Gates on the couch. */
function world() {
  let n = 0
  let s = sampleState(T0, () => `id${++n}`)
  const run = (a: Action, now = T0) => {
    s = reduce(s, a, { now, newId: () => `id${++n}`, random: () => 0.5, device: 'here' }).state
  }
  run({ type: 'entry/capture', text: 'LGL: Review lease renewal' })
  run({ type: 'entry/capture', text: 'Do the dishes' })
  run({ type: 'entry/capture', text: 'DNC: Footwork drills' })
  run({ type: 'leisure/add', title: "Baldur's Gate 3" })
  run({ type: 'leisure/add', title: "Baldur's Gate stream" })
  const entry = (title: string) => s.entries.find((e) => e.title === title)!
  const couch = (title: string) => s.leisure.find((l) => l.title === title)!
  run({ type: 'desk/select', entryId: entry('Review lease renewal').id, ledgerId: entry('Review lease renewal').ledgerId })
  return { get s() { return s }, run, entry, couch }
}

/** Says each line in turn from a fresh conversation, the replies in order. */
function say(s: MayorlyState, lines: string[], opts = EAGER, at = T0): { v: VoiceState; replies: VoiceReply[] } {
  let v = VOICE_START
  const replies: VoiceReply[] = []
  for (const line of lines) {
    const r = hear(v, line, s, at, opts)
    v = r.v
    replies.push(r.reply)
  }
  return { v, replies }
}
const one = (s: MayorlyState, line: string, opts = EAGER) => say(s, [line], opts).replies[0]

describe('voice: the words', () => {
  it('takes filler and the app\'s name, however it is heard, off both ends', () => {
    expect(tidy('Um, okay, switch to the dishes please.')).toBe('switch to the dishes')
    expect(tidy('Hey Mayorly, pause.')).toBe('pause')
    expect(tidy('merely pause')).toBe('pause')
    expect(tidy('pause in Mayorly')).toBe('pause')
    expect(tidy('Okay.')).toBe('okay')
  })

  it('reads number words as digits', () => {
    expect(digitsOf('baldurs gate three')).toBe('baldurs gate 3')
    expect(digitsOf('part twenty')).toBe('part 20')
  })
})

describe('voice: what must do nothing', () => {
  const w = world()
  it.each([
    "I'll switch to the dishes later",
    'okay, pause the video for a sec',
    'we should pause and think',
    'that game was done',
    'can you play the next song',
    'go to the store',
    'open the window',
    'switch it up a bit, you know',
    'hold on',
    'change to channel five',
    'start the car',
    'switch on the lights',
    'jump to conclusions',
    'yes',
    'the second one',
  ])('"%s"', (line) => {
    expect(one(w.s, line)).toEqual({ kind: 'none' })
  })
})

describe('voice: the commands', () => {
  it('"switch" is Alt+Q: back to the task before, and says where', () => {
    const w = world()
    w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id, ledgerId: null })
    const r = one(w.s, 'Switch.')
    expect(r).toMatchObject({ kind: 'act', actions: [{ type: 'desk/switch' }], says: 'On Review lease renewal', why: { cause: 'voice', via: 'Said "Switch."' } })
  })

  it('"switch to" a name settles it when one title is the name, numbers spoken or written', () => {
    const w = world()
    const bg3 = w.couch("Baldur's Gate 3").id
    for (const line of ["Switch to Baldur's Gate three", 'switch to baldurs gate 3', "Play Baldur's Gate 3"]) {
      expect(one(w.s, line)).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select', leisureId: bg3 }], says: "On Baldur's Gate 3" })
    }
    expect(one(w.s, 'switch to dishes')).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select', entryId: w.entry('Do the dishes').id }] })
  })

  it('says so when the desk is already on it', () => {
    const w = world()
    expect(one(w.s, 'switch to review lease renewal')).toEqual({ kind: 'say', says: 'Already on Review lease renewal' })
  })

  it('pauses, resumes, and says when there is nothing to do', () => {
    const w = world()
    expect(one(w.s, 'Hey Mayorly, pause.')).toMatchObject({ kind: 'act', actions: [{ type: 'desk/pause' }], says: 'Paused' })
    expect(one(w.s, 'resume')).toEqual({ kind: 'say', says: 'Already going' })
    w.run({ type: 'desk/pause' })
    expect(one(w.s, 'pause the timer')).toEqual({ kind: 'say', says: 'Already paused' })
    expect(one(w.s, 'keep going')).toMatchObject({ kind: 'act', actions: [{ type: 'desk/resume' }] })
    expect(one(w.s, 'skip the rest')).toEqual({ kind: 'say', says: 'No rest to skip' })
  })

  it('"done" clears at once, and undo reopens it', () => {
    const w = world()
    const id = w.entry('Review lease renewal').id
    const { replies } = say(w.s, ['done', 'undo', 'undo'])
    expect(replies[0]).toMatchObject({ kind: 'act', actions: [{ type: 'entry/complete', id }], says: 'Cleared Review lease renewal' })
    expect(replies[1]).toMatchObject({ kind: 'act', actions: [{ type: 'entry/reopen', id }], says: 'Reopened Review lease renewal' })
    expect(replies[2]).toEqual({ kind: 'say', says: 'Nothing to undo' })
  })

  it('"done" asks first when the setting says so, and takes yes or no', () => {
    const w = world()
    const ask = { askBeforeClear: true }
    const yes = say(w.s, ['done', 'yeah'], ask).replies
    expect(yes[0]).toEqual({ kind: 'confirm', says: 'Clear Review lease renewal?' })
    expect(yes[1]).toMatchObject({ kind: 'act', actions: [{ type: 'entry/complete' }] })
    const no = say(w.s, ['done', 'never mind', 'yes'], ask).replies
    expect(no.slice(1)).toEqual([{ kind: 'say', says: 'Never mind' }, { kind: 'none' }])
  })

  it('says what is on, and how long is left', () => {
    const w = world()
    expect(one(w.s, "What's on?")).toEqual({ kind: 'say', says: 'Review lease renewal, 25 min left' })
  })

  it('hands a line after "add" to the capture box as it was said', () => {
    const w = world()
    expect(one(w.s, 'Add buy eggs.')).toEqual({ kind: 'capture', line: 'buy eggs', says: 'Added: buy eggs' })
    expect(one(w.s, 'Hey Mayorly, remind me to call Mom at 5.')).toMatchObject({ kind: 'capture', line: 'call Mom at 5' })
  })

  it('sleeps until "wake up", acting on nothing meanwhile', () => {
    const w = world()
    const { replies, v } = say(w.s, ['go to sleep', 'pause', 'switch', 'wake up', 'pause'])
    expect(replies.map((r) => r.kind)).toEqual(['say', 'none', 'none', 'say', 'act'])
    expect(v.asleep).toBe(false)
  })
})

describe('voice: choosing out loud', () => {
  it('lists the matches and takes "the second one", "two" or a word only one has', () => {
    const w = world()
    const stream = w.couch("Baldur's Gate stream").id
    const list = one(w.s, "switch to Baldur's Gate")
    expect(list).toMatchObject({ kind: 'choose', says: 'Which one?' })
    const options = (list as Extract<VoiceReply, { kind: 'choose' }>).options
    expect(options.map((o) => o.title).sort()).toEqual(["Baldur's Gate 3", "Baldur's Gate stream"])
    expect(options.every((o) => o.where === 'Couch')).toBe(true)
    const second = options[1].id
    for (const answer of ['the second one', 'two', 'number 2', 'the last one']) {
      expect(say(w.s, ["switch to Baldur's Gate", answer]).replies[1]).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select', leisureId: second }] })
    }
    expect(say(w.s, ["switch to Baldur's Gate", 'the stream one']).replies[1]).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select', leisureId: stream }] })
  })

  it('closes on "never mind", on another command, and when its time is up', () => {
    const w = world()
    expect(say(w.s, ["switch to Baldur's Gate", 'never mind', 'two']).replies.slice(1)).toEqual([{ kind: 'say', says: 'Never mind' }, { kind: 'none' }])
    expect(say(w.s, ["switch to Baldur's Gate", 'pause', 'two']).replies.slice(1).map((r) => r.kind)).toEqual(['act', 'none'])
    let v = hear(VOICE_START, "switch to Baldur's Gate", w.s, T0, EAGER).v
    v = hear(v, 'what a game that was', w.s, T0 + 1000, EAGER).v
    expect(v.window?.kind).toBe('choose')
    expect(hear(v, 'two', w.s, T0 + WINDOW_MS + 1, EAGER).reply).toEqual({ kind: 'none' })
  })

  it('a third choice out of range is no answer', () => {
    const w = world()
    expect(say(w.s, ["switch to Baldur's Gate", 'the fifth one']).replies[1]).toEqual({ kind: 'none' })
  })
})

describe('voice: a name nothing matches', () => {
  it('goes to the clerk only after "switch to", with the tasks there are', () => {
    const w = world()
    const r = one(w.s, 'switch to BG three')
    expect(r).toMatchObject({ kind: 'clerk', words: 'bg three' })
    const titles = (r as Extract<VoiceReply, { kind: 'clerk' }>).options.map((o) => o.title)
    expect(titles).toContain("Baldur's Gate 3")
    expect(titles).not.toContain('Review lease renewal')
    expect(one(w.s, 'play BG three')).toEqual({ kind: 'none' })
  })

  it('takes the clerk\'s pick, or says it found nothing', () => {
    const w = world()
    const bg3 = w.couch("Baldur's Gate 3").id
    expect(picked(VOICE_START, bg3, 'bg 3', 'switch to BG three', w.s).reply).toMatchObject({ kind: 'act', actions: [{ type: 'desk/select', leisureId: bg3 }] })
    expect(picked(VOICE_START, null, 'bg 3', 'switch to BG three', w.s).reply).toEqual({ kind: 'say', says: 'No task like "bg 3"' })
  })
})

describe('voice: running it', () => {
  function shell(w: ReturnType<typeof world>, pick: number | null = null) {
    const shown: VoiceReply[] = []
    const captured: string[] = []
    const acted: { type: string; why: string }[] = []
    const voice = makeVoice({
      state: () => w.s,
      now: () => T0,
      act: (actions, why) => actions.forEach((a) => {
        acted.push({ type: a.type, why: why.via })
        w.run(a)
      }),
      capture: (line) => captured.push(line),
      pickTask: vi.fn(async () => pick),
      options: () => EAGER,
      show: (r) => shown.push(r),
    })
    return { voice, shown, captured, acted }
  }

  it('acts, then shows where the desk landed', async () => {
    const w = world()
    w.run({ type: 'desk/select', entryId: w.entry('Do the dishes').id, ledgerId: null })
    const { voice, shown, acted } = shell(w)
    await voice.hear('switch')
    expect(acted).toEqual([{ type: 'desk/switch', why: 'Said "switch"' }])
    expect(shown.at(-1)).toMatchObject({ kind: 'act', says: 'On Review lease renewal' })
    await voice.hear('undo')
    expect(w.s.entries.find((e) => e.id === w.s.desk.block?.entryId)?.title).toBe('Do the dishes')
  })

  it('asks the clerk for a name nothing matched, and acts on its pick', async () => {
    const w = world()
    const { voice, shown } = shell(w, 0)
    const reply = await voice.hear('switch to BG three')
    expect(reply).toMatchObject({ kind: 'act' })
    expect(shown).toHaveLength(1)
  })

  it('captures a line, and shows nothing for what was not a command', async () => {
    const w = world()
    const { voice, shown, captured } = shell(w)
    await voice.hear('Add buy eggs')
    await voice.hear('and then we went to the beach')
    expect(captured).toEqual(['buy eggs'])
    expect(shown.map((r) => r.kind)).toEqual(['capture'])
  })
})
