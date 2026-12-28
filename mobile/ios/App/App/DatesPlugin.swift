import Capacitor
import CoreLocation
import EventKit
import UIKit

// The calendars and the reminders the iPhone has (iCloud, Google, Exchange, on the iPhone), read through EventKit. It only
// reads: nothing is ever saved, changed or removed with the store, and there is no call in here that could. Of an event it
// reads the title, when it is, whether it takes time, whether it was cancelled and whether the person themselves said no to
// it; never its notes, its place or who else comes. The Mac reads its own the same way (src/main/dates.swift, where the
// lines are written out); when to ask and what to keep is the page's (src/phone/dates.ts).
//
//   status        {status}, never asks
//   ask           asks iOS for the calendars if it never answered, then {status}
//   calendars     {status, calendars: [...]} once Mayorly may read, else {status}; never asks
//   read          {from, to, ids} gives {status, events: [...]}; never asks
//   reminders     asks iOS for Reminders if it never answered, then {status, reminders: [...]}
//   openSettings  Mayorly's page in the Settings app, where both are turned back on
//
// "changed" is told as anything in the calendars changes, whoever changed it, once Mayorly may read them.

@objc(DatesPlugin)
public class DatesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DatesPlugin"
    public let jsName = "Dates"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "calendars", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reminders", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise)
    ]
    /// The store iOS's questions go through, and that hears of changes; kept for as long as the app runs.
    private let store = EKEventStore()

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(changed), name: .EKEventStoreChanged, object: store)
    }

    @objc private func changed() {
        if Self.readable(.event) { notifyListeners("changed", data: [:]) }
    }

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(["status": Self.name(.event)])
    }

    @objc func ask(_ call: CAPPluginCall) {
        ask(.event) { call.resolve(["status": Self.name(.event)]) }
    }

    @objc func calendars(_ call: CAPPluginCall) {
        guard Self.readable(.event) else { return call.resolve(["status": Self.name(.event)]) }
        DispatchQueue.global(qos: .utility).async { call.resolve(["status": "authorized", "calendars": Self.listed(EKEventStore())]) }
    }

    /// Read off the bridge's queue and the main thread: a year of meetings takes a moment.
    @objc func read(_ call: CAPPluginCall) {
        guard Self.readable(.event) else { return call.resolve(["status": Self.name(.event)]) }
        guard let from = call.getDouble("from"), let to = call.getDouble("to") else { return call.resolve(["status": "authorized", "error": "No time to look at"]) }
        let ids = Set((call.getArray("ids") ?? []).compactMap { $0 as? String })
        DispatchQueue.global(qos: .utility).async {
            call.resolve(["status": "authorized", "events": Self.events(EKEventStore(), ids, Date(timeIntervalSince1970: from / 1000), Date(timeIntervalSince1970: to / 1000))])
        }
    }

    /// The open reminders of every list, once. EventKit has no word of which stands under which, nor of flags and tags.
    @objc func reminders(_ call: CAPPluginCall) {
        ask(.reminder) {
            guard Self.readable(.reminder) else { return call.resolve(["status": Self.name(.reminder)]) }
            // A store made before the yes knows nothing of them.
            let fresh = EKEventStore()
            fresh.fetchReminders(matching: fresh.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: nil)) { all in
                // Holds the store until it has answered.
                _ = fresh
                call.resolve(["status": "authorized", "reminders": (all ?? []).map(Self.said)])
            }
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else { return call.reject("Could not open Settings") }
            UIApplication.shared.open(url, options: [:]) { opened in call.resolve(["opened": opened]) }
        }
    }

    /// Puts iOS's question if it was never answered, and goes on once it is.
    private func ask(_ type: EKEntityType, then: @escaping () -> Void) {
        guard EKEventStore.authorizationStatus(for: type) == .notDetermined else { return then() }
        let done: (Bool, Error?) -> Void = { _, _ in then() }
        if #available(iOS 17.0, *) {
            if type == .event { store.requestFullAccessToEvents(completion: done) } else { store.requestFullAccessToReminders(completion: done) }
        } else {
            store.requestAccess(to: type, completion: done)
        }
    }

    /// iOS's answer in the words the Mac's reader uses, by number: 3 is all of it, 4 only to add (iOS 17).
    private static func name(_ type: EKEntityType) -> String {
        switch EKEventStore.authorizationStatus(for: type).rawValue {
        case 0: return "notDetermined"
        case 1: return "restricted"
        case 2: return "denied"
        case 3: return "authorized"
        case 4: return "writeOnly"
        default: return "unknown"
        }
    }

    private static func readable(_ type: EKEntityType) -> Bool { EKEventStore.authorizationStatus(for: type).rawValue == 3 }

    // From here on as in src/main/dates.swift.

    private static func ms(_ d: Date) -> Double { (d.timeIntervalSince1970 * 1000).rounded() }
    private static func pad(_ n: Int) -> String { n < 10 ? "0\(n)" : "\(n)" }

    private static func day(_ d: Date) -> String {
        var here = Calendar(identifier: .gregorian)
        here.timeZone = TimeZone.current
        let c = here.dateComponents([.year, .month, .day], from: d)
        return "\(c.year ?? 0)-\(pad(c.month ?? 1))-\(pad(c.day ?? 1))"
    }

    private static func hex(_ color: CGColor?) -> String? {
        guard let color, let space = CGColorSpace(name: CGColorSpace.sRGB), let c = color.converted(to: space, intent: .defaultIntent, options: nil)?.components, c.count >= 3 else { return nil }
        return "#" + c.prefix(3).map { String(format: "%02x", Int((min(1, max(0, $0)) * 255).rounded())) }.joined()
    }

    private static func kind(_ t: EKCalendarType) -> String {
        switch t.rawValue {
        case 0: return "local"
        case 1: return "caldav"
        case 2: return "exchange"
        case 3: return "subscription"
        case 4: return "birthday"
        default: return "other"
        }
    }

    private static func listed(_ store: EKEventStore) -> [[String: Any]] {
        store.calendars(for: .event).map { c in
            let source: EKSource? = c.source
            var out: [String: Any] = [
                "id": c.calendarIdentifier, "title": c.title, "account": source?.title ?? "", "kind": kind(c.type), "writable": c.allowsContentModifications, "subscribed": c.isSubscribed,
            ]
            if let color = hex(c.cgColor) { out["color"] = color }
            return out
        }
    }

    /// What is on these calendars between two moments, each time of a series by itself, as EventKit works them out.
    private static func events(_ store: EKEventStore, _ ids: Set<String>, _ from: Date, _ to: Date) -> [[String: Any]] {
        let cals = store.calendars(for: .event).filter { ids.contains($0.calendarIdentifier) }
        // With none at all EventKit would look in every calendar.
        if cals.isEmpty || to <= from { return [] }
        return store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: cals)).prefix(5000).compactMap { e in
            guard let start = e.startDate, let end = e.endDate, let cal = e.calendar else { return nil }
            var out: [String: Any] = ["cal": cal.calendarIdentifier, "uid": e.calendarItemExternalIdentifier ?? "", "title": e.title ?? "", "start": ms(start), "end": ms(end)]
            if e.isAllDay {
                out["allDay"] = true
                out["from"] = day(start)
                // The last day of it: EventKit ends one a second before midnight, and a midnight is taken for the same.
                out["to"] = day(max(start, end.addingTimeInterval(-1)))
            }
            if e.availability == .free || cal.type == .birthday { out["free"] = true }
            if e.status == .canceled { out["canceled"] = true }
            // Whether the person said no themselves; nothing of anybody else is looked at or handed on.
            if e.hasAttendees, e.attendees?.contains(where: { $0.isCurrentUser && $0.participantStatus == .declined }) == true { out["declined"] = true }
            return out
        }
    }

    /// A day, and a time and a zone where the reminder has them.
    private static func when(_ c: DateComponents?) -> [String: Any]? {
        guard let c, let y = c.year, let m = c.month, let d = c.day else { return nil }
        var out: [String: Any] = ["day": "\(y)-\(pad(m))-\(pad(d))"]
        if let h = c.hour {
            out["min"] = h * 60 + (c.minute ?? 0)
            if let zone = c.timeZone { out["zone"] = zone.identifier }
        }
        return out
    }

    /// How it comes back, as RFC 5545 writes it.
    private static func rule(_ r: EKRecurrenceRule) -> String {
        let names = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"]
        let freq = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]
        func list(_ xs: [NSNumber]?) -> String? { (xs ?? []).isEmpty ? nil : xs!.map { $0.stringValue }.joined(separator: ",") }
        var parts = ["FREQ=\(freq.indices.contains(r.frequency.rawValue) ? freq[r.frequency.rawValue] : "")", "INTERVAL=\(r.interval)"]
        if let days = r.daysOfTheWeek, !days.isEmpty { parts.append("BYDAY=" + days.map { "\($0.weekNumber == 0 ? "" : String($0.weekNumber))\(names[$0.dayOfTheWeek.rawValue - 1])" }.joined(separator: ",")) }
        if let x = list(r.daysOfTheMonth) { parts.append("BYMONTHDAY=\(x)") }
        if let x = list(r.monthsOfTheYear) { parts.append("BYMONTH=\(x)") }
        if let x = list(r.weeksOfTheYear) { parts.append("BYWEEKNO=\(x)") }
        if let x = list(r.daysOfTheYear) { parts.append("BYYEARDAY=\(x)") }
        if let x = list(r.setPositions) { parts.append("BYSETPOS=\(x)") }
        if let end = r.recurrenceEnd {
            if let last = end.endDate { parts.append("UNTIL=" + day(last).replacingOccurrences(of: "-", with: "")) } else if end.occurrenceCount > 0 { parts.append("COUNT=\(end.occurrenceCount)") }
        }
        return parts.joined(separator: ";")
    }

    private static func alarm(_ a: EKAlarm) -> [String: Any] {
        if a.proximity != .none, let place = a.structuredLocation, let point = place.geoLocation?.coordinate {
            return ["place": ["name": place.title ?? "", "lat": point.latitude, "lng": point.longitude, "radius": place.radius, "on": a.proximity == .leave ? "leave" : "arrive"] as [String: Any]]
        }
        if let at = a.absoluteDate { return ["at": ms(at)] }
        return ["offset": a.relativeOffset]
    }

    private static func said(_ r: EKReminder) -> [String: Any] {
        var out: [String: Any] = ["id": r.calendarItemExternalIdentifier ?? r.calendarItemIdentifier, "list": r.calendar?.title ?? "", "title": r.title ?? "", "priority": r.priority]
        if let notes = r.notes, !notes.isEmpty { out["notes"] = notes }
        if let url = r.url?.absoluteString { out["url"] = url }
        if let due = when(r.dueDateComponents) { out["due"] = due }
        if let start = when(r.startDateComponents) { out["start"] = start }
        if let alarms = r.alarms, !alarms.isEmpty { out["alarms"] = alarms.map(alarm) }
        if let rules = r.recurrenceRules, !rules.isEmpty { out["rules"] = rules.map(rule) }
        if let made = r.creationDate { out["created"] = ms(made) }
        return out
    }
}
