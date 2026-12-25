// Mayorly's own voice, taken out of the microphone again (MAYOR-94). Chromium's echo canceller, made for calls, holds the
// other person down for as long as its own side is loud, and beside a laptop's own speakers it always is: there the
// founder said "first one" into five choices and nothing of it came through. This one only takes away what it can
// work out. What is played is known here sample by sample, so it learns how the speakers and the room give that back, as a
// filter, and subtracts it; what somebody else says stays as it was, with what the speakers made up themselves.
//
// A partitioned block filter in the frequency domain, stepped as a Kalman filter: it learns fast while only its own voice
// is there, and hardly at all from sound it cannot explain. Pure numbers.

/** The filter works on so many samples at once, 16 ms, and is so many blocks long: 130 ms of a room. */
const B = 256
const N = 2 * B
const PARTS = 8
/** It comes back so much later than it was played, at most: half a second, with a Bluetooth speaker. In samples. */
const LATEST = 8000
/** How much a room changes from one block to the next. */
const STAYS = 0.9985
/** How far off the filter may be at first, as energy: a laptop gives a voice back about as loud as a person at it. */
const FIRST = 0.2
/** The near side is told over so many blocks. */
const NEAR = 0.8

/** Of what is heard so much is compared with what was played, a quarter of a second, and so often, in blocks. */
const SPAN = 4096
const EVERY = 3
/** The sound begins so many samples into the filter: a little is always spread before it, but further in it would learn at half the speed. */
const AHEAD = 8
/** The place it comes back at has to stand out so much from every other, and be the same so many times in a row, give or take so many samples. */
const CLEAR = 1.5
const TIMES = 3
const SAME = 6
/**
 * What it knows of the room and what is heard now go together at the right place, by so much. One syllable goes with
 * itself at every period of its pitch as well, but not so well: the place is looked for again then, for so many blocks,
 * half a second. Less than `least`, and they say nothing of how loud the speakers are. Less than `room`, with what the
 * room is loud by itself left out, and it may be another room or other speakers: in its own a voice well over the room
 * fits by 0.985 and more. But so it is while somebody talks as it begins (0.88 to 0.96), so where its voice is loud enough
 * to tell, both are tried side by side (`two`). Two clocks run apart, so it is tried at so many samples to both sides.
 */
const FITS = { well: 0.9, blocks: 36, least: 0.4, room: 0.975, near: 6 }
/**
 * Two rooms side by side, by blocks in which it is to be heard: the known one is the one after `from`, once it leaves
 * less than `nothing` of what is heard, or where the other still leaves `more` times as much after `at`; the other as
 * soon as it leaves `less`, and after `at`. In 15 made-up rooms that were others none was taken for the known one, and
 * in 15 where somebody talked as it began 13 were known for what they were.
 */
const TWO = { from: 6, nothing: 0.03, more: 1.3, less: 0.75, at: 36 }
/** Quieter than this, as energy a sample, nothing was played that could be looked for. */
const PLAYED = 1e-6
/** It is looked for only where so much more is heard than the room by itself is loud: in its hiss there is a place that stands out as often as not. */
const LOUDER = 1.5
/**
 * Half a second after it comes in at the latest its voice was found, at -54 dB with somebody talking in the room as well.
 * So once so much of it was played, `blocks`, and `after` since something louder than the room was first heard, it is not
 * looked for any more, or somebody else's voice would make a place; and what was taken for its own has to go with what was
 * heard by then, by `least`.
 */
const PROOF = { blocks: 48, after: 36, least: 0.08, forgets: 0.93 }
/** What is compared is compared without the low rumble of a room and its machines, which says nothing of a voice. */
const CRISP = 0.9
/**
 * A buffer on the way runs dry or over, on a busy computer, and all of a sudden it comes back at another place; or somebody
 * turns the speakers up. Much more is left of it then than of a person, but it fits what is heard as well as before, only
 * elsewhere, or louder: no person's voice does. Looked for in the last `last` samples, so far to both sides, where more than
 * `much` of what is heard is left and `its` of it would be its own; there it has to leave at most `most` of what is heard,
 * and `less` of what it leaves here. Not while it dies away, by `dying` of how loud it just was: what a room rings on with fits anywhere.
 */
