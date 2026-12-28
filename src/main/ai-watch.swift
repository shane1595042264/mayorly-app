// Mayorly's watcher on a Mac: a prompt you send an AI in a desktop app that tells no hook of it
// (ChatGPT's app, Claude's chat, Gemini), or on ChatGPT's, Claude's or Gemini's page in a browser without the Mayorly
// extension, seen the way a person sees it: the app shows a Stop button while it
// answers. This is only the eye. Every reading goes to Mayorly as a line of JSON, and Mayorly decides
// what a prompt is (src/shared/screenwatch.ts, as ai-watch.ps1 does on Windows). Reads the app in
// front, and only the apps it is given, through the Accessibility API, never what you type: in an app
// whose Stop button is on its web page (Claude's app is claude.ai in a window), one search of the page
// in front for a button with that label, as VoiceOver's rotor searches it, the page's address, made
// into a hash before it leaves this program, and, when no Stop button shows, the roles of the
// containers around the focused element, since a menu or dialog open on the page hides the rest of it;
// in an app with controls of its own (Gemini's), the roles of what stands beside its message box and the
// labels of the buttons there; and in an app that says in its own menu bar
// whether it is answering (Claude Duet: Stop Claude, in its Chat menu, is on only while Claude
// answers), whether those menu items are on and its window's title, made into a hash too. And how long
// ago a key was last pressed or the mouse clicked, as macOS keeps it for every app (never which key,
// never where). Quits when Mayorly does.
//
//   ai-watch '{"parent":123,"every":800,"apps":{"com.anthropic.claudefordesktop":{"name":"claude-app","stop":["Stop response"],"fresh":["/new","/project/"]}}}'
//   ai-watch --once '<the same>'     one reading of the app in front, then quit
//   ai-watch --once --pid 456 '<the same>'     one reading of that app, in front or not
//
// Each line: {"t":ms,"trusted":bool,"app":name|null,"pid":n,"busy":bool|null,"page":hash|null,"fresh":bool,"key":ms|null}.
// busy is null when the reading cannot tell (no page to search, a menu or dialog open on it, an app
// that did not answer) or
// Mayorly may not read the app (System Settings, Privacy & Security, Accessibility); never false for
// a search that did not finish. page names the web page in front of an app whose Stop button is on its
// page (a chat, the Code tab) by a hash of its address without the query, never the address; null
// elsewhere. fresh: the page is one of the app's pages for a new chat (its `fresh` paths), which its
// first message turns into a page of its own. key: milliseconds since a key was last pressed, in any
// app, null where macOS does not say. The first line says which of the apps are installed:
// {"hello":1,"trusted":bool,"installed":[names]}.
//
// "menus" in the configuration names the apps read by their menu bar:
//   {"com.anthropic.aibo.macOS":{"name":"claude-duet","items":[{"part":"chat","menu":"Chat","item":"Stop Claude"},{"part":"session","menu":"Session","item":"Stop","page":true}],"fresh":["New Claude Code session"]}}
// While one is in front or has the keyboard (its quick entry, over another app), and for ten seconds
// after, since you may leave the moment you press Enter, each of its items is a line of its own:
// {"t":ms,"menu":name,"pid":n,"part":part,"on":bool|null,"page":hash|null,"fresh":bool,"hand":ms|null}.
// page is the window's title for an item that is about the page in front, null for one that is about the
// whole app; hand: milliseconds since a key or the mouse was last pressed, in any app.
//
// "browsers" names the browsers, and "sites" the AIs' pages looked for in them:
//   {"browsers":{"com.apple.Safari":"Safari"},"sites":[{"name":"claude-web","hosts":["claude.ai"],"title":"Claude","find":["Stop"],"stop":["Stop response"],"fresh":["^/new/?$"]}]}
// Of a browser in front its window is asked for the address of the page in front (Chrome's kin give it
// with the window, Safari in its address field), or where there is none for its title (Firefox). Any page
// that is no such site's reads as any other app, and nothing more is asked; but where the window gives no
// address and an AI's page has been in front since this started, the page itself is asked for its own: in
// Firefox at every reading from then on, in Safari while its address field has the cursor.
// On a site's page the line is the same as for an app whose Stop button is on its page, with "hand" as
// well, and "tab": a number for the tab the page is in, the same while its address turns. What counts is
// a Stop button of the page itself that can be pressed, never one in a frame on it (something an AI
// made); and no Stop button says that nothing is being answered only while the page shows a box to type
// in, no dialog's. Of two pages in one window (a split view) it is the one at the window's address, else
// the one with the cursor. A browser whose pages cannot be read until something asks (Chrome's kin,
// Firefox) is asked only with such a page in front. A tab behind another is in no window's tree, so it
// is never read. The hello names those installed: "browsers":[names].
//
// "panels" names the apps whose chat is a page of their own: browsers that have an AI of their own, in a page of
// their own extension, and ChatGPT's app, every window of which is one page at one address:
//   {"at.studio.AsideBrowser":{"name":"aside","scheme":"chrome-extension","host":"<the extension's id>","stop":["Stop"],"fresh":["^/?$"]},
//    "com.openai.codex":{"name":"chatgpt-app","scheme":"app","host":"-","stop":["Stop"],"titled":true,"fresh":["^ChatGPT$"]}}
// "titled": what tells its chats apart is the title the page has (its window's may never change), as a hash too, and
// "fresh" are the titles of a new chat; else it is the address, and "fresh" are patterns of what that has after the #.
// While the cursor is on such a page, also over another app that is in front (Aside's popup only takes the keyboard), that
// is a line of its own, five times a second while somebody is at the keys, since such a popup is opened, asked and left within seconds:
// {"t":ms,"panel":name,"pid":n,"busy":bool|null,"page":hash|null,"fresh":bool,"tab":number,"key":ms|null,"hand":ms|null,"letters":n|null,"hidden":bool,"gone":number|null}.
// "hidden": there is no box on it, and no menu or dialog over it, as while one dictates in ChatGPT's app.
// "letters" is how many letters the box holds, its grey hint counted as some, and never which: that the number changes is
// all that says somebody wrote there. Null while an answer is on. "gone" is the tab of the last page for a new chat, once
// that page is no more: one in another tab still answers when it is asked, one that gave way to a chat's does not.
// What counts there is a button that says Stop to who cannot see it (its label), beside the box; one that has the word
// written on it stops a task further up in the chat.
//
// "boxes" names the apps with controls of their own, and the labels of the Stop button beside their message box:
//   {"com.google.GeminiMacOS":{"name":"gemini-app","stop":["Stop response"]}}
// They are read as those are, in whichever window has the cursor, a small one over another app too, and on a line of the
// same kind; "tab" is the window, and "page" is null, their chats not being told apart.

