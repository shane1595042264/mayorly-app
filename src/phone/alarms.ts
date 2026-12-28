import { awaySince, brief, ownTimers, ringsOf, timersOf, unheld, type MayorlyState, type Ring } from '../core/index'
import { EYE, eyeBreaks, eyeRun } from '../shared/eyes'
import { ahead, type EndAct } from './endings'

// What a phone will ring while it sits locked, worked out ahead: the same reducer is run forward from now, tick by
// tick at each block's end, the way the desk will really go (auto-start, rests, rounds, a sitting that ends), and
// each ending becomes a local notification with its chime. The eye breaks in between (eyes.ts) are two more each:
// look away, look back. A desk that runs on another computer rings there, not here, unless that computer is closed
// or locked with its timer left going: then nothing rings there, and this phone, once it has heard, does. Pure:
// notify.ts sets them on the phone, and the server works them out for what Siri was asked with the phone locked.

/** A notification as @capacitor/local-notifications takes it, which the server does not have. */
export interface Alarm {
  id: number
  title: string
  body: string
  schedule: { at: Date; allowWhileIdle: boolean }
  sound: string
  interruptionLevel: 'timeSensitive'
  threadIdentifier?: string
  /** Whether it shows with Mayorly in front. */
  foreground?: boolean
  /** The buttons it has, and what it is about (rings.ts). */
  actionTypeId?: string
  extra?: { kind: Ring['kind'] | `${typeof END}${string}`; of: string | null; when: number }
}

/** What the kind of a block's end begins with, its buttons behind it (`end.rest.more`), which is its category to iOS as well: buttons belong to a category there, never to one notification. */
export const END = 'end.'
/** What a block was on, as a sentence of its own. */
function nameOf(s: MayorlyState, id: string): string {
  const name = brief((s.entries.find((e) => e.id === id) ?? s.leisure.find((x) => x.id === id))?.title.trim() ?? '', 60)
  return /[.!?\u2026\u3002]$/.test(name) ? name : `${name}.`
}
/** Said by the last one where the rings run out with the desk still going. */
const GO_ON = ' Open Mayorly to go on ringing.'
const EYES_ON = ' Open Mayorly for the ones after this.'
/** The words without that: which one is the last is another one at every look, and no news (server/src/pocket.ts). */
export const saidPlain = (body: string): string => body.replace(GO_ON, '').replace(EYES_ON, '')

export const IDS = Array.from({ length: 12 }, (_, i) => 1001 + i)
/** iOS keeps 64 notifications waiting for an app: 12 block ends, 20 breaks of two and 12 reminders. */
const EYES_MAX = 20
export const EYE_IDS = Array.from({ length: EYES_MAX * 2 }, (_, i) => 1101 + i)
/** What is left of the 64 is for reminders, the soonest first; the next ones are set as Mayorly is opened again. */
export const RING_IDS = Array.from({ length: 12 }, (_, i) => 1201 + i)
const RINGS_AHEAD_MS = 14 * 86_400_000

/** One that rings again until it is answered would take the room of the ones after it: only the two that come first do so here, and the next as Mayorly is opened again. */
function roomFor(rings: Ring[]): Ring[] {
  const again = new Set<string>()
  const of = (r: Ring) => `${r.of}:${r.first ?? r.at}`
  for (const r of rings) if (r.first && again.size < 2) again.add(of(r))
  return rings.filter((r) => !r.first || again.has(of(r))).slice(0, RING_IDS.length)
}

/** The reminders to come (core/reminders.ts), on every device alike: what a computer asleep would say late rings here on time. */
export const ringAlarms = (s: MayorlyState, now: number): Alarm[] =>
  roomFor(ringsOf(s, now, now + RINGS_AHEAD_MS)).map((r, i) => ({
    id: RING_IDS[i], title: r.title, body: r.says, schedule: { at: new Date(r.at), allowWhileIdle: true },
    // No chime of its own in the app yet: iOS plays its own.
    sound: 'ring.wav', interruptionLevel: 'timeSensitive', threadIdentifier: 'reminders',
    ...(r.of && (r.kind === 'remind' || r.kind === 'due' || r.kind === 'plan') ? { actionTypeId: 'task' } : {}),
    extra: { kind: r.kind, of: r.of, when: r.when },
  }))
/** Such a block is planned again this long after, while Mayorly is in front or as it comes there. */
const RENEW_MS = 30 * 60_000

/** What this phone has worked out of its desk: it stands until the desk's course changes. */
export interface Plan {
  key: string
  at: number
  /** It runs into a block with no end of its own, so it is looked at again. */
  open: boolean
  /** The eye breaks, in the order of their ids: those to come, and one that came while it may still wait for a sheet. */
  breaks: number[]
  /** The eye break before these; null while nobody knows of one. */
  last: number | null
}
export const NO_PLAN: Plan = { key: '', at: 0, open: false, breaks: [], last: null }

