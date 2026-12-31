import DeviceActivity
import FamilyControls
import Foundation
import ManagedSettings
import Security
import UserNotifications

// The eye break's force mode on an iPhone (MAYOR-99): every 20 minutes by the clock, whatever is going on, the apps
// the person picked are covered for 20 seconds. iOS lets no app black out another or mute the phone, but Screen Time
// lets one shield apps, so that is what this does. In the app and in its three extensions, which share this file:
//
//   EyeForcePlugin.swift  the app: the permission, the picker, the switch
//   EyeMonitor.swift      iOS wakes it when a break is due, while the phone is in use; it covers and uncovers
//   EyeShield.swift       what the cover says
//   EyeShieldAction.swift Finish on the cover
//
// Only in the build `npm run ship:ios` makes for the founder's own iPhone (scripts/ios-force.mjs): Apple gives the
// entitlement for one's own devices to anyone, and for TestFlight only on request. What the four share is a few small
// things in a keychain group of theirs: an app group would have to be made by hand on Apple's site first, and xcodebuild
// makes none. Nothing leaves the phone, and which apps were picked iOS tells nobody, Mayorly included.

@available(iOS 16.0, *)
enum EyeForce {
    static let every: TimeInterval = 20 * 60
    static let rest: TimeInterval = 20
    /// iOS calls only while the phone is in use. Later than this, nobody was looking at it when the break was due.
    static let late: TimeInterval = 2 * 60

    // ---- what they share ----

    struct Setting: Codable {
        var on: Bool
        /// The breaks come at this minute of the hour, and 20 and 40 minutes after it: 0 to 19.
        var minute: Int
        /// A chime as a break is over, as Sound cues say.
        var sound: Bool
    }
    struct Cover: Codable {
        /// The break by the clock that was seen to last, whether it covered anything or came too late.
        var at: Date
        /// Until when it covers.
        var until: Date
        /// Finish was tapped too early: the cover says how long it still takes.
        var asked = false
    }

