// Mayorly: whether you are in a call or behind something full screen, for the eye break (MAYOR-76),
// which must never land on either, and for voice, which sends nothing that is said in a call and rests while the
// speakers play something (MAYOR-94). Every --every ms one line on stdout, JSON (with --every 0 no timer runs); with
// --ask, one more at once for each line on stdin, and the end of those is the end of this. With --sound it looks at
// the sound alone, for voice, which asks nothing of the screen:
//   {"mic":["us.zoom.xos"],"on":true,"full":false,"awake":false,"plays":[{"app":"Spotify","to":"room"}]}
// mic: the bundle ids of the apps reading a microphone now (null before macOS 14.2, which does not say
// whose), on: some microphone is on, full: the app in front covers a whole display, its menu bar too,
// awake: that app keeps the display awake, or a display is mirrored (a projector, a TV, AirPlay), since
// slides in a browser do not. plays: the apps something of which can be heard now, but Mayorly itself, and where it
// comes out: "room", "ears" for headphones, "blue:<its name>" for Bluetooth, which does not say what it is; null before
// macOS 14.2. It reads properties the system gives any app: it opens no microphone, hears nothing of what is played,
// takes no picture, reads no window's name and needs no permission. Gone when Mayorly is.
// With --media it says nothing by itself, and pauses the video somebody watches while an eye break has the screen black
// (MAYOR-115, media.ts). A word a line on stdin, and for each a line on stdout:
//   pause   {"paused":"Safari"}: that app played a video, and was told to pause, as a media key would tell it, but never
//           to start; null: nothing plays that is a video.
//   play    {"played":true}: it goes on; false: it was not stopped by this, or somebody has gone on with it, or nothing was.
// A video is what makes a sound and keeps the display awake; music does not, nor does whoever has a microphone open.
// After 45 s, or when stdin ends, it is as if somebody had said play.
import AppKit
import AudioToolbox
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
let sound = CommandLine.arguments.contains("--sound")
let media = CommandLine.arguments.contains("--media")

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
func has(_ id: AudioObjectID, _ scope: AudioObjectPropertyScope) -> Bool {
  var a = address(kAudioDevicePropertyStreams, scope), size = UInt32(0)
  return AudioObjectGetPropertyDataSize(id, &a, 0, nil, &size) == noErr && size > 0
}
func hasInput(_ id: AudioObjectID) -> Bool { has(id, kAudioObjectPropertyScopeInput) }

func number(_ id: AudioObjectID, _ s: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> UInt32? {
  var a = address(s, scope), v = UInt32(0), size = UInt32(MemoryLayout<UInt32>.size)
  return AudioObjectGetPropertyData(id, &a, 0, nil, &size, &v) == noErr ? v : nil
}
func text(_ id: AudioObjectID, _ s: AudioObjectPropertySelector) -> String? {
  var a = address(s), size = UInt32(MemoryLayout<CFString?>.size)
  var said: Unmanaged<CFString>?
  let got = withUnsafeMutablePointer(to: &said) { AudioObjectGetPropertyData(id, &a, 0, nil, &size, $0) }
  return got == noErr ? said?.takeRetainedValue() as String? : nil
}

@available(macOS 14.2, *)
func bundle(_ process: AudioObjectID) -> String { text(process, kAudioProcessPropertyBundleID) ?? "?" }

/**
 * Whether ChatGPT's Skydive is on. Its program runs all day; what is there only while it is on are its layers over
 * the screen, above every menu bar (25), which the system tells any app, without what is in them.
 */
func skydiving() -> Bool {
  let pids = Set(NSRunningApplication.runningApplications(withBundleIdentifier: "com.openai.sky.dive").map { $0.processIdentifier })
  guard !pids.isEmpty else { return false }
  let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]) ?? []
  return list.contains {
    pids.contains(($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value ?? 0) && (($0[kCGWindowLayer as String] as? NSNumber)?.intValue ?? 0) > 25
  }
}

