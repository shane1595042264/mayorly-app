import AppKit
import CoreGraphics
import Foundation
import ScreenCaptureKit

// The screen as it is when somebody asks an AI something, for shot.ts. One run a picture, and nothing of it is written
// down: it goes out on stdout, and Mayorly hands it to whoever answers.
//
//   shot status                       whether macOS lets Mayorly see the screen; asks nobody
//   shot ask                          has macOS ask, the first time
//   shot take active|main MOST APP    the screen in use, or the one with the menu bar, no side longer than MOST pixels,
//                                     without the windows of APP (Mayorly's own)
//
// It answers with one line of JSON: {"ok":true,"width":..,"height":..,"data":"<JPEG, base64>"}, or {"ok":false,"why":..}:
// "permission", "old" (before macOS 14, which has no such picture to give), or in macOS's own words.

func say(_ x: [String: Any]) -> Never {
  if let d = try? JSONSerialization.data(withJSONObject: x) {
    FileHandle.standardOutput.write(d)
    FileHandle.standardOutput.write(Data("\n".utf8))
  }
  exit(0)
}

/** The screen in use: where the app in front has its window, else where the pointer is. */
func screenInUse(without app: String) -> CGDirectDisplayID {
  let own = Set(NSRunningApplication.runningApplications(withBundleIdentifier: app).map { $0.processIdentifier })
  let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
  let windows = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []).filter {
    ($0[kCGWindowLayer as String] as? Int) == 0 && !own.contains(($0[kCGWindowOwnerPID as String] as? pid_t) ?? 0)
  }
  // They come from the front to the back.
  let of = windows.first { ($0[kCGWindowOwnerPID as String] as? pid_t) == front } ?? windows.first
  var at = CGEvent(source: nil)?.location ?? .zero
  if let b = of?[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b) { at = CGPoint(x: r.midX, y: r.midY) }
  var id = CGMainDisplayID()
  var n: UInt32 = 0
  CGGetDisplaysWithPoint(at, 1, &id, &n)
  return n > 0 ? id : CGMainDisplayID()
}

@available(macOS 14.0, *)
func take(_ id: CGDirectDisplayID, most: Int, without app: String) async throws -> [String: Any] {
  let all = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
  guard let display = all.displays.first(where: { $0.displayID == id }) ?? all.displays.first else { return ["ok": false, "why": "There is no screen"] }
  let filter = SCContentFilter(display: display, excludingApplications: all.applications.filter { $0.bundleIdentifier == app }, exceptingWindows: [])
  let real = (width: Double(filter.contentRect.width) * Double(filter.pointPixelScale), height: Double(filter.contentRect.height) * Double(filter.pointPixelScale))
  let k = min(1, Double(most) / max(real.width, real.height, 1))
  let how = SCStreamConfiguration()
  how.width = Int((real.width * k).rounded())
  how.height = Int((real.height * k).rounded())
  // "What is this" is said of what the pointer is on.
  how.showsCursor = true
  let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: how)
  guard let jpeg = NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [.compressionFactor: 0.75]) else { return ["ok": false, "why": "It made no picture"] }
  return ["ok": true, "width": image.width, "height": image.height, "data": jpeg.base64EncodedString()]
}

let args = CommandLine.arguments
let allowed = CGPreflightScreenCaptureAccess()
switch args.count > 1 ? args[1] : "" {
case "status":
  say(["ok": allowed])
case "ask":
  say(["ok": allowed || CGRequestScreenCaptureAccess()])
case "take" where args.count > 4:
  // Asked for without leave, macOS would put its question over whatever they are doing.
  guard allowed else { say(["ok": false, "why": "permission"]) }
  guard #available(macOS 14.0, *) else { say(["ok": false, "why": "old"]) }
  let id = args[2] == "main" ? CGMainDisplayID() : screenInUse(without: args[4])
  let most = max(200, Int(args[3]) ?? 1920)
  Task {
    do {
      say(try await take(id, most: most, without: args[4]))
    } catch {
      say(["ok": false, "why": error.localizedDescription])
    }
  }
  RunLoop.main.run()
default:
  FileHandle.standardError.write(Data("shot status | ask | take active|main MOST APP\n".utf8))
  exit(2)
}