const SLIP = { last: 1024, far: 2400, much: 0.15, its: 0.05, most: 0.4, less: 0.3, dying: 0.1 }
/** What is taken away has to be in there: where so much more is left than was heard it is not, just now. The speakers were turned off, or it goes into headphones. */
const THERE = 1.5
/** The filter as it was so many blocks ago, or twice that: what it has made of sound at the wrong place is no part of it. */
const AGO = 16

/** A Fourier transform of `n` samples, in place. */
export function transform(n: number) {
  const rev = new Uint32Array(n)
  const cos = Float64Array.from({ length: n / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / n))
  const sin = Float64Array.from({ length: n / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / n))
  for (let i = 0, bits = Math.log2(n); i < n; i++) for (let b = 0; b < bits; b++) if (i & (1 << b)) rev[i] |= 1 << (bits - 1 - b)
  /** `back`: the other way, scaled. */
  return (re: Float64Array, im: Float64Array, back = false) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i]
      if (j <= i) continue
      const [a, b] = [re[i], im[i]]
      re[i] = re[j]
      im[i] = im[j]
      re[j] = a
      im[j] = b
    }
    for (let half = 1; half < n; half *= 2) {
      const step = n / 2 / half
      for (let at = 0; at < n; at += 2 * half) for (let k = 0; k < half; k++) {
        const c = cos[k * step]
        const s = back ? -sin[k * step] : sin[k * step]
        const i = at + k
        const j = i + half
        const x = re[j] * c + im[j] * s
        const y = im[j] * c - re[j] * s
        re[j] = re[i] - x
        im[j] = im[i] - y
        re[i] += x
        im[i] += y
      }
    }
    if (back) for (let i = 0; i < n; i++) {
      re[i] /= n
      im[i] /= n
    }
  }
}
const fft = transform(N)
const M = 16_384
let wide: ReturnType<typeof transform> | null = null
const K = 8192
let near: ReturnType<typeof transform> | null = null

/** How late what was played comes back: where the two go together best, over all that has been heard so far, each pitch counting as much as any other. */
class Seek {
  private readonly re = new Float64Array(M)
  private readonly im = new Float64Array(M)

  /** `heard`: the last of it; `played`: the same, and so much more before it as it may be late. The place, once one stands out. */
  take(heard: Float32Array, played: Float32Array): number | null {
    wide ??= transform(M)
    const [a, b, c, d] = [new Float64Array(M), new Float64Array(M), new Float64Array(M), new Float64Array(M)]
    a.set(heard)
    c.set(played.subarray(played.length - heard.length - LATEST))
    wide(a, b)
    wide(c, d)
    for (let k = 0; k < M; k++) {
      // Heard later than played: the played one, turned round.
      const re = c[k] * a[k] + d[k] * b[k]
      const im = d[k] * a[k] - c[k] * b[k]
      const size = Math.sqrt(re * re + im * im)
      const hz = (Math.min(k, M - k) * 16_000) / M
      if (hz < 250 || hz > 5000 || !size) continue
      this.re[k] = 0.97 * this.re[k] + re / size ** 0.7
      this.im[k] = 0.97 * this.im[k] + im / size ** 0.7
    }
    const [x, y] = [this.re.slice(), this.im.slice()]
    wide(x, y, true)
    // x[i]: how well what was heard fits what was played LATEST - i samples before it.
    let [best, at] = [0, -1]
    for (let i = 0; i <= LATEST; i++) if (Math.abs(x[i]) > best) [best, at] = [Math.abs(x[i]), i]
    let next = 0
    for (let i = 0; i <= LATEST; i++) if (Math.abs(i - at) > 400) next = Math.max(next, Math.abs(x[i]))
    return at >= 0 && best > CLEAR * next ? LATEST - at : null
  }
}