import AppKit
import ApplicationServices

struct Watched {
  let name: String
  /// What the page is searched for: the Stop button's labels as given, or a word they all have.
  let labels: [String]
  /// The same, lowercased, for matching a label read.
  let stop: Set<String>
  /// Paths of its pages for a new chat: one ending in / is every page under it, another just that page.
  let fresh: [String]
  /// Only a button that shows a picture and has the word as its label counts, not one with the word written on it.
  var pictured = false
}

let given = Array(CommandLine.arguments.dropFirst())
let once = given.contains("--once")
// --once --pid: read that app as if it were in front.
let only = given.firstIndex(of: "--pid").flatMap { given.indices.contains($0 + 1) ? pid_t(given[$0 + 1]) : nil }
guard let json = given.last(where: { $0.hasPrefix("{") }),
  let config = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any]
else {
  FileHandle.standardError.write(Data("usage: ai-watch [--once] '{\"parent\":pid,\"every\":ms,\"apps\":{bundle id:{\"name\":...,\"stop\":[labels],\"fresh\":[paths]}}}'\n".utf8))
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
    fresh: ((o["fresh"] as? [String]) ?? []).filter { $0.hasPrefix("/") })
}
/// The apps with controls of their own.
var boxes: [String: Watched] = [:]
for (bundle, value) in (config["boxes"] as? [String: Any]) ?? [:] {
  guard let o = value as? [String: Any], let name = o["name"] as? String, let stop = o["stop"] as? [String] else { continue }
  boxes[bundle] = Watched(name: name, labels: stop, stop: Set(stop.map { $0.lowercased() }), fresh: [])
}

/// An AI's page in a browser.
struct Site {
  let on: Watched
  let hosts: [String]
  /// What a window's title says of it, for a browser that does not give the address.
  let title: String
  /// Paths of its pages for a new chat, as patterns.
  let fresh: [String]
}
let browsers = (config["browsers"] as? [String: String]) ?? [:]
let sites: [Site] = ((config["sites"] as? [[String: Any]]) ?? []).compactMap { o in
  guard let name = o["name"] as? String, let hosts = o["hosts"] as? [String], let stop = o["stop"] as? [String] else { return nil }
  let on = Watched(name: name, labels: (o["find"] as? [String]) ?? stop, stop: Set(stop.map { $0.lowercased() }), fresh: [])
  return Site(on: on, hosts: hosts, title: (o["title"] as? String) ?? "", fresh: (o["fresh"] as? [String]) ?? [])
}

/// An app whose chat is a page of its own: a browser's own AI, on a page of the browser's own extension, or ChatGPT's app.
struct Panel {
  let on: Watched
  let scheme: String
  /// The extension's id, or whatever the app calls itself in its pages' addresses.
  let host: String
  /// Its chats are told apart by their page's title, their address being one and the same.
  let titled: Bool
  /// Its pages for a new chat, as patterns of what the address has after the #, or of that title.
  let fresh: [String]
}
var panels: [String: Panel] = [:]
for (bundle, value) in (config["panels"] as? [String: Any]) ?? [:] {
  guard let o = value as? [String: Any], let name = o["name"] as? String, let scheme = o["scheme"] as? String, let host = o["host"] as? String, let stop = o["stop"] as? [String] else { continue }
  panels[bundle] = Panel(
    on: Watched(name: name, labels: stop, stop: Set(stop.map { $0.lowercased() }), fresh: [], pictured: true),
    scheme: scheme, host: host, titled: (o["titled"] as? Bool) ?? false, fresh: (o["fresh"] as? [String]) ?? [])
}

/// An app that says in its own menu bar whether it is answering.
struct Menued {
  let name: String
  let items: [(part: String, menu: String, item: String, paged: Bool)]
  /// Titles of its pages for a new session: a window's title that begins with one.
  let fresh: [String]
}
var menued: [String: Menued] = [:]
for (bundle, value) in (config["menus"] as? [String: Any]) ?? [:] {
  guard let o = value as? [String: Any], let name = o["name"] as? String else { continue }
  let items = ((o["items"] as? [[String: Any]]) ?? []).compactMap { i -> (part: String, menu: String, item: String, paged: Bool)? in
    guard let part = i["part"] as? String, let menu = i["menu"] as? String, let item = i["item"] as? String else { return nil }
    return (part, menu, item, (i["page"] as? Bool) ?? false)
  }
  menued[bundle] = Menued(name: name, items: items, fresh: ((o["fresh"] as? [String]) ?? []).filter { !$0.isEmpty })
}

