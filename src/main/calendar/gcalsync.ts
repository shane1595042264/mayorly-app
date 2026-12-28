import { createHash } from 'node:crypto'
import { powerMonitor } from 'electron'
import type { Action, MayorlyState } from '@core/index'
import { outRefusal, type GoogleAccount, type PlanThere } from '../../shared/gcal'
import { goneEvent, hereOf, isHere, keptAs, notice, outEvent, ownOf, planOut, takeBack, writeOut, writerOf, type Answer, type GEvent, type Noticed, type OutOp, type Written } from '../../shared/gcalout'
import type { Engine } from '../engine'
import { pace as ownPace, type Pace } from '../pace'
import type { Feeds } from './feeds'
import { outApi, OutRefused, type OutApi } from './google'

// The plan in Google Calendar (docs/google-calendar.md): when to look, when to write and what to do when Google says no.
// What there is to write and what came back is worked out in shared/gcalout.ts.
//
// One pass reads what was changed there, does it here, and then writes what is left. It is made a few seconds after the
// plan changed and once a minute while somebody can be at the computer, never twice in thirty seconds, and only on the
// computer that was used last, once it has heard the account: one that has slept for a week would take the week's new
// events out of the calendar, and the next one would take that for a hand's.

const SECOND = 1_000
const MIN = 60 * SECOND
export const PLAN_PACE = {
  /** A burst of edits is one. */
  settle: 3 * SECOND,
  gap: 30 * SECOND,
  /** With the screen locked the plan goes on being written, for whoever looks at it on a phone, and seldom. */
  gapAway: 5 * MIN,
  every: MIN,
  everyStill: 5 * MIN,
  /** Google said no: so long, then twice that, and so on. */
  back: 30 * SECOND,
  backMost: 60 * MIN,
  launch: 15 * SECOND,
}
/** So often one event is tried that Google will not have. */
const TRIES = 3
/** So many are asked about one by one, of those that ought to be there and are not on the list. */
const ASKED_MOST = 50

/** What is kept of it, sealed in cal.bin with the sign-ins (feeds.ts). */
export interface PlanKept {
  /** The account it was turned on under. */
  account: string
  refresh: string
  /** The calendar; null until it is made, and after somebody removed it. */
  cal: string | null
  /** Whose Mayorly the calendar says that it is of. */
  whose: string
  /** The events of yours that stand there. */
  alive: string[]
  /** What was taken from there and is not written again yet, by the etag it had. */
  took: Record<string, string>
  at: number | null
  owner?: string | null
  /** Removed there: made again once, with the next change. */
  lost?: true
  remade?: true
  /** It turned itself off, and why. */
  off?: string
}

/** Acts that can change what is to stand there. The outside calendars and the clock are none. */
const TOUCHES = /^(?:schedule\/|calendar\/(?!external$|feed-)|sync\/|entry\/|settings\/(?:update|order|scope)$|trash\/)/

export interface PlanShell {
  engine: Pick<Engine, 'state' | 'dispatch' | 'onAction' | 'deviceId'>
  feeds: Pick<Feeds, 'plan' | 'keepPlan' | 'grantOf' | 'find'>
  /** Whose Mayorly this is: the account's address, or this computer where nobody is signed in. */
  who(): string
  /** This computer has heard the account a moment ago, or there is none. */
  inStep(): boolean
  /** Makes the plan anew at once. */
  replan(): void
  /** What came from Google was done here: undo has it. */
  did(acts: { action: Action; before: MayorlyState }[]): void
  say(text: string): void
  log(line: string): void
  changed(): void
  pace?: Pick<Pace, 'poll' | 'away' | 'still'>
  api?: OutApi
}

type Told = { ok: boolean; message: string }

