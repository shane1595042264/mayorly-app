import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, firstRunState, reduce, sampleState, SCOPES, type Action, type Ctx, type MayorlyState } from '../core/index'
import { askedOf, commandOf, commandsOf, DEEDS, keyOfCommand, keyTaken, KNOBS, NOT_HERE, nowOf, ownKeysOf, patchOf, saidOf, searchCommands, stepOf, stepped, valueOf, withKey, type On } from './commands'
import { readFileSync, readdirSync } from 'node:fs'

const MAC: On = { mac: true, app: true }
const NOW = new Date(2026, 11, 28, 10).getTime()
let n = 0
const id = () => `id${++n}`
const ctx = (now = NOW): Ctx => ({ now, newId: id, random: () => 0.5, device: 'mac' }) as Ctx
const state = (): MayorlyState => sampleState(NOW, id)
const act = (s: MayorlyState, a: Action) => reduce(s, a, ctx()).state
const top = (typed: string, s = state()) => searchCommands(commandsOf(s, MAC), typed)[0]

describe('everything there is', () => {
  it('holds every setting, or says why it does not', () => {
    const leaves: string[] = []
    const walk = (o: object, p: string) => {
      for (const [k, v] of Object.entries(o)) {
        const path = p ? `${p}.${k}` : k
        if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length && !(path in KNOBS) && !(path in NOT_HERE)) walk(v, path)
        else leaves.push(path)
      }
    }
    walk(DEFAULT_SETTINGS, '')
    expect(leaves.filter((x) => !(x in KNOBS) && !(x in NOT_HERE))).toEqual([])
    // Nor anything that is no setting any more.
    const known = new Set(leaves)
    expect(Object.keys(KNOBS).filter((x) => !known.has(x))).toEqual([])
    // Whatever has a word for whose it is can be found here.
    expect(Object.keys(SCOPES).filter((k) => ![...Object.keys(KNOBS), ...Object.keys(NOT_HERE)].some((x) => x === k || x.startsWith(`${k}.`)))).toEqual([])
  })

  it('sets each of them to what it can be, and the settings keep it', () => {
    const s = state()
    for (const [path, k] of Object.entries(KNOBS)) {
      const values = k.is.kind === 'on' ? [true, false] : k.is.kind === 'one' ? k.is.of.map(([v]) => v) : [k.is.min, k.is.max]
      for (const v of values) {
        const step = stepOf(s, `set:${path}`, MAC, NOW, v)
        if (path === 'hudSide') {
          expect(step?.do).toBe('shell')
          continue
        }
        expect(step?.do, `${path} ${v}`).toBe('act')
        if (step?.do !== 'act') continue
        const next = act(s, step.action)
        // Off for an hour is off.
        const want = path === 'webOff' ? (v === 0 ? 0 : -1) : v
        expect(valueOf(next.settings, path, MAC), path).toBe(want)
        expect(step.says).toContain(k.title)
      }
    }
  })

  it('turns one round with no value, takes the next of a choice, and asks for a number', () => {
    const s = state()
    const sound = stepOf(s, 'set:sound', MAC, NOW)
    expect(sound).toMatchObject({ do: 'act', action: { patch: { sound: false } }, says: 'Sound cues: off' })
    expect(stepOf(s, 'set:chores.pick', MAC, NOW)).toMatchObject({ do: 'act', action: { patch: { chores: { pick: 'random', on: true } } }, says: 'Which chore a rest asks for: Random' })
    expect(stepOf(s, 'set:focusMin', MAC, NOW)).toEqual({ do: 'ask', id: 'set:focusMin' })
    expect(stepOf(s, 'set:nothing', MAC, NOW)).toBeNull()
    expect(stepOf(s, 'set:sound', MAC, NOW, 45)).toBeNull()
  })

  it('steps a number along its own grid and never past its ends', () => {
    const { is } = KNOBS.focusMin
    expect(stepped(is, 25, 1)).toBe(30)
    expect(stepped(is, 27, 1)).toBe(30)
    expect(stepped(is, 27, -1)).toBe(25)
    expect(stepped(is, 180, 1)).toBe(180)
    expect(stepped(is, 3, -1)).toBe(1)
    expect(saidOf(KNOBS.hudScale.is, valueOf(DEFAULT_SETTINGS, 'hudScale', MAC))).toBe('100%')
    expect(patchOf(DEFAULT_SETTINGS, 'hudScale', 120, NOW)).toEqual({ hudScale: 1.2 })
    expect(patchOf(DEFAULT_SETTINGS, 'text.deck', 110, NOW)).toEqual({ text: { pet: 1, deck: 1.1, plus: 1 } })
  })

  it('has one id and one name for each, and no em dash', () => {
    const all = commandsOf(state(), MAC)
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length)
    const twice = all.map((c) => c.title).filter((t, i, a) => a.indexOf(t) !== i)
    expect(twice).toEqual([])
    for (const c of all) expect(`${c.title} ${c.words} ${c.group} ${c.sure ?? ''}`).not.toMatch(/\u2014/)
  })

  it('leaves out what a computer has not', () => {
    const ids = (o: On) => commandsOf(state(), o).map((c) => c.id)
    expect(ids(MAC)).toContain('set:trayTimer')
    expect(ids({ mac: false, app: true })).not.toContain('set:trayTimer')
    expect(ids({ mac: true, app: false })).not.toContain('set:voice.on')
    expect(ids({ mac: true, app: false })).not.toContain('do:quit')
  })

  it('names sections of Settings that are there', () => {
    const deck = new URL('../renderer/src/deck/', import.meta.url)
    const pages = readdirSync(deck).filter((f) => f.endsWith('.tsx')).map((f) => readFileSync(new URL(f, deck), 'utf8')).join('\n')
    for (const d of Object.values(DEEDS)) if (d.page?.title) expect(pages, d.page.title).toContain(`title="${d.page.title}"`)
  })
})