// One line at a time, so Mayorly reads each as it comes.
setvbuf(stdout, nil, _IOLBF, 0)
// A call to an app that does not answer gives up after a quarter of a second. Set on the system-wide
// element it holds for every call this process makes; set on another element, only for that one.
AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.25)
// macOS says which app has the keyboard only to a program the window server knows, and refuses any other with an error.
// Asking it for a window, any at all, makes this one known.
_ = CGWindowListCopyWindowInfo([.optionIncludingWindow], 1)

func say(_ line: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: line), let text = String(data: data, encoding: .utf8) else { return }
  print(text)
}

// An element's role and children, in one round trip to its app; a button's labels in a second, so
// nothing but a button's label is read.
let shape = [kAXRoleAttribute, kAXChildrenAttribute] as CFArray
let labelNames = [kAXDescriptionAttribute, kAXTitleAttribute, kAXHelpAttribute] as CFArray
let labelAlone = [kAXDescriptionAttribute] as CFArray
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

/// The app's window in front.
func windowOf(_ app: AXUIElement) -> AXUIElement? {
  element(attribute(app, kAXFocusedWindowAttribute)) ?? element(attribute(app, kAXMainWindowAttribute))
}

/// The first web page in the app's window in front, a few containers down at most.
func pageIn(_ app: AXUIElement, by deadline: Date) -> AXUIElement? {
  guard let window = windowOf(app) else { return nil }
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
  return (numberOf(url), isFresh(url.path, w.fresh))
}

/// An address, without its query, as a number.
func numberOf(_ url: URL) -> String {
  var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
  parts?.query = nil
  parts?.fragment = nil
  return hash(parts?.string ?? url.absoluteString)
}

/// Words made into a number that says only whether they are the same words again.
func hash(_ words: String) -> String {
  var h: UInt64 = 0xcbf2_9ce4_8422_2325
  for b in words.utf8 {
    h ^= UInt64(b)
    h = h &* 0x0000_0100_0000_01b3
  }
  return String(h, radix: 16)
}

/// Whether a path is one of these: one ending in / is every path under it, another just that path.
func isFresh(_ path: String, _ paths: [String]) -> Bool {
  paths.contains { p in p.hasSuffix("/") ? path.hasPrefix(p) && path.count > p.count : path == p || path == p + "/" }
}

/// Whether a button says one of the Stop labels; nil when its labels could not be read.
func says(_ button: AXUIElement, _ w: Watched) -> Bool? {
  guard let said = read(button, w.pictured ? labelAlone : labelNames) else { return nil }
  return said.contains { v in (v as? String).map { w.stop.contains($0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()) } ?? false }
}

/// Whether a button can be pressed and is this page's own: something an AI made may run in a frame on the
/// chat's page (a timer, a game) with a Stop button of its own. nil when that could not be read.
func isOwn(_ button: AXUIElement, of page: AXUIElement, by deadline: Date) -> Bool? {
  if (attribute(button, kAXEnabledAttribute) as? Bool) == false { return false }
  var e: AXUIElement? = button
  while let at = e {
    guard Date() < deadline, let v = read(at, around) else { return nil }
    if (v[0] as? String) == "AXWebArea" { return CFEqual(at, page) }
    e = element(v[2])
  }
  return nil
}

/// The page searched whole for a button on screen with one of the Stop labels, as VoiceOver's rotor
/// searches it: one round trip, which Chromium answers in a few milliseconds whatever the page's size.
/// nil without a page, when the app does not answer, or past the deadline. `own`: only the page's own
/// buttons count, not those in its frames.
func searchPage(_ page: AXUIElement?, _ w: Watched, own: Bool = false, by deadline: Date) -> Bool? {
  guard let page = page else { return nil }
  var unread = false
  for label in w.labels {
    guard Date() < deadline else { return nil }
    let query: [String: Any] = ["AXSearchKey": "AXButtonSearchKey", "AXSearchText": label, "AXDirection": "AXDirectionNext", "AXResultsLimit": 20, "AXVisibleOnly": true]
    var out: CFTypeRef?
    guard AXUIElementCopyParameterizedAttributeValue(page, "AXUIElementsForSearchPredicate" as CFString, query as CFDictionary, &out) == .success else { return nil }
    // The search matches part of a label; only the whole label counts.
    for found in (out as? [AXUIElement]) ?? [] {
      guard Date() < deadline else { return nil }
      let stop = says(found, w)
      switch stop == true && own ? isOwn(found, of: page, by: deadline) : stop {
      case true?: return true
      case nil: unread = true
      default: break
      }
    }
  }
  return unread ? nil : false
}

