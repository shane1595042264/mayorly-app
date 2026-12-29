import SwiftUI

extension Color {
    init(smallHex: String) {
        let value = UInt64(smallHex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) ?? 0xffbb55
        self.init(red: Double((value >> 16) & 255) / 255, green: Double((value >> 8) & 255) / 255, blue: Double(value & 255) / 255)
    }
}
struct SmallClock: View {
    let desk: SmallDesk
    var body: some View {
        Group {
            if let interval = desk.interval {
                Text(timerInterval: interval, countsDown: true)
            } else if desk.state == "running" {
                Text(Date(timeIntervalSince1970: desk.start / 1000), style: .timer)
            } else {
                let seconds = Int(max(0, desk.left) / 1000)
                Text("\(seconds / 60):\(String(format: "%02d", seconds % 60))")
            }
        }
        .monospacedDigit()
        .accessibilityLabel(desk.state == "paused" ? "Paused timer" : "Desk timer")
    }
}
struct SmallRing: View {
    let desk: SmallDesk
    var body: some View {
        if let interval = desk.interval {
            ProgressView(timerInterval: interval, countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
                .progressViewStyle(.circular).tint(Color(smallHex: desk.color))
                .accessibilityLabel("Time remaining")
        } else {
            ProgressView(value: desk.end.map { desk.left / max(1, $0 - desk.start) } ?? 0)
                .progressViewStyle(.circular).tint(Color(smallHex: desk.color))
                .accessibilityLabel("Timer progress")
        }
    }
}
/// How much of the block is left, as a bar in its colour.
struct SmallBar: View {
    let desk: SmallDesk
    var body: some View {
        Group {
            if let interval = desk.interval {
                ProgressView(timerInterval: interval, countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
            } else {
                ProgressView(value: desk.end.map { min(1, max(0, desk.left / max(1, $0 - desk.start))) } ?? 0)
            }
        }
        .progressViewStyle(.linear).tint(Color(smallHex: desk.color)).accessibilityHidden(true)
    }
}
struct SmallAge: View {
    let made: Double
    var body: some View {
        HStack {
            Text("Updated")
            Text(Date(timeIntervalSince1970: made / 1000), style: .relative)
            Text("ago")
        }.font(.caption2).foregroundStyle(.secondary)
    }
}
struct SmallButtons: View {
    let desk: SmallDesk
    let press: (SmallAction, String?) -> Void
    var body: some View {
        HStack {
            if desk.kind == "rest" {
                Button("Skip rest", systemImage: "forward.end") { press(.skip, nil) }
            } else {
                Button(desk.state == "running" ? "Pause" : desk.state == "waiting" ? "Start" : "Resume", systemImage: desk.state == "running" ? "pause.fill" : "play.fill") {
                    press(desk.state == "running" ? .pause : .resume, nil)
                }
            }
            if let of = desk.of {
                Button("Done", systemImage: "checkmark") { press(.done, of) }
            }
        }
    }
}