describe('doing it', () => {
  it('starts what is there and says so when it is gone', () => {
    const s = state()
    const [ledger] = s.ledgers
    expect(stepOf(s, `start:l:${ledger.id}`, MAC, NOW)).toMatchObject({ do: 'act', action: { type: 'desk/select', ledgerId: ledger.id } })
    expect(stepOf(s, `start:s:${s.supersets[0].id}`, MAC, NOW)).toMatchObject({ do: 'act', action: { type: 'desk/deploy', mode: 'superset' } })
    expect(stepOf(s, 'start:l:gone', MAC, NOW)).toEqual({ do: 'no', why: 'That ledger is gone' })
    // A recipe at any time, whatever its days are; one a day, and one thrown away that day stays away.
    const packed = act(s, { type: 'recipe/add', recipe: { id: 'pack', name: 'Pack for a trip', when: { kind: 'repeat', repeat: { every: 'month', n: 1, day: 1 }, from: '2026-01-01', at: 540 }, line: 'Pack for a trip', estimateMin: 20, start: false, enabled: true, createdAt: NOW, steps: ['charger', 'towel'] } })
    expect(commandOf(packed, 'make:pack', MAC)?.title).toBe('Make: Pack for a trip')
    const step = stepOf(packed, 'make:pack', MAC, NOW)
    expect(step).toMatchObject({ do: 'act', says: 'Made: Pack for a trip' })
    const made = act(packed, (step as { action: Action }).action)
    const pack = made.entries.find((x) => x.title === 'Pack for a trip')!
    expect([pack.estimateMin, pack.subtasks?.map((x) => x.text)]).toEqual([20, ['charger', 'towel']])
    expect(stepOf(made, 'make:pack', MAC, NOW)).toEqual({ do: 'no', why: "Today's one is there already" })
    expect(stepOf(act(made, { type: 'entry/delete', id: pack.id }), 'make:pack', MAC, NOW)?.do).toBe('no')
    expect(stepOf(s, 'make:pack', MAC, NOW)).toEqual({ do: 'no', why: 'That recipe is gone' })
    // A view of the flow that was kept is a line of its own, and can have a key.
    const kept = act(s, { type: 'settings/update', patch: { views: [{ name: 'Quick ones', words: '~15', view: 'all', order: 'short' }] } })
    expect(commandOf(kept, 'look:Quick ones', MAC)).toMatchObject({ title: 'Flow: Quick ones', group: 'View' })
    expect([stepOf(kept, 'look:Quick ones', MAC, NOW), stepOf(s, 'look:Quick ones', MAC, NOW)]).toEqual([{ do: 'view', name: 'Quick ones' }, { do: 'no', why: 'That view is gone' }])
    // A section is a place to go to, by its ledger's name; a new one asks for its ledger, where there is more than one and nobody said which.
    const parted = act(s, { type: 'section/add', ledgerId: ledger.id, name: 'Garden' })
    const { id: garden } = parted.ledgers[0].sections![0]
    expect(commandOf(parted, `open:h:${garden}`, MAC)).toMatchObject({ title: `Open ${ledger.name}, Garden`, group: 'Section' })
    expect(stepOf(parted, `open:h:${garden}`, MAC, NOW)).toEqual({ do: 'ledger', id: ledger.id, section: garden })
    expect(stepOf(s, `open:h:${garden}`, MAC, NOW)).toEqual({ do: 'no', why: 'That section is gone' })
    expect(stepOf(s, 'new:section', MAC, NOW)).toEqual({ do: 'ask', id: 'new:section' })
    expect(stepOf(s, 'new:section', MAC, NOW, ledger.id)).toEqual({ do: 'ledger', id: ledger.id, section: null })
    expect(stepOf(s, 'new:section', MAC, NOW, 'gone')).toEqual({ do: 'no', why: 'That ledger is gone' })
    expect(stepOf({ ...s, ledgers: [ledger] }, 'new:section', MAC, NOW)).toEqual({ do: 'ledger', id: ledger.id, section: null })
    expect(stepOf({ ...s, ledgers: [] }, 'new:section', MAC, NOW)?.do).toBe('no')
    const with1 = act(s, { type: 'entry/capture', text: 'water the ferns' })
    const e = with1.entries[0]
    expect(commandOf(with1, `start:e:${e.id}`, MAC)?.title).toBe('Switch to water the ferns')
    expect(stepOf(with1, `start:e:${e.id}`, MAC, NOW)).toEqual({ do: 'task', kind: 'e', id: e.id })
    expect(stepOf(act(with1, { type: 'entry/complete', id: e.id }), `start:e:${e.id}`, MAC, NOW)?.do).toBe('no')
  })

  it('says why where there is nothing to do', () => {
    const s = state()
    expect(stepOf(s, 'do:skip', MAC, NOW)?.do).toBe('no')
    expect(stepOf(s, 'do:trash', MAC, NOW)).toEqual({ do: 'no', why: 'The trash is empty' })
    expect(stepOf(s, 'do:flow', MAC, NOW)?.do).toBe('act')
    expect(commandOf(s, 'do:trash', MAC)?.sure).toBeTruthy()
  })
})