/**
 * The apps reading a microphone now; null where the system does not say whose it is. An app that takes it with the
 * screen (ScreenCaptureKit) has the system's own replayd read it: Skydive does, and is named here for what it is.
 */
func listeners() -> [String]? {
  guard #available(macOS 14.2, *), let processes = objects(kAudioHardwarePropertyProcessObjectList) else { return nil }
  let ids = processes.filter { flag($0, kAudioProcessPropertyIsRunningInput) }.map(bundle)
  return ids.contains("com.apple.replayd") && skydiving() ? ids.map { $0 == "com.apple.replayd" ? "com.openai.sky.dive" : $0 } : ids
}

struct Player: Encodable, Hashable {
  let app: String
  let to: String
}

func parentOf(_ pid: pid_t) -> pid_t {
  var info = proc_bsdinfo()
  let size = Int32(MemoryLayout<proc_bsdinfo>.size)
  return proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size ? pid_t(info.pbi_ppid) : 0
}

/** Where this output is heard; null where it is not: muted, turned all the way down, or a loop that ends in another program. */
func heardAt(_ device: AudioObjectID) -> String? {
  let out = kAudioObjectPropertyScopeOutput
  let transport = number(device, kAudioDevicePropertyTransportType)
  if transport == kAudioDeviceTransportTypeVirtual || (number(device, kAudioDevicePropertyMute, out) ?? 0) != 0 { return nil }
  var a = address(kAudioHardwareServiceDeviceProperty_VirtualMainVolume, out), level = Float32(1), size = UInt32(MemoryLayout<Float32>.size)
  if AudioObjectHasProperty(device, &a), AudioObjectGetPropertyData(device, &a, 0, nil, &size, &level) == noErr, level <= 0 { return nil }
  // 'hdpn' is what the built-in jack says of itself; the numbers are USB's: headphones, a handset, a headset.
  if number(device, kAudioDevicePropertyDataSource, out) == 0x6864_706e { return "ears" }
  var a2 = address(kAudioDevicePropertyStreams, out), n = UInt32(0)
  guard AudioObjectGetPropertyDataSize(device, &a2, 0, nil, &n) == noErr, n > 0 else { return nil }
  var streams = [AudioObjectID](repeating: 0, count: Int(n) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(device, &a2, 0, nil, &n, &streams) == noErr else { return nil }
  let kinds = streams.compactMap { number($0, kAudioStreamPropertyTerminalType) }
  if !kinds.isEmpty, kinds.allSatisfy({ [kAudioStreamTerminalTypeHeadphones, 0x302, 0x401, 0x402].contains($0) }) { return "ears" }
  if transport == kAudioDeviceTransportTypeBluetooth || transport == kAudioDeviceTransportTypeBluetoothLE { return "blue:" + (text(device, kAudioObjectPropertyName) ?? "") }
  return "room"
}

/** Asked once for each app that plays, since it takes longer than all the rest. */
var names: [pid_t: String] = [:]
func nameOf(_ pid: pid_t) -> String? {
  if names[pid] == nil { names[pid] = NSRunningApplication(processIdentifier: pid)?.localizedName }
  return names[pid]
}

/** The apps with something to be heard now; null where the system does not say whose it is. */
func players() -> [Player]? {
  guard #available(macOS 14.2, *) else { return nil }
  // Mostly nothing plays at all, which is known by a word of each output.
  if let devices = objects(kAudioHardwarePropertyDevices), !devices.contains(where: { flag($0, kAudioDevicePropertyDeviceIsRunningSomewhere) && has($0, kAudioObjectPropertyScopeOutput) }) { return [] }
  guard let processes = objects(kAudioHardwarePropertyProcessObjectList) else { return nil }
  var audible: Set<pid_t>?
  var all = Set<Player>()
  for p in processes where flag(p, kAudioProcessPropertyIsRunningOutput) {
    guard let pid = number(p, kAudioProcessPropertyPID).map({ pid_t(bitPattern: $0) }) else { continue }
    let id = bundle(p)
    let above = parentOf(pid)
    if let parent, pid == parent || above == parent { continue }
    // The clicks and dings of the system are over before anybody could say a word.
    if id.hasPrefix("com.apple.audio.") || id.hasPrefix("com.apple.systemsound") { continue }
    // A browser, and any app made of one, plays from a helper, which goes on with silence: a stream that was muted, a
    // page that has stopped. While there is something to be heard, the app itself says so, to keep the computer awake.
    let helps = id.contains(".helper")
    if helps {
      audible = audible ?? playingAudio()
      if !audible!.contains(above) { continue }
    }
    var a = address(kAudioProcessPropertyDevices, kAudioObjectPropertyScopeOutput), n = UInt32(0)
    guard AudioObjectGetPropertyDataSize(p, &a, 0, nil, &n) == noErr, n > 0 else { continue }
    var devices = [AudioObjectID](repeating: 0, count: Int(n) / MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(p, &a, 0, nil, &n, &devices) == noErr else { continue }
    let app = id == "com.apple.WebKit.GPU" ? "Safari" : nameOf(helps ? above : pid) ?? id
    for d in devices { if let to = heardAt(d) { all.insert(Player(app: app, to: to)) } }
  }
  return all.sorted { ($0.to, $0.app) < ($1.to, $1.app) }
}

/** What keeps the computer awake, by process. */
func assertions() -> [pid_t: [[String: Any]]] {
  var raw: Unmanaged<CFDictionary>?
  guard IOPMCopyAssertionsByProcess(&raw) == kIOReturnSuccess, let all = raw?.takeRetainedValue() as? [NSNumber: [[String: Any]]] else { return [:] }
  return Dictionary(uniqueKeysWithValues: all.map { ($0.key.int32Value, $0.value) })
}
/** Chromium's own word for a page that can be heard, until two seconds after its last sound. */
func playingAudio() -> Set<pid_t> {
  Set(assertions().filter { $0.value.contains { $0["AssertName"] as? String == "Playing audio" } }.keys)
}

/** The processes that keep the display awake. */
func wakers() -> Set<pid_t> {
  let kinds: Set<String> = ["PreventUserIdleDisplaySleep", "NoDisplaySleepAssertion"]
  return Set(assertions().filter { $0.value.contains { kinds.contains($0["AssertType"] as? String ?? "") } }.keys)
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
  let plays: [Player]?
  func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: Key.self)
    // null, not a missing key: the reader could not tell.
    try c.encode(mic, forKey: .mic)
    try c.encode(on, forKey: .on)
    try c.encode(full, forKey: .full)
    try c.encode(awake, forKey: .awake)
    try c.encode(plays, forKey: .plays)
  }
  enum Key: String, CodingKey { case mic, on, full, awake, plays }
}

