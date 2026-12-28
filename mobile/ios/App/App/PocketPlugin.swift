import Capacitor
import Foundation

// For the page (src/phone/pocket.ts), of what goes on while it is closed (Refresh.swift, PushToken.swift, Found.swift).
//
//   account    {writer?}: somebody signed in or out, and the name this page writes the account under
//   since      {revision?}: the account's revision by which something was set here since the page asked last
//   found      {tasks: [{id, title, place}]}: the open tasks, for the phone's search
//   search     {on}: whether they are in it
//   setSearch  {on}

@available(iOS 17.0, *)
@objc(PocketPlugin)
public class PocketPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PocketPlugin"
    public let jsName = "Pocket"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "account", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "since", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "found", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "search", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSearch", returnType: CAPPluginReturnPromise)
    ]

    @objc func account(_ call: CAPPluginCall) {
        let writer = call.getString("writer")
        Task {
            await PushToken.shared.writes(as: writer)
            call.resolve()
        }
    }

    @objc func since(_ call: CAPPluginCall) { call.resolve(Refresh.wasSet().map { ["revision": $0] } ?? [:]) }

    @objc func found(_ call: CAPPluginCall) {
        guard let all = call.getArray("tasks"), JSONSerialization.isValidJSONObject(all), let data = try? JSONSerialization.data(withJSONObject: all),
              let tasks = try? JSONDecoder().decode([FoundTask].self, from: data) else { return call.reject("tasks could not be read") }
        Task {
            await Found.shared.set(tasks)
            call.resolve()
        }
    }

    @objc func search(_ call: CAPPluginCall) { call.resolve(["on": Found.shared.on]) }

    @objc func setSearch(_ call: CAPPluginCall) {
        guard let on = call.getBool("on") else { return call.reject("on is required") }
        Task {
            await Found.shared.turn(on)
            call.resolve(["on": on])
        }
    }
}
