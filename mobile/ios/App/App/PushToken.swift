import ActivityKit
import CryptoKit
import Foundation
import UIKit

// Where the server reaches this phone, so that it can say when something has changed (server/src/pocket.ts): the token
// iOS gives the app, and the one of the desk on the lock screen, which the server changes directly. A push to the app has
// no words in it and shows nothing, so nobody is asked whether it may come. Without a key for Apple's service on the
// server, or in a build that may not have pushes, none of this does anything, and iOS lets the app look by itself now and
// then (Refresh.swift).

@available(iOS 17.0, *)
actor PushToken {
    static let shared = PushToken()
    /// What the server was told last, in the keychain, for its sign-in: it is told again as that ends.
    private static let kept = "pocket"
    private static let writerKey = "pocket.writer"

    private struct Told: Codable {
        let url: String
        let bearer: String
        let device: String
        /// A mark of all that was said, and the day: said again once a day, for a server that forgot.
        let what: String
        let day: Int
    }
    private struct Phone: Encodable {
        let token: String
        let live: String?
        let built: Bool
        let writer: String?
        let phone: String
    }

    private var token: String?
    private var live: (id: String, token: String)?
    private var watched: Set<String> = []
    private var telling = false
    private var more = false
    private var soon: Task<Void, Never>?

    @MainActor static func start() {
        UIApplication.shared.registerForRemoteNotifications()
        Task { await shared.watch() }
    }

    func heard(_ data: Data) {
        token = data.hex
        tellSoon()
    }

    /// The name the page writes the account under: what it wrote itself is no news to this phone.
    func writes(as name: String?) {
        if let name { UserDefaults.standard.set(name, forKey: Self.writerKey) }
        tellSoon()
    }

    // MARK: The lock screen's own

    private func watch() async {
        for a in Activity<DeskAttributes>.activities { follow(a) }
        for await a in Activity<DeskAttributes>.activityUpdates { follow(a) }
    }

    private func follow(_ a: Activity<DeskAttributes>) {
        guard watched.insert(a.id).inserted else { return }
        if let data = a.pushToken { lives(a.id, data.hex) }
        Task {
            for await data in a.pushTokenUpdates { lives(a.id, data.hex) }
        }
        Task {
            for await state in a.activityStateUpdates where state == .ended || state == .dismissed { break }
            lives(a.id, nil)
        }
    }

    private func lives(_ id: String, _ token: String?) {
        if let token {
            guard live?.token != token else { return }
            live = (id, token)
        } else {
            guard live?.id == id else { return }
            live = nil
        }
        tellSoon()
    }

    // MARK: Telling the server

    /// Several of these come at once.
    private func tellSoon() {
        soon?.cancel()
        soon = Task {
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { await tell() }
        }
    }

    /// Whatever the server does not know yet; and of a sign-in that is over, that this phone is not to be told any more.
    func tell() async {
        guard !telling else { more = true; return }
        telling = true
        repeat {
            more = false
            await tellNow()
        } while more
        telling = false
    }

    private func tellNow() async {
        let server = SiriDesk.reach()
        let was = Kept.json(Told.self, Self.kept)
        if let was, was.bearer != server?.token {
            let gone = await SiriServer(url: was.url, phone: "", token: was.bearer).call("DELETE", "pocket/phone/\(was.device)", nil, within: 10)
            // Nobody could be reached: tried again the next time, before anything else is said.
            guard let gone, gone.status < 500 else { return }
            try? Kept.remove(Self.kept)
        }
        guard let server, let token, let device = Self.device(server.phone) else { return }
        let said = Phone(token: token, live: live?.token, built: Self.built, writer: UserDefaults.standard.string(forKey: Self.writerKey), phone: server.phone)
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        guard let body = try? encoder.encode(said) else { return }
        let told = Told(url: server.url, bearer: server.token, device: device, what: Data(SHA256.hash(data: body)).hex, day: Int(Date().timeIntervalSince1970 / 86_400))
        if let was, was.bearer == told.bearer, was.what == told.what, was.day == told.day { return }
        guard let answer = await server.call("PUT", "pocket/phone", body, within: 10), answer.status == 200, let data = try? JSONEncoder().encode(told) else { return }
        try? Kept.write(Self.kept, data)
    }

    private static func device(_ phone: String) -> String? {
        struct Id: Decodable { let id: String }
        return (try? JSONDecoder().decode(Id.self, from: Data(phone.utf8)))?.id
    }

    /// Put on by Xcode (ship:ios) and not by TestFlight or the App Store: Apple has a push service of its own for those. The
    /// profile the app was signed with says so, and what the stores give out has none in it.
    private static let built: Bool = {
        guard let at = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"), let data = try? Data(contentsOf: at) else { return false }
        return String(decoding: data, as: UTF8.self).range(of: "<key>aps-environment</key>\\s*<string>development</string>", options: .regularExpression) != nil
    }()
}

private extension Data {
    var hex: String { map { String(format: "%02x", $0) }.joined() }
}
