import SwiftUI
import UIKit

@main
struct MayorlyVisionApp: App {
    @State private var store = SmallStore(device: "visionos;" + (UIDevice.current.name.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "Apple%20Vision%20Pro"))
    var body: some Scene {
        WindowGroup {
            VisionHome(store: store).preferredColorScheme(.dark)
        }.defaultSize(width: 900, height: 600)
        WindowGroup("Desk clock", id: "clock") {
            VisionClock(store: store).preferredColorScheme(.dark)
        }.defaultSize(width: 240, height: 180).windowResizability(.contentSize)
    }
}
struct VisionHome: View {
    @Bindable var store: SmallStore
    @State private var auth = VisionSignIn()
    @State private var today = true
    @State private var line = ""
    @ScaledMetric(relativeTo: .largeTitle) private var clockSize: CGFloat = 64
    @Environment(\.scenePhase) private var phase
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        Group {
            if let account = store.account {
                HStack(spacing: 32) {
                    VStack(spacing: 20) {
                        TimelineView(.periodic(from: .now, by: 1)) { context in
                            if let snapshot = store.snapshot, let desk = snapshot.shown(at: context.date.timeIntervalSince1970 * 1000) {
                                Text(desk.kind.capitalized).font(.headline)
                                SmallClock(desk: desk).font(.system(size: clockSize, weight: .semibold, design: .rounded))
                                Text(desk.title).font(.title2).foregroundStyle(Color(smallHex: desk.color)).privacySensitive()
                                if let device = desk.device { Text("On \(device)").foregroundStyle(.secondary) }
                                SmallAge(made: snapshot.made)
                            } else { Text("Refresh to see the desk.") }
                        }
                        Button("Leave a clock", systemImage: "timer") { openWindow(id: "clock") }
                        Text(store.said).font(.callout)
                        Menu {
                            Text(account.user.name ?? account.user.email)
                            Button("Refresh") { Task { await store.load() } }
                            Button("Sign out") { store.signOut() }
                        } label: { Label("Account", systemImage: "person.crop.circle") }
                    }.frame(maxWidth: .infinity)
                    VStack {
                        Picker("Flow", selection: $today) {
                            Text("Today").tag(true)
                            Text("All").tag(false)
                        }.pickerStyle(.segmented)
                        List((store.snapshot?.tasks ?? []).filter { !today || $0.today }) { task in
                            HStack {
                                Button {
                                    Task { await store.press(.start, task: task.id) }
                                } label: {
                                    VStack(alignment: .leading) {
                                        Text(task.title).foregroundStyle(Color(smallHex: task.color))
                                        if let due = task.due { Text(due).font(.caption) }
                                    }
                                }.accessibilityLabel("Start \(task.title)")
                                Spacer()
                                Button("Done", systemImage: "checkmark") { Task { await store.press(.done, task: task.id) } }
                                    .labelStyle(.iconOnly).accessibilityLabel("Clear \(task.title)")
                            }
                        }
                        HStack {
                            TextField("Add a line", text: $line).onSubmit(add)
                            Button("Add", systemImage: "plus", action: add).disabled(line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        }
                    }.frame(maxWidth: .infinity)
                }.padding(32)
                .ornament(attachmentAnchor: .scene(.bottom)) {
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        if let desk = store.snapshot?.shown(at: context.date.timeIntervalSince1970 * 1000) {
                            Group {
                                if desk.state == "idle" {
                                    Button("Start", systemImage: "play.fill") { Task { await store.press(.start) } }
                                } else {
                                    SmallButtons(desk: desk) { action, of in Task { await store.press(action, of: of) } }
                                }
                            }.padding().glassBackgroundEffect().disabled(store.busy)
                        }
                    }
                }.disabled(store.busy)
            } else {
                VStack(spacing: 20) {
                    Text("Mayorly").font(.largeTitle)
                    Button("Sign in with Google") { auth.start(store: store) }
                    Text(store.said)
                }.padding(40)
            }
        }
        .task(id: phase) {
            guard phase == .active else { return }
            while !Task.isCancelled {
                await store.load()
                do { try await Task.sleep(for: .seconds(30)) } catch { return }
            }
        }
    }
    private func add() {
        guard !line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        let sent = line
        Task { await store.press(.add, line: sent); if store.snapshot?.said == "Added." { line = "" } }
    }
}
struct VisionClock: View {
    @Bindable var store: SmallStore
    @Environment(\.scenePhase) private var phase
    var body: some View {
        VStack(spacing: 16) {
            Image("tomato").resizable().interpolation(.none).frame(width: 64, height: 64).accessibilityHidden(true)
            TimelineView(.periodic(from: .now, by: 1)) { context in
                if let desk = store.snapshot?.shown(at: context.date.timeIntervalSince1970 * 1000), desk.state != "idle" {
                    SmallClock(desk: desk).font(.largeTitle)
                } else { Text("0:00").font(.largeTitle).monospacedDigit().accessibilityLabel("No active timer") }
            }
        }.padding(32)
        .task(id: phase) {
            guard phase == .active else { return }
            while !Task.isCancelled {
                await store.load()
                do { try await Task.sleep(for: .seconds(30)) } catch { return }
            }
        }
    }
}
