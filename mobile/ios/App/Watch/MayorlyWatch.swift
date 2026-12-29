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

/// Three pages under the crown: the desk, the flow, and a line to add.
struct WatchHome: View {
    let store: SmallStore
    let link: WatchLink
    @Environment(\.scenePhase) private var phase
    @State private var page = 0

    var body: some View {
        NavigationStack {
            if store.account == nil {
                WatchSignIn(store: store, link: link)
            } else {
                TabView(selection: $page) {
                    WatchDesk(store: store).tag(0)
                    WatchFlow(store: store) { page = 0 }.tag(1)
                    WatchAdd(store: store).tag(2)
                }.tabViewStyle(.verticalPage)
            }
        }
        .task {
            #if DEBUG
            page = SmallSample.page
            if SmallSample.look != nil { return }
            #endif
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
}

extension SmallStore {
    /// A press is felt at once, and shown before the server has answered.
    func tap(_ action: SmallAction, task: String? = nil, of: String? = nil) {
        WKInterfaceDevice.current().play(.click)
        Task { await press(action, task: task, of: of) }
    }
}

/// What runs, how long it still does, and the buttons for it where the thumb is. All of it on one screen, with nothing to scroll.
struct WatchDesk: View {
    let store: SmallStore
    /// The clock and its bar go by themselves. The rest is another only as a block turns into the next one.
    private var turns: [Date] { [.distantPast] + (store.snapshot?.turns ?? []).map { Date(timeIntervalSince1970: $0 / 1000) } }

    var body: some View {
        TimelineView(.explicit(turns)) { context in
            if let snapshot = store.snapshot, let desk = snapshot.shown(at: context.date.timeIntervalSince1970 * 1000) {
                if desk.state == "idle" { clear(snapshot) } else { block(desk, snapshot) }
            } else {
                VStack(spacing: 8) {
                    Text(store.lost ? "Your desk could not be asked." : "Asking your desk.").multilineTextAlignment(.center)
                    if store.lost { Button("Try again", systemImage: "arrow.clockwise") { Task { await store.load() } } }
                }.padding(.horizontal).navigationTitle("Desk")
            }
        }
    }

    private func block(_ desk: SmallDesk, _ snapshot: SmallSnapshot) -> some View {
        let color = Color(smallHex: desk.color)
        let rest = desk.kind == "rest"
        // In a rest, what it asks for, or what comes after it.
        let about = !rest ? desk.title : snapshot.chore?.title ?? (desk.next.isEmpty ? "" : "Then \(desk.next)")
        return VStack(spacing: 5) {
            if !about.isEmpty {
                Text(about).font(.headline).foregroundStyle(rest ? Color.primary : color)
                    .multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.8).privacySensitive()
            }
            SmallClock(desk: desk).font(.system(size: 48, weight: .semibold, design: .rounded)).lineLimit(1).minimumScaleFactor(0.5)
            SmallBar(desk: desk)
            note(desk).font(.caption2).foregroundStyle(.secondary).multilineTextAlignment(.center).lineLimit(1).minimumScaleFactor(0.8)
        }
        .padding(.horizontal, 6)
        .navigationTitle(desk.state == "paused" ? "Paused" : desk.state == "waiting" ? "Waiting" : desk.kind.capitalized)
        .toolbar {
            ToolbarItemGroup(placement: .bottomBar) {
                if let of = desk.of {
                    Button(rest ? "Chore done" : "Done", systemImage: "checkmark") { store.tap(.done, of: of) }.disabled(store.busy)
                }
                Spacer()
                if rest {
                    Button("Skip the rest", systemImage: "forward.end.fill") { store.tap(.skip) }.disabled(store.busy)
                } else if desk.state == "running" {
                    Button("Pause", systemImage: "pause.fill") { store.tap(.pause) }.disabled(store.busy)
                } else {
                    Button(desk.state == "waiting" ? "Start" : "Resume", systemImage: "play.fill") { store.tap(.resume) }.tint(color).disabled(store.busy)
                }
            }
        }
    }
    @ViewBuilder private func note(_ desk: SmallDesk) -> some View {
        if store.lost, let made = store.snapshot?.made { SmallAge(made: made) }
        else if !store.said.isEmpty { Text(store.said) }
        else if let device = desk.device { Text("On \(device)") }
    }

    private func clear(_ snapshot: SmallSnapshot) -> some View {
        VStack(spacing: 8) {
            Image("tomato").resizable().interpolation(.none).frame(width: 48, height: 48).accessibilityHidden(true)
            Text(store.said.isEmpty ? "The desk is clear" : store.said).font(.headline).multilineTextAlignment(.center)
            if let task = snapshot.tasks.first {
                Button { store.tap(.start, task: task.id) } label: {
                    Label { Text(task.title).lineLimit(2).privacySensitive() } icon: { Image(systemName: "play.fill") }
                }
                .tint(Color(smallHex: task.color)).disabled(store.busy).accessibilityLabel("Start \(task.title)")
            }
        }.padding(.horizontal, 6).navigationTitle("Desk")
    }
}

/// A tap starts one and goes back to the desk, a swipe finishes it.
struct WatchFlow: View {
    let store: SmallStore
    let started: () -> Void
    var body: some View {
        let tasks = store.snapshot?.tasks ?? []
        List(tasks) { task in
            Button { store.tap(.start, task: task.id); started() } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(task.title).foregroundStyle(Color(smallHex: task.color)).privacySensitive()
                    if let due = task.due { Text(due).font(.caption2).foregroundStyle(.secondary) }
                }
            }
            .accessibilityLabel("Start \(task.title)")
            .swipeActions { Button("Done", systemImage: "checkmark") { store.tap(.done, task: task.id) }.tint(.green) }
        }
        .overlay { if tasks.isEmpty { Text("Nothing in the flow").foregroundStyle(.secondary) } }
        .disabled(store.busy)
        .navigationTitle("Flow")
    }
}

