// Mayorly: presses a shortcut for words of the person's own (MAYOR-89), "mute me" for one of a meeting app's, and types what
// they said after them where that led: "ask Claude, how far is the sun" opens Claude's box with its shortcut, writes the
// question there and sends it. This is the hands and the eyes; where the words go is decided by shared/pressing.ts, the
// same for Windows, look by look. One line of JSON each way, until stdin ends:
//   {"ready":true,"own":"app.mayorly"}                                 first of all, or {"no":"access"} and that was it:
//                                                                      macOS lets it press nothing, Accessibility is Mayorly's
//   {"id":1,"do":"look","wake":true}                                -> {"id":1,"app":"com.openai.chat","window":"412","el":"3","is":"text","windows":[["412","com.openai.chat"]],"guard":false}
//   {"id":2,"do":"press","mods":["alt"],"key":"Space"}              -> {"id":2,"ok":true}, with "at":"KeyY" the key at that place, whatever it types
//   {"id":3,"do":"type","text":"how far","app":"…","window":"412"}  -> {"id":3,"ok":true}
//   {"id":4,"do":"enter","app":"…","window":"412"}                  -> {"id":4,"ok":true}
//   or "no": "key" there is none such, "guard" macOS gives that shortcut to nobody while it guards the keyboard,
//   "moved" something else has the keyboard now and nothing was typed, "password" it is a password box
// It reads which element has the keyboard and what kind that is, never what is in it, and which windows are on the screen,
// never their titles. Nothing is written anywhere.
//
//   press --parent 123    Mayorly's own process
//   press --check         whether it may press at all, and quit
import AppKit
import Carbon

let arguments = CommandLine.arguments
let parent = arguments.firstIndex(of: "--parent").flatMap { $0 + 1 < arguments.count ? pid_t(arguments[$0 + 1]) : nil }

func say(_ line: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: line, options: [.sortedKeys]) else { return }
  print(String(decoding: data, as: UTF8.self))
  fflush(stdout)
}
func pause(_ seconds: TimeInterval) { Thread.sleep(forTimeInterval: seconds) }

guard AXIsProcessTrusted() else {
  say(["no": "access"])
  exit(0)
}
if arguments.contains("--check") {
  say(["ready": true])
  exit(0)
}

// ---- the keys ----

