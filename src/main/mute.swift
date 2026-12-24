// Mayorly: turns this Mac's sound off for an eye break in force mode and gives it back (MAYOR-90), whatever
// becomes of Mayorly meanwhile. One word a line on stdin, and for each a line on stdout, JSON:
//   on    the output in use goes silent, and so does one that comes into use meanwhile: {"on":"muted"}.
//         {"on":"before"}: it was silent already, and stays so. {"on":"cannot"}: it has neither a mute nor a volume
//         of its own, as a TV or most monitors have not.
//   off   the sound is back: {"off":"back"}. {"off":"theirs"}: the person changed it meanwhile, which stands.
//         {"off":"nothing"}: nothing was held. {"off":"away"}: an output of these is not there to be given back, as
//         headphones in their case, which keep their mute. It is as soon as it is, and one of the first two says so.
// Nobody says off for half a minute: it is as if somebody had. The end of stdin is Mayorly quitting or falling over:
// the sound comes back, and this is gone.
//   mute <note>   a file with a line for each output that is off by this: there before it goes silent, and gone as
//                 it is back. What it says at the start was left by one that was cut off, as when the power went,
//                 and is given back first.
// It plays nothing, hears nothing and needs no permission.
import CoreAudio
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)
// Mayorly gone, there is nobody to read this; a line nobody takes must not end it before the sound is back.
signal(SIGPIPE, SIG_IGN)

let system = AudioObjectID(kAudioObjectSystemObject)

func address(_ s: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal, _ element: AudioObjectPropertyElement = kAudioObjectPropertyElementMain) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(mSelector: s, mScope: scope, mElement: element)
}

/** The output the system plays through now. */
func output() -> AudioObjectID? {
  var a = address(kAudioHardwarePropertyDefaultOutputDevice), id = AudioObjectID(0), size = UInt32(MemoryLayout<AudioObjectID>.size)
  return AudioObjectGetPropertyData(system, &a, 0, nil, &size, &id) == noErr && id != 0 ? id : nil
}

/** Its name for good, which the number is not: that changes with every plug. */
func uid(_ id: AudioObjectID) -> String? {
  var a = address(kAudioDevicePropertyDeviceUID), size = UInt32(MemoryLayout<CFString?>.size)
  var name: Unmanaged<CFString>?
  guard withUnsafeMutablePointer(to: &name, { AudioObjectGetPropertyData(id, &a, 0, nil, &size, $0) }) == noErr, let name else { return nil }
  return name.takeRetainedValue() as String
}

func device(_ name: String) -> AudioObjectID? {
  var a = address(kAudioHardwarePropertyDevices), size = UInt32(0)
  guard AudioObjectGetPropertyDataSize(system, &a, 0, nil, &size) == noErr else { return nil }
  var all = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(system, &a, 0, nil, &size, &all) == noErr else { return nil }
  return all.first { uid($0) == name }
}

/** What silences an output: its mute, or its volume where it has none. */
struct Dial {
  let device: AudioObjectID
  let mutes: Bool
  /** The whole output, or its channels one by one. */
  let elements: [AudioObjectPropertyElement]

  init?(_ device: AudioObjectID) {
    for mutes in [true, false] {
      let can = Dial.settable(device, mutes, [kAudioObjectPropertyElementMain])
      let elements = can.isEmpty ? Dial.settable(device, mutes, [1, 2]) : can
      if !elements.isEmpty {
        self.device = device
        self.mutes = mutes
        self.elements = elements
        return
      }
    }
    return nil
  }

  private static func at(_ mutes: Bool, _ e: AudioObjectPropertyElement) -> AudioObjectPropertyAddress {
    address(mutes ? kAudioDevicePropertyMute : kAudioDevicePropertyVolumeScalar, kAudioObjectPropertyScopeOutput, e)
  }
  private static func settable(_ device: AudioObjectID, _ mutes: Bool, _ elements: [AudioObjectPropertyElement]) -> [AudioObjectPropertyElement] {
    elements.filter {
      var a = at(mutes, $0), can = DarwinBoolean(false)
      return AudioObjectHasProperty(device, &a) && AudioObjectIsPropertySettable(device, &a, &can) == noErr && can.boolValue
    }
  }