/** Everything what will ring hangs on: the same, and the alarms already set still stand. A sync may bring focus done elsewhere, which the breaks count as well. With Siri's last command, whose native part set its own (siri.ts). */
export function courseOf(s: MayorlyState, device: string): string {
  const d = s.desk
  const here = !d.device || d.device.id === device
  return JSON.stringify([d.status, d.block, d.runStartedAt, d.bankMs, d.plan?.step, d.plan?.round, here, d.heldAt, d.away, ownTimers(s), timersOf(s), s.chores, s.settings.eyes.on && eyeRun(s, []), s.pushes?.siri])
}

/** The plan that follows, with what will ring by it; null while the one there is stands. The desk is run forward for it, up to a dozen blocks. */
export function planned(was: Plan, s: MayorlyState, now: number, device: string, forced = false): (Plan & { notifications: Alarm[] }) | null {
  const key = courseOf(s, device) + (forced ? ' forced' : '')
  if (key === was.key && !(was.open && now - was.at >= RENEW_MS)) return null
  const last = was.breaks.findLast((t) => t <= now) ?? was.last
  return { key, at: now, last, ...alarmsOf(s, now, device, last, forced) }
}

/**
 * What will ring from now on, as this desk will go: pure, so it can be tested. `last`: the eye break before.
 * `forced`: force mode has the eye breaks (force.ts), by a clock of its own, so none of them rings from here.
 */
export function alarmsOf(s: MayorlyState, now: number, device: string, last: number | null = null, forced = false): Pick<Plan, 'open' | 'breaks'> & { notifications: Alarm[] } {
  const none = { notifications: [], breaks: [], open: false }
  const here = !s.desk.device || s.desk.device.id === device
  if (s.desk.heldAt !== null && awaySince(s.desk) !== null) s = unheld(s)
  else if (!here) return none
  if (s.desk.status !== 'running' || s.desk.heldAt !== null) return none
  const { ends, blocks, goesOn } = ahead(s, now, device)
  const open = blocks.at(-1)?.end === null
  // The breaks stop with the last block end that rings, so a timer left running overnight does not ping through it.
  const until = Math.max(ends.at(-1)?.at ?? now, open ? now + EYE.openMs : 0)
  // A closed computer's block ends ring here; nobody is at its screen.
  const looked = here && s.settings.eyes.on && !forced ? eyeBreaks(eyeRun(s, blocks), last, now - EYE.sheetMs, until, EYES_MAX + 1) : []
  const eyes = looked.slice(0, EYES_MAX)
  const at = (t: number) => ({ at: new Date(t), allowWhileIdle: true })
  // Buttons only on a desk of this phone's own: one it rings for in another's place is that one's to go on with. What it
  // was on has a word before it, so an app from before these buttons takes it for no task and opens nothing.
  const buttons = (acts: EndAct[] | undefined, of: string | undefined, when: number): Pick<Alarm, 'actionTypeId' | 'extra'> => {
    if (!here || !acts) return {}
    const kind = `${END}${acts.join('.')}` as const
    return { actionTypeId: kind, extra: { kind, of: of ? `${END}${of}` : null, when } }
  }
  return {
    open,
    breaks: eyes,
    notifications: [
      ...ends.map((e, i): Alarm => ({
        id: IDS[i],
        title: e.title,
        // A button that clears something says what.
        body: `${here && e.of ? `${nameOf(s, e.of)} ` : ''}${e.body}${goesOn && i === ends.length - 1 ? GO_ON : ''}`,
        schedule: at(e.at),
        // A chime from the app (scripts/phone-chimes.mjs): up when focus or the couch ends, down
        // when a rest is over. Time sensitive, so a block end comes through a Focus mode.
        sound: e.ended === 'rest' ? 'rest-over.wav' : 'focus-done.wav',
        interruptionLevel: 'timeSensitive',
        ...buttons(e.acts, e.of, e.at),
      })),
      // With Mayorly in front the screen goes black instead, so neither shows there. An install from
      // before these two chimes plays the iPhone's own sound.
      ...eyes.flatMap((t, i): Alarm[] => {
        if (t + EYE.restMs <= now) return []
        const both = { threadIdentifier: 'eyes', foreground: false, interruptionLevel: 'timeSensitive' as const }
        return [
          ...(t > now ? [{ ...both, id: EYE_IDS[i * 2], title: 'Eye break', body: 'Look at something 20 feet away for 20 seconds.', schedule: at(t), sound: 'eyes-away.wav' }] : []),
          { ...both, id: EYE_IDS[i * 2 + 1], title: 'Eye break over', body: `Your eyes have had their 20 seconds.${looked.length > EYES_MAX && i === EYES_MAX - 1 ? EYES_ON : ''}`, schedule: at(t + EYE.restMs), sound: 'eyes-back.wav' },
        ]
      }),
    ],
  }
}