/// Said or written, and added as it is over: no second button to look for.
struct WatchAdd: View {
    let store: SmallStore
    @State private var leaving = false
    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                TextFieldLink(prompt: Text("Add a task")) {
                    Label("Add a task", systemImage: "plus")
                } onSubmit: { line in
                    WKInterfaceDevice.current().play(.click)
                    Task { await store.press(.add, line: line) }
                }
                if store.busy, store.unsent != nil { ProgressView().accessibilityLabel("Adding") }
                else if let line = store.unsent?.line {
                    // Nothing that was said is lost: it is asked for again under the same id, so it is never added twice.
                    Button { Task { await store.sendAgain() } } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(line).lineLimit(3)
                            Text("Not added yet. Tap to try again.").font(.caption2).foregroundStyle(.secondary)
                        }.frame(maxWidth: .infinity, alignment: .leading)
                    }
                } else if !store.said.isEmpty { Text(store.said).font(.caption).foregroundStyle(.secondary) }
                Button("Sign out") { leaving = true }.buttonStyle(.plain).font(.caption).foregroundStyle(.secondary).padding(.top, 28)
            }.padding(.horizontal, 2)
        }
        .navigationTitle("Add")
        .confirmationDialog("Sign this watch out?", isPresented: $leaving) { Button("Sign out", role: .destructive) { store.signOut() } }
    }
}

struct WatchSignIn: View {
    let store: SmallStore
    let link: WatchLink
    @State private var code = ""
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                Text("Open Mayorly on your iPhone. It signs this watch in.")
                Button("Ask the iPhone", systemImage: "iphone") { link.request() }
                Text("Or a code: on a computer, Settings, Account, Link a phone.").font(.caption).foregroundStyle(.secondary).padding(.top, 6)
                TextField("Code", text: $code).textInputAutocapitalization(.characters).autocorrectionDisabled().onSubmit(claim)
                if !code.isEmpty { Button("Use this code", action: claim).disabled(store.busy) }
                if !store.said.isEmpty { Text(store.said).font(.caption) }
            }
        }.navigationTitle("Sign in")
    }
    private func claim() {
        let typed = code.trimmingCharacters(in: .whitespacesAndNewlines)
        if !typed.isEmpty { Task { await store.claim(typed) } }
    }
}