/// Whether the focus, or this element, is in a menu or dialog open on the page. Such a popup hides the rest of
/// the page from Accessibility while it is open (aria-hidden), the Stop button with it, so a search that finds
/// no Stop button then says nothing about the answer. False when that cannot be told.
func inPopup(_ app: AXUIElement, from: AXUIElement? = nil, by deadline: Date) -> Bool {
  var e = from ?? element(attribute(app, kAXFocusedUIElementAttribute))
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

/// A list: what is in it is chats or messages, as many as there are, never a control of the message box.
let listRoles: Set<String> = [kAXRowRole, kAXOutlineRole, kAXTableRole, kAXListRole, "AXWebArea"]

/// A Stop button among the app's own controls that stand with its message box: in the containers around the
/// box, up to the first with buttons in it and no further than its half of the window. Never through a list: a search of
/// the whole window took longer than it had wherever the sidebar was full of chats, and so could never say that nothing
/// was being answered (Gemini, whose every element takes two milliseconds to read). False only after all of it was read.
func beside(_ box: AXUIElement, _ w: Watched, by deadline: Date) -> Bool? {
  var came = box
  var whole = true
  var buttons = 0
  for _ in 0..<8 {
    let (up, answered) = parentOf(came)
    guard answered else { return nil }
    guard let top = up, let first = read(top, shape) else { return up == nil && buttons > 0 && whole ? false : nil }
    let role = first[0] as? String ?? ""
    if role == kAXApplicationRole || role == kAXSplitGroupRole { break }
    var queue = ((first[1] as? [AXUIElement]) ?? []).filter { !CFEqual($0, came) }
    var i = 0
    while i < queue.count {
      guard Date() < deadline, i < 200 else { return nil }
      let e = queue[i]
      i += 1
      guard let v = read(e, shape) else {
        whole = false
        continue
      }
      let r = v[0] as? String ?? ""
      if r == kAXButtonRole {
        buttons += 1
        switch says(e, w) {
        case true?: return true
        case nil: whole = false
        default: break
        }
        continue
      }
      let kids = (v[1] as? [AXUIElement]) ?? []
      // One look at the first of them is enough to know a list by, however long it is.
      if listRoles.contains(r) || (kids.first.flatMap { read($0, shape) }?[0] as? String).map({ listRoles.contains($0) }) ?? false { continue }
      queue.append(contentsOf: kids)
    }
    if buttons > 0 || role == kAXWindowRole { break }
    came = top
  }
  return whole && buttons > 0 ? false : nil
}

/// Is an answer being written, on which page, and is it a page for a new chat.
func look(_ pid: pid_t, _ w: Watched) -> (Bool?, String?, Bool) {
  // Well inside the time between readings.
  let deadline = Date().addingTimeInterval(0.5)
  let app = AXUIElementCreateApplication(pid)
  let page = pageIn(app, by: deadline)
  let (name, fresh) = page.map { describe($0, w) } ?? (nil, false)
  var busy = searchPage(page, w, by: deadline)
  if busy == false && inPopup(app, by: deadline) { busy = nil }
  return (busy, name, fresh)
}

/// Which site's page an address is; nil for any other.
func siteOf(_ url: URL?) -> Site? {
  guard isWeb(url), let host = url?.host?.lowercased() else { return nil }
  return sites.first { s in s.hosts.contains { host == $0 || host.hasSuffix("." + $0) } }
}

func isWeb(_ url: URL?) -> Bool { url?.scheme == "https" || url?.scheme == "http" }

/// What of a browser's own window holds no page: not looked into, or one with a hundred tabs would be
/// gone through tab by tab.
let noPage: Set<String> = [
  kAXToolbarRole, kAXRadioButtonRole, kAXButtonRole, kAXMenuButtonRole, kAXPopUpButtonRole, kAXCheckBoxRole,
  kAXTextFieldRole, kAXStaticTextRole, kAXImageRole, kAXMenuBarRole, kAXMenuRole, kAXScrollBarRole,
]

/// What was found in a browser's window, as the way to it from the window: a child's place at each step.
/// Tried first at the next reading, so the window is not walked at every one.
func along(_ way: [Int]?, from window: AXUIElement, by deadline: Date) -> AXUIElement? {
  guard let way = way else { return nil }
  var e: AXUIElement? = window
  for i in way {
    guard Date() < deadline else { return nil }
    let children = e.flatMap { attribute($0, kAXChildrenAttribute) as? [AXUIElement] } ?? []
    e = children.indices.contains(i) ? children[i] : nil
  }
  return e
}

/// The way to Safari's address field, and to each browser's page in front.
var wayToField: [pid_t: [Int]] = [:]
var wayTo: [pid_t: [Int]] = [:]

/// Safari's address field, a few containers down in its toolbar.
func addressField(_ window: AXUIElement, _ pid: pid_t, by deadline: Date) -> AXUIElement? {
  func isIt(_ e: AXUIElement) -> Bool { (attribute(e, kAXIdentifierAttribute) as? String) == "WEB_BROWSER_ADDRESS_AND_SEARCH_FIELD" }
  if let e = along(wayToField[pid], from: window, by: deadline), isIt(e) { return e }
  guard Date() < deadline else { return nil }
  wayToField[pid] = nil
  var queue: [(AXUIElement, [Int])] = []
  for (k, e) in ((attribute(window, kAXChildrenAttribute) as? [AXUIElement]) ?? []).enumerated() where Date() < deadline && (attribute(e, kAXRoleAttribute) as? String) == kAXToolbarRole { queue.append((e, [k])) }
  var i = 0
  while i < queue.count, i < 60, Date() < deadline {
    let (e, way) = queue[i]
    i += 1
    if isIt(e) {
      wayToField[pid] = way
      return e
    }
    for (k, child) in ((attribute(e, kAXChildrenAttribute) as? [AXUIElement]) ?? []).enumerated() { queue.append((child, way + [k])) }
  }
  return nil
}

/// The address of the page in front as the browser's window gives it, with nothing asked of the page:
/// Chrome's kin with the window itself, Safari in its address field (left alone while it has the
/// cursor, when it holds what you type). nil where the window does not say.
func addressOf(_ window: AXUIElement, _ pid: pid_t, safari: Bool, by deadline: Date) -> URL? {
  if let url = (attribute(window, kAXDocumentAttribute) as? String).flatMap({ URL(string: $0) }), isWeb(url) { return url }
  guard safari, let field = addressField(window, pid, by: deadline), (attribute(field, kAXFocusedAttribute) as? Bool) != true,
    let said = attribute(field, kAXValueAttribute) as? String, !said.isEmpty
  else { return nil }
  return URL(string: said.contains("://") ? said : "https://" + said)
}

/// Browsers with an AI's page in front since this started: their pages are asked for from then on.
var asked = Set<pid_t>()

/// Whether a window's title says a site: its name is all of the title or one of the parts between dashes, so an
/// article on Claude Monet is none.
func title(_ title: String, says name: String) -> Bool {
  guard !name.isEmpty, title.contains(name) else { return false }
  let parts = title.replacingOccurrences(of: "[–—|]", with: "-", options: .regularExpression).components(separatedBy: " - ")
  return parts.contains { p in
    // A count of what is new may stand before it.
    let words = p.replacingOccurrences(of: "^\\s*\\([0-9]+\\)", with: "", options: .regularExpression).trimmingCharacters(in: .whitespaces)
    return words == name || words == "Google " + name
  }
}

/// The page in front in a browser's window. `of` and `at`: whose page it is and its address, where the window
/// says so. A window may hold several (two tabs side by side, a panel at its side): then it is the one at that
/// address, or in Firefox the one the window has its title from, and where that settles nothing the one with the
/// cursor, which in Firefox may be in no list of the window's at all. Chrome's kin turn a page's own address only
/// with the next change on the page and the window's at once, so a page of that site which is there alone is it,
/// whatever address it still gives.
func pageInFront(_ window: AXUIElement, _ pid: pid_t, of site: Site?, at address: URL?, by deadline: Date) -> AXUIElement? {
  let title = address == nil ? attribute(window, kAXTitleAttribute) as? String ?? "" : ""
  /// Whether it may be the page in front, and whether it surely is.
  func fits(_ e: AXUIElement) -> (may: Bool, sure: Bool) {
    // The browser's own pages (a bar, a panel, a dialog of its own) are web pages too, and none of these.
    guard let url = attribute(e, kAXURLAttribute) as? URL, isWeb(url) else { return (false, false) }
    guard let site = site, let address = address else {
      let its = attribute(e, kAXTitleAttribute) as? String ?? ""
      return (true, !its.isEmpty && title.hasPrefix(its))
    }
    // Safari may show no more of an address than its site.
    return (siteOf(url)?.on.name == site.on.name, address.path.isEmpty || address.path == (url.path.isEmpty ? "/" : url.path))
  }
  if let e = along(wayTo[pid], from: window, by: deadline), (attribute(e, kAXRoleAttribute) as? String) == "AXWebArea", fits(e) == (true, true) { return e }
  wayTo[pid] = nil
  var found: [(page: AXUIElement, way: [Int], sure: Bool)] = []
  var queue: [(AXUIElement, [Int])] = [(window, [])]
  /// The browser's own pages: looked into only when there is no other, since one may be drawn by such a page, with
  /// the page in front inside it.
  var own: [(AXUIElement, [Int])] = []
  var i = 0
  while i < 4000 {
    if i == queue.count {
      guard found.isEmpty, !own.isEmpty else { break }
      queue += own
      own = []
    }
    guard Date() < deadline else { return nil }
    let (e, way) = queue[i]
    i += 1
    guard let v = read(e, shape) else { continue }
    let role = v[0] as? String ?? ""
    let children = ((v[1] as? [AXUIElement]) ?? []).enumerated().map { ($0.element, way + [$0.offset]) }
    if role == "AXWebArea" {
      let (may, sure) = fits(e)
      if may { found.append((e, way, sure)) } else if !isWeb(attribute(e, kAXURLAttribute) as? URL) { own += children }
      continue
    }
    if !noPage.contains(role) { queue += children }
  }
  let sure = found.filter { $0.sure }
  if sure.count == 1 || (sure.isEmpty && found.count == 1 && address != nil) {
    let it = sure.first ?? found[0]
    wayTo[pid] = it.way
    return it.page
  }
  // The one with the cursor: the outermost page around it, a frame's being inside another.
  var inUse: AXUIElement?
  var e = element(attribute(AXUIElementCreateApplication(pid), kAXFocusedUIElementAttribute))
  while let at = e {
    guard Date() < deadline, let v = read(at, around) else { return nil }
    if (v[0] as? String) == "AXWebArea" { inUse = at }
    e = element(v[2])
  }
  if let page = inUse, fits(page).may, sure.isEmpty || sure.contains(where: { CFEqual($0.page, page) }) { return page }
  return sure.isEmpty && found.count == 1 ? found[0].page : nil
}

/// The first box to type in on the page, which a chat always shows: not while the page is still loading, nor
/// while a dialog hides the rest of it, wherever the focus is. A dialog may have one of its own.
func boxOn(_ page: AXUIElement) -> AXUIElement? {
  let query: [String: Any] = ["AXSearchKey": "AXTextFieldSearchKey", "AXDirection": "AXDirectionNext", "AXResultsLimit": 1, "AXVisibleOnly": true]
  var out: CFTypeRef?
  guard AXUIElementCopyParameterizedAttributeValue(page, "AXUIElementsForSearchPredicate" as CFString, query as CFDictionary, &out) == .success else { return nil }
  return ((out as? [AXUIElement]) ?? []).first
}

/// The same for a browser in front: which AI's page it is on, and is an answer being written there; nil
/// on any other page. `tab`: a number for the tab it is in, whose page keeps its element while the address in
/// it turns.
func lookIn(_ pid: pid_t, _ bundle: String) -> (site: Site, busy: Bool?, page: String?, fresh: Bool, tab: String?)? {
  let deadline = Date().addingTimeInterval(0.5)
  let app = AXUIElementCreateApplication(pid)
  guard let window = windowOf(app) else { return nil }
  let safari = bundle.hasPrefix("com.apple.Safari")
  let address = addressOf(window, pid, safari: safari, by: deadline)
  let named = siteOf(address)
  if address != nil && named == nil || Date() >= deadline { return nil }
  if address == nil && !asked.contains(pid) {
    // No address: its title has to name an AI first.
    let said = attribute(window, kAXTitleAttribute) as? String ?? ""
    guard sites.contains(where: { title(said, says: $0.title) }) else { return nil }
  }
  // Its role is what a browser waits to be asked before its pages can be read; they can a moment later.
  if asked.insert(pid).inserted { _ = attribute(app, kAXRoleAttribute) }
  guard let page = pageInFront(window, pid, of: named, at: address, by: deadline), let own = attribute(page, kAXURLAttribute) as? URL else {
    return named.map { ($0, nil, nil, false, nil) }
  }
  let url = safari ? own : address ?? own
  guard let site = siteOf(url) else { return nil }
  let path = url.path.isEmpty ? "/" : url.path
  var busy = searchPage(page, site.on, own: true, by: deadline)
  if busy == false {
    // No Stop button says that nothing is being answered only on a page that is all there.
    let box = boxOn(page)
    if box == nil || inPopup(app, from: box, by: deadline) || inPopup(app, by: deadline) { busy = nil }
  }
  // It went on to another page while it was looked at: what was found may be of either.
  guard (attribute(page, kAXURLAttribute) as? URL) == own, safari || addressOf(window, pid, safari: false, by: deadline) == address else { return (site, nil, nil, false, nil) }
  return (site, busy, numberOf(url), site.fresh.contains { path.range(of: $0, options: .regularExpression) != nil }, String(CFHash(page), radix: 16))
}

/// Milliseconds since a key was last pressed, as macOS keeps it for every app (no permission of its
/// own, never which key); nil where it does not say. The same for a click.
func keyAgo(_ type: CGEventType = .keyDown) -> Int? {
  let s = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: type)
  guard s.isFinite, s >= 0, s < ProcessInfo.processInfo.systemUptime - 1 else { return nil }
  return Int((s * 1000).rounded())
}