const energy = (x: Float32Array | Float64Array) => {
  let all = 0
  for (let i = 0; i < x.length; i++) all += x[i] * x[i]
  return all
}
/** The same without the rumble. */
const crisp = (x: Float32Array | Float64Array) => {
  let all = 0
  for (let i = 1; i < x.length; i++) all += (x[i] - CRISP * x[i - 1]) ** 2
  return all
}
/** What was heard and what of it would be its own: how far they go together, and each by itself. */
const along = (heard: Float32Array, own: Float32Array) => {
  const out = { both: 0, its: 1e-12, heard: 1e-12 }
  for (let i = 1; i < heard.length; i++) {
    const [h, o] = [heard[i] - CRISP * heard[i - 1], own[i] - CRISP * own[i - 1]]
    out.both += h * o
    out.its += o * o
    out.heard += h * h
  }
  return out
}
/** How loud a room is by these windows of it, by its loud end, as energy a sample and without the rumble. */
export function loudEnd(windows: Float32Array[]): number {
  const all = windows.map((w) => crisp(w) / w.length).sort((a, b) => a - b)
  return all[Math.floor(all.length * 0.9)] ?? 0
}
interface Part { re: Float64Array; im: Float64Array }
const part = (): Part => ({ re: new Float64Array(N), im: new Float64Array(N) })
/** How the speakers and the room give a sound back, as it was learned: what a click would come back as, 128 ms of it. */
export type Room = Float32Array
export const ROOM = PARTS * B

export class Echo {
  private readonly x: Part[] = Array.from({ length: PARTS }, part)
  private h: Part[] = Array.from({ length: PARTS }, part)
  private p: Float64Array[] = Array.from({ length: PARTS }, () => new Float64Array(N).fill(FIRST))
  private readonly near = new Float64Array(N).fill(1e-6)
  /** What was played, long enough to look for it in what is heard, and the last of what was heard. */
  private readonly played = new Float32Array(LATEST + SPAN + 2 * N)
  private readonly ears = new Float32Array(SPAN)
  private n = 0
  /** The blocks before anything was played: the speakers may be seconds behind. */
  private silent = 0
  /** How late it comes back, in samples; null until that is known. */
  late: number | null = null
  private seek = new Seek()
  /** Where it stood out last, and how often in a row. */
  private stood = { at: -1, times: 0 }
  /** It began with what was learned the last time, and that fits here, as far as is known yet; and how well, 0 to 1. */
  known: boolean
  fits: number | null = null
  /** What it knew of the room a moment ago, and a moment before that. */
  private ago: Room[] = []
  /** How loud it has just been, as energy. */
  private peak = 0
  /** How often it came back at another place, or as loud as never before, from one moment to the next. */
  slips = 0

  /** Nothing of it comes back: it goes into headphones, or the speakers are off. */
  nowhere = false
  /** Nowhere until now, but what is heard goes together with what is played: it comes back after all, or may. */
  get comes(): boolean {
    return this.nowhere && this.stood.times > 0
  }
  /** For so many blocks it was looked for while something was played, and for so many when something louder than the room was first heard. */
  private sought = 0
  private louder: number | null = null
  private proven = false
  private settled = 0
  /** Another room makes what it knew fit less, and so does somebody talking as it begins. Both go on side by side then, what was known and one that learns anew, until it is plain which of them leaves less. */
  private two: { h: Part[]; was: number; anew: number; lately: { was: number; anew: number; heard: number }; n: number } | null = null
  get doubtful(): boolean {
    return this.two !== null
  }
  /** What was taken for its own beside what was heard, lately. */
  private readonly goes = { both: 0, its: 1e-12, heard: 1e-12 }

