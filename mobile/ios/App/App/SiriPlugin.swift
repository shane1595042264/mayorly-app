import Capacitor
import Foundation
import UIKit

// Siri's commands to the page, which runs the desk while Mayorly is open, and its words back (src/phone/siri.ts).
//
//   take            {commands, talk}: what waits, oldest first, and the conversation so far; one stays until it is done
//   done            {id, says, talk, options?, asks?}: carried out, and what Siri says, or asks
//   refresh         the page wrote the tasks' names anew: Siri reads them
//   openShortcuts   the Shortcuts app
//
// Events: command, one waits, or a line shared from another app does; moved, the server moved the account on.

@available(iOS 17.0, *)
@objc(SiriPlugin)
public class SiriPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SiriPlugin"
    public let jsName = "Siri"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "take", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "done", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "refresh", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openShortcuts", returnType: CAPPluginReturnPromise)
    ]
    private var heard: [NSObjectProtocol] = []

    override public func load() {
        for (name, event) in [(SiriDesk.waits, "command"), (SiriDesk.moved, "moved")] {
            heard.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                self?.notifyListeners(event, data: [:])
            })
        }
        // A line shared from another app may wait (ShareTask): the page takes it in as it comes to the front.
        heard.append(NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            if !SharedLine.all().isEmpty { self?.notifyListeners("command", data: [:]) }
        })
    }

    deinit {
        heard.forEach(NotificationCenter.default.removeObserver)
    }

    @objc func take(_ call: CAPPluginCall) {
        Task {
            let (commands, talk) = await SiriDesk.shared.take()
            var answer: [String: Any] = ["commands": commands.map { c -> [String: Any] in
                var o: [String: Any] = ["id": c.id, "kind": c.kind.rawValue, "text": c.text, "picked": c.picked, "sent": c.sent, "at": c.at]
                if let id = c.taskId { o["taskId"] = id }
                if let of = c.of { o["of"] = of }
                return o
            }]
            if let talk = talk { answer["talk"] = talk }
            call.resolve(answer)
        }
    }

    @objc func done(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let says = call.getString("says") else {
            call.reject("id and says are required")
            return
        }
        let options = call.getArray("options", JSObject.self)?.compactMap { o -> SiriAnswer.Choice? in
            guard let id = o["id"] as? String, let title = o["title"] as? String else { return nil }
            return SiriAnswer.Choice(id: id, title: title, place: o["where"] as? String ?? "")
        }
        let answer = SiriAnswer(says: says, talk: call.getString("talk"), options: options, asks: call.getBool("asks"))
        Task {
            await SiriDesk.shared.done(id, answer)
            call.resolve()
        }
    }

    @objc func refresh(_ call: CAPPluginCall) {
        SiriDesk.share()
        MayorlyShortcuts.updateAppShortcutParameters()
        call.resolve()
    }

    @objc func openShortcuts(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: "shortcuts://") else { return call.resolve() }
            UIApplication.shared.open(url, options: [:]) { _ in call.resolve() }
        }
    }
}