/// Milliseconds since a key or the mouse was last pressed; nil where macOS says neither.
func handAgo() -> Int? { [keyAgo(), keyAgo(.leftMouseDown)].compactMap { $0 }.min() }

/// The apps read by their menu bar: when each last had the front or the keyboard, its items once found,
/// and when they were last looked for.
var heldAt: [pid_t: Date] = [:]
var itemsOf: [pid_t: [AXUIElement?]] = [:]
var soughtAt: [pid_t: Date] = [:]
/// You may leave the moment you press Enter, before its Stop item turns on.
let afterFront = 10.0

/// Each item among the menus of the app's menu bar, by the menu's title and its own. Only the menus
/// named are opened, which takes a few milliseconds; nothing is shown and nothing is pressed.
func seek(_ app: AXUIElement, _ m: Menued, by deadline: Date) -> [AXUIElement?] {
  guard let bar = element(attribute(app, kAXMenuBarAttribute)) else { return m.items.map { _ in nil } }
  let tops = (attribute(bar, kAXChildrenAttribute) as? [AXUIElement]) ?? []
  return m.items.map { wanted in
    for top in tops where Date() < deadline && (attribute(top, kAXTitleAttribute) as? String) == wanted.menu {
      for menu in (attribute(top, kAXChildrenAttribute) as? [AXUIElement]) ?? [] {
        for item in (attribute(menu, kAXChildrenAttribute) as? [AXUIElement]) ?? [] where Date() < deadline {
          if (attribute(item, kAXTitleAttribute) as? String) == wanted.item { return item }
        }
      }
    }
    return nil
  }
}