  /** `room`: what was learned the last time. How late it comes back is looked for every time, as the speakers are opened anew, and how loud. `beside`: how loud it is there without it (loudEnd). */
  constructor(room: Room | null = null, private readonly beside = 0) {
    this.known = room?.length === ROOM
    if (!this.known) return
    this.h.forEach((h, j) => {
      h.re.set(room!.subarray(j * B, j * B + B))
      fft(h.re, h.im)
    })
    for (const p of this.p) p.fill(FIRST / 10)
  }
  /** What was learned, to begin with the next time. */
  room(): Room | null {
    return this.late === null ? null : this.learned()
  }
  private learned(): Room {
    const out = new Float32Array(ROOM)
    this.h.forEach((h, j) => {
      const [re, im] = [h.re.slice(), h.im.slice()]
      fft(re, im, true)
      out.set(re.subarray(0, B), j * B)
    })
    return out
  }

  /** The next sound heard and what was played meanwhile, any number of whole blocks: what is left of it, what of it was its own, and whether that was in there at all. */
  take(heard: Float32Array, played: Float32Array): { left: Float32Array; own: Float32Array; there: boolean } {
    const left = new Float32Array(heard.length)
    const own = new Float32Array(heard.length)
    let there = true
    for (let i = 0; i + B <= heard.length; i += B) {
      this.played.copyWithin(0, B)
      this.played.set(played.subarray(i, i + B), this.played.length - B)
      this.ears.copyWithin(0, B)
      this.ears.set(heard.subarray(i, i + B), SPAN - B)
      this.n++
      if (this.n % EVERY === 0) this.look()
      if (!this.proven && this.sought >= PROOF.blocks && (this.louder === null || this.sought - this.louder >= PROOF.after)) this.prove()
      if (this.late !== null && this.n % AGO === 0) this.ago = [this.learned(), ...this.ago.slice(0, 1)]
      there = this.block(0, left.subarray(i, i + B), own.subarray(i, i + B)) && there
    }
    if (this.slipped(heard, left, own)) {
      there = true
      for (let i = 0; i + B <= heard.length; i += B) there = this.block(heard.length - B - i, left.subarray(i, i + B), own.subarray(i, i + B)) && there
    }
    return { left, own, there }
  }

  /** Whether what is left of this is its own voice from another place, or as loud as never before. It goes on from there then, and what was heard last is gone over again. */
  private slipped(heard: Float32Array, left: Float32Array, own: Float32Array): boolean {
    const room = this.ago.at(-1)
    if (this.late === null || !room || heard.length > SLIP.last) return false
    const loud = energy(heard)
    this.peak = Math.max(0.8 * this.peak, loud)
    if (loud < SLIP.dying * this.peak || energy(left) < SLIP.much * loud || energy(own) < SLIP.its * loud) return false
    near ??= transform(K)
    const { last, far } = SLIP
    // What it gives back, so far before what was heard last and after it.
    const [a, b, c, d] = [new Float64Array(K), new Float64Array(K), new Float64Array(K), new Float64Array(K)]
    const from = this.played.length - this.late - last - far - ROOM
    for (let i = 0; i < last + 2 * far + ROOM; i++) a[i] = this.played[from + i] ?? 0
    c.set(room)
    near(a, b)
    near(c, d)
    for (let k = 0; k < K; k++) [a[k], b[k]] = [a[k] * c[k] - b[k] * d[k], a[k] * d[k] + b[k] * c[k]]
    near(a, b, true)
    // The high pitches count as well, or any two vowels would go together.
    const its = a.slice(ROOM, ROOM + last + 2 * far).map((x, i) => x - CRISP * a[ROOM + i - 1])
    const now = Float64Array.from({ length: last }, (_, i) => this.ears[SPAN - last + i] - CRISP * this.ears[SPAN - last + i - 1])
    const all = energy(now)
    a.fill(0).set(its)
    b.fill(0)
    c.fill(0).set(now)
    d.fill(0)
    near(a, b)
    near(c, d)
    for (let k = 0; k < K; k++) [a[k], b[k]] = [a[k] * c[k] + b[k] * d[k], b[k] * c[k] - a[k] * d[k]]
    near(a, b, true)
    // a[i]: how well it fits at i - far samples sooner.
    let size = energy(its.subarray(0, last))
    let best = { i: far, louder: 1, left: Infinity }
    let here = Infinity
    for (let i = 0; i <= 2 * far; i++) {
      if (i === far) here = all + size - 2 * a[i]
      const louder = a[i] / (size + 1e-12)
      const rest = all - a[i] * louder
      if (louder > 0.1 && louder < 10 && rest < best.left) best = { i, louder, left: rest }
      size += (its[i + last] ?? 0) ** 2 - its[i] ** 2
    }
    if (best.left > Math.min(SLIP.most * all, SLIP.less * here)) return false
    this.slips++
    this.late = Math.max(0, this.late + far - best.i)
    this.h.forEach((h, j) => {
      h.re.fill(0)
      h.im.fill(0)
      for (let i = 0; i < B; i++) h.re[i] = room[j * B + i] * best.louder
      fft(h.re, h.im)
    })
    this.ago = [this.learned()]
    this.seek = new Seek()
    this.stood = { at: this.late + AHEAD, times: TIMES }
    this.gone(heard.length)
    return true
  }