  /** How loud each is: 0 is silent. A mute is all or nothing. Nil: nobody can say, as of an output that has gone. */
  var levels: [Float32]? {
    var all: [Float32] = []
    for e in elements {
      var a = Dial.at(mutes, e), mute = UInt32(0), volume = Float32(0), size = UInt32(4)
      guard (mutes ? AudioObjectGetPropertyData(device, &a, 0, nil, &size, &mute) : AudioObjectGetPropertyData(device, &a, 0, nil, &size, &volume)) == noErr else { return nil }
      all.append(mutes ? (mute == 0 ? 1 : 0) : volume)
    }
    return all
  }
  var silent: Bool? { levels.map { $0.allSatisfy { $0 < 0.001 } } }

  @discardableResult
  func set(_ to: [Float32]) -> Bool {
    zip(elements, to).map { e, level -> Bool in
      var a = Dial.at(mutes, e)
      if mutes {
        var v = UInt32(level < 0.001 ? 1 : 0)
        return AudioObjectSetPropertyData(device, &a, 0, nil, UInt32(MemoryLayout<UInt32>.size), &v) == noErr
      }
      var v = level
      return AudioObjectSetPropertyData(device, &a, 0, nil, UInt32(MemoryLayout<Float32>.size), &v) == noErr
    }.contains(true)
  }
}

func say(_ what: String, _ how: String) {
  print("{\"\(what)\":\"\(how)\"}")
}

/** An output that is silent by this, until it is back. */
final class Held {
  /** What it is called, and not its number: that is another one each time it comes back. */
  let name: String
  let mutes: Bool
  /** How loud it was. */
  let was: [Float32]
  var dial: Dial?
  /** It was seen silent. A change lands a moment after it is asked for (AudioHardware.h), and until then the sound being on is nobody's doing. */
  var landed = false
  /** The person turned the sound on again: it is theirs, even if they mute it once more. */
  var theirs = false
  /** The break is over: it comes back as soon as it is there and takes it. */
  var over = false
  /** It was asked on again. */
  var given = false

  init(_ name: String, _ dial: Dial, _ was: [Float32]) {
    self.name = name
    self.dial = dial
    self.mutes = dial.mutes
    self.was = was
  }
  /** As one that was cut off left it. */
  init?(line: Substring) {
    let parts = line.split(separator: ":", maxSplits: 2, omittingEmptySubsequences: false).map(String.init)
    guard parts.count == 3, !parts[2].isEmpty else { return nil }
    name = parts[2]
    mutes = parts[0] == "mute"
    was = parts[1].split(separator: ",").compactMap { Float32($0) }
    landed = true
    over = true
  }
  var line: String { "\(mutes ? "mute" : "volume"):\(mutes ? "" : was.map { String($0) }.joined(separator: ",")):\(name)" }

  /** Whether it is silent; nil while it is not there to say. */
  private func silent() -> Bool? {
    if let s = dial?.silent { return s }
    dial = device(name).flatMap(Dial.init).flatMap { $0.mutes == mutes ? $0 : nil }
    return dial?.silent
  }

  /** Silent once more, not back yet from the break before. */
  func again() -> Bool {
    _ = silent()
    (landed, theirs, over, given) = (false, false, false, false)
    return dial?.set(dial!.elements.map { _ in 0 }) ?? false
  }

  /** One look: how it ended, once it has. */
  func look() -> String? {
    guard let silent = silent(), let dial else { return nil }
    if silent { landed = true } else if landed && !given { theirs = true }
    guard over else { return nil }
    if theirs { return "theirs" }
    // Only what is heard to be back is back.
    if given && !silent { return "back" }
    dial.set(was.count == dial.elements.count ? was : dial.elements.map { _ in mutes ? 1 : 0.5 })
    given = true
    return nil
  }
}

let note = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : ""
var held = ((try? String(contentsOfFile: note, encoding: .utf8)) ?? "").split(separator: "\n").compactMap { Held(line: $0) }

