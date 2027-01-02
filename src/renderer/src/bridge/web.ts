import { exported } from '../../../shared/export'
import { openFiles } from '../../../shared/import/archive'
import { connection } from '../../../shared/import/claim'
import { IMPORT_TYPES, blankRow } from '../../../shared/import'
import {
  accountCopy, clearing, deskEntry, firstRunState, migrate, nextChore, randomTask, reduce, ringsAgain, scheduledNow, shownChore, RULE_HOTKEY, SLEEP_GAP_MS, switchToAction, clockHere,
  type Action, type HotkeyAction, type HudEvent, type MayorlyState,
} from '@core/index'
import type { GoogleAccount } from '../../../shared/gcal'
import type { AiPublic, Bridge, ClerkNotice, Command, Effect, EyeShow, Layout, UiMode } from '../../../shared/bridge'
import { eyeClock, eyeDesk, eyeForced, eyeFrom, eyeNow, eyeRing, eyeSays, eyeSkipped, eyeStep, sameRing, type EyeClock, type EyeLook, type EyeRing } from '../../../shared/eyes'
import { deskSeen, impactFor, nextStrike, previewImpact, voiceImpact, type Impact, type Strike } from '../../../shared/impact'
import { LOOK, choreBox, clampAnchor, cornerAnchor, homeAnchor, linesUnder, lookAt, petBox, sideOf, type Point } from '../../../shared/pet'
import { newsFor, remembered, seenMarks, unread } from '../../../shared/notes'
import { BUILD } from '../../../shared/build'
import { sampleHistory } from '../../../shared/feedback'
import { machineZone, replanAction } from '../../../shared/windows'
import { lately } from '../../../shared/lately'
import { webToggled } from '../../../shared/weboff'
import { SWITCH_LOG_MAX, switchRecord, type SwitchRecord, type SwitchWhy } from '../../../shared/switchlog'
import { demoCopies } from './copiesdemo'
import { demoTrouble } from './troubledemo'
import { regionOf } from '../../../shared/region'
import { demoDates } from './datesdemo'
import { demoAsks } from './askdemo'
import { keyCostOf, sampleAdminCosts, type KeyIs, type SaleIs } from '../../../shared/admin'
import { HOUSE, samplePremium } from '../../../shared/premium'
import { planBars, type UsageView } from '../../../shared/usage'
import { demoTeam } from './teamdemo'
import { demoUsage } from './usagedemo'
import { demoVoice } from './voicedemo'
import { webFiles } from './files'
import { permit, resolveInstruction, type InstructionPlan } from '../../../shared/instruct'
import { ownKeysOf, stepOf, type On } from '../../../shared/commands'
import { makeTell } from '../../../shared/tell'
import { makeUndo, type UndoNote } from '../../../shared/undo'
import { cueStep, type CueWatch } from '../../../shared/cuetime'
import { DECK_PLACE, parseLink, stepOfLink } from '../../../shared/deeplink'
import { takenFrom } from '../../../shared/source'
import { playedShares } from '../../../shared/share'
import { playedApi } from '../../../shared/api'
import { laterMin, Ringer, type RingAnswer, type RingsShow } from '../../../shared/ringer'
import { IS_LINUX, IS_MAC, physicalKey } from '../lib/keys'
import { sfx } from '../lib/sfx'
import { demoState } from './demo'

// The same engine the main process runs, inside the page. Lets the HUD run in a
// plain browser for development and screenshots. Persists to localStorage.

const KEY = 'mayorly.web.v1'
const ON: On = { mac: IS_MAC, app: false }
/** What the page calls a shortcut's work, where that is another word. */
const COMMAND: Partial<Record<HotkeyAction, string>> = { switch: 'switcher' }
const SEEN = 'mayorly.web.seen'
function readSeen(): string[] | null {
  try {
    return seenMarks(JSON.parse(localStorage.getItem(SEEN) ?? 'null'))
  } catch {
    return null
  }
}
/** ?demo&premium=off, on, ends, late or given (samplePremium). */
const premiumDemo = (how: string | null): Partial<AiPublic> => {
  const premium = samplePremium(how, Date.now())
  return premium ? { premium, locked: !premium.on, reads: premium.on ? { model: '', by: HOUSE, kind: 'house' } : null } : {}
}
const NO_AI = { keys: [], preferredProvider: null, providers: { gemini: 'Google Gemini', openai: 'OpenAI', anthropic: 'Anthropic Claude', xai: 'xAI Grok' }, usage: { days: 30, calls: 0, heard: 0, asked: 0, costMicroUsd: 0 }, sync: { phase: 'off' as const, at: null, message: null } }

/** ?demo&clerk: a stand-in key, so the capture box sends instructions to the clerk's demo reading. */
const DEMO_KEY = { id: 'demo', provider: 'gemini' as const, keyHint: 'demo', models: ['demo'], defaultModel: 'demo', preferredModel: null, status: 'ok' as const, lastError: null, lastCheckedAt: 0, createdAt: 0 }