/// Whether a menu item is on; nil when it could not be read (gone, or the app did not answer).
func isOn(_ item: AXUIElement?, _ title: String) -> Bool? {
  guard let item = item, let v = read(item, [kAXEnabledAttribute, kAXTitleAttribute] as CFArray) else { return nil }
  // An app that rebuilds its menus may hand this item to another command.
  guard (v[1] as? String) == title else { return nil }
  return v[0] as? Bool
}

/// The app that has the keyboard, which need not be the one in front: a panel over another app.
func keyboardApp() -> pid_t? {
  guard let app = element(attribute(AXUIElementCreateSystemWide(), kAXFocusedApplicationAttribute)) else { return nil }
  var pid: pid_t = 0
  return AXUIElementGetPid(app, &pid) == .success ? pid : nil
}

/// A line for each item of each app read by its menu bar, while it has the front or the keyboard and a
/// little after. Nothing before Mayorly may read other apps.
func menuReadings() -> [[String: Any]] {
  guard !menued.isEmpty, AXIsProcessTrusted() else { return [] }
  let front = only ?? NSWorkspace.shared.frontmostApplication?.processIdentifier
  var keyboard: pid_t?? = nil
  var lines: [[String: Any]] = []
  for (bundle, m) in menued {
    guard let running = NSRunningApplication.runningApplications(withBundleIdentifier: bundle).first(where: { only == nil || $0.processIdentifier == only }) else { continue }
    let pid = running.processIdentifier
    if keyboard == nil && pid != front { keyboard = .some(keyboardApp()) }
    if pid == front || pid == (keyboard ?? nil) { heldAt[pid] = Date() }
    guard let held = heldAt[pid], Date().timeIntervalSince(held) <= afterFront else {
      // Away for a while: its items are found again when it comes back, in case it was opened anew.
      itemsOf[pid] = nil
      continue
    }
    let deadline = Date().addingTimeInterval(0.5)
    let app = AXUIElementCreateApplication(pid)
    var items = itemsOf[pid] ?? []
    var on = zip(items, m.items).map { isOn($0, $1.item) }
    // Not looked for yet, or one is gone: look, though not at every reading for one that is not there.
    if on.count != m.items.count || (on.contains { $0 == nil } && Date().timeIntervalSince(soughtAt[pid] ?? .distantPast) > 5) {
      soughtAt[pid] = Date()
      items = seek(app, m, by: deadline)
      itemsOf[pid] = items
      on = zip(items, m.items).map { isOn($0, $1.item) }
    }
    var title: String? = nil
    if m.items.contains(where: { $0.paged }), let window = element(attribute(app, kAXFocusedWindowAttribute)) ?? element(attribute(app, kAXMainWindowAttribute)) {
      title = attribute(window, kAXTitleAttribute) as? String
    }
    let hand: Any = handAgo() ?? NSNull()
    for (i, item) in m.items.enumerated() {
      let named = item.paged ? title.flatMap { $0.isEmpty ? nil : $0 } : nil
      lines.append([
        "t": now(), "menu": m.name, "pid": Int(pid), "part": item.part, "on": on[i] ?? NSNull() as Any,
        "page": named.map { hash($0) } ?? NSNull() as Any, "fresh": named.map { t in m.fresh.contains { t.hasPrefix($0) } } ?? false, "hand": hand,
      ])
    }
  }
  return lines
}

