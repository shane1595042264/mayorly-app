import Foundation
import Observation
import WidgetKit

@MainActor @Observable
final class SmallStore {
    var snapshot: SmallSnapshot?
    var account: SmallSession?
    var said = ""
    var busy = false
    private let device: String
    private var generation = 0
    init(device: String) {
        self.device = device
        do { account = try SmallKeychain.read() } catch { said = "Unlock this device and try again." }
        if account != nil { snapshot = SmallCache.read() }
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
    func signOut() {
        generation += 1
        do { try SmallKeychain.remove() } catch { said = "Could not forget the sign-in."; return }
        account = nil; snapshot = nil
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
        snapshot = value
        said = value.said ?? ""
        do { try SmallCache.write(value) } catch { said = "The view could not be kept." }
        #if os(watchOS)
        WidgetCenter.shared.reloadAllTimelines()
        #endif
    }
    func load() async {
        guard let account, !busy else { return }
        let turn = generation
        busy = true
        defer { busy = false }
        do {
            let value = try await client().load(token: account.token)
            guard turn == generation else { return }
            keep(value)
        } catch {
            guard turn == generation else { return }
            if case SmallFailure.signedOut = error { signOut(); said = "Sign in again." }
            else { said = "Could not refresh." }
        }
    }
    func press(_ action: SmallAction, task: String? = nil, line: String? = nil, of: String? = nil) async {
        guard let account, !busy else { return }
        let press = SmallPress(action, task: task, line: line, of: of, id: UUID().uuidString)
        let before = snapshot
        let turn = generation
        busy = true
        snapshot = before?.preview(press, at: Date().timeIntervalSince1970 * 1000)
        defer { busy = false }
        do {
            let value = try await client().press(press, token: account.token)
            guard turn == generation else { return }
            keep(value)
        } catch {
            guard turn == generation else { return }
            snapshot = before
            if case SmallFailure.signedOut = error { signOut(); said = "Sign in again." }
            else { said = "The press was not confirmed. Refresh before trying again." }
        }
    }
}