describe('the desk by name', () => {
  const at = (min: number) => NOW + min * 60_000
  const does = (s: MayorlyState, id: string, now = NOW) => { const x = stepOf(s, id, MAC, now); return x?.do === 'act' ? reduce(s, x.action, ctx(now)).state : x }
  const open = () => act(act(state(), { type: 'entry/capture', text: 'water the ferns' }), { type: 'entry/capture', text: 'call the dentist' })
  it('is found by what one would type', () => {
    const s = act(open(), { type: 'desk/deploy', mode: 'blitz' })
    const first = (typed: string) => top(typed, s)?.command.id
    for (const [id, typed] of Object.entries({
      'do:rest': ['rest now', 'rest', 'break', 'take a break', 'take five', 'breather'], 'do:stand': ['stand down', 'stop', 'stop working', 'end the sitting', 'stop the timer'],
      'do:flow': ['start the flow', 'go down the list', 'start working'],
    })) for (const t of typed) expect([t, first(t)]).toEqual([t, id])
    expect(top('eye break now', s)?.command.id).toBe('do:eyes')
  })
  it('rests as the block would, and says why it cannot', () => {
    const s = act(open(), { type: 'desk/deploy', mode: 'blitz' })
    expect(nowOf(s, 'do:rest', at(5))).toBe('5 min')
    const resting = does(s, 'do:rest', at(5)) as MayorlyState
    expect([resting.desk.block?.kind, resting.desk.status]).toEqual(['rest', 'running'])
    expect(does(resting, 'do:rest', at(6))).toEqual({ do: 'no', why: 'This is a rest already' })
    expect(nowOf(resting, 'do:rest', at(6))).toBe('This is a rest already')
    // One on hold is gone on with.
    const held = reduce(resting, { type: 'desk/pause' }, ctx(at(6))).state
    expect((does(held, 'do:rest', at(7)) as MayorlyState).desk).toMatchObject({ status: 'running', block: { kind: 'rest' } })
    const idle = act(s, { type: 'desk/standDown' })
    expect(does(idle, 'do:rest')).toEqual({ do: 'no', why: 'Nothing is running to take a rest from' })
    // A superset that goes from slot to slot.
    const [one, two] = s.ledgers
    const slot = (id: string, l: string) => ({ id, target: { kind: 'ledger' as const, ledgerId: l }, minutes: 10 })
    const ss = act(act(idle, { type: 'superset/save', superset: { ...s.supersets[0], id: 'pair', name: 'Pair', slots: [slot('a', one.id), slot('b', two.id)], restMin: 0, roundRestMin: 0, rounds: 1 } as never }), { type: 'desk/deploy', mode: 'superset', supersetId: 'pair' })
    expect(does(ss, 'do:rest')).toMatchObject({ do: 'no', why: expect.stringMatching(/^No rest comes next here: /) })
  })
  it('says what each comes to now', () => {
    const s = open()
    expect(nowOf(s, 'do:flow', NOW)).toBe('From water the ferns')
    expect(nowOf(state(), 'do:flow', NOW)).toBe('Nothing is open in it')
    expect(nowOf(s, 'do:stand', NOW)).toBe('The desk is idle already')
    const on = act(s, { type: 'desk/deploy', mode: 'blitz' })
    expect(nowOf(on, 'do:stand', at(65))).toBe('Ends the sitting, 1 h 5 min in')
    expect(nowOf(on, 'do:skip', at(5))).toBe('Rest, 5 min')
    expect(nowOf(s, 'go:Flow', NOW)).toBe('')
  })
})

