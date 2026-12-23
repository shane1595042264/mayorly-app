// Mayorly: whether you are in a call or behind something full screen, for the eye break (MAYOR-76),
// which must never land on either, and for voice, which sends nothing that is said in a call. Every --every ms
// one line on stdout, JSON (with --every 0 no timer runs); with --ask, one more at once for each line on stdin,
// and the end of those is the end of this:
//   {"mic":["us.zoom.xos"],"on":true,"full":false,"awake":false}
// mic: the bundle ids of the apps reading a microphone now (null before macOS 14.2, which does not say
// whose), on: some microphone is on, full: the app in front covers a whole display, its menu bar too,
// awake: that app keeps the display awake, or a display is mirrored (a projector, a TV, AirPlay), since
// slides in a browser do not. It reads properties the system gives any app: it opens no
// microphone, takes no picture, reads no window's name and needs no permission. Gone when Mayorly is.
import AppKit
import CoreAudio
import Foundation
import IOKit.pwr_mgt

setvbuf(stdout, nil, _IOLBF, 0)

func argument(_ name: String) -> Int? {
  let a = CommandLine.arguments
  guard let i = a.firstIndex(of: name), i + 1 < a.count else { return nil }
  return Int(a[i + 1])
}
let parent = argument("--parent").map { pid_t($0) }
let every = argument("--every").map { $0 == 0 ? 0 : max(200, $0) } ?? 1000
let once = CommandLine.arguments.contains("--once")
let ask = CommandLine.arguments.contains("--ask")

func address(_ s: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(mSelector: s, mScope: scope, mElement: kAudioObjectPropertyElementMain)
}
func objects(_ s: AudioObjectPropertySelector) -> [AudioObjectID]? {
  var a = address(s), size = UInt32(0)
  let system = AudioObjectID(kAudioObjectSystemObject)
  guard AudioObjectGetPropertyDataSize(system, &a, 0, nil, &size) == noErr else { return nil }
  var out = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(system, &a, 0, nil, &size, &out) == noErr else { return nil }
  return out
}
func flag(_ id: AudioObjectID, _ s: AudioObjectPropertySelector) -> Bool {
  var a = address(s), v = UInt32(0), size = UInt32(MemoryLayout<UInt32>.size)
  return AudioObjectGetPropertyData(id, &a, 0, nil, &size, &v) == noErr && v != 0
}
func hasInput(_ id: AudioObjectID) -> Bool {
  var a = address(kAudioDevicePropertyStreams, kAudioObjectPropertyScopeInput), size = UInt32(0)
  return AudioObjectGetPropertyDataSize(id, &a, 0, nil, &size) == noErr && size > 0
}

@available(macOS 14.2, *)
func bundle(_ process: AudioObjectID) -> String {
  var a = address(kAudioProcessPropertyBundleID), size = UInt32(MemoryLayout<CFString?>.size)
  var id: Unmanaged<CFString>?
  let got = withUnsafeMutablePointer(to: &id) { AudioObjectGetPropertyData(process, &a, 0, nil, &size, $0) }
  guard got == noErr, let id else { return "?" }
  return id.takeRetainedValue() as String
}

/** The apps reading a microphone now; null where the system does not say whose it is. */
func listeners() -> [String]? {
  guard #available(macOS 14.2, *), let processes = objects(kAudioHardwarePropertyProcessObjectList) else { return nil }
  return processes.filter { flag($0, kAudioProcessPropertyIsRunningInput) }.map(bundle)
}

/** The processes that keep the display awake. */
func wakers() -> Set<pid_t> {
  var raw: Unmanaged<CFDictionary>?
  guard IOPMCopyAssertionsByProcess(&raw) == kIOReturnSuccess, let all = raw?.takeRetainedValue() as? [NSNumber: [[String: Any]]] else { return [] }
  let kinds: Set<String> = ["PreventUserIdleDisplaySleep", "NoDisplaySleepAssertion"]
  return Set(all.filter { $0.value.contains { kinds.contains($0["AssertType"] as? String ?? "") } }.map { $0.key.int32Value })
}

/** Whether a window of the app in front covers a whole display with no menu bar on it. */
func covers(_ front: pid_t) -> Bool {
  var n: UInt32 = 0
  var ids = [CGDirectDisplayID](repeating: 0, count: 16)
  guard CGGetActiveDisplayList(16, &ids, &n) == .success else { return false }
  let displays = ids.prefix(Int(n)).map { CGDisplayBounds($0) }
  let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
  func rect(_ w: [String: Any]) -> CGRect { (w[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) } ?? .zero }
  let mine = list.filter { ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == front }.map(rect)
  let bars = list.filter { ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 24 }.map(rect)
  return displays.contains { d in
    // Under the notch a full screen window starts a little lower than the display.
    !bars.contains { $0.width == d.width && d.intersects($0) } && mine.contains { $0.minX <= d.minX && $0.maxX >= d.maxX && $0.maxY >= d.maxY && $0.minY <= d.minY + 40 }
  }
}

/** Whether a display shows the same as another. */
func mirrored() -> Bool {
  var n: UInt32 = 0
  var ids = [CGDirectDisplayID](repeating: 0, count: 16)
  guard CGGetOnlineDisplayList(16, &ids, &n) == .success else { return false }
  return ids.prefix(Int(n)).contains { CGDisplayIsInMirrorSet($0) != 0 }
}

struct Reading: Encodable {
  let mic: [String]?
  let on: Bool
  let full: Bool
  let awake: Bool
  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: Key.self)
    // null, not a missing key: the reader could not tell.
    try c.encode(mic, forKey: .mic)
    try c.encode(on, forKey: .on)
    try c.encode(full, forKey: .full)
    try c.encode(awake, forKey: .awake)
  }
  enum Key: String, CodingKey { case mic, on, full, awake }
}

func tell() {
  autoreleasepool {
    let mic = listeners()
    let on = mic.map { !$0.isEmpty } ?? (objects(kAudioHardwarePropertyDevices) ?? []).filter(hasInput).contains { flag($0, kAudioDevicePropertyDeviceIsRunningSomewhere) }
    let front = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
    let r = Reading(mic: mic, on: on, full: covers(front), awake: wakers().contains(front) || mirrored())
    if let data = try? JSONEncoder().encode(r), let line = String(data: data, encoding: .utf8) { print(line) }
  }
}

if once {
  tell()
  exit(0)
}
// The app in front is kept current by the run loop, so the readings come from it.
if every > 0 {
  RunLoop.main.add(Timer(timeInterval: Double(every) / 1000, repeats: true) { _ in
    if let parent, getppid() != parent { exit(0) }
    tell()
  }, forMode: .common)
}
let asks = DispatchSource.makeReadSource(fileDescriptor: STDIN_FILENO, queue: .main)
if ask {
  asks.setEventHandler {
    var bytes = [UInt8](repeating: 0, count: 256)
    if read(STDIN_FILENO, &bytes, bytes.count) <= 0 { exit(0) }
    tell()
  }
  asks.resume()
}
tell()
RunLoop.main.run()
