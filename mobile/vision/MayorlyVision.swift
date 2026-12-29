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
/// The desk on the left, the tasks on the right, and the desk's buttons under both. Words are white on the glass, as they
/// read best there; whose a task is shows as a mark in its colour.
struct VisionHome: View {
    @Bindable var store: SmallStore
    @State private var auth = VisionSignIn()
    @State private var today = true
    @State private var line = ""
    @State private var leaving = false
    @ScaledMetric(relativeTo: .largeTitle) private var clockSize: CGFloat = 84
    @Environment(\.scenePhase) private var phase
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        Group {
            if let account = store.account {
                HStack(alignment: .top, spacing: 40) {
                    desk(account).frame(maxWidth: .infinity, maxHeight: .infinity)
                    tasks.frame(maxWidth: .infinity)
                }
                .padding(36)
                .ornament(attachmentAnchor: .scene(.bottom)) { buttons }
            } else {
                VStack(spacing: 24) {
                    Image("tomato").resizable().interpolation(.none).frame(width: 96, height: 96).accessibilityHidden(true)
                    Text("Mayorly").font(.largeTitle)
                    Text("Your tasks and the timer they run on, in the room with you.").foregroundStyle(.secondary)
                    Button("Sign in with Google") { auth.start(store: store) }
                    if !store.said.isEmpty { Text(store.said) }
                }.padding(40)
            }
        }
        .task(id: phase) {
            guard phase == .active else { return }
            #if DEBUG
            if SmallSample.page == 1 { openWindow(id: "clock") }
            #endif
            while !Task.isCancelled {
                await store.load()
                do { try await Task.sleep(for: .seconds(30)) } catch { return }
            }
        }
        .confirmationDialog("Sign out here?", isPresented: $leaving) { Button("Sign out", role: .destructive) { store.signOut() } }
    }

    private func desk(_ account: SmallSession) -> some View {
        VStack(spacing: 14) {
            Spacer(minLength: 0)
            TimelineView(.periodic(from: .now, by: 1)) { context in
                VStack(spacing: 14) {
                    if let snapshot = store.snapshot, let desk = snapshot.shown(at: context.date.timeIntervalSince1970 * 1000) {
                        if desk.state == "idle" {
                            Image("tomato").resizable().interpolation(.none).frame(width: 96, height: 96).accessibilityHidden(true)
                            Text("The desk is clear").font(.title)
                        } else {
                            let rest = desk.kind == "rest"
                            Text(desk.state == "paused" ? "Paused" : desk.kind.capitalized).font(.title3).foregroundStyle(.secondary)
                            SmallClock(desk: desk).font(.system(size: clockSize, weight: .semibold, design: .rounded))
                            SmallBar(desk: desk).frame(maxWidth: 260)
                            let about = !rest ? desk.title : snapshot.chore?.title ?? (desk.next.isEmpty ? "" : "Then \(desk.next)")
                            if !about.isEmpty { VisionTitle(title: about, color: rest ? nil : desk.color).font(.title2).padding(.top, 6) }
                            if let device = desk.device { Text("On \(device)").foregroundStyle(.secondary) }
                        }
                        if store.lost { SmallAge(made: snapshot.made) }
                    } else { Text(store.lost ? "Your desk could not be asked." : "Asking your desk.").font(.title3) }
                }
            }
            Text(store.said).font(.callout).foregroundStyle(.secondary)
            Spacer(minLength: 0)
            HStack {
                Button("Leave a clock", systemImage: "timer") { openWindow(id: "clock") }
                Menu("Account", systemImage: "person.crop.circle") {
                    Text(account.user.name ?? account.user.email)
                    Button("Refresh", systemImage: "arrow.clockwise") { Task { await store.load() } }
                    Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right") { leaving = true }
                }.labelStyle(.iconOnly)
            }
        }
    }

    private var tasks: some View {
        let all = store.snapshot?.tasks ?? []
        let shown = all.filter { !today || $0.today }
        return VStack(spacing: 16) {
            Picker("Flow", selection: $today) {
                Text("Today").tag(true)
                Text("All").tag(false)
            }.pickerStyle(.segmented)
            List(shown) { task in
                HStack(spacing: 14) {
                    Button { Task { await store.press(.start, task: task.id) } } label: {
                        VStack(alignment: .leading, spacing: 3) {
                            VisionTitle(title: task.title, color: task.color)
                            if let due = task.due { Text(due).font(.caption).foregroundStyle(.secondary).padding(.leading, 15) }
                        }.frame(maxWidth: .infinity, alignment: .leading)
                    }.buttonStyle(.plain).accessibilityLabel("Start \(task.title)")
                    Button("Done", systemImage: "checkmark") { Task { await store.press(.done, task: task.id) } }
                        .labelStyle(.iconOnly).accessibilityLabel("Clear \(task.title)")
                }
            }
            .overlay { if shown.isEmpty { Text(all.isEmpty ? "Nothing in the flow" : "Nothing for today").foregroundStyle(.secondary) } }
            .disabled(store.busy)
            if let kept = store.unsent?.line, !store.busy {
                Button { Task { await store.sendAgain() } } label: {
                    Label("Not added yet: \(kept)", systemImage: "arrow.clockwise").lineLimit(1)
                }
            }
            HStack {
                TextField("Add a line", text: $line).textFieldStyle(.roundedBorder).onSubmit(add)
                Button("Add", systemImage: "plus", action: add).labelStyle(.iconOnly).disabled(line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
    }

    private var buttons: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            if let desk = store.snapshot?.shown(at: context.date.timeIntervalSince1970 * 1000) {
                Group {
                    if desk.state == "idle" {
                        Button("Start the flow", systemImage: "play.fill") { Task { await store.press(.start) } }
                    } else {
                        SmallButtons(desk: desk) { action, of in Task { await store.press(action, of: of) } }
                    }
                }.padding().glassBackgroundEffect().disabled(store.busy)
            }
        }
    }

    /// What was typed is on its way at once, and kept by the store until the server says that it has it.
    private func add() {
        let typed = line.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !typed.isEmpty else { return }
        line = ""
        Task { await store.press(.add, line: typed) }
    }
}
struct VisionTitle: View {
    let title: String
    let color: String?
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 9) {
            if let color { Capsule().fill(Color(smallHex: color)).frame(width: 6, height: 18).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 3 }.accessibilityHidden(true) }
            Text(title).lineLimit(2).privacySensitive()
        }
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
