import SwiftUI
import WidgetKit

struct WatchDeskEntry: TimelineEntry { let date: Date; let snapshot: SmallSnapshot? }
struct WatchDeskProvider: TimelineProvider {
    func placeholder(in context: Context) -> WatchDeskEntry { .init(date: .now, snapshot: nil) }
    func getSnapshot(in context: Context, completion: @escaping (WatchDeskEntry) -> Void) {
        completion(.init(date: .now, snapshot: SmallCache.read()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<WatchDeskEntry>) -> Void) {
        let now = Date()
        let snapshot = SmallCache.read()
        let dates = [now] + (snapshot?.turns ?? []).map { Date(timeIntervalSince1970: $0 / 1000) }.filter { $0 > now }
        completion(Timeline(entries: dates.map { .init(date: $0, snapshot: snapshot) }, policy: .never))
    }
}
@main
struct MayorlyWatchWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MayorlyWatchDesk", provider: WatchDeskProvider()) { entry in
            WatchDeskFace(entry: entry).containerBackground(.black, for: .widget)
        }
        .configurationDisplayName("Desk")
        .description("The task and its timer.")
        .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryCorner, .accessoryInline])
    }
}
struct WatchDeskFace: View {
    let entry: WatchDeskEntry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        if let desk = entry.snapshot?.shown(at: entry.date.timeIntervalSince1970 * 1000), desk.state != "idle" {
            Group {
                switch family {
                case .accessoryCircular:
                    ZStack { SmallRing(desk: desk); SmallClock(desk: desk).font(.caption2) }
                case .accessoryCorner:
                    SmallClock(desk: desk)
                        .widgetLabel { Text(desk.title) }
                case .accessoryInline:
                    Text(desk.title)
                default:
                    VStack(alignment: .leading) {
                        Text(desk.title).lineLimit(1)
                        SmallClock(desk: desk)
                    }
                }
            }.privacySensitive().accessibilityLabel("\(desk.title), \(desk.kind)")
        } else { Text("Open Mayorly") }
    }
}
