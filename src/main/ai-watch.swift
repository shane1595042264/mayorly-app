// Mayorly's watcher on a Mac: a prompt you send an AI in a desktop app that tells no hook of it
// (Claude's chat, Gemini), seen the way a person sees it: the app shows a Stop button near the box
// you type in while it answers. This is only the eye. Every reading goes to Mayorly as a line of
// JSON, and Mayorly decides what a prompt is (src/shared/screenwatch.ts, as ai-watch.ps1 does on
// Windows). Reads the app in front, and only the apps it is given, through the Accessibility API:
// the roles of the elements a few containers up from the focused one, and the labels of the buttons
// among them; never what you type, and nothing else of the page. Quits when Mayorly does.
//
//   ai-watch '{"parent":123,"every":800,"apps":{"com.anthropic.claudefordesktop":{"name":"claude-app","stop":["Stop response"]}}}'
//   ai-watch --once '<the same>'     one reading of the app in front, then quit
//   ai-watch --once --pid 456 '<the same>'     one reading of that app, in front or not
//
// Each line: {"t":ms,"trusted":bool,"app":name|null,"pid":n,"busy":bool|null,"page":hash|null}.
// busy is null when the app has no focused element to read, when a reading could not finish and the
// page could not be searched whole either, or when Mayorly may not read it (System Settings, Privacy
// & Security, Accessibility). page names the web page the focus is in (a chat, the Code tab) by a
// hash of its address, never the address; null in a native app. The first line says which of the
// apps are installed: {"hello":1,"trusted":bool,"installed":[names]}.

import AppKit
import ApplicationServices

struct Watched {
  let name: String
  /// The Stop button's labels as given, for a search of the whole page.
  let labels: [String]
  /// The same, lowercased, for matching a label read.
  let stop: Set<String>
}

let given = Array(CommandLine.arguments.dropFirst())
let once = given.contains("--once")
// --once --pid: read that app as if it were in front (a native app keeps its focus behind others).
let only = given.firstIndex(of: "--pid").flatMap { given.indices.contains($0 + 1) ? pid_t(given[$0 + 1]) : nil }
guard let json = given.last(where: { $0.hasPrefix("{") }),
  let config = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any]
else {
  FileHandle.standardError.write(Data("usage: ai-watch [--once] '{\"parent\":pid,\"every\":ms,\"apps\":{bundle id:{\"name\":...,\"stop\":[labels]}}}'\n".utf8))
  exit(2)
}
let parent = (config["parent"] as? NSNumber)?.int32Value ?? 0
let every = max(200, (config["every"] as? NSNumber)?.doubleValue ?? 800) / 1000
var apps: [String: Watched] = [:]
for (bundle, value) in (config["apps"] as? [String: Any]) ?? [:] {
  guard let o = value as? [String: Any], let name = o["name"] as? String else { continue }
  let labels = ((o["stop"] as? [String]) ?? []).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
  apps[bundle] = Watched(name: name, labels: labels, stop: Set(labels.map { $0.lowercased() }))
}

// One line at a time, so Mayorly reads each as it comes.
setvbuf(stdout, nil, _IOLBF, 0)
// A call to an app that does not answer gives up after a quarter of a second. Set on the system-wide
// element it holds for every call this process makes; set on another element, only for that one.
AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.25)

func say(_ line: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: line), let text = String(data: data, encoding: .utf8) else { return }
  print(text)
}

// An element's role and children, in one round trip to its app; a button's labels in a second, so
// nothing but a button's label is read.
let shape = [kAXRoleAttribute, kAXChildrenAttribute] as CFArray
let labelNames = [kAXDescriptionAttribute, kAXTitleAttribute, kAXHelpAttribute] as CFArray

func read(_ e: AXUIElement, _ wanted: CFArray) -> [AnyObject?]? {
  var out: CFArray?
  guard AXUIElementCopyMultipleAttributeValues(e, wanted, AXCopyMultipleAttributeOptions(rawValue: 0), &out) == .success,
    let values = out as [AnyObject]?
  else { return nil }
  return values.map { v in
    // An attribute the element does not have comes back as an AXValue holding the error.
    if CFGetTypeID(v) == AXValueGetTypeID(), AXValueGetType(v as! AXValue) == .axError { return nil }
    return v
  }
}

