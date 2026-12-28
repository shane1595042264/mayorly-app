import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const at = vi.hoisted(() => ({ url: 'https://api.test' }))
vi.mock('./platform', () => ({ web: false, native: true, thisDevice: 'this iPhone', get API_URL() { return at.url } }))
vi.mock('./updater', () => ({ canGoBack: () => false, goBack: async () => {}, restartIntoUpdate: () => {}, useUpdates: () => ({ phase: 'idle' }) }))

import { readReport } from '../shared/crash'
import { reportOf, sendReport } from './report'
import { Broke, NoStart } from './ui/Stopped'

/** As WebKit writes one, with a title in what it says. */
const broken = () => Object.assign(new TypeError('cannot read "Water the ferns"'), { stack: 'row@capacitor://localhost/assets/index-a1b2c3.js:12:3456\nLf@capacitor://localhost/assets/index-a1b2c3.js:8:90' })

afterEach(() => { vi.unstubAllGlobals(); at.url = 'https://api.test' })

describe('a report from the phone', () => {
  it('says where in the code it was, and nothing the error said', () => {
    const r = reportOf(broken(), '\n    at Row (capacitor://localhost/assets/index-a1b2c3.js:20:7)')!
    expect(r).toMatchObject({ platform: 'ios', name: 'TypeError', stack: 'at row (index-a1b2c3.js:12:3456)\nat Lf (index-a1b2c3.js:8:90)\nat Row (index-a1b2c3.js:20:7)' })
    // Taken by the server's own reader as it is, but for a test's commit, which is none.
    expect(readReport(JSON.parse(JSON.stringify(r)))).toEqual({ ...r, commit: '' })
  })

  it('goes to the server with nobody’s name on it, and says what became of it', async () => {
    const asked: { url: string; o: RequestInit }[] = []
    let status = 200
    vi.stubGlobal('fetch', async (url: string, o: RequestInit) => { asked.push({ url, o }); return new Response('{}', { status }) })
    const r = reportOf(broken())!
    expect(await sendReport(r)).toBe('sent')
    expect(asked[0].url).toBe('https://api.test/crash')
    expect(asked[0].o.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(asked[0].o.body).toBe(JSON.stringify(r))
    expect(String(asked[0].o.body)).not.toContain('ferns')
    status = 429
    expect(await sendReport(r)).toBe('enough')
    vi.stubGlobal('fetch', async () => { throw new Error('offline') })
    expect(await sendReport(r)).toBe('failed')
  })

  it('is offered on the screen that says it broke, shown whole, and not sent by being there', () => {
    const fetched = vi.fn()
    vi.stubGlobal('fetch', fetched)
    for (const page of [createElement(Broke, { error: broken() }), createElement(NoStart, { error: broken() })]) {
      const html = renderToStaticMarkup(page)
      expect(html).toContain('Send a report')
      expect(html).toContain('at row (index-a1b2c3.js:12:3456)')
    }
    expect(fetched).not.toHaveBeenCalled()
  })

  it('is not there with no server to take it, or nothing in it to go by', () => {
    expect(reportOf('no')).toBeNull()
    at.url = ''
    expect(reportOf(broken())).toBeNull()
    expect(renderToStaticMarkup(createElement(Broke, { error: broken() }))).not.toContain('Send a report')
  })
})