  /** The block that was heard `ago` samples before the last one. Whether what was taken away was in there. */
  private block(ago: number, left: Float32Array, own: Float32Array, learns = true): boolean {
    const d = this.ears.subarray(SPAN - B - ago, SPAN - ago)
    // What is played next is nobody's echo yet.
    if (this.late === null) {
      left.set(d)
      return true
    }
    // The newest partition: the block before and this one, as late as it comes back.
    const x = this.x.pop()!
    this.x.unshift(x)
    const from = this.played.length - N - this.late - ago
    for (let i = 0; i < N; i++) {
      x.re[i] = this.played[from + i]
      x.im[i] = 0
    }
    fft(x.re, x.im)
    const y = part()
    for (let j = 0; j < PARTS; j++) {
      const [a, h] = [this.x[j], this.h[j]]
      for (let k = 0; k < N; k++) {
        y.re[k] += a.re[k] * h.re[k] - a.im[k] * h.im[k]
        y.im[k] += a.re[k] * h.im[k] + a.im[k] * h.re[k]
      }
    }
    fft(y.re, y.im, true)
    const e = part()
    for (let i = 0; i < B; i++) {
      own[i] = y.re[B + i]
      left[i] = d[i] - own[i]
      e.re[B + i] = left[i]
    }
    if (!learns) return true
    const kept = this.two ? this.weighs(d, left) : null
    if (kept) {
      left.set(kept.left)
      own.set(kept.own)
      if (!this.two) return true
    }
    const its = along(d, own)
    for (const k of ['both', 'its', 'heard'] as const) this.goes[k] = PROOF.forgets * this.goes[k] + its[k]
    const much = crisp(left)
    const out = much > THERE * its.heard + 1e-9
    // Only of what has been in there can be said that it is not any more: a filter that has not settled yet learns on.
    if (much < 0.5 * its.heard) this.settled++
    if (out && this.settled >= 24) {
      // Nothing is learned from that either.
      left.set(d)
      return false
    }
    fft(e.re, e.im)
    this.step(e)
    if (out) left.set(d)
    return true
  }