/** As Electron names them in a shortcut. */
let named: [String: Int] = [
  "space": kVK_Space, "enter": kVK_Return, "return": kVK_Return, "tab": kVK_Tab, "backspace": kVK_Delete, "delete": kVK_ForwardDelete, "insert": kVK_Help,
  "home": kVK_Home, "end": kVK_End, "pageup": kVK_PageUp, "pagedown": kVK_PageDown, "up": kVK_UpArrow, "down": kVK_DownArrow, "left": kVK_LeftArrow, "right": kVK_RightArrow,
  "escape": kVK_Escape, "esc": kVK_Escape,
  "num0": kVK_ANSI_Keypad0, "num1": kVK_ANSI_Keypad1, "num2": kVK_ANSI_Keypad2, "num3": kVK_ANSI_Keypad3, "num4": kVK_ANSI_Keypad4, "num5": kVK_ANSI_Keypad5, "num6": kVK_ANSI_Keypad6,
  "num7": kVK_ANSI_Keypad7, "num8": kVK_ANSI_Keypad8, "num9": kVK_ANSI_Keypad9, "numadd": kVK_ANSI_KeypadPlus, "numsub": kVK_ANSI_KeypadMinus, "nummult": kVK_ANSI_KeypadMultiply,
  "numdiv": kVK_ANSI_KeypadDivide, "numdec": kVK_ANSI_KeypadDecimal,
  "f1": kVK_F1, "f2": kVK_F2, "f3": kVK_F3, "f4": kVK_F4, "f5": kVK_F5, "f6": kVK_F6, "f7": kVK_F7, "f8": kVK_F8, "f9": kVK_F9, "f10": kVK_F10,
  "f11": kVK_F11, "f12": kVK_F12, "f13": kVK_F13, "f14": kVK_F14, "f15": kVK_F15, "f16": kVK_F16, "f17": kVK_F17, "f18": kVK_F18, "f19": kVK_F19, "f20": kVK_F20,
]
/** Where a character is on an American keyboard, for one the keyboard in use has nowhere. */
let american: [Character: Int] = [
  "a": kVK_ANSI_A, "b": kVK_ANSI_B, "c": kVK_ANSI_C, "d": kVK_ANSI_D, "e": kVK_ANSI_E, "f": kVK_ANSI_F, "g": kVK_ANSI_G, "h": kVK_ANSI_H, "i": kVK_ANSI_I, "j": kVK_ANSI_J,
  "k": kVK_ANSI_K, "l": kVK_ANSI_L, "m": kVK_ANSI_M, "n": kVK_ANSI_N, "o": kVK_ANSI_O, "p": kVK_ANSI_P, "q": kVK_ANSI_Q, "r": kVK_ANSI_R, "s": kVK_ANSI_S, "t": kVK_ANSI_T,
  "u": kVK_ANSI_U, "v": kVK_ANSI_V, "w": kVK_ANSI_W, "x": kVK_ANSI_X, "y": kVK_ANSI_Y, "z": kVK_ANSI_Z,
  "0": kVK_ANSI_0, "1": kVK_ANSI_1, "2": kVK_ANSI_2, "3": kVK_ANSI_3, "4": kVK_ANSI_4, "5": kVK_ANSI_5, "6": kVK_ANSI_6, "7": kVK_ANSI_7, "8": kVK_ANSI_8, "9": kVK_ANSI_9,
  ".": kVK_ANSI_Period, ",": kVK_ANSI_Comma, "/": kVK_ANSI_Slash, ";": kVK_ANSI_Semicolon, "'": kVK_ANSI_Quote, "=": kVK_ANSI_Equal, "-": kVK_ANSI_Minus,
  "[": kVK_ANSI_LeftBracket, "]": kVK_ANSI_RightBracket, "`": kVK_ANSI_Grave, "\\": kVK_ANSI_Backslash,
]
/** A place on the keyboard, as a page names it, and what is there on an American one. */
let places: [String: Character] = [
  "Minus": "-", "Equal": "=", "BracketLeft": "[", "BracketRight": "]", "Backslash": "\\", "Semicolon": ";", "Quote": "'", "Backquote": "`", "Comma": ",", "Period": ".", "Slash": "/",
]
func keyAt(_ place: String) -> Int? {
  if place == "IntlBackslash" { return kVK_ISO_Section }
  let there = places[place] ?? (place.count == 4 && place.hasPrefix("Key") || place.count == 6 && place.hasPrefix("Digit") ? Character(place.suffix(1).lowercased()) : nil)
  return there.flatMap { american[$0] }
}
/** The key that types this by itself on the keyboard in use: A is where Q is on a French one. */
func typing(_ character: Character) -> Int? {
  guard let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(), let held = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return nil }
  let data = Unmanaged<CFData>.fromOpaque(held).takeUnretainedValue() as Data
  return data.withUnsafeBytes { raw -> Int? in
    guard let layout = raw.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return nil }
    return (0..<51).first { code in
      var dead: UInt32 = 0, count = 0
      var units = [UniChar](repeating: 0, count: 4)
      let err = UCKeyTranslate(layout, UInt16(code), UInt16(kUCKeyActionDisplay), 0, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysBit), &dead, 4, &count, &units)
      return err == noErr && count > 0 && String(utf16CodeUnits: units, count: count).lowercased() == String(character)
    }
  }
}
let source = CGEventSource(stateID: .hidSystemState)
func post(_ code: Int, down: Bool, _ flags: CGEventFlags, _ units: [UniChar]? = nil) {
  guard let event = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(code), keyDown: down) else { return }
  event.flags = flags
  if let units { event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units) }
  event.post(tap: .cghidEventTap)
}
let holds: [(name: String, code: Int, flag: CGEventFlags)] = [("ctrl", kVK_Control, .maskControl), ("alt", kVK_Option, .maskAlternate), ("shift", kVK_Shift, .maskShift), ("cmd", kVK_Command, .maskCommand)]
let moves: Set<String> = ["up", "down", "left", "right", "home", "end", "pageup", "pagedown", "delete", "insert"]

