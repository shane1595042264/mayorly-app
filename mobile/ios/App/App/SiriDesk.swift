import Foundation
import UIKit
import UserNotifications

// What Siri was asked (MAYOR-83), carried out where it can be:
//   Mayorly in front: by its page, as a tap is (SiriPlugin.swift hands the command over).
//   Otherwise, behind a locked screen or from a HomePod: by the server, as this phone (server/src/siri.ts). No page
//   runs then, so what will ring and what the lock screen shows are set here, from its answer.
//   The server out of reach, or nobody signed in: Mayorly opens, and its page does it.
// What a command does and what is said are never decided here: one command layer does both (src/shared/siri.ts).

struct SiriCommand: Codable, Sendable {
    /// A task Siri knows by name, words for the command layer, or a line to add as it stands.
    enum Kind: String, Codable, Sendable { case pick = "switch", say, add }
    var id = UUID().uuidString
    let kind: Kind
    var taskId: String?
    let text: String
    /// The task was picked from those she had just asked about, and not named by itself.
    var picked = false
    /// The server was asked, twice, and did not answer: it may have done it.
    var sent = false
    /// When the page was handed it, in milliseconds: it moves no desk hours later.
    var at = 0.0
}

/// A task as Siri knows it.
struct SiriTask: Codable, Sendable, Equatable {
    let id: String
    let title: String
    let place: String
    /// What else it is called.
    var also: [String]?
}

/// Library/mayorly/siri.json, which the page keeps up to date (src/phone/siri.ts). `phone` goes to the server unread.
struct SiriFile: Codable, Sendable {
    let v: Int
    let url: String
    let phone: String
    var tasks: [SiriTask]
}

struct SiriAnswer: Decodable, Sendable {
    struct Choice: Decodable, Sendable {
        let id: String
        let title: String
        let place: String
        enum CodingKeys: String, CodingKey { case id, title, place = "where" }
    }
    struct Alarm: Decodable, Sendable {
        let id: Int
        let title: String
        let body: String
        let at: Double
        let sound: String
        let thread: String?
    }
    struct Ring: Decodable, Sendable {
        let clear: [Int]
        let alarms: [Alarm]
    }
    struct Glance: Decodable, Sendable {
        let title: String
        let kind: String
        let start: Double
        let end: Double?
        let paused: Bool
        let left: Double
        let color: String
        let next: String
        let eye: Eye?
    }
    struct Eye: Decodable, Sendable {
        let still: Double
        let fills: Double?
        let drains: [Double]
    }
    let says: String
    /// The conversation, kept for the next command as it is; nil where nothing was said to the command layer.
    var talk: String?
    /// Several tasks fit: Siri asks which.
    var options: [Choice]?
    /// It is a question, and what is said next is the answer.
    var asks: Bool?
    /// Set where the server moved the desk; `glance` then says what the lock screen shows, and nil is nothing.
    var ring: Ring?
    var glance: Glance?
    var tasks: [SiriTask]?

