import SwiftUI
import WatchKit

@main
struct MayorlyWatchApp: App {
    @State private var store = SmallStore(device: "watchos;" + (WKInterfaceDevice.current().name.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "Apple%20Watch"))
    @State private var link = WatchLink()
    var body: some Scene {
        WindowGroup { WatchHome(store: store, link: link).preferredColorScheme(.dark) }
    }
}
struct WatchHome: View {
    @Bindable var store: SmallStore
    let link: WatchLink
    @Environment(\.scenePhase) private var phase
    @State private var code = ""
    @State private var line = ""

    var body: some View {
        Group {
            if store.account == nil {
                ScrollView {
                    Text("Sign in").font(.headline)
                    Text("Open Mayorly on your iPhone, or get a code from Settings, Account, Link a phone on your computer.")
                    TextField("Code", text: $code).accessibilityLabel("Link code")
                    Button("Use code") { Task { await store.claim(code) } }.disabled(code.isEmpty)
                    Button("Ask iPhone") { link.request() }
                    Text(store.said).font(.caption)
                }
            } else {
                TabView {
                    ScrollView {
                        TimelineView(.periodic(from: .now, by: 1)) { context in
                            if let snapshot = store.snapshot {
                                if let desk = snapshot.shown(at: context.date.timeIntervalSince1970 * 1000), desk.state != "idle" {
                                    VStack {
                                        Text(desk.kind.capitalized).font(.caption)
                                        ZStack {
                                            SmallRing(desk: desk)
                                            SmallClock(desk: desk).font(.title2)
                                        }.frame(height: 72)
                                        Text(desk.title).foregroundStyle(Color(smallHex: desk.color)).privacySensitive()
                                        SmallButtons(desk: desk) { action, of in press(action, of: of) }
                                            .labelStyle(.iconOnly)
                                        if let device = desk.device { Text("On \(device)").font(.caption2) }
                                    }
                                } else if snapshot.desk.state == "idle" {
                                    Image("tomato").resizable().interpolation(.none).frame(width: 32, height: 32).accessibilityHidden(true)
                                    Text("The desk is clear")
                                    if let task = snapshot.tasks.first {
                                        Text(task.title).foregroundStyle(Color(smallHex: task.color))
                                        Button("Start", systemImage: "play.fill") { press(.start, task: task.id) }
                                    }
                                } else { Text("Refresh to see the desk.") }
                                SmallAge(made: snapshot.made)
                            } else { Text("Refresh to see the desk.") }
                        }
                        Text(store.said).font(.caption)
                        Button("Refresh") { Task { await store.load() } }
                    }.tabItem { Label("Desk", systemImage: "timer") }
                    List {
                        ForEach(store.snapshot?.tasks ?? []) { task in
                            Button { press(.start, task: task.id) } label: {
                                VStack(alignment: .leading) {
                                    Text(task.title).foregroundStyle(Color(smallHex: task.color))
                                    if let due = task.due { Text(due).font(.caption2) }
                                }
                            }.accessibilityLabel("Start \(task.title)")
                                .swipeActions { Button("Done", systemImage: "checkmark") { press(.done, task: task.id) } }
                        }
                    }.tabItem { Label("Flow", systemImage: "list.bullet") }
                    ScrollView {
                        TextField("Add a line", text: $line).accessibilityLabel("New task")
                        Button("Add", systemImage: "plus") {
                            let sent = line
                            Task {
                                await store.press(.add, line: sent)
                                if store.snapshot?.said == "Added." { line = "" }
                            }
                            WKInterfaceDevice.current().play(.click)
                        }.disabled(line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        if let snapshot = store.snapshot,
                           snapshot.shown(at: Date().timeIntervalSince1970 * 1000)?.kind == "rest",
                           let chore = snapshot.chore {
                            Text(chore.title)
                            Button("Done") { press(.done, of: chore.id) }
                        }
                        Text(store.said).font(.caption)
                        Button("Sign out") { store.signOut() }
                    }.tabItem { Label("Add", systemImage: "plus") }
                }.disabled(store.busy)
            }
        }
        .task {
            link.start(store)
        }
        .task(id: phase) {
            guard phase == .active else { return }
            link.requestIfNeeded()
            while !Task.isCancelled {
                await store.load()
                do { try await Task.sleep(for: .seconds(30)) } catch { return }
            }
        }
    }
    private func press(_ action: SmallAction, task: String? = nil, of: String? = nil) {
        WKInterfaceDevice.current().play(.click)
        Task { await store.press(action, task: task, of: of) }
    }
}
