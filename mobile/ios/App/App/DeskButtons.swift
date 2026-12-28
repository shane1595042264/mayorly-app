import AppIntents
import Foundation

// The buttons on the lock screen, in the Dynamic Island and in the widgets: Pause or Resume, Skip rest, Done. iOS runs a
// LiveActivityIntent in the app and not in the extension that drew the button, so this is in both, and only the app
// does anything (DeskPress.swift): through the same desk Siri uses, with Mayorly closed and the phone locked too.

@available(iOS 17.0, *)
struct DeskButtonIntent: LiveActivityIntent {
    /// In the words of the command layer (src/shared/voice.ts).
    enum Does: String { case pause, resume, skip = "skip the rest", done }

    static let title: LocalizedStringResource = "Desk Button"
    /// In Shortcuts and for Siri there are Pause, Resume, Skip Rest and Done (SiriIntents.swift).
    static let isDiscoverable = false
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

    @Parameter(title: "What to do") var words: String
    /// What the button was shown beside: Done is about that, whatever is on the desk by now.
    @Parameter(title: "Of") var of: String?

    init() {}
    init(_ does: Does, of: String? = nil) {
        words = does.rawValue
        self.of = of
    }

    func perform() async throws -> some IntentResult {
        #if !DESK_WIDGET
        await press()
        #endif
        return .result()
    }
}
