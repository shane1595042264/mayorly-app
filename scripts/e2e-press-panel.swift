// A stand-in for Skydive's panel, for src/main/press.test.ts on CI's Mac: Control+Option+K brings it up and ends it. Up, it
// has a frame round the whole screen that lets every click through, a glow, and a panel with a box to write in, whose window
// is larger than it says, for its shadow. With "shy" it leaves the keyboard where it was. What it does goes into a file.
import AppKit
import Carbon

let shy = CommandLine.arguments[1] == "shy"
let file = CommandLine.arguments[2]
final class Panel: NSPanel {
  var says: NSRect?
  override var canBecomeKey: Bool { true }
  override func accessibilityFrame() -> NSRect { says ?? super.accessibilityFrame() }
}
final class Box: NSTextView {
  override func insertNewline(_ sender: Any?) {
    state.entered += 1
    tell()
  }
}
var state = (pressed: 0, up: false, entered: 0)
let screen = NSScreen.screens[0].frame
func window(_ at: NSRect, _ level: Int, through: Bool) -> Panel {
  let w = Panel(contentRect: at, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
  w.level = NSWindow.Level(level)
  w.isOpaque = false
  w.backgroundColor = NSColor.systemBlue.withAlphaComponent(through ? 0.05 : 0.9)
  w.ignoresMouseEvents = through
  w.hidesOnDeactivate = false
  return w
}
let frame = window(screen, 106, through: true)
let glow = window(NSRect(x: screen.midX - 200, y: screen.maxY - 170, width: 400, height: 166), 105, through: true)
let panel = window(NSRect(x: screen.midX - 255, y: screen.maxY - 160, width: 510, height: 157), 104, through: false)
panel.says = NSRect(x: panel.frame.minX, y: panel.frame.minY + 41, width: 510, height: 116)
let box = Box(frame: NSRect(x: 150, y: 60, width: 190, height: 22))
panel.contentView!.addSubview(box)
panel.initialFirstResponder = shy ? nil : box

func tell() {
  let line: [String: Any] = ["pressed": state.pressed, "up": state.up, "entered": state.entered, "text": box.string, "focused": panel.isKeyWindow]
  try? JSONSerialization.data(withJSONObject: line).write(to: URL(fileURLWithPath: file), options: .atomic)
}
func toggle() {
  state.pressed += 1
  state.up.toggle()
  if state.up {
    frame.orderFrontRegardless()
    glow.orderFrontRegardless()
    panel.orderFrontRegardless()
    if !shy {
      panel.makeKey()
      panel.makeFirstResponder(box)
    }
  } else { [frame, glow, panel].forEach { $0.orderOut(nil) } }
  tell()
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
  toggle()
  return noErr
}, 1, &spec, nil, nil)
var key: EventHotKeyRef?
RegisterEventHotKey(UInt32(kVK_ANSI_K), UInt32(controlKey | optionKey), EventHotKeyID(signature: 0x4D41594F, id: 1), GetApplicationEventTarget(), 0, &key)
Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in
  if FileManager.default.fileExists(atPath: file + ".end") { exit(0) }
  tell()
}
tell()
app.run()
