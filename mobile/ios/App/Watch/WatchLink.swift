import Foundation
import WatchConnectivity

@MainActor final class WatchLink: NSObject, WCSessionDelegate {
    private weak var store: SmallStore?
    private var claiming = false
    func start(_ store: SmallStore) {
        self.store = store
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }
    func requestIfNeeded() { if store?.account == nil { request() } }
    func request() {
        let session = WCSession.default
        guard session.activationState == .activated else { return }
        try? session.updateApplicationContext(["needsSignIn": true])
        if session.isReachable { session.sendMessage(["needsSignIn": true], replyHandler: nil) }
    }
    nonisolated func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        let context = session.receivedApplicationContext
        Task { @MainActor in receive(context); requestIfNeeded() }
    }
    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in requestIfNeeded() }
    }
    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        Task { @MainActor in receive(applicationContext) }
    }
    private func receive(_ message: [String: Any]) {
        if message["signedOut"] as? Bool == true { store?.signOut(); return }
        guard store?.account == nil, !claiming, let code = message["code"] as? String else { return }
        claiming = true
        Task {
            await store?.claim(code)
            claiming = false
            if store?.account != nil { try? WCSession.default.updateApplicationContext(["needsSignIn": false]) }
        }
    }
}
