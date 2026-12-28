import CoreSpotlight
import Foundation
import UniformTypeIdentifiers

// The open tasks in the phone's own search (Spotlight), each opening its sheet in Mayorly. Their titles then lie in the
// phone's index, which stays on it; Settings turns it off, and takes them all out again. What is in there is written down
// here, so that only what is another goes in, and what was cleared comes out.

struct FoundTask: Codable, Equatable, Sendable {
    let id: String
    let title: String
    /// Its ledger.
    let place: String
}

actor Found {
    static let shared = Found()
    private static let offKey = "found.off"
    private static let domain = "tasks"
    /// All of them go in anew once a week: iOS may have lost its index, and says so to nobody.
    private static let week = 7.0 * 86_400

    private struct Kept: Codable {
        var at: Date
        var tasks: [FoundTask]
    }

    nonisolated var on: Bool { !UserDefaults.standard.bool(forKey: Self.offKey) }

    func turn(_ on: Bool) async {
        UserDefaults.standard.set(!on, forKey: Self.offKey)
        if !on { await clear() }
    }

    func set(_ tasks: [FoundTask]) async {
        guard on, CSSearchableIndex.isIndexingAvailable() else { return }
        let was = Self.file.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(Kept.self, from: $0) }
        let fresh = was.map { abs($0.at.timeIntervalSinceNow) < Self.week } ?? false
        let there = fresh ? was?.tasks ?? [] : []
        guard !fresh || there != tasks else { return }
        let index = CSSearchableIndex.default()
        do {
            if fresh {
                let ids = Set(tasks.map(\.id))
                let gone = there.map(\.id).filter { !ids.contains($0) }
                if !gone.isEmpty { try await index.deleteSearchableItems(withIdentifiers: gone) }
            } else {
                try await index.deleteSearchableItems(withDomainIdentifiers: [Self.domain])
            }
            let known = Dictionary(there.map { ($0.id, $0) }) { $1 }
            let new = tasks.filter { known[$0.id] != $0 }.map(Self.item)
            if !new.isEmpty { try await index.indexSearchableItems(new) }
            guard on else { return await clear() }
            if let at = Self.file, let data = try? JSONEncoder().encode(Kept(at: fresh ? was!.at : Date(), tasks: tasks)) { try? data.write(to: at, options: .atomic) }
        } catch {
            // Nobody knows what is in there by now: all of it goes in anew the next time.
            if let at = Self.file { try? FileManager.default.removeItem(at: at) }
        }
    }

    private func clear() async {
        try? await CSSearchableIndex.default().deleteSearchableItems(withDomainIdentifiers: [Self.domain])
        if let at = Self.file { try? FileManager.default.removeItem(at: at) }
    }

    private static func item(_ t: FoundTask) -> CSSearchableItem {
        let about = CSSearchableItemAttributeSet(contentType: .text)
        about.title = t.title
        about.contentDescription = t.place
        let item = CSSearchableItem(uniqueIdentifier: t.id, domainIdentifier: domain, attributeSet: about)
        // Otherwise it is gone from there after a month.
        item.expirationDate = .distantFuture
        return item
    }

    private static var file: URL? {
        FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first?.appendingPathComponent("mayorly/found.json")
    }

    /// The address of the task that was tapped in the search, as a widget's (src/phone/shared.ts). Nil: it is something else.
    nonisolated static func address(_ activity: NSUserActivity) -> URL? {
        guard activity.activityType == CSSearchableItemActionType, let id = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String,
              let name = id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return nil }
        return URL(string: "mayorly://task/\(name)")
    }
}
