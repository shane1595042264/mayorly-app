// Mayorly's watcher on a Mac: a prompt you send an AI in a desktop app that tells no hook of it
// (Claude's chat, Gemini), seen the way a person sees it: the app shows a Stop button while it
// answers. This is only the eye. Every reading goes to Mayorly as a line of JSON, and Mayorly decides
// what a prompt is (src/shared/screenwatch.ts, as ai-watch.ps1 does on Windows). Reads the app in
// front, and only the apps it is given, through the Accessibility API, never what you type: in an app
// whose Stop button is on its web page (Claude's app is claude.ai in a window), one search of the page
// in front for a button with that label, as VoiceOver's rotor searches it, the page's address, made
// into a hash before it leaves this program, and, when no Stop button shows, the roles of the
// containers around the focused element, since a menu or dialog open on the page hides the rest of it;
// in an app with controls of its own (Gemini's), the roles of the elements a few containers up from the
// focused one and the labels of the buttons among them. And how long ago a key was last pressed, as
// macOS keeps it for every app (never which key, never where). Quits when Mayorly does.
//
//   ai-watch '{"parent":123,"every":800,"apps":{"com.anthropic.claudefordesktop":{"name":"claude-app","stop":["Stop response"],"page":true,"fresh":["/new","/project/"]}}}'
//   ai-watch --once '<the same>'     one reading of the app in front, then quit
//   ai-watch --once --pid 456 '<the same>'     one reading of that app, in front or not
//
// Each line: {"t":ms,"trusted":bool,"app":name|null,"pid":n,"busy":bool|null,"page":hash|null,"fresh":bool,"key":ms|null}.
// busy is null when the reading cannot tell (no page to search, a menu or dialog open on it, an app
// that did not answer, the focus away from the box you type in, in an app with controls of its own) or
// Mayorly may not read the app (System Settings, Privacy & Security, Accessibility); never false for
// a search that did not finish. page names the web page in front of an app whose Stop button is on its
// page (a chat, the Code tab) by a hash of its address without the query, never the address; null
// elsewhere. fresh: the page is one of the app's pages for a new chat (its `fresh` paths), which its
// first message turns into a page of its own. key: milliseconds since a key was last pressed, in any
// app, null where macOS does not say. The first line says which of the apps are installed:
// {"hello":1,"trusted":bool,"installed":[names]}.

import AppKit
import ApplicationServices

struct Watched {
  let name: String
  /// The Stop button's labels as given, for a search of the page.
  let labels: [String]
  /// The same, lowercased, for matching a label read.
  let stop: Set<String>
  /// The Stop button is on the app's web page, searched whole; else it is one of the app's own
  /// controls, looked for near the focused element.
  let inPage: Bool
  /// Paths of its pages for a new chat: one ending in / is every page under it, another just that page.
  let fresh: [String]
}

let given = Array(CommandLine.arguments.dropFirst())
let once = given.contains("--once")
// --once --pid: read that app as if it were in front.
let only = given.firstIndex(of: "--pid").flatMap { given.indices.contains($0 + 1) ? pid_t(given[$0 + 1]) : nil }
guard let json = given.last(where: { $0.hasPrefix("{") }),
  let config = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any]