  /** What the room it knew leaves of this block, while that is no more than the one learned anew leaves; and whether it is plain by now which it is. */
  private weighs(d: Float32Array, left: Float32Array): { left: Float32Array; own: Float32Array } | null {
    const t = this.two!
    const y = part()
    for (let j = 0; j < PARTS; j++) {
      const [a, h] = [this.x[j], t.h[j]]
      for (let k = 0; k < N; k++) {
        y.re[k] += a.re[k] * h.re[k] - a.im[k] * h.im[k]
        y.im[k] += a.re[k] * h.im[k] + a.im[k] * h.re[k]
      }
    }
    fft(y.re, y.im, true)
    const own = Float32Array.from(y.re.subarray(B))
    const rest = d.map((x, i) => x - own[i]) as Float32Array
    if (crisp(own) > 4 * this.beside * B + 1e-9) t.n++
    const [was, anew, heard] = [crisp(rest), crisp(left), crisp(d)]
    t.was = 0.97 * t.was + was
    t.anew = 0.97 * t.anew + anew
    t.lately = { was: 0.9 * t.lately.was + was, anew: 0.9 * t.lately.anew + anew, heard: 0.9 * t.lately.heard + heard }
    // Another room's never leaves next to nothing, and its own does as soon as whoever talks breathes.
    const its = t.n >= TWO.from && t.lately.was < TWO.nothing * t.lately.heard && t.lately.anew > 0.95 * t.lately.was
    if (its || (t.n >= TWO.at && t.lately.anew > TWO.more * t.lately.was)) {
      this.h = t.h
      for (const p of this.p) p.fill(FIRST / 10)
      this.two = null
      return { left: rest, own }
    }
    if (t.n >= TWO.at || (t.n >= 10 && t.anew < TWO.less * t.was)) {
      this.two = null
      this.known = false
      return null
    }
    return t.was <= t.anew ? { left: rest, own } : null
  }

  /** Whether it comes back at all. */
  private prove() {
    // Not while two rooms are weighed, nor while a place stands out that has yet to be looked at: it does come back then.
    if (this.two || (this.late === null && this.stood.times > 0)) return
    this.proven = true
    const { both, its, heard } = this.goes
    if (this.late !== null && both > PROOF.least * Math.sqrt(its * heard)) return
    this.late = null
    this.nowhere = true
    this.seek = new Seek()
    this.stood = { at: -1, times: 0 }
    this.silent = this.n
  }
  /** Where it comes back: moved only for a place that is clearly another. */
  private look() {
    const silent = energy(this.played.subarray(-SPAN)) < PLAYED * SPAN
    if (silent && this.late === null) this.silent = this.n
    if (!silent) this.sought += EVERY
    // Once it is known it is only looked at now and then.
    if (silent || (this.late !== null && this.stood.times >= TIMES && this.n % (8 * EVERY))) return
    if (crisp(this.ears) < LOUDER * this.beside * SPAN) return
    this.louder ??= this.sought
    const at = this.seek.take(this.ears, this.played)
    if (at === null) return void (this.stood.times = 0)
    this.stood = Math.abs(at - this.stood.at) <= SAME ? { at, times: this.stood.times + 1 } : { at, times: 1 }
    const late = Math.max(0, at - AHEAD)
    if (this.stood.times < TIMES || (this.late !== null && Math.abs(late - this.late) <= SAME)) return
    const was = this.late
    this.late = late
    this.nowhere = false
    if (was !== null) return this.moved(late - was)
    if (this.known) {
      let best = { late, fit: -Infinity, louder: 1, is: 0 }
      for (let l = Math.max(0, late - FITS.near); l <= late + FITS.near; l++) {
        this.late = l
        const now = this.now()
        if (now.fit > best.fit) best = { late: l, ...now }
      }
      const { fit, louder, is } = best
      // Where its voice is hardly over the room it is the hiss that makes it fit less, and it learns anew as ever.
      const clear = is > 100 * this.beside * SPAN
      if (fit < FITS.well && this.n - this.silent < FITS.blocks) return void ((this.late = null), (this.nowhere = this.proven))
      this.late = best.late
      this.fits = Math.max(0, fit)
      this.known = fit >= FITS.room || (clear && fit > FITS.least)
      // Somebody has turned the speakers up or down since: all of it is as much louder or softer.
      if (fit > FITS.least) for (const h of this.h) for (let k = 0; k < N; k++) {
        h.re[k] *= louder
        h.im[k] *= louder
      }
      // Other speakers give it back a little like these: a better beginning than none, but it has all of it to learn.
      if (this.known && fit < FITS.room) this.two = { h: this.h.map((h) => ({ re: h.re.slice(), im: h.im.slice() })), was: 0, anew: 0, lately: { was: 0, anew: 0, heard: 0 }, n: 0 }
      if (!this.known || this.two) for (const p of this.p) p.fill(FIRST)
    }
    // What was heard meanwhile, gone over now: it knows the room that much sooner.
    const [left, own] = [new Float32Array(B), new Float32Array(B)]
    for (let ago = SPAN - B; ago > 0; ago -= B) this.block(ago, left, own)
  }