export class PlanOut {
  private readonly api: OutApi
  private readonly pace: Pick<Pace, 'poll' | 'away' | 'still'>
  /** All there is in the calendar, as it was read and written since the launch; null until it was read. */
  private have: Map<string, GEvent> | null = null
  /** Google's word for how far that is. */
  private since: string | null = null
  private noticed: Noticed = new Map()
  private wrote: Written = new Map()
  /** How often each write was refused, by what it was to say: changed since, it is tried again. */
  private tries = new Map<string, number>()
  private error: GoogleAccount['error'] = null
  private fails = 0
  private lastAt = 0
  private until = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private timerAt = 0
  private settling: ReturnType<typeof setTimeout> | undefined
  private stop: (() => void) | null = null
  private running = false
  private more = false
  private waiting = false
  /** Another one each time it is turned on or off: a pass that was under way then has nothing more to say. */
  private turn = 0
  /** What the plan was as the calendar was found to be gone. */
  private goneAs: string | null = null

  constructor(private readonly shell: PlanShell) {
    this.api = shell.api ?? outApi()
    this.pace = shell.pace ?? ownPace
  }

  start() {
    this.shell.engine.onAction((action, changed) => {
      if (!changed || !this.on || !TOUCHES.test(action.type)) return
      clearTimeout(this.settling)
      this.settling = setTimeout(() => this.look(), PLAN_PACE.settle)
    })
    powerMonitor.on('resume', () => this.ask())
    if (this.on) setTimeout(() => this.on && this.begin(), PLAN_PACE.launch)
  }

  private get on(): boolean {
    const p = this.shell.feeds.plan
    return !!p && !p.off
  }

  /** How it stands, for the row of that account; undefined where it was never turned on there. */
  told(account: string): PlanThere | undefined {
    const p = this.shell.feeds.plan
    if (p?.account !== account) return undefined
    const { engine } = this.shell
    const by = writerOf(engine.state)
    const d = engine.state.desk.device
    return {
      on: !p.off, at: p.at, owner: p.owner ?? null,
      error: p.off ? { says: p.off, again: true, fix: null } : this.error,
      waits: p.off || by === null || by === engine.deviceId ? null : d?.id === by ? d.name : 'another computer',
    }
  }

  // ---- On and off ----

