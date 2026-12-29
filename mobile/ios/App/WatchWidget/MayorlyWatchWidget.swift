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
                    // A clock that runs takes all the width there is, and stands at the left of it unless told otherwise.
                    ZStack { SmallRing(desk: desk).widgetAccentable(); SmallClock(desk: desk).font(.caption2).lineLimit(1).minimumScaleFactor(0.6).multilineTextAlignment(.center).padding(.horizontal, 7) }
                case .accessoryCorner:
                    SmallClock(desk: desk)
                        .widgetLabel { Text(desk.title) }
                case .accessoryInline:
                    // One line of words is all there is: how long it still does, and what.
                    if let interval = desk.interval { Text("\(Text(timerInterval: interval, countsDown: true)) \(desk.title)") } else { Text(desk.title) }
                default:
                    VStack(alignment: .leading, spacing: 2) {
                        Text(desk.title).font(.headline).lineLimit(1).widgetAccentable()
                        SmallClock(desk: desk)
                        SmallBar(desk: desk)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                }
            }.privacySensitive().accessibilityLabel("\(desk.title), \(desk.kind)")
        } else { Text("Open Mayorly") }
    }
}
