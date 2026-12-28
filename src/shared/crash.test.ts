import { describe, expect, it } from 'vitest'
import { crashReport, crashText, goneReport, readFrame, readReport, sameCrash } from './crash'

const BUILD = { version: '0.1.300', commit: '4c9a1f3' }

/** An error as an engine makes one, with the stack it is given behind its message. */
const thrown = (message: string, frames: string[], over: Record<string, unknown> = {}) =>
  Object.assign(new Error(message), { stack: `Error: ${message}\n${frames.map((f) => `    ${f}`).join('\n')}`, ...over })

const report = (e: unknown, within?: string) => crashReport(e, BUILD, 'mac', within)
/** All that would leave the device. */
const out = (e: unknown, within?: string) => JSON.stringify(report(e, within))

const RUN = 'at Engine.run (file:///Users/pat.fern/Applications/Mayorly.app/Contents/Resources/app.asar/out/main/index.js:1204:17)'

describe('what of an error leaves the device', () => {
  it('is its kind, where in the code it was, the version and the system', () => {
    const e = Object.assign(new TypeError('x'), { stack: `TypeError: x\n    ${RUN}\n    at async Object.<anonymous> (C:\\Users\\Pat Fern\\AppData\\Local\\Mayorly\\index.js:88:3)\n    at file:///Users/pat/x.js:9:9\n    at Array.map (<anonymous>)\n    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)` })
    expect(report(e)).toEqual({
      version: '0.1.300', commit: '4c9a1f3', platform: 'mac', name: 'TypeError',
      stack: 'at Engine.run (index.js:1204:17)\nat async Object.<anonymous> (index.js:88:3)\nat x.js:9:9\nat Array.map (native)\nat process.processTicksAndRejections (node:internal/process/task_queues:105:5)',
    })
  })

  it('is never the message, which may hold a title', () => {
    expect(out(thrown("Cannot read properties of undefined (reading 'call the dentist')", [RUN]))).not.toMatch(/dentist|undefined|reading/)
    // Of several lines, one of them written like a frame.
    const nasty = 'could not file it\nat Dentist (ferns.html:3)\nwater the ferns@home.js:1:1\nat notes.js:1'
    expect(report(thrown(nasty, [RUN])).stack).toBe('at Engine.run (index.js:1204:17)')
    // The class it was made with stands before the message, and what Node calls it.
    expect(report(Object.assign(new TypeError(nasty), { stack: `TypeError [ERR_INVALID_ARG_TYPE]: ${nasty}\n    ${RUN}` })).stack).toBe('at Engine.run (index.js:1204:17)')
  })

  it('is never a home folder, nor an address with a token in it', () => {
    const e = thrown('no', [
      RUN,
      'at new Store [as made] (file:///home/pat.fern/dishes/index.js?token=abc123:7:1)',
      'at load (https://pat:hunter2@api.example.com/cal/9f8e7d.ics?key=abc123:1:1)',
      'at open (/Users/pat.fern/Call the dentist.txt:1:1)',
      'at https://example.com/app/index-a1b2.js#pat@example.com:12:3456',
    ])
    expect(report(e).stack).toBe('at Engine.run (index.js:1204:17)\nat new Store (index.js:7:1)\nat index-a1b2.js:12:3456')
    expect(out(e)).not.toMatch(/pat|fern|dishes|abc123|hunter2|9f8e7d|dentist|example/i)
  })

  it('takes a name that is a phrase for no name', () => {
    expect(report(thrown('x', ['at Object.call the dentist (file:///x/index.js:1:2)'])).stack).toBe('at index.js:1:2')
    expect(report(thrown('x', [RUN], { name: 'Call the dentist' })).name).toBe('Error')
    expect(report(thrown('x', [RUN], { name: 'Dentist: 3 PM' })).name).toBe('Error')
  })

  it('says what the system said, by its code', () => {
    expect(report(thrown("ENOSPC: no space left on device, write '/Users/pat/dishes.json'", [RUN], { code: 'ENOSPC' })).name).toBe('ENOSPC')
    expect(report(thrown('x', [RUN], { code: 'call the dentist' })).name).toBe('Error')
    expect(report(Object.assign(new RangeError('x'), { code: 'ENOSPC' })).name).toBe('RangeError')
  })

  it('reads the iPhone\'s stacks, which have no message in them', () => {
    const e = { name: 'TypeError', message: 'run', stack: 'run@capacitor://localhost/assets/index-a1b2.js:12:3456\n@capacitor://localhost/assets/index-a1b2.js:1:2\nmap@[native code]\nglobal code@capacitor://localhost/index.html:3' }
    expect(crashReport(e, BUILD, 'ios').stack).toBe('at run (index-a1b2.js:12:3456)\nat index-a1b2.js:1:2\nat map (native)\nat index.html:3')
  })

  it('has the parts of the screen behind the error\'s own frames', () => {
    const parts = '\n    at TaskRow (file:///Users/pat/assets/index-a1b2.js:4:5)\n    at div\n    at App (file:///Users/pat/assets/index-a1b2.js:6:7)'
    expect(report(thrown('x', [RUN]), parts).stack).toBe('at Engine.run (index.js:1204:17)\nat TaskRow (index-a1b2.js:4:5)\nat App (index-a1b2.js:6:7)')
    // However deep the error's own were, some of the parts are there.
    expect(report(thrown('x', Array(50).fill('at a (x.js:1:1)')), parts).stack.split('\n').slice(-2)).toEqual(['at TaskRow (index-a1b2.js:4:5)', 'at App (index-a1b2.js:6:7)'])
    expect(report(thrown('x', Array(50).fill('at a (x.js:1:1)'))).stack.split('\n')).toHaveLength(30)
  })

  it('is made of anything that can be thrown', () => {
    const trap = Object.defineProperty({}, 'stack', { get: () => { throw new Error('no') } })
    for (const e of [null, undefined, 'call the dentist', 7, {}, { name: 7, message: {}, stack: [] }, trap]) expect(report(e)).toEqual({ ...BUILD, platform: 'mac', name: 'Error', stack: '' })
  })
})

