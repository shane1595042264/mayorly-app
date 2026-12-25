import Foundation
import ManagedSettings

// Finish on the cover: before the 20 seconds are over it only says how long it still takes, after them it opens the app.

@available(iOS 16.0, *)
class EyeShieldAction: ShieldActionDelegate {
    override func handle(action: ShieldAction, for application: ApplicationToken, completionHandler: @escaping (ShieldActionResponse) -> Void) { finish(completionHandler) }
    override func handle(action: ShieldAction, for webDomain: WebDomainToken, completionHandler: @escaping (ShieldActionResponse) -> Void) { finish(completionHandler) }
    override func handle(action: ShieldAction, for category: ActivityCategoryToken, completionHandler: @escaping (ShieldActionResponse) -> Void) { finish(completionHandler) }

    private func finish(_ answer: @escaping (ShieldActionResponse) -> Void) {
        let left = EyeForce.left
        guard left > 0 else {
            EyeForce.uncover()
            EyeForce.note("Finish: opened")
            return answer(.none)
        }
        EyeForce.note("Finish: \(Int(left.rounded(.up))) s too early")
        EyeForce.cover?.asked = true
        // Deferred, iOS asks for the cover again, which then says the seconds.
        answer(.defer)
        // The monitor takes the cover away. Where iOS ended that one, this one does it if it is still there.
        ProcessInfo.processInfo.performExpiringActivity(withReason: "Eye break") { ended in
            guard !ended else { return }
            Thread.sleep(forTimeInterval: left + 0.3)
            EyeForce.uncoverIfOver()
        }
    }
}