    /// To a "no".
    static let nothing = SiriAnswer(says: "Nothing done")
    /// No answer came. Asked again, "done" would clear the next one too.
    static let unsure = SiriAnswer(says: "Mayorly was slow to answer and may have done it. Look at it before you ask again.")
}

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
        guard await open() else { return command.sent ? .unsure : SiriAnswer(says: "Mayorly could not be reached. Open it on your iPhone and ask again.") }
        if let a = await hand(command, within: Self.opened) { return kept(a) }
        return command.sent ? .unsure : SiriAnswer(says: "Mayorly is open. Ask again.")
    }

    private func kept(_ a: SiriAnswer) -> SiriAnswer {
        offered = (a.options ?? []).map { SiriTask(id: $0.id, title: $0.title, place: $0.place) }
        return a
    }

    @MainActor
    private static func inFront() -> Bool {
        UIApplication.shared.connectedScenes.contains { $0.activationState == .foregroundActive || $0.activationState == .foregroundInactive }
    }

    // MARK: The page

    /// Waits for the page to take the command and answer it. Nil: it never took it, and by now it cannot.
    private func hand(_ asked: SiriCommand, within seconds: Double) async -> SiriAnswer? {
        var command = asked
        command.at = (Date().timeIntervalSince1970 * 1000).rounded()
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

    /// For the page: what waits, and the conversation so far.
    func take() -> (commands: [SiriCommand], talk: String?) {
        taken.formUnion(waiting.map(\.id))
        return (waiting, UserDefaults.standard.string(forKey: Self.talkKey))
    }

    /// For the page: one is done.
    func done(_ id: String, _ answer: SiriAnswer) {
        guard waiting.contains(where: { $0.id == id }) else { return }
        waiting.removeAll { $0.id == id }
        UserDefaults.standard.set(answer.talk, forKey: Self.talkKey)
        answers[id] = answer
    }

    // MARK: The server

    private enum Asked { case answered(SiriAnswer), refused, lost }

    private struct Question: Encodable {
        let id: String
        let kind: SiriCommand.Kind
        let taskId: String?
        let text: String
        let picked: Bool
        let now: Double
        /// How long an answer is waited for in all, in milliseconds: what the server does later than that, Mayorly has done itself.
        let waits: Double
        let phone: String
        let talk: String?
    }

    /// The command done there, and here what it sets on this phone.
    private func atServer(_ c: SiriCommand) async -> Asked {
        if asking { await withCheckedContinuation { next.append($0) } }
        asking = true
        defer {
            if next.isEmpty { asking = false } else { next.removeFirst().resume() }
        }
        var a = await askServer(c, within: Self.server, of: Self.server + Self.again)
        // Refused by now or not, the first may have got through: only an answer settles that.
        if case .lost = a, case .answered(let late) = await askServer(c, within: Self.again, of: Self.again) { a = .answered(late) }
        if case .answered(let answer) = a { await settle(answer) }
        return a
    }

    private func askServer(_ c: SiriCommand, within seconds: Double, of all: Double) async -> Asked {
        guard let file = Self.file(), let url = URL(string: file.url), url.scheme?.hasPrefix("http") == true, let token = Self.token() else { return .refused }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: seconds)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONEncoder().encode(Question(
            id: c.id, kind: c.kind, taskId: c.taskId, text: c.text, picked: c.picked, now: (Date().timeIntervalSince1970 * 1000).rounded(), waits: all * 1000, phone: file.phone,
            talk: UserDefaults.standard.string(forKey: Self.talkKey)
        ))
        let settings = URLSessionConfiguration.ephemeral
        settings.waitsForConnectivity = false
        settings.timeoutIntervalForResource = seconds
        let session = URLSession(configuration: settings)
        defer { session.finishTasksAndInvalidate() }
        do {
            let (data, response) = try await session.data(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 200, let a = try? JSONDecoder().decode(SiriAnswer.self, from: data) { return .answered(a) }
            // The server says itself that it did nothing; a proxy in front of it cannot know.
            return status == 200 || status == 502 || status == 504 ? .lost : .refused
        } catch {
            let never: [URLError.Code] = [.notConnectedToInternet, .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed, .dataNotAllowed, .internationalRoamingOff, .callIsActive, .secureConnectionFailed]
            return (error as? URLError).map { never.contains($0.code) } == true ? .refused : .lost
        }
    }

    /// What the page would have set, had it done this: what rings, what the lock screen shows, the names Siri knows.
    private func settle(_ a: SiriAnswer) async {
        UserDefaults.standard.set(a.talk, forKey: Self.talkKey)
        if let ring = a.ring {
            let center = UNUserNotificationCenter.current()
            center.removePendingNotificationRequests(withIdentifiers: ring.clear.map(String.init))
            for alarm in ring.alarms { try? await center.add(Self.request(alarm)) }
            await Self.show(a.glance)
        }
        if let tasks = a.tasks, var file = Self.file(), file.tasks != tasks {
            file.tasks = tasks
            if let data = try? JSONEncoder().encode(file), let at = Self.path("siri.json") {
                try? data.write(to: at, options: .atomic)
                MayorlyShortcuts.updateAppShortcutParameters()
            }
        }
        NotificationCenter.default.post(name: Self.moved, object: nil)
    }

    /// The desk on the lock screen, or nothing. One that cannot be put up is no reason to say nothing.
    private static func show(_ glance: SiriAnswer.Glance?) async {
        guard let g = glance else { return await DeskActivity.end() }
        let state = DeskAttributes.ContentState(
            title: g.title, kind: g.kind, start: Date(timeIntervalSince1970: g.start / 1000), end: g.end.map { Date(timeIntervalSince1970: $0 / 1000) },
            paused: g.paused, left: g.left / 1000, color: g.color, next: g.next,
            eye: g.eye.map { DeskAttributes.Eye(still: $0.still, fills: $0.fills, drains: $0.drains) }
        )
        do {
            _ = try await DeskActivity.show(state)
        } catch {
            NSLog("[siri] the lock screen: %@", "\(error)")
        }
    }

    /// As the page sets one (@capacitor/local-notifications), under the same name, so whichever sets them next replaces
    /// them. The chimes are in the page's folder of the app, and iOS plays its own for one it does not find.
    private static func request(_ a: SiriAnswer.Alarm) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.title = a.title
        content.body = a.body
        content.sound = UNNotificationSound(named: UNNotificationSoundName("public/\(a.sound)"))
        content.interruptionLevel = .timeSensitive
        if let thread = a.thread { content.threadIdentifier = thread }
        let after = max(1, a.at / 1000 - Date().timeIntervalSince1970)
        return UNNotificationRequest(identifier: String(a.id), content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: after, repeats: false))
    }

    // MARK: What the page wrote

    private static func path(_ name: String) -> URL? {
        FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first?.appendingPathComponent("mayorly/\(name)")
    }

    static func file() -> SiriFile? {
        guard let at = path("siri.json"), let data = try? Data(contentsOf: at) else { return nil }
        return try? JSONDecoder().decode(SiriFile.self, from: data)
    }

    /// Signed in, the token the page signs in with.
    private static func token() -> String? {
        struct Session: Decodable { let token: String }
        guard let at = path("session.json"), let data = try? Data(contentsOf: at) else { return nil }
        return (try? JSONDecoder().decode(Session.self, from: data))?.token
    }

    /// The tasks she knows by name.
    static func tasks() -> [SiriTask] { file()?.tasks ?? [] }

    /// Those, and the ones she was just given to choose from.
    func known() -> [SiriTask] {
        let tasks = Self.tasks()
        return tasks + offered.filter { o in !tasks.contains { $0.id == o.id } }
    }
}
