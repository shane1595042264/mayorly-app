import Foundation
import Observation
import WidgetKit

@MainActor @Observable
final class SmallStore {
    var snapshot: SmallSnapshot?
    var account: SmallSession?
    var said = ""
    /// A press on its way. Looking for news is not: the buttons would go grey every half minute, for as long as the network takes.
    private(set) var busy = false
    /// The server could not be asked the last time: what shows is from before.
    private(set) var lost = false
    /// A line that was said and never confirmed. It is kept until it is, also with the app closed.
    private(set) var unsent: SmallPress? { didSet { UserDefaults.standard.set(unsent.flatMap { try? JSONEncoder().encode($0) }, forKey: Self.line) } }
    private static let line = "unsent"
    private let device: String
    /// Goes up with a sign-in, a sign-out and a press. What was asked for before says how things were, and counts for nothing.
    private var generation = 0
    private var loading: Int?
    /// What the server said last, without what a press has changed on the screen since: the faces have this.
    private var kept: SmallSnapshot?
    private var sampled = false
    init(device: String) {
        self.device = device
        #if DEBUG
        if let look = SmallSample.look {
            sampled = true
            if look != "signin" { account = SmallSample.account; snapshot = SmallSample.snapshot(look, at: Date().timeIntervalSince1970 * 1000) }
            return
        }
        #endif
        do { account = try SmallKeychain.read() } catch { said = "Unlock this device and try again." }
        if account != nil { snapshot = SmallCache.read(); kept = snapshot }
        unsent = UserDefaults.standard.data(forKey: Self.line).flatMap { try? JSONDecoder().decode(SmallPress.self, from: $0) }
    }
    func client() throws -> SmallClient { try SmallClient(device: device) }
    func accept(_ session: SmallSession) async {
        do {
            try SmallKeychain.write(session)
            generation += 1
            SmallCache.remove()
            snapshot = nil
            account = session
            await load()
        } catch { said = "Could not keep the sign-in." }
    }
    /// `ended`: by the server, not by the person. A line that is not in the account yet then waits for the next sign-in.
    func signOut(ended: Bool = false) {
        generation += 1
        do { try SmallKeychain.remove() } catch { said = "Could not forget the sign-in."; return }
        account = nil; snapshot = nil; kept = nil; lost = false
        if !ended { unsent = nil }
        SmallCache.remove()
        #if os(watchOS)
        WidgetCenter.shared.reloadAllTimelines()
        #endif
    }
    func claim(_ code: String) async {
        let turn = generation
        do {
            let session = try await client().claim(code: code)
            guard turn == generation else { return }
            await accept(session)
        } catch { if turn == generation { said = "That code could not be used." } }
    }
    private func keep(_ value: SmallSnapshot) {
        let news = value.desk != kept?.desk || value.blocks != kept?.blocks
        snapshot = value
        kept = value
        said = value.said ?? ""
        lost = false
        do { try SmallCache.write(value) } catch { said = "The view could not be kept." }
        #if os(watchOS)
        // The faces go by the desk alone, which mostly is as it was half a minute ago.
        if news { WidgetCenter.shared.reloadAllTimelines() }
        #endif
    }
    func load() async {
        guard let account, !busy, loading != generation, !sampled else { return }
        let turn = generation
        loading = turn
        defer { if loading == turn { loading = nil } }
        do {
            let value = try await client().load(token: account.token)
            guard turn == generation else { return }
            keep(value)
        } catch {
            guard turn == generation else { return }
            if case SmallFailure.signedOut = error { signOut(ended: true); said = "Sign in again." }
            else { said = "Could not refresh."; lost = true }
        }
    }
    func press(_ action: SmallAction, task: String? = nil, line: String? = nil, of: String? = nil) async {
        await send(SmallPress(action, task: task, line: line, of: of, id: UUID().uuidString))
    }
    /// Under the id it had: the server does each press once, so one whose answer was lost is not added twice.
    func sendAgain() async { if let unsent { await send(unsent) } }

    private func send(_ press: SmallPress) async {
        // A line waits for the press before it. Any other is about what was on the screen then, and is let go.
        while busy, press.action == .add { try? await Task.sleep(for: .milliseconds(200)) }
        guard let account, !busy else { return }
        let before = snapshot
        generation += 1
        let turn = generation
        snapshot = before?.preview(press, at: Date().timeIntervalSince1970 * 1000)
        if sampled { return }
        if press.action == .add { unsent = press }
        busy = true
        defer { busy = false }
        do {
            let value = try await client().press(press, token: account.token)
            guard turn == generation else { return }
            keep(value)
            if unsent?.id == press.id { unsent = nil }
        } catch {
            guard turn == generation else { return }
            snapshot = before
            if case SmallFailure.signedOut = error { signOut(ended: true); said = "Sign in again." }
            else { said = press.action == .add ? "Not added yet." : "That did not go through. Try again." }
        }
    }
}

#if DEBUG
/// Made-up tasks and no account, for a build that is opened only to be looked at (scripts/small-open.sh). MAYORLY_SAMPLE is
/// focus, rest, paused, idle or signin, MAYORLY_PAGE the watch's page. Nothing is asked of a server and nothing is kept.
enum SmallSample {
    static let look = ProcessInfo.processInfo.environment["MAYORLY_SAMPLE"]
    static let page = Int(ProcessInfo.processInfo.environment["MAYORLY_PAGE"] ?? "") ?? 0
    static let account = SmallSession(token: "", user: .init(name: "Sample", email: ""))

    static func snapshot(_ look: String, at ms: Double) -> SmallSnapshot {
        let minute = 60_000.0
        let home = SmallLedger(code: "HOM", name: "Home", color: "#4fb286")
        let study = SmallLedger(code: "STU", name: "Study", color: "#6f9bff")
        let essay = "Outline the essay on tides"
        let desk = switch look {
        case "rest":
            SmallDesk(state: "running", kind: "rest", title: "Rest", ledger: nil, color: "#9aa3b2", start: ms - minute, end: ms + 4 * minute, left: 4 * minute, next: essay, of: "chore:water", device: "Desk computer")
        case "paused":
            SmallDesk(state: "paused", kind: "focus", title: essay, ledger: study, color: study.color, start: ms - 9 * minute, end: ms + 16 * minute, left: 16 * minute, next: "Rest", of: "e1", device: "Desk computer")
        case "idle":
            SmallDesk(state: "idle", kind: "focus", title: "The desk is clear", ledger: nil, color: "#ffbb55", start: ms, end: nil, left: 0, next: "", of: nil, device: nil)
        default:
            SmallDesk(state: "running", kind: "focus", title: essay, ledger: study, color: study.color, start: ms - 7 * minute, end: ms + 18 * minute, left: 18 * minute, next: "Rest", of: "e1", device: "Desk computer")
        }
        return SmallSnapshot(
            made: ms - 4000, zone: "Etc/UTC", desk: desk, blocks: [],
            tasks: [
                SmallTask(id: "e1", title: essay, ledger: study.code, color: study.color, due: "Fri, Jan 15", priority: 1, today: true),
                SmallTask(id: "e2", title: "Book the boiler service", ledger: home.code, color: home.color, due: nil, priority: nil, today: true),
                SmallTask(id: "e3", title: "Read chapter four", ledger: study.code, color: study.color, due: "Sun, Jan 17", priority: 3, today: false),
                SmallTask(id: "e4", title: "Return the borrowed drill to the neighbours downstairs", ledger: home.code, color: home.color, due: nil, priority: nil, today: false),
            ],
            chore: SmallChore(id: "chore:water", title: "Water the plants"), coins: 12, ledgers: [home, study])
    }
}
#endif
