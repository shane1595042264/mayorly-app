import ActivityKit
import Capacitor
import Foundation

// The desk on the lock screen and in the Dynamic Island (DeskWidget draws it). The page calls
// show() whenever the block, its task or the pause changes and end() when the desk stands down;
// one activity at a time. iOS 16.2 and later; older phones answer shown: false.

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
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { call.resolve(["shown": false]); return }
        let start = Date(timeIntervalSince1970: (call.getDouble("start") ?? 0) / 1000)
        let end = call.getDouble("end").map { Date(timeIntervalSince1970: $0 / 1000) }
        let state = DeskAttributes.ContentState(
            title: call.getString("title") ?? "",
            kind: call.getString("kind") ?? "",
            start: start,
            end: end,
            paused: call.getBool("paused") ?? false,
            left: (call.getDouble("left") ?? 0) / 1000,
            color: call.getString("color") ?? "#e0533d",
            next: call.getString("next") ?? ""
        )
        // Stale a little after the end: the island then says the block is over and what is next.
        let stale = state.paused ? nil : end.map { $0.addingTimeInterval(1) }
        let content = ActivityContent(state: state, staleDate: stale)
        Task {
            let running = Activity<DeskAttributes>.activities
            if let first = running.first {
                for extra in running.dropFirst() { await extra.end(nil, dismissalPolicy: .immediate) }
                await first.update(content)
                call.resolve(["shown": true])
                return
            }
            do {
                _ = try Activity.request(attributes: DeskAttributes(), content: content, pushType: nil)
                call.resolve(["shown": true])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(); return }
        Task {
            for a in Activity<DeskAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
            call.resolve()
        }
    }
}
