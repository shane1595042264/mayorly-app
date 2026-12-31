// Premium (MAYOR-150; docs/premium.md): about five dollars a month for whatever has an AI in it, on every device of the
// account, with nothing to set up. All the rest is free and stays so, the connector for Claude and ChatGPT among it.
// This is the one list of what has an AI in it, what the server says of an account, and the words for both. Pure.
//
// Nothing waits for Premium until the server sells it. Then it is up to `locked`, and the clerk (ai/service.ts) is where
// it counts: without Premium it has nobody to ask, so whoever asks it hears what somebody without an AI always heard.

/** What Mayorly's own AI is called wherever it says who answers, and in the log. Which model it is, the server says. */
export const HOUSE = 'Mayorly\'s AI'

export type PremiumId = 'clerk' | 'fill' | 'orders' | 'voice' | 'ask' | 'team'

export interface PremiumPart {
  id: PremiumId
  name: string
  /** What it does, for somebody who does not have it. */
  what: string
  /** What there is without it. */
  without: string
  /** Its settings, by their place (KNOBS in commands.ts). */
  knobs: readonly string[]
}

export const PREMIUM: readonly PremiumPart[] = [
  {
    id: 'clerk', name: 'The clerk', what: 'Files what you write into the right ledger, sorts the tray and keeps the shelf in order.',
    without: 'A line goes where its prefix or tag says, or waits in the tray for you.',
    knobs: ['clerk.createLedgers', 'clerk.consolidate', 'clerk.minConfidence'],
  },
  {
    id: 'fill', name: 'New tasks set up for you', what: 'Fills in the priority, the section, tags, how long it takes and the steps.',
    without: 'You write them in the line, or on the task.',
    knobs: ['clerk.fill', 'clerk.fills.level', 'clerk.fills.section', 'clerk.fills.tags', 'clerk.fills.estimate', 'clerk.fills.steps'],
  },
  {
    id: 'orders', name: 'Ask in your own words', what: 'Settings, recipes, the plan and whole changes, asked for in a sentence.',
    without: 'Every setting is on its page and in Do anything, each with a shortcut if you want one.',
    knobs: ['clerk.allow.settings', 'clerk.allow.recipes'],
  },
  {
    id: 'voice', name: 'Voice and Siri in any words', what: 'Understands you however you put it, with no commands to learn.',
    without: 'The commands, such as switch, pause, done and add, work as ever.',
    knobs: ['voice.any', 'voice.anyInCalls'],
  },
  {
    id: 'ask', name: 'Ask AI', what: 'A question answered in a small window over whatever you are at, with your screen if you like.',
    without: 'Words of your own that press another app\'s shortcut work as ever.',
    knobs: ['voice.askBy', 'voice.askWith', 'voice.askScreen', 'voice.askPlace', 'voice.askWeb'],
  },
  {
    id: 'team', name: 'One AI leads the others', what: 'Claude or ChatGPT hands work to the AIs you have.',
    without: 'What is left of your AI plans shows as ever.',
    knobs: ['team.on', 'team.lead', 'team.auto', 'team.work.claude', 'team.work.chatgpt', 'team.work.gemini'],
  },
]

/** Settings with an AI in their words that ask none, and why each is free. A test holds every such setting to be here or above. */
export const FREE_WITH_AI: Record<string, string> = {
  'autoSwitch.aiPrompt': 'it only sees that a prompt was sent elsewhere',
  webOff: 'the browser\'s triggers',
  planBars: 'figures of the plans',
  unusedNotice: 'figures of the plans',
  plansOnPhone: 'figures of the plans',
  titlesOnPhone: 'titles, and no AI',
}

export const partOf = (knob: string): PremiumPart | null => PREMIUM.find((p) => p.knobs.includes(knob)) ?? null

/** What the server says of an account, or of nobody. */
export interface Premium {
  /** It can be bought, so what has an AI in it is for those who have it. Until then it is for everybody. */
  sells: boolean
  /** This account has it. */
  on: boolean
  /** Paid for, or given by whoever runs the server. */
  via: 'paid' | 'given' | null
  /** Paid until then. ISO, null where nothing is paid. */
  until: string | null
  /** It ends then, rather than going on. */
  ends: boolean
  /** The last payment did not go through, and is tried again. */
  late: boolean
  /** "$5 a month". */
  price: string
  /** Mayorly's own AI answers for this account: how much of this month's share is used, and whether there is one at all. */
  ai: { ready: boolean; used: number; limit: number }
}

