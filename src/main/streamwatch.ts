import { appendFile, rename, stat } from 'node:fs/promises'
import { onDeskId, type Action, type Id } from '@core/index'
import type { ClerkNotice } from '../shared/bridge'
import {
  AD,
  adArm,
  adStep,
  adWatch,
  BELL_EYE,
  deathStep,
  leftLately,
  graceStep,
  isWatched,
  HELLO_MS,
  leagueFeatures,
  gameOf,
  leagueStep,
  learningWhy,
  pickTab,
  streamArm,
  streamPostOf,
  TAB_STALE_MS,
  LEAGUE,
  leftCouch,
  leftStream,
  type StreamSite,
  openStep,
  pageOf,
  SITE_NAME,
  STREAM_EYE,
  streamTask,
  wordSight,
  wordStep,
  type AdMemory,
  type DeathMemory,
  type DeathTick,
  type StreamArm,
  type StreamGame,
  type StreamGrid,
  type StreamReply,
  type StreamStatus,
  type StreamWord,
  type TabSeen,
  type WordMemory,
  type WordTick,
} from '../shared/streamdeath'
import { askedNow } from '../shared/switchlog'
import { webOn } from '../shared/weboff'
import { bellLine, type BellLine } from './bellline'
import type { Engine } from './engine'
import { ownLeagueMatch, ownLeagueMatchNow } from './leaguewatch'
import { log } from './log'

// The shell of the stream rule (shared/streamdeath.ts): it hears the stream eye's posts through the
// agents listener, answers each with whether to read the video, keeps one detector per tab, and
// on a death does the quick switch, after checking that no League match of your own is running.
// The switch is dispatched, not acted: a death proves nobody is at this computer, so it never
// claims the desk from a phone or laptop that took it over a moment ago. Logs what it sees at each
// death, near miss and switch by hand, so the numbers can be tuned.

export interface StreamRule {
  onStream(post: unknown): StreamReply
  /** The extension's question that waits until its pages have something to ask (bellline.ts). */
  bell: BellLine['ask']
  start(): void
  stop(): void
  /** Your own switch right after a death switched you is let go (graceStep). */
  grace(a: Action): { drop: boolean; why: string; by: 'death' | 'ad' }
  status(): StreamStatus
}

const isWord = (m: DeathMemory | WordMemory | null): m is WordMemory => !!m && 'kind' in m && m.kind === 'word'

interface Tab {
  seen: TabSeen
  /** Something played on it at its last word. */
  plays: boolean
  /** A live stream's page, whose video may only be loading. */
  live: boolean
  /** It said at its last word that it is silent for Mayorly's sake. */
  held: boolean
  /** League's detector, or GTA's word. */
  memory: DeathMemory | WordMemory | null
  grid: StreamGrid | null
  tick: DeathTick | WordTick | null
  /** To go quiet, and since when: the next answer asks the eye to mute, unless the desk is back by then or it has said nothing for long. */
  mute: number | null
  /** The eye was asked to mute it, for this task: the answer says unmute once the desk is back on that task, or the rule or muting is off. Null with a mute held is one from before Mayorly was started anew. */
  mutedFor: Id | null
  /** What it was told last, when, and when the desk had moved for it: a later post says whether that is so, for the log. */
  told: { quiet: boolean; at: number; moved: number } | null
  /** How often it was told the same again for one move of the desk, since it had not come of it. */
  again: { of: number; n: number }
  /** Which load of the page was said to be waiting for a click, since Chrome keeps it silent until then. */
  blocked: string | null
  /** The last minute of what was read, for the trace. */
  trail: { at: number; seen: string; grid: StreamGrid | null; ad: boolean }[]
  /** When the page last came to the front, as last heard: a later one is a new time. */
  focusSeen: number | null
  /** Its ad break, as last heard. */
  ad: AdMemory | null
  /** Brought to the front during an ad: the desk waits it out where it is, then goes onto this task (the one that watches streams). */
  openAfterAd: { at: number; toId: Id | null } | null
  /** The break and the desk it last tried to switch, so a break that could not switch is not tried again on every post. */
  adTried: string | null
}

const OFF: StreamReply = { armed: false, every: HELLO_MS }
/** For an eye without the bell on the stream's own task, where nothing is read of it: asked once a second, it hears soon that the desk has left. */
const NEAR: StreamReply = { armed: true, every: 1000 }
/** How long a mute waits for a page to speak: one that hears the bell does so at once, an older one in a tab behind others once a minute. */
const MUTE_WAITS = { bell: 10_000, older: 65_000 }
/** How long after the desk left a stream's task a page not heard of until then is still muted for it, as just after a start. */
const LEFT_MS = 120_000
/** The eye that heard the bell first (1.18.0) took any key in its page within a second before the player's last step for the person's hand on its sound. */
const HAND_MS = 1_100
/** How long after Mayorly let go of the keyboard a page that has it again was not come to by anybody: one that says so at once, and an older one that looks once a second. */
const KEYS_BACK = { bell: 800, older: 1_900 }
/** How much of the trail a trace keeps, and how big the trace file may grow before it starts over. */
const TRAIL_MS = 60_000
const TRACE_MAX = 20 * 1024 * 1024