func element(_ v: CFTypeRef?) -> AXUIElement? {
  guard let v = v, CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
  return (v as! AXUIElement)
}

/// The element's container, and whether that was an answer: no container at the top of the tree is
/// one; an app that did not answer is not.
func parentOf(_ e: AXUIElement) -> (AXUIElement?, Bool) {
  var v: CFTypeRef?
  let err = AXUIElementCopyAttributeValue(e, kAXParentAttribute as CFString, &v)
  if err == .success { return (element(v), true) }
  return (nil, err == .noValue || err == .attributeUnsupported)
}

/// The web page the element sits in: its nearest web area, which Chromium (Claude's app) has and a
/// native app does not.
let upward = [kAXRoleAttribute, kAXParentAttribute] as CFArray

func pageOf(_ e: AXUIElement, by deadline: Date) -> AXUIElement? {
  var at: AXUIElement? = e
  for _ in 0..<64 {
    guard let here = at, Date() < deadline, let v = read(here, upward) else { return nil }
    if (v[0] as? String) == "AXWebArea" { return here }
    at = element(v[1])
  }
  return nil
}

/// The first web page in a window, a few containers down at most.
func pageIn(_ window: AXUIElement, by deadline: Date) -> AXUIElement? {
  var queue = [window]
  var i = 0
  while i < queue.count, i < 200, Date() < deadline {
    let e = queue[i]
    i += 1
    guard let v = read(e, shape) else { continue }
    if (v[0] as? String) == "AXWebArea" { return e }
    queue += (v[1] as? [AXUIElement]) ?? []
  }
  return nil
}

/// A name for the page, so going from one view of the app to another (a chat, the Code tab) reads
/// as leaving one and coming to the other: a hash of its address without the query, never the address.
func pageName(_ page: AXUIElement) -> String? {
  var v: CFTypeRef?
  guard AXUIElementCopyAttributeValue(page, kAXURLAttribute as CFString, &v) == .success, let url = v as? URL else { return nil }
  var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
  parts?.query = nil
  parts?.fragment = nil
  var h: UInt64 = 0xcbf2_9ce4_8422_2325
  for b in (parts?.string ?? url.absoluteString).utf8 {
    h ^= UInt64(b)
    h = h &* 0x0000_0100_0000_01b3
  }
  return String(h, radix: 16)
}

/// Whether a button says one of the Stop labels.
func says(_ button: AXUIElement, _ w: Watched) -> Bool {
  guard let said = read(button, labelNames) else { return false }
  return said.contains { v in (v as? String).map { w.stop.contains($0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()) } ?? false }
}

/// The page searched whole for a button on screen with one of the Stop labels, as VoiceOver's rotor
/// searches it: one round trip, which Chromium (Claude's app) answers in a few milliseconds whatever
/// the page's size. nil without a page (a native app), or when the app does not answer.
func searchPage(_ page: AXUIElement?, _ w: Watched, by deadline: Date) -> Bool? {
  guard let page = page, Date() < deadline else { return nil }
  for label in w.labels {
    let query: [String: Any] = ["AXSearchKey": "AXButtonSearchKey", "AXSearchText": label, "AXDirection": "AXDirectionNext", "AXResultsLimit": 10, "AXVisibleOnly": true]
    var out: CFTypeRef?
    guard AXUIElementCopyParameterizedAttributeValue(page, "AXUIElementsForSearchPredicate" as CFString, query as CFDictionary, &out) == .success else { return nil }
    // The search matches part of a label; only the whole label counts.
    for found in (out as? [AXUIElement]) ?? [] where says(found, w) { return true }
  }
  return false
}

/// Is an answer being written, and on which page: a Stop button near the focused element (the box
/// you type in, or the Send button you clicked), looking a few containers up from it, not through the
/// whole window. With no focused element to read (the focus went with a button the page took away),
/// the page in the focused window is searched whole; nil when there is none.
func look(_ pid: pid_t, _ w: Watched) -> (Bool?, String?) {
  // Well inside the time between readings.
  let deadline = Date().addingTimeInterval(0.5)
  let app = AXUIElementCreateApplication(pid)
  var v: CFTypeRef?
  if AXUIElementCopyAttributeValue(app, kAXFocusedUIElementAttribute as CFString, &v) == .success, let focused = element(v) {
    let page = pageOf(focused, by: deadline)
    return (busy(focused, page, w, by: deadline), page.flatMap(pageName))
  }
  var win: CFTypeRef?
  guard AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &win) == .success, let window = element(win),
    let page = pageIn(window, by: deadline)
  else { return (nil, nil) }
  return (searchPage(page, w, by: deadline.addingTimeInterval(0.2)), pageName(page))
}