describe('finding it', () => {
  it('takes a value out of the line', () => {
    expect(askedOf('focus 45')).toEqual({ words: 'focus 45', n: 45 })
    expect(askedOf('set the pet size to 120%')).toMatchObject({ n: 120 })
    expect(askedOf('turn off sound')).toEqual({ words: 'sound', on: false })
    expect(askedOf('eye break on')).toEqual({ words: 'eye break', on: true })
    expect(askedOf('narration')).toEqual({ words: 'narration' })
  })

  it.each([
    ['focus 45', 'set:focusMin', 45],
    ['set focus length to 50', 'set:focusMin', 50],
    ['pet size 120%', 'set:hudScale', 120],
    ['rest 10', 'set:shortRestMin', 10],
    ['turn off sound', 'set:sound', false],
    ['sound off', 'set:sound', false],
    ['turn on eye break', 'set:eyes.on', true],
    ['narration off', 'set:voice.talk', false],
    ['open at login on', 'set:openAtLogin', true],
  ])('%s sets %s', (typed, command, value) => {
    expect(top(typed)).toMatchObject({ command: { id: command }, value })
  })

  it.each([
    ['calendar', 'go:Calendar'],
    ['trash', 'do:trash'],
    ['gaming', 'set:gaming'],
    ['capture', 'key:capture'],
    ['stand down', 'do:stand'],
    ['work hours', 'spot:work'],
    ['mute', 'set:sound'],
    ['whats new', 'go:news'],
    ['imersive', 'key:immersive'],
    ['quit', 'do:quit'],
    ['legal', null],
    ['20 20 20', 'set:eyes.on'],
  ])('%s finds %s', (typed, command) => {
    const s = state()
    if (command) expect(top(typed, s)?.command.id).toBe(command)
    else expect(top(typed, s)?.command.title).toMatch(/Legal/)
  })

  it('finds nothing in nonsense', () => {
    expect(searchCommands(commandsOf(state(), MAC), 'qqzx vbnk')).toEqual([])
  })

  it('makes a setting what one of its choices is called, by the whole name', () => {
    expect(top('the tomato tells me')).toMatchObject({ command: { id: 'set:eyes.tell' }, value: true })
    expect(top('Screen goes black')).toMatchObject({ command: { id: 'set:eyes.tell' }, value: false })
    // Words out of a choice find the setting, and Enter then shows its choices.
    expect(top('eye break tells').command.id).toBe('set:eyes.tell')
    expect(top('eye break tells').value).toBeUndefined()
    const both = searchCommands(commandsOf(state(), MAC), '10 min before').slice(0, 2)
    expect(both.map((h) => [h.command.id, h.value]).sort()).toEqual([['set:reminders.dueMin', 10], ['set:reminders.eventMin', 10]])
    // A word that is a choice of something is as likely a task's, or something else altogether.
    for (const w of ['random', 'never', 'system']) expect(searchCommands(commandsOf(state(), MAC), w).every((h) => h.value === undefined), w).toBe(true)
  })

  it('turns one of the team on and off by its name', () => {
    const says = (typed: string) => { const h = top(typed); return [h.command.id, h.value] }
    expect(says('turn off chatgpt')).toEqual(['set:team.work.chatgpt', 'off'])
    expect(says('chatgpt on')).toEqual(['set:team.work.chatgpt', 'on'])
    expect(says('ChatGPT on vacation')).toEqual(['set:team.work.chatgpt', 'off'])
    expect(says('gemini vacation')).toEqual(['set:team.work.gemini', 'off'])
    expect(says('claude works')).toEqual(['set:team.work.claude', 'on'])
    expect(says('gemini on auto')).toEqual(['set:team.work.gemini', 'auto'])
    expect(says('chatgpt')[1]).toBeUndefined()
    const s = state()
    const step = stepOf(s, 'set:team.work.chatgpt', MAC, 0, 'off')
    expect(step).toMatchObject({ do: 'act', says: 'ChatGPT on the team: off', action: { type: 'settings/update', patch: { team: { ...s.settings.team, work: { ...s.settings.team.work, chatgpt: 'off' } } } } })
  })

  it('sets what the team goes by, by the name of any mode, including the one already picked', () => {
    for (const w of ['leader lone wolf', 'lone wolf', 'Lone wolf mode']) expect(top(w), w).toMatchObject({ command: { id: 'set:team.auto' }, value: 'wolf' })
    expect(top('balanced mode')).toMatchObject({ command: { id: 'set:team.auto' }, value: 'balanced' })
    for (const w of ['sweatshop', 'sweatshop mode', 'Sweatshop']) expect.soft(top(w), w).toMatchObject({ command: { id: 'set:team.auto', title: 'Team mode' }, value: 'sweatshop' })
    const s = state()
    for (const was of ['balanced', 'wolf', 'sweatshop'] as const) {
      for (const auto of ['balanced', 'wolf', 'sweatshop'] as const) {
        const team = { ...s.settings.team, auto: was, work: { claude: 'off' as const, chatgpt: 'on' as const, gemini: 'on' as const } }
        const before = { ...s, settings: { ...s.settings, team } }
        expect(stepOf(before, 'set:team.auto', MAC, 0, auto)).toMatchObject({ do: 'act', action: { type: 'settings/update', patch: { team: { ...team, auto, work: { claude: 'off', chatgpt: 'auto', gemini: 'auto' } } } } })
      }
    }
  })

  it('the team shortcut goes through the three modes, and with everybody set by hand to the first, which counts from then on', () => {
    let s = state()
    const press = (work: Partial<MayorlyState['settings']['team']['work']>) => {
      s = { ...s, settings: { ...s.settings, team: { ...s.settings.team, work: { ...s.settings.team.work, ...work } } } }
      const step = stepOf(s, 'set:team.auto', MAC, NOW)
      if (step?.do === 'act') s = act(s, step.action)
      return [s.settings.team.auto, s.settings.team.work.chatgpt, s.settings.team.work.gemini]
    }
    expect(press({})).toEqual(['wolf', 'auto', 'auto'])
    // One is still on Auto, so the mode counts and the key goes on from it.
    expect(press({ chatgpt: 'on' })).toEqual(['sweatshop', 'auto', 'auto'])
    expect(press({})).toEqual(['balanced', 'auto', 'auto'])
    for (const auto of ['balanced', 'wolf', 'sweatshop'] as const) {
      s = { ...s, settings: { ...s.settings, team: { ...s.settings.team, auto } } }
      expect(press({ chatgpt: 'on', gemini: 'on' })).toEqual(['balanced', 'auto', 'auto'])
    }
    expect(press({ chatgpt: 'on', gemini: 'off' })).toEqual(['balanced', 'auto', 'off'])
  })

  it('says of the mode that it is their own while everybody is set by hand', () => {
    const s = state()
    const by = (work: Partial<MayorlyState['settings']['team']['work']>) => ({ ...s.settings, team: { ...s.settings.team, work: { ...s.settings.team.work, ...work } } })
    const said = (x: MayorlyState['settings']) => saidOf(commandOf(s, 'set:team.auto', MAC)!.is!, valueOf(x, 'team.auto', MAC))
    expect(said(s.settings)).toBe('Balanced')
    expect(said(by({ chatgpt: 'on' }))).toBe('Balanced')
    expect(said(by({ chatgpt: 'on', gemini: 'on' }))).toBe('Your own')
  })

  it('puts what is done often first among equals', () => {
    const uses = (x: string) => (x === 'set:text.plus' ? 20 : 0)
    expect(searchCommands(commandsOf(state(), MAC), 'text size', uses)[0].command.id).toBe('set:text.plus')
  })
})

