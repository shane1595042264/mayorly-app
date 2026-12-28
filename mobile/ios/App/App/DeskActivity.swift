import ActivityKit
import Foundation

// The desk's Live Activity, one at a time: put up, changed and ended here, whether the page says so
// (LiveActivity.swift) or Siri moved the desk with no page running (SiriDesk.swift). iOS 16.2 and later.

@available(iOS 16.2, *)
enum DeskActivity {
    /// False where the person has Live Activities off.
    static func show(_ state: DeskAttributes.ContentState) async throws -> Bool {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return false }
        // Stale a little after the end. iOS draws it again then, once, and it goes on with the blocks that come after.
        let stale = state.paused ? nil : state.end.map { $0.addingTimeInterval(1) }
        let content = ActivityContent(state: state, staleDate: stale)
        let there = Activity<DeskAttributes>.activities
        // iOS ends one after eight hours and leaves it on the lock screen for hours more, where no update reaches it.
        let running = there.filter { $0.activityState == .active || $0.activityState == .stale }
        for old in there where !running.contains(where: { $0.id == old.id }) { await old.end(nil, dismissalPolicy: .immediate) }
        if let first = running.first {
            for extra in running.dropFirst() { await extra.end(nil, dismissalPolicy: .immediate) }
            await first.update(content)
        } else {
            // With a token of its own the server keeps it true (PushToken.swift). A build that may not have pushes puts it up without.
            do {
                _ = try Activity.request(attributes: DeskAttributes(), content: content, pushType: .token)
            } catch {
                _ = try Activity.request(attributes: DeskAttributes(), content: content, pushType: nil)
            }
        }
        return true
    }

    /// What is up now.
    static var shown: DeskAttributes.ContentState? {
        Activity<DeskAttributes>.activities.first { $0.activityState == .active || $0.activityState == .stale }?.content.state
    }

    static func end() async {
        for a in Activity<DeskAttributes>.activities { await a.end(nil, dismissalPolicy: .immediate) }
    }
}