var asking = Set<pid_t>()
/// The last page for a new chat each of them had the cursor in, and whether it is no more.
var startedOn: [pid_t: (page: AXUIElement, gone: Bool)] = [:]
/// Its number, once it is gone.
func goneTab(_ pid: pid_t) -> String? {
  guard let it = startedOn[pid] else { return nil }
  if !it.gone {
    var v: CFTypeRef?
    guard AXUIElementCopyAttributeValue(it.page, kAXRoleAttribute as CFString, &v) == .invalidUIElement else { return nil }
    startedOn[pid]?.gone = true
  }
  return String(CFHash(it.page), radix: 16)
}
/// The message box of each such window, once the cursor was in it.
var boxOf: [pid_t: (window: AXUIElement, box: AXUIElement)] = [:]
/// The same line for an app with controls of its own. The cursor may be elsewhere in the window by now, on a message or
/// in the sidebar's search: the box it was in last still says where the Stop button is.
func boxReading(_ pid: pid_t, _ w: Watched) -> [String: Any]? {
  let deadline = Date().addingTimeInterval(0.5)
  let app = AXUIElementCreateApplication(pid)
  guard let focused = element(attribute(app, kAXFocusedUIElementAttribute)) else { return nil }
  var window: AXUIElement?
  var typedIn: AXUIElement?
  var covered = false
  var e: AXUIElement? = focused
  while let at = e {
    guard Date() < deadline, let v = read(at, around) else { return nil }
    let role = v[0] as? String ?? ""
    if role == kAXTextAreaRole, CFEqual(at, focused) { typedIn = at }
    // A message in the chat is text to select, not the box.
    if listRoles.contains(role) { typedIn = nil }
    if popupRoles.contains(role) { covered = true }
    if role == kAXWindowRole {
      window = at
      break
    }
    e = element(v[2])
  }
  guard let window = window else { return nil }
  if let known = boxOf[pid], CFEqual(known.window, window), attribute(known.box, kAXRoleAttribute) != nil { typedIn = known.box }
  else { boxOf[pid] = typedIn.map { (window, $0) } }
  let busy = covered ? nil : typedIn.flatMap { beside($0, w, by: deadline) }
  let letters = busy == false ? typedIn.flatMap { attribute($0, kAXNumberOfCharactersAttribute) as? Int } : nil
  return [
    "t": now(), "panel": w.name, "pid": Int(pid), "busy": busy ?? NSNull() as Any, "page": NSNull(), "fresh": false,
    "tab": String(CFHash(window), radix: 16), "gone": NSNull(),
    "key": keyAgo() ?? NSNull() as Any, "hand": handAgo() ?? NSNull() as Any, "letters": letters ?? NSNull() as Any,
  ]
}

