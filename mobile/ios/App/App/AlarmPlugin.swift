import ActivityKit
import AlarmKit
import AppIntents
import Capacitor
import Foundation
import SwiftUI

// A task's alarm (iOS 26, AlarmKit): it rings through silent mode and a Focus, on the lock screen and in the Dynamic
// Island, until it is stopped. Which there are to be is worked out from the account, by the page (src/phone/alarmkit.ts)
// or by the server for a phone that is closed (Ring in SiriServer.swift), and iOS's own list is made that one here.
//
//   state     {state}: none before iOS 26, unasked, refused or allowed
//   ask       {state}: iOS's question, only ever as somebody turns an alarm on
//   set       {alarms: [{id, title, body, at, of, kind, when}]} -> {state}: these and no others
//   answers   {answers: [{of, at, text}]}: what was pressed that the account has not heard of, each once

@objc(AlarmPlugin)
public class AlarmPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AlarmPlugin"
    public let jsName = "Alarms"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "state", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "answers", returnType: CAPPluginReturnPromise)
    ]

    private static var leave: String {
        guard #available(iOS 26.0, *) else { return "none" }
        switch AlarmManager.shared.authorizationState {
        case .authorized: return "allowed"
        case .denied: return "refused"
        default: return "unasked"
        }
    }

    @objc func state(_ call: CAPPluginCall) { call.resolve(["state": Self.leave]) }

    @objc func ask(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else { return call.resolve(["state": Self.leave]) }
        Task {
            // Answered before, iOS says the same again and shows nothing.
            _ = try? await AlarmManager.shared.requestAuthorization()
            call.resolve(["state": Self.leave])
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let all = call.getArray("alarms"), JSONSerialization.isValidJSONObject(all), let data = try? JSONSerialization.data(withJSONObject: all),
              let alarms = try? JSONDecoder().decode([SiriAnswer.Loud].self, from: data) else { return call.reject("alarms could not be read") }
        Task {
            if #available(iOS 26.0, *) {
                await AlarmList.shared.set(alarms)
                await SiriAnswer.Loud.ordinary(Self.leave == "allowed" ? alarms : [])
            }
            call.resolve(["state": Self.leave])
        }
    }

    @objc func answers(_ call: CAPPluginCall) {
        let all = AlarmAnswer.all()
        AlarmAnswer.keep([])
        call.resolve(["answers": all.map { ["of": $0.of, "at": $0.at, "text": $0.text] }])
    }
}

/// One of the two buttons was pressed, until the account knows. With no server in reach the page tells it, or the next look at the account does.
struct AlarmAnswer: Codable, Sendable {
    /// The command's at the server: asked twice under one id, it does it once.
    var id = UUID().uuidString
    /// The task.
    let of: String
    let at: Double
    /// As `ring` in src/shared/siri.ts has it: the moment it rings again, else it was only heard.
    let text: String

    var command: SiriCommand { SiriCommand(id: id, kind: .ring, taskId: of, text: text) }

    private static let key = "alarm.answers"
    static func all() -> [AlarmAnswer] {
        UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode([AlarmAnswer].self, from: $0) } ?? []
    }
    static func keep(_ all: [AlarmAnswer]) {
        // Nobody answers more of them while no server is in reach.
        UserDefaults.standard.set(try? JSONEncoder().encode(Array(all.suffix(20))), forKey: key)
    }

    /// Before the account is asked how it is: it is to know of these, or an alarm that was put off would be taken away.
    static func tell(_ server: SiriServer) async {
        for one in all() {
            guard case .answered = await server.once(one.command, talk: nil, within: 5, of: 5) else { return }
            keep(all().filter { $0.id != one.id })
        }
    }
}

/// AlarmKit wants to know what an alarm is about, for a countdown on the lock screen. There is none.
@available(iOS 26.0, *)
struct AlarmAbout: AlarmMetadata {}