/// A search cut short (a big page around the focus, a slow app, an element gone as it was read) is
/// no sign that the button is gone, so it is finished by a search of the whole page, or answers nil.
func busy(_ focused: AXUIElement, _ page: AXUIElement?, _ w: Watched, by deadline: Date) -> Bool? {
  var level: AXUIElement? = focused
  var came: AXUIElement? = nil
  // Elements read in one reading at most, however big the page the focus sits in.
  var budget = 1000
  var whole = true
  walk: for _ in 0..<7 {
    guard let top = level else { break }
    guard let first = read(top, shape) else {
      whole = false
      break
    }
    let role = first[0] as? String ?? ""
    if role == kAXWindowRole || role == kAXApplicationRole { break }
    // This container's elements, less the one searched a level down.
    var queue: [(AXUIElement, [AnyObject?]?)] = [(top, first)]
    var i = 0
    while i < queue.count {
      if budget <= 0 || Date() >= deadline {
        whole = false
        break walk
      }
      let (e, known) = queue[i]
      i += 1
      budget -= 1
      guard let values = known ?? read(e, shape) else {
        whole = false
        continue
      }
      if (values[0] as? String) == kAXButtonRole, says(e, w) { return true }
      for child in (values[1] as? [AXUIElement]) ?? [] {
        if let below = came, CFEqual(child, below) { continue }
        queue.append((child, nil))
      }
    }
    came = top
    let (up, answered) = parentOf(top)
    if !answered {
      whole = false
      break
    }
    level = up
  }
  return whole ? false : searchPage(page, w, by: deadline.addingTimeInterval(0.2))
}

// Chromium (Claude's app is Electron) builds its accessibility tree only when it is asked to. Asked
// again at the next reading until it takes, or the app has no such switch (a native app).
var opened = Set<pid_t>()

// Stamped when the reading is done, as on Windows: what it saw is how things stood then.
func now() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

func reading() -> [String: Any] {
  let trusted = AXIsProcessTrusted()
  let front = only.flatMap { NSRunningApplication(processIdentifier: $0) } ?? NSWorkspace.shared.frontmostApplication
  guard let front = front, let id = front.bundleIdentifier, let watched = apps[id] else {
    return ["t": now(), "trusted": trusted, "app": NSNull()]
  }
  let pid = front.processIdentifier
  var answer: Any = NSNull()
  var page: Any = NSNull()
  if trusted {
    if !opened.contains(pid) {
      let err = AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanTrue)
      if err == .success || err == .attributeUnsupported { opened.insert(pid) }
    }
    let (b, p) = look(pid, watched)
    if let b = b { answer = b }
    if let p = p { page = p }
  }
  return ["t": now(), "trusted": trusted, "app": watched.name, "pid": Int(pid), "busy": answer, "page": page]
}

func parentGone() -> Bool {
  if getppid() == 1 { return true }
  return parent > 0 && kill(parent, 0) != 0 && errno == ESRCH
}

// The workspace learns which app is in front from the run loop, so it runs between readings. Each
// reading and each turn of the run loop drains what it made: a helper that runs for days would
// otherwise keep every reading's leftovers (about 5 KB each, half a gigabyte a day).
autoreleasepool { _ = RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(0.05)) }
if once {
  autoreleasepool { say(reading()) }
  exit(0)
}
let installed = apps.filter { NSWorkspace.shared.urlForApplication(withBundleIdentifier: $0.key) != nil }.map { $0.value.name }.sorted()
say(["hello": 1, "trusted": AXIsProcessTrusted(), "installed": installed])
while true {
  let next = Date().addingTimeInterval(every)
  while Date() < next {
    // A run loop with nothing to wait on returns at once; then the wait is a plain sleep.
    let ran = autoreleasepool { RunLoop.main.run(mode: .default, before: next) }
    if !ran { Thread.sleep(until: next) }
  }
  if parentGone() { exit(0) }
  autoreleasepool { say(reading()) }
}
