// Numbers as people say them, as they write them, and as a recognizer does (MAYOR-82): "three", 3 and III are one. Pure.

export const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const TENS: Record<string, number> = { thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 }
/** The number a word says, or null. */
export const numberOf = (w: string): number | null => {
  const i = NUMBER_WORDS.indexOf(w)
  return i >= 0 ? i : TENS[w] ?? null
}
/** Folding takes the hyphen out of "twenty-one". */
const RUN_ON = /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(one|two|three|four|five|six|seven|eight|nine)\b/g
/** A number as it is said, up to 99: "twenty one". */
export const inWords = (n: number): string | null => NUMBER_WORDS[n] ?? (n > 99 ? null : [Object.keys(TENS).find((k) => TENS[k] === n - (n % 10)) ?? 'twenty', n % 10 ? NUMBER_WORDS[n % 10] : ''].join(' ').trim())

/** A sequel's number as its makers write it: "GTA VI", "Hades II". */
export const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi']
export const romanAt = (w: string, i: number, all: string[]): number | null => {
  const n = ROMAN.indexOf(w)
  // One letter is a numeral only at the end ("Final Fantasy X"), and I never is.
  return n > 1 && (w.length > 1 || (i > 0 && i === all.length - 1)) ? n : null
}

/**
 * Number words and Roman numerals as digits, "Baldur's Gate three" as "baldurs gate 3", so a title written any way is
 * found. The words of one number are one: "twenty one" 21, "a hundred and five" 105, "four oh one" 401.
 */
export function digitsOf(folded: string): string {
  const all = folded.replace(RUN_ON, '$1 $2').split(' ')
  const out: string[] = []
  const at = (i: number, from: number, to: number) => {
    const n = numberOf(all[i] ?? '')
    return n !== null && n >= from && n <= to ? n : 0
  }
  for (let i = 0; i < all.length; i++) {
    let n = numberOf(all[i])
    if (n === null) {
      out.push(String(romanAt(all[i], i, all) ?? all[i]))
      continue
    }
    if (n > 0 && n < 10 && all[i + 1] === 'hundred') [n, i] = [n * 100, i + 1]
    if (n >= 100) {
      const j = all[i + 1] === 'and' ? i + 2 : i + 1
      if (at(j, 1, 99)) [n, i] = [n + at(j, 1, 99), j]
    }
    if (n % 10 === 0 && n % 100 >= 20 && at(i + 1, 1, 9)) [n, i] = [n + at(i + 1, 1, 9), i + 1]
    let said = String(n)
    while (n < 10 && /^(?:oh|o)$/.test(all[i + 1] ?? '') && at(i + 2, 1, 9)) [said, i] = [`${said}0${at(i + 2, 1, 9)}`, i + 2]
    out.push(said)
  }
  return out.join(' ')
}

/** A title as it is said: "Baldur's Gate 3" as "Baldur's Gate three", "GTA VI" as "GTA six", "IEM 12/8" as "IEM twelve eight", "1:1" as "one on one". */
export function asSaid(title: string): string {
  return title.split(/\s+/).map((w, i, all) => {
    if (w === '1:1') return 'one on one'
    const [, a, b] = w.match(/^(\d{1,2})(?:[/:.](\d{1,2}))?$/) ?? w.match(/^((?:1[0-9]|20))([1-9]\d)$/) ?? []
    if (a) return [inWords(+a), b && +b ? inWords(+b) : ''].join(' ').trim()
    const n = romanAt(w.toLowerCase(), i, all)
    return (n !== null && NUMBER_WORDS[n]) || w
  }).join(' ')
}
