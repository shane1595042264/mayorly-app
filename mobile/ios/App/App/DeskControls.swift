import AppIntents
import Foundation
#if !DESK_WIDGET
import Capacitor
import UIKit
#endif

// What the controls in Control Center, on the lock screen and on the Action button do (DeskWidget/Controls.swift), and
// Start in the Today widget. As the buttons on the lock screen (DeskButtons.swift) these are in the app and in the
// extension that draws them, and only the app does anything: through the desk Siri uses, with Mayorly closed too.

/// A task on the desk and its clock on, as "switch to" does.
@available(iOS 17.0, *)
struct StartTaskIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Start From Widget"
    /// In Shortcuts and for Siri there is Switch Task (SiriIntents.swift).
    static let isDiscoverable = false
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

    @Parameter(title: "Task") var task: String
    @Parameter(title: "Title") var name: String

    init() {}
    init(_ t: WidgetFile.Task) {
        task = t.id
        name = t.title
    }

    func perform() async throws -> some IntentResult {
        #if !DESK_WIDGET
        _ = await ask(SiriCommand(kind: .pick, taskId: task, text: name))
        #endif
        return .result()
    }
}

/// The first task that is left for today.
@available(iOS 18.0, *)
struct StartTodayIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Start Today"
    static let description = IntentDescription("Starts the first task that is left for today.")
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

    func perform() async throws -> some IntentResult {
        #if !DESK_WIDGET
        if let first = WidgetFile.today().first { _ = await ask(SiriCommand(kind: .pick, taskId: first.id, text: first.title)) }
        #endif
        return .result()
    }
}

/// Pause or resume, by a switch.
@available(iOS 18.0, *)
struct RunDeskIntent: SetValueIntent, LiveActivityIntent {
    static let title: LocalizedStringResource = "Run the Timer"
    static let isDiscoverable = false
    @available(iOS 26.0, *) static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

    @Parameter(title: "Running") var value: Bool

    func perform() async throws -> some IntentResult {
        #if !DESK_WIDGET
        await DeskButtonIntent(value ? .resume : .pause).press()
        #endif
        return .result()
    }
}

/// Mayorly with the box for something new.
@available(iOS 17.0, *)
struct OpenCaptureIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Capture"
    static let description = IntentDescription("Opens Mayorly with the box for something new.")
    static let openAppWhenRun = true

    func perform() async throws -> some IntentResult {
        #if !DESK_WIDGET
        await Self.open(URL(string: "mayorly://capture")!)
        #endif
        return .result()
    }

    #if !DESK_WIDGET
    /// As a widget that is tapped does it: the page hears the address once it listens (src/phone/shared.ts). Before there
    /// is a window nobody would keep it.
    @MainActor private static func open(_ url: URL) async {
        for _ in 0..<50 where !SiriDesk.inFront() { try? await Task.sleep(for: .milliseconds(100)) }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
    }
    #endif
}

#if !DESK_WIDGET
@available(iOS 17.0, *)
extension StartTaskIntent: MayorlyIntent {}
@available(iOS 18.0, *)
extension StartTodayIntent: MayorlyIntent {}
#endif

extension WidgetFile {
    /// What is left for today, but for what is on the desk.
    static func today() -> [Task] {
        let file = read()
        let desk = file?.desk?.at(Date())
        return (file?.day(Date())?.tasks ?? []).filter { $0.id != desk?.done }
    }
}