describe('a shortcut of its own', () => {
  const o = { mac: true, app: true }
  const base = firstRunState(1_800_000_000_000, ((n) => () => `k${++n}`)(0))
  const having = (own: Record<string, string>) => ({ ...base, settings: { ...base.settings, ownKeys: own } })
  it('goes where it belongs: with the shortcuts there are, or beside them', () => {
    const eyes = commandOf(base, 'set:eyes.on', o)!
    expect(withKey(base.settings, eyes, 'Alt+9')).toEqual({ hotkeys: { ...base.settings.hotkeys, eyes: 'Alt+9' } })
    const s = having({ 'set:sound': 'Alt+Shift+M' })
    const sound = commandOf(s, 'set:sound', o)!
    expect(keyOfCommand(s.settings, sound)).toBe('Alt+Shift+M')
    expect(withKey(s.settings, sound, '')).toEqual({ ownKeys: {} })
  })
  it('is told who has it already, a gone one apart', () => {
    const s = having({ 'set:sound': 'Alt+Shift+M', 'start:e:gone': 'Alt+Shift+J' })
    expect(keyTaken(s, 'alt+shift+m', { id: 'set:tips.on' }, o)).toBe('Sound cues')
    expect(keyTaken(s, 'Alt+Shift+M', { id: 'set:sound' }, o)).toBeNull()
    expect(keyTaken(s, base.settings.hotkeys.capture, { id: 'set:sound' }, o)).toMatch(/Capture/)
    expect(keyTaken(s, 'Alt+Shift+J', { id: 'set:sound' }, o)).toBeNull()
    expect(ownKeysOf(s, o).map((x) => x.id)).toEqual(['set:sound'])
  })
  it('a number that a setting cannot be is none of its values', () => {
    const hits = searchCommands(commandsOf(base, o), 'focus 45')
    expect(hits[0]).toMatchObject({ command: { id: 'set:focusMin' }, value: 45 })
    expect(hits.some((h) => h.command.id === 'set:longRestEvery' && h.value !== undefined)).toBe(false)
  })
})


