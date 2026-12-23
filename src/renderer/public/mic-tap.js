// The microphone's sound as it comes, 512 samples at a time (src/renderer/src/mic/mic.ts). A file of its own: a
// worklet's code cannot be part of a bundle.
class Tap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.part = new Float32Array(512)
    this.n = 0
  }

  process(inputs) {
    const x = inputs[0] && inputs[0][0]
    if (!x) return true
    for (let i = 0; i < x.length; ) {
      const n = Math.min(512 - this.n, x.length - i)
      this.part.set(x.subarray(i, i + n), this.n)
      this.n += n
      i += n
      if (this.n < 512) break
      this.n = 0
      this.port.postMessage(this.part)
    }
    return true
  }
}
registerProcessor('tap', Tap)
