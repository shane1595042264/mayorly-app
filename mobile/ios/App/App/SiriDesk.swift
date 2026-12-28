import Foundation
import UIKit
import WidgetKit

// What Siri was asked (MAYOR-83), carried out where it can be:
//   Mayorly in front: by its page, as a tap is (SiriPlugin.swift hands the command over).
//   Otherwise, behind a locked screen or from a HomePod: by the server, as this phone (server/src/siri.ts). No page
//   runs then, so what will ring and what the lock screen shows are set here, from its answer.
//   The server out of reach, or nobody signed in: Mayorly opens, and its page does it.
// What a command does and what is said are never decided here: one command layer does both (src/shared/siri.ts).
// The buttons on the lock screen and in the widgets come here too (DeskButtons.swift), and so does a line shared from
// another app that waits for the page (ShareTask).

@available(iOS 17.0, *)
actor SiriDesk {
    static let shared = SiriDesk()
    /// For the page: a command waits for it.
    static let waits = Notification.Name("MayorlySiriWaits")
    /// For the page: the server moved the account on.
    static let moved = Notification.Name("MayorlySiriMoved")

    private static let talkKey = "siri.talk"
    /// A page in front takes a command within moments. One still loading, or gone, never does.
    private static let page = 1.0
    /// Opened for it, the page has to load first.
    private static let opened = 12.0
    /// Its answer, once taken: it asks the server for the account first, and an AI for what no command says (ANSWER_MS in src/phone/siri.ts).
    private static let answer = 14.0
    private static let server = 5.0
    /// Asked once more under the same id, the server says what it did, if it did, or goes on with it: a longer request takes an AI some seconds.
    private static let again = 8.0

    /// What waits for the page, oldest first: it stays until it is done, so a page that reloads loses none.
    private var waiting: [SiriCommand] = []
    private var taken: Set<String> = []
    private var answers: [String: SiriAnswer] = [:]
    /// The tasks Siri was last asked to choose from, which may be more than she knows by name.
    private var offered: [SiriTask] = []
    /// One command at a time is at the server, until what it sets here is set: two at once would leave the rings of the
    /// first on the desk of the second. The others wait here, in turn.
    private var asking = false
    private var looking = false
    private var next: [CheckedContinuation<Void, Never>] = []

    // MARK: A command

    /// `open` brings Mayorly to the front, and says whether it came.
    func carry(_ asked: SiriCommand, open: () async -> Bool) async -> SiriAnswer {
        var command = asked
        if await Self.inFront(), let a = await hand(command, within: Self.page) { return kept(a) }
        if Task.isCancelled { return .nothing }
        // Sent away while the server does it, she says nothing more, but what it sets here is still set.
        let asking = Task { await self.atServer(asked) }
        switch await asking.value {
        case .answered(let a): return kept(a)
        case .lost: command.sent = true
        case .refused: break
        }
        guard await open() else { return command.sent ? .unsure : SiriAnswer(says: "Mayorly could not be reached. Open it on your iPhone and ask again.", lost: true) }
        if let a = await hand(command, within: Self.opened) { return kept(a) }
        return command.sent ? .unsure : SiriAnswer(says: "Mayorly is open. Ask again.", lost: true)
    }

    private func kept(_ a: SiriAnswer) -> SiriAnswer {
        offered = (a.options ?? []).map { SiriTask(id: $0.id, title: $0.title, place: $0.place) }
        return a
    }

    @MainActor
    static func inFront() -> Bool {
        UIApplication.shared.connectedScenes.contains { $0.activationState == .foregroundActive || $0.activationState == .foregroundInactive }
    }

    // MARK: The page

    /// Waits for the page to take the command and answer it. Nil: it never took it, and by now it cannot.
    private func hand(_ asked: SiriCommand, within seconds: Double) async -> SiriAnswer? {
        var command = asked
        command.at = Date().ms
        waiting.append(command)
        NotificationCenter.default.post(name: Self.waits, object: nil)
        var until = Date().addingTimeInterval(seconds)
        var seen = false
        while Date() < until, !Task.isCancelled {
            if let a = answers.removeValue(forKey: command.id) { return a }
            if !seen, taken.contains(command.id) {
                seen = true
                until = Date().addingTimeInterval(Self.answer)
            }
            try? await Task.sleep(nanoseconds: 25_000_000)
        }
        if let a = answers.removeValue(forKey: command.id) { return a }
        if taken.contains(command.id) { return .unsure }
        waiting.removeAll { $0.id == command.id }
        return nil
    }

    /// For the page: what waits, and the conversation so far. Last the lines shared from other apps, which nobody is
    /// waiting on.
    func take() -> (commands: [SiriCommand], talk: String?) {
        taken.formUnion(waiting.map(\.id))
        let lines = SharedLine.all()
        if let busy = lines.map(\.until).max(), busy > Date().ms { look(at: busy) }
        let shared = lines.filter { !$0.busy }.map { SiriCommand(id: $0.id, kind: .add, text: $0.line, sent: $0.sent, at: $0.at) }
        return (waiting + shared, UserDefaults.standard.string(forKey: Self.talkKey))
    }

    /// The share sheet is still sending one: the page looks again once it has given up.
    private func look(at time: Double) {
        guard !looking else { return }
        looking = true
        Task {
            try? await Task.sleep(nanoseconds: UInt64(max(0, time - Date().ms) + 200) * 1_000_000)
            looking = false
            NotificationCenter.default.post(name: Self.waits, object: nil)
        }
    }

    /// For the page: one is done. A shared line is no part of the conversation with Siri, and its "undo" is not of it.
    func done(_ id: String, _ answer: SiriAnswer) {
        SharedLine.remove(id)
        guard waiting.contains(where: { $0.id == id }) else { return }
        waiting.removeAll { $0.id == id }
        UserDefaults.standard.set(answer.talk, forKey: Self.talkKey)
        answers[id] = answer
    }

    // MARK: The server

    /// Waits until nobody else is at the server, and is that one then. Whoever took a turn gives it back (`over`).
    func turn() async {
        if asking { await withCheckedContinuation { next.append($0) } }
        asking = true
    }

    func over() {
        if next.isEmpty { asking = false } else { next.removeFirst().resume() }
    }

    /// The command done there, and here what it sets on this phone.
    private func atServer(_ c: SiriCommand) async -> SiriServer.Asked {
        await turn()
        defer { over() }
        guard let server = Self.reach() else { return .refused }
        await settleShared(server)
        let a = await server.ask(c, talk: UserDefaults.standard.string(forKey: Self.talkKey), within: Self.server, again: Self.again)
        if case .answered(let answer) = a { await settle(answer, after: c) }
        return a
    }

    /// A shared line that went off and was never heard of again is asked for once more before anything else goes: the
    /// account remembers the last command alone, and after another one nobody could tell whether that line is in.
    private func settleShared(_ server: SiriServer) async {
        for line in SharedLine.all() where line.sent && !line.busy {
            guard case .answered = await server.once(SiriCommand(id: line.id, kind: .add, text: line.line), talk: nil, within: 3, of: 3) else { continue }
            SharedLine.remove(line.id)
        }
    }

    /// What the page would have set, had it done this: what rings, what the lock screen shows, the names Siri knows.
    private func settle(_ a: SiriAnswer, after c: SiriCommand) async {
        UserDefaults.standard.set(a.talk, forKey: Self.talkKey)
        if let ring = a.ring {
            await ring.setHere(after: c.id)
            await Self.show(a.glance)
        }
        if let tasks = a.tasks { Self.name(tasks) }
        NotificationCenter.default.post(name: Self.moved, object: nil)
    }

    /// The tasks by the names she goes by next.
    static func name(_ tasks: [SiriTask]) {
        guard var file = file(), file.tasks != tasks else { return }
        file.tasks = tasks
        guard let data = try? JSONEncoder().encode(file), let at = path("siri.json") else { return }
        try? data.write(to: at, options: .atomic)
        share()
        MayorlyShortcuts.updateAppShortcutParameters()
    }

    /// The desk on the lock screen and in the widgets, or nothing. One that cannot be put up is no reason to say nothing.
    private static func show(_ glance: DeskShown?) async {
        if var file = WidgetFile.read() {
            file.desk = glance
            if let data = try? JSONEncoder().encode(file), (try? Kept.put(Kept.widgets, data)) == true { Self.drawAnew() }
        }
        guard let glance else { return await DeskActivity.end() }
        do {
            _ = try await DeskActivity.show(DeskAttributes.ContentState(glance))
        } catch {
            NSLog("[siri] the lock screen: %@", "\(error)")
        }
    }

    /// The widgets, and the controls in Control Center, by what was just written down for them.
    static func drawAnew() {
        WidgetCenter.shared.reloadAllTimelines()
        if #available(iOS 18.0, *) { ControlCenter.shared.reloadAllControls() }
    }

    // MARK: What the page wrote

    static func path(_ name: String) -> URL? {
        FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first?.appendingPathComponent("mayorly/\(name)")
    }

    static func file() -> SiriFile? {
        guard let at = path("siri.json"), let data = try? Data(contentsOf: at) else { return nil }
        return try? JSONDecoder().decode(SiriFile.self, from: data)
    }

    /// Signed in, the token the page signs in with. It is in the keychain; a file is there only from a page that does not
    /// know of that, and is then the newer one.
    private static func token() -> String? {
        let file = path("session.json").flatMap { try? Data(contentsOf: $0) }
        guard let data = file ?? ((try? Kept.read(Kept.session)) ?? nil) else { return nil }
        return (try? JSONDecoder().decode(SiriSession.self, from: data))?.token
    }

    /// The server, as this phone. Nil: signed out, or never opened.
    static func reach() -> SiriServer? {
        guard let file = file(), let token = token() else { return nil }
        return SiriServer(url: file.url, phone: file.phone, token: token)
    }

    /// For the share sheet, which cannot read the app's folder: where a line goes, and as which phone.
    static func share() {
        guard let file = file(), let data = try? JSONEncoder().encode(SiriFile(v: file.v, url: file.url, phone: file.phone, tasks: [])) else { return }
        _ = try? Kept.put(Kept.phone, data)
    }

    /// The tasks she knows by name.
    static func tasks() -> [SiriTask] { file()?.tasks ?? [] }

    /// Those, and the ones she was just given to choose from.
    func known() -> [SiriTask] {
        let tasks = Self.tasks()
        return tasks + offered.filter { o in !tasks.contains { $0.id == o.id } }
    }
}
