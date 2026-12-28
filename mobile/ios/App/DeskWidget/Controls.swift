import SwiftUI
import WidgetKit

// Controls, from iOS 18: buttons to put in Control Center, on the lock screen or on the Action button. iOS draws them
// itself and takes only symbols of its own in them. What they do is in DeskControls.swift, and what they know is what
// the widgets know (WidgetFile in Shown.swift). None says what a task is called: they are there on a locked phone too.

@available(iOS 18.0, *)
struct CaptureControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "MayorlyCaptureControl") {
            ControlWidgetButton(action: OpenCaptureIntent()) {
                Label("Capture", systemImage: "plus")
            }
        }
        .displayName("Capture")
        .description("Opens Mayorly with the box for something new.")
    }
}

@available(iOS 18.0, *)
struct TimerControl: ControlWidget {
    /// This phone's: one that runs on a computer is not here to be paused.
    enum Desk { case none, runs, stands }

    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "MayorlyTimerControl", provider: Now()) { desk in
            ControlWidgetToggle("Timer", isOn: desk == .runs, action: RunDeskIntent()) { on in
                Label(on ? "Running" : desk == .none ? "No timer here" : "Paused", systemImage: on ? "timer" : "pause.fill")
            }
            .disabled(desk == .none)
        }
        .displayName("Timer")
        .description("Pauses the desk timer, and starts it again.")
    }

    struct Now: ControlValueProvider {
        let previewValue = Desk.runs
        func currentValue() async throws -> Desk {
            guard let desk = WidgetFile.read()?.desk?.at(Date()) else { return .none }
            return desk.paused ? .stands : .runs
        }
    }
}

@available(iOS 18.0, *)
struct TodayControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "MayorlyTodayControl", provider: Left()) { left in
            ControlWidgetButton(action: StartTodayIntent()) {
                Label(left ? "Start today" : "Nothing left today", systemImage: left ? "play.fill" : "checkmark")
            }
            .disabled(!left)
        }
        .displayName("Start today")
        .description("Starts the first task that is left for today.")
    }

    struct Left: ControlValueProvider {
        let previewValue = true
        func currentValue() async throws -> Bool { !WidgetFile.today().isEmpty }
    }
}