export function streamRule(o: {
  engine: Engine
  say: (n: ClerkNotice) => void
  send: (channel: string, payload: unknown) => void
  statusChannel: string
  /** The name of a task, short, for a notice. */
  title: (id: Id | null) => string
  /** When an automatic rule (this one or the AI prompt rule) last switched the desk, so a switch then is not taken for yours. */
  auto: { at: number }
  /**
   * The file a trace goes to: the last minute of numbers read from the stream (never a picture),
   * written when a death switches and when you leave a watched stream yourself, so the rule can be
   * tuned on real deaths. Null keeps none.
   */
  traceFile: string | null
  /** The desk is on the League task while a match of yours runs (leagueHolds): a stream brought to the front leaves it there. */
  leagueHeld: () => boolean
  /** When a window of Mayorly's own last gave the keyboard back by itself, as its list or a panel closed: the page under it has it again then, and nobody came to it. */
  gaveBack?: () => number
}): StreamRule {
  const { engine } = o
  const tabs = new Map<string, Tab>()
  let started = false
  // The last switch this rule made (a death, or an ad break), and from which task and tab.
  let fired: { at: number; taskId: Id; tab: string; why: 'death' | 'ad' } | null = null
  // The desk's last arrival on a task, and whether you brought it there (by hand, or by bringing a
  // stream to the front): an ad break goes on holding its mute, and switching you off again, only
  // against an arrival you did not make (an AI prompt's swap-back).
  let arrived: { taskId: Id | null; at: number; byHand: boolean } | null = null
  let opening = false
  let firing = false
  let lastArm = ''
  let armedSince: number | null = null
  let heard = false
  let nudged = false
  let lastNear = 0
  let lastCost = 0
  let lastDesk: Id | null = null
  let lastStatus = ''
  const tainted = new Set<string>()
  // Tabs whose eye was heard to be older than words, said once each.
  const oldEye = new Set<string>()
  let seen: { at: number; text: string; phase: string; tab: string } | null = null
  let timer: NodeJS.Timeout | null = null
  const bell = bellLine()
  // To ring again in a while, for a page that has to say then how it is: the soonest counts.
  let ringing: { timer: NodeJS.Timeout; at: number } | null = null
  const ringIn = (ms: number) => {
    const at = Date.now() + ms
    if (ringing && ringing.at <= at) return
    if (ringing) clearTimeout(ringing.timer)
    const timer = setTimeout(() => {
      ringing = null
      if (started) bell.ring()
    }, ms)
    ringing = { timer, at }
  }
  // When the desk last went from or to a stream's task, and what it goes by for the pages: as that changes, the bell rings.
  let movedAt = 0
  let lastRung = ''
  // The stream's task that was left, for a page heard of for the first time since: Mayorly may have been started a moment ago.
  let leftTask: { at: number; id: Id; only?: StreamSite; before?: boolean } | null = null
  let startedAt = 0
  let offAction: (() => void) | null = null
  let offState: (() => void) | null = null

  const arm = (): StreamArm => streamArm(engine.state, engine.deviceId)
  const mutes = () => webOn(engine.state.settings, 'streamMute')
  const ring = () => {
    const key = `${onDeskId(engine.state)}:${arm().on}:${adArm(engine.state, engine.deviceId).on}:${mutes()}`
    if (key === lastRung) return
    lastRung = key
    bell.ring()
  }

  // A line when the rule starts watching, and when it stops (or cannot start) for a task that has a watched rule.
  const noteArm = (a: StreamArm, now: number) => {
    const key = a.on ? `on:${a.taskId}` : `off:${a.why}`
    if (a.on) armedSince ??= now
    else armedSince = null
    if (key === lastArm) return
    const was = lastArm
    lastArm = key
    if (a.on) log.info('[stream]', `on: ${o.title(a.taskId ?? null)}, rule "${a.cue}"`)
    else if (was.startsWith('on:') || a.cue) log.info('[stream]', `off: ${a.why}`)
  }

  const tabList = () => [...tabs.values()].flatMap((t) => (t.seen.site === 'youtubetv' ? [] : [t.seen]))
  /**
   * The tab that is a task's as far as the sound goes: among the live streams where there is one, since a film somebody plays
   * beside them is none to choose, however big. One that nobody sees speaks once a minute, and counts all the same.
   */
  const tabOf = (title: string, now: number) => {
    const live = [...tabs.values()].flatMap((t) => (t.live && t.seen.site !== 'youtubetv' && now - t.seen.at <= MUTE_WAITS.older ? [{ ...t.seen, at: now }] : []))
    return pickTab(live.length ? live : tabList(), title, now, { ads: true })?.tab ?? null
  }

  const status = (): StreamStatus => {
    const a = arm()
    if (!a.taskId || !a.cue) return { taskId: null, word: null }
    if (!a.on) {
      if (a.why !== 'the rule is off') return { taskId: null, word: null }
      return { taskId: a.taskId, word: adArm(engine.state, engine.deviceId).on ? 'Watching for ads' : engine.state.settings.autoSwitch.streamDeath ? 'Off for now' : 'Off in Settings' }
    }
    const now = Date.now()
    const recent = tabList().filter((t) => now - t.at <= TAB_STALE_MS)
    const word = (w: StreamWord): StreamStatus => ({ taskId: a.taskId as Id, word: w })
    if (!recent.length) return word('No stream seen')
    const pick = pickTab(recent, a.title ?? '', now)
    if (!pick) {
      const shown = recent.filter((t) => t.visible)
      return word(!shown.length ? 'Stream hidden' : shown.some((t) => t.tainted && t.game !== 'other') ? 'Stream cannot be read' : 'Not a game it knows')
    }
    const m = tabs.get(pick.tab)?.memory
    if (pick.game === 'gta') {
      if ((pick.eye ?? 1) < STREAM_EYE) return word('Reload the extension')
      return word(m?.phase === 'dead' ? 'Streamer is down' : 'Watching the stream')
    }
    if (!m || isWord(m) || m.phase === 'learning') return word(m && !isWord(m) && learningWhy(m) === 'no minimap' ? 'No minimap in view' : 'Learning the stream')
    return word(m.phase === 'dead' ? 'Streamer is down' : 'Watching the stream')
  }

  const pushStatus = () => {
    if (!started) return
    const s = status()
    const key = `${s.taskId}:${s.word}`
    if (key === lastStatus) return
    lastStatus = key
    o.send(o.statusChannel, s)
  }

  // The last minute read from a tab, to the trace file, with why: a death that switched, or you leaving the stream yourself.
  const trace = (tab: Tab | undefined, why: string) => {
    if (!o.traceFile || !tab || !tab.trail.length) return
    const b64 = (x: Uint8Array) => Buffer.from(x).toString('base64')
    const line = JSON.stringify({
      at: new Date().toISOString(),
      why,
      site: tab.seen.site,
      category: tab.seen.category,
      samples: tab.trail.map((t) => ({ at: t.at, ad: t.ad, seen: t.seen, grid: t.grid && { c: b64(t.grid.chroma), l: b64(t.grid.luma), t: b64(t.grid.lit) } })),
    })
    const file = o.traceFile
    void (async () => {
      try {
        const size = await stat(file).then((x) => x.size, () => 0)
        if (size > TRACE_MAX) await rename(file, `${file}.old`)
        await appendFile(file, line + '\n')
      } catch (err) {
        log.warn('[stream]', `no trace: ${err instanceof Error ? err.message : String(err)}`)
      }
    })()
  }

  const fire = async (tick: { seen: string }, a: StreamArm, site: string, tabId: string, game: StreamGame) => {
    if (firing) return
    firing = true
    try {
      // Kept fresh by the League rule's poll (leaguewatch.ts), so a death never waits on the check.
      // Only a League death could be your own match's; a GTA stream's WASTED never is.
      const own = game === 'league' ? (ownLeagueMatchNow() ?? (await ownLeagueMatch())) : false
      const step = deathStep(engine.state, engine.deviceId, { ownMatch: own, sinceFireMs: fired ? Date.now() - fired.at : Infinity, game })
      log.info('[stream]', `death on ${site}: ${tick.seen}; ${step.why}`)
      if (!step.act) return
      o.auto.at = Date.now()
      fired = { at: o.auto.at, taskId: a.taskId as Id, tab: tabId, why: 'death' }
      engine.dispatch(step.act, { cause: 'stream', via: `Streamer died on ${site} (rule: ${a.cue})`, detail: tick.seen })
      // Muted only when the switch took you off this stream (not onto another task that watches it).
      const tab = tabs.get(tabId)
      const now = arm()
      const still = now.on && pickTab(tabList(), now.title ?? '', Date.now())?.tab === tabId
      if (tab && mutes() && !still) {
        tab.mute = Date.now()
        tab.mutedFor = a.taskId as Id
      }
      o.say({ phase: 'done', text: `Streamer died: on ${o.title(onDeskId(engine.state))}` })
      trace(tab, `death: ${tick.seen}`)
    } catch (err) {
      log.warn('[stream]', `death not acted on: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      firing = false
      pushStatus()
    }
  }

  const onStream = (raw: unknown): StreamReply => {
    if (!started) return OFF
    const p = streamPostOf(raw)
    if (!p) return OFF
    const now = Date.now()
    heard = true
    const prev = tabs.get(p.tab)
    const game = gameOf(p.category, p.title)
    const tab: Tab = prev ?? { seen: null as unknown as TabSeen, plays: false, live: false, held: false, memory: null, grid: null, tick: null, mute: null, mutedFor: null, told: null, again: { of: 0, n: 0 }, blocked: null, trail: [], focusSeen: null, ad: null, openAfterAd: null, adTried: null }
    // Another game on the same tab (the streamer switched): its detector learns the picture afresh.
    if (prev && prev.seen.game !== game) prev.memory = null
    // Another load of the page, or another channel in it: its ad, a pre-roll included, is a break of its own.
    const anew = !!prev && prev.seen.eyeId !== p.eyeId
    const lost = anew && p.eye < BELL_EYE && prev.held && !p.held && prev.seen.site === p.site
    if (prev?.ad && (anew || pageOf(prev.seen.title) !== pageOf(p.title))) prev.ad = null
    tab.seen = { tab: p.tab, site: p.site, title: p.title, category: p.category, game, visible: p.visible, active: p.active, area: p.area, tainted: p.kind === 'tainted', eye: p.eye, eyeId: p.eyeId, at: now }
    // By its own word where it has one; an eye from before that says only how big the video is that it could read.
    tab.plays = p.plays !== undefined ? p.plays !== null : p.area > 0 || p.kind === 'tainted' || p.ad
    tab.live = p.live
    tab.held = p.held
    tabs.set(p.tab, tab)
    for (const [k, t] of tabs) if (now - t.seen.at > LEAGUE.forgetMs) tabs.delete(k)
    // Heard of for the first time, and playing already as the desk left the stream's task: to be quiet too, unless its sound has
    // changed since, which was Mayorly's doing or somebody's hand. What is played at work is no stream that was left: a video
    // begun since is none, and where an older eye cannot say since when, only a Mayorly just started asks for it at all.
    if (!prev && !p.held && (tab.plays || tab.live) && leftTask && mutes() && (!leftTask.only || leftTask.only === p.site)) {
      const starting = leftTask.at - startedAt < MUTE_WAITS.older
      const played = p.live || (typeof p.plays === 'number' ? p.plays <= leftTask.at : starting)
      const there = p.since === null ? starting && !leftTask.before && now - leftTask.at <= TAB_STALE_MS : played && now - leftTask.at <= LEFT_MS && p.since <= leftTask.at && (p.soundAt === null || p.soundAt < leftTask.at)
      if (there) {
        tab.mute = now
        tab.mutedFor = leftTask.id
      }
    }
    if (p.blocked && tab.blocked !== p.eyeId) {
      tab.blocked = p.eyeId
      log.info('[stream]', `${p.site} stays silent until its page is clicked: the browser gives no sound to one nobody has touched`)
      o.say({ phase: 'done', text: `${SITE_NAME[p.site]} is silent until you click its page once` })
    }
    // Told to be quiet, and gone before it was: what was on its way to a page that is loaded anew is lost with it, so that one is
    // told. And so is one that was quiet before it was loaded anew, where its eye is from before the bell and keeps no note of it.
    if ((anew && tab.told?.quiet && !p.held) || lost) {
      tab.told = null
      tab.mute = now
    }
    // What the page did with it, by its own word: a mute that did nothing looked no different in the log from one that worked.
    if (tab.told) {
      const { quiet, at, moved } = tab.told
      const so = (p.silent ?? p.held) === quiet
      if (so || now - at >= 500) {
        tab.told = null
        // An eye older than the bell says only that it is so by now.
        const by = so && p.soundAt !== null && p.soundAt >= moved ? p.soundAt : null
        const took = `${by === null ? 'by ' : ''}${(Math.round(((by ?? now) - moved) / 10) / 100).toFixed(2)} s after the switch`
        if (so) log.info('[stream]', `${p.site} is ${quiet ? 'quiet' : 'heard again'}, ${took}`)
        else if (p.silent === null && p.eye >= BELL_EYE) log.info('[stream]', `nothing plays on ${p.site} just now: ${quiet ? 'quiet as it does' : 'heard as it does'}`)
        // One older than that says only whether it holds a mute, and holds none of what was silent before.
        else if (p.silent === null && quiet) log.info('[stream]', `${p.site} holds no mute, ${took}: silent already, or nothing plays there (the extension in that page is older than this Mayorly)`)
        else log.warn('[stream]', `${p.site} did NOT ${quiet ? 'go quiet' : 'get its sound back'}, ${took}`)
      }
    }
    // An eye from before the bell says only whether it holds a mute. Where it holds none, with nothing on its way to it, there is
    // none of Mayorly's: they gave it its sound, or had it silent themselves. But in an ad its player may have made it let go.
    if (p.eye < BELL_EYE && !p.held && !p.ad && !tab.ad?.on && tab.mute === null && !tab.told) tab.mutedFor = null

    // A live stream page brought to the front just now: onto the task that watches streams.
    // A page not live yet (YouTube still loading its badge) keeps its moment open for the next post in the 10 s.
    if (p.focusAt !== null && p.focusAt !== tab.focusSeen && (p.live || now - p.focusAt >= 10_000)) {
      tab.focusSeen = p.focusAt
      // It was under a window of Mayorly's own that closed: Option+Q with the stream in front put the desk straight back on it.
      const since = p.focusAt - (o.gaveBack?.() ?? -Infinity)
      const ours = since > -300 && since < (p.eye < BELL_EYE ? KEYS_BACK.older : KEYS_BACK.bell)
      if (now - p.focusAt < 10_000 && !ours) {
        const step = openStep(engine.state, engine.deviceId, { title: p.title, live: p.live }, { sinceFireMs: fired ? now - fired.at : Infinity, leagueHeld: o.leagueHeld() })
        // An ad on it now: the desk waits the ad out where it is (muted, with streamMute), and goes
        // onto the stream's task once the ad is over, rather than onto it and straight back off.
        const waitAd = !!step.act && p.ad
        const stay = o.title(onDeskId(engine.state))
        if (step.act || step.why !== 'not a live stream') log.info('[stream]', `brought to the front on ${p.site}: ${waitAd ? `an ad is showing, staying on ${stay} until it is over` : `${step.why}${step.to ? `, on ${step.to}` : ''}`}`)
        if (waitAd) {
          tab.openAfterAd = { at: now, toId: step.toId ?? null }
          if (mutes() && step.toId) {
            tab.mute = now
            tab.mutedFor = step.toId
          }
          o.say({ phase: 'done', text: `${SITE_NAME[p.site]} ad: staying on ${stay}` })
        } else if (step.act) {
          o.auto.at = now
          // Bringing a stream to the front is yours: the arrival counts as by hand.
          opening = true
          try {
            engine.act(step.act, { cause: 'stream', via: `Brought ${SITE_NAME[p.site]} to the front`, detail: step.to ? `the task that watches streams: ${step.to}` : undefined })
          } finally {
            opening = false
          }
          o.say({ phase: 'done', text: `${SITE_NAME[p.site]}: on ${o.title(onDeskId(engine.state))}` })
        }
      }
    }

    // An ad break that switched you away keeps its mute until it ends, unless you came back yourself.
    const adHolds = () => !!tab.ad?.on && tab.ad.switched && mutes() && !(arrived?.byHand && arrived.taskId === onDeskId(engine.state))

    // Whether the desk is where this tab is to be heard: on the task it was muted for, or on another that watches streams and
    // would watch this one. A mute that Mayorly knows nothing of is its own from before it was started anew: any will do.
    const isBack = () => {
      const on = onDeskId(engine.state)
      if (tab.mutedFor !== null && on === tab.mutedFor) return true
      // Television is nobody's stream: heard on any couch item but one that watches them.
      if (p.site === 'youtubetv') return engine.state.leisure.some((l) => l.id === on && !isWatched(l))
      const task = streamTask(engine.state)
      return !!task && (tab.mutedFor === null || tabOf(task.title, now) === p.tab)
    }
    // The desk left this tab: mute it now, if muting is on. Once it is back, or the rule or muting is off, say unmute; a tab
    // armed again needs no mute, and one that the desk is back on before it ever heard of the mute gets none.
    const answer = (r: StreamReply): StreamReply => {
      const back = !adHolds() && isBack()
      if (tab.mute !== null && now - tab.mute > (p.eye < BELL_EYE ? MUTE_WAITS.older : MUTE_WAITS.bell)) tab.mute = null
      // Given its sound by the person's own hand since the desk left, before it had heard of that: theirs.
      if (tab.mute !== null && p.byHand !== null && p.byHand > tab.mute && p.silent === false && !p.held) {
        tab.mute = null
        tab.mutedFor = null
      }
      if (tab.again.of !== movedAt) tab.again = { of: movedAt, n: 0 }
      // Loaded anew in the middle of it: still to be quiet, and heard all the same. And an eye from before the bell lets go of its
      // mute as an ad sets the player's sound anew, which it takes for the person's hand: told again while the ad shows.
      const loud = p.held ? p.silent === false : p.silent === null && p.eye < BELL_EYE && p.ad && tab.mutedFor !== null
      const again = loud && !tab.told && tab.again.n < 2 && mutes()
      if ((tab.mute !== null || again) && !r.armed && !back) {
        // 1.18.0 takes its mute for the person's where they pressed a key in the page a moment before, as Option+Q is, and the
        // stream stayed silent as they came back: a second later there is no such key any more.
        const wait = p.eye === BELL_EYE && p.plays === undefined && tab.mute !== null ? HAND_MS - (now - tab.mute) : 0
        if (wait > 0) {
          ringIn(wait + 10)
          return r
        }
        if (tab.mute === null) tab.again.n++
        const left = tab.mute === null ? 0 : now - tab.mute
        tab.mute = null
        tab.told = { quiet: true, at: now, moved: movedAt }
        log.info('[stream]', `muting ${p.site}`)
        return { ...r, mute: true, left }
      }
      const late = tab.mute !== null && !p.held
      tab.mute = null
      // Given back in vain, or not before a click: it is not said for ever.
      const holds = tab.mutedFor !== null || (p.held && !p.blocked && tab.again.n < 6)
      if (holds && !adHolds() && (r.armed || back || !mutes())) {
        if (tab.mutedFor === null) tab.again.n++
        tab.mutedFor = null
        if (!late) {
          tab.told = { quiet: false, at: now, moved: movedAt }
          log.info('[stream]', `unmuting ${p.site}`)
        }
        return { ...r, mute: false }
      }
      return r
    }
    // An eye without the bell, on a stream's task whose picture is not read. Asked so, it unmutes: not one that is another task's.
    const idle = (): StreamReply => (p.eye < BELL_EYE && p.kind !== 'tainted' && mutes() && !adHolds() && streamTask(engine.state) && (tab.mutedFor === null || isBack()) ? NEAR : OFF)
    // Television: muted and heard again, above, and nothing else.
    if (p.site === 'youtubetv') return answer(OFF)
    // An ad on the stream being watched: Alt+Q, and the stream muted on the way out (through
    // leftStream, with streamMute). From the break's first moment, or from the desk's arrival on the
    // stream's task while it still shows (a pre-roll, a break you came back to): the founder never
    // wants an ad on the stream's time. Once per break: back on the stream yourself after it switched
    // you is yours. Every break is a line in the log, with what it did and why.
    // A page nobody sees speaks once a minute: no word from it for that long is no break that ended.
    if (tab.ad && !p.visible && now - tab.ad.lastAt <= MUTE_WAITS.older) tab.ad = { ...tab.ad, lastAt: now }
    const brk = adWatch(tab.ad, { ad: p.ad }, now)
    tab.ad = brk.memory
    // And asked meanwhile, or its end would be known a minute or two late.
    if (tab.ad.on && !p.visible && p.eye >= BELL_EYE) ringIn(p.ad ? 5_000 : AD.endMs + 200)
    const by = p.adBy ? ` (${p.adBy})` : ''
    // A break that switched you away goes on: the desk brought back to the task it switched you off,
    // by something other than you (an AI prompt's swap-back), is switched off it again while the ad shows.
    const back =
      !brk.started &&
      p.ad &&
      tab.ad.on &&
      tab.ad.switched &&
      fired?.why === 'ad' &&
      fired.tab === p.tab &&
      !!arrived &&
      !arrived.byHand &&
      arrived.taskId === fired.taskId &&
      arrived.taskId === onDeskId(engine.state) &&
      now - arrived.at < 15_000
    const tryKey = `${tab.ad.since}:${onDeskId(engine.state)}`
    if (p.ad && tab.ad.on && (back || (!tab.ad.switched && tab.adTried !== tryKey))) {
      const aa = adArm(engine.state, engine.deviceId)
      const watched = aa.on && pickTab(tabList(), aa.title ?? '', now, { ads: true })?.tab === p.tab
      if (back && !watched) arrived = null
      if (watched) {
        const step = adStep(engine.state, engine.deviceId, { sinceFireMs: fired ? now - fired.at : Infinity, again: back })
        if (back && step.act) arrived = null
        // Tried once for this break on this task; a switch held back a moment ago is tried again.
        if (step.why !== 'switched a moment ago') tab.adTried = tryKey
        log.info('[stream]', `ad ${back ? 'still ' : ''}on ${p.site}${by}: ${step.why}`)
        if (step.act) {
          o.auto.at = now
          fired = { at: now, taskId: aa.taskId as Id, tab: p.tab, why: 'ad' }
          tab.ad.switched = true
          engine.dispatch(step.act, { cause: 'stream', via: `Ad break on ${SITE_NAME[p.site]}`, detail: p.adBy ? `seen by its ${p.adBy === 'words' ? "banner's words" : p.adBy}` : undefined })
          if (mutes() && onDeskId(engine.state) !== aa.taskId) {
            tab.mute = now
            tab.mutedFor = aa.taskId as Id
          }
          o.say({ phase: 'done', text: `${SITE_NAME[p.site]} ad: on ${o.title(onDeskId(engine.state))}` })
        }
      } else if (brk.started) log.info('[stream]', `ad on ${p.site}${by}: not switched, ${aa.on ? 'another stream is the one watched' : aa.why}`)
    }
    if (brk.ended) {
      const wait = tab.openAfterAd
      tab.openAfterAd = null
      tab.adTried = null
      if (wait && now - wait.at < AD.openWaitMs && p.visible) {
        // Brought to the front during the ad, and still showing: onto the stream's task now.
        const step = openStep(engine.state, engine.deviceId, { title: p.title, live: true }, { sinceFireMs: Infinity, leagueHeld: o.leagueHeld() })
        log.info('[stream]', `ad over on ${p.site}: ${step.act ? `on ${step.to}` : step.why}`)
        if (step.act) {
          o.auto.at = now
          opening = true
          try {
            engine.act(step.act, { cause: 'stream', via: `${SITE_NAME[p.site]} ad over`, detail: step.to ? `the task that watches streams: ${step.to}` : undefined })
          } finally {
            opening = false
          }
          o.say({ phase: 'done', text: `${SITE_NAME[p.site]} ad over: on ${o.title(onDeskId(engine.state))}` })
        }
      } else {
        log.info('[stream]', `ad over on ${p.site}`)
        const left = brk.memory.switched && fired?.why === 'ad' && fired.tab === p.tab ? fired.taskId : null
        if (left && onDeskId(engine.state) !== left) o.say({ phase: 'done', text: `${SITE_NAME[p.site]}: the ad break is over` })
      }
    }

    // While a break that switched you away holds its mute, the eye is not read (an ad has nothing
    // to read) and so not told to unmute, which being read again would.
    const armedOr = (r: StreamReply) => (adHolds() ? OFF : r)

    const a = arm()
    noteArm(a, now)
    if (!a.on) {
      pushStatus()
      return answer(idle())
    }
    if (p.kind === 'tainted') {
      if (!tainted.has(p.site)) log.info('[stream]', `${p.site}: the page will not let its video be read`)
      tainted.add(p.site)
      pushStatus()
      return answer(OFF)
    }
    const pick = pickTab(tabList(), a.title ?? '', now)
    if (!pick || pick.tab !== p.tab) {
      pushStatus()
      return answer(idle())
    }
    if (p.cost !== null && (lastCost === 0 || now - lastCost > 10 * 60_000)) {
      lastCost = now
      log.info('[stream]', `cost: ${p.cost} ms a frame in Chrome on ${p.site}`)
    }
    // Twice a second; once a second if reading a frame costs the page more than 25 ms. A GTA
    // stream is read by its word, so the eye sends the middle of each frame too.
    const every = p.cost !== null && p.cost > 25 ? 1000 : 500
    const words = game === 'gta'
    const armed: StreamReply = words ? { armed: true, every, word: true } : { armed: true, every }
    if (words && p.eye < STREAM_EYE && !oldEye.has(p.tab)) {
      oldEye.add(p.tab)
      log.info('[stream]', `${p.site}: the Mayorly extension is older than this app and cannot read GTA's WASTED; reload it in chrome://extensions, then reload the stream`)
    }
    if (p.kind === 'hello' && !p.ad) {
      pushStatus()
      return answer(armedOr(armed))
    }
    if (words && p.eye < STREAM_EYE) {
      pushStatus()
      return answer(armedOr(armed))
    }
    const f = !words && p.grid ? leagueFeatures(p.grid, tab.grid, now) : null
    if (p.grid) tab.grid = p.grid
    const was = tab.memory?.phase ?? null
    const tick = words
      ? wordStep(isWord(tab.memory) ? tab.memory : null, wordSight(p.word), { ad: p.ad, every }, now)
      : leagueStep(isWord(tab.memory) ? null : tab.memory, f, { ad: p.ad }, now)
    tab.memory = tick.memory
    tab.tick = tick
    tab.trail.push({ at: now, seen: tick.seen, grid: p.grid, ad: p.ad })
    while (tab.trail.length && now - tab.trail[0].at > TRAIL_MS) tab.trail.shift()
    seen = { at: now, text: tick.seen, phase: tick.memory.phase, tab: p.tab }
    if (tick.event === 'learned') log.info('[stream]', `learned ${p.site}${p.category ? ` (${p.category})` : ''}: ${tick.seen}`)
    else if (tick.event === 'reset') log.info('[stream]', `another scene on ${p.site}: learning again`)
    else if (tick.event === 'respawn') log.info('[stream]', `back up: ${tick.seen}`)
    else if (tick.near && now - lastNear > 60_000) {
      lastNear = now
      log.info('[stream]', `near: ${tick.seen}`)
    }
    if (tick.event === 'death') void fire(tick, a, p.site, p.tab, words ? 'gta' : 'league')
    if (was !== tick.memory.phase) pushStatus()
    // A death switches at once when the own match check is fresh: the answer to this very frame
    // then carries the mute, not the armed reply that would cancel it. And it may have gone to another task that watches
    // streams, with another tab to it.
    const then = arm()
    return answer(then.on && pickTab(tabList(), then.title ?? '', now)?.tab === p.tab ? armedOr(armed) : OFF)
  }

  // Ground truth for tuning: you left a watched stream yourself (with what the detector saw just
  // then), or went back to it soon after a death switched you away (a death that was not one).
  // The desk left a stream task: every stream playing goes quiet, wherever its tab is, so nobody has
  // to visit the stream (which would bring it to the front and switch back) only to mute it.
  let lastState = engine.state
  const muteAll = (taskId: Id, only?: StreamSite) => {
    const now = Date.now()
    leftTask = { at: now, id: taskId, only }
    // Also one not heard from for a while: a page nobody sees speaks once a minute, and now that the bell rings for it. Not one
    // where nothing plays: what somebody starts there at work is theirs.
    const all = [...tabs.values()].filter((t) => (t.plays || t.live) && (!only || t.seen.site === only))
    for (const t of all) {
      t.mute = now
      t.mutedFor = taskId
    }
    const live = all.filter((t) => now - t.seen.at <= 65_000)
    if (live.length) log.info('[stream]', `left ${o.title(taskId)}: muting ${only ? SITE_NAME[only] : `${live.length} stream${live.length === 1 ? '' : 's'}`}`)
  }

  // From one task that watches streams to another with a stream of its own: the one that was left goes quiet.
  const handOver = (from: { id: Id; title: string }, to: { title: string }) => {
    const now = Date.now()
    const was = tabOf(from.title, now)
    const t = was !== null && was !== tabOf(to.title, now) ? tabs.get(was) : undefined
    if (!t) return
    t.mute = now
    t.mutedFor = from.id
    log.info('[stream]', `from one stream to another: muting ${SITE_NAME[t.seen.site]}`)
  }

  const onAction = (action: Action, changed: boolean) => {
    if (!changed) return
    const now = Date.now()
    const desk = onDeskId(engine.state)
    const before = lastState
    lastState = engine.state
    const gone = leftStream(before, engine.state)
    const couch = gone ? null : leftCouch(before, engine.state)
    if (desk !== onDeskId(before)) movedAt = now
    if (gone && mutes()) muteAll(gone)
    else if (couch && mutes()) muteAll(couch, 'youtubetv')
    else if (leftTask && (desk === leftTask.id || (!leftTask.only && streamTask(engine.state)))) leftTask = null
    const [from, to] = [streamTask(before), streamTask(engine.state)]
    if (from && to && from.id !== to.id && mutes()) handOver(from, to)
    ring()
    if (desk !== lastDesk) {
      const left = lastDesk
      lastDesk = desk
      // Asked of an AI agent is as good as picked here.
      const byHand = !firing && now - o.auto.at > 1500 && (askedNow(before, engine.state) || action.type === 'desk/switch' || action.type === 'desk/select' || action.type === 'desk/deploy' || (action.type === 'entry/capture' && !!action.start))
      arrived = { taskId: desk, at: now, byHand: byHand || opening }
      // A task you picked yourself drops a wait for an ad's end: you chose where to be.
      if (byHand) for (const t of tabs.values()) t.openAfterAd = null
      if (byHand && left && lastArm === `on:${left}` && seen && now - seen.at < 3000) {
        log.info('[stream]', `by hand: ${seen.text}`)
        trace(tabs.get(seen.tab), `by hand: ${seen.text}`)
      }
      if (byHand && fired && desk === fired.taskId && now - fired.at < 8000) log.info('[stream]', `undone: back on the stream ${((now - fired.at) / 1000).toFixed(1)} s after ${fired.why === 'ad' ? 'an ad' : 'a death'} switched`)
    }
    pushStatus()
  }

  return {
    onStream,
    bell: bell.ask,
    start() {
      if (started) return
      started = true
      movedAt = startedAt = Date.now()
      // Left just before Mayorly went, as for an update: a page that had not been told by then is told now.
      const left = leftLately(engine.state, movedAt, LEFT_MS)
      leftTask = left && { ...left, before: true }
      lastDesk = onDeskId(engine.state)
      lastState = engine.state
      offAction = engine.onAction(onAction)
      offState = engine.on(() => pushStatus())
      // Tabs go quiet without saying so; and a rule armed for a minute with nothing heard at all
      // most likely means the extension in Chrome is the one from before this update.
      timer = setInterval(() => {
        const a = arm()
        noteArm(a, Date.now())
        ring()
        if (a.on && !heard && !nudged && armedSince !== null && Date.now() - armedSince > 60_000) {
          nudged = true
          log.info('[stream]', 'armed a minute and no stream heard from')
          o.say({ phase: 'done', text: 'No stream seen. If one plays in Chrome, reload the Mayorly extension in chrome://extensions, then the stream page' })
        }
        pushStatus()
      }, 5000)
      pushStatus()
    },
    stop() {
      started = false
      if (timer) clearInterval(timer)
      if (ringing) clearTimeout(ringing.timer)
      ringing = null
      offAction?.()
      offState?.()
      bell.end()
    },
    grace(a: Action) {
      return graceStep(a, engine.state, fired, Date.now())
    },
    status,
  }
}
