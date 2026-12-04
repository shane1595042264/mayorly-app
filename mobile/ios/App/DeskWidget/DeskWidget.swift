import ActivityKit
import SwiftUI
import WidgetKit

// The desk's Live Activity: on the lock screen, and in the Dynamic Island on the iPhones that
// have one. The clock counts down by itself (Text with a timer interval), so the app updates the
// activity only when the block changes. The tomato is the founder's drawing, 16 px, shown at a
// whole multiple (16 pt and 32 pt are 3x and 6x on a 3x screen) with no smoothing.

@main
struct DeskWidgets: WidgetBundle {
    var body: some Widget {
        DeskLiveActivity()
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
    var body: some View {
        Image("tomato").interpolation(.none).resizable().frame(width: size, height: size)
    }
}

func clockText(_ seconds: Double) -> String {
    let t = max(0, Int(seconds.rounded()))
    let h = t / 3600, m = (t % 3600) / 60, s = t % 60
    return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%d:%02d", m, s)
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
struct DeskLockScreen: View {
    let state: DeskAttributes.ContentState
    let stale: Bool
    var body: some View {
        let accent = Color(hex: state.color)
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 12) {
                TomatoMark(size: 32)
                VStack(alignment: .leading, spacing: 2) {
                    Text(stale ? "Block over" : state.kind)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(.white.opacity(0.6))
                    Text(stale && !state.next.isEmpty ? state.next : state.title)
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundColor(.white)
                        .lineLimit(1)
                }
                Spacer(minLength: 8)
                DeskClock(state: state, stale: stale)
                    .font(.system(size: 34, weight: .bold, design: .rounded).monospacedDigit())
                    .foregroundColor(stale ? .white.opacity(0.6) : accent)
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 120, alignment: .trailing)
            }
            DeskBar(state: state, stale: stale)
        }
        .padding(16)
    }
}

@available(iOS 16.2, *)
struct DeskLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: DeskAttributes.self) { context in
            DeskLockScreen(state: context.state, stale: context.isStale)
                .activityBackgroundTint(Color.black.opacity(0.88))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            let state = context.state
            let stale = context.isStale
            let accent = Color(hex: state.color)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    TomatoMark(size: 32).padding(.leading, 6).padding(.top, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    DeskClock(state: state, stale: stale)
                        .font(.system(size: 30, weight: .bold, design: .rounded).monospacedDigit())
                        .foregroundColor(accent)
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 110, alignment: .trailing)
                        .padding(.trailing, 6)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(stale ? "Block over" : state.kind)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(.white.opacity(0.6))
                        Text(stale && !state.next.isEmpty ? state.next : state.title)
                            .font(.system(size: 15, weight: .semibold))
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    DeskBar(state: state, stale: stale).padding(.horizontal, 6)
                }
            } compactLeading: {
                TomatoMark(size: 16)
            } compactTrailing: {
                DeskClock(state: state, stale: stale)
                    .font(.system(size: 15, weight: .semibold, design: .rounded).monospacedDigit())
                    .foregroundColor(accent)
                    .multilineTextAlignment(.trailing)
                    .frame(width: 52, alignment: .trailing)
            } minimal: {
                TomatoMark(size: 16)
            }
            .keylineTint(accent)
        }
    }
}
