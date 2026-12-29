import { obj, unescapeXml, type Item } from './common'

// Only the property list values found in Things rules. A bad rule cannot take the task with it.
export function plist(input: unknown): Item {
  try {
    if (typeof input === 'string') return obj(xml(input))
    if (!(input instanceof Uint8Array)) return obj(input)
    const decoder = new TextDecoder()
    if (decoder.decode(input.subarray(0, 8)) !== 'bplist00') return obj(xml(decoder.decode(input)))
    const view = new DataView(input.buffer, input.byteOffset, input.byteLength)
    const tail = input.length - 32
    const number = (i: number, size: number) => {
      if (size < 1 || size > 8 || i < 0 || i + size > input.length) throw Error()
      let n = 0
      for (let j = 0; j < size; j++) n = 256 * n + input[i + j]
      return n
    }
    const width = input[tail + 6], ref = input[tail + 7], offsets = number(tail + 24, 8)
    let budget = 4096
    const value = (index: number, depth = 0): unknown => {
      if (depth > 24 || --budget < 0) throw Error()
      let at = number(offsets + width * index, width)
      const tag = input[at++], type = tag >> 4
      let n = tag & 15
      if (type === 0) return tag === 9
      if (type === 1) return n === 3 ? Number(view.getBigInt64(at)) : number(at, 2 ** n)
      if (type === 2) return n === 2 ? view.getFloat32(at) : view.getFloat64(at)
      if (type === 3) return new Date((view.getFloat64(at) + 978307200) * 1000).toISOString()
      if (n === 15) {
        const size = 2 ** (input[at++] & 15)
        n = number(at, size)
        at += size
      }
      if (n > 4096) throw Error()
      if (type === 5 || type === 6) return new TextDecoder(type === 6 ? 'utf-16be' : 'utf-8').decode(input.subarray(at, at + n * (type === 6 ? 2 : 1)))
      const child = (j: number) => value(number(at + j * ref, ref), depth + 1)
      if (type === 10) return Array.from({ length: n }, (_, j) => child(j))
      if (type === 13) return Object.fromEntries(Array.from({ length: n }, (_, j) => [child(j), child(n + j)]))
      return null
    }
    return obj(value(number(tail + 16, 8)))
  } catch { return {} }
}

function xml(s: string): unknown {
  const tokens = [...s.matchAll(/<(\/?(?:dict|array)|(?:true|false)\s*\/)>|<(key|integer|real|string|date)>([^<]*)<\/\2>/g)]
  let i = 0
  function next(depth: number): unknown {
    if (depth > 24 || i > 4096) throw Error()
    const [, tag, type, body] = tokens[i++]
    if (tag === 'dict' || tag === 'array') {
      const list: unknown[] = []
      const pairs: [string, unknown][] = []
      while (tokens[i]?.[1] !== '/' + tag) {
        if (tag === 'dict') pairs.push([String(next(depth + 1)), next(depth + 1)])
        else list.push(next(depth + 1))
      }
      i++
      return tag === 'dict' ? Object.fromEntries(pairs) : list
    }
    if (type) return type === 'integer' || type === 'real' ? Number(body) : unescapeXml(body)
    return tag.startsWith('true')
  }
  return next(0)
}
