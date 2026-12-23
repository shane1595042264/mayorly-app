import { describe, expect, it } from 'vitest'
import { busyLine, busyWhy } from './busy'

const says = (x: object) => busyWhy(busyLine(JSON.stringify({ mic: [], on: false, full: false, awake: false, ...x }))!)

describe('what holds an eye break', () => {
  it('reads a line of the reader and nothing else', () => {
    expect(busyLine('{"mic":["us.zoom.xos"],"on":true,"full":false,"awake":false}')).toEqual({ mic: ['us.zoom.xos'], on: true, full: false, awake: false })
    // A reading that failed says nothing of a call, so it is none.
    expect(busyLine('{"mic":null,"on":false,"full":true,"awake":null,"err":"x"}')).toBeNull()
    for (const junk of ['', 'null', '[]', '{"mic":[]}', 'a line of an error']) expect(busyLine(junk)).toBeNull()
  })

  it('a call: any app with the microphone, by name on a new macOS and Windows, or some app on an old one', () => {
    expect(says({ mic: ['us.zoom.xos'] })).toBe('a call (us.zoom.xos is listening)')
    expect(says({ mic: ['com.google.Chrome.helper'] })).toMatch(/^a call/)
    expect(says({ mic: ['Zoom.exe'] })).toMatch(/^a call/)
    expect(says({ mic: null, on: true })).toBe('a microphone, or a headset that has one, is in use')
    expect(says({ mic: null, on: false })).toBeNull()
    expect(says({})).toBeNull()
  })

  it('listening that is no call holds nothing: Mayorly itself, the system waiting for its name, dictating to an AI', () => {
    expect(says({ mic: ['app.mayorly', 'com.apple.CoreSpeech', 'com.anthropic.claudefordesktop', 'Mayorly.exe'], on: true })).toBeNull()
    expect(says({ mic: ['OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0', 'com.google.GeminiMacOS', 'superwhisper.exe', 'com.superduper.superwhisper'], on: true })).toBeNull()
    expect(says({ mic: ['com.apple.CoreSpeech', 'us.zoom.xos'], on: true })).toBe('a call (us.zoom.xos is listening)')
  })

  it('a full screen app that keeps the screen awake holds one; an editor in full screen does not', () => {
    expect(says({ full: true, awake: true })).toBe('a full screen app')
    expect(says({ full: true, awake: false })).toBeNull()
    // Windows does not say who keeps the screen awake: whatever covers a whole screen there holds.
    expect(says({ full: true, awake: null })).toBe('a full screen app')
    expect(says({ full: false, awake: true })).toBeNull()
  })
})
