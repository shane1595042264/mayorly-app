// Premium (MAYOR-150; docs/premium.md): $5 a month for an AI of Mayorly's own, on every device of the
// account, with nothing to set up. That is all that is sold, since it is what costs whoever runs the server by use. On an
// AI the person has already, a plan or a key of theirs, the same things are free, and so is one of theirs leading the
// others: OpenAI lets nobody take money for what runs on a ChatGPT plan (docs/premium.md). All the rest is free as well.
// This is the one list of what has an AI in it, what the server says of an account, and the words for both. Pure.
//
// Where it counts is `hasHouse`, for the clerk here (ai/service.ts) and for the server itself. `locked` is only what the
// screens go by: nobody is there to do it, and Premium would.
//
// Whoever runs the server may let some accounts try it, for some days and for so much of it (server/src/trial.ts). That is
// begun by hand and needs no card, and it ends by itself.

/** What Mayorly's own AI is called wherever it says who answers, and in the log. Which model it is, the server says. */
export const HOUSE = 'Mayorly\'s AI'

export type PremiumId = 'clerk' | 'fill' | 'orders' | 'voice' | 'ask'

export interface PremiumPart {
  id: PremiumId
  name: string
  /** What it does, for somebody who does not have it. */
  what: string
  /** What there is without it. */
  without: string
  /** The same on a phone and in a browser, where that is less. */
  withoutAway?: string
  /** Where it is, for a phone and a browser, which do not have it themselves. */
  where?: string
  /** Its settings, by their place (KNOBS in commands.ts). */
  knobs: readonly string[]
}

/** What an AI does here: Mayorly's own with Premium, or for free one the person has. */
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
    without: 'Every setting is on its page and in Do anything, each with a shortcut if you want one.', withoutAway: 'Every setting is on its page.',
    knobs: ['clerk.allow.settings', 'clerk.allow.recipes'],
  },
  {
    id: 'voice', name: 'Voice and Siri in any words', what: 'Understands you however you put it, with no commands to learn.',
    without: 'The commands, such as switch, pause, done and add, work as ever.', where: 'On a computer, and with Siri on an iPhone',
    knobs: ['voice.any', 'voice.anyInCalls'],
  },
  {
    id: 'ask', name: 'Ask AI', what: 'A question answered in a small window over whatever you are at, with your screen if you like.',
    without: 'Words of your own that press another app\'s shortcut work as ever.', where: 'On a computer',
    knobs: ['voice.askBy', 'voice.askWith', 'voice.askScreen', 'voice.askPlace', 'voice.askWeb'],
  },
]

const THEIRS = 'it runs on the plans of the person alone, and nobody may be charged for that'
/** Settings with an AI in their words that Premium has nothing to do with, and why. A test holds every such setting to be here or above. */
export const FREE_WITH_AI: Record<string, string> = {
  'team.on': THEIRS, 'team.lead': THEIRS, 'team.auto': THEIRS, 'team.work.claude': THEIRS, 'team.work.chatgpt': THEIRS, 'team.work.gemini': THEIRS,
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
  /** It can be bought. */
  sells: boolean
  /** This account has it. */
  on: boolean
  /** Paid for, given by whoever runs the server, or tried for some days. */
  via: 'paid' | 'given' | 'trial' | null
  /** Paid until then, or the last moment of the trial. ISO, null for what was given. */
  until: string | null
  /** It ends then, rather than going on. */
  ends: boolean
  /** The last payment did not go through, and is tried again. */
  late: boolean
  /** "$5 a month". */
  price: string
  /** Mayorly's own AI answers for this account: how much of this month's share is used, or of the trial's, and whether there is one at all. */
  ai: { ready: boolean; used: number; limit: number }
  /** This account may begin to try it, for so many days. Null for whoever has it, had it or tried it, and where nobody may. */
  trial: { days: number } | null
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
    via: x.via === 'paid' || x.via === 'given' || x.via === 'trial' ? x.via : null,
    until: until && Number.isFinite(Date.parse(until)) ? until : null,
    ends: x.ends === true,
    late: x.late === true,
    price: str(x.price)?.slice(0, 40) || '$5 a month',
    ai: { ready: x.ai?.ready === true, used: num(x.ai?.used), limit: num(x.ai?.limit) },
    trial: num(x.trial?.days) > 0 ? { days: num(x.trial?.days) } : null,
  }
}

/** A device that has not reached the server for so long no longer goes by what it heard: somebody on a long journey keeps what they pay for. */
export const PREMIUM_KEEPS_MS = 30 * 86_400_000

/** This month's share is used up, or the trial's. */
export const spent = (p: Premium): boolean => p.ai.limit > 0 && p.ai.used >= p.ai.limit
/** How it stands now: a trial whose days or share are up is over, whether or not the server could be asked since. */
export const asOf = (p: Premium, now: number): Premium => (p.on && p.via === 'trial' && (spent(p) || (!!p.until && now >= Date.parse(p.until))) ? { ...p, on: false } : p)
/** What a purchase changes, or the end of one: whoever waits for that goes by this, and not by a trial that runs out meanwhile. */
export const paidAs = (p: Premium | null): string => (p?.via === 'paid' ? JSON.stringify([p.on, p.ends, p.late]) : p?.via === 'given' ? 'given' : 'not')
const has = (p: Premium, at: number, now: number) => asOf(p, now).on && now - at <= PREMIUM_KEEPS_MS
/** Mayorly's own AI answers for whoever this was said of. `at`: when the server said so. */
export const hasHouse = (p: Premium | null, at: number, now: number): boolean => !!p && has(p, at, now) && p.ai.ready && !spent(p)
/** What has an AI in it waits here: the person has none of their own, and no Premium, which can be had. */
export const locked = (p: Premium | null, at: number, now: number, own: boolean): boolean => !own && !!p?.sells && !has(p, at, now)

