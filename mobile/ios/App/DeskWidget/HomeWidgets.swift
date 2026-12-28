import SwiftUI
import WidgetKit

// The widgets for the home screen and the lock screen: the desk with its clock, what is next today, and one that only
// opens Capture. They know what Mayorly last wrote down for them (src/phone/widgets.ts, WidgetFile in Shown.swift), and
// nothing of Mayorly runs here. So the timeline has an entry for each moment at which that comes to something else: a
// block over and the next one on, a task late, a new day.

struct DeskEntry: TimelineEntry {
    let date: Date
    /// The desk then. Nil: nothing is on it, or nobody knows.
    var desk: DeskShown?
    var day: WidgetFile.Day?

    init(_ file: WidgetFile?, at date: Date) {
        self.date = date
        desk = file?.desk?.at(date)
        day = file?.day(date)
    }

    /// But the one on the desk, which stands there already: Done on the lock screen may have put it there since.
    var tasks: [WidgetFile.Task] { (day?.tasks ?? []).filter { $0.id != desk?.done } }
    var count: Int { tasks.count + (day?.more ?? 0) }

    /// When a task is due or planned, as it stands at this moment: due at five, it is late from then on.
    func when(_ t: WidgetFile.Task) -> String? {
        if let due = t.due, Date(ms: due) <= date { return "late" }
        return t.at
    }

    /// For the gallery of widgets, before there is anything to show.
    static var sample: DeskEntry {
        let now = Date()
        let desk = DeskShown(title: "Water the ferns", kind: "Focus, round 2", start: now.ms - 9 * 60_000, end: now.ms + 16 * 60_000, paused: false, left: 0, color: "#5fa777", next: "")
        let tasks = [("Call the dentist", "#e0a53d", "2:00 PM"), ("Fold the laundry", "#5fa777", nil), ("Send the hours", "#6d8fd8", "5:00 PM")]
        let day = WidgetFile.Day(from: Calendar.current.startOfDay(for: now).ms, tasks: tasks.enumerated().map { WidgetFile.Task(id: "\($0)", title: $1.0, color: $1.1, at: $1.2) }, more: 0)
        return DeskEntry(WidgetFile(v: 1, desk: desk, days: [day], places: []), at: now)
    }
}

struct DeskTimeline: TimelineProvider {
    func placeholder(in context: Context) -> DeskEntry { .sample }

    func getSnapshot(in context: Context, completion: @escaping (DeskEntry) -> Void) {
        completion(context.isPreview ? .sample : DeskEntry(WidgetFile.read(), at: Date()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<DeskEntry>) -> Void) {
        let file = WidgetFile.read()
        let now = Date()
        let days = file?.days ?? []
        let turns = (file?.desk?.turns ?? []) + days.map { Date(ms: $0.from) } + days.flatMap(\.tasks).compactMap { $0.due.map(Date.init(ms:)) }
        let moments = [now] + Set(turns).filter { $0 > now }.sorted()
        // Mayorly has them drawn anew when it knows of something else. Asked again in the meantime they would read the same.
        completion(Timeline(entries: moments.map { DeskEntry(file, at: $0) }, policy: .after(Calendar.current.startOfDay(for: now.addingTimeInterval(36 * 3600)))))
    }
}

/// The phone's own colours (src/phone/phone.css).
private enum Ground {
    static let color = Color(hex: "#0e0d0c")
    static let muted = Color(hex: "#b4b4b4")
    static let accent = Color(hex: "#f0ae3c")
}

/// Where a tap on a widget goes (src/phone/shared.ts).
private enum Opens {
    static let desk = URL(string: "mayorly://desk")!
    static let capture = URL(string: "mayorly://capture")!
    static func task(_ id: String) -> URL {
        URL(string: "mayorly://task/\(id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")") ?? desk
    }
}

private extension View {
    @ViewBuilder func onGround() -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(for: .widget) { Ground.color }
        } else {
            padding(16).frame(maxWidth: .infinity, maxHeight: .infinity).background(Ground.color)
        }
    }
    /// The lock screen has a ground of its own.
    @ViewBuilder func onLockScreen() -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(for: .widget) { Color.clear }
        } else {
            self
        }
    }
}

