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
        let heard = Heard(session.receivedApplicationContext)
        Task { @MainActor in receive(heard); requestIfNeeded() }
    }
    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in requestIfNeeded() }
    }
    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        let heard = Heard(applicationContext)
        Task { @MainActor in receive(heard) }
    }
    /// What a message says, taken out of it where it came in: a dictionary of anything may not go from one thread to another.
    private struct Heard: Sendable {
        let signedOut: Bool
        let code: String?
        init(_ message: [String: Any]) {
            signedOut = message["signedOut"] as? Bool == true
            code = message["code"] as? String
        }
    }
    private func receive(_ heard: Heard) {
        if heard.signedOut { store?.signOut(); return }
        guard store?.account == nil, !claiming, let code = heard.code else { return }
        claiming = true
        Task {
            await store?.claim(code)
            claiming = false
            if store?.account != nil { try? WCSession.default.updateApplicationContext(["needsSignIn": false]) }
        }
    }
}
