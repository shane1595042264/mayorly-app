// Mayorly: what is selected in the app somebody is in, as they press the key that makes a task of it (src/main/grab.ts):
// the words, the app's name, the window's or the page's title and, of a web page, its address. For each line that comes in
// on stdin it looks once and says one line of JSON; it ends with stdin.
//   {"ready":true}                                     first of all, or {"no":"access"} and that was it: macOS lets Mayorly
//                                                      read no other app (System Settings, Privacy & Security, Accessibility).
//                                                      It never asks for that itself
//   {"text":"Water the ferns","app":"Safari","title":"Ferns indoors","url":"https://garden.example/ferns"}
//                                                      "text" is "" with nothing selected, or nothing the app says of it;
//                                                      "late":true the app had only just been asked to say what is in it, and
//                                                      did not in time, so the next press finds it
//   {"no":"password","app":"Safari"}                   the cursor is in a password box: nothing of it was read
//   {"no":"own"}                                       it is Mayorly itself that has the keyboard
// It reads only at such a line, only the app that has the keyboard, and never the clipboard, which stays as it is; it
// presses no key. Nothing is written anywhere.
//
//   grab --not 123     Mayorly's own process
import AppKit
import ApplicationServices

let arguments = CommandLine.arguments
let own = arguments.firstIndex(of: "--not").flatMap { $0 + 1 < arguments.count ? pid_t(arguments[$0 + 1]) : nil }

func say(_ line: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: line, options: [.sortedKeys]) else { return }
  print(String(decoding: data, as: UTF8.self))
  fflush(stdout)
}

guard AXIsProcessTrusted() else {
  say(["no": "access"])
  exit(0)
}
// An app that does not answer is given up on after a quarter of a second, for every call from here on.
AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.25)
// macOS says which app has the keyboard only to a program its window server knows: asking for a window, any at all, makes this one known.
_ = CGWindowListCopyWindowInfo([.optionIncludingWindow], 1)

func attribute(_ e: AXUIElement, _ name: String) -> CFTypeRef? {
  var v: CFTypeRef?
  return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
}
func element(_ v: CFTypeRef?) -> AXUIElement? {
  guard let v = v, CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
  return (v as! AXUIElement)
}
func words(_ e: AXUIElement, _ name: String) -> String { (attribute(e, name) as? String) ?? "" }

/// The app that has the keyboard, which need not be the one in front: a panel over another app.
func inUse() -> pid_t? {
  if let app = element(attribute(AXUIElementCreateSystemWide(), kAXFocusedApplicationAttribute)) {
    var pid: pid_t = 0
    if AXUIElementGetPid(app, &pid) == .success { return pid }
  }
  return NSWorkspace.shared.frontmostApplication?.processIdentifier
}

/// Chrome's kin, desktop apps made of a web page among them, say what is in them only once something asks.
func isChromium(_ app: NSRunningApplication?) -> Bool {
  guard let at = app?.bundleURL?.appendingPathComponent("Contents/Frameworks").path else { return false }
  return ((try? FileManager.default.contentsOfDirectory(atPath: at)) ?? []).contains { $0.hasSuffix(" Framework.framework") }
}

/// What is selected in one element: a text box says it in words, a web page only as a stretch between two marks.
func selection(_ e: AXUIElement) -> String {
  let said = words(e, kAXSelectedTextAttribute)
  if !said.isEmpty { return said }
  guard let range = attribute(e, "AXSelectedTextMarkerRange") else { return "" }
  var out: CFTypeRef?
  guard AXUIElementCopyParameterizedAttributeValue(e, "AXStringForTextMarkerRange" as CFString, range, &out) == .success else { return "" }
  return (out as? String) ?? ""
}

struct Look {
  var text = ""
  /// The page around the cursor, the outermost: what stands in a frame on it is on that page.
  var page: AXUIElement?
  var password = false
  /// The cursor is in a box to type in, so the app did say where it is: a browser's address field is in no page.
  var typing = false
}
/// The element with the cursor, and what it is in, up to the window: on a page the cursor may be on a link while the words
/// beside it are what is selected, which the page says and the link does not.
func look(_ app: AXUIElement, by deadline: Date) -> Look {
  var seen = Look()
  var at = element(attribute(app, kAXFocusedUIElementAttribute))
  var depth = 0
  while let e = at, depth < 60, Date() < deadline {
    let role = words(e, kAXRoleAttribute)
    if role == kAXWindowRole || role == kAXApplicationRole { break }
    if words(e, kAXSubroleAttribute) == kAXSecureTextFieldSubrole { return Look(password: true) }
    if depth == 0 { seen.typing = role == kAXTextFieldRole || role == kAXTextAreaRole || role == kAXComboBoxRole }
    if role == "AXWebArea" { seen.page = e }
    if seen.text.isEmpty { seen.text = selection(e) }
    at = element(attribute(e, kAXParentAttribute))
    depth += 1
  }
  return seen
}

func isWeb(_ url: URL?) -> Bool { url?.scheme == "https" || url?.scheme == "http" }

func reading() -> [String: Any] {
  guard let pid = inUse() else { return ["text": ""] }
  if pid == own { return ["no": "own"] }
  let running = NSRunningApplication(processIdentifier: pid)
  let name = running?.localizedName ?? ""
  let app = AXUIElementCreateApplication(pid)
  let started = Date()
  let deadline = started.addingTimeInterval(1.2)
  let chromium = isChromium(running)
  if chromium {
    AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    _ = attribute(app, kAXRoleAttribute)
  }
  var seen = look(app, by: deadline)
  // It makes what it says of its page as it is asked for it, which takes a moment the first time.
  while chromium, seen.page == nil, !seen.password, !seen.typing, Date() < deadline {
    Thread.sleep(forTimeInterval: 0.06)
    seen = look(app, by: deadline)
  }
  if seen.password { return ["no": "password", "app": name] }
  var line: [String: Any] = ["text": String(seen.text.prefix(6000)), "app": name]
  if chromium && seen.page == nil && !seen.typing { line["late"] = true }
  let window = element(attribute(app, kAXFocusedWindowAttribute)) ?? element(attribute(app, kAXMainWindowAttribute))
  let title = window.map { words($0, kAXTitleAttribute) } ?? ""
  // A browser puts its own name behind the page's, which the page itself does not.
  line["title"] = String((seen.page.map { words($0, kAXTitleAttribute) }.flatMap { $0.isEmpty ? nil : $0 } ?? title).prefix(500))
  // The page's own address, else what the window says it shows (Chrome's kin; for a document it is a file, which is no address).
  let its = seen.page.flatMap { attribute($0, kAXURLAttribute) as? URL }
  let shown = window.flatMap { URL(string: words($0, kAXDocumentAttribute)) }
  if let url = isWeb(its) ? its : isWeb(shown) ? shown : nil { line["url"] = url.absoluteString }
  return line
}

say(["ready": true])
while readLine() != nil { autoreleasepool { say(reading()) } }