else {
  FileHandle.standardError.write(Data("usage: ai-watch [--once] '{\"parent\":pid,\"every\":ms,\"apps\":{bundle id:{\"name\":...,\"stop\":[labels],\"page\":bool,\"fresh\":[paths]}}}'\n".utf8))
  exit(2)
}
let parent = (config["parent"] as? NSNumber)?.int32Value ?? 0
let every = max(200, (config["every"] as? NSNumber)?.doubleValue ?? 800) / 1000
var apps: [String: Watched] = [:]
for (bundle, value) in (config["apps"] as? [String: Any]) ?? [:] {
  guard let o = value as? [String: Any], let name = o["name"] as? String else { continue }
  let labels = ((o["stop"] as? [String]) ?? []).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
  apps[bundle] = Watched(
    name: name, labels: labels, stop: Set(labels.map { $0.lowercased() }),
    inPage: (o["page"] as? Bool) ?? false, fresh: ((o["fresh"] as? [String]) ?? []).filter { $0.hasPrefix("/") })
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
let around = [kAXRoleAttribute, kAXSubroleAttribute, kAXParentAttribute] as CFArray
// What a web page's menu or dialog is to Accessibility (role="menu", "dialog", "alertdialog").
let popupRoles: Set<String> = [kAXMenuRole, kAXMenuItemRole, kAXSheetRole, "AXPopover"]
let popupSubroles: Set<String> = ["AXApplicationDialog", "AXApplicationAlertDialog", kAXDialogSubrole, kAXSystemDialogSubrole]
let textRoles: Set<String> = [kAXTextAreaRole, kAXTextFieldRole, kAXComboBoxRole]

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

func attribute(_ e: AXUIElement, _ name: String) -> CFTypeRef? {
  var v: CFTypeRef?
  return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
}

/// The element's container, and whether that was an answer: no container at the top of the tree is
/// one; an app that did not answer is not.
func parentOf(_ e: AXUIElement) -> (AXUIElement?, Bool) {
  var v: CFTypeRef?
  let err = AXUIElementCopyAttributeValue(e, kAXParentAttribute as CFString, &v)
  if err == .success { return (element(v), true) }
  return (nil, err == .noValue || err == .attributeUnsupported)
}

/// The first web page in the app's window in front, a few containers down at most.
func pageIn(_ app: AXUIElement, by deadline: Date) -> AXUIElement? {
  guard let window = element(attribute(app, kAXFocusedWindowAttribute)) ?? element(attribute(app, kAXMainWindowAttribute)) else { return nil }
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

/// A name for the page, so going from one page of the app to another (a chat, the Code tab) reads as
/// leaving one and coming to the other: a hash of its address without the query, never the address.
/// And whether it is a page for a new chat.
func describe(_ page: AXUIElement, _ w: Watched) -> (String?, Bool) {
  guard let url = attribute(page, kAXURLAttribute) as? URL else { return (nil, false) }
  var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
  parts?.query = nil
  parts?.fragment = nil
  var h: UInt64 = 0xcbf2_9ce4_8422_2325
  for b in (parts?.string ?? url.absoluteString).utf8 {
    h ^= UInt64(b)
    h = h &* 0x0000_0100_0000_01b3
  }
  return (String(h, radix: 16), isFresh(url.path, w.fresh))
}

/// Whether a path is one of these: one ending in / is every path under it, another just that path.
func isFresh(_ path: String, _ paths: [String]) -> Bool {
  paths.contains { p in p.hasSuffix("/") ? path.hasPrefix(p) && path.count > p.count : path == p || path == p + "/" }
}

/// Whether a button says one of the Stop labels; nil when its labels could not be read.
func says(_ button: AXUIElement, _ w: Watched) -> Bool? {
  guard let said = read(button, labelNames) else { return nil }
  return said.contains { v in (v as? String).map { w.stop.contains($0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()) } ?? false }
}

/// The page searched whole for a button on screen with one of the Stop labels, as VoiceOver's rotor
/// searches it: one round trip, which Chromium answers in a few milliseconds whatever the page's size.
/// nil without a page, when the app does not answer, or past the deadline.
func searchPage(_ page: AXUIElement?, _ w: Watched, by deadline: Date) -> Bool? {
  guard let page = page else { return nil }
  var unread = false
  for label in w.labels {
    guard Date() < deadline else { return nil }
    let query: [String: Any] = ["AXSearchKey": "AXButtonSearchKey", "AXSearchText": label, "AXDirection": "AXDirectionNext", "AXResultsLimit": 10, "AXVisibleOnly": true]
    var out: CFTypeRef?
    guard AXUIElementCopyParameterizedAttributeValue(page, "AXUIElementsForSearchPredicate" as CFString, query as CFDictionary, &out) == .success else { return nil }
    // The search matches part of a label; only the whole label counts.
    for found in (out as? [AXUIElement]) ?? [] {
      guard Date() < deadline else { return nil }
      switch says(found, w) {
      case true?: return true
      case nil: unread = true
      default: break
      }
    }
  }
  return unread ? nil : false
}

/// Whether the focus is in a menu or dialog open on the page. Such a popup hides the rest of the page
/// from Accessibility while it is open (aria-hidden), the Stop button with it, so a search that finds
/// no Stop button then says nothing about the answer. False when that cannot be told.
func inPopup(_ app: AXUIElement, by deadline: Date) -> Bool {
  var e = element(attribute(app, kAXFocusedUIElementAttribute))
  var depth = 0
  while let at = e, depth < 40, Date() < deadline {
    guard let v = read(at, around) else { return false }
    let role = v[0] as? String ?? ""
    if popupRoles.contains(role) || popupSubroles.contains(v[1] as? String ?? "") { return true }
    if role == kAXWindowRole || role == kAXApplicationRole { return false }
    e = element(v[2])
    depth += 1
  }
  return false
}

/// A Stop button among the app's own controls near the focused element (the box you type in), looking
/// a few containers up from it, not through the whole window, and not into a web page in it. True when
/// found; false only from the box you type in, after a search that finished, since the app's Stop
/// button sits beside that box and from anywhere else it may be out of reach; else nil.
func nearFocus(_ focused: AXUIElement, _ w: Watched, by deadline: Date) -> Bool? {
  var level: AXUIElement? = focused
  var came: AXUIElement? = nil
  var inBox = false
  // Elements read in one reading at most.
  var budget = 1000
  var whole = true
  walk: for depth in 0..<7 {
    guard let top = level else { break }
    guard let first = read(top, shape) else {
      whole = false
      break
    }
    let role = first[0] as? String ?? ""
    if depth == 0 { inBox = textRoles.contains(role) }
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
      let r = values[0] as? String
      if r == kAXButtonRole {
        switch says(e, w) {
        case true?: return true
        case nil: whole = false
        default: break
        }
      }
      // A web page in the window holds none of the app's own controls.
      if r == "AXWebArea" { continue }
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
  return whole && inBox ? false : nil
}

/// Is an answer being written, on which page, and is it a page for a new chat. Pages are named only in
/// an app whose Stop button is on its page; an app with controls of its own is one page.
func look(_ pid: pid_t, _ w: Watched) -> (Bool?, String?, Bool) {
  // Well inside the time between readings.
  let deadline = Date().addingTimeInterval(0.5)
  let app = AXUIElementCreateApplication(pid)
  if w.inPage {
    let page = pageIn(app, by: deadline)
    let (name, fresh) = page.map { describe($0, w) } ?? (nil, false)
    var busy = searchPage(page, w, by: deadline)
    if busy == false && inPopup(app, by: deadline) { busy = nil }
    return (busy, name, fresh)
  }
  guard let focused = element(attribute(app, kAXFocusedUIElementAttribute)) else { return (nil, nil, false) }
  return (nearFocus(focused, w, by: deadline), nil, false)
}

/// Milliseconds since a key was last pressed, as macOS keeps it for every app (no permission of its
/// own, never which key); nil where it does not say.
func keyAgo() -> Int? {
  let s = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .keyDown)
  guard s.isFinite, s >= 0, s < ProcessInfo.processInfo.systemUptime - 1 else { return nil }
  return Int((s * 1000).rounded())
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
  var fresh = false
  if trusted {
    if !opened.contains(pid) {
      let err = AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanTrue)
      if err == .success || err == .attributeUnsupported { opened.insert(pid) }
    }
    let (b, p, f) = look(pid, watched)
    if let b = b { answer = b }
    if let p = p {
      page = p
      fresh = f
    }
  }
  let key: Any = keyAgo() ?? NSNull()
  return ["t": now(), "trusted": trusted, "app": watched.name, "pid": Int(pid), "busy": answer, "page": page, "fresh": fresh, "key": key]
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
