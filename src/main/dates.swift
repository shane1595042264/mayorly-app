// Mayorly's reader of the calendars and the reminders a Mac has (iCloud, Google, Exchange, On My Mac),
// through EventKit. It only reads: nothing is ever saved, changed or removed with the store, and there
// is no call in here that could. Of an event it reads the title, when it is, whether it takes time,
// whether it was cancelled and whether the person themselves said no to it; never its notes, its place
// or who else comes. It asks macOS only when told to (`ask`, `reminders`, which Mayorly runs at a
// moment the person chose or was told of); `status`, `calendars` and `read` never ask. macOS asks in
// Mayorly's name and with its words (NSCalendarsFullAccessUsageDescription and
// NSRemindersFullAccessUsageDescription in Mayorly.app), since Mayorly runs this program. One line of
// JSON, then it quits. What it comes to is src/shared/dates.ts and src/shared/import/reminders.ts;
// the iPhone's twin is mobile/ios/App/App/DatesPlugin.swift.
//
//   dates status                       {"status":"notDetermined"}
//   dates ask <parent pid>             asks macOS if it never asked, then {"status":...}; quits if Mayorly does
//   dates calendars                    {"status":"authorized","calendars":[{"id","title","account","kind","writable","subscribed","color"},...]}
//   dates read <from> <to> <id>...     {"status":"authorized","events":[{"cal","uid","title","start","end","allDay","from","to","free","canceled","declined"},...]}
//   dates reminders <parent pid>       asks macOS for Reminders if it never asked, then
//                                      {"status":"authorized","reminders":[{"id","list","title","notes","url","due","start","priority","alarms","rules","created"},...]}
//
// Times are in milliseconds since 1970, days YYYY-MM-DD; one that comes back is there once for each time
// it does. status is notDetermined, restricted, denied, authorized, writeOnly (macOS 14: may add, not
// see) or unknown. An error is {"status":"authorized","error":"..."}.

import CoreLocation
import EventKit
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)

func say(_ obj: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: obj), let line = String(data: data, encoding: .utf8) else { return }
  print(line)
}

let args = Array(CommandLine.arguments.dropFirst())
let mode = args.first ?? ""

func parentGone(_ parent: Int32) -> Bool {
  if getppid() == 1 { return true }
  return parent > 0 && kill(parent, 0) != 0 && errno == ESRCH
}

/// By number: 3 is "authorized" before macOS 14 and full access since, 4 is only to add.
func statusName(_ s: EKAuthorizationStatus) -> String {
  switch s.rawValue {
  case 0: return "notDetermined"
  case 1: return "restricted"
  case 2: return "denied"
  case 3: return "authorized"
  case 4: return "writeOnly"
  default: return "unknown"
  }
}

func status(_ type: EKEntityType) -> EKAuthorizationStatus { EKEventStore.authorizationStatus(for: type) }
func readable(_ type: EKEntityType) -> Bool { status(type).rawValue == 3 }

/// Puts macOS's question if it was never answered, and waits for the person.
func ask(_ type: EKEntityType, _ store: EKEventStore) {
  guard status(type) == .notDetermined else { return }
  let parent = args.dropFirst().first.flatMap { Int32($0) } ?? 0
  let answered = DispatchSemaphore(value: 0)
  let done: (Bool, Error?) -> Void = { _, _ in answered.signal() }
  if #available(macOS 14.0, *) {
    if type == .event { store.requestFullAccessToEvents(completion: done) } else { store.requestFullAccessToReminders(completion: done) }
  } else {
    store.requestAccess(to: type, completion: done)
  }
  // They may take their time over it; Mayorly quitting meanwhile ends it.
  while answered.wait(timeout: .now() + 1) == .timedOut {
    if parentGone(parent) { exit(0) }
  }
}

func ms(_ d: Date) -> Double { (d.timeIntervalSince1970 * 1000).rounded() }
func pad(_ n: Int) -> String { n < 10 ? "0\(n)" : "\(n)" }

