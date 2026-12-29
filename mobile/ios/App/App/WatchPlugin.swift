import Capacitor
import WatchConnectivity

// Only a one-use link code crosses to the watch. Its session is claimed and kept there.
@objc(WatchPlugin)
public class WatchPlugin: CAPPlugin, CAPBridgedPlugin, WCSessionDelegate {
    public let identifier = "WatchPlugin"
    public let jsName = "MayorlyWatch"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deliver", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "forget", returnType: CAPPluginReturnPromise)
    ]
    private var needsSignIn = false
    private var pendingCode: String?
    private let forgetKey = "mayorly-watch-forget"
    override public func load() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }
    private func requested(_ context: [String: Any]) {
        DispatchQueue.main.async { [weak self] in
            self?.needsSignIn = context["needsSignIn"] as? Bool == true
            if self?.needsSignIn == true { self?.notifyListeners("needsSignIn", data: [:], retainUntilConsumed: true) }
        }
    }
    public func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        DispatchQueue.main.async { [weak self] in self?.flush() }
        requested(session.receivedApplicationContext)
    }
    public func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) { requested(applicationContext) }
    public func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { requested(message) }
    public func sessionDidBecomeInactive(_ session: WCSession) {}
    public func sessionDidDeactivate(_ session: WCSession) { session.activate() }
    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            call.resolve(["installed": WCSession.default.isWatchAppInstalled, "needsSignIn": self?.needsSignIn == true])
        }
    }
    private func flush() {
        guard WCSession.default.activationState == .activated else { return }
        do {
            if UserDefaults.standard.bool(forKey: forgetKey) {
                try WCSession.default.updateApplicationContext(["signedOut": true])
                UserDefaults.standard.removeObject(forKey: forgetKey)
            } else if let code = pendingCode {
                try WCSession.default.updateApplicationContext(["code": code])
                pendingCode = nil
            }
        } catch { /* The next activation tries again. */ }
    }
    @objc func deliver(_ call: CAPPluginCall) {
        guard let code = call.getString("code"), code.count == 8 else { return call.reject("A link code is required") }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return call.reject("Could not reach the watch") }
            pendingCode = code
            UserDefaults.standard.removeObject(forKey: forgetKey)
            needsSignIn = false
            flush()
            call.resolve()
        }
    }
    @objc func forget(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return call.reject("Could not reach the watch") }
            pendingCode = nil
            UserDefaults.standard.set(true, forKey: forgetKey)
            flush()
            call.resolve()
        }
    }
}
