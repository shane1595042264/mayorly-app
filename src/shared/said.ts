import { sentencesOf } from './markdown'
import { inWords } from './numbers'
import { aloudOf } from './voiceboard'

// An AI's answer (ask.ts) as a voice reads it out loud: a sentence at a time, without what is for the eye. The rule for the
// titles of tasks (`aloudOf`) takes a sign for noise and 12/8 for a day; in an answer −5 °C is five below, 1/2 cup is one
// half, 6–7 minutes are 6 to 7, and 12 × 12 = 144 is a sum. Pure.

const PARTS: Record<number, string> = { 2: 'half', 3: 'third', 4: 'quarter', 5: 'fifth', 6: 'sixth', 7: 'seventh', 8: 'eighth', 9: 'ninth', 16: 'sixteenth' }
/** 3 and 4: three quarters. Null for what is no part of one: a day, a score. */
function partOf(a: number, b: number): string | null {
  if (a < 1 || a > b || (a === b && b !== 10)) return null
  if (b === 10) return `${inWords(a)} out of ten`
  return PARTS[b] ? `${inWords(a)} ${a === 1 ? PARTS[b] : b === 2 ? 'halves' : `${PARTS[b]}s`}` : null
}
const SIGNS: Record<string, [number, number]> = { '½': [1, 2], '⅓': [1, 3], '⅔': [2, 3], '¼': [1, 4], '¾': [3, 4], '⅕': [1, 5], '⅖': [2, 5], '⅗': [3, 5], '⅘': [4, 5], '⅙': [1, 6], '⅚': [5, 6], '⅛': [1, 8], '⅜': [3, 8], '⅝': [5, 8], '⅞': [7, 8] }
const MONEY: Record<string, string> = { '¥': 'yen', '₹': 'rupees', '₩': 'won', '₽': 'rubles', '₺': 'lira', '₫': 'dong', '₴': 'hryvnias', '₪': 'shekels', '฿': 'baht', '₱': 'pesos', '₦': 'naira', '₿': 'bitcoin' }
const GREEK: Record<string, string> = { α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', Δ: 'delta', ε: 'epsilon', θ: 'theta', λ: 'lambda', μ: 'mu', π: 'pi', ρ: 'rho', σ: 'sigma', Σ: 'sigma', τ: 'tau', φ: 'phi', ω: 'omega', Ω: 'ohms' }
const UP = '⁰¹²³⁴⁵⁶⁷⁸⁹'
const DOWN = '₀₁₂₃₄₅₆₇₈₉'
const raised = (minus: boolean, n: string): string => (!minus && n === '2' ? ' squared' : !minus && n === '3' ? ' cubed' : ` to the power of ${minus ? 'minus ' : ''}${n}`)

/** A figure as it is written, with its money before it and its unit behind. */
const FIGURE = String.raw`[$€£]?\d[\d,]*(?:[.:]\d+)*(?:\s?(?:[AaPp]\.?[Mm]\b\.?|%|°\s?[CF]?))?`
const RANGE = new RegExp(String.raw`(?<![\d./:-])(${FIGURE})\s?[–—]\s?(?=[−-]?[$€£]?\d)`, 'gu')
/** With a plain hyphen a day, a telephone number and a part's name look the same: only two figures alone are from one to the other. */
const HYPHEN = new RegExp(String.raw`(?<![\p{L}\d./:-])(?!\d{3}-\d{4}\b)(${FIGURE})-(?=[$€£]?\d[\d,.:]*(?:\s?(?:[AaPp]\.?[Mm]\b|%|°))?(?![\d-]))`, 'gu')

/** One sentence of an answer in words a voice reads right. */
export function inPlainWords(line: string): string {
  return line
    .replace(/[\u00a0\u2009\u202f]/g, ' ')
    // Where it was read is for the eye.
    .replace(/【[^】]*】|\[\^?\d+\]|\s*\((?:(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?[,;\s]*)+\)/gi, '')
    .replace(/\b(ratio\D{0,12})(\d+):(\d+)/gi, '$1$2 to $3')
    .replace(/\\(?:times|cdot)\b/g, '×').replace(/\\approx\b/g, '≈')
    .replace(/(?:(\d+)\s?)?([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (_, n: string | undefined, s: string) => mixed(n, ...SIGNS[s])!)
    .replace(/(?<![\d/.,-])(?:(\d{1,3})[ -])?(\d{1,2})[/⁄](\d{1,2})(?![\d/]|\.\d)/g, (as, n: string | undefined, a: string, b: string) => mixed(n, +a, +b) ?? as)
    .replace(new RegExp(`([⁻−]?)([${UP}]+)`, 'g'), (_, minus: string, n: string) => raised(!!minus, [...n].map((d) => UP.indexOf(d)).join('')))
    .replace(/(?<=[\p{L}\d)])\^\{?([−-]?)(\d+)\}?/gu, (_, minus: string, n: string) => raised(!!minus, n))
    .replace(new RegExp(`[${DOWN}]`, 'g'), (d) => String(DOWN.indexOf(d)))
    .replace(RANGE, '$1 to ')
    .replace(HYPHEN, '$1 to ')
    .replace(/(?<![\p{L}\p{N}])[−–-](?=[$€£]?\d)/gu, 'minus ')
    .replace(/(\d)\s?°\s?C\b/g, '$1 degrees Celsius').replace(/(\d)\s?°\s?F\b/g, '$1 degrees Fahrenheit').replace(/(\d)\s?°/g, '$1 degrees')
    .replace(new RegExp(`([${Object.keys(MONEY).join('')}])\\s?(\\d[\\d,.]*\\d|\\d)((?:\\s(?:thousand|million|billion|trillion))?)`, 'g'), (_, sign: string, n: string, big: string) => `${n}${big} ${MONEY[sign]}`)
    .replace(/(\d)\s?¢/g, '$1 cents')
    .replace(/\b(about|around|roughly|approximately|nearly|almost|some)\s+[~≈]\s?(?=[$€£]?\d)/gi, '$1 ')
    .replace(/\s?[~≈]\s?(?=[$€£]?\d)/g, ' about ')
    .replace(/(?<=\d)\s?[×*·]\s?(?=\d)|\s×\s/g, ' times ')
    .replace(/\s?÷\s?/g, ' divided by ')
    .replace(/(?<=\d)\s\+\s(?=\d)/g, ' plus ').replace(/(?<=\d)\s[−–-]\s(?=\d)/g, ' minus ')
    .replace(/\s?≠\s?/g, ' is not ').replace(/\s=\s/g, ' equals ')
    .replace(/\s?(?:≤|<=)\s?(?=[−-]?[$€£]?\d)/g, ' at most ').replace(/\s?(?:≥|>=)\s?(?=[−-]?[$€£]?\d)/g, ' at least ')
    .replace(/\s?<\s?(?=[$€£]?\d)/g, ' less than ').replace(/\s?>\s?(?=[$€£]?\d)/g, ' more than ')
    .replace(/#(?=\d)/g, 'number ')
    .replace(/(?<=\d\s?)[µμ]([a-zA-Z]+)/g, (_, unit: string) => ` micro${{ m: 'meters', g: 'grams', s: 'seconds', L: 'liters', l: 'liters' }[unit] ?? ` ${unit}`}`)
    .replace(/[α-ωΔΣΩ]/g, (x) => ` ${GREEK[x] ?? ''} `)
    // Settings > General, a thought put in between, and what is in brackets: a breath before it and behind.
    .replace(/\s+(?:[>›→»|]|[—–])\s+|—/g, ', ')
    .replace(/\s*[([]\s*([^()[\]]*?)\s*[)\]](\s*[.,:;!?])?/g, (_, x: string, end: string | undefined) => (/[\p{L}\p{N}]/u.test(x) ? `, ${x}${end?.trim() ?? ','}` : (end?.trim() ?? '')))
    .replace(/\s+/g, ' ').replace(/\s+(?=[.,:;!?])/g, '').replace(/,(?=[.,:;!?])/g, '').replace(/^[\s,]+/, '').replace(/,\s*$/, '').trim()
}
function mixed(n: string | undefined, a: number, b: number): string | null {
  const part = partOf(a, b)
  return part && (n ? `${n} and ${a === 1 && b < 10 ? `a ${PARTS[b]}` : part}` : part)
}

/** Of a sentence in another script an English voice would say the figures and the names alone: that one is left out whole. */
const readable = (line: string): boolean => {
  // A Greek letter by itself has a name.
  const words = line.replace(/(?<!\p{L})[α-ωΔΣΩ](?!\p{L})/gu, '')
  const letters = words.match(/\p{L}/gu)?.length ?? 0
  return letters === 0 || (words.match(/\p{Script=Latin}/gu)?.length ?? 0) > letters * 0.7
}

/** What a voice says of an answer, one sentence or so at a time; none where there is nothing it can say, or less than half of it. */
export function answerAloud(text: string): string[] {
  const all = sentencesOf(text)
  const can = all.filter(readable)
  if (can.join('').length < all.join('').length / 2) return []
  return can.map((x) => aloudOf(inPlainWords(x))).filter((x) => /[\p{L}\p{N}]/u.test(x))
}
