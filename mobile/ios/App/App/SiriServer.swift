import Foundation
import UserNotifications

// One command to the server, as this phone (server/src/siri.ts): Siri's and the lock screen's buttons' (SiriDesk.swift),
// and a line shared from another app (ShareTask). Shared by the app and the share sheet.

struct SiriCommand: Codable, Sendable {
    /// A task Siri knows by name, words for the command layer, or a line to add as it stands.
    enum Kind: String, Codable, Sendable { case pick = "switch", say, add }
    var id = UUID().uuidString
    let kind: Kind
    var taskId: String?
    let text: String
    /// Of a button: what it was shown beside. It does nothing where the desk has gone on to something else since.
    var of: String?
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

/// What the page keeps of a sign-in (src/phone/account.ts); who it is stays there.
struct SiriSession: Decodable, Sendable { let token: String }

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
        /// Its buttons, by the name the page gave iOS for them, and what they are about (src/phone/rings.ts).
        var action: String?
        var extra: About?
    }
    struct About: Decodable, Sendable {
        let kind: String
        var of: String?
        let when: Double
    }
    struct Ring: Decodable, Sendable {
        let clear: [Int]
        let alarms: [Alarm]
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
    var glance: DeskShown?
    var tasks: [SiriTask]?
    /// Nobody carried it out, or nobody knows. For the lock screen, which has no voice to say it with.
    var lost: Bool?

    /// To a "no".
    static let nothing = SiriAnswer(says: "Nothing done")
    /// No answer came. Asked again, "done" would clear the next one too.
    static let unsure = SiriAnswer(says: "Mayorly was slow to answer and may have done it. Look at it before you ask again.", lost: true)
}

/// Where a command goes, and as which phone.
struct SiriServer: Sendable {
    let url: String
    /// The phone as its page wrote it down, sent as it is.
    let phone: String
    let token: String

    enum Asked: Sendable { case answered(SiriAnswer), refused, lost }

    private struct Question: Encodable {
        let id: String
        let kind: SiriCommand.Kind
        let taskId: String?
        let text: String
        let of: String?
        let picked: Bool
        let now: Double
        /// How long an answer is waited for in all, in milliseconds: what the server does later than that, Mayorly has done itself.
        let waits: Double
        let phone: String
        let talk: String?
    }

    /// Asked twice under one id, the server says what it did, or goes on with it. Refused or lost by then, only an answer settles it.
    func ask(_ c: SiriCommand, talk: String?, within first: Double, again: Double) async -> Asked {
        let a = await once(c, talk: talk, within: first, of: first + again)
        guard case .lost = a, case .answered(let late) = await once(c, talk: talk, within: again, of: again) else { return a }
        return .answered(late)
    }

    func once(_ c: SiriCommand, talk: String?, within seconds: Double, of all: Double) async -> Asked {
        guard let url = URL(string: url), url.scheme?.hasPrefix("http") == true else { return .refused }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: seconds)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONEncoder().encode(Question(
            id: c.id, kind: c.kind, taskId: c.taskId, text: c.text, of: c.of, picked: c.picked, now: Date().ms, waits: all * 1000, phone: phone, talk: talk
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
}

extension SiriAnswer.Alarm {
    /// As the page sets one (@capacitor/local-notifications), under the same name, so whichever sets them next replaces
    /// them. The chimes are in the page's folder of the app, and iOS plays its own for one it does not find.
    var request: UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = UNNotificationSound(named: UNNotificationSoundName("public/\(sound)"))
        content.interruptionLevel = .timeSensitive
        if let thread { content.threadIdentifier = thread }
        if let action { content.categoryIdentifier = action }
        if let extra { content.userInfo["cap_extra"] = ["kind": extra.kind, "when": extra.when].merging(extra.of.map { ["of": $0] } ?? [:]) { $1 } }
        let after = max(1, at / 1000 - Date().timeIntervalSince1970)
        return UNNotificationRequest(identifier: String(id), content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: after, repeats: false))
    }
}

extension SiriAnswer.Ring {
    /// What the page would have set, had it done this.
    func set() async {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: clear.map(String.init))
        for alarm in alarms { try? await center.add(alarm.request) }
    }
}
