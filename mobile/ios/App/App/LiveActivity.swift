import Capacitor
import Foundation

// The desk on the lock screen and in the Dynamic Island (DeskWidget draws it). The page calls
// show() whenever the block, its task or the pause changes and end() when the desk stands down;
// one activity at a time (DeskActivity.swift). iOS 16.2 and later; older phones answer shown: false.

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
        let state = DeskAttributes.ContentState(
            title: call.getString("title") ?? "",
            kind: call.getString("kind") ?? "",
            start: Date(timeIntervalSince1970: (call.getDouble("start") ?? 0) / 1000),
            end: call.getDouble("end").map { Date(timeIntervalSince1970: $0 / 1000) },
            paused: call.getBool("paused") ?? false,
            left: (call.getDouble("left") ?? 0) / 1000,
            color: call.getString("color") ?? "#e0533d",
            next: call.getString("next") ?? "",
            eye: Self.eye(call.getObject("eye"))
        )
        Task {
            do {
                call.resolve(["shown": try await DeskActivity.show(state)])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @available(iOS 16.2, *)
    private static func eye(_ o: JSObject?) -> DeskAttributes.Eye? {
        guard let o = o, let still = (o["still"] as? NSNumber)?.doubleValue, let drains = o["drains"] as? [NSNumber] else { return nil }
        return DeskAttributes.Eye(still: still, fills: (o["fills"] as? NSNumber)?.doubleValue, drains: drains.map(\.doubleValue))
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(); return }
        Task {
            await DeskActivity.end()
            call.resolve()
        }
    }
}