const share = (p: Premium) => Math.round((100 * p.ai.used) / Math.max(1, p.ai.limit))
const day = (iso: string) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' }).format(new Date(iso))

export interface PremiumWords {
  title: string
  sub: string
  /** The button: buy it, look after it, or sign in first. */
  act: 'buy' | 'manage' | 'signIn' | null
}

/** How it stands, for the row in both Settings. `shop`: it can be bought where this is read. In a phone's app it cannot, and no price is named there. */
export function premiumWords(p: Premium | null, signedIn: boolean, shop = true): PremiumWords {
  if (!p) return { title: 'Premium', sub: 'Whether this account has it could not be asked. An AI of your own works all the same, for free.', act: null }
  const month = p.ai.ready && p.on && p.ai.limit ? ` ${spent(p) ? 'This month\'s share of Mayorly\'s own AI is used up; it begins again on the 1st.' : `Of this month's share of Mayorly's own AI ${share(p)}% is used.`}` : ''
  if (p.on && p.via === 'given') return { title: 'Premium is on', sub: `Given to this account.${month}`, act: null }
  if (p.via === 'trial') {
    const act = p.sells ? 'buy' : null, then = shop && p.sells
    if (!p.on) return { title: 'Your trial is over', sub: `${spent(p) ? 'All of its share of Mayorly\'s own AI is used up' : 'Its days are up'}, and it cost nothing. An AI of your own does the same, for free.${then ? ` Premium is ${p.price}.` : ''}`, act }
    return { title: 'You are trying Premium', sub: `Mayorly's own AI answers${p.until ? ` until ${day(p.until)}` : ''}, or until the trial's share of it is used up: ${share(p)}% so far. It ends by itself and costs nothing.${then ? ` After it, ${p.price}.` : ''}`, act }
  }
  if (p.on && p.late) return { title: 'Premium is on', sub: `The last payment did not go through. It is tried again; look at your card, or it ends${p.until ? ` around ${day(p.until)}` : ''}.${month}`, act: 'manage' }
  if (p.on && p.ends) return { title: 'Premium is on', sub: `It ends${p.until ? ` on ${day(p.until)}` : ' with this month'} and is not paid again.${month}`, act: 'manage' }
  if (p.on) return { title: 'Premium is on', sub: `${shop ? `${p.price}${p.until ? `, next on ${day(p.until)}` : ''}` : p.until ? `Paid until ${day(p.until)}, and it goes on by itself` : 'It goes on by itself'}.${month}`, act: 'manage' }
  if (!p.sells) return { title: 'Premium', sub: 'It is not on sale just now. An AI of your own does the same, for free.', act: null }
  if (!signedIn) return { title: `Premium, ${p.price}`, sub: 'It belongs to your account and works on every device of yours. Sign in first.', act: 'signIn' }
  return { title: `Premium, ${p.price}`, sub: 'An AI of Mayorly\'s own, on every device of yours, with nothing to set up. End it any time.', act: 'buy' }
}

/** Beside the way to buy it, where an account may try it first. Null where it may not. */
export const trialWords = (p: Premium | null, signedIn: boolean): { button: string; sub: string } | null =>
  signedIn && p?.trial && !p.on ? { button: `Try it free for ${p.trial.days} days`, sub: 'No card, and it ends by itself.' } : null

const small = (s: string) => s[0].toLowerCase() + s.slice(1)
/** What there is without it, as a sentence of its own. `away`: on a phone or in a browser. */
export const withoutIt = (part: PremiumPart, away = false): string => `Without it, ${small((away && part.withoutAway) || part.without)}`
/** What it does, for a phone or a browser: with the word where that is. */
export const whatAway = (part: PremiumPart): string => (part.where ? `${part.where}: ${small(part.what)}` : part.what)

/** The two ways to an AI, said wherever something waits for one. The first costs nothing. */
export const TWO_WAYS = 'Your own Claude or ChatGPT does it for free, or Premium.'
/** The same on a phone and in a browser, where no maker's program runs: theirs does it on a computer. */
export const TWO_WAYS_AWAY = 'Your own Claude or ChatGPT does it for free on a computer, or Premium does it here.'
/** What a thing that waits for an AI says when it is asked for. */
export const lockedWords = (part: PremiumPart, away = false): string => `${part.name}: needs an AI. ${away ? TWO_WAYS_AWAY : TWO_WAYS} ${withoutIt(part, away)}`
/** What is free beside it, for whoever looks at what it costs. */
export const ALL_FREE = 'You need no Premium for it on a computer where you are signed in to Claude or ChatGPT, nor wherever you have an AI key of your own: that AI does all of this, for free. One AI that leads your others is free too, and so is Claude, ChatGPT or another assistant that works in Mayorly.'

/** ?demo&premium=off, try, trial, over, on, ends, late or given: how it looks to somebody with no AI of their own, on every platform's page. Null for no such word. */
export function samplePremium(how: string | null, now: number): Premium | null {
  if (!how) return null
  const trial = how === 'trial' || how === 'over', given = how === 'given', on = !['off', 'try', 'over'].includes(how)
  return {
    sells: true, on, via: trial ? 'trial' : given ? 'given' : on ? 'paid' : null, until: (on && !given) || trial ? new Date(now + (trial ? 9 : 24) * 86_400_000).toISOString() : null,
    ends: how === 'ends', late: how === 'late', price: '$5 a month',
    ai: { ready: true, used: how === 'over' ? 250_000 : trial ? 60_000 : on ? 460_000 : 0, limit: given ? 0 : trial ? 250_000 : 2_000_000 },
    trial: how === 'try' ? { days: 14 } : null,
  }
}
