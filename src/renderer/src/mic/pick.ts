// Which microphone voice opens. Pure: the page (mic.ts) hands it the inputs there are, whose names it is told before any is opened.

type Input = Pick<MediaDeviceInfo, 'deviceId' | 'label'>

/** A headset over Bluetooth: opening its microphone turns what it plays into the sound of a phone call. */
const BLUETOOTH = /bluetooth|hands-?free/i
/** No microphone in the room: a program's, or what the computer plays. */
const UNREAL = /virtual|aggregate|steam streaming|blackhole|loopback|soundflower|stereo mix|cable output|voicemeeter|nvidia broadcast/i

/** Without Windows' and macOS's names for one of the others ("default", "communications"). */
export const realMics = <T extends Input>(all: T[]): T[] => all.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications')

/**
 * The one to open: the one picked by name while it is here, else the system's own choice, but no Bluetooth headset
 * while there is another microphone, the computer's own first. `id` is undefined for the system's own; `name` is the
 * same for as long as the choice is.
 */
export function pickMic(all: Input[], want: string): { id: string | undefined; name: string } {
  const real = realMics(all)
  const own = all.find((d) => d.deviceId === 'default')
  const others = real.filter((d) => d.label && !BLUETOOTH.test(d.label) && !UNREAL.test(d.label))
  const it = (want && real.find((d) => d.label === want)) || (own && BLUETOOTH.test(own.label) && (others.find((d) => /\(built-in\)/i.test(d.label)) ?? others[0])) || null
  return it ? { id: it.deviceId, name: it.label } : { id: undefined, name: own?.label ?? '' }
}