let here: Calendar = {
  var c = Calendar(identifier: .gregorian)
  c.timeZone = TimeZone.current
  return c
}()
func day(_ d: Date) -> String {
  let c = here.dateComponents([.year, .month, .day], from: d)
  return "\(c.year ?? 0)-\(pad(c.month ?? 1))-\(pad(c.day ?? 1))"
}

func hex(_ color: CGColor?) -> String? {
  guard let color, let space = CGColorSpace(name: CGColorSpace.sRGB), let c = color.converted(to: space, intent: .defaultIntent, options: nil)?.components, c.count >= 3 else { return nil }
  return "#" + c.prefix(3).map { String(format: "%02x", Int((min(1, max(0, $0)) * 255).rounded())) }.joined()
}

func kind(_ t: EKCalendarType) -> String {
  switch t.rawValue {
  case 0: return "local"
  case 1: return "caldav"
  case 2: return "exchange"
  case 3: return "subscription"
  case 4: return "birthday"
  default: return "other"
  }
}

func listed(_ store: EKEventStore) -> [[String: Any]] {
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
func events(_ store: EKEventStore, _ ids: Set<String>, _ from: Date, _ to: Date) -> [[String: Any]] {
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
func when(_ c: DateComponents?) -> [String: Any]? {
  guard let c, let y = c.year, let m = c.month, let d = c.day else { return nil }
  var out: [String: Any] = ["day": "\(y)-\(pad(m))-\(pad(d))"]
  if let h = c.hour {
    out["min"] = h * 60 + (c.minute ?? 0)
    if let zone = c.timeZone { out["zone"] = zone.identifier }
  }
  return out
}

/// How it comes back, as RFC 5545 writes it.
func rule(_ r: EKRecurrenceRule) -> String {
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

func alarm(_ a: EKAlarm) -> [String: Any] {
  if a.proximity != .none, let place = a.structuredLocation, let point = place.geoLocation?.coordinate {
    return ["place": ["name": place.title ?? "", "lat": point.latitude, "lng": point.longitude, "radius": place.radius, "on": a.proximity == .leave ? "leave" : "arrive"] as [String: Any]]
  }
  if let at = a.absoluteDate { return ["at": ms(at)] }
  return ["offset": a.relativeOffset]
}

/// The open reminders of every list. EventKit has no word of which stands under which, nor of flags and tags.
func reminders(_ store: EKEventStore) -> [[String: Any]]? {
  var found: [[String: Any]]?
  let done = DispatchSemaphore(value: 0)
  store.fetchReminders(matching: store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: nil)) { all in
    found = (all ?? []).map { r in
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
    done.signal()
  }
  return done.wait(timeout: .now() + 45) == .success ? found : nil
}

switch mode {
case "status":
  say(["status": statusName(status(.event))])
case "ask":
  ask(.event, EKEventStore())
  say(["status": statusName(status(.event))])
case "calendars":
  guard readable(.event) else {
    say(["status": statusName(status(.event))])
    break
  }
  say(["status": "authorized", "calendars": listed(EKEventStore())])
case "read":
  guard readable(.event) else {
    say(["status": statusName(status(.event))])
    break
  }
  guard args.count >= 3, let from = Double(args[1]), let to = Double(args[2]) else {
    say(["status": "authorized", "error": "No time to look at"])
    break
  }
  say(["status": "authorized", "events": events(EKEventStore(), Set(args.dropFirst(3)), Date(timeIntervalSince1970: from / 1000), Date(timeIntervalSince1970: to / 1000))])
case "reminders":
  let store = EKEventStore()
  ask(.reminder, store)
  guard readable(.reminder) else {
    say(["status": statusName(status(.reminder))])
    break
  }
  // A store made before the yes knows nothing of the reminders.
  if let all = reminders(EKEventStore()) { say(["status": "authorized", "reminders": all]) } else { say(["status": "authorized", "error": "Reminders took too long to answer"]) }
default:
  FileHandle.standardError.write("usage: dates status | ask <parent pid> | calendars | read <from> <to> <id>... | reminders <parent pid>\n".data(using: .utf8)!)
  exit(2)
}