/** Who listens is wanted when it is asked for, and else only now and then beside who plays. */
var listens: (at: Date, mic: [String]?)?
func tell(_ asked: Bool = true) {
  autoreleasepool {
    if asked || !sound || listens.map({ $0.at.timeIntervalSinceNow < -5 }) ?? true { listens = (Date(), listeners()) }
    let mic = listens!.mic
    let on = mic.map { !$0.isEmpty } ?? (objects(kAudioHardwarePropertyDevices) ?? []).filter(hasInput).contains { flag($0, kAudioDevicePropertyDeviceIsRunningSomewhere) }
    let front = sound ? 0 : NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
    let r = Reading(mic: mic, on: on, full: !sound && covers(front), awake: !sound && (wakers().contains(front) || mirrored()), plays: sound ? players() : nil)
    if let data = try? JSONEncoder().encode(r), let line = String(data: data, encoding: .utf8) { print(line) }
  }
}

/** The apps that play a video now, by process: something of theirs makes a sound, however loud the computer is, and they keep the display awake for it. */
func videos() -> [pid_t: String] {
  guard #available(macOS 14.2, *), let processes = objects(kAudioHardwarePropertyProcessObjectList) else { return [:] }
  let (audible, awake, mics) = (playingAudio(), wakers(), Set(listeners() ?? []))
  let webkit = awake.contains { pid in
    var name = [CChar](repeating: 0, count: 256)
    proc_name(pid, &name, 256)
    let n = String(cString: name)
    return n.hasPrefix("com.apple.WebKit") || n.hasPrefix("Safari")
  }
  var out: [pid_t: String] = [:]
  for p in processes where flag(p, kAudioProcessPropertyIsRunningOutput) {
    guard let pid = number(p, kAudioProcessPropertyPID).map({ pid_t(bitPattern: $0) }) else { continue }
    let id = bundle(p), above = parentOf(pid)
    if let parent, pid == parent || above == parent { continue }
    if mics.contains(id) || ["com.spotify.client", "com.apple.Music", "com.apple.podcasts"].contains(where: { id.hasPrefix($0) }) { continue }
    if id == "com.apple.WebKit.GPU" {
      if webkit { out[pid] = "Safari" }
    } else if id.contains(".helper") {
      if audible.contains(above), awake.contains(above) || awake.contains(pid) { out[above] = nameOf(above) ?? id }
    } else if awake.contains(pid) {
      out[pid] = nameOf(pid) ?? id
    }
  }
  return out
}

