import BackgroundTasks
import Foundation
import UIKit
import WidgetKit

// The account as it is by now, on a phone whose Mayorly is closed: what will ring, what the lock screen and the widgets
// have on them, the names Siri knows and the tasks in the phone's search. No page runs then, so the server works it out as
// this phone (server/src/pocket.ts) and it is set here, as after a word to Siri (SiriDesk.swift). Nothing is told to the
// account, and nothing is done there.
//
// It is asked for when iOS lets the app run a moment by itself, a few times a day or an hour as it sees fit, and at once
// when the server says that something has changed (PushToken.swift). Whatever goes wrong leaves what was set as it is:
// nobody asked for this, so nobody is told.

@available(iOS 17.0, *)
enum Refresh {
    /// In Info.plist too, or iOS would not know of it.
    static let task = "app.mayorly.refresh"
    /// For the page: the account's revision by which something was set here since it looked last.
    private static let setKey = "pocket.set"
    /// iOS gives half a minute in all.
    private static let within = 15.0
    /// Not before. When it is, iOS decides.
    private static let every = 15.0 * 60

    /// As the app starts, whether somebody opened it or iOS did.
    @MainActor static func start() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: .main) { run in
            again()
            let look = Task { run.setTaskCompleted(success: await now()) }
            run.expirationHandler = { look.cancel() }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { left() }
        }
        PushToken.start()
    }

    /// The page writes down what it knows as Mayorly leaves the front, so this waits for that.
    @MainActor private static func left() {
        again()
        let run = UIApplication.shared.beginBackgroundTask()
        Task {
            try? await Task.sleep(for: .seconds(3))
            if #available(iOS 18.0, *) { ControlCenter.shared.reloadAllControls() }
            await PushToken.shared.tell()
            UIApplication.shared.endBackgroundTask(run)
        }
    }

    private static func again() {
        let next = BGAppRefreshTaskRequest(identifier: task)
        next.earliestBeginDate = Date().addingTimeInterval(every)
        // Turned off in Settings, or in a simulator: then there is none.
        try? BGTaskScheduler.shared.submit(next)
    }

    /// The server says there is something new.
    static func pushed() async -> UIBackgroundFetchResult { await now() ? .newData : .failed }

    /// With Mayorly in front its page sets all of this, from the account it asks for now. True: what is set is as it should be.
    private static func now() async -> Bool {
        if await SiriDesk.inFront() {
            NotificationCenter.default.post(name: SiriDesk.moved, object: nil)
            return true
        }
        return await SiriDesk.shared.catchUp(within: within)
    }

    static func hasSet(_ revision: Int) { UserDefaults.standard.set(revision, forKey: setKey) }
    /// Nil: nothing was. From now on it is known.
    static func wasSet() -> Int? {
        defer { UserDefaults.standard.removeObject(forKey: setKey) }
        return UserDefaults.standard.object(forKey: setKey) as? Int
    }
}

/// What the server says of this phone (Outside in server/src/pocket.ts).
struct Outside: Decodable, Sendable {
    let revision: Int
    let ring: SiriAnswer.Ring
    let glance: DeskShown?
    let widgets: WidgetFile
    let tasks: [SiriTask]
    let found: [FoundTask]
}

@available(iOS 17.0, *)
extension SiriDesk {
    /// False: nobody could be reached, nobody is signed in, or the phone knows better: something was done on it that the
    /// account has not heard of. In turn with the commands, so that the one that is asked last is the one that counts.
    func catchUp(within seconds: Double) async -> Bool {
        await turn()
        defer { over() }
        guard let server = Self.reach() else { return false }
        await AlarmAnswer.tell(server)
        guard let now = await server.outside(within: seconds), !Task.isCancelled else { return false }
        // Opened meanwhile: the page is at it.
        if await Self.inFront() { return true }
        Refresh.hasSet(now.revision)
        await now.ring.setHere()
        if WidgetFile.read() != now.widgets, let data = try? JSONEncoder().encode(now.widgets), (try? Kept.put(Kept.widgets, data)) == true { Self.drawAnew() }
        // iOS lets one be put up from here for nobody but Siri, so this changes the one that is there, or takes it away.
        if let glance = now.glance {
            if DeskActivity.shown != nil { _ = try? await DeskActivity.show(DeskAttributes.ContentState(glance)) }
        } else {
            await DeskActivity.end()
        }
        Self.name(now.tasks)
        await Found.shared.set(now.found)
        NotificationCenter.default.post(name: Self.moved, object: nil)
        return true
    }
}

extension SiriServer {
    /// A call beside Siri's, with the same sign-in: the answer's status and what is in it. Nil: nobody answered.
    func call(_ method: String, _ path: String, _ body: Data?, within seconds: Double) async -> (status: Int, data: Data)? {
        guard let url = URL(string: url)?.deletingLastPathComponent().appendingPathComponent(path), url.scheme?.hasPrefix("http") == true else { return nil }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: seconds)
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        let settings = URLSessionConfiguration.ephemeral
        settings.waitsForConnectivity = false
        settings.timeoutIntervalForResource = seconds
        let session = URLSession(configuration: settings)
        defer { session.finishTasksAndInvalidate() }
        guard let (data, response) = try? await session.data(for: request), let status = (response as? HTTPURLResponse)?.statusCode else { return nil }
        return (status, data)
    }

    fileprivate func outside(within seconds: Double) async -> Outside? {
        struct Question: Encodable { let phone: String; let now: Double }
        guard let body = try? JSONEncoder().encode(Question(phone: phone, now: Date().ms)), let answer = await call("POST", "pocket", body, within: seconds), answer.status == 200 else { return nil }
        return try? JSONDecoder().decode(Outside.self, from: answer.data)
    }
}