// MARK: The desk

struct DeskHomeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MayorlyDesk", provider: DeskTimeline()) { DeskHomeView(entry: $0) }
            .configurationDisplayName("On the desk")
            .description("What is on the desk, and its clock.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}

struct DeskHomeView: View {
    @Environment(\.widgetFamily) private var family
    let entry: DeskEntry

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular: circle.onLockScreen()
            case .accessoryRectangular: lines.onLockScreen()
            case .systemMedium: medium.onGround()
            default: small.onGround()
            }
        }
        .widgetURL(Opens.desk)
    }

    @ViewBuilder private var small: some View {
        if let desk = entry.desk {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .top, spacing: 6) {
                    TomatoMark(size: 32)
                    ShownClock(desk: desk).modifier(BigClock(color: desk.color))
                }
                Spacer(minLength: 6)
                ShownWords(desk: desk, lines: 2)
                ShownBar(desk: desk).padding(.top, 8)
            }
        } else {
            VStack(alignment: .leading, spacing: 0) {
                TomatoMark(size: 32)
                Spacer(minLength: 6)
                NextUp(day: entry.day, lines: 2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder private var medium: some View {
        if let desk = entry.desk {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .center, spacing: 12) {
                    TomatoMark(size: 32)
                    ShownWords(desk: desk, lines: 2)
                    ShownClock(desk: desk).modifier(BigClock(color: desk.color)).frame(width: 104)
                }
                Spacer(minLength: 6)
                ShownBar(desk: desk)
                if #available(iOS 17.0, *) {
                    DeskButtonRow(rest: desk.rest == true, paused: desk.paused, waits: desk.waits == true, done: desk.done).padding(.top, 10)
                }
            }
        } else {
            TodayList(entry: entry, most: 4, wide: true)
        }
    }

    @ViewBuilder private var circle: some View {
        if let desk = entry.desk {
            ShownRing(desk: desk)
        } else {
            ZStack {
                AccessoryWidgetBackground()
                TomatoMark(size: 32)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Nothing on the desk")
        }
    }

    @ViewBuilder private var lines: some View {
        if let desk = entry.desk {
            VStack(alignment: .leading, spacing: 2) {
                Text(desk.says).font(.system(size: 15, weight: .semibold)).lineLimit(1).privacySensitive()
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    ShownClock(desk: desk).font(.system(size: 20, weight: .bold, design: .rounded).monospacedDigit()).lineLimit(1).minimumScaleFactor(0.7)
                    Text(!desk.paused ? desk.kind : desk.waits == true ? "Waiting to start" : "Paused").font(.system(size: 12)).lineLimit(1).opacity(0.75)
                }
                ShownBar(desk: desk)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            NextUp(day: entry.day, lines: 2, quiet: true).frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

private struct BigClock: ViewModifier {
    let color: String
    func body(content: Content) -> some View {
        content
            .font(.system(size: 30, weight: .bold, design: .rounded).monospacedDigit())
            .foregroundColor(Color(hex: color))
            .multilineTextAlignment(.trailing)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .frame(maxWidth: .infinity, alignment: .trailing)
    }
}

private struct ShownWords: View {
    let desk: DeskShown
    let lines: Int
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(desk.kind).font(.system(size: 12, weight: .semibold)).foregroundColor(Ground.muted).lineLimit(1).minimumScaleFactor(0.8)
            Text(desk.says).font(.system(size: 16, weight: .semibold)).foregroundColor(.white).lineLimit(lines).privacySensitive()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The clock, which runs by itself.
struct ShownClock: View {
    let desk: DeskShown
    var body: some View {
        if desk.paused {
            Text(clockText(desk.left / 1000))
        } else if let end = desk.end, end > desk.start {
            Text(timerInterval: Date(ms: desk.start)...Date(ms: end), countsDown: true)
        } else {
            Text(Date(ms: desk.start), style: .timer)
        }
    }
}

struct ShownBar: View {
    let desk: DeskShown
    var body: some View {
        if let end = desk.end, end > desk.start {
            if desk.paused {
                ProgressView(value: stood(end)).tint(Color(hex: desk.color))
            } else {
                ProgressView(timerInterval: Date(ms: desk.start)...Date(ms: end), countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
                    .tint(Color(hex: desk.color))
            }
        }
    }
    private func stood(_ end: Double) -> Double { max(0, min(1, 1 - desk.left / (end - desk.start))) }
}

/// The lock screen's round one: the clock, with the block round it.
private struct ShownRing: View {
    let desk: DeskShown
    var body: some View {
        if let end = desk.end, end > desk.start {
            if desk.paused {
                ProgressView(value: max(0, min(1, 1 - desk.left / (end - desk.start)))) { EmptyView() } currentValueLabel: { clock }.progressViewStyle(.circular)
            } else {
                ProgressView(timerInterval: Date(ms: desk.start)...Date(ms: end), countsDown: false) { EmptyView() } currentValueLabel: { clock }.progressViewStyle(.circular)
            }
        } else {
            ZStack {
                AccessoryWidgetBackground()
                clock.padding(6)
            }
        }
    }
    private var clock: some View {
        ShownClock(desk: desk).font(.system(size: 15, weight: .bold, design: .rounded).monospacedDigit()).multilineTextAlignment(.center).lineLimit(1).minimumScaleFactor(0.5)
            .opacity(desk.paused ? 0.6 : 1)
    }
}

// MARK: Today

struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MayorlyToday", provider: DeskTimeline()) { TodayView(entry: $0) }
            .configurationDisplayName("Next today")
            .description("What is left for today.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}

struct TodayView: View {
    @Environment(\.widgetFamily) private var family
    let entry: DeskEntry

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular: circle.onLockScreen()
            case .accessoryRectangular: lines.onLockScreen()
            case .systemMedium: TodayList(entry: entry, most: 4, wide: true).onGround()
            default: TodayList(entry: entry, most: 3, wide: false).onGround()
            }
        }
        .widgetURL(Opens.desk)
    }

    private var circle: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: -1) {
                Text(entry.day == nil ? "?" : "\(entry.count)").font(.system(size: 22, weight: .bold, design: .rounded).monospacedDigit())
                Text("today").font(.system(size: 11, weight: .semibold))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(entry.day == nil ? "Mayorly" : "\(entry.count) for today")
    }

    @ViewBuilder private var lines: some View {
        if entry.tasks.isEmpty {
            NextUp(day: entry.day, lines: 2, quiet: true).frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(alignment: .leading, spacing: 1) {
                ForEach(entry.tasks.prefix(3)) { t in
                    HStack(spacing: 4) {
                        Text(t.title).font(.system(size: 14, weight: .semibold)).lineLimit(1).privacySensitive()
                        if let at = entry.when(t) { Text(at).font(.system(size: 12)).opacity(0.75).lineLimit(1).fixedSize() }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// The tasks of the day, one a line.
private struct TodayList: View {
    let entry: DeskEntry
    let most: Int
    let wide: Bool

    var body: some View {
        if entry.tasks.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                TomatoMark(size: 32)
                Spacer(minLength: 6)
                NextUp(day: entry.day, lines: 2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 8) {
                    TomatoMark(size: 16)
                    Text("Today").font(.system(size: 13, weight: .semibold)).foregroundColor(Ground.muted)
                    Spacer()
                    Text("\(entry.count)").font(.system(size: 13, weight: .bold, design: .rounded).monospacedDigit()).foregroundColor(Ground.accent)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Today, \(entry.count) to do")
                Spacer(minLength: 4)
                VStack(alignment: .leading, spacing: wide ? 7 : 8) {
                    ForEach(entry.tasks.prefix(most)) { t in
                        // A small widget has one place to tap.
                        if wide {
                            HStack(spacing: 10) {
                                Link(destination: Opens.task(t.id)) { row(t) }
                                if #available(iOS 17.0, *), t.id == entry.tasks.first?.id { StartButton(task: t) }
                            }
                        } else {
                            row(t)
                        }
                    }
                }
                Spacer(minLength: 0)
            }
        }
    }

    private func row(_ t: WidgetFile.Task) -> some View {
        HStack(spacing: 7) {
            Circle().fill(Color(hex: t.color)).frame(width: 7, height: 7)
            Text(t.title).font(.system(size: 14, weight: .medium)).foregroundColor(.white).lineLimit(1).privacySensitive()
            if wide, let at = entry.when(t) {
                Spacer(minLength: 6)
                Text(at).font(.system(size: 12, weight: .semibold)).foregroundColor(Ground.muted).lineLimit(1).fixedSize()
            }
        }
    }
}

/// The first of them on the desk, with its clock on.
@available(iOS 17.0, *)
private struct StartButton: View {
    let task: WidgetFile.Task
    var body: some View {
        Button(intent: StartTaskIntent(task)) {
            Text("Start")
                .font(.system(size: 13, weight: .semibold))
                .foregroundColor(.white)
                .lineLimit(1)
                .padding(.horizontal, 12)
                .frame(minHeight: 26)
                .background(Capsule().fill(.white.opacity(0.16)))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Start \(task.title)")
    }
}

/// With nothing on the desk: the first thing there is for today, or that there is none.
private struct NextUp: View {
    let day: WidgetFile.Day?
    let lines: Int
    /// On the lock screen iOS gives the colours.
    var quiet = false

    var body: some View {
        let first = day?.tasks.first
        VStack(alignment: .leading, spacing: 2) {
            Text(day == nil ? "Mayorly" : first == nil ? "Today" : "Next today")
                .font(.system(size: 12, weight: .semibold))
                .foregroundColor(quiet ? nil : Ground.muted)
            Text(day == nil ? "Open it to see today here" : first?.title ?? "Nothing left")
                .font(.system(size: quiet ? 15 : 16, weight: .semibold))
                .foregroundColor(quiet ? nil : .white)
                .lineLimit(lines)
                .privacySensitive(first != nil)
        }
    }
}

// MARK: Capture

struct CaptureWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MayorlyCapture", provider: Still()) { _ in CaptureView() }
            .configurationDisplayName("Capture")
            .description("Opens Mayorly with the box for something new.")
            .supportedFamilies([.systemSmall, .accessoryCircular])
    }

    /// It never changes.
    struct Still: TimelineProvider {
        struct Entry: TimelineEntry { let date: Date }
        func placeholder(in context: Context) -> Entry { Entry(date: Date()) }
        func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(Entry(date: Date())) }
        func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) { completion(Timeline(entries: [Entry(date: Date())], policy: .never)) }
    }
}

struct CaptureView: View {
    @Environment(\.widgetFamily) private var family
    var body: some View {
        Group {
            if family == .accessoryCircular {
                ZStack {
                    AccessoryWidgetBackground()
                    Image("plus").resizable().frame(width: 30, height: 30)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Capture in Mayorly")
                .onLockScreen()
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    TomatoMark(size: 32)
                    Spacer(minLength: 6)
                    HStack(spacing: 7) {
                        Image("plus").resizable().frame(width: 18, height: 18)
                        Text("Capture").font(.system(size: 17, weight: .bold))
                    }
                    .foregroundColor(Color(hex: "#0e0d0c"))
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .background(Capsule().fill(.white))
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .onGround()
            }
        }
        .widgetURL(Opens.capture)
    }
}
