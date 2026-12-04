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
    }
}
