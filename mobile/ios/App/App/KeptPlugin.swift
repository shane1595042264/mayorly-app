import Capacitor
import Foundation
import UIKit
import WidgetKit

// The keychain for the page, and what the widgets show (src/phone/shared.ts; Kept.swift).
//
//   get      {name} to {value?}: none where there is none; rejects where it could not be read
//   put      {name, value}
//   remove   {name}
//   widgets  {json}: what the widgets and the share sheet go by; drawn anew where it is another

@objc(KeptPlugin)
public class KeptPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KeptPlugin"
    public let jsName = "Kept"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "put", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "widgets", returnType: CAPPluginReturnPromise)
    ]
    /// The secrets the page may name; the rest of what is kept is the native parts' own.
    private static let secrets = [Kept.session, "ai"]
    private var heard: NSObjectProtocol?

    override public func load() {
        try? Self.moveIn()
        // The page writes where a command goes, and as which phone, for Siri (siri.json); the share sheet has it from here.
        // As Mayorly leaves the front the page writes it last, so this waits for that.
        heard = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { Self.shareSoon() }
        }
        Self.share()
    }

    deinit {
        if let heard { NotificationCenter.default.removeObserver(heard) }
    }

    /// The keychain outlives an app that was deleted. Deleting Mayorly signs out, as it did when all of this was in its
    /// folder, so the first run of a new install takes away what the last one left. An empty file in the app's own folder
    /// says that it has: iOS tells whether a file is there before the phone was ever unlocked too, which it does not for
    /// what a setting says, and a sign-in taken for the last install's would be gone. Nothing is read or written before.
    private static func moveIn() throws {
        let files = FileManager.default
        let folder = try files.url(for: .libraryDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("mayorly")
        let here = folder.appendingPathComponent("moved-in")
        guard !files.fileExists(atPath: here.path) else { return }
        for name in secrets + [Kept.phone, Kept.widgets, Kept.alarms] { try Kept.remove(name) }
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        try Data().write(to: here)
    }

    private static func share() {
        if #available(iOS 17.0, *) { SiriDesk.share() }
    }

    @MainActor private static func shareSoon() {
        let task = UIApplication.shared.beginBackgroundTask()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            share()
            UIApplication.shared.endBackgroundTask(task)
        }
    }

    private func name(_ call: CAPPluginCall) -> String? {
        guard let name = call.getString("name"), Self.secrets.contains(name) else {
            call.reject("No such thing is kept")
            return nil
        }
        return name
    }

    @objc func get(_ call: CAPPluginCall) {
        guard let name = name(call) else { return }
        do {
            try Self.moveIn()
            let value = try Kept.read(name).map { String(decoding: $0, as: UTF8.self) }
            call.resolve(value.map { ["value": $0] } ?? [:])
        } catch {
            call.reject("\(error)")
        }
    }

    @objc func put(_ call: CAPPluginCall) {
        guard let name = name(call) else { return }
        guard let value = call.getString("value") else { return call.reject("value is required") }
        do {
            try Self.moveIn()
            try Kept.write(name, Data(value.utf8))
            call.resolve()
        } catch {
            call.reject("\(error)")
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let name = name(call) else { return }
        do {
            try Kept.remove(name)
            call.resolve()
        } catch {
            call.reject("\(error)")
        }
    }

    @objc func widgets(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else { return call.reject("json is required") }
        Self.share()
        do {
            try Self.moveIn()
            if try Kept.put(Kept.widgets, Data(json.utf8)) {
                if #available(iOS 17.0, *) { SiriDesk.drawAnew() } else { WidgetCenter.shared.reloadAllTimelines() }
            }
            call.resolve()
        } catch {
            call.reject("\(error)")
        }
    }
}