describe('a page the system ended', () => {
  it('is told by its name in our code', () => {
    expect(goneReport('RenderProcessGone', 'page.hud', BUILD, 'windows')).toEqual({ ...BUILD, platform: 'windows', name: 'RenderProcessGone', stack: 'at page.hud (index.html:1)' })
  })
})

describe('a report from a page or a file', () => {
  const good = report(thrown('x', [RUN]))
  it('is what it was', () => {
    expect(readReport(JSON.parse(JSON.stringify(good)))).toEqual(good)
  })
  it('is made again, whatever it says of itself', () => {
    expect(readReport({ ...good, name: 'Call the dentist', commit: 'dishes', stack: `the ferns\n${RUN}`, message: 'water the ferns' })).toEqual({ ...good, name: 'Error', commit: '' })
    for (const no of [null, 'x', [], {}, { ...good, version: 'dishes' }, { ...good, platform: 'the kitchen' }]) expect(readReport(no)).toBeNull()
  })
})

describe('the same crash', () => {
  it('is told by its first frames', () => {
    const [a, b, c, d, e, f] = ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => `at ${n} (x.js:1:1)`)
    expect(sameCrash(report(thrown('dishes', [a, b, c, d, e, f])), report(thrown('ferns', [a, b, c, d, e])))).toBe(true)
    expect(sameCrash(report(thrown('dishes', [a, b])), report(thrown('dishes', [b, a])))).toBe(false)
    expect(sameCrash(report(thrown('x', [a])), { ...report(thrown('x', [a])), version: '0.1.301' })).toBe(false)
  })
})

describe('a report as it is read', () => {
  it('is all of it, and no more', () => {
    expect(crashText(report(thrown('call the dentist', [RUN])))).toBe('Mayorly 0.1.300 (4c9a1f3), macOS\nError\n  at Engine.run (index.js:1204:17)')
    expect(crashText(report('dishes'))).toBe('Mayorly 0.1.300 (4c9a1f3), macOS\nError\n  no place in the code')
  })
})

describe('a line that is no frame', () => {
  it('is none', () => {
    for (const line of ['TypeError: dishes', 'no mail for pat@example.com:12:3', 'at the dentist', 'at 5 (see notes)', '', 'water the ferns:3:4']) expect(readFrame(line)).toBeNull()
  })
})