/** The system's own word to whatever plays, as the media keys give it, but one that says which: 0 is play, 1 is pause. */
func command(_ which: UInt32) -> Bool {
  typealias Send = @convention(c) (UInt32, CFDictionary?) -> Bool
  guard let h = dlopen("/System/Library/PrivateFrameworks/MediaRemote.framework/MediaRemote", RTLD_NOW), let f = dlsym(h, "MRMediaRemoteSendCommand") else { return false }
  return unsafeBitCast(f, to: Send.self)(which, nil)
}

func answer(_ line: [String: Any]) {
  if let data = try? JSONSerialization.data(withJSONObject: line), let text = String(data: data, encoding: .utf8) { print(text) }
}

if media {
  var held: (apps: Set<pid_t>, at: Date)?
  var leaving = false
  /** On again, once what was paused has gone quiet: Chromium says so two seconds late. Still heard after that, it was never stopped by this, or somebody went on with it. */
  func play() {
    guard let h = held else {
      if leaving { exit(0) }
      return answer(["played": false])
    }
    let quiet = Set(videos().keys).isDisjoint(with: h.apps)
    if !quiet, h.at.timeIntervalSinceNow > -3.5 {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { play() }
      return
    }
    held = nil
    answer(["played": quiet && command(0)])
    // The word is on its way for a moment.
    if leaving { DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { exit(0) } }
  }
  func pause() {
    let now = videos()
    guard held == nil, !now.isEmpty, command(1) else { return answer(["paused": NSNull()]) }
    held = (Set(now.keys), Date())
    answer(["paused": now.values.sorted().joined(separator: ", ")])
    let at = held!.at
    DispatchQueue.main.asyncAfter(deadline: .now() + 45) { if held?.at == at { play() } }
  }
  let words = DispatchSource.makeReadSource(fileDescriptor: STDIN_FILENO, queue: .main)
  words.setEventHandler {
    var bytes = [UInt8](repeating: 0, count: 256)
    let n = read(STDIN_FILENO, &bytes, bytes.count)
    if n <= 0 {
      words.cancel()
      leaving = true
      return play()
    }
    for word in String(decoding: bytes.prefix(n), as: UTF8.self).split(separator: "\n") { word == "pause" ? pause() : play() }
  }
  words.resume()
  answer(["ready": true])
  RunLoop.main.run()
}

if once {
  tell()
  exit(0)
}
// The app in front is kept current by the run loop, so the readings come from it.
if every > 0 {
  RunLoop.main.add(Timer(timeInterval: Double(every) / 1000, repeats: true) { _ in
    if let parent, getppid() != parent { exit(0) }
    tell(false)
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
