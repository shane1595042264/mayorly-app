import ActivityKit
import Foundation

// The desk as a Live Activity: what the lock screen and the Dynamic Island show while a block
// runs. Shared by the app (LiveActivity.swift starts and updates it) and the DeskWidget
// extension (draws it). The clock counts down on its own from `end`, so the app only updates
// the activity when the block changes, pauses or resumes.

@available(iOS 16.2, *)
struct DeskAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        /** The task on the desk, or Rest. */
        var title: String
        /** The kind of block, as the timer says it: Focus, round 2; Rest; Couch. */
        var kind: String
        /** When the block's time started counting, for the progress bar and a clock counting up. */
        var start: Date
        /** When the block ends; nil when it counts up. */
        var end: Date?
        /** Paused or waiting: the clock stands at `left` seconds. */
        var paused: Bool
        var left: Double
        /** The task's colour, #rrggbb. */
        var color: String
        /** What comes after this block, said when it is over and the app has not been opened. */
        var next: String
        /** How rested the eyes are, for their stat beside the tomato, while the eye break is on; one put up by an older Mayorly has none. */
        var eye: Eye? = nil
        /** A rest: Skip rest instead of Pause. */
        var rest: Bool? = nil
        /** It has not begun: Start instead of Resume. */
        var waits: Bool? = nil
        /** What Done clears, by its id; without one there is no such button. */
        var done: String? = nil
        /** The blocks after this one: what it goes on to when nobody opens Mayorly. */
        var blocks: [DeskShown.Block]? = nil
        /** Said in place of the kind of block, after a button: that it is at it, or that nobody could be reached. */
        var note: String? = nil
    }

    /**
     * How rested the eyes are, as moments (eyeCourse in src/shared/eyes.ts), so its bar goes on by itself with the
     * phone locked: it is as full as the fullest of these.
     */
    public struct Eye: Codable, Hashable {
        /** It stands at this much: paused, or on the couch. */
        var still: Double
        /** It fills in 20 seconds from here on: a rest. */
        var fills: Date?
        /** It drains over 20 minutes from each of these. From the second on it is a break's: it fills in its 20 seconds first. */
        var drains: [Date]

        /** As the page and the server say it: in ms. */
        init(still: Double, fills: Double?, drains: [Double]) {
            self.still = still
            self.fills = fills.map { Date(timeIntervalSince1970: $0 / 1000) }
            self.drains = drains.map { Date(timeIntervalSince1970: $0 / 1000) }
        }
    }
}

@available(iOS 16.2, *)
extension DeskAttributes.ContentState {
    /** As the page and the server say it. */
    init(_ g: DeskShown) {
        self.init(
            title: g.title, kind: g.kind, start: Date(ms: g.start), end: g.end.map(Date.init(ms:)), paused: g.paused, left: g.left / 1000, color: g.color, next: g.next,
            eye: g.eye.map { DeskAttributes.Eye(still: $0.still, fills: $0.fills, drains: $0.drains) }, rest: g.rest, waits: g.waits, done: g.done, blocks: g.blocks
        )
    }

    /** The block it is on by now, with nobody having touched it since. Itself: it still runs, or what came after is not known. */
    var now: Self { after(end: Date())?.state ?? self }

    /** The block that is on at a moment past this one's end, and those behind it. Nil: this one still runs, or the sitting is over. */
    func after(end moment: Date) -> (state: Self, then: [DeskShown.Block])? {
        guard !paused, let end, end <= moment, let blocks, let i = blocks.firstIndex(where: { $0.end.map { Date(ms: $0) > moment } ?? true }) else { return nil }
        var state = Self(blocks[i])
        let then = Array(blocks[(i + 1)...])
        state.blocks = then
        return (state, then)
    }

    /** One of those blocks, as the desk is once it is on. */
    init(_ b: DeskShown.Block) {
        self.init(title: b.title, kind: b.kind, start: Date(ms: b.start), end: b.end.map(Date.init(ms:)), paused: b.end == nil, left: (b.left ?? 0) / 1000, color: b.color, next: "", rest: b.rest, waits: b.end == nil ? true : nil, done: b.done)
    }
}
