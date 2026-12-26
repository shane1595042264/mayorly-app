import { foldSearch, type VoiceTrigger } from '../core/index'
import { asSaid, digitsOf } from './numbers'
import { samePhrase } from './sounds'

// The person's own words that reach outside Mayorly (MAYOR-89): "ask AI, how far is the sun from Earth?" goes to an AI,
// "mute me" presses a shortcut. Which of them was said, and what was said after it. Pure.
//
// They are heard twice, as all is: as it sounds, and leaning toward them. Either counts only where it wrote these very
// words: "ask what the doctor said" sounds like "ask Claude" to any rule by ear. The one that leans knows them, and bends
// what it hears into them, "ask Kai what he wants for dinner" as well. So it is believed only where it did not have to bend
// far, and "ask AI" only where what follows is what one asks an AI (`forAnAI`).

/** What may stand before them and changes nothing. Not "just" nor "you should": "just ask AI" is said to somebody. */
const BEFORE = /^(?:(?:um+|uh+|er+|hm+|hey|hi|ok|okay|so|alright|yo|well|oh|please|now|and|then|also|lets|let us|(?:can|could|would|will) you|merely|mayorly|mayor ?lee|marley) )*$/
/** And what is said of asking one day as well: "I need to ask AI about that". Only with something to ask behind it. */
const WANTS = /^(?:\S+ )*?(?:i (?:want|need) to|i wanna|id like to) $/
/** The two letters as recognizers write them, and one word they put before them. */
const AI = '(?:(?:the|an?|my) )?(?:ai|a i|ay i|ay eye|a eye|aye i|eh i|e i)'
/** Somebody's, and not itself: "ask the AI team". */
const WHOSE = /^(?:team|guys?|people|persons?|folks?|departments?|engineers?|experts?|researchers?|teachers?|class|lab|company|startup|things?|ones?|stuff|models?|tools?|chat)\b/
const exact = new Map<string, RegExp | null>()
/** Words with "AI" in them are compared as they are written: by sound "ask AI" is "ask a" friend, and Kai. */
function lettersOf(words: string): RegExp | null {
  if (!exact.has(words)) exact.set(words, /\bai\b/.test(words) ? new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\bask\b/g, 'ask(?:ed)?').replace(/\bai\b/g, AI)}$`) : null)
  return exact.get(words)!
}
/** One spelling for what is one: "scene two" and Scene 2, "note book" and notebook. */
const spelled = (words: string): string => digitsOf(foldSearch(words))
const joined = (words: string): string => words.replace(/ /g, '')

export interface Called {
  t: VoiceTrigger
  /** What was said after its words, as it was written. */
  rest: string
  /** What stood in front says that one wants to, some time: "I need to ask AI". */
  wants?: true
}

/** Which of these words a line begins with, as they are written, and what follows them; of two that fit, the longer. */
export function calledBy(heard: string, triggers: readonly VoiceTrigger[]): Called | null {
  const said = heard.trim().split(/\s+/).filter(Boolean)
  const mine = triggers.map((t) => ({ t, want: spelled(t.words) })).filter(({ want }) => want).sort((a, b) => b.want.length - a.want.length)
  for (let at = 0; at < Math.min(said.length, 8); at++) {
    const front = at ? `${foldSearch(said.slice(0, at).join(' '))} ` : ''
    const wants = WANTS.test(front)
    if (!wants && !BEFORE.test(front)) continue
    for (const { t, want } of mine) {
      const letters = lettersOf(want)
      const n = want.split(' ').length
      // "The AI", and "note book" for a notebook.
      for (const size of letters ? [n + 2, n + 1, n] : [n, n + 1, n - 1]) {
        if (size < 1 || at + size > said.length) continue
        const raw = said.slice(at, at + size).join(' ')
        const head = spelled(raw)
        // "Ask a, I don't know, a doctor": no letters where one stops between them.
        const is = letters ? letters.test(head) && !/[,;:!?]\s/.test(raw) : head === want || joined(head) === joined(want)
        if (!is) continue
        const rest = said.slice(at + size).join(' ').replace(/^[\s,.:;!?-]+/, '')
        if (letters && /(?:^| )(?:the|an?|my) \S+(?: \S)?$/.test(head) && WHOSE.test(foldSearch(rest))) continue
        return { t, rest, ...(wants ? { wants } : {}) }
      }
    }
  }
  return null
}

/**
 * Which of these a line may have begun with after all, by a word near its beginning that begins alike: "ask her, how far is
 * the sun" is how a recognizer writes "ask AI", from across a kitchen as often as not. Those are worth a second listening
 * with nothing else expected (`hintsFor`).
 */
export function nearly(heard: string, triggers: readonly VoiceTrigger[]): VoiceTrigger[] {
  const begins = foldSearch(heard).split(' ').slice(0, 4).map((w) => w.slice(0, 2))
  // "Hey" says nothing of which.
  const first = (words: string) => ((w) => w.find((x) => !BEFORE.test(`${x} `)) ?? w[0])(foldSearch(asSaid(words)).split(' ')).slice(0, 2)
  return triggers.filter((t) => ((w) => w.length > 1 && begins.includes(w))(first(t.words)))
}
/** How many words one has to change, add or leave out to make the one line of the other. */
function apart(a: readonly string[], b: readonly string[]): number {
  let row = b.map((_, j) => j + 1)
  row.unshift(0)
  for (const [i, x] of a.entries()) {
    const next = [i + 1]
    for (const [j, y] of b.entries()) next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(x !== y)))
    row = next
  }
  return row[b.length]
}
const ASKS = /^(?:how|hows|what|whats|who|whos|why|where|wheres|when|which|whose)$/

/**
 * What was said after the words, in the line as it was heard without expecting them ("Hey, ask her, how far is the sun?"),
 * since a recognizer that leans toward the words writes the rest worse: the end of that line that is most like `rest`, or
 * `rest` where none is.
 */
export function restOf(plain: string, rest: string): string {
  const want = foldSearch(rest).split(' ').filter(Boolean)
  const said = plain.trim().split(/\s+/).filter((w) => foldSearch(w))
  const words = said.map((w) => foldSearch(w))
  let [at, off] = [0, Infinity]
  for (let i = 1; i < Math.min(words.length, 8); i++) {
    const n = apart(want, words.slice(i))
    if (n < off) [at, off] = [i, n]
  }
  if (!want.length || off > want.length / 2) return rest
  if (at > 1 && ASKS.test(words[at - 1]) && !ASKS.test(want[0])) at--
  // "Ask I was the capital" was "what's the capital".
  else if (ASKS.test(want[0]) && !ASKS.test(words[at])) return rest
  return said.slice(at).join(' ').replace(/^[\s,.:;!?-]+/, '')
}

// ---- how one asks an AI ----

const VERB = /^(?:is|are|am|was|were|do|does|did|can|could|will|would|should|shall|has|have|had|may|might|must|isnt|arent|wasnt|dont|doesnt|didnt|cant|couldnt|wont)$/
const SUBJECT = /^(?:i|you|he|she|it|we|they|the|an?|my|your|his|her|our|their|this|that|these|those|its|there|hes|shes|theyre|youre|im|ive)$/
const TELLS = /^(?:to )?(?:explain|translate|summari[sz]e|define|spell|calculate|convert|describe|compare|solve|rewrite)\b|^(?:tell me|give me|write|list|recommend|suggest)\b/
/**
 * How what follows "ask" is put: to an AI, in a question's own order or as an order ("how far is the sun", "explain black
 * holes"); of a person, in the order of something told ("how far it is", "if he can come", "to bring the folder", a noun);
 * or in one that is the same in both ("who wrote Dune", "how to boil an egg", "what's for dinner").
 */
export function askedAs(rest: string): 'ai' | 'either' | 'person' {
  const t = foldSearch(rest)
  if (TELLS.test(t)) return 'ai'
  const w = t.split(' ')
  // "Isn't it true", but "don't know a doctor".
  if (VERB.test(w[0])) return SUBJECT.test(w[1] ?? '') || (w.length > 1 && !/nt$/.test(w[0])) ? 'ai' : 'person'
  if (!ASKS.test(w[0])) return 'person'
  if (/^(?:whats|whos|hows|wheres)$/.test(w[0])) return 'either'
  const at = w.slice(1, 7).findIndex((x) => VERB.test(x) || SUBJECT.test(x) || x === 'to') + 1
  // "How long to boil an egg", and "who won the cup", where the one that is asked for does it.
  if (!at || w[at] === 'to' || (w[0] === 'who' && at > 1 && !VERB.test(w[at]))) return 'either'
  if (!VERB.test(w[at])) return 'person'
  return /^d(?:o|oes|id)/.test(w[at]) || SUBJECT.test(w[at + 1] ?? '') ? 'ai' : 'either'
}

/** "AI" half heard: "ask I", "ask the eye", "ask the air", "ask KI". All vowels, or a letter before one; a name has more. */
const HALF_HEARD = /^(?:(?:the|a) )?(?:(?:[aeiouyhw]|r(?=e?(?: |$)))+(?: (?=.)|$))+$|^[kjgd]i$/
/** Of those, whom somebody may well have been told to ask, or nobody. */
const SOMEBODY = /^(?:her|you|your)?$/
/** "Ask" half heard, by itself or run into it: "Askey, what's the best way". */
const ASK_HEARD = /^(?:ask(?:ed|s|ing|e)?|as|us)(?= |$)|^a?u?s[kq](?=(?:ai|ay|ey|i|y)$)/

/**
 * Whether a line that only the leaning hearing begins with "ask AI" was that, by what the other one wrote for it. Of
 * 1,100 recordings, near and across a kitchen, the numbers are in docs/voice.md.
 */
export function forAnAI(plain: string, rest: string): boolean {
  const as = askedAs(rest)
  if (as === 'person') return false
  const [all, tail] = [foldSearch(plain).split(' '), foldSearch(rest).split(' ')]
  // The rest is the end of that line; what stands before it is "ask", and what "AI" was taken for.
  const front = all.slice(0, Math.max(0, all.length - tail.length))
  while (front.length && !ASK_HEARD.test(front[0])) front.shift()
  const heard = front.join(' ').replace(ASK_HEARD, '').trim()
  if (!front.length) return false
  // "Ask why how many there are" is no English, and "ask why he left" is.
  if (heard === 'why') return ASKS.test(tail[0]) || TELLS.test(tail.join(' '))
  return as === 'ai' ? !heard || HALF_HEARD.test(heard) : HALF_HEARD.test(heard) && !SOMEBODY.test(heard)
}

/** What is said of asking an AI, and asks nothing: "ask AI later", "ask AI about it", "ask AI, it knows everything". */
const OF_IT = /^(?:(?:about|for|of) (?:it|that|this|them|one|some|help|advice)|it|that|this|later|instead|then|again|first|too|tomorrow|tonight|maybe|next time|or (?:something|somebody|someone|google|whatever)|if (?:you|we|they|he|she) (?:want|like|can|have to|need to?|must)|when (?:you|we|i) (?:can|get|are|have)\b.*|(?:and|then) (?:see|well|it|then|tell|let|you|we)\b.*)$/
const SAYS_OF_IT = /^(?:it|they|he|she)(?:ll)? (?:knows?|will|can|could|might|may|would|always|never|is|was|has|does|did|said|says|told)\b/
export const asksNothing = (rest: string): boolean => ((t) => OF_IT.test(t) || (SAYS_OF_IT.test(t) && t.split(' ').length < 8 && !t.split(' ').some((w) => ASKS.test(w))))(foldSearch(rest))

/** What no question ends with. "What is it for" and "who does he play with" do end there. */
const HANGS = /(?:^| )(?:an?|the|my|your|our|their|every|and|or|but|because|if|whether|than|um+|uh+|er+|erm)$/
/** One that has only begun: "what is", "how far", "how do I", "can you", "explain". With what it is about in front of its verb it is whole: "what the capital of France is". */
const BEGUN = new RegExp(`^(?:(?:um+|uh+|er+|so|well|like|and|okay|please|i want to know|i was wondering|i wonder|tell me|do you know) )*(?:${[
  '(?:what|who|why|where|when|which|whose|how)(?: (?:much|many|long|far|old|big|tall|fast|often|high|deep|time|kind(?: of)?|sort(?: of)?|one|year|day))?(?: (?:is|are|was|were|do|does|did|can|could|would|should|shall|will|has|have|had))?',
  '(?:(?:what|who|why|where|when|which|how)(?: (?:much|many|long|far|often|time|one|else))? )?(?:do|does|did|can|could|would|should|shall|will|have|has) (?:i|you|we|they|he|she|it|people|one)',
  '(?:is|are|was|were|do|does|did|can|could|would|should|will|has|have)(?: (?:i|it|there|this|that|they|he|she|we))?',
  '(?:whats|whos|wheres|hows|what about|how about|(?:to )?(?:explain|translate|define|spell|describe|compare|summari[sz]e|calculate|convert)|tell me(?: about)?|give me|write|i want to know|i was wondering|i wonder)',
].join('|')})$`)
/** Whether somebody stopped for thought in the middle of a question: "what is", a breath, "the tallest mountain in Africa". */
export const unfinished = (rest: string): boolean => ((t) => HANGS.test(t) || BEGUN.test(t))(foldSearch(rest))

/** What the recognizer is to expect in that second listening, as it is said. */
export const hintsFor = (triggers: readonly VoiceTrigger[]): string[] =>
  triggers.flatMap(({ words }) => ((w) => [w, `hey ${w}`, `okay ${w}`, ...(/\bAI\b/i.test(w) && !/\bthe AI\b/i.test(w) ? [w.replace(/\bAI\b/i, 'the AI')] : [])])(asSaid(words)))
/** How hard it leans toward them there. */
export const LEAN = 6
/**
 * How far it may have bent what was heard into them, by how sure one wants to be: into "ask AI" for each piece of the
 * line, since the rule above tells it from the rest; into any other words in all. Of 900 other lines, near and across a
 * kitchen, "next, son" took 0.5 to be "next song", "ask Clyde" 3.1 to be "ask Claude", and nothing else less than that; of
 * the words that were said, and that the plain hearing had wrong, half took less than 3.
 */
export const OWN_BENT = { eager: { letters: 1.25, others: 3 }, steady: { letters: 0.65, others: 1.5 }, careful: { letters: 0.3, others: 0.5 } } as const
/** Whether words are told by their letters: these are bent into something else, and something else into them, more easily. */
export const byLetters = (words: string): boolean => !!lettersOf(spelled(words))
/**
 * Whether the hearing that leans is believed that a line begins with these words, by what the other one made of it and
 * how far it was bent for them: what was said after them, as that other one wrote it, or null. Leaning toward them alone,
 * the recognizer writes what comes after them worse. An AI's own name (`to`) is one nobody chose to listen for, and
 * "ask what the doctor said" sounds like "ask Claude", so there it has to be something one asks an AI as well.
 */
export function believed(b: Called, plain: string, { strain, bent = strain }: { strain: number; bent?: number }, sure: keyof typeof OWN_BENT = 'eager'): string | null {
  const most = OWN_BENT[sure]
  const rest = restOf(plain, b.rest)
  return (byLetters(b.t.words) ? strain <= most.letters && forAnAI(plain, rest) : bent <= most.others && !(b.t.to && askedAs(rest) === 'person')) ? rest : null
}

/** A question as it is shown: "to explain black holes" is Explain black holes. */
export function asQuestion(rest: string): string {
  const line = rest.replace(/^to\s+(?=\S)/i, '').trim()
  return line && line[0].toUpperCase() + line.slice(1)
}

/**
 * Why these words cannot be the person's own, for the box they are typed in; null when they can. `command`: whether
 * Mayorly takes them for one of its commands; `phrase`: the wake phrase, which comes before them. `soon`: it is no use to
 * go on typing, so this is told at once.
 */
export function wordsRefused(words: string, others: readonly VoiceTrigger[], command: (words: string) => boolean, phrase = ''): { why: string; soon?: true } | null {
  const want = spelled(words)
  if (!want) return { why: 'Say what you will say' }
  if (joined(want).length < 3) return { why: 'Too short to be heard apart from talk' }
  // "Hey" and "please" say nothing by themselves: every "hey, pause" would be taken for these.
  if (BEFORE.test(`${want} `) || /^(?:an?|the|my|it|its|is|this|that|yes|no|yeah|what|how)$/.test(want)) return { why: 'People say that all the time' }
  if (command(words)) return { why: 'Mayorly does something of its own when you say that', soon: true }
  if (phrase && `${want} `.startsWith(`${spelled(phrase)} `)) return { why: `You say "${phrase}" before all of them: leave it out here`, soon: true }
  const same = others.find((t) => ((x) => x === want || (!lettersOf(want) && !lettersOf(x) && samePhrase(asSaid(want), asSaid(x))))(spelled(t.words)))
  return same ? { why: `Too much like "${same.words}"`, soon: true } : null
}
/** The words of one's own that a wake phrase would shut out: these begin with it, or it with them. */
export const shutOut = (phrase: string, own: readonly VoiceTrigger[]): VoiceTrigger | null => ((p) => (p && own.find((t) => ((w) => w && (`${w} `.startsWith(`${p} `) || `${p} `.startsWith(`${w} `)))(spelled(t.words)))) || null)(spelled(phrase))
