import Capacitor
import Foundation

// The desk on the lock screen and in the Dynamic Island (DeskWidget draws it). The page calls
// show() whenever the block, its task or the pause changes and end() when the desk stands down;
// one activity at a time (DeskActivity.swift). What it shows is made in src/phone/glance.ts and
// course.ts. iOS 16.2 and later; older phones answer shown: false.

@objc(LiveActivityPlugin)
public class LiveActivityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LiveActivityPlugin"
    public let jsName = "LiveActivity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise)
    ]

    @objc func show(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(["shown": false]); return }
        guard let said = call.options, JSONSerialization.isValidJSONObject(said), let data = try? JSONSerialization.data(withJSONObject: said),
              let shown = try? JSONDecoder().decode(DeskShown.self, from: data) else {
            call.reject("What to show could not be read")
            return
        }
        Task {
            do {
                call.resolve(["shown": try await DeskActivity.show(DeskAttributes.ContentState(shown))])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(); return }
        Task {
            await DeskActivity.end()
            call.resolve()
        }
    }
}
