import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// The desk's Live Activity: on the lock screen, and in the Dynamic Island on the iPhones that
// have one. The clock counts down by itself (Text with a timer interval), so the app updates the
// activity only when the block changes. The tomato is the founder's drawing, 16 px, shown at a
// whole multiple (16 pt and 32 pt are 3x and 6x on a 3x screen) with no smoothing. HomeWidgets.swift
// has the widgets, Controls.swift the controls.

@main
struct DeskWidgets: WidgetBundle {
    var body: some Widget {
        DeskLiveActivity()
        DeskHomeWidget()
        TodayWidget()
        CaptureWidget()
        if #available(iOS 18.0, *) {
            CaptureControl()
            TimerControl()
            TodayControl()
        }
    }
}

extension Color {
    init(hex: String) {
        let s = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        let v = UInt64(s, radix: 16) ?? 0xe0533d
        self.init(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}

struct TomatoMark: View {
    let size: CGFloat
    var body: some View { drawn.accessibilityHidden(true) }

    @ViewBuilder private var drawn: some View {
        // As it is drawn, on a home screen whose icons are tinted too.
        if #available(iOS 18.0, *) {
            Image("tomato").interpolation(.none).resizable().widgetAccentedRenderingMode(.fullColor).frame(width: size, height: size)
        } else {
            Image("tomato").interpolation(.none).resizable().frame(width: size, height: size)
        }
    }
}

/// The bar of the eye's stat (MAYOR-84, MAYOR-91), as the pet has it on a computer: how rested the eyes are. iOS draws each
/// arc from two moments, so it drains, and a break fills it, with Mayorly asleep and the phone locked. The fullest arc is
/// what shows; one that drains from a break on shows through the one that fills in the break's 20 seconds. iOS draws each
/// arc on a track of the same colour at two fifths, and tracks upon tracks are as bright as the arc: seen through itself an
/// arc's track is a sixth, and through three of the filling arc nothing is left of one that has not begun.
@available(iOS 16.2, *)
struct EyeRing: View {
    let eye: DeskAttributes.Eye
    let size: CGFloat
    static let every: TimeInterval = 20 * 60
    static let rest: TimeInterval = 20

    var body: some View {
        ZStack {
            if eye.still > 0 { standing.mask(standing) }
            if let from = eye.fills { fills(from).mask(fills(from)) }
            ForEach(Array(eye.drains.enumerated()), id: \.offset) { i, from in
                if i == 0 {
                    drains(from).mask(drains(from))
                } else {
                    drains(from).mask(drains(from)).mask(fills(from)).mask(fills(from)).mask(fills(from))
                }
            }
        }
        .tint(Color(red: 0.96, green: 0.93, blue: 0.86))
        .frame(width: size, height: size)
    }

    private var standing: some View { ProgressView(value: min(1, eye.still)).progressViewStyle(.circular) }
    private func drains(_ from: Date) -> some View { arc(from, Self.every, down: true) }
    private func fills(_ from: Date) -> some View { arc(from, Self.rest, down: false) }
    private func arc(_ from: Date, _ takes: TimeInterval, down: Bool) -> some View {
        ProgressView(timerInterval: from...from.addingTimeInterval(takes), countsDown: down) { EmptyView() } currentValueLabel: { EmptyView() }
            .progressViewStyle(.circular)
    }
}

/// How rested the eyes are, as a stat of yours beside the tomato and no part of it: the eye of the computers' pet
/// (hud/eyeArt.ts), cut out, in the middle of its bar. Dimmed while the desk stands.
@available(iOS 16.2, *)
struct EyeStat: View {
    let eye: DeskAttributes.Eye
    let paused: Bool
    let size: CGFloat

    var body: some View {
        ZStack {
            EyeRing(eye: eye, size: size * 0.92)
            Image("eye").resizable().frame(width: size, height: size).foregroundColor(Color(red: 0.96, green: 0.93, blue: 0.86))
        }
        .frame(width: size, height: size)
        .opacity(paused ? 0.62 : 1)
    }
}

/// The tomato, and the eye's stat while the eye break is on: over it where there is the height, beside it in the island,
/// and in the island's smallest form, which has room for one, instead of it. Not once the block is over: nobody knows then
/// what the eyes do.
@available(iOS 16.2, *)
struct DeskMark: View {
    enum Place { case lock, island, compact, minimal }
    let state: DeskAttributes.ContentState
    let stale: Bool
    let place: Place

