import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkModels, fetchModels, haveModels, MODELS, MODELS_BYTES } from './models'

// The voice models come once, over a line that may go down, and nothing damaged is ever used.

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const files = { 'big.onnx': Buffer.alloc(300_000, 7), 'small.txt': Buffer.from('tokens') }
const models = Object.entries(files).map(([file, b]) => ({ file, bytes: b.length, sha256: sha(b) }))

let dir = ''
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'voice-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A server of these files. `cut`: the line goes down after so many bytes; `ranges`: it knows how to go on from the middle. */
function server({ cut = Infinity, ranges = true, wrong = '' } = {}) {
  const asked: string[] = []
  const get = (async (url: string, init?: RequestInit) => {
    const name = url.split('/').at(-1)! as keyof typeof files
    const range = (init?.headers as Record<string, string> | undefined)?.Range
    asked.push(`${name}${range ? ` ${range}` : ''}`)
    const from = range && ranges ? Number(/\d+/.exec(range)![0]) : 0
    const body = (name === wrong ? Buffer.alloc(files[name].length, 1) : files[name]).subarray(from)
    const end = Math.min(body.length, cut)
    let sent = 0
    return new Response(new ReadableStream({
      // A piece at a time, as a line gives them. It goes down once something of it is on the disk, however slow that is.
      async pull(c) {
        await new Promise((r) => setTimeout(r, 2))
        if (sent < end) {
          c.enqueue(new Uint8Array(body.subarray(sent, Math.min(end, sent + 65_536))))
          sent += 65_536
        } else if (end < body.length) {
          const part = join(dir, `${name}.part`)
          for (let i = 0; i < 1000 && !(existsSync(part) && statSync(part).size > from); i++) await new Promise((r) => setTimeout(r, 2))
          c.error(new Error('the line went down'))
        } else c.close()
      },
    }), { status: from ? 206 : 200 })
  }) as unknown as typeof fetch
  return { get, asked }
}
const run = (o: { get: typeof fetch; signal?: AbortSignal; stallMs?: number; room?: () => number }) => {
  const parts: number[] = []
  return { parts, done: fetchModels({ dir, progress: (p) => parts.push(p), url: 'https://example.test/voice', models, ...o }) }
}

describe('the voice models', () => {
  it('come once, counted up to all of it, and are there afterwards', async () => {
    const s = server()
    expect(haveModels(dir, models)).toBe(false)
    const { parts, done } = run(s)
    await done
    expect(haveModels(dir, models)).toBe(true)
    expect(parts.at(-1)).toBe(1)
    expect(parts).toEqual([...parts].sort((a, b) => a - b))
    for (const [name, b] of Object.entries(files)) expect(readFileSync(join(dir, name)).equals(b)).toBe(true)
    await run(s).done
    expect(s.asked).toEqual(['big.onnx', 'small.txt'])
  })

  it('go on from where the line went down', async () => {
    await expect(run(server({ cut: 131_072 })).done).rejects.toThrow('the line went down')
    const kept = statSync(join(dir, 'big.onnx.part')).size
    expect(kept).toBeGreaterThan(0)
    expect(haveModels(dir, models)).toBe(false)
    const s = server()
    await run(s).done
    expect(s.asked[0]).toBe(`big.onnx bytes=${kept}-`)
    expect(haveModels(dir, models)).toBe(true)
  })

  it('and from the start where the server knows no middle', async () => {
    await expect(run(server({ cut: 131_072 })).done).rejects.toThrow()
    await run(server({ ranges: false })).done
    expect(haveModels(dir, models)).toBe(true)
  })

  it('what comes through damaged is thrown away and said so', async () => {
    await expect(run(server({ wrong: 'big.onnx' })).done).rejects.toThrow('big.onnx came through damaged')
    expect(existsSync(join(dir, 'big.onnx.part'))).toBe(false)
    // A leftover longer than the file is no beginning of it.
    writeFileSync(join(dir, 'big.onnx.part'), Buffer.alloc(400_000))
    await run(server()).done
    expect(haveModels(dir, models)).toBe(true)
  })

  it('leave a disk with no room for them as it was', async () => {
    const s = server()
    // What is missing, and a hundred million more, for Mayorly's own save above all.
    await expect(run({ ...s, room: () => 100_299_000 }).done).rejects.toThrow('they need 101 MB free on this disk, which has 101')
    expect([s.asked, existsSync(join(dir, 'big.onnx.part'))]).toEqual([[], false])
    // A part that is here already needs no room of its own.
    writeFileSync(join(dir, 'big.onnx.part'), files['big.onnx'].subarray(0, 200_000))
    await run({ ...s, room: () => 100_110_000 }).done
    expect(s.asked).toEqual(['big.onnx bytes=200000-', 'small.txt'])
    rmSync(join(dir, 'big.onnx'))
    // Filled by something else meanwhile: nothing of it stays.
    const full = (async () => new Response(new ReadableStream({ pull: (c) => c.error(Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })) }))) as unknown as typeof fetch
    await expect(run({ get: full }).done).rejects.toThrow('this disk is full')
    expect(existsSync(join(dir, 'big.onnx.part'))).toBe(false)
    // With all of them here there is nothing to make room for.
    await run(s).done
    await run({ ...s, room: () => 0 }).done
  })

  it('damaged on the disk since, are taken away to be fetched again', async () => {
    const s = server()
    await run(s).done
    expect(await checkModels(dir, models)).toBe(0)
    writeFileSync(join(dir, 'big.onnx'), Buffer.alloc(files['big.onnx'].length))
    expect(haveModels(dir, models)).toBe(true)
    expect(await checkModels(dir, models)).toBe(1)
    expect([haveModels(dir, models), existsSync(join(dir, 'small.txt'))]).toEqual([false, true])
    await run(s).done
    expect(s.asked).toEqual(['big.onnx', 'small.txt', 'big.onnx'])
  })

  it('stops when it is turned off, and when nothing comes any more', async () => {
    const never = (async (_u: string, init?: RequestInit) => new Promise<Response>((_, no) => init!.signal!.addEventListener('abort', () => no(init!.signal!.reason)))) as unknown as typeof fetch
    const stop = new AbortController()
    const off = run({ get: never, signal: stop.signal })
    stop.abort(new Error('turned off'))
    await expect(off.done).rejects.toThrow('turned off')
    await expect(run({ get: never, stallMs: 30 }).done).rejects.toThrow('stalled')
    await expect(run({ get: (async () => new Response('no', { status: 404 })) as unknown as typeof fetch }).done).rejects.toThrow('answered 404')
  })

  it('are the six the engine loads, about 163 MB', () => {
    expect(MODELS).toHaveLength(6)
    expect(Math.round(MODELS_BYTES / 1e6)).toBe(164)
    for (const m of MODELS) expect(m.sha256).toMatch(/^[0-9a-f]{64}$/)
  })
})
