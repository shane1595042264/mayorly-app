import Foundation

// What is shown of Mayorly outside its app, as the page and the server write it (src/phone/course.ts, widgets.ts): times
// in milliseconds. Shared by the app, the widgets and the share sheet.

/// The desk: the block it is on, and the ones that come after it with nobody there.
struct DeskShown: Codable, Hashable, Sendable {
    /// One that comes after. It is on from `start` to `end`; one that waits to be started has no end.
    struct Block: Codable, Hashable, Sendable {
        let title: String
        let kind: String
        let start: Double
        var end: Double?
        let color: String
        var rest: Bool?
        var left: Double?
        var done: String?
    }
    struct Eye: Codable, Hashable, Sendable {
        let still: Double
        var fills: Double?
        let drains: [Double]
    }
    let title: String
    let kind: String
    var start: Double
    var end: Double?
    /// Paused, or waiting to be started (`waits`): the clock stands at `left`.
    let paused: Bool
    let left: Double
    let color: String
    let next: String
    var eye: Eye?
    /// A rest: it can be skipped.
    var rest: Bool?
    var waits: Bool?
    /// What Done clears, by its id; without one there is no such button.
    var done: String?
    var blocks: [Block]?

    /// The desk as it is at a moment, with nobody having touched it since. Nil: the sitting is over by then, or goes on
    /// further than was worked out.
    func at(_ date: Date) -> DeskShown? {
        let t = date.timeIntervalSince1970 * 1000
        guard !paused, let end, t >= end else { return self }
        guard let b = blocks?.first(where: { t < $0.end ?? .infinity }) else { return nil }
        let waits = b.end == nil
        let then = blocks?.drop { $0.start <= b.start }.map { $0 }
        return DeskShown(title: b.title, kind: b.kind, start: b.start, end: b.end, paused: waits, left: b.left ?? 0, color: b.color, next: next, rest: b.rest, waits: waits ? true : nil, done: b.done, blocks: then)
    }

    /// The task, or, in a rest that asks for nothing, what it leads to: "Rest" stands over it already.
    var says: String { Self.says(title, kind, blocks) }
    static func says(_ title: String, _ kind: String, _ blocks: [Block]?) -> String {
        guard title == kind, let next = blocks?.first, next.title != title else { return title }
        return "Then \(next.title)"
    }

    /// When it is another: its end, and each end after that.
    var turns: [Date] {
        guard !paused, let end else { return [] }
        return ([end] + (blocks ?? []).compactMap(\.end)).map(Date.init(ms:))
    }
}

/// What the widgets and the share sheet go by.
struct WidgetFile: Codable, Hashable, Sendable {
    struct Task: Codable, Hashable, Sendable, Identifiable {
        let id: String
        let title: String
        let color: String
        /// When: "5:00 PM", or "late".
        var at: String?
        /// From here on it is late.
        var due: Double?
    }
    struct Day: Codable, Hashable, Sendable {
        /// The day's first moment.
        let from: Double
        let tasks: [Task]
        let more: Int
    }
    /// Where a shared line may go: the word written in front of it.
    struct Place: Codable, Hashable, Sendable, Identifiable {
        let prefix: String
        let name: String
        var color: String?
        var id: String { prefix }
    }
    let v: Int
    var desk: DeskShown?
    let days: [Day]
    let places: [Place]

    static func read() -> WidgetFile? { Kept.json(WidgetFile.self, Kept.widgets) }

    /// Nil past the last day that was worked out: the phone was not opened for so long.
    func day(_ date: Date) -> Day? {
        guard let day = days.last(where: { Date(ms: $0.from) <= date }), date < Date(ms: day.from).addingTimeInterval(25 * 3600) else { return nil }
        return day
    }
}

extension Date {
    init(ms: Double) { self.init(timeIntervalSince1970: ms / 1000) }
    var ms: Double { (timeIntervalSince1970 * 1000).rounded() }
}