/** Presses it, or says why not. */
func press(_ mods: [String], _ key: String, at place: String?) -> String? {
  let name = key.lowercased()
  guard let code = named[name] ?? place.flatMap(keyAt) ?? (name.count == 1 ? typing(name.first!) ?? american[name.first!] : nil) else { return "key" }
  // While somebody types a password, macOS gives a shortcut of Option alone with a key that types something to no program.
  let types = named[name] == nil || name == "space" || name.hasPrefix("num")
  if IsSecureEventInputEnabled(), types, mods.contains("alt"), !mods.contains("ctrl"), !mods.contains("cmd") { return "guard" }
  let held = holds.filter { mods.contains($0.name) }
  // A function key says that it is one, or some programs do not take it for one.
  let extra: CGEventFlags = name.first == "f" && name.count > 1 ? .maskSecondaryFn : moves.contains(name) ? [.maskSecondaryFn, .maskNumericPad] : []
  var flags: CGEventFlags = []
  for h in held {
    flags.insert(h.flag)
    post(h.code, down: true, flags)
    pause(0.008)
  }
  post(code, down: true, flags.union(extra))
  pause(0.03)
  post(code, down: false, flags.union(extra))
  for h in held.reversed() {
    pause(0.008)
    flags.remove(h.flag)
    post(h.code, down: false, flags)
  }
  return nil
}

// ---- what has the keyboard ----

AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.2)
func attribute(_ e: AXUIElement, _ name: String) -> CFTypeRef? {
  var out: CFTypeRef?
  return AXUIElementCopyAttributeValue(e, name as CFString, &out) == .success ? out : nil
}
func element(_ v: CFTypeRef?) -> AXUIElement? {
  guard let v, CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
  return (v as! AXUIElement)
}
func frame(_ e: AXUIElement) -> CGRect? {
  var at = CGPoint.zero, size = CGSize.zero
  guard let p = attribute(e, kAXPositionAttribute), let s = attribute(e, kAXSizeAttribute), CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(s) == AXValueGetTypeID(),
    AXValueGetValue(p as! AXValue, .cgPoint, &at), AXValueGetValue(s as! AXValue, .cgSize, &size)
  else { return nil }
  return CGRect(origin: at, size: size)
}

/** Apps by what they are called for good, so that one started anew is the same. */
var apps: [pid_t: String] = [:]
func appOf(_ pid: pid_t) -> String {
  if let known = apps[pid] { return known }
  let name = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier ?? String(pid)
  apps[pid] = name
  return name
}
/** Elements by the order they were seen in. */
var seen: [AXUIElement] = []
func numberOf(_ e: AXUIElement) -> String {
  if let i = seen.firstIndex(where: { CFEqual($0, e) }) { return String(i + 1) }
  seen.append(e)
  return String(seen.count)
}

struct Window { var number: String, pid: pid_t, bounds: CGRect, layer: Int }
/** The windows on the screen that somebody could write in, front to back. */
func windows() -> [Window] {
  let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  return all.compactMap { w in
    guard let number = w[kCGWindowNumber as String] as? Int, let pid = w[kCGWindowOwnerPID as String] as? pid_t, let held = w[kCGWindowBounds as String] as? NSDictionary,
      let bounds = CGRect(dictionaryRepresentation: held), bounds.width >= 120, bounds.height >= 24, w[kCGWindowAlpha as String] as? Double ?? 1 > 0
    else { return nil }
    return Window(number: String(number), pid: pid, bounds: bounds, layer: w[kCGWindowLayer as String] as? Int ?? 0)
  }
}