const str = (x: unknown) => (typeof x === 'string' ? x : null)
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)

/** The server's answer, or one kept from before; null for something else. */
export function premiumOf(raw: unknown): Premium | null {
  const x = raw as Partial<Premium> | null
  if (!x || typeof x !== 'object' || typeof x.sells !== 'boolean') return null
  const until = str(x.until)
  return {
    sells: x.sells,
    on: x.on === true,
    via: x.via === 'paid' || x.via === 'given' ? x.via : null,
    until: until && Number.isFinite(Date.parse(until)) ? until : null,
    ends: x.ends === true,
    late: x.late === true,
    price: str(x.price)?.slice(0, 40) || '$5 a month',
    ai: { ready: x.ai?.ready === true, used: num(x.ai?.used), limit: num(x.ai?.limit) },
  }
}

/** A device that has not reached the server for so long no longer goes by what it heard: somebody on a long journey keeps what they pay for. */
export const PREMIUM_KEEPS_MS = 30 * 86_400_000

/** What has an AI in it waits for Premium here. `at`: when the server said so. */
export const locked = (p: Premium | null, at: number, now: number): boolean => !!p?.sells && (!p.on || now - at > PREMIUM_KEEPS_MS)

/** This month's share is used up. */
export const spent = (p: Premium): boolean => p.ai.limit > 0 && p.ai.used >= p.ai.limit

const day = (iso: string) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' }).format(new Date(iso))

export interface PremiumWords {
  title: string
  sub: string
  /** The button: buy it, look after it, or sign in first. */
  act: 'buy' | 'manage' | 'signIn' | null
}

/** How it stands, for the row in both Settings. */
export function premiumWords(p: Premium | null, signedIn: boolean): PremiumWords {
  if (!p) return { title: 'Premium', sub: 'Whether this account has it could not be asked. What has an AI in it works meanwhile.', act: null }
  const month = p.ai.ready && p.on && p.ai.limit ? ` ${spent(p) ? 'This month\'s share of Mayorly\'s own AI is used up; it begins again on the 1st.' : `Of this month's share of Mayorly's own AI ${Math.round((100 * p.ai.used) / Math.max(1, p.ai.limit))}% is used.`}` : ''
  if (p.on && p.via === 'given') return { title: 'Premium is on', sub: `Given to this account.${month}`, act: null }
  if (p.on && p.late) return { title: 'Premium is on', sub: `The last payment did not go through. It is tried again; look at your card, or it ends${p.until ? ` around ${day(p.until)}` : ''}.${month}`, act: 'manage' }
  if (p.on && p.ends) return { title: 'Premium is on', sub: `It ends${p.until ? ` on ${day(p.until)}` : ' with this month'} and is not paid again.${month}`, act: 'manage' }
  if (p.on) return { title: 'Premium is on', sub: `${p.price}${p.until ? `, next on ${day(p.until)}` : ''}.${month}`, act: 'manage' }
  if (!p.sells) return { title: 'Premium', sub: 'Not on sale yet. What is marked with it works for everybody until then.', act: null }
  if (!signedIn) return { title: `Premium, ${p.price}`, sub: 'It belongs to your account and works on every device of yours. Sign in first.', act: 'signIn' }
  return { title: `Premium, ${p.price}`, sub: 'Everything with an AI in it, on every device of yours, with nothing to set up. End it any time. All the rest is free and stays free.', act: 'buy' }
}

/** What there is without it, as a sentence of its own. */
export const withoutIt = (part: PremiumPart): string => `Without it, ${part.without[0].toLowerCase()}${part.without.slice(1)}`

/** What a thing that waits for Premium says when it is asked for. */
export const lockedWords = (part: PremiumPart): string => `${part.name}: part of Premium. ${withoutIt(part)}`

/** ?demo&premium=off, on, ends, late or given: how it looks where it is sold, on every platform's page. Null for no such word. */
export function samplePremium(how: string | null, now: number): Premium | null {
  if (!how) return null
  const on = how !== 'off', given = how === 'given'
  return {
    sells: true, on, via: !on ? null : given ? 'given' : 'paid', until: on && !given ? new Date(now + 24 * 86_400_000).toISOString() : null,
    ends: how === 'ends', late: how === 'late', price: '$5 a month', ai: { ready: true, used: on ? 460_000 : 0, limit: given ? 0 : 2_000_000 },
  }
}
