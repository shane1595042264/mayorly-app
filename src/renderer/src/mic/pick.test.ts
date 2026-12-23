import { describe, expect, it } from 'vitest'
import { pickMic, realMics } from './pick'

// The names are as Chromium gives them: macOS says how each is connected, Windows only of what is over Bluetooth.
const mics = (...labels: string[]) => [{ deviceId: 'default', label: `Default - ${labels[0]}` }, ...labels.map((label, i) => ({ deviceId: `id${i}`, label }))]
const [AIR, PODS, TEAMS, USB] = ['MacBook Air Microphone (Built-in)', "Someone's AirPods (Bluetooth)", 'Microsoft Teams Audio Device (Virtual)', 'Blue Yeti (b58e:9e84)']

describe('the microphone voice opens', () => {
  it('is the system\'s own choice, or the one picked while it is here', () => {
    expect(pickMic(mics(AIR, TEAMS, USB), '')).toEqual({ id: undefined, name: `Default - ${AIR}` })
    expect(pickMic(mics(AIR, TEAMS, USB), USB)).toEqual({ id: 'id2', name: USB })
    expect(pickMic(mics(AIR, TEAMS), USB).id).toBeUndefined()
    // A headset somebody picked is what they want.
    expect(pickMic(mics(AIR, PODS), PODS).id).toBe('id1')
  })

  it('is no Bluetooth headset while there is another, and never what is no microphone at all', () => {
    expect(pickMic(mics(PODS, TEAMS, USB, AIR), '')).toEqual({ id: 'id3', name: AIR })
    expect(pickMic(mics(PODS, TEAMS, USB), '').id).toBe('id2')
    expect(pickMic(mics(PODS, TEAMS), '')).toEqual({ id: undefined, name: `Default - ${PODS}` })
    const win = mics('Headset (WH-1000XM5 Hands-Free AG Audio) (Bluetooth)', 'Microphone (Steam Streaming Microphone)', 'CABLE Output (VB-Audio Virtual Cable)', 'Microphone Array (Realtek(R) Audio)')
    expect(pickMic(win, '').name).toBe('Microphone Array (Realtek(R) Audio)')
  })

  it('and with none told of, or no names, the system chooses', () => {
    expect(pickMic([], '')).toEqual({ id: undefined, name: '' })
    expect(pickMic(mics('', ''), USB).id).toBeUndefined()
    expect(realMics([...mics(AIR), { deviceId: 'communications', label: `Communications - ${AIR}` }]).map((d) => d.label)).toEqual([AIR])
  })
})
