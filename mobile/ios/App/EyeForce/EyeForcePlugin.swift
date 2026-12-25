import Capacitor
import FamilyControls
import SwiftUI
import UIKit

// The app's side of the eye break's force mode (EyeForce.swift), for src/phone/force.ts:
//
//   status  {access, picked, on, minute}, never asks. access: unasked, refused, allowed, or none on an iPhone before iOS 16
//   ask     asks for Screen Time if iOS has not been asked, then the same
//   pick    iOS's own list of the apps to cover, then the same; what was picked is only a number to the page
//   set     {on, minute?, sound}: turns it on or off, then the same
//
// Registered by its name in capacitor.config.json (scripts/ios-force.mjs), so no file of the app every phone runs
// knows of it, and the updates over the air reach this build like any other.

@objc(EyeForcePlugin)
public class EyeForcePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "EyeForcePlugin"
    public let jsName = "EyeForce"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise)
    ]

    override public func load() {
        guard #available(iOS 16.0, *) else { return }
        let center = NotificationCenter.default
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            EyeForce.front = true
            Self.look()
        }
        center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { _ in EyeForce.front = false }
        Self.look()
    }

    /// Mayorly is opened: what wakes the monitor is topped up, and nothing stays covered that has had its time.
    @available(iOS 16.0, *)
    private static func look() {
        DispatchQueue.global(qos: .utility).async {
            EyeForce.uncoverIfOver()
            if EyeForce.setting?.on == true { EyeForce.watch() }
            if let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first {
                try? EyeForce.notes.write(to: library.appendingPathComponent("force.log"), atomically: true, encoding: .utf8)
            }
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.resolve(["access": "none"]) }
        Task { call.resolve(await Self.now()) }
    }

    @objc func ask(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.resolve(["access": "none"]) }
        Task {
            var said: String?
            do {
                try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
            } catch {
                said = "\(error)"
                EyeForce.note("Screen Time: \(error)")
            }
            var answer = await Self.now()
            if let said { answer["error"] = said }
            call.resolve(answer)
        }
    }

    @objc func pick(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.resolve(["access": "none"]) }
        DispatchQueue.main.async { [weak self] in
            guard let page = self?.bridge?.viewController else { return call.reject("No screen to show the list on") }
            let sheet = UIHostingController(rootView: PickApps(chosen: EyeForce.picked) { chosen in
                page.dismiss(animated: true)
                if let chosen { EyeForce.picked = chosen }
                Task { call.resolve(await Self.now()) }
            })
            // Closed by a swipe it would never answer.
            sheet.isModalInPresentation = true
            page.present(sheet, animated: true)
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.resolve(["access": "none"]) }
        let on = call.getBool("on") ?? false
        let sound = call.getBool("sound") ?? true
        let given = call.getInt("minute")
        DispatchQueue.global(qos: .userInitiated).async {
            let was = EyeForce.setting
            // Turned on now, the first break is 20 minutes from now, less the seconds of this minute.
            let minute = given ?? (was?.on == true ? was!.minute : Calendar.current.component(.minute, from: Date()) % 20)
            EyeForce.setting = EyeForce.Setting(on: on, minute: minute, sound: sound)
            if on {
                if was?.on != true || was?.minute != minute {
                    EyeForce.stop()
                    // The minute it is turned on in is no break of its own.
                    let at = EyeForce.breakBefore(Date(), minute: minute)
                    EyeForce.cover = EyeForce.Cover(at: at, until: at)
                    EyeForce.note("on, at minute \(minute) and every 20 after it")
                }
                EyeForce.watch()
            } else {
                EyeForce.stop()
                if was?.on == true { EyeForce.note("off") }
            }
            Task { call.resolve(await Self.now()) }
        }
    }

    @available(iOS 16.0, *)
    private static func now() async -> [String: Any] {
        guard EyeForce.works else { return ["access": "none"] }
        let center = AuthorizationCenter.shared
        var status = center.authorizationStatus
        // Just started, iOS says "not determined" for a moment, whatever was answered.
        for _ in 0..<10 where status == .notDetermined && EyeForce.setting != nil {
            try? await Task.sleep(nanoseconds: 100_000_000)
            status = center.authorizationStatus
        }
        let apps = EyeForce.picked
        let access: String
        switch status {
        case .notDetermined: access = "unasked"
        case .denied: access = "refused"
        default: access = "allowed"
        }
        var answer: [String: Any] = ["access": access, "picked": apps.applicationTokens.count + apps.categoryTokens.count + apps.webDomainTokens.count, "on": EyeForce.setting?.on ?? false]
        if let minute = EyeForce.setting?.minute { answer["minute"] = minute }
        return answer
    }
}

@available(iOS 16.0, *)
private struct PickApps: View {
    @State var chosen: FamilyActivitySelection
    let done: (FamilyActivitySelection?) -> Void

    var body: some View {
        NavigationView {
            FamilyActivityPicker(headerText: "Covered for 20 seconds, every 20 minutes", selection: $chosen)
                .navigationTitle("Apps to cover")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { done(chosen) } }
                }
        }
        .navigationViewStyle(.stack)
    }
}