export function createWebBridge(): Bridge {
  const newId = () => crypto.randomUUID()
  // ?demo seeds sample data, ?fresh starts from first run, ?art is the art bench with no HUD on it.
  // None of them touches storage.
  const params = new URLSearchParams(location.search)
  let demoSource = ''
  const demo = params.has('demo')
  const scratch = demo || params.has('fresh') || params.has('art')
  const demoClerk = scratch && params.has('clerk')
  const demoMembers: string[] = ['friend@example.com']
  const saved = scratch ? null : load()
  let state: MayorlyState = demo ? demoState(Date.now(), newId) : saved ?? firstRunState(Date.now(), newId)
  const here = newsFor(BUILD.sections, [IS_MAC ? 'mac' : IS_LINUX ? 'linux' : 'windows'])
  const seen = scratch ? null : readSeen()
  let pending = scratch && !params.has('notes') ? [] : unread(here, seen)
  function seenBuild() {
    pending = []
    if (scratch) return
    try {
      localStorage.setItem(SEEN, JSON.stringify(remembered(seen, here)))
    } catch {
      /* storage unavailable */
    }
  }
  if (!scratch && !saved) seenBuild()
  let lastBeat = Date.now()
  const stateSubs = new Set<(s: MayorlyState) => void>()
  const eventSubs = new Set<(e: HudEvent[]) => void>()
  const cmdSubs = new Set<(c: Command) => void>()
  const effectSubs = new Set<(e: Effect) => void>()
  /** A moment hitting this page's screen: the page finds its own tomato and corners (hud/Impact.tsx). */
  let lastStrike: Strike | null = null
  let pointer: { x: number; y: number } | null = null
  addEventListener('pointermove', (e) => (pointer = { x: e.clientX, y: e.clientY }), { passive: true })
  const playImpact = (impact: Impact, sounds = false) => {
    if (impact.style === 'lightning') lastStrike = nextStrike(lastStrike, Math.random)
    const strike = impact.style === 'lightning' && lastStrike ? { ...lastStrike, pointer, frames: [] } : undefined
    const e: Effect = { kind: 'impact', impact, origin: null, reach: null, sweep: null, walls: null, strike, at: Date.now(), words: state.settings.impact.words, sounds }
    effectSubs.forEach((f) => f(e))
  }

  function load(): MayorlyState | null {
    try {
      const raw = localStorage.getItem(KEY)
      return raw ? migrate(JSON.parse(raw)) : null
    } catch {
      return null
    }
  }
  function save() {
    if (scratch) return
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* storage unavailable: run in memory */
    }
  }

  // The switch log, in-page: the same record main keeps, for the browser build and its checks.
  const switches: SwitchRecord[] = []
  const switchSubs = new Set<(r: SwitchRecord) => void>()
  const meant = lately()
  function dispatch(action: Action, why?: SwitchWhy) {
    const now = Date.now()
    const r = reduce(state, meant(state, action, now), { now, newId, random: Math.random, device: 'web' })
    const changed = r.state !== state
    const rec = changed ? switchRecord(state, r.state, action, r.events, why, now, newId()) : null
    const before = deskSeen(state)
    const onDesk = deskEntry(state)
    state = r.state
    if (rec) {
      switches.unshift(rec)
      switches.splice(SWITCH_LOG_MAX)
      switchSubs.forEach((f) => f(rec))
    }
    if (changed) {
      save()
      stateSubs.forEach((f) => f(state))
    }
    if (r.events.length) eventSubs.forEach((f) => f(r.events))
    const hit = impactFor(r.events, before, state, 'web')
    if (hit && !state.settings.gaming) playImpact(hit, state.settings.sound)
    // As main's replanner: anything that can move the plan, and a tick that moves the desk onto
    // another entry (a superset's next slot, a rest's end).
    if (action.type === 'desk/tick' ? deskEntry(state) !== onDesk : action.type !== 'schedule/replan' && /^(entry\/|calendar\/|settings\/update|ledger\/delete|desk\/)/.test(action.type)) replanSoon()
  }

  // The planner, in-page: the same trigger main's replanner gives the app.
  let replanTimer: ReturnType<typeof setTimeout> | null = null
  function replan() {
    replanTimer = null
    const cal = state.settings.calendar
    if (!cal.tz) {
      dispatch({ type: 'settings/update', patch: { calendar: { ...cal, tz: machineZone() } } })
      return
    }
    const now = Date.now()
    dispatch(replanAction(state, now))
  }
  function replanSoon() {
    if (replanTimer) clearTimeout(replanTimer)
    replanTimer = setTimeout(replan, 250)
  }
  setInterval(replan, 60_000)
  setTimeout(replan, 300)

  if (state.desk.status === 'running' && !demo) dispatch({ type: 'desk/pause' })
  setInterval(() => {
    const now = Date.now()
    if (now - lastBeat > SLEEP_GAP_MS && state.desk.status === 'running') dispatch({ type: 'desk/pause', at: lastBeat })
    lastBeat = now
    dispatch({ type: 'desk/tick' })
  }, 1000)

  // The clerk's words on the pet; here only voice speaks, through the same caption.
  const clerkSubs = new Set<(n: ClerkNotice) => void>()
  // One of the sample ledgers is shared in ?demo; its link opens nothing.
  const share = playedShares(() => (demo ? state.ledgers[0]?.id : undefined))
  // What the app says of itself, and of what is wrong: ?demo&trouble=failing, ?demo&update=ready.
  const trouble = demo ? demoTrouble(params) : null
  // A Google account signed in to in ?demo, as Settings shows one.
  let gcals: GoogleAccount[] = []
  const gcalSubs = new Set<(a: GoogleAccount[]) => void>()
  const tellGcals = (a: GoogleAccount[]) => {
    gcals = a
    gcalSubs.forEach((f) => f(a))
  }
  const say = (text: string) => clerkSubs.forEach((f) => f({ phase: 'done', text, at: Date.now(), immersive: true }))

  // ?demo and ?fresh: a handle for driving the HUD from the console or a screenshot script.
  // `voice('switch to the dishes')` hears a line as a computer's microphone would hand it over (voicedemo.ts).
  const usage = demoUsage(params.get('ai'))
  let usageNow: UsageView | null = null
  const adminSample = () => sampleAdminCosts(Date.now(), (params.get('sale') as SaleIs | null) ?? 'on', (params.get('key') as KeyIs | null) ?? 'in')
  const keyCost = demo && params.has('admin') ? keyCostOf(adminSample()) : null
  void usage.get().then((v) => (usageNow = v))
  const asks = scratch ? demoAsks(() => state, (patch) => dispatch({ type: 'settings/update', patch: { voice: { ...state.settings.voice, ...patch } } }), () => usageNow) : undefined
  const moment = (m: 'asleep' | 'awake') => {
    const hit = voiceImpact(m, state)
    if (!hit || state.settings.gaming) return false
    playImpact(hit, state.settings.sound)
    return state.settings.impact.words
  }
  const voice = asks && demoVoice({ state: () => state, dispatch, effect: (e) => effectSubs.forEach((f) => f(e)), say, moment, asks })
  if (asks) asks.bridge.keys = () => cmdSubs.forEach((f) => f('aiKeys'))
  if (voice) (window as unknown as { __mayorly?: unknown }).__mayorly = { dispatch, state: () => state, voice: voice.hear, voiceAsks: voice.asks, voiceStands: voice.set, answers: asks!.answers, answerers: asks!.stand, switches: () => switches }

  // The eye break, on the page: the desktop's clock (shared/eyes.ts) with what a tab can see of you.
  let eyes: EyeClock = eyeClock(Date.now())
  let touchedAt = Date.now()
  const eyeSubs = new Set<(e: EyeShow | null) => void>()
  const eyeShow = (): EyeShow | null => (eyes.phase === 'black' ? { until: eyes.until, from: eyeFrom(eyes), sound: state.settings.sound, skip: state.settings.eyes.skipped !== 'never' } : null)
  const eyesTell = () => eyeSubs.forEach((f) => f(eyeShow()))
  let eyeSeen: EyeLook | null = null
  let ringTold: EyeRing | null = null
  const ringSubs = new Set<(r: EyeRing | null) => void>()
  const ringNow = () => (state.settings.eyes.on || eyes.asked ? eyeRing(eyes, eyeSeen ?? undefined) : null)
  const ringTell = () => {
    const r = ringNow()
    if (sameRing(ringTold, r)) return
    ringTold = r
    ringSubs.forEach((f) => f(r))
  }
  const eyesSkip = () => {
    if (state.settings.eyes.skipped === 'never') return
    eyes = eyeSkipped(eyes, Date.now(), state.settings.eyes.skipped)
    eyesTell()
    ringTell()
  }
  for (const type of ['keydown', 'pointermove', 'pointerdown', 'wheel'] as const) window.addEventListener(type, () => (touchedAt = Date.now()), { capture: true, passive: true })
  window.addEventListener('keydown', (e) => {
    if (eyes.phase !== 'black' || e.key !== 'Escape') return
    e.stopImmediatePropagation()
    eyesSkip()
  }, true)
  // A page in a tab cannot turn the computer's sound off; the rest of force mode is the same.
  const eyeLook = (now: number): EyeLook => {
    const { on, force, tell, when } = state.settings.eyes
    const look = (tell ? when === 'always' : force) ? eyeForced(now, on, false) : { now, on, idleMs: now - touchedAt, hold: state.settings.gaming && !tell ? 'gaming mode' : null, ...eyeDesk(state, now, 'web') }
    return tell ? { ...look, tell, idleMs: now - touchedAt } : look
  }
  setInterval(() => {
    const now = Date.now()
    eyeSeen = eyeLook(now)
    const [next, did] = eyeStep(eyes, eyeSeen)
    const sounds = eyeShow()?.sound
    const told = eyes.phase === 'away'
    eyes = next
    if (told && did === 'end') say('Your eyes had their 20 seconds.')
    else if (did === 'lead' && !eyeSeen.tell) clerkSubs.forEach((f) => f({ phase: 'done', at: now, ...(eyeSeen?.force ? { text: 'Eye break in 5 seconds', immersive: true, must: true } : { text: 'Eye break at your next pause' }) }))
    else if (did) eyesTell()
    if (did === 'end' && sounds) sfx.eyes()
    ringTell()
  }, 1000)
  // ?demo and ?fresh: as after so many minutes at the screen.
  if (scratch) Object.assign((window as unknown as { __mayorly: object }).__mayorly, { eyes: (minutes: number) => { eyes = { ...eyes, seen: minutes * 60_000 }; ringTell() } })

  // Browsers have no global hotkeys, so the same combos work while the tab has focus; not while
  // Settings listens for a new one (`holdHotkeys`).
  let hotkeysHeld = false
  window.addEventListener('keydown', (e) => {
    if (hotkeysHeld) return
    // Tips and force mode: Ctrl+Alt with a key, by its position (Option composes another character on a Mac).
    if (e.ctrlKey && e.altKey && !e.metaKey) {
      const k = e.code === 'Period' ? '.' : e.code === 'Comma' ? ',' : physicalKey(e)
      const combo = `Ctrl+Alt+${e.shiftKey ? 'Shift+' : ''}${k.length === 1 ? k.toUpperCase() : k}`
      const { tips: tipsKey, tipsForce } = state.settings.hotkeys
      if (combo !== tipsKey && combo !== tipsForce) return
      e.preventDefault()
      const t = state.settings.tips
      dispatch({ type: 'settings/update', patch: { tips: combo === tipsKey ? { ...t, on: !t.on } : { ...t, force: !t.force } } })
      return
    }
    if (!e.altKey || e.ctrlKey || e.metaKey) return
    const hk = state.settings.hotkeys
    // By key position: with Option held, macOS reports the composed character, not the letter.
    const k = physicalKey(e)
    const combo = `Alt+${e.shiftKey ? 'Shift+' : ''}${k.length === 1 ? k.toUpperCase() : k}`
    const action = (Object.keys(hk) as HotkeyAction[]).find((a) => hk[a] === combo)
    const own = action ? undefined : ownKeysOf(state, ON).find((x) => x.key === combo)
    // Gaming mode: only its own key, as on the desktop.
    if ((!action && !own) || (state.settings.gaming && action !== 'gaming')) return
    e.preventDefault()
    if (own) run(own.id)
    else if (action) press(action)
  })
  /** A shortcut's work, as the shell does it. */
  const press = (action: HotkeyAction) => {
    const cmd = COMMAND[action] ?? action
    if (cmd === 'gaming') dispatch({ type: 'settings/update', patch: { gaming: !state.settings.gaming } })
    else if (cmd === 'ask') asks?.open()
    else if (cmd === 'eyes') dispatch({ type: 'settings/update', patch: { eyes: { ...state.settings.eyes, on: !state.settings.eyes.on } } })
    else if (cmd === 'webOff') dispatch({ type: 'settings/update', patch: { webOff: webToggled(state.settings).webOff } })
    else if (cmd === 'pause') {
      const st = state.desk.status
      dispatch(st === 'running' ? { type: 'desk/pause' } : { type: 'desk/resume' })
    } else if (cmd === 'skipRest') dispatch({ type: 'desk/skipRest' })
    else if (cmd === 'undo') takeBack(false)
    else if (cmd === 'clear') {
      const c = clearing(state, Date.now())
      if (c) dispatch(c.action)
    } else if (cmd === 'chore') {
      const c = nextChore(state, Date.now())
      if (typeof c === 'string') say(c)
      else if (c) dispatch(c)
    } else if (cmd === 'grab') {
      // A page sees only what is selected on itself.
      const taken = takenFrom({ text: String(getSelection() ?? ''), app: '', title: document.title, url: '' })
      if (taken.line) grabSubs.forEach((f) => f(taken))
      cmdSubs.forEach((f) => f('capture'))
    } else if (cmd === 'hide') {
      // A browser tab has nothing to hide behind.
    } else if (cmd === 'scheduled') {
      const at = scheduledNow(state, Date.now())
      const entry = at ? state.entries.find((x) => x.id === at.entryId) : randomTask(state, Math.random())
      const act = entry ? switchToAction(state, { kind: 'entry', entry }) : null
      if (act) dispatch(act)
    } else if (cmd === 'voiceTalk') {
      const v = state.settings.voice
      if (v.on) dispatch({ type: 'settings/update', patch: { voice: { ...v, talk: !v.talk } } })
      say(!v.on ? 'Voice is off: turn it on in Settings' : v.talk ? 'Narration off: voice asks without a sound' : 'Narration on: voice asks out loud')
    } else if (cmd === 'tips' || cmd === 'tipsForce') {
      const t = state.settings.tips
      dispatch({ type: 'settings/update', patch: { tips: cmd === 'tips' ? { ...t, on: !t.on } : { ...t, force: !t.force } } })
    } else {
      const rule = (Object.keys(RULE_HOTKEY) as (keyof typeof RULE_HOTKEY)[]).find((r) => RULE_HOTKEY[r] === cmd)
      if (rule) dispatch({ type: 'settings/update', patch: { autoSwitch: { ...state.settings.autoSwitch, [rule]: !state.settings.autoSwitch[rule] } } })
      else cmdSubs.forEach((f) => f(cmd as Command))
    }
  }
  const grabSubs = new Set<(taken: { line: string; notes: string }) => void>()
  /** A mayorly:// link pressed in a task: the shell's own way with them (main/index.ts), as far as a page can. */
  const follow = (href: string) => {
    const link = parseLink(href)
    const step = link && stepOfLink(state, link, Date.now(), newId)
    if (!step) return
    if (step.do === 'no') say(step.why)
    else if (step.do === 'capture') byHand({ type: 'entry/capture', text: step.text })
    else if (step.do === 'pause') press('pause')
    else if (step.do === 'add' || step.do === 'start') {
      if (step.action) byHand(step.action)
      say(step.says)
    } else if (step.do === 'show') cmdSubs.forEach((f) => f(step.what))
    else cmdSubs.forEach((f) => f(step.do === 'openTask' ? `run:open:${step.kind}:${step.id}` : step.do === 'openLedger' ? `run:open:l:${step.id}` : `run:${DECK_PLACE[step.place] ?? 'go:Flow'}`))
  }
  // What is done by hand can be taken back, as on a computer.
  const undoSubs = new Set<(n: UndoNote) => void>()
  const undo = makeUndo({ state: () => state, ctx: () => ({ now: Date.now(), newId, random: Math.random, device: 'web' }), act: (a) => dispatch(a), note: (n) => undoSubs.forEach((f) => f(n)) })
  const byHand = (a: Action) => {
    const before = state
    dispatch(a)
    undo.acted(a, before)
  }
  const takeBack = (redo: boolean) => {
    const text = redo ? undo.redo() : undo.undo()
    say(text)
    return text
  }
  /** Anything out of the list of everything (shared/commands.ts), as the shell does it. */
  const run = (id: string, value?: unknown) => {
    const step = stepOf(state, id, ON, Date.now(), value)
    if (!step) return
    if (step.do === 'no') say(step.why)
    else if (step.do === 'key') press(step.action)
    else if (step.do === 'act') {
      dispatch(step.action)
      if (step.says) say(`${step.says}.`)
    } else if (step.do === 'task') {
      const entry = state.entries.find((x) => x.id === step.id)
      const item = state.leisure.find((x) => x.id === step.id)
      const act = step.kind === 'e' ? entry && switchToAction(state, { kind: 'entry', entry }) : item && switchToAction(state, { kind: 'leisure', item })
      if (act) dispatch(act)
    } else if (step.do === 'shell') {
      if (step.shell === 'redo') takeBack(true)
      else if (step.shell.startsWith('corner-')) place(cornerAnchor(area(), Number(step.shell.at(-1)) as 1 | 2 | 3 | 4, state.settings.hudScale))
      else say('Only in the desktop app')
    } else cmdSubs.forEach((f) => f(`run:${id}`))
  }

  // What rings, as on a computer (shared/ringer.ts). `?demo` keeps nothing of it.
  const remindSubs = new Set<(r: RingsShow) => void>()
  let ringsNow: RingsShow = { up: [], fresh: null, keys: null }
  const RINGS = 'mayorly.rings'
  const ringer = new Ringer({
    state: () => state, now: () => Date.now(), free: () => !eyeShow(), log: () => {},
    load: () => {
      try {
        return !scratch ? JSON.parse(localStorage.getItem(RINGS) ?? 'null') : null
      } catch {
        return null
      }
    },
    keep: (k) => void (scratch || localStorage.setItem(RINGS, JSON.stringify(k))),
    clock: clockHere,
    show: (up, fresh) => {
      ringsNow = { up, fresh: fresh?.id ?? null, keys: null }
      remindSubs.forEach((f) => f(ringsNow))
      ringsNow = { ...ringsNow, fresh: null }
    },
  })
  let cueSeen: CueWatch | null = null
  setInterval(() => {
    ringer.tick()
    const r = cueStep(cueSeen, state, Date.now())
    cueSeen = r.watch
    if (r.says.length) clerkSubs.forEach((f) => f({ phase: 'done', at: Date.now(), text: r.says.map((x) => `Your rule: ${x}`).join('\n'), stay: 15_000, immersive: true, must: true, ring: true }))
  }, 1000)
  const answerRing = (id: string, how: RingAnswer) => {
    const r = ringsNow.up.find((x) => x.id === id)
    if (!r) return
    const entry = r.kind === 'event' ? undefined : state.entries.find((e) => e.id === r.of && e.doneAt === null)
    if (how === 'later') {
      if (!entry) return ringer.later(id, laterMin(r))
      byHand({ type: 'entry/update', id: entry.id, patch: { remindAt: Date.now() + laterMin(r) * 60_000 } })
    }
    ringer.answer(id)
    if (entry && how !== 'later' && ringsAgain(state, r)) dispatch({ type: 'entry/update', id: entry.id, patch: { heard: Date.now() } })
    const to = how === 'start' && entry ? switchToAction(state, { kind: 'entry', entry }) : how === 'done' && entry ? { type: 'entry/complete' as const, id: entry.id } : null
    if (to) byHand(to)
    else if (how === 'see') run('go:Flow')
  }

  const sub = <T,>(set: Set<(v: T) => void>, fn: (v: T) => void) => {
    set.add(fn)
    return () => void set.delete(fn)
  }

  // The tab stands in for the Windows overlay: the window is the work area and the pet
  // goes anywhere in it. Until it is moved it sits at home on the side the settings name.
  let anchor: Point | null = null
  const layoutSubs = new Set<(l: Layout) => void>()
  const area = () => ({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight })
  const layout = (): Layout => {
    const a = anchor ? clampAnchor(anchor, area(), state.settings.hudScale) : homeAnchor(area(), state.settings.hudScale, state.settings.hudSide)
    const side = sideOf(area(), a)
    const asked = state.settings.gaming ? null : shownChore(state, Date.now())
    const chore = asked || ringsNow.up.length ? choreBox(petBox(a, area(), state.settings.hudScale, state.settings.text.pet, { over: state.settings.eyes.on, under: state.settings.planBars ? linesUnder(planBars(usageNow, Date.now()).length, !!keyCost) : 0 }), area(), side, ringsNow.up.length || !asked || asked.chore ? 0 : asked.others.length, state.settings.text.pet) : null
    return { compact: false, side, dragging: false, pet: a, chore }
  }
  // The shell's part on a desktop: the card comes with the rest, and one you did goes after a moment.
  let choreSeen = ''
  setInterval(() => {
    const l = layout()
    const now = JSON.stringify(l.chore ?? null)
    if (now === choreSeen) return
    choreSeen = now
    layoutSubs.forEach((f) => f(l))
  }, 250)
  const place = (a: Point) => {
    anchor = clampAnchor(a, area(), state.settings.hudScale)
    const l = layout()
    layoutSubs.forEach((f) => f(l))
    if (state.settings.hudSide !== l.side) dispatch({ type: 'settings/update', patch: { hudSide: l.side } })
  }
  window.addEventListener('resize', () => {
    const l = layout()
    layoutSubs.forEach((f) => f(l))
  })

  return {
    kind: 'web',
    files: webFiles(() => state, scratch),
    alarms: {
      pick: async () => null,
      save: async () => { throw new Error('Upload custom sounds in the desktop app.') },
      read: async () => null,
    },
    usage,
    team: demoTeam(params.get('ai'), () => state.settings.team.on),
    getState: async () => state,
    dispatch: async (a: Action) => byHand(a),
    undo: async (redo) => takeBack(redo === true),
    onUndo: (fn) => sub(undoSubs, fn),
    rings: { get: async () => ringsNow, onShow: (fn) => sub(remindSubs, fn), answer: answerRing },
    onState: (fn) => sub(stateSubs, fn),
    onEvents: (fn) => sub(eventSubs, fn),
    onCommand: (fn) => sub(cmdSubs, fn),
    onGrabbed: (fn) => sub(grabSubs, fn),
    openLink: (href) => {
      if (href.startsWith('mayorly:')) follow(href)
      else window.open(href, '_blank', 'noopener')
    },
    run,
    // No AI here, so only what the commands know.
    tell: makeTell({
      state: () => state, now: Date.now, pickTask: async () => null, tellMakers: async () => 'only in the desktop app',
      act: (actions) => actions.forEach((a) => byHand(a)),
      capture: async (line, landed) => {
        const had = new Set(state.entries.map((e) => e.id))
        byHand({ type: 'entry/capture', text: line })
        landed(state.entries.filter((e) => !had.has(e.id)).map((e) => ({ type: 'entry/delete', id: e.id })))
      },
    }),
    setMode: (_mode: UiMode) => {},
    setHit: () => {},
    onHit: () => () => {},
    // A browser tab has no tray; its own context menu is fine.
    petMenu: () => {},
    setCaption: () => {},
    onCaption: () => () => {},
    getLayout: async () => layout(),
    onLayout: (fn) => sub(layoutSubs, fn),
    onPetWay: (fn) => {
      // The page is the shell here: the pointer is wherever it moved last, and lies still after a while.
      let look: number | null = null
      let timer = 0
      const tell = (way: number | null) => {
        if (way !== look) fn({ look: (look = way) })
      }
      const move = (e: PointerEvent) => {
        window.clearTimeout(timer)
        const a = layout().pet
        tell(a ? lookAt({ x: e.clientX, y: e.clientY }, a, state.settings.hudScale, look) : null)
        if (look !== null) timer = window.setTimeout(() => tell(null), LOOK.restMs)
      }
      window.addEventListener('pointermove', move, { passive: true })
      return () => window.removeEventListener('pointermove', move)
    },
    // The sample data has an account, so the parts of Settings that need one can be seen.
    accountsAvailable: async () => demo,
    getAccount: async () => (demo ? { email: 'you@example.com', name: 'You', avatarUrl: null } : null),
    signIn: async () => { throw new Error('Sign in from the desktop app') },
    signOut: async () => {},
    deleteAccount: async () => {},
    signOutEverywhere: async () => {},
    signedIn: async () => ({ devices: [], assistants: [] }),
    share,
    api: playedApi(),
    endSession: async () => {},
    // ?demo&admin: the admin page with sample people, so it can be seen without the server.
    admin: {
      people: async () => {
        if (!(demo && params.has('admin'))) throw new Error('Sign in as an admin first')
        const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
        const accounts = [
          { email: 'you@example.com', name: 'You', uses: 214, joinedAt: day(60) },
          { email: 'friend@example.com', name: null, uses: 31, joinedAt: day(12) },
          { email: 'sam@example.com', name: 'Sam Rivera', uses: 10, joinedAt: day(9) },
          { email: 'alex@example.com', name: 'Alex Kim', uses: 4, joinedAt: day(3) },
          { email: 'jo@example.com', name: null, uses: 0, joinedAt: day(1) },
        ]
        const person = (email: string) => {
          const a = accounts.find((x) => x.email === email)
          const admin = email === 'you@example.com'
          const at = demoMembers.indexOf(email)
          return { email, name: a?.name ?? null, signedUp: !!a, uses: a?.uses ?? 0, joinedAt: a?.joinedAt ?? null, admin, addedAt: admin || at < 0 ? null : day(at) }
        }
        return {
          members: ['you@example.com', ...demoMembers].map(person),
          others: accounts.map((a) => a.email).filter((e) => e !== 'you@example.com' && !demoMembers.includes(e)).map(person),
          truncated: false,
        }
      },
      costs: async () => {
        if (!(demo && params.has('admin'))) throw new Error('Sign in as an admin first')
        return adminSample()
      },
      key: { get: async () => keyCost, onView: () => () => {} },
      add: async (email: string) => {
        const e = email.trim().toLowerCase()
        if (!demoMembers.includes(e)) demoMembers.unshift(e)
      },
      remove: async (email: string) => {
        const i = demoMembers.indexOf(email.trim().toLowerCase())
        if (i >= 0) demoMembers.splice(i, 1)
      },
    },
    sendFeedback: async () => ({ key: 'MAYOR-0' }),
    feedbackLeft: () => {},
    pendingFeedback: async () => [],
    discardFeedback: async () => {},
    // ?demo shows a sample board, ?demo&admin as an admin sees it; anywhere else there is no account.
    feedbackHistory: async () => (demo ? { ok: true, history: sampleHistory(Date.now(), params.has('admin')) } : { ok: false, ended: true, error: 'Sign in to see what you sent and where it stands.' }),
    onFeedbackShot: () => () => {},
    linkPhone: async () => ({ code: 'K7QX4M2P', expiresAt: new Date(Date.now() + 600_000).toISOString() }),
    log: (level, message) => console[level](message),
    getInfo: async () => ({ version: BUILD.version, platform: 'web', arch: '', dataDir: 'this browser', packaged: false, commit: BUILD.commit, builtAt: BUILD.builtAt, device: 'web', region: params.get('region') ?? regionOf(navigator.language) }),
    ...(trouble ? { updates: trouble.updates, helpers: trouble.helpers } : {}),
    getBuild: async () => BUILD,
    whatsNew: async () => pending,
    newsTime: async () => true,
    seenBuild,
    exportState: async () => {
      // A browser can still hand the state over: as a download.
      const blob = new Blob([JSON.stringify({ app: 'mayorly', exportedAt: new Date().toISOString(), state: accountCopy(state) }, null, 2)], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `Mayorly-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
      return a.download
    },
    moveIn: {
      ...(scratch ? {
        enabled: async () => ['todoist', 'ticktick'] as ('todoist' | 'ticktick')[],
        start: (app: string) => { demoSource = app },
        claim: async () => demoSource === 'ticktick'
          ? JSON.stringify({ from: 'ticktick', projects: [{ project: { id: '1', name: 'Home' }, tasks: [{ title: 'Water the plants' }] }] })
          : JSON.stringify({ from: 'todoist', items: [{ content: 'Send the invoice' }] }),
      } : connection(location.origin, (url) => { window.open(url, '_blank', 'noopener') }, 'page')),
      found: async () => scratch ? { platform: 'darwin', ids: ['things', 'reminders', 'todoist'] } : { platform: 'web', ids: [] },
      local: async (id) => ({ kind: id === 'things' ? 'things' : 'reminders', rows: [{ ...blankRow(id === 'things' ? 'Send the invoice' : 'Water the plants'), group: id === 'things' ? 'Work' : 'Home' }], unread: [], left: [] }),
      hold: () => {},
    },
    pickImport: () => new Promise((done, fail) => {
      const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: IMPORT_TYPES.map((x) => `.${x}`).join(',') })
      input.onchange = () => void openFiles([...(input.files ?? [])]).then(done, fail)
      input.oncancel = () => done(null)
      input.click()
    }),
    runImport: async (actions) => {
      for (const a of actions) dispatch(a as Action)
    },
    importOwn: async () => ({ ok: false, message: 'Import from the desktop app.' }),
    ...(demo ? { copies: demoCopies(() => state, (s) => dispatch({ type: 'sync/replace', state: s })) } : {}),
    exportAs: async (kind) => {
      const { name, text } = exported(state, kind, Date.now())
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
      return name
    },
    onAccount: () => () => {},
    onSync: (fn) => (trouble?.sync && fn(trouble.sync), () => {}),
    ai: {
      get: async () => {
        const base = demoClerk ? { ...NO_AI, keys: [DEMO_KEY], reads: { model: 'claude-haiku', by: 'your Claude plan', kind: 'plan' as const } } : NO_AI
        if (demo && params.has('premium')) return { ...base, ...premiumDemo(params.get('premium')) }
        return demo && params.has('admin') ? { ...base, free: { used: 214, limit: 10, available: true, signedIn: true, unlimited: true, admin: true } } : base
      },
      calibrate: async () => NO_AI,
      premium: async (act) => (act === 'look' ? null : 'Premium is bought in the app'),
      instruct: async (text: string): Promise<InstructionPlan> => {
        if (!demoClerk) return { kind: 'none', say: 'Instructions need the desktop app and an AI key.', steps: [], calendarAsk: null, refused: [] }
        // ?demo&clerk: two instructions read the way the clerk would, so the box can be seen at work.
        const code = state.ledgers[0]?.code
        const raw = /work/i.test(text)
          ? { kind: 'ops', say: 'work hours set', ops: [{ op: 'work', days: [1, 2, 3, 4, 5], start: '07:00', end: '16:00', ledgers: code ? [code] : null }] }
          : { kind: 'ops', say: 'recipe made', ops: [{ op: 'recipe', name: 'REPORT every workday', when: { kind: 'daily', days: 'workdays', at: '06:00', holidays: false }, line: `${code ?? 'PRO'}: REPORT {date}`, estimateMin: null }] }
        const plan = permit(resolveInstruction(raw, state, Date.now(), newId), state.settings.clerk.allow)
        for (const st of plan.steps) if (st.status === 'done') for (const a of st.actions) dispatch(a)
        return plan
      },
      addKey: async () => { throw new Error('AI keys live in the desktop app') },
      removeKey: async () => NO_AI,
      recheckKey: async () => NO_AI,
      setPreferredModel: async () => NO_AI,
      setPreferredProvider: async () => NO_AI,
      syncSetup: async () => { throw new Error('Key sync lives in the desktop app') },
      syncUnlock: async () => { throw new Error('Key sync lives in the desktop app') },
      syncReset: async () => NO_AI,
      sweepTray: async () => {},
      pickGlyph: async () => null,
      // The preview has no clerk; ?demo shows a sample proposal so the card can be seen.
      arrange: async (request: string) =>
        demo
          ? { id: 'demo', say: `clerk: arranged '${request.slice(0, 40)}'`, ask: null, lines: [{ text: 'Write up the notes from the meeting: estimate 90m', ok: true }, { text: 'Fix the kitchen tap: at 2026-10-31 15:00 for 60m', ok: true }, { text: 'Dentist: moved', ok: false, reason: 'yours, not the clerk\'s to move' }], moved: 3, newLate: 0, asks: [{ ref: 'the essay', options: [{ id: 'x', title: 'Outline the essay' }, { id: 'y', title: 'Read chapter seven' }] }] }
          : null,
      applyArrangement: async () => true,
      discardArrangement: () => {},
    },
    onAi: () => () => {},
    ...(demo ? { dates: demoDates({ state: () => state, dispatch: (a) => dispatch(a), newId, on: (fn) => void stateSubs.add(fn) }) } : {}),
    calendar: {
      addSource: async () => ({ ok: false, message: 'Outside calendars are read by the desktop app.' }),
      removeSource: async () => {},
      refreshSources: async () => {},
      google: async () => gcals,
      onGoogle: (fn) => (gcalSubs.add(fn), () => void gcalSubs.delete(fn)),
      async connectGoogle() {
        if (!demo) return { ok: false, message: 'Outside calendars are read by the desktop app.' }
        await new Promise((r) => setTimeout(r, 600))
        dispatch({ type: 'calendar/feed-add', id: 'g1', label: 'dana@example.com', titles: true })
        const t = Date.now()
        dispatch({ type: 'calendar/external', feedId: 'g1', fetchedAt: t, error: null, events: [{ id: 'g1:a:1', feedId: 'g1', title: 'Dentist', start: t + 86_400_000, end: t + 86_400_000 + 3_600_000, allDay: false, free: false }] })
        tellGcals([{ id: 'a', email: 'dana@example.com', error: null, plan: { on: true, at: t, error: null, owner: null, waits: null }, cals: [{ id: 'dana@example.com', name: 'dana@example.com', primary: true, feedId: 'g1' }, { id: 'f', name: 'Family', primary: false, feedId: null }, { id: 'c', name: 'Climbing club', primary: false, feedId: null }] }])
        return { ok: true, message: 'Reading 1 calendar, 1 event.' }
      },
      async pickGoogle(account, cal, on) {
        const c = gcals.find((a) => a.id === account)?.cals.find((x) => x.id === cal)
        if (!c) return
        const id = c.feedId ?? `g-${cal}`
        dispatch(on ? { type: 'calendar/feed-add', id, label: c.name, titles: true } : { type: 'calendar/feed-remove', id })
        tellGcals(gcals.map((a) => ({ ...a, cals: a.cals.map((x) => (x.id === cal ? { ...x, feedId: on ? id : null } : x)) })))
      },
      async dropGoogle(account) {
        for (const c of gcals.find((a) => a.id === account)?.cals ?? []) if (c.feedId) dispatch({ type: 'calendar/feed-remove', id: c.feedId })
        tellGcals(gcals.filter((a) => a.id !== account))
      },
      async planGoogle(account, how) {
        await new Promise((r) => setTimeout(r, 600))
        const on = how === 'on' || how === 'retry'
        tellGcals(gcals.map(({ plan: _was, ...a }) => (a.id === account && on ? { ...a, plan: { on, at: Date.now(), error: null, owner: null, waits: null } } : a)))
        return { ok: true, message: on ? 'Your plan is in Google Calendar, in the calendar Mayorly.' : how === 'delete' ? 'Off, and the calendar Mayorly is deleted.' : 'Off. The calendar Mayorly stays there as it is.' }
      },
      feed: async (op) => (demo && op !== 'drop' ? 'https://api.mayorly.example/cal/demo-token-demo-token-demo-tok.ics' : null),
    },
    addAddress: async (op) => (demo && op !== 'drop' ? 'https://api.mayorly.example/add/demo-token-demo-token-demo-token' : null),
    onClerk: (fn) => {
      clerkSubs.add(fn)
      return () => clerkSubs.delete(fn)
    },
    // The preview has no AI clerk; the question after a correction is the shell's own fallback line.
    onClerkAsk: (fn) => {
      const h = (evs: HudEvent[]) => {
        for (const e of evs) {
          if (e.type !== 'clerk-wonders') continue
          const to = state.ledgers.find((l) => l.id === e.ledgerId)?.name ?? 'the tray'
          fn({ entryId: e.entryId, ruleId: e.ruleId, title: e.title, question: e.reason === 'moved' ? `What makes "${e.title}" ${to}?` : `Noted. What is "${e.title}" about?` })
        }
      }
      eventSubs.add(h)
      return () => void eventSubs.delete(h)
    },
    setMoving: () => {},
    nudge: (dx, dy) => {
      const a = layout().pet!
      place({ x: a.x + dx, y: a.y + dy })
    },
    snap: (corner) => place(cornerAnchor(area(), corner, state.settings.hudScale)),
    placePet: (x, y) => place({ x, y }),
    setPetHeld: () => {},
    onEffect: (fn) => sub(effectSubs, fn),
    effectDone: () => {},
    ...(voice ? { voice: voice.bridge, answers: asks!.bridge } : {}),
    eyes: {
      get: async () => eyeShow(),
      onShow: (fn) => sub(eyeSubs, fn),
      now: () => {
        const { tell } = state.settings.eyes
        eyes = eyeNow(eyes, Date.now(), tell)
        eyeSeen = { ...eyeLook(Date.now()), tell }
        eyesTell()
        ringTell()
      },
      skip: eyesSkip,
      ring: async () => ringNow(),
      onRing: (fn) => sub(ringSubs, fn),
      says: async () => eyeSays(eyes, eyeLook(Date.now()), state.settings.eyes.when),
    },
    previewImpact: (moment, style) => {
      if (style !== 'off') playImpact(previewImpact(moment, style, state), moment !== 'asleep' && moment !== 'awake')
    },
    closeDrawer: () => {},
    toggleImmersive: () => cmdSubs.forEach((f) => f('immersive')),
    switchLog: {
      get: async () => switches.slice(),
      onAdd: (fn) => {
        switchSubs.add(fn)
        return () => switchSubs.delete(fn)
      },
      close: () => {},
    },
    onHotkeyFailures: () => () => {},
    holdHotkeys: (on) => {
      hotkeysHeld = on
    },
  }
}