struct Look { var pid: pid_t?, app: String?, window: String?, el: String?, kind = "blank", windows: [Window] = [] }
let writes: Set<String> = [kAXTextAreaRole, kAXTextFieldRole, kAXComboBoxRole]
/** What holds other things and says nothing of its own. */
let frames: Set<String> = [kAXWindowRole, kAXGroupRole, kAXScrollAreaRole, kAXSplitGroupRole, kAXLayoutAreaRole, kAXApplicationRole, kAXUnknownRole, "AXWebArea"]

func look() -> Look {
  var l = Look()
  l.windows = windows()
  let front = element(attribute(AXUIElementCreateSystemWide(), kAXFocusedApplicationAttribute))
  var pid: pid_t = 0
  if let front, AXUIElementGetPid(front, &pid) == .success { l.pid = pid } else { l.pid = l.windows.first { $0.layer == 0 }?.pid }
  guard let owner = l.pid else { return l }
  l.app = appOf(owner)
  guard let e = element(attribute(front ?? AXUIElementCreateApplication(owner), kAXFocusedUIElementAttribute)) else {
    // It says nothing: the one of its windows in front.
    l.window = l.windows.first { $0.pid == owner }?.number
    return l
  }
  l.el = numberOf(e)
  let role = attribute(e, kAXRoleAttribute) as? String ?? ""
  l.kind = attribute(e, kAXSubroleAttribute) as? String == kAXSecureTextFieldSubrole ? "password" : writes.contains(role) ? "text" : role.isEmpty || frames.contains(role) ? "blank" : "other"
  // Its window has no number of its own to ask for, but the same place on the screen.
  if let at = (role == kAXWindowRole ? e : element(attribute(e, kAXWindowAttribute))).flatMap(frame) {
    l.window = l.windows.first { $0.pid == owner && abs($0.bounds.minX - at.minX) < 2 && abs($0.bounds.minY - at.minY) < 2 && abs($0.bounds.width - at.width) < 2 && abs($0.bounds.height - at.height) < 2 }?.number
  }
  return l
}

/** Whether the keyboard is still there. */
func still(_ ask: [String: Any]) -> String? {
  let l = look()
  if l.kind == "password" { return "password" }
  return l.app == ask["app"] as? String && l.window == ask["window"] as? String ? nil : "moved"
}

say(["ready": true, "own": parent.map(appOf) ?? ""])
while let line = readLine() {
  guard let ask = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any], let id = ask["id"] as? Int else { continue }
  func done(_ no: String?) { say(no.map { ["id": id, "no": $0] } ?? ["id": id, "ok": true]) }
  switch ask["do"] as? String {
  case "look":
    let l = look()
    // Chrome's kin say what has the keyboard in them only once they are asked to.
    if ask["wake"] as? Bool ?? false, let pid = l.pid { AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanTrue) }
    say(["id": id, "app": l.app ?? NSNull(), "window": l.window ?? NSNull(), "el": l.el ?? NSNull(), "is": l.kind, "windows": l.windows.map { [$0.number, appOf($0.pid)] }, "guard": IsSecureEventInputEnabled()])
  case "press":
    done(press(ask["mods"] as? [String] ?? [], ask["key"] as? String ?? "", at: ask["at"] as? String))
  case "type":
    if let no = still(ask) {
      done(no)
      continue
    }
    for c in ask["text"] as? String ?? "" where !c.isNewline {
      let units = Array(String(c).utf16)
      post(0, down: true, [], units)
      post(0, down: false, [], units)
      pause(0.004)
    }
    // Whoever has it is a moment in reading them, and may bring something else up at one: the next look has to come after that.
    pause(0.03)
    done(nil)
  case "enter":
    if let no = still(ask) {
      done(no)
      continue
    }
    post(kVK_Return, down: true, [])
    pause(0.03)
    post(kVK_Return, down: false, [])
    done(nil)
  default: done("key")
  }
}
// What was posted goes out before this ends.
pause(0.05)
