import Capacitor
import Contacts
import UIKit

// Birthdays from the iPhone's Contacts, for the calendar (MAYOR-58): the name on each card and its
// birthday, nothing else on it, and never the year of birth. Google contacts come too, when they
// sync to the iPhone. The Mac reads its Contacts the same way (src/main/contacts.swift); the page
// decides when to ask and what to keep (src/phone/birthdays.ts).
//
//   status        {status}, never asks
//   read          {status, people: [{name, month, day}, ...]} once Mayorly may read, else {status}; never asks
//   ask           asks iOS if it never answered, then the same as read
//   openSettings  Mayorly's page in the Settings app, where Contacts are turned back on
//
// status is notDetermined, restricted, denied, authorized, limited (iOS 18: the contacts the person
// chose to share) or unknown, as the Mac says it. A birthday kept in another calendar (a lunar one)
// comes as the days it falls on from last year to the year after next:
// {"name":"...","dates":["2026-09-25",...]}. A failed reading is {status, error}.

@objc(BirthdaysPlugin)
public class BirthdaysPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "BirthdaysPlugin"
    public let jsName = "Birthdays"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise)
    ]
    /// The store iOS's question goes through, kept until it is answered.
    private let store = CNContactStore()

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(["status": Self.name(CNContactStore.authorizationStatus(for: .contacts))])
    }

    @objc func read(_ call: CAPPluginCall) {
        Self.readSoon(call)
    }

    @objc func ask(_ call: CAPPluginCall) {
        guard CNContactStore.authorizationStatus(for: .contacts) == .notDetermined else {
            Self.readSoon(call)
            return
        }
        // The answer may take the person a while; the reading follows it.
        store.requestAccess(for: .contacts) { _, _ in Self.readSoon(call) }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else {
                call.reject("Could not open Settings")
                return
            }
            UIApplication.shared.open(url, options: [:]) { opened in call.resolve(["opened": opened]) }
        }
    }

    /// Read off the bridge's queue and the main thread: a large address book takes a moment.
    private static func readSoon(_ call: CAPPluginCall) {
        DispatchQueue.global(qos: .utility).async { call.resolve(reading()) }
    }

    /// iOS's answer for Mayorly and, once it may read them, the birthdays.
    private static func reading() -> [String: Any] {
        let status = CNContactStore.authorizationStatus(for: .contacts)
        guard readable(status) else { return ["status": name(status)] }
        do {
            return ["status": name(status), "people": try readBirthdays(CNContactStore())]
        } catch {
            return ["status": name(status), "error": error.localizedDescription]
        }
    }

    /// iOS's answer in the words the Mac's reader uses. Matching `.limited` needs no availability
    /// check (iOS 18 is the first to give it); comparing with it does, as in `readable`.
    static func name(_ s: CNAuthorizationStatus) -> String {
        switch s {
        case .notDetermined: return "notDetermined"
        case .restricted: return "restricted"
        case .denied: return "denied"
        case .authorized: return "authorized"
        case .limited: return "limited"
        @unknown default: return "unknown"
        }
    }

    /// Mayorly may read: all of Contacts, or the contacts the person shared (iOS 18's limited access).
    static func readable(_ s: CNAuthorizationStatus) -> Bool {
        if s == .authorized { return true }
        if #available(iOS 18, *) { return s == .limited }
        return false
    }

    private static let utc = TimeZone(identifier: "UTC")!

    /// The days a birthday kept in another calendar falls on between two days: a 30th in a year whose
    /// month has 29 days falls on the 29th, and a leap month's birthday on its ordinary month.
    static func otherDays(_ b: DateComponents, from: Date, to: Date) -> [Date] {
        guard var cal = b.calendar, let m = b.month, let d = b.day, (1...31).contains(d) else { return [] }
        cal.timeZone = utc
        var out = daysIn(cal, month: m, day: d, from: from, to: to)
        // Foundation's Hebrew calendar numbers Adar I as month 6, which only a leap year has, and never
        // marks it a leap month: in a common year a birthday in Adar I is kept in Adar, month 7.
        if cal.identifier == .hebrew && m == 6 {
            let common = { (y: Int) -> Bool in
                guard let first = cal.date(from: DateComponents(year: y, month: 6, day: 1)) else { return false }
                return cal.component(.month, from: first) != 6
            }
            out = (out + daysIn(cal, month: 7, day: d, from: from, to: to).filter { common(cal.component(.year, from: $0)) }).sorted()
        }
        return Array(out.prefix(8))
    }

    /// The days of one month and day of `cal` between two days, a 30th on the 29th of a short month.
    static func daysIn(_ cal: Calendar, month m: Int, day d: Int, from: Date, to: Date) -> [Date] {
        var want = DateComponents(month: m, day: min(d, 29))
        want.isLeapMonth = false
        var out: [Date] = []
        var at = from.addingTimeInterval(-1)
        while out.count < 8, let next = cal.nextDate(after: at, matching: want, matchingPolicy: .strict), next <= to {
            var day = next
            var k = min(d, 29)
            while k < d, let later = cal.date(byAdding: .day, value: 1, to: day), cal.component(.month, from: later) == m,
                  cal.component(.day, from: later) == k + 1, cal.dateComponents([.month], from: later).isLeapMonth != true {
                day = later
                k += 1
            }
            out.append(day)
            at = next
        }
        return out
    }

    /// Every card with a birthday: its name as Contacts shows it, and the day. Only names and birthdays are asked for.
    static func readBirthdays(_ store: CNContactStore) throws -> [[String: Any]] {
        let keys: [CNKeyDescriptor] = [
            CNContactFormatter.descriptorForRequiredKeys(for: .fullName),
            CNContactBirthdayKey as CNKeyDescriptor,
            CNContactNonGregorianBirthdayKey as CNKeyDescriptor,
        ]
        let request = CNContactFetchRequest(keysToFetch: keys)
        request.unifyResults = true
        var g = Calendar(identifier: .gregorian)
        g.timeZone = utc
        let year = g.component(.year, from: Date())
        let from = g.date(from: DateComponents(year: year - 1, month: 1, day: 1))!
        let to = g.date(from: DateComponents(year: year + 2, month: 12, day: 31))!
        let f = DateFormatter()
        f.calendar = g
        f.timeZone = utc
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        var out: [[String: Any]] = []
        try store.enumerateContacts(with: request) { c, stop in
            guard let name = CNContactFormatter.string(from: c, style: .fullName)?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty else { return }
            // A card may keep both: each is a day the person keeps.
            if let day = c.birthday, let m = day.month, let d = day.day, day.calendar == nil || day.calendar?.identifier == .gregorian {
                out.append(["name": String(name.prefix(80)), "month": m, "day": d])
            }
            if let other = c.nonGregorianBirthday {
                let days = otherDays(other, from: from, to: to).map { f.string(from: $0) }
                if !days.isEmpty { out.append(["name": String(name.prefix(80)), "dates": days]) }
            }
            if out.count >= 5000 { stop.pointee = true }
        }
        return out
    }
}