    var body: some View {
        let small = place == .compact || place == .minimal
        let tomato = TomatoMark(size: small ? 16 : 32)
        if let eye = state.eye, !stale {
            let stat = EyeStat(eye: eye, paused: state.paused, size: small ? 24 : 36)
            switch place {
            case .lock: VStack(spacing: 5) { stat; tomato }
            case .island: HStack(spacing: 7) { tomato; stat }
            case .compact: HStack(spacing: 4) { tomato; stat }
            case .minimal: stat
            }
        } else {
            tomato
        }
    }
}

func clockText(_ seconds: Double) -> String {
    let t = max(0, Int(seconds.rounded()))
    let h = t / 3600, m = (t % 3600) / 60, s = t % 60
    return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%d:%02d", m, s)
}

/// What is drawn: the block the activity went out with, or the one that is on by now. iOS draws an activity once more by
/// itself, a moment after the block is over, and then not again until Mayorly says something new. So from there on what
/// it shows has to be true at any time, and it is: each row has its own clock, which stands at the block's length until
/// that block begins and runs down through it.
@available(iOS 16.2, *)
struct DeskLook {
    let state: DeskAttributes.ContentState
    /// The blocks behind it, where they are drawn.
    let then: [DeskShown.Block]
    /// The sitting is over, or nobody knows how it goes on.
    let over: Bool

    init(_ s: DeskAttributes.ContentState, stale: Bool) {
        if stale, let on = s.after(end: Date()) {
            (state, then, over) = (on.state, on.then, false)
        } else {
            (state, then, over) = (s, [], stale)
        }
    }
}

/// The buttons under the clock (DeskButtons.swift). iOS 17 and later; before that a tap opens Mayorly, as anywhere else on it.
@available(iOS 17.0, *)
struct DeskButtonRow: View {
    let rest: Bool
    let paused: Bool
    let waits: Bool
    let done: String?

    var body: some View {
        HStack(spacing: 8) {
            if paused {
                button(waits ? "Start" : "Resume", .resume)
            } else if rest {
                button("Skip rest", .skip)
            } else {
                button("Pause", .pause)
            }
            if let done { button("Done", .done, of: done) }
        }
    }