  /** How well what it knows of the room fits what is heard here now, 0 to 1, and how much louder that is. */
  private now(): { fit: number; louder: number; is: number } {
    const [left, own] = [new Float32Array(B), new Float32Array(B)]
    let [both, its, heard] = [0, 0, 0]
    for (let ago = SPAN - B; ago > 0; ago -= B) {
      this.block(ago, left, own, false)
      const is = along(this.ears.subarray(SPAN - B - ago, SPAN - ago), own)
      both += is.both
      its += is.its
      heard += is.heard
    }
    for (const x of this.x) {
      x.re.fill(0)
      x.im.fill(0)
    }
    // What of it is its own by this, and what is left beside how loud the room is anyway.
    const is = both ** 2 / its
    const rest = Math.max(0, heard - is - this.beside * (SPAN - B))
    return { fit: (Math.sign(both) * Math.sqrt(is)) / Math.sqrt(is + rest + 1e-12), louder: both / its, is }
  }

  /** It comes back so many samples later than was known, or sooner: two clocks run apart. What was learned moves along. */
  private moved(by: number) {
    const all = new Float64Array(PARTS * B)
    for (let j = 0; j < PARTS; j++) {
      const [re, im] = [this.h[j].re.slice(), this.h[j].im.slice()]
      fft(re, im, true)
      all.set(re.subarray(0, B), j * B)
    }
    for (let j = 0; j < PARTS; j++) {
      const h = this.h[j]
      h.re.fill(0)
      h.im.fill(0)
      for (let i = 0; i < B; i++) h.re[i] = all[j * B + i + by] ?? 0
      fft(h.re, h.im)
    }
    this.gone(B)
    if (Math.abs(by) > 4 * SAME) for (const p of this.p) for (let k = 0; k < N; k++) p[k] = Math.max(p[k], FIRST)
  }

  /** What was played, up to so many samples ago, as late as it comes back now. */
  private gone(ago: number) {
    this.x.forEach((x, j) => {
      const from = this.played.length - N - this.late! - ago - B * j
      for (let i = 0; i < N; i++) {
        x.re[i] = this.played[from + i] ?? 0
        x.im[i] = 0
      }
      fft(x.re, x.im)
    })
  }

  private step(e: Part) {
    const inn = new Float64Array(N)
    for (let k = 0; k < N; k++) {
      let s = 0
      for (let j = 0; j < PARTS; j++) s += (this.x[j].re[k] ** 2 + this.x[j].im[k] ** 2) * this.p[j][k]
      this.near[k] = NEAR * this.near[k] + (1 - NEAR) * (e.re[k] ** 2 + e.im[k] ** 2)
      inn[k] = s + 2 * this.near[k] + 1e-9
    }
    for (let j = 0; j < PARTS; j++) {
      const [a, h, p] = [this.x[j], this.h[j], this.p[j]]
      const g = part()
      for (let k = 0; k < N; k++) {
        const mu = p[k] / inn[k]
        g.re[k] = mu * (a.re[k] * e.re[k] + a.im[k] * e.im[k])
        g.im[k] = mu * (a.re[k] * e.im[k] - a.im[k] * e.re[k])
        const size = a.re[k] ** 2 + a.im[k] ** 2
        p[k] = STAYS * STAYS * (1 - 0.5 * mu * size) * p[k] + (1 - STAYS * STAYS) * (h.re[k] ** 2 + h.im[k] ** 2)
      }
      // A block's worth of the filter and no more, or it would wrap around.
      fft(g.re, g.im, true)
      for (let i = B; i < N; i++) g.re[i] = 0
      g.im.fill(0)
      fft(g.re, g.im)
      for (let k = 0; k < N; k++) {
        h.re[k] += g.re[k]
        h.im[k] += g.im[k]
      }
    }
  }
}