describe('a plain line, whatever settings there are by now', () => {
  // A new setting has words of its own, and each of these came to one of them for a day or two: on Enter it was changed.
  it.each([
    ['turn off work hours', 'spot:work'], ['work hours off', 'spot:work'], ['work hours', 'spot:work'], ['work', 'spot:work'], ['blocked hours', 'spot:work'],
    ['tasks', 'go:Flow'], ['task', 'key:find'], ['change task', 'key:find'], ['vacation', 'do:dayoff'], ['day off', 'do:dayoff'],
    ['every screen', 'set:impact.everyScreen'], ['claude', 'key:ask'], ['chatgpt', 'key:ask'], ['gemini', 'key:ask'],
  ])('%s opens %s and changes nothing', (line, id) => {
    expect(top(line).command.id).toBe(id)
    expect(top(line).value).toBeUndefined()
  })

  it.each(['rest off', 'turn off rest', 'turn on rest', 'pause off'])('%s never changes the team', (line) => {
    expect(['set:chores.on', 'set:eyes.video']).toContain(top(line).command.id)
    expect(top(line).value).toBe(line.includes('on') ? true : false)
  })

  it.each([
    ['turn off chatgpt', 'set:team.work.chatgpt', 'off'], ['chatgpt off', 'set:team.work.chatgpt', 'off'], ['chatgpt on', 'set:team.work.chatgpt', 'on'], ['claude on vacation', 'set:team.work.claude', 'off'],
    ['sweatshop', 'set:team.auto', 'sweatshop'], ['balanced', 'set:team.auto', 'balanced'], ['lone wolf', 'set:team.auto', 'wolf'],
    // The one a word alone stands for, and not the shortest line that has it in it.
    ['voice off', 'set:voice.on', false], ['reminders off', 'set:reminders.on', false], ['narration off', 'set:voice.talk', false], ['sounds off', 'set:sound', false], ['breaks 7', 'set:shortRestMin', 7],
    // Its name has the very words in it that turn something off elsewhere.
    ['us holidays off', 'set:calendar.work.usHolidays', true], ['turn off holidays', 'set:calendar.work.usHolidays', false],
    ['mute the stream', 'set:autoSwitch.streamMute', true], ['unmute the stream', 'set:autoSwitch.streamMute', false], ['mute sounds', 'set:sound', false],
  ])('%s sets %s', (line, id, value) => {
    expect(top(line)).toMatchObject({ command: { id }, value })
  })
})