/// A line for a chat on such a page, while the cursor is in it; nil anywhere else.
func panelReading() -> [String: Any]? {
  guard !panels.isEmpty || !boxes.isEmpty, AXIsProcessTrusted() else { return nil }
  // Who has the keyboard is asked only while one of them runs at all.
  let runs = { (id: String) in !NSRunningApplication.runningApplications(withBundleIdentifier: id).isEmpty }
  guard panels.keys.contains(where: runs) || boxes.keys.contains(where: runs), let pid = only ?? keyboardApp(),
    let bundle = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier
  else { return nil }
  if let w = boxes[bundle] { return boxReading(pid, w) }
  guard let panel = panels[bundle] else { return nil }
  let deadline = Date().addingTimeInterval(0.5)
  let app = AXUIElementCreateApplication(pid)
  // Its pages can be read only once it has been asked to say what is in them, and what it is.
  if asking.insert(pid).inserted { AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue) }
  _ = attribute(app, kAXRoleAttribute)
  func isIts(_ e: AXUIElement) -> URL? {
    guard let url = attribute(e, kAXURLAttribute) as? URL, url.scheme == panel.scheme, url.host == panel.host else { return nil }
    return url
  }
  // The page around the cursor, and whether a menu or a dialog of the page's lies between.
  var page: AXUIElement?
  var url: URL?
  var covered = false
  let focused = element(attribute(app, kAXFocusedUIElementAttribute))
  // What you type in, where the cursor is in a box; a page may have others, to search in.
  var typedIn: AXUIElement?
  var e = focused
  while let at = e, Date() < deadline {
    guard let v = read(at, around) else { return nil }
    let role = v[0] as? String ?? ""
    if role == kAXWindowRole || role == kAXApplicationRole { break }
    if textRoles.contains(role), typedIn == nil, page == nil { typedIn = at }
    if role == "AXWebArea" {
      // One in a frame is something in the chat; the page is the outermost.
      if let its = isIts(at) { (page, url) = (at, its) }
    } else if popupRoles.contains(role) || popupSubroles.contains(v[1] as? String ?? "") { covered = true }
    e = element(v[2])
  }
  guard let page = page, let url = url, Date() < deadline else { return nil }
  var busy = searchPage(page, panel.on, own: true, by: deadline)
  var letters: Int?
  var hidden = false
  if busy == false {
    let box = covered ? nil : typedIn ?? boxOn(page)
    if box == nil { busy = nil }
    hidden = box == nil && !covered
    letters = box.flatMap { attribute($0, kAXNumberOfCharactersAttribute) as? Int }
  }
  // It went on to another page while it was looked at: what was found may be of either.
  guard isIts(page) == url else { return nil }
  let route = String((url.fragment ?? "").prefix { $0 != "?" })
  let title = panel.titled ? attribute(page, kAXTitleAttribute) as? String ?? "" : ""
  let named = panel.titled ? title : route
  let fresh = panel.fresh.contains { named.range(of: $0, options: .regularExpression) != nil }
  let gone = goneTab(pid)
  if fresh { startedOn[pid] = (page, false) }
  return [
    "t": now(), "panel": panel.on.name, "pid": Int(pid), "busy": busy ?? NSNull() as Any, "page": hash(url.path + "#" + route + (panel.titled ? "\n" + title : "")),
    "fresh": fresh, "tab": String(CFHash(page), radix: 16), "hidden": hidden, "gone": gone ?? NSNull() as Any,
    "key": keyAgo() ?? NSNull() as Any, "hand": handAgo() ?? NSNull() as Any, "letters": letters ?? NSNull() as Any,
  ]
}

// Chromium (Claude's app is Electron) builds its accessibility tree only when it is asked to. Asked
// again at the next reading until it takes, or the app has no such switch (a native app).
var opened = Set<pid_t>()

// Stamped when the reading is done, as on Windows: what it saw is how things stood then.
func now() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

func reading() -> [String: Any] {
  let trusted = AXIsProcessTrusted()
  let front = only.flatMap { NSRunningApplication(processIdentifier: $0) } ?? NSWorkspace.shared.frontmostApplication
  if let front = front, let id = front.bundleIdentifier, let m = menued[id] {
    // Read by its menu bar (menuReadings): here only that it is the one in front.
    return ["t": now(), "trusted": trusted, "app": m.name, "pid": Int(front.processIdentifier), "busy": NSNull(), "page": NSNull(), "fresh": false, "key": NSNull()]
  }
  if let front = front, let id = front.bundleIdentifier, browsers[id] == nil, let name = panels[id]?.on.name ?? boxes[id]?.name {
    // An app of its own whose chat is read while the cursor is in it (panelReading): the same.
    return ["t": now(), "trusted": trusted, "app": name, "pid": Int(front.processIdentifier), "busy": NSNull(), "page": NSNull(), "fresh": false, "key": NSNull()]
  }
  if let front = front, let id = front.bundleIdentifier, browsers[id] != nil {
    // Any other page than an AI's is as any other app.
    let pid = front.processIdentifier
    guard trusted, let on = lookIn(pid, id) else { return ["t": now(), "trusted": trusted, "app": NSNull()] }
    return [
      "t": now(), "trusted": trusted, "app": on.site.on.name, "pid": Int(pid), "busy": on.busy ?? NSNull() as Any,
      "page": on.page ?? NSNull() as Any, "fresh": on.fresh, "tab": on.tab ?? NSNull() as Any, "key": keyAgo() ?? NSNull() as Any, "hand": handAgo() ?? NSNull() as Any,
    ]
  }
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
  autoreleasepool {
    say(reading())
    menuReadings().forEach(say)
    panelReading().map(say)
  }
  exit(0)
}
let named = apps.mapValues { $0.name }.merging(menued.mapValues { $0.name }) { a, _ in a }.merging(panels.mapValues { $0.on.name }) { a, _ in a }.merging(boxes.mapValues { $0.name }) { a, _ in a }
func isHere(_ bundle: String) -> Bool { NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundle) != nil }
say([
  "hello": 1, "trusted": AXIsProcessTrusted(), "installed": named.filter { isHere($0.key) }.map { $0.value }.sorted(),
  "browsers": Set(browsers.filter { isHere($0.key) }.map { $0.value }).sorted(),
])
/// The cursor is in such a chat, and somebody is at the keys: looked at more often for as long as that
/// is so. One left open on the screen has nothing asked in it.
var inPanel = false
func busyAt(_ line: [String: Any]?) -> Bool { line != nil && (handAgo() ?? 0) < 10_000 }
let soon = 0.2
while true {
  let next = Date().addingTimeInterval(every)
  while Date() < next {
    let until = inPanel ? min(next, Date().addingTimeInterval(soon)) : next
    while Date() < until {
      // A run loop with nothing to wait on returns at once; then the wait is a plain sleep.
      let ran = autoreleasepool { RunLoop.main.run(mode: .default, before: until) }
      if !ran { Thread.sleep(until: until) }
    }
    if inPanel && Date() < next {
      autoreleasepool {
        let line = panelReading()
        inPanel = busyAt(line)
        line.map(say)
      }
    }
  }
  if parentGone() { exit(0) }
  autoreleasepool {
    say(reading())
    menuReadings().forEach(say)
    let line = panelReading()
    inPanel = busyAt(line)
    line.map(say)
  }
}