@available(iOS 26.0, *)
actor AlarmList {
    static let shared = AlarmList()
    /// One at a time, in turn: two that ran into each other would each take away what the other has just set.
    private var last: Task<Void, Never>?

    func set(_ wanted: [SiriAnswer.Loud]) async {
        let before = last
        let mine = Task {
            await before?.value
            await Self.make(wanted)
        }
        last = mine
        await mine.value
    }

    /// An alarm there already stays as it is, one that rings right now above all.
    private static func make(_ wanted: [SiriAnswer.Loud]) async {
        let manager = AlarmManager.shared
        guard manager.authorizationState == .authorized else { return note([]) }
        let there = (try? manager.alarms) ?? []
        let ids = Set(wanted.compactMap { UUID(uuidString: $0.id) })
        for one in there where one.state == .scheduled && !ids.contains(one.id) { try? manager.cancel(id: one.id) }
        var taken = Set(there.map(\.id)).intersection(ids)
        for one in wanted {
            guard let id = UUID(uuidString: one.id), !taken.contains(id) else { continue }
            if await schedule(id, title: one.title, of: one.of, at: one.at) { taken.insert(id) }
        }
        note(wanted.filter { UUID(uuidString: $0.id).map(taken.contains) == true }.map(\.id))
    }

    /// For the share sheet too, which sets an ordinary notification for what is not among them.
    private static func note(_ ids: [String]) {
        guard let data = try? JSONEncoder().encode(ids) else { return }
        _ = try? Kept.put(Kept.alarms, data)
    }

    /// False: iOS would not take it.
    @discardableResult
    static func schedule(_ id: UUID, title: String, of: String, at: Double) async -> Bool {
        let name = LocalizedStringResource(stringLiteral: title)
        let later = AlarmButton(text: "In 10 minutes", textColor: .white, systemImageName: "clock.arrow.circlepath")
        let alert: AlarmPresentation.Alert
        if #available(iOS 26.1, *) {
            alert = .init(title: name, secondaryButton: later, secondaryButtonBehavior: .custom)
        } else {
            alert = .init(title: name, stopButton: AlarmButton(text: "Stop", textColor: .white, systemImageName: "stop.fill"), secondaryButton: later, secondaryButtonBehavior: .custom)
        }
        let about = AlarmAttributes<AlarmAbout>(presentation: AlarmPresentation(alert: alert), tintColor: Color(red: 0.86, green: 0.27, blue: 0.2))
        do {
            _ = try await AlarmManager.shared.schedule(id: id, configuration: .alarm(
                schedule: .fixed(Date(timeIntervalSince1970: at / 1000)),
                attributes: about,
                stopIntent: AlarmButtonIntent(id, of: of, named: title, again: false),
                secondaryIntent: AlarmButtonIntent(id, of: of, named: title, again: true)
            ))
            return true
        } catch {
            // Never the title.
            NSLog("[alarm] iOS would not take one: %@", "\(error)")
            return false
        }
    }
}

/// Stop, and In 10 minutes. iOS runs either in the app, with Mayorly closed and the phone locked too.
@available(iOS 26.0, *)
struct AlarmButtonIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Alarm Button"
    static let isDiscoverable = false
    static var supportedModes: IntentModes { .background }

    @Parameter(title: "Alarm") var alarm: String
    /// The task, and what it is called.
    @Parameter(title: "Of") var of: String
    @Parameter(title: "Named") var named: String
    @Parameter(title: "Again") var again: Bool

    init() {}
    init(_ id: UUID, of: String, named: String, again: Bool) {
        alarm = id.uuidString
        self.of = of
        self.named = named
        self.again = again
    }

    func perform() async throws -> some IntentResult {
        if let id = UUID(uuidString: alarm) { try? AlarmManager.shared.stop(id: id) }
        let now = Date().ms
        // As the other reminders' button has it (LATER_MS in src/shared/siri.ts).
        let next = now + 10 * 60_000
        let answer = AlarmAnswer(of: of, at: now, text: again ? String(Int64(next)) : "heard")
        // Set here and kept first: whoever can be reached, it rings again. The account's own takes its place once it has heard.
        AlarmAnswer.keep(AlarmAnswer.all() + [answer])
        if again { await AlarmList.schedule(UUID(), title: named, of: of, at: next) }
        // The page where Mayorly is in front, else the server; nothing opens for it.
        let told = await SiriDesk.shared.carry(answer.command) { false }
        if told.lost != true { AlarmAnswer.keep(AlarmAnswer.all().filter { $0.id != answer.id }) }
        return .result()
    }
}

@available(iOS 17.0, *)
extension SiriAnswer.Ring {
    /// All that rings on this phone, by the app itself, which may set alarms and places too. `told`: the command this came
    /// of. An answer to an alarm that the account has not heard of leaves iOS's alarms as they are.
    func setHere(after told: String? = nil) async {
        if #available(iOS 26.0, *), let loud, AlarmAnswer.all().allSatisfy({ $0.id == told }) { await AlarmList.shared.set(loud) }
        if let places { await PlaceList.set(places) }
        await set()
    }
}