    private static func item(_ name: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "mayorly.force", kSecAttrAccount: name]
    }
    /// The group the app and its extensions share, `<team>.app.mayorly.force`. Nothing says which team signed this, but
    /// whatever is kept without a group goes to one that begins with it.
    private static let group: String? = {
        var probe = item("probe")
        probe[kSecReturnAttributes] = true
        var found: CFTypeRef?
        if SecItemCopyMatching(probe as CFDictionary, &found) != errSecSuccess {
            probe[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            guard SecItemAdd(probe as CFDictionary, &found) == errSecSuccess else { return nil }
        }
        let whole = (found as? [CFString: Any])?[kSecAttrAccessGroup] as? String
        return whole?.split(separator: ".").first.map { "\($0).app.mayorly.force" }
    }()
    /// They can reach what they share.
    static var works: Bool { group != nil }

    private static func read(_ name: String) -> Data? {
        guard let group else { return nil }
        var query = item(name)
        query[kSecAttrAccessGroup] = group
        query[kSecReturnData] = true
        var found: CFTypeRef?
        return SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess ? found as? Data : nil
    }
    private static func write(_ name: String, _ data: Data) {
        guard let group else { return }
        var query = item(name)
        query[kSecAttrAccessGroup] = group
        if SecItemUpdate(query as CFDictionary, [kSecValueData: data] as CFDictionary) == errSecItemNotFound {
            query[kSecValueData] = data
            // Also with the phone locked, once it has been unlocked after a start; never in a backup.
            query[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(query as CFDictionary, nil)
        }
    }
    private static func load<T: Decodable>(_ name: String, as: T.Type) -> T? {
        read(name).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }
    private static func save<T: Encodable>(_ name: String, _ value: T) {
        if let data = try? JSONEncoder().encode(value) { write(name, data) }
    }
    static var setting: Setting? {
        get { load("force", as: Setting.self) }
        set { if let newValue { save("force", newValue) } }
    }
    static var picked: FamilyActivitySelection {
        get { load("picked", as: FamilyActivitySelection.self) ?? FamilyActivitySelection() }
        set { save("picked", newValue) }
    }
    static var cover: Cover? {
        get { load("cover", as: Cover.self) }
        set { if let newValue { save("cover", newValue) } }
    }
    /// Mayorly is in front: its own black screen shows the break, and chimes.
    static var front: Bool {
        get { load("front", as: [Bool].self)?.first ?? false }
        set { save("front", [newValue]) }
    }
    /// What happened when, the last hundred lines or so: nobody can watch an extension at work. Mayorly opened puts them in
    /// its Library folder as force.log, where a Mac can read them (`xcrun devicectl device copy from`).
    static func note(_ what: String) {
        write("log", Data((notes + "\(ISO8601DateFormatter().string(from: Date())) \(what)\n").suffix(8_000).utf8))
    }
    static var notes: String { read("log").map { String(decoding: $0, as: UTF8.self) } ?? "" }

    // ---- the clock ----

    /// The break by the clock at this moment or before it.
    static func breakBefore(_ now: Date, minute: Int) -> Date {
        let calendar = Calendar.current
        let full = calendar.dateInterval(of: .minute, for: now)?.start ?? now
        let since = ((calendar.component(.minute, from: now) - minute) % 20 + 20) % 20
        return full.addingTimeInterval(-60 * Double(since))
    }

    /// iOS keeps 20 activities for an app and calls the monitor as each begins, but only while the phone is in use, and
    /// now and then not at all. So the same breaks come three ways, and whichever is first does it (`come`):
    /// each by its minute of the hour, for good; the next five by hour and minute, topped up at every break; and eight
    /// stretches of three hours that cover the day, the first use in each of which tops up what a night let run out.
    private static func wanted(_ minute: Int, _ now: Date) -> [String: DeviceActivitySchedule] {
        var all: [String: DeviceActivitySchedule] = [:]
        for m in [minute, minute + 20, minute + 40] {
            // Fifteen minutes is the least iOS takes.
            all["hourly-\(m)"] = DeviceActivitySchedule(intervalStart: DateComponents(minute: m), intervalEnd: DateComponents(minute: (m + 16) % 60), repeats: true)
        }
        let last = breakBefore(now, minute: minute)
        // Five and no more: with the four breaks of the last hour, which are still open, that is all twenty iOS keeps.
        for i in 1...5 {
            let at = Calendar.current.dateComponents([.hour, .minute], from: last.addingTimeInterval(every * Double(i)))
            let end = Calendar.current.dateComponents([.hour, .minute], from: last.addingTimeInterval(every * Double(i) + 3600))
            all[nextName(at)] = DeviceActivitySchedule(intervalStart: at, intervalEnd: end, repeats: false)
        }
        for h in stride(from: 0, to: 24, by: 3) {
            all["day-\(h)"] = DeviceActivitySchedule(intervalStart: DateComponents(hour: h, minute: 0), intervalEnd: DateComponents(hour: h + 2, minute: 59), repeats: true)
        }
        return all
    }
    private static func nextName(_ at: DateComponents) -> String { String(format: "next-%02d%02d", at.hour ?? 0, at.minute ?? 0) }

    /// Everything that wakes the monitor, topped up. What is there already stays: begun again it would come again.
    static func watch(_ now: Date = Date()) {
        guard let setting, setting.on else { return stop() }
        let center = DeviceActivityCenter()
        let have = Set(center.activities.map(\.rawValue))
        let want = wanted(setting.minute, now)
        // The breaks of the last hour are still open, this one among them; an older one iOS kept is in the way of tomorrow's.
        let last = breakBefore(now, minute: setting.minute)
        let open = Set((0...3).map { nextName(Calendar.current.dateComponents([.hour, .minute], from: last.addingTimeInterval(-every * Double($0)))) })
        let gone = have.filter { want[$0] == nil && !open.contains($0) }
        if !gone.isEmpty { center.stopMonitoring(gone.map { DeviceActivityName($0) }) }
        for (name, schedule) in want where !have.contains(name) {
            do {
                try center.startMonitoring(DeviceActivityName(name), during: schedule)
            } catch {
                note("cannot watch \(name): \(error)")
            }
        }
    }

    /// Off: nothing wakes it any more, and nothing stays covered.
    static func stop() {
        DeviceActivityCenter().stopMonitoring()
        uncover()
    }

    // ---- the cover ----

    private static let store = ManagedSettingsStore(named: ManagedSettingsStore.Name("eyes"))

    /// Something says that a break is due. Returns until when it covers, or nil: seen to already, too late, or off.
    static func come(_ name: String) -> Date? {
        guard let setting, setting.on else {
            stop()
            return nil
        }
        let now = Date()
        let at = breakBefore(now, minute: setting.minute)
        if let cover, cover.at >= at, cover.at <= now { return nil }
        let after = now.timeIntervalSince(at)
        guard after < late else {
            cover = Cover(at: at, until: at)
            note("\(name): \(Int(after)) s after a break, so nobody was here for it")
            return nil
        }
        let until = now.addingTimeInterval(rest)
        cover = Cover(at: at, until: until)
        let apps = picked
        store.shield.applications = apps.applicationTokens.isEmpty ? nil : apps.applicationTokens
        store.shield.applicationCategories = apps.categoryTokens.isEmpty ? nil : .specific(apps.categoryTokens)
        store.shield.webDomains = apps.webDomainTokens.isEmpty ? nil : apps.webDomainTokens
        store.shield.webDomainCategories = apps.categoryTokens.isEmpty ? nil : .specific(apps.categoryTokens)
        note("\(name): covered, \(Int(after)) s after the minute")
        if setting.sound, !front { chime() }
        return until
    }

    static func uncover() {
        store.shield.applications = nil
        store.shield.applicationCategories = nil
        store.shield.webDomains = nil
        store.shield.webDomainCategories = nil
    }
    /// How long the cover still stands; 0 when it has had its time.
    static var left: TimeInterval { max(0, cover?.until.timeIntervalSinceNow ?? 0) }
    /// Whatever went wrong before, nothing stays covered past its 20 seconds.
    static func uncoverIfOver() {
        if left <= 0 { uncover() }
    }

    /// The eyes look away, so a chime says when the 20 seconds are over, as on a computer.
    private static func chime() {
        let say = UNMutableNotificationContent()
        say.title = "Eye break over"
        say.body = "Your eyes have had their 20 seconds."
        say.sound = UNNotificationSound(named: UNNotificationSoundName("eyes-back.wav"))
        say.interruptionLevel = .timeSensitive
        say.threadIdentifier = "eyes"
        let request = UNNotificationRequest(identifier: "eyes-over", content: say, trigger: UNTimeIntervalNotificationTrigger(timeInterval: rest, repeats: false))
        UNUserNotificationCenter.current().add(request)
    }
}