/** Written by this and not by Mayorly, which may be gone: a line left lying would have the next launch undo a mute of the person's own. */
func keep() {
  if held.isEmpty { try? FileManager.default.removeItem(atPath: note) } else { try? held.map(\.line).joined(separator: "\n").write(toFile: note, atomically: true, encoding: .utf8) }
}

/** Between on and off, and which time it is. */
var silent = false
var round = 0
/** The outputs seen in use since: what becomes of one of these is the person's to say. */
var known: Set<String> = []

/** Turns the output in use off, unless it is known. */
func take() -> String? {
  guard let id = output(), let name = uid(id) else { return known.isEmpty ? "cannot" : nil }
  guard known.insert(name).inserted else { return nil }
  if let h = held.first(where: { $0.name == name }) { return h.again() ? "muted" : "cannot" }
  guard let dial = Dial(id), let was = dial.levels else { return "cannot" }
  if dial.silent == true { return "before" }
  held.append(Held(name, dial, was))
  keep()
  if dial.set(was.map { _ in 0 }) { return "muted" }
  held.removeLast()
  keep()
  return "cannot"
}

/** Somebody waits to hear what became of the sound, and how each that is back came to be. */
var asked = false
var became: [String] = []

func answer() {
  asked = false
  say("off", became.contains("back") ? "back" : !became.isEmpty ? "theirs" : held.isEmpty ? "nothing" : "away")
  became = []
}

func look() {
  if silent { _ = take() }
  for h in held {
    guard let how = h.look() else { continue }
    held.removeAll { $0 === h }
    keep()
    became.append(how)
  }
  // What is away says nothing more, and one that comes back later is told of by itself.
  if asked ? held.allSatisfy({ $0.dial == nil }) : !became.isEmpty { answer() }
  if ended && held.isEmpty { exit(0) }
}

let watch = DispatchSource.makeTimerSource(queue: .main)
func every(_ s: Double) { watch.schedule(deadline: .now() + s, repeating: s) }

func on() {
  silent = true
  round += 1
  known = []
  say("on", take() ?? "cannot")
  // Looked at ten times a second: nobody turns the sound on and off again faster.
  every(0.1)
  let mine = round
  // Longer than any break: whatever became of Mayorly, nothing keeps the sound off.
  DispatchQueue.main.asyncAfter(deadline: .now() + 30) { if silent && round == mine { off() } }
}

func off() {
  silent = false
  asked = true
  for h in held { h.over = true }
  every(0.01)
  look()
  look()
  let mine = round
  DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
    if silent || round != mine { return }
    if asked { answer() }
    every(1)
  }
}

/** Mayorly is gone, or this is asked to go. */
var ended = false
func end() {
  if ended { return }
  ended = true
  off()
  // What cannot be given back now stays in the note, for the next launch.
  DispatchQueue.main.asyncAfter(deadline: .now() + 2) { exit(0) }
}

watch.setEventHandler { look() }
every(1)
watch.resume()
if !held.isEmpty { off() }

var typed = Data()
let asks = DispatchSource.makeReadSource(fileDescriptor: STDIN_FILENO, queue: .main)
asks.setEventHandler {
  var bytes = [UInt8](repeating: 0, count: 256)
  let n = read(STDIN_FILENO, &bytes, bytes.count)
  if n <= 0 {
    asks.cancel()
    return end()
  }
  typed.append(contentsOf: bytes[0..<n])
  while let nl = typed.firstIndex(of: 10) {
    let word = String(decoding: typed[typed.startIndex..<nl], as: UTF8.self).trimmingCharacters(in: .whitespaces)
    typed.removeSubrange(typed.startIndex...nl)
    if word == "on" { on() } else if word == "off" { off() }
  }
}
asks.resume()

// Ended by hand, or by the system on its way down.
let ends = [SIGTERM, SIGINT, SIGHUP].map { sig -> DispatchSourceSignal in
  signal(sig, SIG_IGN)
  let s = DispatchSource.makeSignalSource(signal: sig, queue: .main)
  s.setEventHandler { end() }
  s.resume()
  return s
}
withExtendedLifetime(ends) { dispatchMain() }