    private func button(_ says: String, _ does: DeskButtonIntent.Does, of: String? = nil) -> some View {
        Button(intent: DeskButtonIntent(does, of: of)) {
            Text(says)
                .font(.system(size: 14, weight: .semibold))
                .foregroundColor(.white)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .frame(maxWidth: .infinity, minHeight: 30)
                .background(Capsule().fill(.white.opacity(0.16)))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}

@available(iOS 16.2, *)
struct DeskControls: View {
    let look: DeskLook
    var body: some View {
        if #available(iOS 17.0, *), !look.over {
            let s = look.state
            DeskButtonRow(rest: s.rest == true, paused: s.paused, waits: s.waits == true, done: s.done)
        }
    }
}

/// A block that comes after the one that is on.
@available(iOS 16.2, *)
struct DeskNextRow: View {
    let block: DeskShown.Block
    var body: some View {
        HStack(spacing: 8) {
            Capsule().fill(Color(hex: block.color)).frame(width: 3, height: 14)
            Text(block.title)
                .font(.system(size: 13, weight: .semibold))
                .foregroundColor(.white.opacity(0.75))
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            Group {
                if let end = block.end, end > block.start {
                    Text(timerInterval: Date(ms: block.start)...Date(ms: end), countsDown: true)
                } else {
                    Text(clockText((block.left ?? 0) / 1000))
                }
            }
            .font(.system(size: 13, weight: .semibold, design: .rounded).monospacedDigit())
            .foregroundColor(.white.opacity(0.75))
            .multilineTextAlignment(.trailing)
            .lineLimit(1)
            .frame(width: 64, alignment: .trailing)
        }
    }
}

@available(iOS 16.2, *)
struct DeskClock: View {
    let state: DeskAttributes.ContentState
    let stale: Bool
    var body: some View {
        if state.paused {
            Text(clockText(state.left))
        } else if let end = state.end {
            if stale || end <= Date() {
                Text("0:00")
            } else {
                Text(timerInterval: Date()...end, countsDown: true)
            }
        } else {
            Text(state.start, style: .timer)
        }
    }
}

@available(iOS 16.2, *)
struct DeskBar: View {
    let state: DeskAttributes.ContentState
    let stale: Bool
    var body: some View {
        let accent = Color(hex: state.color)
        if let end = state.end, !state.paused, !stale, end > state.start {
            ProgressView(timerInterval: state.start...end, countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
                .tint(accent)
        } else if let end = state.end, end > state.start {
            let total = end.timeIntervalSince(state.start)
            ProgressView(value: stale ? 1 : max(0, min(1, (total - state.left) / total)))
                .tint(accent)
        }
    }
}

@available(iOS 16.2, *)
struct DeskWords: View {
    let look: DeskLook
    let small: Bool
    var body: some View {
        let s = look.state
        VStack(alignment: .leading, spacing: small ? 1 : 2) {
            Text(s.note ?? (look.over ? "Block over" : s.kind))
                .font(.system(size: small ? 12 : 13, weight: .semibold))
                .foregroundColor(.white.opacity(s.note == nil ? 0.6 : 0.9))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Text(look.over && !s.next.isEmpty ? s.next : look.then.isEmpty ? DeskShown.says(s.title, s.kind, s.blocks) : s.title)
                .font(.system(size: small ? 16 : 17, weight: .semibold))
                .foregroundColor(.white)
                .lineLimit(small || !look.then.isEmpty ? 1 : 2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

@available(iOS 16.2, *)
struct DeskLockScreen: View {
    let look: DeskLook

    var body: some View {
        let state = look.state
        let hours = state.paused ? state.left >= 3600 : state.end.map { $0.timeIntervalSince(state.start) >= 3600 } ?? true
        // iOS cuts off what is higher than 160 points.
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .center, spacing: 12) {
                DeskMark(state: state, stale: look.over, place: .lock)
                DeskWords(look: look, small: false)
                DeskClock(state: state, stale: look.over)
                    .font(.system(size: 34, weight: .bold, design: .rounded).monospacedDigit())
                    .foregroundColor(look.over ? .white.opacity(0.6) : Color(hex: state.color))
                    .multilineTextAlignment(.trailing)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    // A clock that runs takes all it may have, so one that never shows an hour leaves the task more.
                    .frame(maxWidth: hours ? 120 : 98, alignment: .trailing)
            }
            DeskBar(state: state, stale: look.over)
            ForEach(look.then.prefix(1), id: \.start) { DeskNextRow(block: $0) }
            DeskControls(look: look)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 13)
    }
}

@available(iOS 16.2, *)
struct DeskLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: DeskAttributes.self) { context in
            DeskLockScreen(look: DeskLook(context.state, stale: context.isStale))
                .activityBackgroundTint(Color.black.opacity(0.88))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            let look = DeskLook(context.state, stale: context.isStale)
            let state = look.state
            let accent = Color(hex: state.color)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    DeskMark(state: state, stale: look.over, place: .island).padding(.leading, 6).padding(.top, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    DeskClock(state: state, stale: look.over)
                        .font(.system(size: 30, weight: .bold, design: .rounded).monospacedDigit())
                        .foregroundColor(accent)
                        .multilineTextAlignment(.trailing)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                        // Wide enough for 24:59. With no width of its own it broke over two lines.
                        .frame(width: 84, alignment: .trailing)
                        .padding(.trailing, 6)
                }
                // Under the camera, so the task has the island's whole width.
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 8) {
                        DeskWords(look: look, small: true)
                        DeskBar(state: state, stale: look.over)
                        DeskControls(look: look)
                    }
                    .padding(.horizontal, 6)
                }
            } compactLeading: {
                DeskMark(state: state, stale: look.over, place: .compact)
            } compactTrailing: {
                DeskClock(state: state, stale: look.over)
                    .font(.system(size: 15, weight: .semibold, design: .rounded).monospacedDigit())
                    .foregroundColor(accent)
                    .multilineTextAlignment(.trailing)
                    .lineLimit(1)
                    // Past an hour it is 1:02:33.
                    .minimumScaleFactor(0.7)
                    .frame(width: 52, alignment: .trailing)
            } minimal: {
                DeskMark(state: state, stale: look.over, place: .minimal)
            }
            .keylineTint(accent)
        }
    }
}