  async turnOn(account: string): Promise<Told> {
    const { feeds } = this.shell
    const g = feeds.grantOf(account)
    if (!g) return { ok: false, message: 'That account is no longer here.' }
    const had = feeds.plan
    if (had && !had.off && had.account !== account) return { ok: false, message: `Your plan goes to ${feeds.grantOf(had.account)?.email || 'another account'}. Turn that off first.` }
    if (this.waiting) return { ok: false, message: 'Google is waiting for you in the browser.' }
    this.waiting = true
    try {
      const { refresh } = await this.api.connect(g.email)
      this.end()
      const was = had?.account === account ? had : null
      feeds.keepPlan({ account, refresh, cal: was?.cal ?? null, whose: was?.whose ?? '', alive: was?.alive ?? [], took: was?.took ?? {}, at: was?.at ?? null })
      // They are at this computer, whichever one the desk was used on last.
      await this.pass(true)
      this.begin()
      if (this.error) return { ok: false, message: this.error.says }
      return { ok: true, message: feeds.plan?.cal ? 'Your plan is in Google Calendar, in the calendar Mayorly.' : 'It goes there as soon as this computer has heard your account.' }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) }
    } finally {
      this.waiting = false
      this.shell.changed()
    }
  }

  /** Off, with the calendar left there as it is, or deleted. The reading goes on: Google knows one yes for both, so nothing is given back there until the account goes. */
  async turnOff(del: boolean): Promise<Told> {
    const p = this.shell.feeds.plan
    if (!p) return { ok: true, message: '' }
    if (del && p.cal) {
      // Nothing is written into it while it goes.
      this.turn++
      try {
        await this.api.drop(p, p.cal)
      } catch (err) {
        if (!(err instanceof OutRefused && err.no.kind === 'gone')) {
          this.shell.changed()
          this.ask()
          return { ok: false, message: `The calendar is still there. ${err instanceof OutRefused ? err.no.why.says : 'Google could not be reached.'}` }
        }
      }
    }
    this.end()
    this.shell.feeds.keepPlan(null)
    this.shell.log(`off, the calendar ${del ? 'deleted' : 'kept'}`)
    this.shell.changed()
    return { ok: true, message: del ? 'Off, and the calendar Mayorly is deleted.' : 'Off. The calendar Mayorly stays there as it is.' }
  }

  /** The account it is under goes: Google forgets both yeses, and the calendar stays. */
  async dropped(account: string): Promise<void> {
    const p = this.shell.feeds.plan
    if (p?.account !== account) return
    this.end()
    this.shell.feeds.keepPlan(null)
    await this.api.revoke(p)
  }

  /** Asked for by hand, as after Google's page was put right. */
  async retry(): Promise<Told> {
    this.until = 0
    this.fails = 0
    this.tries.clear()
    await this.pass()
    return { ok: !this.error, message: this.error?.says ?? '' }
  }

  private begin() {
    this.stop ??= this.pace.poll(() => this.ask(), () => (this.pace.away() ? null : this.pace.still() ? PLAN_PACE.everyStill : PLAN_PACE.every))
  }

  private end() {
    this.turn++
    this.stop?.()
    this.stop = null
    clearTimeout(this.timer)
    clearTimeout(this.settling)
    this.timer = undefined
    this.forget()
    this.error = null
    this.fails = this.until = this.lastAt = 0
    this.goneAs = null
  }

  private forget() {
    this.have = null
    this.since = null
    for (const m of [this.noticed, this.wrote, this.tries]) m.clear()
  }

  // ---- When ----

  /** The plan or an event changed: whether that is anything to Google is worked out here, and asked of nobody. */
  private look() {
    const { engine, feeds } = this.shell
    if (!this.on || !this.mine()) return
    if (!this.have || !feeds.plan?.cal) return this.ask()
    const now = Date.now()
    notice(planOut(engine.state, now), this.have, this.noticed, now)
    if (this.left().length) this.ask()
  }

  private mine(): boolean {
    const by = writerOf(this.shell.engine.state)
    return by === null || by === this.shell.engine.deviceId
  }

  /** A pass as soon as there may be one. */
  private ask() {
    if (!this.on) return
    const at = Math.max(this.lastAt + (this.pace.away() ? PLAN_PACE.gapAway : PLAN_PACE.gap), this.until)
    if (this.timer && this.timerAt <= at) return
    clearTimeout(this.timer)
    this.timerAt = at
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.pass()
    }, Math.max(0, at - Date.now()))
  }

  /** There and back once. `here`: whoever turned it on is at this computer. */
  async pass(here = false): Promise<void> {
    if (!this.on || Date.now() < this.until) return
    if (this.running) {
      this.more = true
      return
    }
    if ((!here && !this.mine()) || !this.shell.inStep()) return
    this.running = true
    const turn = this.turn
    try {
      if ((await this.go(turn)) && turn === this.turn) {
        this.error = null
        this.fails = 0
      }
    } catch (err) {
      if (turn === this.turn) this.refused(err)
    } finally {
      this.running = false
      this.lastAt = turn === this.turn ? Date.now() : 0
      this.shell.changed()
      if (this.more) {
        this.more = false
        this.ask()
      }
    }
  }

  // ---- What ----

  /** What is left to write, but what Google will not have. */
  private left(): OutOp[] {
    const took = new Map(Object.entries(this.shell.feeds.plan?.took ?? {}))
    return writeOut(this.shell.engine.state, { have: this.have!, took }, this.wrote, Date.now()).filter((o) => (this.tries.get(tryOf(o)) ?? 0) < TRIES)
  }

  /** True once it is the same here and there; false where it was turned off meanwhile, or there is no calendar to write into. */
  private async go(turn: number): Promise<boolean> {
    const { engine, feeds, log } = this.shell
    const plan = structuredClone(feeds.plan!)
    const off = () => turn !== this.turn
    // When it was the same last is no reason to write a file each minute.
    const save = () => {
      if (JSON.stringify({ ...plan, at: null }) !== JSON.stringify({ ...feeds.plan, at: null })) feeds.keepPlan(structuredClone(plan))
      else feeds.plan!.at = plan.at
    }

    const whose = createHash('sha256').update(`mayorly ${this.shell.who()}`).digest('hex').slice(0, 12)
    if (!plan.cal) {
      if (plan.lost && (plan.remade || this.goneAs === signOf(engine.state))) return false
      // Another computer of theirs may have made it already.
      const found = await feeds.find(plan.account, whose)
      if (off()) return false
      plan.cal = found ?? await this.api.make(plan, whose)
      plan.whose = whose
      if (plan.lost) plan.remade = true
      delete plan.lost
      if (off()) {
        // Turned off while Google made it: nobody asked for that calendar any more.
        if (!found) await this.api.drop(plan, plan.cal).catch(() => {})
        return false
      }
      save()
      log(found ? 'the calendar another computer made' : 'made the calendar')
    } else if (plan.whose !== whose) {
      await this.api.tell(plan, plan.cal, whose)
      plan.whose = whose
    }
    const cal = plan.cal

    const read = await this.api.changes(plan, cal, this.have ? this.since : null)
    if (off()) return false
    const have = read.full || !this.have ? new Map<string, GEvent>() : this.have
    for (const e of read.events) have.set(e.id, e)
    if (read.full) {
      // Deleted so long ago that the list no longer says so, or moved to where it does not reach.
      const lost = plan.alive.filter((id) => !have.has(id) && (hereOf(engine.state, id)?.end ?? 0) > Date.now()).slice(0, ASKED_MOST)
      for (const id of lost) {
        have.set(id, await this.api.one(plan, cal, id) ?? goneEvent(id, Date.now()))
        if (off()) return false
      }
    }
    this.have = have
    this.since = read.next

    const took = new Map(Object.entries(plan.took))
    const now = Date.now()
    notice(planOut(engine.state, now), have, this.noticed, now)
    const back = takeBack(engine.state, { have, alive: new Set(plan.alive), took, noticed: this.noticed }, now)
    const acts = back.actions.map((action) => {
      const before = engine.state
      engine.dispatch(action, { cause: 'sync', via: 'Changed in Google Calendar' })
      return { action, before }
    })
    for (const id of back.took) if (ownOf(id) || isHere(engine.state, id)) took.set(id, have.get(id)!.etag)
    if (acts.length) {
      log(`from Google: ${back.moved} changed, ${back.made} new, ${back.deleted} deleted`)
      this.shell.did(acts)
      this.shell.replan()
    }
    if (back.spared) {
      log(`${back.spared} events gone at once: written again`)
      this.shell.say(`${back.spared} events vanished from Google Calendar at once. They stay here and are written there again`)
    }

    const settle = () => {
      plan.took = Object.fromEntries([...took].filter(([id, etag]) => ((g) => g && !g.gone && g.etag === etag)(have.get(id))))
      plan.alive = [...have.values()].filter((g) => !g.gone && !g.of && hereOf(engine.state, g.id)).map((g) => g.id).sort()
    }
    settle()
    save()
    let wrote = 0
    try {
      // What one round finds to be otherwise there, a name taken or an event gone, the next one writes the other way.
      for (let round = 0; round < 3; round++) {
        const ops = this.left()
        if (!ops.length) break
        const answers = await this.api.write(plan, cal, ops)
        if (off()) return false
        const heard = this.heard(ops, answers, took, plan)
        wrote += heard.wrote
        if (heard.no) throw heard.no
        if (!heard.again) break
      }
      plan.at = Date.now()
    } finally {
      if (!off()) {
        settle()
        save()
        if (wrote) log(`wrote ${wrote}`)
      }
    }
    return true
  }

  /** What Google said to each. `again`: another round has something to do. `no`: it goes on later. */
  private heard(ops: OutOp[], answers: (Answer | null)[], took: Map<string, string>, plan: PlanKept): { wrote: number; again: boolean; no: Error | null } {
    const have = this.have!
    const out = { wrote: 0, again: false, no: null as Error | null }
    const once = (o: OutOp) => this.tries.set(tryOf(o), (this.tries.get(tryOf(o)) ?? 0) + 1)
    ops.forEach((o, i) => {
      const a = answers[i]
      if (!a) {
        out.no ??= new OutRefused({ kind: 'other', why: { says: 'Google took part of it. The rest follows.', again: false, fix: null } })
        return
      }
      const was = have.get(o.id)
      const isGone = a.status === 404 || a.status === 410
      if (o.do === 'delete' && (a.status < 300 || isGone)) {
        have.set(o.id, { ...(was ?? goneEvent(o.id, Date.now())), gone: true })
        out.wrote++
        return
      }
      const e = a.status < 300 ? outEvent(a.body) : null
      if (e && o.do !== 'delete') {
        have.set(o.id, e)
        this.wrote.set(o.id, { say: o.say, etag: e.etag })
        this.tries.delete(tryOf(o))
        // Google keeps some words in a way of its own. That is nobody's change.
        if (keptAs(e, o.say)) took.delete(o.id)
        else took.set(o.id, e.etag)
        if (e.by) plan.owner = e.by === this.shell.feeds.grantOf(plan.account)?.email ? null : e.by
        out.wrote++
        return
      }
      // There under that name already: written by another computer, or deleted once.
      if (o.do === 'insert' && a.status === 409) have.set(o.id, goneEvent(o.id, 0))
      else if (o.do === 'patch' && isGone) have.delete(o.id)
      // Somebody changed it there since it was read: the next look has that.
      else if (a.status === 412) {
        this.more = true
        return
      } else {
        const no = new OutRefused(outRefusal(a.status, a.body))
        // Google's own trouble goes by; what it says of this very event stands.
        if (no.no.kind !== 'other' || a.status >= 500) out.no = no
        else {
          once(o)
          this.shell.log(`${o.do} refused with ${a.status}`)
        }
        return
      }
      once(o)
      out.again = true
    })
    return out
  }

  private refused(err: unknown) {
    const { engine, feeds, log } = this.shell
    const no = err instanceof OutRefused ? err.no : { kind: 'other' as const, why: { says: 'Google cannot be reached. Your plan goes there as soon as it can.', again: false, fix: null } }
    log(`${no.kind}: ${err instanceof OutRefused ? no.why.says : err instanceof Error ? err.message : String(err)}`)
    const p = feeds.plan!
    if (no.kind === 'again') {
      this.end()
      feeds.keepPlan({ ...p, off: no.why.says })
      return
    }
    if (no.kind === 'gone') {
      this.forget()
      this.goneAs = signOf(engine.state)
      const says = p.remade ? 'The calendar Mayorly was removed in Google a second time, so your plan no longer goes there. Turn it off and on to begin again.' : 'The calendar Mayorly was removed in Google. It is made again with the next change to your plan.'
      feeds.keepPlan({ ...p, cal: null, lost: true, alive: [], took: {} })
      this.error = { says, again: false, fix: null }
      return
    }
    this.fails++
    this.until = Date.now() + Math.min(PLAN_PACE.backMost, PLAN_PACE.back * 2 ** (this.fails - 1)) * (0.8 + Math.random() * 0.4)
    this.error = no.why
    this.ask()
  }
}

/** The whole plan in one word, to tell whether it changed. */
const signOf = (s: MayorlyState): string => planOut(s, Date.now()).map((x) => [x.gid, x.start, x.end, x.title].join()).join()
const tryOf = (o: OutOp): string => `${o.do === 'delete' ? 'delete' : o.say} ${o.id}`
