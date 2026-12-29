import Foundation

struct SmallLedger: Codable, Hashable, Sendable {
    let code: String
    let name: String
    let color: String
}
struct SmallTask: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let title: String
    let ledger: String?
    let color: String
    let due: String?
    let priority: Int?
    let today: Bool
}
struct SmallChore: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let title: String
}
struct SmallBlock: Codable, Hashable, Sendable {
    let title: String
    let kind: String
    let start: Double
    let end: Double?
    let color: String
    let rest: Bool?
    let left: Double?
    let done: String?
}
struct SmallDesk: Codable, Hashable, Sendable {
    var state: String
    var kind: String
    var title: String
    var ledger: SmallLedger?
    var color: String
    var start: Double
    var end: Double?
    var left: Double
    var next: String
    var of: String?
    var device: String?

    func remaining(at ms: Double) -> Double {
        state == "running" ? end.map { max(0, $0 - ms) } ?? max(0, ms - start) : left
    }
    var interval: ClosedRange<Date>? {
        guard state == "running", let end, end >= start else { return nil }
        return Date(timeIntervalSince1970: start / 1000)...Date(timeIntervalSince1970: end / 1000)
    }
}
struct SmallSnapshot: Codable, Hashable, Sendable {
    let made: Double
    let zone: String
    var desk: SmallDesk
    var blocks: [SmallBlock]
    var tasks: [SmallTask]
    let chore: SmallChore?
    let coins: Int
    let ledgers: [SmallLedger]
    var said: String?

    /// Nil beyond the known course. A stale view never invents another focus block.
    func shown(at ms: Double) -> SmallDesk? {
        guard desk.state == "running", let end = desk.end, ms >= end else { return desk }
        guard let b = blocks.first(where: { $0.start <= ms && ms < ($0.end ?? .infinity) }) else { return nil }
        var shown = desk
        shown.state = b.end == nil ? "waiting" : "running"
        shown.kind = b.rest == true ? "rest" : b.kind.lowercased().contains("couch") ? "couch" : "focus"
        shown.title = b.title
        shown.ledger = nil
        shown.color = b.color
        shown.start = b.start
        shown.end = b.end
        shown.left = b.left ?? 0
        shown.of = b.done
        shown.next = blocks.first(where: { $0.start > b.start })?.title ?? ""
        return shown
    }
    var turns: [Double] {
        guard desk.state == "running", let end = desk.end else { return [] }
        return Array(Set([end] + blocks.flatMap { [$0.start] + ($0.end.map { [$0] } ?? []) })).sorted()
    }
    func preview(_ press: SmallPress, at ms: Double) -> SmallSnapshot {
        var copy = self
        guard var shown = shown(at: ms) else { return copy }
        switch press.action {
        case .pause where shown.state == "running":
            shown.left = shown.remaining(at: ms)
            shown.state = "paused"
            copy.blocks = []
        case .resume where shown.state == "paused" || shown.state == "waiting":
            let elapsed = shown.end.map { max(0, $0 - shown.start - shown.left) } ?? shown.left
            shown.start = ms - elapsed
            shown.end = shown.end == nil ? nil : ms + shown.left
            shown.state = "running"
            copy.blocks = []
        default: break
        }
        copy.desk = shown
        return copy
    }
}
enum SmallAction: String, Codable, Sendable { case start, pause, resume, skip, done, add, undo }
struct SmallPress: Codable, Sendable {
    let id: String
    let action: SmallAction
    var task: String?
    var line: String?
    var of: String?
    enum CodingKeys: String, CodingKey { case id, action = "do", task, line, of }
    init(_ action: SmallAction, task: String? = nil, line: String? = nil, of: String? = nil, id: String) {
        self.id = id; self.action = action; self.task = task; self.line = line; self.of = of
    }
}
