import { describe, expect, it, vi } from 'vitest'
import { reduce, sampleState, type Action, type MayorlyState } from '../core/index'
import { digitsOf, hear, makeVoice, picked, taskAsked, taskNamed, tidy, titled, VOICE_START, WINDOW_MS, type Asked, type VoiceOptions, type VoiceReply, type VoiceState } from './voice'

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

  it('"done" in a rest that asks for a chore is the chore, never asked about, and undo takes it back', () => {
    const w = world()
    w.run({ type: 'chore/add', title: 'Take out the trash' })
    w.run({ type: 'desk/skip' })
    const id = w.s.chores[0].id
    for (const opts of [EAGER, { askBeforeClear: true }]) {
      const { replies } = say(w.s, ['done', 'undo'], opts)
      expect(replies[0]).toMatchObject({ kind: 'act', actions: [{ type: 'chore/done', id }], says: 'Done: Take out the trash' })
      expect(replies[1]).toMatchObject({ kind: 'act', actions: [{ type: 'chore/done', id, done: false }], says: 'Take out the trash is not done' })
    }
    w.run({ type: 'chore/add', title: 'Dishes' })
    w.run({ type: 'settings/update', patch: { chores: { ...w.s.settings.chores, pick: 'choose' } } })
    w.run({ type: 'desk/skipRest' })
    w.run({ type: 'desk/skip' })
    expect(one(w.s, 'done')).toEqual({ kind: 'say', says: 'Pick a chore first' })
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

describe('a task by the name an agent was given', () => {
  function tasks(lines: string[], couch: string[] = [], onDesk?: string) {
    let n = 0
    let s: MayorlyState = { ...sampleState(T0, () => `t${++n}`), entries: [], leisure: [] }
    const run = (a: Action) => (s = reduce(s, a, { now: T0, newId: () => `t${++n}`, random: () => 0.5, device: 'here' }).state)
    for (const text of lines) run({ type: 'entry/capture', text })
    for (const title of couch) run({ type: 'leisure/add', title })
    if (onDesk) run({ type: 'desk/select', entryId: s.entries.find((e) => e.title === onDesk)!.id })
    return s
  }
  const titles = (a: Asked) => {
    const of = (f: { kind: string; entry?: { title: string }; item?: { title: string } }) => f.entry?.title ?? f.item!.title
    return [a.kind, ...('task' in a ? [of(a.task)] : 'tasks' in a ? a.tasks.map(of).sort() : [])]
  }

  it('starts only a title that holds the whole name', () => {
    const s = tasks(['Chapter 2', 'Email Mike about the lease', 'Restaurant booking', 'Book flights to Rome'], ["Baldur's Gate 3", "Baldur's Gate stream"])
    expect(titles(taskAsked(s, 'Baldur\u2019s Gate three'))).toEqual(['one', "Baldur's Gate 3"])
    expect(titles(taskAsked(s, 'the lease email to Mike'))).toEqual(['one', 'Email Mike about the lease'])
    expect(titles(taskAsked(s, 'booking the restaurant'))).toEqual(['one', 'Restaurant booking'])
    // Not one letter, one word or one number away from what was asked for: those are offered, and nothing starts.
    expect(titles(taskAsked(s, 'Chapter 3'))[0]).not.toBe('one')
    expect(titles(taskAsked(s, 'Email Sarah'))[0]).not.toBe('one')
    expect(titles(taskAsked(s, 'rest'))[0]).not.toBe('one')
    expect(titles(taskAsked(s, "Baldur's Gate"))).toEqual(['many', "Baldur's Gate 3", "Baldur's Gate stream"])
    expect(titles(taskAsked(s, 'the moon landing'))).toEqual(['none'])
    expect(titles(taskAsked(s, '  '))).toEqual(['none'])
  })

  it('prefers the title that is the name to those that only begin with it, and asks between two alike', () => {
    expect(titles(taskAsked(tasks(['Report', 'Report for Ann']), 'report'))).toEqual(['one', 'Report'])
    expect(titles(taskAsked(tasks(['Report for Ann', 'Write the report']), 'report'))).toEqual(['one', 'Report for Ann'])
    expect(titles(taskAsked(tasks(['legal: Report', 'dance: Report', 'Report for Ann']), 'report'))).toEqual(['many', 'Report', 'Report'])
    // Beginning with a word that begins alike is not beginning with it.
    expect(titles(taskAsked(tasks(['Dishes for Ann', 'Buy a dish']), 'dish'))).toEqual(['many', 'Buy a dish', 'Dishes for Ann'])
  })

  it('counts the one on the desk like any other, and says when it is there already', () => {
    const s = tasks(['Write the report', 'Send the report'], [], 'Send the report')
    // To a person at the desk there is one other report to switch to; an agent asks which.
    expect(taskNamed(s, 'report')).toMatchObject({ kind: 'one', task: { entry: { title: 'Write the report' } } })
    expect(titles(taskAsked(s, 'report'))).toEqual(['many', 'Send the report', 'Write the report'])
    expect(titles(taskAsked(s, 'send the report'))).toEqual(['already', 'Send the report'])
    expect(taskNamed(s, 'send the report')).toMatchObject({ kind: 'already' })
  })

  it('reads Chinese, which has no spaces, full-width letters and accents', () => {
    const s = tasks(['给妈妈打电话', '写周报', '周一开会', 'Caf\u00e9 r\u00e9sum\u00e9'], ['博德之门3'])
    expect(titles(taskAsked(s, '打电话'))).toEqual(['one', '给妈妈打电话'])
    expect(titles(taskAsked(s, '周报'))).toEqual(['one', '写周报'])
    expect(titles(taskAsked(s, '博德之门 3'))).toEqual(['one', '博德之门3'])
    expect(titles(taskAsked(s, '周二开会'))[0]).not.toBe('one')
    // Japanese marks a letter as another: not an accent to fold away.
    expect([titled('カレンダー', 'カレンダー'), titled('カレンダー', 'ガレンダー')]).toEqual([true, false])
    expect(titles(taskAsked(s, 'cafe resume'))).toEqual(['one', 'Caf\u00e9 r\u00e9sum\u00e9'])
    expect(titles(taskAsked(s, 'ＣＡＦＥ'))).toEqual(['one', 'Caf\u00e9 r\u00e9sum\u00e9'])
  })

  it('reads a number however it is written, a Roman one too, on either side', () => {
    const s = tasks(['Part II of the essay', 'Read chapter 12'], ['GTA VI', 'Hades II', "Baldur's Gate 3", 'Final Fantasy X'])
    for (const [name, title] of [
      ['GTA 6', 'GTA VI'], ['gta six', 'GTA VI'], ['gta6', 'GTA VI'], ['Hades two', 'Hades II'], ['Baldurs Gate III', "Baldur's Gate 3"],
      ['final fantasy ten', 'Final Fantasy X'], ['part 2 of the essay', 'Part II of the essay'], ['chapter twelve', 'Read chapter 12'],
    ]) expect(titles(taskAsked(s, name)), name).toEqual(['one', title])
    expect(taskNamed(s, 'gta six')).toMatchObject({ kind: 'one', task: { item: { title: 'GTA VI' } } })
    expect(titles(taskAsked(s, 'GTA 5'))).toEqual(['near', 'GTA VI'])
    // I is a word, and one letter is a numeral only where a sequel's is.
    expect(['i mix x and v', 'x', 'season x'].map(digitsOf)).toEqual(['i mix x and 5', 'x', 'season 10'])
  })

  it('takes a number or a mark that says another thing for another name', () => {
    const s = tasks(['C++ homework', 'Day 2 of 3', 'Pack 3 boxes for room 2', 'Form 1040 for 2026'])
    for (const name of ['the C# homework', 'the C homework', 'Day 3', 'Day 3 of 2', 'pack 2 boxes for room 3']) expect(titles(taskAsked(s, name))[0], name).toBe('near')
    for (const [name, title] of [['homework', 'C++ homework'], ['day 2', 'Day 2 of 3'], ['boxes for room 2', 'Pack 3 boxes for room 2'], ['the 2026 form', 'Form 1040 for 2026'], ['form 1040', 'Form 1040 for 2026']]) expect(titles(taskAsked(s, name)), name).toEqual(['one', title])
    expect(taskNamed(s, 'day three').kind).toBe('none')
    // Both open: the very title is the one.
    expect(titles(taskAsked(tasks(['C++ homework', 'C# homework']), 'C# homework'))).toEqual(['one', 'C# homework'])
  })

  it('offers what is somewhat like it when no title holds the name, the most alike first', () => {
    const s = tasks(['Resume', 'Tax return', 'Grocery run', 'Fix the box', 'Call Mom', 'IEM 12/8', 'Email Mom the photos', '简历', '买菜'], ["Baldur's Gate 3", 'League of Legends'])
    for (const [name, ...near] of [
      ['the resume task', 'Resume'], ['updating my resume', 'Resume'], ['taxes', 'Tax return'], ['groceries', 'Grocery run'], ['the boxes', 'Fix the box'], ['IEM 12/08', 'IEM 12/8'],
      ['我的简历', '简历'], ['去买菜', '买菜'], ['BG3', "Baldur's Gate 3"], ['LoL', 'League of Legends'], ['calling mom', 'Call Mom', 'Email Mom the photos'],
    ]) expect(titles(taskAsked(s, name)), name).toEqual(['near', ...near])
    const first = (a: Asked) => (a as { tasks: { entry: { title: string } }[] }).tasks[0].entry.title
    expect(first(taskAsked(s, 'emailing mom photos'))).toBe('Email Mom the photos')
    expect(first(taskAsked(tasks(['Grocery list', 'Grocery run for the party']), 'groceries partying run'))).toBe('Grocery run for the party')
    expect(titles(taskAsked(s, 'the moon landing'))).toEqual(['none'])
    // A word said about any task, one of two letters, or a number that only begins like another is no likeness.
    const other = tasks(['Task board cleanup', 'Golf lesson', '1000 words of the essay'])
    for (const name of ['the budget task', 'go home', '100 squats']) expect(titles(taskAsked(other, name)), name).toEqual(['none'])
  })

  it('starts nothing when a small word, a ledger\'s name or a word that looks like a plural is all that makes it fit', () => {
    for (const [name, title] of [
      ['Part A', 'Part B'], ['plan A', 'Plan B for the launch'], ['plan a trip', 'Plan B trip'], ['check in', 'Check out the new CRM'], ['turn on the heater', 'Turn off the heater'], ['sign in for the race', 'Sign up for the race'],
      ['work out', 'WRK: Figure out the budget'], ['health insurance', 'HLT: Insurance for the car'], ['work on the page', 'WRK: Fix the login page'], ['the news', 'New lease'], ['plan', 'Book planes'],
    ]) {
      const s = tasks([], [])
      const ledger = /^(\w{3}): (.*)$/.exec(title)
      const id = ledger ? 'led' : null
      const at = { ...s, ledgers: ledger ? [{ ...s.ledgers[0], id: 'led', name: ledger[1] === 'WRK' ? 'Work' : 'Health', code: ledger[1] }] : s.ledgers }
      const one = reduce(at, { type: 'entry/add', title: ledger?.[2] ?? title, ledgerId: id, estimateMin: null } as Action, { now: T0, newId: () => 'e', random: () => 0.5, device: 'here' }).state
      expect(titles(taskAsked(one, name)), name).toEqual(['near', ledger?.[2] ?? title])
    }
    // An article goes without saying, and so does where it lives, at the end or before its whole title.
    for (const [name, title, home] of [['write a letter', 'Write letter to Bob', ''], ['a letter to Bob', 'Letter to Bob', ''], ['the email to Ann', 'Email Ann', ''], ['the report in work', 'Quarterly report', 'work wrk'], ['work report', 'Report', 'work wrk'], ['gym legs', 'Legs', 'gym gym'], ['legs at the gym', 'Legs', 'gym gym'], ['log in', 'Fix the log in page', ''], ['the bug', 'Fix 3 bugs', ''], ['box', 'Buy boxes', '']]) {
      expect(titled(title, name, home), name).toBe(true)
    }
    expect(titled('Work', 'work', 'work wrk')).toBe(true)
  })

  it('finds no Chinese name across two other words or inside a longer number, and asks where the cut is anybody\'s guess', () => {
    for (const [title, name] of [['安排明日语音会议', '日语'], ['去北京大学', '京大'], ['作业三十', '作业三'], ['第二十一集', '第二十集'], ['B组会议', 'A组会议']]) expect(titled(title, name), name).toBe(false)
    for (const [title, name] of [['写日语作业', '日语'], ['A组会议', 'A组会议'], ['第二集', '第二集'], ['买花生日用', '花生']]) expect(titled(title, name), name).toBe(true)
    // Nothing starts for want of the other: 写作业 may be cut as 写作 and 业.
    expect(titles(taskAsked(tasks(['写作业', '做作业本']), '作业'))).toEqual(['many', '做作业本', '写作业'].sort((a, b) => Number(b === 'many') - Number(a === 'many') || (a < b ? -1 : 1)))
    expect(titles(taskAsked(tasks(['作业三', '作业三十']), '作业三'))).toEqual(['one', '作业三'])
  })

  it('names the others when only one begins with the name', () => {
    const s = tasks([], ['League of Legends', 'Watch league stream'])
    const a = taskAsked(s, 'league')
    expect(titles(a)).toEqual(['one', 'League of Legends'])
    expect('also' in a && a.also?.map((f) => (f.kind === 'leisure' ? f.item.title : ''))).toEqual(['Watch league stream'])
    expect(taskAsked(s, 'League of Legends')).not.toHaveProperty('also')
  })

  it('knows a ledger by its name or its code, unless a task has that very name', () => {
    const s = tasks(['dance: Footwork', 'legal: Dance contract'])
    for (const name of ['Dance', 'the dance ledger', 'my dance ledger', 'DNC', 'back to dance', 'ledger time in Dance']) expect(titles(taskAsked(s, name)), name).toEqual(['ledger', 'Footwork'])
    expect(titles(taskAsked(tasks(['legal: Dance']), 'dance'))).toEqual(['one', 'Dance'])
    expect(titles(taskAsked(s, 'the dance contract'))).toEqual(['one', 'Dance contract'])
  })

  it('holds a name as a person would say it: plurals, hyphens and words run together', () => {
    expect(titled('Follow-up with Ann', 'follow up')).toBe(true)
    expect(titled('Do the dishes', 'dish')).toBe(true)
    expect(titled('Pay invoices', 'invoice')).toBe(true)
    expect(titled('Stream watch', 'streamwatch')).toBe(true)
    expect(titled('Restaurant booking', 'rest')).toBe(false)
    for (const [title, name] of [['Day 2 of 3', 'day 3'], ['Learn C++', 'learn C'], ['Learn C', 'learn C++']]) expect(titled(title, name), name).toBe(false)
    // Where it lives counts beside a word of the title, never alone.
    expect(titled('Quarterly report', 'the report in work', 'work wrk')).toBe(true)
    expect(titled('Quarterly report', 'work', 'work wrk')).toBe(false)
  })
})
