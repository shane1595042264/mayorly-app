// Mayorly: whether macOS guards the keyboard now (MAYOR-87). While any program has the cursor in a password box, one in
// a browser without a window included, macOS gives no other program a shortcut made of Option, or Option and Shift, with
// a key that types something. Mayorly says so in Settings, and the pet does when such a press seems to have been held
// back (src/shared/keyguard.ts). A line of JSON whenever something changed, and nothing in between:
//   {"guard":true}               the keyboard is guarded now, or no longer
//   {"running":["voiceover"]}    of the programs given with --apps, by bundle id, those running now ("voiceover" is no app)
//   {"option":1,"since":5230}    while it is guarded, a key or two went down with Option held and neither Control nor
//                                Cmd: how many, and the milliseconds since the last key that was no such press
//   {"typed":true}               a key after those without Option, or several at once: somebody is writing
// And, asked with a line that says "windows" (MAYOR-114: lightning that hits them), where the windows are, the one in
// front first, Mayorly's own left out: their frames alone, never whose they are or what they are called.
//   {"windows":[[x,y,width,height],...]}
// It counts key presses and never learns which key: it asks for no permission, taps no events, and says nothing of
// presses without Option but that one line. Gone when Mayorly is.
//
//   keyguard --parent 123 --apps com.knollsoft.Rectangle,voiceover
//   keyguard --once --apps ...    how things stand, then quit
import AppKit
import Carbon

setvbuf(stdout, nil, _IOLBF, 0)

func argument(_ name: String) -> String? {
  let a = CommandLine.arguments
  guard let i = a.firstIndex(of: name), i + 1 < a.count else { return nil }
  return a[i + 1]
}
let parent = argument("--parent").flatMap { pid_t($0) }
let apps = (argument("--apps") ?? "").split(separator: ",").map(String.init)

func say(_ line: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: line, options: [.sortedKeys]), let text = String(data: data, encoding: .utf8) else { return }
  print(text)
}

/** Seconds between two looks: at whether the keyboard is guarded, and, while it is, at whether Option is held. A quick press is over in a tenth of one. */
let calm = 0.4, close = 0.05
/** macOS tells at once which modifiers are held, but counts the keys pressed only twice a second: a press is heard of this much later at most. */
let late = 0.5
let source = CGEventSourceStateID.combinedSessionState
func uptime() -> TimeInterval { ProcessInfo.processInfo.systemUptime }
func presses() -> UInt32 { CGEventSource.counterForEventType(source, eventType: .keyDown) }

/** Behind the lock the login window's own password box guards the keyboard, and nobody presses a shortcut. */
var lockedAt = -1.0, wasLocked = false
func locked(_ now: TimeInterval) -> Bool {
  if now - lockedAt < 1 { return wasLocked }
  lockedAt = now
  wasLocked = (CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool ?? false
  return wasLocked
}

var guarded: Bool?
var count = presses()
/** When a key last went down that was no shortcut tried, by the time the Mac has been up. */
var last = 0.0
/** When Option was last seen held by itself, and when Control or Cmd was, with it or without. */
var alone = -1.0, other = -1.0
/** Presses with Option were told of, and no key without it since. */
var tried = false
var timer: Timer?

func look() {
  if let parent, getppid() != parent { exit(0) }
  let now = uptime()
  let on = IsSecureEventInputEnabled() && !locked(now)
  if on != guarded {
    guarded = on
    say(["guard": on])
    count = presses()
    last = now - CGEventSource.secondsSinceLastEventType(source, eventType: .keyDown)
    alone = -1
    other = -1
    tried = false
    pace(on ? close : calm)
    return
  }
  guard on else { return }
  let flags = CGEventSource.flagsState(source)
  if !flags.isDisjoint(with: [.maskControl, .maskCommand]) { other = now } else if flags.contains(.maskAlternate) { alone = now }
  let n = presses()
  guard n != count else { return }
  // These went down since the count before: with Option, when that was held meanwhile and neither of the others was.
  let before = now - late - 2 * close
  // Nobody presses a shortcut three times in half a second: that is writing, or a cursor moved by its words.
  if alone > before && other < before && n &- count <= 2 {
    // Somebody whose shortcut does nothing tries again: the first try must not count as writing before the second.
    say(["option": Int(n &- count), "since": Int(max(0, now - last) * 1000)])
    tried = true
  } else {
    if tried { say(["typed": true]) }
    tried = false
    last = now
  }
  count = n
}

func pace(_ seconds: Double) {
  timer?.invalidate()
  let t = Timer(timeInterval: seconds, repeats: true) { _ in autoreleasepool { look() } }
  t.tolerance = seconds / 5
  timer = t
  RunLoop.main.add(t, forMode: .common)
}

var running: [String]?
func programs() {
  let now = apps.filter { $0 == "voiceover" ? NSWorkspace.shared.isVoiceOverEnabled : !NSRunningApplication.runningApplications(withBundleIdentifier: $0).isEmpty }
  if now == running { return }
  running = now
  say(["running": now])
}

func windows() {
  let list = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
  let frames: [[Int]] = list.compactMap { w in
    guard (w[kCGWindowLayer as String] as? Int) == 0, (w[kCGWindowAlpha as String] as? Double ?? 1) > 0.05,
      (w[kCGWindowOwnerPID as String] as? pid_t) != parent,
      let b = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b), r.width > 40, r.height > 40
    else { return nil }
    return [Int(r.minX), Int(r.minY), Int(r.width), Int(r.height)]
  }
  say(["windows": Array(frames.prefix(12))])
}
// Nothing more comes once Mayorly has let go of its end.
FileHandle.standardInput.readabilityHandler = { h in
  let data = h.availableData
  if data.isEmpty { h.readabilityHandler = nil; return }
  if String(data: data, encoding: .utf8)?.contains("windows") == true { DispatchQueue.main.async { autoreleasepool { windows() } } }
}

// However busy the Mac is, its looks have to come in time.
pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0)

if CommandLine.arguments.contains("--once") {
  say(["guard": IsSecureEventInputEnabled()])
  programs()
  exit(0)
}
programs()
look()
let slow = Timer(timeInterval: 5, repeats: true) { _ in autoreleasepool { programs() } }
slow.tolerance = 1
RunLoop.main.add(slow, forMode: .common)
RunLoop.main.run()
