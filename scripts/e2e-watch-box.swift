// A stand-in for Gemini's app, for src/main/macwatch.test.ts: a window with a sidebar full of chats, a chat full of
// messages, and a message box with its buttons beside it, one of which says Stop response for as long as "busy" was the
// last line on its stdin. It is never seen, never in front and never has the keyboard; it only says that its cursor is in
// the box ("box", as at first), or on a message ("message").
import AppKit

final class Rows: NSObject, NSTableViewDataSource, NSTableViewDelegate {
  let count: Int
  init(_ count: Int) { self.count = count }
  func numberOfRows(in tableView: NSTableView) -> Int { count }
  func tableView(_ tableView: NSTableView, viewFor column: NSTableColumn?, row: Int) -> NSView? {
    let cell = NSTableCellView()
    // One of the chats is called what the button is.
    let b = NSButton(title: row == 3 ? "Stop response" : "Chat \(row)", target: nil, action: nil)
    b.frame = NSRect(x: 0, y: 0, width: 180, height: 20)
    let message = NSTextView(frame: NSRect(x: 0, y: 0, width: 180, height: 20))
    message.isEditable = false
    message.string = "A message"
    cell.addSubview(count > 100 ? b : message)
    if count <= 100, row == 0 { aMessage = message }
    return cell
  }
}
var aMessage: NSView?
func list(_ rows: Rows, _ frame: NSRect) -> NSScrollView {
  let scroll = NSScrollView(frame: frame)
  let table = NSTableView(frame: NSRect(origin: .zero, size: frame.size))
  table.addTableColumn(NSTableColumn(identifier: .init("only")))
  table.dataSource = rows
  table.delegate = rows
  scroll.documentView = table
  return scroll
}
func button(_ says: String, _ x: CGFloat) -> NSButton {
  let b = NSButton(frame: NSRect(x: x, y: 0, width: 40, height: 20))
  b.title = ""
  b.setAccessibilityLabel(says)
  return b
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let window = NSWindow(contentRect: NSRect(x: -9000, y: -9000, width: 900, height: 600), styleMask: [.titled], backing: .buffered, defer: false)
window.alphaValue = 0
let (chats, messages) = (Rows(400), Rows(40))
let split = NSSplitView(frame: window.contentView!.bounds)
split.isVertical = true
split.addSubview(list(chats, NSRect(x: 0, y: 0, width: 200, height: 600)))
let half = NSView(frame: NSRect(x: 200, y: 0, width: 700, height: 600))
half.setAccessibilityElement(true)
half.setAccessibilityRole(.group)
let around = NSScrollView(frame: NSRect(x: 0, y: 0, width: 500, height: 40))
let box = NSTextView(frame: around.bounds)
around.documentView = box
let (mic, stop) = (button("Microphone", 560), button("Stop response", 560))
for v in [around, button("Attach", 510), mic, list(messages, NSRect(x: 0, y: 60, width: 700, height: 540))] { half.addSubview(v) }
split.addSubview(half)
window.contentView!.addSubview(split)
window.orderBack(nil)
app.setAccessibilityApplicationFocusedUIElement(box)

FileHandle.standardInput.readabilityHandler = { h in
  let said = String(decoding: h.availableData, as: UTF8.self)
  if said.isEmpty { exit(0) }
  DispatchQueue.main.async {
    for line in said.split(separator: "\n") {
      switch line {
      case "busy": half.replaceSubview(mic, with: stop)
      case "idle": half.replaceSubview(stop, with: mic)
      case "box": app.setAccessibilityApplicationFocusedUIElement(box)
      case "message": app.setAccessibilityApplicationFocusedUIElement(aMessage)
      default: break
      }
    }
    print("ok")
    fflush(stdout)
  }
}
print("up")
fflush(stdout)
app.run()
